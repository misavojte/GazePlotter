import { CHANNEL_IMPORTED, CHANNEL_INTERVAL } from '$lib/data/libraries'
import { blankScreens } from './helpers/media'
import { EventCellsBuilder } from '$lib/data/events/store'
import { orderPatch, renamePatch } from '$lib/data/parts/library'
import { channelsOfRows, tableOfRows } from './helpers/libraryTables'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { ToastAction } from '$lib/toaster/types'
import type { ErrorService } from '../src/lib/errors'
import { createWorkspaceCommandRegistry } from '../src/lib/workspace/commands/registry'
import { WorkspaceCommandBus } from '../src/lib/workspace/commands/bus'
import { DataEngine } from '../src/lib/data/engine/dataEngine.svelte'
import type {
  WorkspaceCommand,
  WorkspaceCommandChain,
} from '../src/lib/workspace/commands'
import { GridState } from '../src/lib/workspace/grid'
import { planMediaChanges, planPlacement, type MediaChange, type ReadMediaFile } from '../src/lib/data/media/mediaChange'
import { stimulusMedium } from '../src/lib/data/engine'
import { NONE } from '../src/lib/data/parts/table'
import { makeDataType, normalizeSegments } from './helpers/dataTypeFixtures'
import { aoisFromRows } from './helpers/aoiTable'
import { stillTrack } from '../src/lib/data/aois/outlines'
import { box } from './helpers/outlines'
import {
  createAoiComparisonGridItem,
  createChainedCommand,
  createEmptyMockMetadata,
  createMockEngine,
  createMockGridStore,
  createMockMetadata,
  createScarfGridItem,
  setMockEngineMetadata,
  type MockEngine,
} from './helpers/workspaceCommandFixtures'

