import type {
  SelectionsAxis,
  WorkspaceCommand,
  WorkspaceCommandChain,
} from './types'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { recipesBefore } from '$lib/data/events/intervals'
import { createChildCommand } from './utils'
import { resolvePlotDefinition } from '$lib/plots/registry'
import { GridState } from '$lib/workspace/grid'
import { inversePatch, type PartPatch } from '$lib/data/parts/table'
import { inverseMediaPatch } from '$lib/data/media/table'
import { aoiRefusal, inverseAoiEdit, planAoi } from '$lib/data/aois/plan'
import { categoryPatch, settingRefusal } from '$lib/data/eyeMovements/methods'
import type { AoiTable } from '$lib/data/aois/table'
import type { AoiCommand, ClassificationPutCommand } from './types'
import type {
  GridItemMap,
  AllPlotSettings,
  GridItemLayoutUpdate,
  GridItemSnapshot,
} from '..'
import type { StoredSelection } from '$lib/data/types'

export type WorkspaceCommandDispatcher = (
  command: WorkspaceCommandChain
) => void

export type WorkspaceCommandExecutionContext = {
  isUndoRedoOperation: boolean
  dispatch: WorkspaceCommandDispatcher
}

// Define a type for handlers that maps the command 'type' to its specific interface
type CommandHandlers = {
  [T in WorkspaceCommand['type']]: (
    command: Extract<WorkspaceCommandChain, { type: T }>,
    context: WorkspaceCommandExecutionContext
  ) => void
}

/** A reverse command before `reverse()` stamps the forward's chain meta on. */
type ReverseCommand = {
  [T in WorkspaceCommand['type']]: Omit<Extract<WorkspaceCommand, { type: T }>, 'source'>
}[WorkspaceCommand['type']]

type ReverseHandlers = {
  [T in WorkspaceCommand['type']]: (
    command: Extract<WorkspaceCommandChain, { type: T }>
  ) => ReverseCommand | null
}

export type WorkspaceCommandRegistry = {
  execute: (
    command: WorkspaceCommandChain,
    context: WorkspaceCommandExecutionContext
  ) => void
  reverse: (command: WorkspaceCommandChain) => WorkspaceCommandChain | null
  /** Why `command` may not run on this data, or null: checked before anything is recorded. */
  refusal: (command: WorkspaceCommandChain) => string | null
}

/** Whether a command is one of the AOI planner's intents. */
const isAoiCommand = (command: WorkspaceCommandChain): command is WorkspaceCommandChain & AoiCommand => {
  switch (command.type) {
    case 'aoi.put':
    case 'aoi.order':
    case 'part.put':
    case 'track.put':
    case 'track.edit':
    case 'group.put':
    case 'noAoi.put':
      return true
    default:
      return false
  }
}

export type WorkspaceCommandRegistryErrorContext = {
  phase: 'reverse'
  command: WorkspaceCommandChain
}

