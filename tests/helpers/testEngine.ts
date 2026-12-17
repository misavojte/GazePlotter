/**
 * Shared engine fixture for tests that drive metrics/plots/selectors over
 * nested test rows. ONE place owns the dataset SHAPE, so a schema change is
 * an edit here instead of in ~26 hand-rolled per-file fixtures.
 *
 * The engine is a real `DataEngine`: the rows become evidence (one `cell`
 * recording per stimulus and participant, labels as given spans), and the
 * hit index resolves them through the catalog as the app does.
 *
 * Every option defaults to the most common fixture value; a test overrides
 * only what its pin is about.
 */
import { aoisFromRows } from './aoiTable'
import { evidenceOf } from './evidenceFixtures'
import { createDefaultMetricInstances, type MetricInstance } from '../../src/lib/metrics/instances'
import type { Projection } from '../../src/lib/metrics/core/projection'
import { channelsOfRows, tableOfRows } from './libraryTables'
import { DataEngine } from '../../src/lib/data/engine/dataEngine.svelte'
import { EventCellsBuilder, cellParticipants } from '../../src/lib/data/events/store'
import { CAPABILITIES, maskOf } from '../../src/lib/data/capabilities'
import type { Scope } from '../../src/lib/metrics'
import { wholeRecording } from '../../src/lib/data/engine/timeRange'
import type {
  DataType,
  EngineMetadata,
  StoredSelection,
} from '../../src/lib/data/types'
import { MediaTable } from '../../src/lib/data/media/table'
import { NO_COLUMNS } from '../../src/lib/data/variables/column'

/** Every capability bit on: study bits for tests of the metric filters that are not about the data. */
export const ALL_BITS = maskOf(CAPABILITIES.map(c => c.key))

export type TestEngineOptions = {
  /** aois.data rows per stimulus: [originalName, displayedName, color]; null = id gap. */
  aoiData?: (string[] | null)[][]
  aoiOrderVector?: number[][]
  /** Named AOI SELECTIONS (name-keyed, per-plot narrowing via aoiSelectionId). */
  aoiSelections?: StoredSelection<string>[]
  /** [originalName, displayedName] rows. Default: P0..Pn−1 derived from `segments`. */
  participants?: string[][]
  participantsOrderVector?: number[]
  /** [originalName, displayedName] rows. Default: S0..Sn−1, one per segments stimulus. */
  stimuli?: string[][]
  stimuliOrderVector?: number[]
  categories?: string[][]
  /** Named eye-movement-type SELECTIONS (id-keyed, per-plot narrowing via categorySelectionId). */
  categoriesSelections?: StoredSelection<number>[]
  participantsSelections?: StoredSelection<number>[]
  metricInstances?: EngineMetadata['metricInstances']
  /** Channel rows per stimulus: [originalName, displayedName, color?, 'interval'?] (`channelsOfRows`). */
  eventData?: string[][][]
  /** Occurrences `[stimulus][channel][participant]` as flat stride-2 [start, duration, ...]. */
  events?: number[][][][]
  /** Named event SELECTIONS (name-keyed, per-plot narrowing via eventSelectionId). */
  eventsSelections?: StoredSelection<string>[]
  isOrdinalOnly?: boolean
  noAoiTreatment?: { displayedName: string; color: string }
  /** Per-segment [x, y] (or null) parallel to `segments`; turns the gaze point columns on. */
  spatial?: (number[] | null)[][][]
  /** What each stimulus showed (`mediaTable`): a valid point off a picture is Outside. */
  media?: MediaTable
}

/** Engine over ONE participant's segment rows at stimulus 1 (the common fixture). */
export function makeSingleParticipantEngine(
  segments: number[][],
  options: TestEngineOptions = {}
): DataEngine {
  return makeTestEngine([[], [segments]], options)
}

/** Engine over per-participant segment rows at stimulus 1. */
export function makeMultiParticipantEngine(
  perParticipant: number[][][],
  options: TestEngineOptions = {}
): DataEngine {
  return makeTestEngine([[], perParticipant], options)
}

/** One span `[start, end)` as a scope's window (`end` open by default). */
export const span = (start: number, end = Infinity): Float64Array => Float64Array.of(start, end)

/** Scope at stimulus 1, participant 0, the whole trial; override what the pin is about. */
export function makeScope(engine: DataEngine, over: Partial<Scope> = {}): Scope {
  return { engine, stimulusId: 1, participantId: 0, spans: wholeRecording(), ...over }
}

/** A bare instance literal (not createMetricInstance); override what the pin is about. */
export function testInstance(
  baseId: string,
  projection: Projection,
  over: Partial<MetricInstance> = {}
): MetricInstance {
  return { id: 't1', baseId, params: {}, label: '', projection, ...over }
}