describe('Workspace Command Reversal', () => {
  let mockGridStore: GridState
  let mockEngine: MockEngine
  let reverseCommand: (
    command: WorkspaceCommandChain
  ) => WorkspaceCommandChain | null

  beforeEach(() => {
    vi.clearAllMocks()
    mockEngine = createMockEngine()
    mockGridStore = createMockGridStore()
    reverseCommand = createWorkspaceCommandRegistry(
      mockGridStore,
      mockEngine
    ).reverse
  })

  // ============================================================================
  // 1. General Behavior & Error Cases
  // ============================================================================
  describe('General registry behavior', () => {
    // Reverses through a registry with an error spy: null, and ONE reverse-phase
    // report whose command matches `commandMatch`.
    const expectReverseReportsError = (command: WorkspaceCommandChain, commandMatch: object) => {
      const onRegistryError = vi.fn()
      const result = createWorkspaceCommandRegistry(mockGridStore, mockEngine, onRegistryError).reverse(command)
      expect(result).toBeNull()
      expect(onRegistryError).toHaveBeenCalledTimes(1)
      expect(onRegistryError).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({ phase: 'reverse', command: expect.objectContaining(commandMatch) })
      )
    }

    it('returns null for unknown command types', () => {
      const unknownCommand = {
        type: 'unknownCommand',
        source: 'source',
        chainId: 1,
        isRootCommand: true,
      } as unknown as WorkspaceCommandChain

      expect(reverseCommand(unknownCommand)).toBeNull()
    })

    it('reports updateSettings reversal failures through the registry error callback', () => {
      const update = { type: 'updateSettings', updates: [{ itemId: 999, settings: { timeline: 'relative' } }] } as const
      expectReverseReportsError(createChainedCommand(update), structuredClone(update))
    })

    it('reports unexpected metadata access failures and still returns null', () => {
      Object.defineProperty(mockEngine, 'metadata', {
        get: () => {
          throw new Error('Data store error')
        },
        configurable: true,
      })

      expectReverseReportsError(
        createChainedCommand({ type: 'library.put', library: 'participants', patch: {} }),
        { type: 'library.put' }
      )
    })

    it('does not mutate the command passed to reverse()', () => {
      const command = createChainedCommand({
        type: 'updateSettings',
        updates: [{ itemId: 1, settings: { timeline: 'relative' } }],
      })
      const snapshot = JSON.parse(JSON.stringify(command))

      reverseCommand(command)
      expect(command).toEqual(snapshot)
    })
  })

  // ============================================================================
  // 2. Grid Commands (from workspaceCommandReverse.grid.test.ts)
  // ============================================================================
  describe('Grid layout commands', () => {
    it('reverses addGridItem into removeGridItem', () => {
      const command = createChainedCommand({
        type: 'addGridItem',
        vizType: 'scarf',
        itemId: 123,
      })

      expect(reverseCommand(command)).toEqual(
        createChainedCommand({
          type: 'removeGridItem',
          itemId: 123,
        })
      )
    })

    it('reverses removeGridItem into addGridItem with the current snapshot', () => {
      const command = createChainedCommand({
        type: 'removeGridItem',
        itemId: 1,
      })

      const reversed = reverseCommand(command)
      if (reversed?.type !== 'addGridItem')
        throw new Error('expected an addGridItem reverse')
      expect(reversed).toMatchObject({
        vizType: 'scarf',
        itemId: 1,
        source: 'source',
      })
      // The snapshot IS the store's current item minus the transient
      // redrawTimestamp (registry's toSnapshot); comparing against the store
      // keeps this an undo test, so a new scarf default setting rides along
      // instead of breaking a transcribed literal here.
      const { redrawTimestamp: _transient, ...persisted } =
        mockGridStore.items[0]
      expect(reversed.options).toEqual(persisted)
    })

    it('returns null when reversing a removed item that no longer exists', () => {
      expect(
        reverseCommand(
          createChainedCommand({
            type: 'removeGridItem',
            itemId: 999,
          })
        )
      ).toBeNull()
    })

    it.each([
      {
        label: 'updateLayout',
        command: createChainedCommand({
          type: 'updateLayout',
          updates: [{ itemId: 1, layout: { x: 10, y: 20, w: 8 } }],
        }),
        expected: createChainedCommand({
          type: 'updateLayout',
          updates: [{ itemId: 1, layout: { x: 0, y: 0, w: 6 } }],
        }),
      },
      {
        label: 'updateSettings',
        command: createChainedCommand({
          type: 'updateSettings',
          updates: [
            {
              itemId: 1,
              settings: { timeline: 'relative', timelineStart: 100 },
            },
          ],
        }),
        expected: createChainedCommand({
          type: 'updateSettings',
          updates: [
            {
              itemId: 1,
              settings: { timeline: 'absolute', timelineStart: undefined },
            },
          ],
        }),
      },
    ])('reverses $label using the current item state', ({ command, expected }) => {
      expect(reverseCommand(command)).toEqual(expected)
    })

    it('returns null when reversing updateLayout for a missing item', () => {
      expect(
        reverseCommand(
          createChainedCommand({
            type: 'updateLayout',
            updates: [{ itemId: 999, layout: { x: 10, y: 20 } }],
          })
        )
      ).toBeNull()
    })
  })

  // ============================================================================
  // 3. Metadata & Document Commands (from workspaceCommandReverse.metadata.test.ts)
  // ============================================================================
  describe('Metadata and document commands', () => {
    beforeEach(() => {
      // For metadata reversal, default mockGridStore can be empty.
      mockGridStore = createMockGridStore()
      reverseCommand = createWorkspaceCommandRegistry(
        mockGridStore,
        mockEngine
      ).reverse
    })

    it.each([
      {
        label: 'aoi.put (rename)',
        command: createChainedCommand({
          type: 'aoi.put',
          put: [{ name: 'Face', color: '#FF0000', countBy: 'given', was: 'AOI 1' }],
          remove: [],
        }),
        // The inverse is the patch of what the rename changed: the AOI's record, by id. No part is rewritten.
        expected: createChainedCommand({
          type: 'aoi.restore',
          edit: {
            parts: { items: [{ id: 0, rec: { name: 'AOI 1', color: '#FF0000' } }] },
            aois: [{ id: 0, rec: { countBy: 'given', planned: false, keeps: [], extra: null } }],
          },
        }),
      },
      {
        label: 'library.put (participant rename)',
        command: createChainedCommand({
          type: 'library.put',
          library: 'participants',
          patch: { items: [{ id: 1, rec: { name: 'Anna', color: '' } }] },
        }),
        // The inverse is the record as it is now, by id: nothing else.
        expected: createChainedCommand({
          type: 'library.put',
          library: 'participants',
          patch: { items: [{ id: 1, rec: { name: 'Participant 2', color: '' } }] },
        }),
      },
      {
        label: 'library.put (stimulus order)',
        command: createChainedCommand({
          type: 'library.put',
          library: 'stimuli',
          patch: { order: Uint32Array.of(1, 0) },
        }),
        expected: createChainedCommand({
          type: 'library.put',
          library: 'stimuli',
          patch: { order: Uint32Array.of(0, 1) },
        }),
      },
      {
        label: 'updateSelections (participant)',
        command: createChainedCommand({
          type: 'updateSelections',
          axis: 'participant',
          selections: [],
        }),
        expected: createChainedCommand({
          type: 'updateSelections',
          axis: 'participant',
          selections: [
            {
              id: 1,
              name: 'Group 1',
              members: [1, 2],
            },
          ],
        }),
      },
    ])('reverses $label using the current metadata snapshot', ({ command, expected }) => {
      expect(reverseCommand(command)).toEqual(expected)
    })

    it('reverses a channel change with the inverse patch and the recipes it replaced', () => {
      const { channels, intervalRecipes } = channelsOfRows([[['X', 'X', '#111111'], ['Y', 'Y', '#222222', 'interval', 'X', 'X']]], [[[[10, 0]], []]])
      setMockEngineMetadata(mockEngine, createMockMetadata({ channels, intervalRecipes }))

      expect(
        reverseCommand(
          createChainedCommand({
            type: 'library.put',
            library: 'channels',
            patch: { items: [{ id: 2, rec: { name: 'Z', color: '#333333' } }], order: Uint32Array.of(0, 1, 2), parts: [{ id: 2, rec: { kind: CHANNEL_INTERVAL, name: 'Z', item: 2 } }] },
            recipes: [
              { part: 2, recipe: { start: 'X', end: 'Y' } },
              { part: 1, recipe: { start: 'X', end: 'Z' } },
            ],
          })
        )
      ).toEqual(
        createChainedCommand({
          type: 'library.put',
          library: 'channels',
          patch: { items: [{ id: 2, rec: null }], order: Uint32Array.of(0, 1), parts: [{ id: 2, rec: null }] },
          recipes: [
            { part: 2, recipe: null },
            { part: 1, recipe: { start: 'X', end: 'X' } },
          ],
        })
      )
    })

    it('refuses an AOI command that names no AOI or part of the study', () => {
      expect(
        reverseCommand(
          createChainedCommand({ type: 'aoi.put', put: [{ name: 'Brand', color: '#000', countBy: 'given', was: 'Logo' }], remove: [] })
        )
      ).toBeNull()
      expect(
        reverseCommand(createChainedCommand({ type: 'part.put', moves: [{ part: 999, stimulus: null, aoi: 'AOI 1' }] }))
      ).toBeNull()
    })

    it('reverses a delete with the patch of what went: the AOI, its place and its parts', () => {
      setMockEngineMetadata(
        mockEngine,
        createMockMetadata({
          aois: aoisFromRows([[], [['AOI1', 'AOI 1'], ['AOI2', 'AOI 2'], ['AOI3', 'AOI 1']]], [], undefined, {
            catalog: [
              { name: 'AOI 1', color: '#FF0000', countBy: 'given' },
              { name: 'AOI 2', color: '#00FF00', countBy: 'outline' },
            ],
            selections: [{ id: 1, name: 'G', members: ['AOI 1', 'AOI 2'] }],
          }).aois,
        })
      )
      // Groups hold AOI ids, so they need no patch: the restored id is the same.
      expect(
        reverseCommand(createChainedCommand({ type: 'aoi.put', put: [], remove: ['AOI 1'] }))
      ).toEqual(
        createChainedCommand({
          type: 'aoi.restore',
          edit: {
            parts: {
              items: [{ id: 0, rec: { name: 'AOI 1', color: '#FF0000' } }],
              order: Uint32Array.of(0, 1),
              parts: [
                { id: 0, rec: { kind: 0, name: 'AOI1', item: 0 } },
                { id: 2, rec: { kind: 0, name: 'AOI3', item: 0 } },
              ],
            },
            aois: [{ id: 0, rec: { countBy: 'given', planned: false, keeps: [], extra: null } }],
          },
        })
      )
    })

    it('reverses a reorder with the order only', () => {
      expect(
        reverseCommand(createChainedCommand({ type: 'aoi.order', names: ['AOI 2', 'AOI 1'] }))
      ).toEqual(createChainedCommand({ type: 'aoi.restore', edit: { parts: { order: Uint32Array.of(0, 1) } } }))
    })

    it.each([
      {
        label: 'participants',
        command: createChainedCommand({ type: 'library.put', library: 'participants', patch: {} }),
      },
      {
        label: 'stimuli',
        command: createChainedCommand({ type: 'library.put', library: 'stimuli', patch: {} }),
      },
      {
        label: 'participant selections',
        command: createChainedCommand({ type: 'updateSelections', axis: 'participant', selections: [] }),
      },
    ])('returns an empty change for $label when metadata is empty', ({ command }) => {
      setMockEngineMetadata(mockEngine, createEmptyMockMetadata())
      // The inverse of an empty update is that same empty update.
      expect(reverseCommand(command)).toEqual(command)
    })

    it.each([null, undefined] as const)(
      'returns null for library.put when metadata is %s',
      metadata => {
        setMockEngineMetadata(mockEngine, metadata)

        expect(
          reverseCommand(
            createChainedCommand({
              type: 'library.put',
              library: 'participants',
              patch: {},
            })
          )
        ).toBeNull()
      }
    )
  })
})

