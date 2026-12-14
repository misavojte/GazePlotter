import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { ErrorService } from '$lib/errors'
import type { ToastState } from '$lib/toaster/toastState.svelte'
import { GridState } from '../grid/gridState.svelte'
import { createCommandHandler } from './handler'
import { createRootCommand } from './utils'
import { getCommandLabel } from './labels'
import { UndoRedoStateStore, type CommandChainEntry, type Surface } from './undoRedoState.svelte'
import type { WorkspaceCommand, WorkspaceCommandChain } from './types'
import { generateUniqueId } from '$lib/shared/uniqueId'
import { HistoryRouter, HistoryScope, stepTitle, type FrontDialog } from './historyRouter.svelte'
import type { PrepareHistory, StepNote, TakenStep } from '$lib/data/library/stepLog'
// From the owning module, not the `$lib/workspace` barrel, which also
// re-exports this file's own consumers.
import type {
  AllPlotSettings,
  GridItemSnapshot,
  PlotType,
} from '../grid/types'

function isWorkspaceHistoryError(error: unknown): boolean {
  return error instanceof Error && error.name === 'WorkspaceHistoryError'
}

/** "12 Prepare edits", as the workspace's Undo and its toast count a run. */
const prepareEdits = (count: number) => `${count} Prepare ${count === 1 ? 'edit' : 'edits'}`

/** A step as Prepare's Undo or Redo button names it: by its note ("Undo rename"), else by its command. */
function stepLabel(entry: CommandChainEntry | null, verb: 'Undo' | 'Redo'): string | null {
  if (!entry) return null
  if (entry.note) return stepTitle(verb, entry.note.label)
  return getCommandLabel(entry.commands[0].original, verb === 'Undo' ? 'undo' : 'redo') || null
}

/** A Prepare step just moved, as the library that walks the history reads it: landing `before` it on Undo, `after` it on Redo. */
function taken(entry: CommandChainEntry, side: 'before' | 'after'): TakenStep {
  const note = entry.note
  return { chain: entry.chainId, label: note?.label ?? 'Last change', library: note?.library ?? null, focus: note?.[side] ?? null }
}

type CommandBusDeps = {
  engine: DataEngine
  errorService: Pick<ErrorService, 'report'>
  grid: GridState
  toastState: Pick<ToastState, 'addSuccess' | 'remove'>
  /** The dialogs, for which surface Undo acts on; none: the workspace is always in front. */
  dialogs?: FrontDialog
  /** A load is replacing the workspace and its history: no Undo or Redo meanwhile. */
  busy?: () => boolean
}

/**
 * The command bus's public face: what the UI calls to change the workspace.
 * Dispatch lives in {@link createCommandHandler}, per-command execute/reverse in
 * the registry, the stack in {@link UndoRedoStateStore}. This owns the entry
 * point, the error boundary around it, and the history verbs.
 */
export class WorkspaceCommandBus {
  readonly history = new UndoRedoStateStore()
  /** The one way in for Undo and Redo, from every surface (historyRouter.svelte.ts). */
  readonly router: HistoryRouter
  /** Prepare's walk through this history, one step at a time over the run on top (stepLog.ts). */
  readonly prepare: PrepareHistory

  private onCommandApplied: (command: WorkspaceCommandChain) => void = () => {}

  private readonly handleCommand: (command: WorkspaceCommandChain, surface?: Surface, note?: StepNote | null) => void
  private readonly errorService: Pick<ErrorService, 'report'>
  private readonly grid: GridState
  private readonly toastState: CommandBusDeps['toastState']