/** One stimulus's AOI rows in the `[null, ...rows]` convention (raw id i = names[i - 1]) plus its order. */
export function aoiTable(
  names: string[],
  color = '#000000'
): { data: (string[] | null)[]; order: number[] } {
  return {
    data: [null, ...names.map(n => [n, n, color])],
    order: names.map((_, i) => i + 1),
  }
}

/**
 * Production-realistic single-stimulus engine (STIM = 1): builds the
 * `[null, ...rows]` convention (raw id i == data[1][i]) from `aoiNames`.
 *
 * `aoiNames` controls both AOI count and grouping: repeated names → followers
 * collapse to the first occurrence's rep id.
 */
export function makeGroupedAoiEngine(
  aoiNames: string[],
  segmentsForPid: number[][]
): DataEngine {
  const { data, order } = aoiTable(aoiNames)
  return makeTestEngine([[], [segmentsForPid]], {
    aoiData: [[], data],
    aoiOrderVector: [[], order],
  })
}

/**
 * Build an engine stub over `segments[stimulusId][participantId][segIdx]`
 * rows of `[start, end, categoryId, ...rawAoiIds]` (category 0 = fixation).
 */
export function makeTestEngine(
  segments: number[][][][],
  options: TestEngineOptions = {}
): DataEngine {
  const participantCount = Math.max(
    1,
    ...segments.map(stimulus => stimulus?.length ?? 0)
  )
  const stimulusCount = Math.max(2, segments.length)
  const events = options.events ?? []
  while (events.length < stimulusCount) events.push([])

  const tables = aoisFromRows(
    options.aoiData ?? [[], [null, ['AOI 1', 'AOI 1', 'red'], ['AOI 2', 'AOI 2', 'blue']]],
    options.aoiOrderVector ?? [[], [1, 2]],
    evidenceOf(segments, options.spatial),
    { selections: options.aoiSelections }
  )
  const channelTables = channelsOfRows(options.eventData ?? [], events)
  const metadata: EngineMetadata = {
    isOrdinalOnly: options.isOrdinalOnly ?? false,
    aois: tables.aois,
    categories: tableOfRows(options.categories ?? [['Fixation', 'Fixation', '#000000']]),
    categoriesSelections: options.categoriesSelections ?? [],
    participants: tableOfRows(options.participants ?? Array.from({ length: participantCount }, (_, i) => [`P${i}`]), options.participantsOrderVector ?? []),
    participantsSelections: options.participantsSelections ?? [],
    stimuli: tableOfRows(options.stimuli ?? Array.from({ length: stimulusCount }, (_, i) => [`S${i}`]), options.stimuliOrderVector ?? []),
    noAoiTreatment:
      options.noAoiTreatment ?? { displayedName: 'Outside', color: 'gray' },
    metricInstances: options.metricInstances ?? [],
    channels: channelTables.channels,
    intervalRecipes: channelTables.intervalRecipes,
    classification: null,
    eventsSelections: options.eventsSelections ?? [],
    media: options.media ?? MediaTable.empty(),
  }
  const data: DataType = {
    ...metadata,
    participantsVariables: NO_COLUMNS,
    evidence: tables.evidence,
    events: channelTables.events,
  }
  const engine = new DataEngine()
  engine.loadDataset(data)
  return engine
}

/**
 * The fixture the plot-transformer integration tests share: two AOIs over one
 * participant and one stimulus, with the library's default metrics.
 */
export function makeTwoAoiEngine(segments: number[][][][]): DataEngine {
  return makeTestEngine(segments, {
    aoiData: [
      [
        ['AOI A', 'AOI A', 'red'],
        ['AOI B', 'AOI B', 'blue'],
      ],
    ],
    aoiOrderVector: [[]],
    participants: [['P101', 'Participant 101']],
    participantsOrderVector: [0],
    stimuli: [['Stimulus 1', 'Stimulus 1']],
    stimuliOrderVector: [0],
    metricInstances: createDefaultMetricInstances(),
  })
}

/**
 * Adds an event import of one channel part on one stimulus row, a stride-2
 * buffer per participant row, as adding event files does: per recording row
 * it supersedes what counted there before.
 */
export function addOccurrences(engine: DataEngine, stimulus: number, part: number, buffers: readonly (readonly number[])[]): void {
  const builder = new EventCellsBuilder()
  buffers.forEach((run, p) => builder.addRun(stimulus, part, p, run))
  const cells = builder.build()
  engine.applyEvents({}, [{ ...cells, id: engine.eventStore.nextId, covers: cellParticipants(cells) }], [])
}