// ============================================================================
// 4. Undo round-trip through the bus (real engine + real grid)
// ============================================================================
// The user contract: apply -> undo restores the workspace exactly. One table
// row per command type; the joins and owns of the named libraries have their
// own round-trips in partLibrary.test.ts.
describe('Undo round-trip through the command bus', () => {
  // Every axis carries a non-empty saved selection and stimulus 0 carries two
  // event channels, so each command in the table has real state to restore.
  const makeRoundTripData = () =>
    makeDataType(
      [
        [[[0, 100, 0, 0]], [[0, 50, 0, 0]]],
        [[[10, 20, 0, 0]], []],
      ],
      {
        categories: tableOfRows([
          ['Fixation', 'Fixation', '#000000'],
          ['Saccade', 'Saccade', '#ff00ff'],
        ]),
        participantsSelections: [{ id: 1, name: 'G', members: [0, 1] }],
        stimuliSelections: [{ id: 1, name: 'SG', members: [0] }],
        categoriesSelections: [{ id: 1, name: 'CG', members: [0] }],
        eventsSelections: [{ id: 1, name: 'EG', members: ['X'] }],
        ...channelsOfRows([[['X', 'X', '#111111'], ['Y', 'Y', '#222222']], []], [[[[10, 0]], [[20, 0]]], []]),
        // Outlines sit on media: each stimulus has one, without a file.
        media: blankScreens(2),
      },
      { rows: [[['A', 'A', '#ff0000'], ['B', 'B', '#00ff00']], [['A', 'A', '#ff0000']]], selections: [{ id: 1, name: 'AG', members: ['A', 'B'] }] }
    )

  let engine: DataEngine
  let grid: GridState
  let ws: WorkspaceCommandBus
  let report: Mock<ErrorService['report']>

  beforeEach(() => {
    engine = new DataEngine()
    engine.loadDataset(makeRoundTripData())
    grid = new GridState({ getAvailableColumns: () => 24 })
    grid.items = [createScarfGridItem(), createAoiComparisonGridItem()]
    report = vi.fn<ErrorService['report']>()
    ws = new WorkspaceCommandBus({
      engine,
      errorService: { report },
      grid,
      toastState: { addSuccess: vi.fn(), remove: vi.fn() },
    })
  })

  // Everything the command set can mutate, minus the transient
  // redrawTimestamp; items sorted by id because undoing a removal re-appends.
  const snapshot = () =>
    JSON.parse(
      JSON.stringify({
        data: normalizeSegments(engine.toDataType()!),
        items: [...grid.items]
          .sort((a, b) => a.id - b.id)
          .map(({ redrawTimestamp: _t, ...rest }) => rest),
      })
    )

  const source = 'test.roundTrip'
  const table = (key: 'participants' | 'channels') => {
    const meta = engine.metadata
    if (!meta) throw new Error('no dataset')
    return meta[key]
  }
  const rows: {
    label: string
    command: () => WorkspaceCommand
    mutates?: boolean
  }[] = [
    {
      label: 'aoi.put (rename)',
      command: () => ({ type: 'aoi.put', put: [{ name: 'A renamed', color: '#ff0000', countBy: 'given', was: 'A' }], remove: [], source }),
    },
    {
      // A join moves B's part into A on every stimulus.
      label: 'part.put (join)',
      command: () => ({ type: 'part.put', moves: [{ part: 1, stimulus: null, aoi: 'A' }], source }),
    },
    {
      label: 'aoi.put (colour and counting source)',
      command: () => ({ type: 'aoi.put', put: [{ name: 'A', color: '#0000ff', countBy: 'outline' }], remove: [], source }),
    },
    {
      label: 'aoi.put (delete)',
      command: () => ({ type: 'aoi.put', put: [], remove: ['A'], source }),
    },
    {
      label: 'aoi.order',
      command: () => ({ type: 'aoi.order', names: ['B', 'A'], source }),
    },
    {
      label: 'part.put (one stimulus)',
      command: () => ({ type: 'part.put', moves: [{ part: 0, stimulus: 0, aoi: 'B' }], source }),
    },
    {
      label: 'track.put (a new drawn part)',
      command: () => ({ type: 'track.put', tracks: [{ medium: 1, part: { drawn: 'A', aoi: 'A' }, outlines: [stillTrack(box(5, 5, 4, 4))] }], source }),
    },
    {
      label: 'library.put (participant rename)',
      command: () => ({ type: 'library.put', library: 'participants', patch: renamePatch(table('participants'), 0, 'P0 renamed'), source }),
    },
    {
      label: 'library.put (stimulus order)',
      command: () => ({ type: 'library.put', library: 'stimuli', patch: orderPatch([1, 0]), source }),
    },
    {
      label: 'library.put (a new interval channel with its occurrences)',
      command: () => ({
        type: 'library.put',
        library: 'channels',
        patch: { items: [{ id: 2, rec: { name: 'Z', color: '#333333' } }], order: Uint32Array.of(0, 1, 2), parts: [{ id: 2, rec: { kind: CHANNEL_INTERVAL, name: 'Z', item: 2 } }] },
        occurrences: [{ stimulus: 0, part: 2, buffers: [[5, 0]] }],
        source,
      }),
    },
    {
      // A newer import: supersedes X for P0 on S0 and brings a channel W.
      label: 'events.put (an import entry)',
      command: () => {
        const cells = new EventCellsBuilder()
        cells.add(0, 0, 0, 11, 0)
        cells.add(1, 2, 1, 3, 1)
        return {
          type: 'events.put',
          patch: { items: [{ id: 2, rec: { name: 'W', color: '#444444' } }], order: Uint32Array.of(0, 1, 2), parts: [{ id: 2, rec: { kind: CHANNEL_IMPORTED, name: 'W', item: 2 } }] },
          add: [{ ...cells.build(), id: engine.eventStore.nextId, covers: Uint32Array.of(0, 1) }],
          drop: [],
          source,
        }
      },
    },
    {
      label: 'library.put (channel rename and reorder)',
      command: () => ({ type: 'library.put', library: 'channels', patch: { ...renamePatch(table('channels'), 0, 'X renamed'), ...orderPatch([1, 0]) }, source }),
    },
    {
      label: 'updateSelections (participant)',
      command: () => ({
        type: 'updateSelections',
        axis: 'participant',
        selections: [{ id: 1, name: 'G renamed', members: [0] }],
        source,
      }),
    },
    {
      label: 'updateSelections (stimulus)',
      command: () => ({
        type: 'updateSelections',
        axis: 'stimulus',
        selections: [
          { id: 1, name: 'SG', members: [0] },
          { id: 2, name: 'SG2', members: [1] },
        ],
        source,
      }),
    },
    {
      label: 'updateSelections (category, cleared)',
      command: () => ({
        type: 'updateSelections',
        axis: 'category',
        selections: [],
        source,
      }),
    },
    {
      label: 'updateSelections (event)',
      command: () => ({
        type: 'updateSelections',
        axis: 'event',
        selections: [{ id: 1, name: 'EG', members: ['X', 'Y'] }],
        source,
      }),
    },
    {
      label: 'group.put',
      command: () => ({ type: 'group.put', put: [{ id: 1, name: 'AG renamed', members: ['A'] }], remove: [], source }),
    },
    {
      label: 'noAoi.put',
      command: () => ({ type: 'noAoi.put', name: 'Background', color: '#123456', source }),
    },
    {
      label: 'library.put (eye-movement type rename and colour)',
      command: () => ({ type: 'library.put', library: 'categories', patch: { items: [{ id: 1, rec: { name: 'Saccade renamed', color: '#00ffff' } }] }, source }),
    },
    {
      label: 'updateMetricInstances (cleared)',
      command: () => ({ type: 'updateMetricInstances', instances: [], source }),
    },
    {
      label: 'updateSettings',
      command: () => ({
        type: 'updateSettings',
        updates: [{ itemId: 1, settings: { timeline: 'relative' } }],
        source,
      }),
    },
    {
      // Moves item 1 onto item 2, so the chain includes a collision child;
      // undo must replay the whole chain in reverse.
      label: 'updateLayout (with collision child)',
      command: () => ({
        type: 'updateLayout',
        updates: [{ itemId: 1, layout: { x: 10, y: 6 } }],
        source,
      }),
    },
    {
      label: 'addGridItem',
      command: () => ({ type: 'addGridItem', vizType: 'scarf', itemId: 77, source }),
    },
    {
      label: 'removeGridItem',
      command: () => ({ type: 'removeGridItem', itemId: 2, source }),
    },
    {
      label: 'duplicateGridItems',
      command: () => ({
        type: 'duplicateGridItems',
        itemIds: [1],
        duplicateIds: [55],
        source,
      }),
    },
    {
      label: 'setLayoutState',
      command: () => ({
        type: 'setLayoutState',
        layoutState: grid.items.map(({ redrawTimestamp: _t, ...rest }) => ({
          ...rest,
          y: rest.y + 10,
        })),
        source,
      }),
    },
    {
      label: 'noop',
      command: () => ({ type: 'noop', source }),
      mutates: false,
    },
  ]

  it.each(rows)('$label: undo restores the exact prior state', row => {
    const before = snapshot()

    expect(ws.apply(row.command())).toBe(true)
    const after = snapshot()
    if (row.mutates !== false) expect(after).not.toEqual(before)

    expect(ws.undo()).toBe(true)
    expect(snapshot()).toEqual(before)
    expect(report).not.toHaveBeenCalled()
  })
})