  constructor(deps: CommandBusDeps) {
    this.errorService = deps.errorService
    this.grid = deps.grid
    this.toastState = deps.toastState
    const history = this.history
    // The workspace takes a Prepare run back at once and names it by its count; Redo replays exactly that batch.
    const workspace = new HistoryScope({
      undoHead: () => (history.canUndo ? history.head : null),
      redoHead: () => (history.redoBatch > 0 ? history.redoHead : null),
      undoLabel: () => {
        if (history.undoRun > 0) return `Undo ${prepareEdits(history.undoRun)}`
        return history.lastUndoCommand ? getCommandLabel(history.lastUndoCommand, 'undo') || null : null
      },
      redoLabel: () => {
        if (history.redoBatch === 0) return null
        if (history.prepareRedo) return `Redo ${prepareEdits(history.redoBatch)}`
        return history.lastRedoCommand ? getCommandLabel(history.lastRedoCommand, 'redo') || null : null
      },
      undo: () => void this.undo(),
      redo: () => void this.redo(),
    })
    this.prepare = {
      undoHead: () => history.prepareUndo?.chainId ?? null,
      redoHead: () => history.prepareRedo?.chainId ?? null,
      undoLabel: () => stepLabel(history.prepareUndo, 'Undo'),
      redoLabel: () => stepLabel(history.prepareRedo, 'Redo'),
      undo: () => {
        const entry = history.prepareUndo
        return entry && this.replay(history.undo()) ? taken(entry, 'before') : null
      },
      redo: () => {
        const entry = history.prepareRedo
        return entry && this.replay(history.redo()) ? taken(entry, 'after') : null
      },
    }
    this.router = new HistoryRouter(workspace, deps.dialogs ?? { activeModal: null }, deps.busy ?? (() => false))
    this.handleCommand = createCommandHandler(
      deps.grid,
      deps.engine,
      this.history,
      (message, command) => this.toastSuccess(message, command),
      command => this.onCommandApplied(command),
      (error, context) => {
        this.errorService.report({
          origin: 'workspace',
          severity: 'recoverable',
          userMessage:
            'Undo/redo history could not be recorded for this change.',
          cause: error,
          context: {
            phase: context.phase,
            commandType: context.command.type,
            source: context.command.source,
            chainId: context.command.chainId,
            isRootCommand: context.command.isRootCommand,
          },
        })
      }
    )
  }

  // A removal toast carries its own Undo, as a library's toasts do: the
  // workspace scope's notice, live only while that removal is the next
  // Undo, so it can never revert a later change; once the history moves
  // off it, the toast goes.
  private toastSuccess(message: string, command: WorkspaceCommandChain): void {
    if (command.type !== 'removeGridItems') {
      this.toastState.addSuccess(message)
      return
    }
    let toast = 0
    toast = this.toastState.addSuccess(message, this.router.workspace.notice(command.chainId, () => this.toastState.remove(toast)))
  }

  setCommandListener(listener: (command: WorkspaceCommandChain) => void): void {
    this.onCommandApplied = listener
  }

  private execute(command: WorkspaceCommandChain, surface?: Surface, note?: StepNote | null): boolean {
    try {
      this.handleCommand(command, surface, note)
      return true
    } catch (error) {
      this.errorService.report({
        origin: 'workspace',
        severity: 'recoverable',
        userMessage: isWorkspaceHistoryError(error)
          ? 'Undo/redo history could not be recorded for this change.'
          : 'Could not apply the change. Details are on the Import page under Recent errors.',
        cause: error,
        // Identity only — the full command can carry megabytes of payload
        // (event buffers) that the error ring would retain for the session.
        context: {
          commandType: command.type,
          source: command.source,
          chainId: command.chainId,
        },
      })
      return false
    }
  }

  /**
   * Apply one command as a root (a new undo step). This is the workspace's
   * mutation verb: the {@link WorkspaceCommand} union already names and types
   * every operation, so a per-command forwarding method would only restate it.
   * Methods on this class exist where they add something the command cannot
   * carry: an id to default, a payload to compute, a precondition to report.
   * `surface` and `note` name the history entry as it is recorded: where
   * the step was made, and a library step's note (name and landing).
   */
  apply(command: WorkspaceCommand, surface: Surface = this.router.surface, note: StepNote | null = null): boolean {
    if (!this.execute(createRootCommand(command), surface, note)) return false
    this.router.moved()
    return true
  }

  /** Replay one popped undo/redo chain; the router's word that the history moved runs even on failure. */
  private replay(commands: WorkspaceCommandChain[] | null): boolean {
    if (!commands) return false
    try {
      for (const command of commands) {
        if (!this.execute(command)) return false
      }
      return true
    } finally {
      this.router.moved()
    }
  }

