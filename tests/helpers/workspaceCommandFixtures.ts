import { writeAoiEdit, type AoiEdit } from '../../src/lib/data/aois/plan'
import { AoiTable } from '../../src/lib/data/aois/table'
import { NO_COLUMNS } from '../../src/lib/data/variables/column'
import { aoisFromRows } from './aoiTable'
import { vi } from 'vitest'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { EventBufferReader } from '$lib/data/binary'
import { EventStore } from '$lib/data/events/store'
import { PartTable, type PartPatch } from '$lib/data/parts/table'
import { MediaTable } from '$lib/data/media/table'
import type { LibraryKey } from '$lib/data/libraries'
import { tableOfRows } from './libraryTables'
import type {
  DataType,
  NoAoiTreatmentType,
  StoredSelection,
} from '$lib/data/types'
import type { WorkspaceCommandChain } from '$lib/workspace/commands'
import type { MetricInstance } from '$lib/metrics'
import type { GridState } from '$lib/workspace/grid'
import type { AllGridTypes, GridItemMap } from '$lib/workspace'
import { createGridItem } from '$lib/workspace/grid/itemFactory'
import { findOptimalPosition } from '$lib/workspace/grid/engine'
import {
  DEFAULT_GRID_CONFIG,
  calculateViewportGridColumns,
} from '$lib/workspace/grid'
import type { ScarfPlotSettings } from '$lib/plots/scarf/types'
import type { AoiComparisonSettings } from '$lib/plots/aoi-comparison/definition'
import type { AoiStreamPlotSettings } from '$lib/plots/aoi-stream/types'

export type MockMetadata = Omit<DataType, 'evidence' | 'events' | 'participantsSelections'> & {
  participantsSelections: StoredSelection<number>[]
}

export type MockEngine = DataEngine & {
  metadata: MockMetadata | null | undefined
}

type GridStoreMock = Partial<GridState> & Pick<GridState, 'items'>
type Mutable<T> = T extends readonly (infer U)[]
  ? Mutable<U>[]
  : T extends Blob | ArrayBufferView // mapping a Blob or a typed array would strip its method signatures
    ? T
    : T extends object
      ? { -readonly [K in keyof T]: Mutable<T[K]> }
      : T

export function createMockMetadata(
  overrides: Partial<MockMetadata> = {}
): MockMetadata {
  return {
    aois: aoisFromRows([
      [],
      [
        ['AOI1', 'AOI 1', '#FF0000'],
        ['AOI2', 'AOI 2', '#00FF00'],
      ],
    ]).aois,
    participantsVariables: NO_COLUMNS,
    participants: tableOfRows([
      ['Participant1', 'Participant 1'],
      ['Participant2', 'Participant 2'],
    ]),
    stimuli: tableOfRows([
      ['Stimulus1', 'Stimulus 1'],
      ['Stimulus2', 'Stimulus 2'],
    ]),
    categories: PartTable.empty(),
    channels: PartTable.empty(),
    intervalRecipes: new Map(),
    classification: null,
    media: MediaTable.empty(),
    participantsSelections: [
      {
        id: 1,
        name: 'Group 1',
        members: [1, 2],
      },
    ],
    metricInstances: [],
    noAoiTreatment: createNoAoiTreatment(),
    isOrdinalOnly: false,
    ...overrides,
  }
}

export function createEmptyMockMetadata(
  overrides: Partial<MockMetadata> = {}
): MockMetadata {
  return createMockMetadata({
    aois: AoiTable.empty(),
    participants: PartTable.empty(),
    stimuli: PartTable.empty(),
    categories: PartTable.empty(),
    participantsSelections: [],
    ...overrides,
  })
}

export function createMockEngine(
  metadata: MockMetadata | null | undefined = createMockMetadata()
): MockEngine {
  const engine = { metadata: null } as unknown as MockEngine
  setMockEngineMetadata(engine, metadata)
  return engine
}

export function setMockEngineMetadata(
  engine: MockEngine,
  metadata: MockMetadata | null | undefined
): void {
  Object.defineProperty(engine, 'metadata', {
    value: metadata,
    writable: true,
    configurable: true,
  })
  // Occurrence buffers live in the engine's binary reader, not metadata —
  // mirror the production split so reader-backed reads (command inverses,
  // selectors) work against the mock.
  const reader = new EventBufferReader(EventStore.empty().current(metadata?.stimuli.partIds ?? 0, metadata?.participants.partIds ?? 0))
  Object.defineProperty(engine, 'getEventReader', {
    value: () => reader,
    writable: true,
    configurable: true,
  })
  // A library change applies its patch to the library's table, as the engine does.
  Object.defineProperty(engine, 'applyLibrary', {
    value: vi.fn((key: LibraryKey, patch: PartPatch) => {
      if (engine.metadata) engine.metadata[key] = engine.metadata[key].apply(patch)
    }),
    writable: true,
    configurable: true,
  })
  // The AOI commands write their edit into the dataset as the engine does,
  // without a reader behind it; a spy lets registry tests assert the edit.
  Object.defineProperty(engine, 'applyAoiEdit', {
    value: vi.fn((edit: AoiEdit) => {
      if (engine.metadata) writeAoiEdit(engine.metadata, edit)
    }),
    writable: true,
    configurable: true,
  })
  // Mirror the production mutator the `updateMetricInstances` handler calls.
  Object.defineProperty(engine, 'setMetricInstances', {
    value: (instances: MetricInstance[]) => {
      if (engine.metadata) engine.metadata.metricInstances = instances
    },
    writable: true,
    configurable: true,
  })
}