// A custom order must survive apply -> undo: the inverse carries the order as it was.
describe('library.put undo restores a custom order', () => {
  it.each([
    { table: 'stimuli', order: [3, 0, 1, 2] },
    { table: 'participants', order: [2, 0, 1] },
  ] as const)('$table: sort then undo restores the order', ({ table, order }) => {
    const data = makeDataType(
      Array.from({ length: 4 }, () => Array.from({ length: 3 }, () => [[0, 100, 0, 0]]))
    )
    const engine = new DataEngine()
    engine.loadDataset({ ...data, [table]: data[table].apply(orderPatch(order)) })
    const ws = new WorkspaceCommandBus({
      engine,
      errorService: { report: vi.fn() },
      grid: new GridState({ getAvailableColumns: () => 24 }),
      toastState: { addSuccess: vi.fn(), remove: vi.fn() },
    })
    const sorted = [...order].sort((a, b) => a - b)

    expect(ws.apply({ type: 'library.put', library: table, patch: orderPatch(sorted), source: 'test' })).toBe(true)
    expect(Array.from(engine.metadata?.[table].order ?? [])).toEqual(sorted)
    expect(ws.undo()).toBe(true)
    expect(Array.from(engine.metadata?.[table].order ?? [])).toEqual(order)
  })
})