export function createWorkspaceCommandRegistry(
  gridStore: GridState,
  engine: DataEngine,
  onError?: (
    error: unknown,
    context: WorkspaceCommandRegistryErrorContext
  ) => void
): WorkspaceCommandRegistry {
  const requireMetadata = () => {
    const meta = engine.metadata
    if (!meta) throw new Error('Data engine metadata not available for command reversal')
    return meta
  }

  /** The type patch a classification.put applies first: its own, or the types its method writes that the study lacks. */
  const classificationTypes = (command: ClassificationPutCommand): PartPatch | null =>
    command.types ?? (command.classification ? categoryPatch(requireMetadata().categories, command.classification) : null)

  // One row per SELECTIONS axis: how to apply an update, and how to read the
  // current array for the inverse snapshot. Both handlers dispatch through
  // this table, so adding an axis touches one place. The payload type follows
  // the axis (see UpdateSelectionsCommand). AOI groups are `group.put`.
  const selectionsAxes = {
    participant: {
      set: (s: StoredSelection<number>[]) => engine.setParticipantsSelections(s),
      current: m => m.participantsSelections ?? [],
    },
    stimulus: {
      set: (s: StoredSelection<number>[]) => engine.setStimuliSelections(s),
      current: m => m.stimuliSelections ?? [],
    },
    category: {
      set: (s: StoredSelection<number>[]) => engine.setCategoriesSelections(s),
      current: m => m.categoriesSelections ?? [],
    },
    event: {
      set: (s: StoredSelection<string>[]) => engine.setEventsSelections(s),
      current: m => m.eventsSelections ?? [],
    },
  } satisfies Record<
    SelectionsAxis,
    {
      set: (selections: never) => void
      current: (meta: ReturnType<typeof requireMetadata>) => unknown
    }
  >

  // Find a grid item by id or throw. The throw is load-bearing on the reverse
  // path: a missing item makes the reverse handler throw, which the bus turns
  // into "no inverse -> no execution" (reverse-before-execute).
  const requireItem = (id: number, message: string) => {
    const item = gridStore.items.find(i => i.id === id)
    if (!item) throw new Error(message)
    return item
  }

  // The reverse of a partial update is the same-shaped partial holding the
  // CURRENT values of the keys the patch touches.
  const pickCurrent = <T extends object>(
    source: T,
    keys: string[]
  ): Partial<T> =>
    Object.fromEntries(keys.map(k => [k, source[k as keyof T]])) as Partial<T>

  // A grid item as a re-addable snapshot: everything but the transient
  // redrawTimestamp, settings shallow-copied.
  const toSnapshot = (item: (typeof gridStore.items)[number]): GridItemSnapshot => {
    const { redrawTimestamp, ...rest } = item
    return { ...rest, settings: { ...item.settings } } as GridItemSnapshot
  }

  function emitCollisionResolutionChildren(
    priorityItemIds: number | number[],
    chainId: number,
    context: WorkspaceCommandExecutionContext
  ): void {
    const collisionCommands =
      gridStore.resolveItemPositionCollisions(priorityItemIds)
    collisionCommands.forEach(collisionCommand => {
      context.dispatch(
        createChildCommand(
          {
            type: 'updateLayout',
            updates: [
              {
                itemId: collisionCommand.itemId,
                layout: collisionCommand.settings,
              },
            ],
            source: 'collision',
          },
          chainId
        )
      )
    })
  }

  // Where the AOI commands of the running chain moved each AOI slot (old
  // slot to new, -1 for an AOI that is gone), composed in order. Plot
  // highlights name AOIs by slot, so the plot hooks use it to follow theirs.
  let movedSlots: Int32Array | null = null

  const noteMovedSlots = (before: AoiTable, after: AoiTable) => {
    if (before.parts.order === after.parts.order) return
    const step = Int32Array.from(before.parts.order, id => (id < after.parts.slotOf.length ? after.parts.slotOf[id] : -1))
    let moved = after.parts.order.length !== step.length
    step.forEach((to, slot) => {
      if (to !== slot) moved = true
    })
    if (!moved) return
    const prior = movedSlots
    movedSlots = prior ? prior.map(slot => (slot < 0 ? -1 : (step[slot] ?? -1))) : step
  }

  function invokeOnCommandHooks(
    command: WorkspaceCommandChain,
    context: WorkspaceCommandExecutionContext
  ) {
    const moved = movedSlots
    movedSlots = null
    const movedAoi = moved ? (slot: number) => (slot >= 0 && slot < moved.length ? moved[slot] : slot) : null
    gridStore.items.forEach(item => {
      const def = resolvePlotDefinition(item.type)
      if (!def.onCommand) return

      def.onCommand(
        command,
        item as any,
        engine,
        childCmd => {
          context.dispatch(createChildCommand(childCmd, command.chainId))
        },
        movedAoi
      )
    })
  }

  // AOI commands plan their edit on the data as it is, then apply it and
  // bump every plot's redraw epoch: plots draw names and colours too.
  const aoiEditing = (command: WorkspaceCommandChain & AoiCommand, context: WorkspaceCommandExecutionContext) => {
    const meta = requireMetadata()
    const plan = planAoi(meta, [command])
    if (!context.isUndoRedoOperation) noteMovedSlots(meta.aois, plan.after.aois)
    engine.applyAoiEdit(plan.edit)
    gridStore.triggerRedraw()
  }

  // Engine-data handlers: apply, then bump every plot's redraw epoch.
  const redrawing = <C>(apply: (command: C) => void) => (command: C) => {
    apply(command)
    gridStore.triggerRedraw()
  }

  const handlers: CommandHandlers = {
    'aoi.put': aoiEditing,
    'aoi.order': aoiEditing,
    'part.put': aoiEditing,
    'track.put': aoiEditing,
    'track.edit': aoiEditing,
    'group.put': aoiEditing,
    'noAoi.put': aoiEditing,
    'aoi.restore': redrawing(command => engine.applyAoiEdit(command.edit)),

    // Plots hold stimulus and participant rows and resolve them to items on read, so a join or own moves no setting.
    'library.put': command => {
      engine.applyLibrary(command.library, command.patch, command.recipes ?? [], command.columns ?? null)
      // No plot reads a participant's values.
      if (Object.keys(command.patch).length > 0 || (command.recipes ?? []).length > 0) gridStore.triggerRedraw()
    },

    'events.put': redrawing(command => engine.applyEvents(command.patch, command.add, command.drop)),

    updateSelections: command => {
      // The command ties axis to payload; the indexed lookup can't carry that
      // correlation, so one cast re-asserts it.
      selectionsAxes[command.axis].set(command.selections as never)
      // Only participant selections feed plot transforms directly; the
      // other axes narrow via reactive selectors, so no epoch bump.
      if (command.axis === 'participant') gridStore.triggerRedraw()
    },

    noop: () => {},

    'media.put': redrawing(command => engine.applyMedia(command)),

    // The types the method writes come first, as a child with its own reverse; the rows land later and redraw then.
    'classification.put': command => {
      const types = classificationTypes(command)
      if (types) engine.applyLibrary('categories', types, [])
      engine.applyClassification(command.classification)
      gridStore.triggerRedraw()
    },

    updateMetricInstances: redrawing(cmd => engine.setMetricInstances(cmd.instances)),

    // Plots keep their own copy of a palette's stops, so a library edit redraws nothing.
    updatePalettes: cmd => engine.setPalettes(cmd.palettes),

    updateSettings: command => {
      for (const { itemId, settings } of command.updates) {
        requireItem(itemId, `Grid item ${itemId} not found`)
        // `item.settings` is reactive; `redrawTimestamp` is reserved for engine-data
        // epochs so ignored keys (`highlights`) and display-only settings never force
        // data re-derivation.
        gridStore.updateSettings(itemId, settings)
      }

      // No collision resolution here: settings patches never touch x/y/w/h, so
      // a settings change can't introduce overlaps (unlike updateLayout).
    },

    updateLayout: (command, context) => {
      for (const { itemId, layout } of command.updates) {
        requireItem(itemId, `Grid item ${itemId} not found`)

        // A layout change (move OR resize) never bumps redrawTimestamp.
        // `redrawTimestamp` means "engine data changed, re-derive" — that is what
        // `triggerRedraw` uses it for, and the scarf data transform (normalized,
        // size-independent rect buckets) keys off it. A resize must repaint but
        // NOT re-transform: the board already repaints a plot at its tile's new
        // size, and a move only places the same plot elsewhere. Bumping here forced
        // every resized plot to rebuild all rect buckets (the dominant scarf
        // manipulation cost) for output that doesn't depend on size.
        gridStore.updateLayout(itemId, layout)
      }

      if (command.isRootCommand && !context.isUndoRedoOperation) {
        // All moved items are priority (fixed) for collision resolution, so
        // a group move pushes only non-members aside — members keep their
        // relative layout. Colliders may be pushed past x/y < 0, and the
        // translate step right below shifts the whole layout back to >= 0.
        emitCollisionResolutionChildren(
          command.updates.map(u => u.itemId),
          command.chainId,
          context
        )

        // A plot dropped or pushed above/left of the origin: shift the whole
        // layout back to non-negative cells as part of the same undo step.
        let minX = 0
        let minY = 0
        for (const item of gridStore.items) {
          minX = Math.min(minX, item.x)
          minY = Math.min(minY, item.y)
        }
        if (minX < 0 || minY < 0) {
          context.dispatch(
            createChildCommand(
              {
                type: 'translateLayout',
                dx: minX < 0 ? -minX : 0,
                dy: minY < 0 ? -minY : 0,
                source: command.source,
              },
              command.chainId
            )
          )
        }
      }
    },

    addGridItem: (command, context) => {
      const { vizType, options, itemId } = command
      // cmd.vizType is now type-checked against GridItemMap keys
      const createdId = gridStore.addItem(vizType as keyof GridItemMap, {
        ...options,
        id: itemId,
        type: vizType as keyof GridItemMap,
      })
      if (command.isRootCommand && !context.isUndoRedoOperation) {
        emitCollisionResolutionChildren(createdId, command.chainId, context)
      }
    },

    removeGridItem: command => {
      gridStore.removeItem(command.itemId)
    },

    applyAxisEdits: (command, context) => {
      if (context.isUndoRedoOperation) return
      for (const step of command.steps) context.dispatch(createChildCommand(step, command.chainId))
    },

    removeGridItems: (command, context) => {
      if (context.isUndoRedoOperation) return
      for (const itemId of command.itemIds) {
        context.dispatch(
          createChildCommand(
            { type: 'removeGridItem', itemId, source: command.source },
            command.chainId
          )
        )
      }
    },

    duplicateGridItems: (command, context) => {
      if (context.isUndoRedoOperation) return
      const items = command.itemIds.map(itemId =>
        requireItem(itemId, `Grid item ${itemId} not found`)
      )

      // The group keeps the shape it has at this moment: one free area the
      // size of its bounding box, then every copy at its own offset inside
      // it. Placing each copy on its own would scatter the arrangement the
      // selection was made of.
      const left = Math.min(...items.map(item => item.x))
      const top = Math.min(...items.map(item => item.y))
      const width = Math.max(...items.map(item => item.x + item.w)) - left
      const height = Math.max(...items.map(item => item.y + item.h)) - top
      const origin = gridStore.findOptimalPosition(width, height, {
        id: -1,
        x: left,
        y: top,
        w: width,
        h: height,
      })

      items.forEach((item, index) => {
        // Each copy is a plain add of the original's snapshot at its cell
        // inside the reserved area; undo removes it, redo re-adds the same id.
        context.dispatch(
          createChildCommand(
            {
              type: 'addGridItem',
              vizType: item.type,
              itemId: command.duplicateIds[index],
              options: {
                ...toSnapshot(item),
                id: command.duplicateIds[index],
                x: origin.x + (item.x - left),
                y: origin.y + (item.y - top),
              },
              source: command.source,
            },
            command.chainId
          )
        )
      })
    },

    translateLayout: command => {
      for (const item of gridStore.items) {
        gridStore.updateLayout(item.id, {
          x: item.x + command.dx,
          y: item.y + command.dy,
        })
      }
    },

    setLayoutState: command => {
      gridStore.reset(command.layoutState)
    },
  }

  const aoiRestore = (cmd: AoiCommand): ReverseCommand => ({ type: 'aoi.restore', edit: planAoi(requireMetadata(), [cmd]).inverse })

  const reverseHandlers: ReverseHandlers = {
    // The AOI commands' reverse: what their edit replaces, as it is now. The
    // plan throws for a command that cannot apply, which refuses it.
    'aoi.put': aoiRestore,
    'aoi.order': aoiRestore,
    'part.put': aoiRestore,
    'track.put': aoiRestore,
    'track.edit': aoiRestore,
    'group.put': aoiRestore,
    'noAoi.put': aoiRestore,
    'aoi.restore': cmd => ({ type: 'aoi.restore', edit: inverseAoiEdit(requireMetadata(), cmd.edit) }),

    // The reverse of a library change: the inverse patch on the table as it
    // is now, the recipes each edited interval part holds now, and the variables as they are.
    'library.put': cmd => {
      const meta = requireMetadata()
      const recipes = recipesBefore(meta.intervalRecipes, cmd.recipes ?? [])
      return { type: 'library.put', library: cmd.library, patch: inversePatch(meta[cmd.library], cmd.patch), ...(recipes.length > 0 ? { recipes } : {}), ...(cmd.columns ? { columns: engine.participantsVariables } : {}) }
    },

    // The reverse of an event import: the inverse patch, the added entries
    // dropped by id, and the dropped ones put back as the store holds them.
    'events.put': cmd => {
      const store = engine.eventStore
      const back = cmd.drop.flatMap(id => store.entry(id) ?? [])
      return { type: 'events.put', patch: inversePatch(requireMetadata().channels, cmd.patch), add: back, drop: cmd.add.map(e => e.id) }
    },

    // Reverse = snapshot of the axis' current selections array.
    updateSelections: cmd => ({
      type: 'updateSelections',
      axis: cmd.axis,
      selections: selectionsAxes[cmd.axis].current(requireMetadata()),
    }),

    applyAxisEdits: () => ({ type: 'noop' }),

    noop: () => ({ type: 'noop' }),

    // Reverse = the setting as it is; its rows are held by the engine or made again, never carried.
    'classification.put': cmd => {
      const meta = requireMetadata()
      const types = classificationTypes(cmd)
      return { type: 'classification.put', classification: meta.classification, ...(types ? { types: inversePatch(meta.categories, types) } : {}) }
    },

    // Reverse = the rows as they are, a file with its bytes (by reference, no byte copy).
    'media.put': cmd => ({ type: 'media.put', ...inverseMediaPatch(requireMetadata().media, cmd, id => engine.files.getBlob(id)), stimuli: cmd.stimuli }),

    updateMetricInstances: () => {
      const dataMeta = requireMetadata()
      const currentInstances = dataMeta.metricInstances ?? []
      return { type: 'updateMetricInstances', instances: [...currentInstances] }
    },

    updatePalettes: () => {
      const dataMeta = requireMetadata()
      return { type: 'updatePalettes', palettes: [...(dataMeta.palettes ?? [])] }
    },

    updateSettings: cmd => {
      const reverseUpdates = cmd.updates.map(({ itemId, settings }) => {
        const currentItem = requireItem(
          itemId,
          `Cannot reverse updateSettings: item ${itemId} not found`
        )
        return {
          itemId,
          settings: pickCurrent(
            currentItem.settings as AllPlotSettings,
            Object.keys(settings)
          ),
        }
      })
      return { type: 'updateSettings', updates: reverseUpdates }
    },

    updateLayout: cmd => {
      const reverseUpdates = cmd.updates.map(({ itemId, layout }) => {
        const currentItem = requireItem(
          itemId,
          `Cannot reverse updateLayout: item ${itemId} not found`
        )
        // Layout values live flat on the item itself.
        return {
          itemId,
          layout: pickCurrent(currentItem, Object.keys(layout)) as GridItemLayoutUpdate,
        }
      })

      return { type: 'updateLayout', updates: reverseUpdates }
    },

    translateLayout: cmd => ({ type: 'translateLayout', dx: -cmd.dx, dy: -cmd.dy }),

    addGridItem: cmd => ({ type: 'removeGridItem', itemId: cmd.itemId }),

    removeGridItems: () => ({ type: 'noop' }),

    removeGridItem: cmd => {
      const removedItem = requireItem(
        cmd.itemId,
        `Cannot reverse removeGridItem: item ${cmd.itemId} not found in current state`
      )
      return {
        type: 'addGridItem',
        vizType: removedItem.type,
        itemId: removedItem.id,
        options: toSnapshot(removedItem),
      }
    },

    duplicateGridItems: () => ({ type: 'noop' }),

    setLayoutState: () => ({
      type: 'setLayoutState',
      layoutState: gridStore.items.map(toSnapshot),
    }),
  }

  // `command.type` picks the matching handler, but TS can't correlate a union
  // member with its handler through an index, so each lookup re-asserts the
  // pairing (correct by construction).

  function execute(
    command: WorkspaceCommandChain,
    context: WorkspaceCommandExecutionContext
  ): void {
    const handler = handlers[command.type] as (
      command: WorkspaceCommandChain,
      context: WorkspaceCommandExecutionContext
    ) => void
    if (command.isRootCommand) movedSlots = null
    handler(command, context)
    if (command.isRootCommand && !context.isUndoRedoOperation) {
      invokeOnCommandHooks(command, context)
    }
  }

  function reverse(
    command: WorkspaceCommandChain
  ): WorkspaceCommandChain | null {
    try {
      const handler = reverseHandlers[command.type] as (
        command: WorkspaceCommandChain
      ) => ReverseCommand | null
      const base = handler(command)
      if (!base) return null
      const { source, chainId, isRootCommand } = command
      return { ...base, source, chainId, isRootCommand } as WorkspaceCommandChain
    } catch (error) {
      onError?.(error, { phase: 'reverse', command })
      return null
    }
  }

  // An AOI command the planner refuses (read-only AOIs, a name that is not
  // there) is refused before anything is recorded, with the planner's words.
  function refusal(command: WorkspaceCommandChain): string | null {
    const meta = engine.metadata
    if (!meta) return null
    if (command.type === 'aoi.restore') return aoiRefusal(meta, command.edit)
    if (command.type === 'classification.put') return command.classification && engine.evidence ? settingRefusal(command.classification, engine.gazeSources) : null
    if (!isAoiCommand(command)) return null
    try {
      planAoi(meta, [command])
      return null
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }

  return { execute, reverse, refusal }
}