  // The workspace's history verbs; the UI reaches them through `router`.
  // A Prepare run on top goes back at once, as one replay, and says how
  // many edits it took ("12 Prepare edits undone.", with Redo); Redo
  // replays exactly the batch that Undo moved. A workspace step goes one at
  // a time and says what it reverted (a replay can change nothing on screen).
  undo(): boolean {
    const run = this.history.undoRun
    if (run > 0) {
      if (!this.replay(this.history.undo(run, true))) return false
      // The toast's Redo is the workspace scope's notice: live while the batch is its next Redo, gone once the history moves off it.
      const batch = this.history.redoHead
      let toast = 0
      toast = this.toastState.addSuccess(
        `${prepareEdits(run)} undone.`,
        batch === null ? undefined : this.router.workspace.notice(batch, () => this.toastState.remove(toast), 'redo')
      )
      return true
    }
    const command = this.history.lastUndoCommand
    const replayed = this.replay(this.history.undo())
    const label = command && getCommandLabel(command, 'undone')
    if (replayed && label) this.toastState.addSuccess(label)
    return replayed
  }

  redo(): boolean {
    const batch = this.history.redoBatch
    if (batch === 0) return false
    if (this.history.prepareRedo) {
      if (!this.replay(this.history.redo(batch))) return false
      this.toastState.addSuccess(`${prepareEdits(batch)} redone.`)
      return true
    }
    const command = this.history.lastRedoCommand
    const replayed = this.replay(this.history.redo())
    const label = command && getCommandLabel(command, 'redone')
    if (replayed && label) this.toastState.addSuccess(label)
    return replayed
  }

  /** Reset guarded by the precondition its callers cannot express in a command. */
  resetLayoutGuarded(
    initialLayoutState: GridItemSnapshot[] | null,
    componentName: string
  ): boolean {
    if (!initialLayoutState) {
      this.errorService.report({
        origin: 'workspace',
        severity: 'recoverable',
        userMessage: 'The initial workspace layout is unavailable.',
        cause: new Error(
          'Cannot reset layout: no initial layout state provided'
        ),
        context: {
          component: componentName,
        },
      })
      return false
    }
    return this.apply({
      type: 'setLayoutState',
      layoutState: initialLayoutState,
      source: 'workspace',
    })
  }

  addGridItem(
    vizType: PlotType,
    source: string,
    itemId?: number,
    settings?: GridItemSnapshot['settings'],
    /** Preferred cell; used when the plot fits there, else the usual free spot. */
    at?: { x: number; y: number }
  ): boolean {
    return this.apply({
      type: 'addGridItem',
      vizType,
      source,
      itemId: itemId ?? generateUniqueId(),
      options: settings || at ? { type: vizType, settings, ...at } : undefined,
    })
  }

  /**
   * Applies the same settings patch to a set of items (one or many) as ONE
   * atomic command (single undo step).
   */
  updateItemsSettings(
    itemIds: number[],
    settings: Partial<AllPlotSettings>,
    source: string
  ): boolean {
    if (itemIds.length === 0) return true
    return this.apply({
      type: 'updateSettings',
      updates: itemIds.map(itemId => ({ itemId, settings })),
      source,
    })
  }

  /**
   * Applies a patch computed PER ITEM from that item's own current settings,
   * as one atomic command. Use this for read-modify-write edits (e.g. a
   * per-stimulus range keyed by each plot's own stimulusId) where broadcasting
   * one item's merged value would clobber the others. `computePatch` returns
   * null to skip an item. Single-item edits are just a set of one — same path.
   */
  updateEachItemSettings(
    itemIds: number[],
    computePatch: (settings: AllPlotSettings) => Partial<AllPlotSettings> | null,
    source: string
  ): boolean {
    const updates: { itemId: number; settings: Partial<AllPlotSettings> }[] = []
    for (const itemId of itemIds) {
      const item = this.grid.items.find(i => i.id === itemId)
      if (!item) continue
      const patch = computePatch(item.settings as AllPlotSettings)
      if (patch && Object.keys(patch).length > 0) {
        updates.push({ itemId, settings: patch })
      }
    }
    if (updates.length === 0) return true
    return this.apply({ type: 'updateSettings', updates, source })
  }

  clearHistory(): void {
    this.history.clear()
    this.router.moved()
  }
}