// ============================================================================
// 5. Many stimuli in one command (the AOI modal's "All stimuli" scope)
// ============================================================================
// The reported bug: on a large dataset a bulk edit used to be one root
// command PER stimulus, so a single Undo reverted one stimulus and, past the
// undo cap (50 chains), the oldest stimuli could never be reverted at all.
describe('AOI edits over many stimuli', () => {
  const N = 60 // deliberately above MAX_UNDO_STACK_SIZE
  const makeManyStimuli = () =>
    makeDataType(
      Array.from({ length: N }, () => [[[0, 100, 0, 0]]]),
      {},
      // Every stimulus declares A; B is declared on the first only.
      { rows: Array.from({ length: N }, (_, s) => (s === 0 ? [['A', 'A', '#ff0000'], ['B', 'B', '#00ff00']] : [['A', 'A', '#ff0000']])) }
    )

  it('relabels every stimulus in one command that is ONE undo step restoring all', () => {
    const engine = new DataEngine()
    engine.loadDataset(makeManyStimuli())
    const grid = new GridState({ getAvailableColumns: () => 24 })
    grid.items = [createScarfGridItem()]
    const report = vi.fn<ErrorService['report']>()
    const ws = new WorkspaceCommandBus({
      engine,
      errorService: { report },
      grid,
      toastState: { addSuccess: vi.fn(), remove: vi.fn() },
    })
    const snapshot = () => {
      const data = engine.toDataType()
      if (!data) throw new Error('no data')
      return JSON.parse(JSON.stringify(normalizeSegments(data)))
    }
    const before = snapshot()

    const aois = () => {
      const table = engine.metadata?.aois
      if (!table) throw new Error('no data')
      return table
    }
    const nameOn = (s: number) => aois().parts.itemName[aois().parts.itemOf(s, 0)]
    const moves = Array.from({ length: N }, (_, stimulus) => ({ part: 0, stimulus, aoi: 'B' }))
    expect(ws.apply({ type: 'part.put', moves, source: 'test.many' })).toBe(true)

    for (let s = 0; s < N; s++) expect(nameOn(s)).toBe('B')
    expect(ws.history.undoStack.length).toBe(1)

    expect(ws.undo()).toBe(true)
    expect(snapshot()).toEqual(before)
    for (let s = 0; s < N; s++) expect(nameOn(s)).toBe('A')
    expect(report).not.toHaveBeenCalled()
  })
})