export function createMockGridStore(
  items: AllGridTypes[] = createDefaultGridItems()
): GridState {
  const gridStore: GridStoreMock = {
    items,
    triggerRedraw: vi.fn(),
    reset: vi.fn(),
    updateSettings: vi.fn(),
    updateLayout: vi.fn(),
    removeItem: vi.fn(),
    addItem: vi.fn(),
    // The real engine over the fixture's own items: handlers that place
    // something (a duplicated group takes one free area for the lot) are then
    // answered the way production answers them.
    findOptimalPosition: vi.fn((w: number, h: number, referenceItem?) =>
      findOptimalPosition(
        w,
        h,
        items.map(item => ({
          id: item.id,
          x: item.x,
          y: item.y,
          w: item.w,
          h: item.h,
        })),
        calculateViewportGridColumns(DEFAULT_GRID_CONFIG),
        referenceItem
      )
    ),
    resolveItemPositionCollisions: vi.fn(() => []),
  }

  return gridStore as GridState
}

/**
 * Grid items built by the PRODUCTION factory, so fixture items always carry
 * the plot definitions' current default settings (hand-copied defaults here
 * had already drifted). Only test-owned bits are pinned: compact geometry,
 * stable ids, a deterministic redrawTimestamp, and stimulusId 1 (where
 * createMockMetadata puts its AOIs).
 */
export function createScarfGridItem(
  overrides: Partial<Omit<GridItemMap['scarf'], 'settings'>> & {
    settings?: Partial<ScarfPlotSettings>
  } = {}
): GridItemMap['scarf'] {
  const { settings, redrawTimestamp, ...itemOverrides } = overrides
  const item = createGridItem('scarf', {
    type: 'scarf',
    id: 1,
    x: 0,
    y: 0,
    w: 6,
    h: 8,
    min: { w: 4, h: 4 },
    ...itemOverrides,
    settings: { stimulusId: 1, ...settings },
  }) as GridItemMap['scarf']
  item.redrawTimestamp = redrawTimestamp ?? 1
  return item
}

/** See {@link createScarfGridItem}. */
export function createAoiComparisonGridItem(
  overrides: Partial<Omit<GridItemMap['aoiComparison'], 'settings'>> & {
    settings?: Partial<AoiComparisonSettings>
  } = {}
): GridItemMap['aoiComparison'] {
  const { settings, redrawTimestamp, ...itemOverrides } = overrides
  const item = createGridItem('aoiComparison', {
    type: 'aoiComparison',
    id: 2,
    x: 6,
    y: 0,
    w: 6,
    h: 8,
    min: { w: 4, h: 4 },
    ...itemOverrides,
    settings: { stimulusId: 1, ...settings },
  }) as GridItemMap['aoiComparison']
  item.redrawTimestamp = redrawTimestamp ?? 1
  return item
}

/** See {@link createScarfGridItem}. */
export function createAoiStreamGridItem(
  overrides: Partial<Omit<GridItemMap['aoiStreamPlot'], 'settings'>> & {
    settings?: Partial<AoiStreamPlotSettings>
  } = {}
): GridItemMap['aoiStreamPlot'] {
  const { settings, redrawTimestamp, ...itemOverrides } = overrides
  const item = createGridItem('aoiStreamPlot', {
    type: 'aoiStreamPlot',
    id: 3,
    x: 0,
    y: 8,
    w: 6,
    h: 8,
    min: { w: 4, h: 4 },
    ...itemOverrides,
    settings: { stimulusId: 1, ...settings },
  }) as GridItemMap['aoiStreamPlot']
  item.redrawTimestamp = redrawTimestamp ?? 1
  return item
}

export function createDefaultGridItems(): AllGridTypes[] {
  return [createScarfGridItem(), createAoiComparisonGridItem()]
}

export function createChainedCommand<const TCommand extends { type: string }>(
  command: TCommand,
  overrides: Partial<
    Pick<WorkspaceCommandChain, 'source' | 'chainId' | 'isRootCommand'>
  > = {}
): Mutable<TCommand> &
  Pick<WorkspaceCommandChain, 'source' | 'chainId' | 'isRootCommand'> {
  return {
    ...command,
    source: overrides.source ?? 'source',
    chainId: overrides.chainId ?? 1,
    isRootCommand: overrides.isRootCommand ?? true,
  } as Mutable<TCommand> &
    Pick<WorkspaceCommandChain, 'source' | 'chainId' | 'isRootCommand'>
}

function createNoAoiTreatment(): NoAoiTreatmentType {
  return {
    displayedName: 'No AOI',
    color: '#CCCCCC',
  }
}