describe('media.put over several stimuli', () => {
  const read = (name: string): ReadMediaFile => ({
    file: { name, mime: 'image/png', lengthUs: Number.NaN, frames: null },
    kind: 'image',
    width: 100,
    height: 50,
    blob: new Blob([new Uint8Array([1])], { type: 'image/png' }),
    timing: null,
  })
  const setup = () => {
    const engine = new DataEngine()
    engine.loadDataset(makeDataType([[[[0, 100, 0, 0]]], [[[0, 100, 0, 0]]]]))
    const grid = new GridState({ getAvailableColumns: () => 24 })
    grid.items = [createScarfGridItem()]
    const report = vi.fn<ErrorService['report']>()
    const addSuccess = vi.fn()
    const ws = new WorkspaceCommandBus({ engine, errorService: { report }, grid, toastState: { addSuccess, remove: vi.fn() } })
    const plan = (changes: MediaChange[]) => {
      const meta = engine.metadata
      const cells = engine.cells
      if (!meta || !cells) throw new Error('no data')
      // Pictures for everyone: one media put.
      const [planned] = planMediaChanges(meta, cells, changes, 'ingest.mediaUpload')
      if (planned?.type !== 'media.put') throw new Error('nothing planned')
      return planned
    }
    return { engine, ws, report, addSuccess, plan }
  }

  it('attaches and replaces in ONE undo step that restores each previous file and its bytes', () => {
    const { engine, ws, report, addSuccess, plan } = setup()
    try {
      // Stimulus 0 already has a picture (as if attached earlier); 1 has none.
      const old = read('old.png')
      engine.applyMedia(plan([{ stimulus: 0, participant: null, file: old }]))

      expect(ws.apply(plan([{ stimulus: 0, participant: null, file: read('new0.png') }, { stimulus: 1, participant: null, file: read('new1.png') }]))).toBe(true)
      expect(stimulusMedium(engine, 0)?.name).toBe('new0.png')
      expect(stimulusMedium(engine, 1)?.name).toBe('new1.png')
      expect(ws.history.undoStack.length).toBe(1)
      // The upload pipeline toasts its own outcome; the bus stays quiet.
      expect(addSuccess).not.toHaveBeenCalled()

      expect(ws.undo()).toBe(true)
      const back = stimulusMedium(engine, 0)
      expect(back?.name).toBe('old.png')
      expect(back && engine.files.getBlob(back.file)).toBe(old.blob)
      expect(stimulusMedium(engine, 1)).toBeNull()
      expect(engine.metadata?.media.isFile(2)).toBe(false)
      expect(engine.files.getBlob(2)).toBeNull()
      expect(report).not.toHaveBeenCalled()
      // A replay says what it reverted: nothing on the canvas may show it.
      expect(addSuccess).toHaveBeenLastCalledWith('Undone: attach pictures to 2 stimuli')
      expect(ws.redo()).toBe(true)
      expect(addSuccess).toHaveBeenLastCalledWith('Redone: attach pictures to 2 stimuli')
      expect(stimulusMedium(engine, 1)?.name).toBe('new1.png')
    } finally {
      engine.files.clear()
    }
  })

  it('places a stimulus as one undo step that restores the placement it had, or none', () => {
    const { engine, ws, plan, addSuccess } = setup()
    engine.applyMedia(plan([{ stimulus: 0, participant: null, file: read('a.png') }]))
    const meta = engine.metadata
    if (!meta) throw new Error('no data')
    const moved = { x: 20, y: 10, width: 200, height: 100 }
    const step = planPlacement(meta, [0], { fit: 'custom', rect: moved }, 'test')
    if (!step) throw new Error('nothing planned')
    expect(ws.apply(step)).toBe(true)
    expect(stimulusMedium(engine, 0)?.region).toEqual(moved)
    expect(ws.undo()).toBe(true)
    expect(addSuccess).toHaveBeenLastCalledWith('Undone: placement of 1 stimulus')
    expect(stimulusMedium(engine, 0)).toMatchObject({ mapping: NONE, region: { x: 0, y: 0, width: 100, height: 50 } })
    expect(ws.redo()).toBe(true)
    expect(stimulusMedium(engine, 0)?.region).toEqual(moved)
    // Its own pixels at the origin again: a chosen rule, kept as a row (no row: not set).
    const own = planPlacement(engine.metadata ?? meta, [0], { fit: 'corner', rect: null }, 'test')
    if (!own) throw new Error('nothing planned')
    expect(own.mappings).toMatchObject([{ id: 0, row: { stimulus: 0, fit: 'corner' } }])
  })
})

describe('removal toast Undo', () => {
  it('undoes the removal, and goes stale and away once a later step exists', () => {
    const engine = new DataEngine()
    engine.loadDataset(makeDataType([[[[0, 100, 0, 0]]]]))
    const grid = new GridState({ getAvailableColumns: () => 24 })
    grid.items = [createScarfGridItem({ id: 1 }), createScarfGridItem({ id: 2, x: 30 })]
    let next = 0
    const addSuccess = vi.fn((_message: string, _action?: ToastAction) => ++next)
    const remove = vi.fn()
    const ws = new WorkspaceCommandBus({
      engine,
      errorService: { report: vi.fn<ErrorService['report']>() },
      grid,
      toastState: { addSuccess, remove },
    })

    ws.apply({ type: 'removeGridItems', itemIds: [1], source: 'workspace' })
    const action = addSuccess.mock.calls.at(-1)?.[1]
    expect(action?.label).toBe('Undo')
    expect(action?.isAvailable?.()).toBe(true)
    action?.onAction()
    expect(grid.items.map(item => item.id).sort()).toEqual([1, 2])

    ws.apply({ type: 'removeGridItems', itemIds: [2], source: 'workspace' })
    const stale = addSuccess.mock.calls.at(-1)?.[1]
    const staleToast = addSuccess.mock.results.at(-1)?.value
    expect(remove).not.toHaveBeenCalledWith(staleToast)
    ws.apply({ type: 'removeGridItems', itemIds: [1], source: 'workspace' })
    expect(stale?.isAvailable?.()).toBe(false)
    // The toast of a removal that is no longer the next Undo goes.
    expect(remove).toHaveBeenCalledWith(staleToast)
    stale?.onAction()
    // The stale button did nothing: item 2 stays removed with item 1.
    expect(grid.items).toHaveLength(0)
  })
})
