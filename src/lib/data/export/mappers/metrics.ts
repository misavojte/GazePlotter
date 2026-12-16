import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { withFreeSuffix } from '$lib/shared/namePattern'
import { countText } from '$lib/shared/format'
import { reportProgress, type ExportProgress } from '../progress'
import {
  getParticipant,
  getNumberOfFixations,
  getParticipantEndTime,
  getStimulus,
  getAois,
  getStimulusHighestEndTime,
} from '$lib/data/engine'
import {
  queryBatch,
  queryGroup,
  type MetricInstance,
  type MetricResult,
  type AoiSlotInfo,
  type GroupScope,
  formatProjectionReadout,
  instanceReadout,
  defaultInstanceLabel,
  getMetric,
  instanceMatchesContract,
  projectionOutputShape,
  windowLabel,
  windowOf,
} from '$lib/metrics'
import {
  formatNumberForCsv,
  generateCsvString,
  type CsvFormatOptions,
  resolveCsvFormatOptions,
} from '../encoders/csv'
import type { PlotMetricContract } from '$lib/metrics/filters'
import { refusalCause, refusalMessage, unmetNeed } from '$lib/metrics/core/aoiSlots'
import { bitOf } from '$lib/data/capabilities'
import { classificationSources, recordingClassifiedBy } from '$lib/data/eyeMovements/provenance'
import { positionsText } from '$lib/data/library/placementOpen'
import { refusesRange } from '$lib/metrics/core/dsl'
import {
  anchorOccurrences,
  duringText,
  eventRangeText,
  resolveRange,
  type TimeRange,
} from '$lib/data/engine/timeRange'

export const METRIC_EXPORT_CONTRACT_LONG: PlotMetricContract = {
  outputShape: ['scalar', 'aoi-vector', 'aoi-pair-matrix', 'participant-pair-matrix'],
  windowing: 'allowed',
  crossParticipant: 'per-participant',
  multiSelect: true,
}

export const METRIC_EXPORT_CONTRACT_WIDE: PlotMetricContract = {
  outputShape: [
    'scalar',
    'aoi-vector',
    'aoi-pair-matrix',
    'participant-pair-matrix',
  ],
  windowing: 'forbidden',
  crossParticipant: 'per-participant',
  multiSelect: true,
}

/**
 * Whether "every metric" (the app's export as it opens, the CLI's
 * `--metrics all`) includes this instance. A windowed instance is a time
 * series: a row per window outnumbers the rest of the table many times over,
 * so it is exported only when chosen by name.
 */
export const inDefaultExport = (inst: MetricInstance): boolean => inst.projection.kind !== 'windowed'

/** When a base metric's value is empty (undefined), not a number: its own
 *  rule, or that it always has one. */
export const baseEmptyWhen = (baseId: string): string =>
  getMetric(baseId)?.meta.emptyWhen ?? 'Never: what was not observed counts as 0.'

/**
 * The same for an instance, for the codebook. A windowed instance also has no
 * rows for a recording shorter than one window (a partial window is never computed).
 */
export function emptyWhen(inst: MetricInstance): string {
  const rule = baseEmptyWhen(inst.baseId)
  return inst.projection.kind === 'windowed' ? `${rule} A recording shorter than one window has no rows.` : rule
}

/** What each of an instance's params left at Auto stood for: "auto radius = 124", or per stimulus where it differs. */
function autoValues(engine: DataEngine, inst: MetricInstance, stimulusIds: readonly number[]): string[] {
  return (getMetric(inst.baseId)?.meta.params ?? []).flatMap(p => {
    if (!p.auto || (inst.params[p.id] ?? p.default) !== 0) return []
    const found = stimulusIds.flatMap(id => {
      const value = p.auto?.(engine, id) ?? null
      return value === null ? [] : [{ name: getStimulus(engine, id).name, value }]
    })
    if (found.length === 0) return []
    const same = found.every(f => f.value === found[0].value)
    return [`auto ${p.id} = ${same ? found[0].value : found.map(f => `${f.value} on ${f.name}`).join('; ')}`]
  })
}

export type MetricDataExportOptions = {
  fileName: string
  /** Explicit participant selection, in engine order. Participant selections are
   *  presets in the modal, never an export parameter: the export
   *  receives exactly the participants it emits. */
  participantIds: number[]
  stimulusIds: number[]
  /**
   * Conditions of each stimulus as columns right after `Stimulus`, in every
   * layout: the factor names, and for a stimulus their values (empty where it
   * has none). A column is never a metric: its name must not be a table's own
   * (`TABLE_COLUMNS`).
   */
  factors?: { names: string[]; of: (stimulusId: number) => string[] }
  metricInstanceIds: string[]
  format: 'long' | 'wide'
  csvOptions?: CsvFormatOptions
  /**
   * The time ranges, each with rows of its own (see `resolveRange`);
   * none, the whole recording. Several ranges, or one during a lasting event, add the
   * `Time_Range` column.
   */
  ranges?: readonly TimeRange[]
  /**
   * `recording` (default): one row per recording and range. `occurrence`: one per
   * occurrence of the range's start event, by onset as the event library
   * counts them, never joined: row n is the range over the nth occurrence
   * alone, with the `Occurrence` columns.
   */
  rowsPer?: 'recording' | 'occurrence'
  /** Displayed names of the AOIs to compute on, as a plot's AOI selection
   *  does: fixations on the other AOIs count as No AOI. Unset = all AOIs. */
  aoiNames?: ReadonlySet<string>
  /** Leave out the No_AOI and Outside_Stimulus rows and columns, as a plot's
   *  AOIs only toggle does; no other value changes. */
  hideNoAoi?: boolean
  includeCodebook?: boolean
}

/**
 * The identity of one AOI column/row slot: a real (displayed-named) AOI, or one
 * of the synthetic slots (No AOI, Outside, any fixation). Synthetic slots are typed, never name strings, so
 * a real AOI displayed-named "No_AOI" stays distinct from the synthetic one.
 */
type SlotRef =
  | { kind: 'name'; name: string }
  | { kind: 'noAoi' }
  | { kind: 'outside' }
  | { kind: 'anyFixation' }

/** Human-readable slot label (long-format AOI cell, wide-format column stem). */
function slotText(ref: SlotRef): string {
  if (ref.kind === 'name') return ref.name
  return ref.kind === 'noAoi' ? 'No_AOI' : ref.kind === 'outside' ? 'Outside_Stimulus' : 'Any_Fixation'
}

/** Stable key identifying a slot across the long walk and the wide columns. */
function slotKey(ref: SlotRef): string {
  return ref.kind === 'name' ? `name:${ref.name}` : ref.kind
}

/**
 * Wide-format column id for a per-participant cell coordinate. The column
 * builder and the per-row scatter both derive ids through here, so a cell
 * always lands in the column reserved for its coordinate (or nowhere → empty).
 */
function wideColId(
  metricId: string,
  coord: { aoi?: SlotRef; fromAoi?: SlotRef; toAoi?: SlotRef }
): string {
  if (coord.fromAoi && coord.toAoi) {
    return `${metricId}:${slotKey(coord.fromAoi)}>${slotKey(coord.toAoi)}`
  }
  if (coord.aoi) return `${metricId}:${slotKey(coord.aoi)}`
  return metricId
}

/** A slot index → its ref (per-stimulus slot semantics): a vector element, or a matrix row or column. */
function vectorSlotRef(slotIndex: number, slots: AoiSlotInfo, aoiNames: readonly string[]): SlotRef {
  if (slotIndex === slots.noAoiSlot) return { kind: 'noAoi' }
  if (slotIndex === slots.outsideSlot) return { kind: 'outside' }
  if (slotIndex === slots.anyFixationSlot) return { kind: 'anyFixation' }
  return { kind: 'name', name: aoiNames[slotIndex] ?? `Slot_${slotIndex}` }
}

/**
 * One flattened output cell of a per-participant metric result: a value plus
 * whichever coordinates its shape carries (window, AOI slot, matrix pair). This
 * is the SINGLE place that knows how each of the five per-participant shapes
 * unrolls into cells — both the long and wide writers consume it, so a new
 * shape is handled once. The group-level `participant-pair-matrix` diverges
 * between the two formats (upper-triangle pairs vs. full grid) and is walked
 * separately by each; a relational cell reuses this type only for its value +
 * `participantB` label.
 */
/** The rows of a recording for one range: the whole range, or (rows per occurrence) its nth occurrence alone. */
interface Slice {
  rangeIndex: number
  occurrence?: number
}

/** A participant's window in a slice, and the number of its occurrence with rows per occurrence. */
interface SliceWindow {
  spans: Float64Array
  occurrence?: number
}

interface ExportCell {
  window?: { start: number; end: number }
  aoi?: SlotRef
  fromAoi?: SlotRef
  toAoi?: SlotRef
  participantB?: string
  value: number
}

/**
 * Whether a metric fills the Any_Fixation slot with a stimulus-level value.
 * The same flag that admits `pick-any-fixation`; for any other metric the slot
 * holds nothing meaningful (`fixated` left it 0, `relativeTime` 100 %), so the
 * export writes no Any_Fixation row or column for it.
 */
function providesAnyFixation(inst: MetricInstance): boolean {
  return getMetric(inst.baseId)?.meta.providesAnyFixation ?? false
}

function* resultCells(
  result: MetricResult,
  inst: MetricInstance,
  aoiNames: readonly string[]
): Generator<ExportCell> {
  const windowSize = windowOf(inst.projection)?.windowSize ?? 0
  // A slot past the AOIs is written only where it holds values: No AOI and
  // Outside where the result carries them as entries, Any_Fixation where the
  // metric fills it (never in a matrix, whose side ends before it).
  const written = (slots: AoiSlotInfo, side: number) =>
    Array.from({ length: side }, (_, s) => s).filter(s =>
      s === slots.anyFixationSlot ? providesAnyFixation(inst) : s < slots.noAoiSlot || slots.entries.includes(s)
    )
  switch (result.shape) {
    case 'scalar':
      yield { value: result.value }
      return
    case 'aoi-vector':
      for (const s of written(result.slots, result.slots.totalSlots)) {
        yield { aoi: vectorSlotRef(s, result.slots, aoiNames), value: result.values[s] }
      }
      return
    case 'aoi-pair-matrix': {
      const side = result.size
      const slots = written(result.slots, side)
      for (const from of slots) {
        for (const to of slots) {
          yield {
            fromAoi: vectorSlotRef(from, result.slots, aoiNames),
            toAoi: vectorSlotRef(to, result.slots, aoiNames),
            value: result.matrix[from * side + to],
          }
        }
      }
      return
    }
    case 'scalar-timeseries':
      for (let w = 0; w < result.timeline.length; w++) {
        const start = result.timeline[w]
        yield { window: { start, end: start + windowSize }, value: result.values[w] }
      }
      return
    case 'aoi-vector-timeseries': {
      const slots = written(result.slots, result.slots.totalSlots)
      for (let w = 0; w < result.timeline.length; w++) {
        const start = result.timeline[w]
        const vector = result.vectors[w] ?? []
        for (const s of slots) {
          yield {
            window: { start, end: start + windowSize },
            aoi: vectorSlotRef(s, result.slots, aoiNames),
            value: vector[s],
          }
        }
      }
      return
    }
  }
}

/**
 * Unique display label per instance id, in instance order. Collision-proof:
 * a suffixed candidate is re-checked against every name already assigned, so
 * a base label that itself ends in `(n)` can never produce a duplicate.
 * Shared by the mapper and the modal's format preview so the previewed names
 * always equal the exported ones.
 */
export function deduplicateMetricLabels(
  instances: readonly MetricInstance[]
): Map<string, string> {
  const used = new Set<string>()
  const resolved = new Map<string, string>()
  for (const inst of instances) {
    const base = inst.label || defaultInstanceLabel(inst.baseId)
    const candidate = used.has(base) ? withFreeSuffix(base, name => used.has(name)) : base
    used.add(candidate)
    resolved.set(inst.id, candidate)
  }
  return resolved
}

export const KEY_COLUMNS = ['Participant_ID', 'Participant', 'Stimulus'] as const

/**
 * After the stimulus's factors and the range columns: who classified the
 * recording's eye movements (`recordingClassifiedBy`), "Tobii Pro Lab",
 * "GazePlotter I-VT" or "GazePlotter I2MC", so a table that mixes sources
 * says so on each row.
 */
export const CLASSIFIED_BY_COLUMN = 'Classified_By'

/** The columns naming a row's time range and occurrence, after the stimulus's factors. */
const RANGE_COLUMN = 'Time_Range'
const OCCURRENCE_COLUMNS = ['Occurrence', 'Occurrence_Start', 'Occurrence_End'] as const

/** Every column a table can have besides one per metric: a factor may not be named like one. */
export const TABLE_COLUMNS = [
  ...KEY_COLUMNS, RANGE_COLUMN, ...OCCURRENCE_COLUMNS, CLASSIFIED_BY_COLUMN, 'Window_Start', 'Window_End', 'AOI', 'From_AOI', 'To_AOI',
  'Participant_B', 'Metric', 'Unit', 'Value',
] as const

/** Whether a table names each row's range: several ranges, or one during a lasting event (a script reading it then keeps working when a second is added). */
const namesRange = (ranges: readonly TimeRange[]): boolean => ranges.length > 1 || ranges.some(r => duringText(r) !== null)

/** The columns between the stimulus's factors and the metric's own, in both layouts. */
export const rangeColumns = (ranges: readonly TimeRange[] = [], rowsPer: 'recording' | 'occurrence' = 'recording'): string[] => [
  ...(namesRange(ranges) ? [RANGE_COLUMN] : []),
  ...(rowsPer === 'occurrence' ? OCCURRENCE_COLUMNS : []),
]

/** A range as the codebook writes it: its event notation, else ms from time 0, else `full`. */
function rangeNotation(range: TimeRange | undefined): string {
  if (!range) return 'full'
  const start = range.start ?? 0
  const end = range.end ?? 0
  return eventRangeText(range) ?? (start === 0 && end === 0 ? 'full' : `t ∈ [${start}, ${end > 0 ? end : 'max'}] ms`)
}

/** A range as its `Time_Range` cell names it: `During Task 3`, else its notation. */
const rangeCell = (range: TimeRange): string => duringText(range) ?? rangeNotation(range)

/** The codebook's rules for a range over every occurrence, and for rows per occurrence. */
const EVERY_OCCURRENCE_RULES =
  'Over every occurrence, overlapping occurrences are joined and the time between occurrences is left out; durations and counts are summed, shares and rates divide by the time the occurrences cover, visits, transitions and recurrences do not continue from one occurrence into the next, and latencies and first-fixation measures come from the first occurrence only.'
const OCCURRENCE_ROW_RULES =
  'Each row is one occurrence. Where occurrences overlap, the overlap counts in each of their rows, so the rows can sum to more than the recording.'

/** Whether a range takes every occurrence of its start event. */
const takesEvery = (range: TimeRange): boolean => !!range.startEvent && range.startOccurrence === 0

/** Why a range is not one the export can compute, or null. An offset from an event may be negative; a time from time 0 may not. */
function rangeProblem(range: TimeRange): string | null {
  const start = range.start ?? 0
  const end = range.end ?? 0
  if (!Number.isFinite(start) || !Number.isFinite(end) || (start < 0 && !range.startEvent) || (end < 0 && !range.endEvent))
    return 'Time range must be a non-negative number of milliseconds'
  if (!range.startEvent && !range.endEvent && end > 0 && end <= start) return 'Time end must be greater than time start'
  if (range.endOccurrence === 0) return 'Every occurrence is for the start of a range'
  return null
}

const sanitizeColumnName = (name: string): string => name.replace(/\s+/g, '_')

/** Value-column patterns of the wide export per instance, as the modal previews them. */
export function wideFormatColumnPatterns(
  instances: readonly MetricInstance[],
  labelOf: (inst: MetricInstance) => string
): string[] {
  const patterns: string[] = []
  for (const inst of instances) {
    const label = sanitizeColumnName(labelOf(inst))
    const shape = projectionOutputShape(inst.projection)
    if (shape === 'scalar') patterns.push(label)
    else if (shape === 'aoi-vector') patterns.push(`${label}_<AOI>`)
    else if (shape === 'aoi-pair-matrix') patterns.push(`${label}_<From>_to_<To>`)
    else if (shape === 'participant-pair-matrix') patterns.push(`${label}_<Participant>`)
  }
  return patterns
}

/**
 * Column layout of the long-format export, derived from the selected
 * instances' projection shapes. Shared by the mapper and the modal's format
 * preview so the previewed column list always equals the exported one.
 */
export function longFormatMetricColumns(
  instances: readonly MetricInstance[],
  factorNames: readonly string[] = [],
  rangeColumnNames: readonly string[] = []
): {
  header: string[]
  needWindow: boolean
  needAoi: boolean
  needMatrix: boolean
  needParticipantB: boolean
} {
  const shapes = instances.map(inst => projectionOutputShape(inst.projection))
  const needWindow = shapes.some(s => s === 'scalar-timeseries' || s === 'aoi-vector-timeseries')
  const needAoi = shapes.some(s => s === 'aoi-vector' || s === 'aoi-vector-timeseries')
  const needMatrix = shapes.some(s => s === 'aoi-pair-matrix')
  const needParticipantB = shapes.some(s => s === 'participant-pair-matrix')

  const header: string[] = [...KEY_COLUMNS, ...factorNames, ...rangeColumnNames, CLASSIFIED_BY_COLUMN]
  if (needWindow) header.push('Window_Start', 'Window_End')
  if (needAoi) header.push('AOI')
  if (needMatrix) header.push('From_AOI', 'To_AOI')
  if (needParticipantB) header.push('Participant_B')
  header.push('Metric', 'Unit', 'Value')

  return { header, needWindow, needAoi, needMatrix, needParticipantB }
}

/** The recordings the table leaves out for want of a fixation, in words: the app's toast and the CLI's note say it alike. */
export const noFixationText = (count: number) =>
  `${countText(count, 'recording')} with no fixation`

export async function exportMetrics(
  engine: DataEngine,
  options: MetricDataExportOptions,
  onProgress?: ExportProgress
): Promise<{
  dataContent: string
  codebookContent: string | null
  rows: number
  metricCount: number
  stimulusCount: number
  /** Ids of the instances naming an AOI, type, or channel that some stimulus lacks. */
  refMissing: string[]
  /** Recordings left out for having no time range (an event they lack). */
  leftOut: { participant: string; stimulus: string; reason: string }[]
  /** Recordings with no fixation: the participant was not recorded there, so they have no rows. */
  noFixation: { participant: string; stimulus: string }[]
  /** Metrics left out on a stimulus whose exported AOIs refuse them: the full reason, and its cause in a few words. */
  notComputed: { metric: string; stimulus: string; reason: string; cause: string }[]
}> {
  const { decimalSeparator } = resolveCsvFormatOptions(options.csvOptions)
  const ranges: readonly TimeRange[] = options.ranges?.length ? options.ranges : [{}]
  for (const range of ranges) {
    const problem = rangeProblem(range)
    if (problem) throw new Error(problem)
  }
  const perOccurrence = options.rowsPer === 'occurrence'
  const sliceColumns = rangeColumns(options.ranges, options.rowsPer)
  // Recordings with no range (an event they lack), each said once per range.
  const leftOut = new Map<string, { participant: string; stimulus: string; reason: string }>()
  // A participant with no fixation on a stimulus was not recorded there: no rows, since their zeros would read as
  // data. Said once per recording, in the result.
  const noFixation = new Map<string, { participant: string; stimulus: string }>()
  const recorded = (stimulusId: number, participantIds: number[]) =>
    participantIds.filter(id => {
      if (getNumberOfFixations(engine, stimulusId, id) > 0) return true
      noFixation.set(`${stimulusId}|${id}`, {
        participant: getParticipant(engine, id).name,
        stimulus: getStimulus(engine, stimulusId).name,
      })
      return false
    })
  /** Spans from time 0, each clamped to the participant's own recording end (so windowed timelines stay ragged per participant). */
  const cut = (stimulusId: number, participantId: number, spans: Float64Array) => {
    const recordingEnd = getParticipantEndTime(engine, stimulusId, participantId)
    const highestEnd = getStimulusHighestEndTime(engine, stimulusId)
    const kept: number[] = []
    for (let i = 0; i < spans.length; i += 2) {
      const start = Math.max(0, spans[i])
      const end = Math.min(spans[i + 1] < Infinity ? spans[i + 1] : highestEnd, recordingEnd)
      if (end > start) kept.push(start, end)
    }
    return Float64Array.from(kept)
  }
  /** The recording's window over a range, cut, or null without one (said in `leftOut`). */
  const recordingSpans = (stimulusId: number, participantId: number, rangeIndex: number) => {
    const window = resolveRange(engine, stimulusId, participantId, ranges[rangeIndex])
    if (window.ok) return cut(stimulusId, participantId, window.spans)
    leftOut.set(`${rangeIndex}|${stimulusId}|${participantId}`, {
      participant: getParticipant(engine, participantId).name,
      stimulus: getStimulus(engine, stimulusId).name,
      reason: window.reason,
    })
    return null
  }
  /**
   * The rows of one stimulus within its recordings: per range, the recording; with
   * rows per occurrence, each occurrence of a range over every occurrence
   * (as many as the most any of these recordings has), else its one.
   */
  const slicesOf = (stimulusId: number, participantIds: readonly number[]): Slice[] =>
    ranges.flatMap((range, rangeIndex) => {
      if (!perOccurrence || !takesEvery(range) || !range.startEvent) return [{ rangeIndex }]
      let most = 0
      for (const participantId of participantIds) {
        const count = anchorOccurrences(engine, stimulusId, participantId, range.startEvent, range.startShown).occurrences.length
        if (count > most) most = count
      }
      return Array.from({ length: most }, (_, i) => ({ rangeIndex, occurrence: i + 1 }))
    })
  /**
   * One participant's window in a slice: its spans and, with rows per
   * occurrence, the occurrence number. Null where the recording has no window over
   * the range (in `leftOut`), or lacks this occurrence, or it covers no time.
   * A recording left out over every occurrence is left out of each of its rows,
   * so the participants are the same both ways.
   */
  const windowOf = (stimulusId: number, participantId: number, slice: Slice): SliceWindow | null => {
    const whole = recordingSpans(stimulusId, participantId, slice.rangeIndex)
    if (!whole) return null
    if (!perOccurrence) return { spans: whole }
    const range = ranges[slice.rangeIndex]
    if (slice.occurrence !== undefined) {
      const one = resolveRange(engine, stimulusId, participantId, { ...range, startOccurrence: slice.occurrence })
      return one.ok ? { spans: cut(stimulusId, participantId, one.spans), occurrence: slice.occurrence } : null
    }
    if (!range.startEvent) return { spans: whole }
    const n = range.startOccurrence ?? 1
    const occurrence = n === -1 ? anchorOccurrences(engine, stimulusId, participantId, range.startEvent, range.startShown).occurrences.length : n
    return { spans: whole, occurrence }
  }
  /** A row's range and occurrence cells, as `rangeColumns` names them. */
  const sliceCells = (slice: Slice, window: SliceWindow): string[] => {
    const cells = namesRange(ranges) ? [rangeCell(ranges[slice.rangeIndex])] : []
    if (!perOccurrence) return cells
    const bound = (v: number | undefined) => (v === undefined ? '' : formatNumberForCsv(v, decimalSeparator))
    return [...cells, window.occurrence?.toString() ?? '', bound(window.spans[0]), bound(window.spans.at(-1))]
  }
  // Per recording, who classified its eye movements ('' for a cell without a recording), and the methods paragraph the codebook carries.
  const sources = engine.evidence && engine.metadata ? classificationSources(engine.evidence, engine.gazeSources, engine.metadata.classification, engine.recordingCapabilities) : null
  const classifiedBy = sources ? sources.recordings.map(source => recordingClassifiedBy(source, sources.setting)) : []
  const classifiedByOf = (stimulusId: number, participantId: number) => classifiedBy[engine.cells?.recording(stimulusId, participantId) ?? -1] ?? ''
  const includeCodebook = !!options.includeCodebook
  // Passed where a plot passes its selection id; getAois resolves either.
  const aoiSelectionId = options.aoiNames
  const hideNoAoi = !!options.hideNoAoi
  const keepCell = (cell: ExportCell) =>
    !hideNoAoi || ![cell.aoi, cell.fromAoi, cell.toAoi].some(ref => ref?.kind === 'noAoi' || ref?.kind === 'outside')

  const selectedInstances = options.metricInstanceIds
    .map(id => engine.metadata?.metricInstances.find(i => i.id === id))
    .filter((inst): inst is MetricInstance => !!inst)

  // The format's contract is enforced HERE, not only in the modal UI: an
  // incompatible instance is an explicit error, never a silently missing
  // column (request === result, and no discarded windowed computation).
  const contract =
    options.format === 'long' ? METRIC_EXPORT_CONTRACT_LONG : METRIC_EXPORT_CONTRACT_WIDE
  const incompatible = selectedInstances.filter(
    inst => !instanceMatchesContract(inst, contract, engine.studyBits)
  )
  if (incompatible.length > 0) {
    const names = incompatible
      .map(inst => inst.label || defaultInstanceLabel(inst.baseId))
      .join(', ')
    throw new Error(`Not exportable in ${options.format} format: ${names}`)
  }

  const resolvedLabels = deduplicateMetricLabels(selectedInstances)
  // A metric the exported AOIs of a stimulus refuse (`unmetNeed`: they share
  // fixations, or when one is visible is not known) has no answer there: it
  // gets no rows (empty cells in wide), and the result says which and why, as
  // for a plot.
  const notComputed = new Map<string, { metric: string; stimulus: string; reason: string; cause: string }>()
  const computableOn = (instances: MetricInstance[], stimulusId: number) =>
    instances.filter(inst => {
      const refusal = unmetNeed(engine, inst, stimulusId, aoiSelectionId)
      if (!refusal) return true
      notComputed.set(`${inst.id}|${stimulusId}`, {
        metric: resolvedLabels.get(inst.id) ?? inst.label,
        stimulus: getStimulus(engine, stimulusId).name,
        reason: refusalMessage(refusal, getAois(engine, stimulusId, aoiSelectionId).map(a => a.name), null),
        cause: refusalCause(refusal),
      })
      return false
    })
  // A metric that compares one stretch of gaze per participant has no value
  // over every occurrence (`refusesRange`): an empty column, said as above.
  const computableOver = <T extends MetricInstance>(instances: T[], stimulusId: number, slice: Slice) =>
    slice.occurrence !== undefined
      ? instances
      : instances.filter(inst => {
          const reason = refusesRange(getMetric(inst.baseId)?.meta ?? {}, ranges[slice.rangeIndex])
          if (!reason) return true
          notComputed.set(`${inst.id}|${stimulusId}|${slice.rangeIndex}`, {
            metric: resolvedLabels.get(inst.id) ?? inst.label,
            stimulus: getStimulus(engine, stimulusId).name,
            reason,
            cause: 'over every occurrence',
          })
          return false
        })
  const refMissingMap = new Map<string, boolean>()
  const dataRows: string[][] = []

  const relationalInstances = selectedInstances.filter(
    inst => projectionOutputShape(inst.projection) === 'participant-pair-matrix'
  )
  const perParticipantInstances = selectedInstances.filter(
    inst => projectionOutputShape(inst.projection) !== 'participant-pair-matrix'
  )
  let count = 0
  const total = options.stimulusIds.length * options.participantIds.length

  /** Each instance's result for one participant over a window, a missing reference noted. */
  const participantResults = (stimulusId: number, participantId: number, spans: Float64Array, instances: MetricInstance[]) => {
    const batch = queryBatch(instances, { engine, stimulusId, participantId, spans, aoiSelectionId })
    return instances.flatMap(inst => {
      const result = batch.get(inst.id)
      if (!result) return []
      if (result.provenance.refMissing) refMissingMap.set(inst.id, true)
      return [{ inst, result }]
    })
  }

  /** Each relational instance's participant-pair matrix on one stimulus in
   *  one slice, a missing reference noted. Group-level: computed once per slice. */
  const pairMatrices = (stimulusId: number, slice: Slice, participantIds: number[], instances: MetricInstance[]) => {
    if (instances.length === 0) return []
    const kept: number[] = []
    const offsets: number[] = [0]
    const packed: number[] = []
    for (const pid of participantIds) {
      const window = windowOf(stimulusId, pid, slice)
      if (!window) continue
      kept.push(pid)
      packed.push(...window.spans)
      offsets.push(packed.length / 2)
    }
    const range = ranges[slice.rangeIndex]
    const groupScope: GroupScope = {
      engine,
      stimulusId,
      ranges: { participantIds: kept, offsets: Uint32Array.from(offsets), spans: Float64Array.from(packed) },
      range: slice.occurrence === undefined ? range : { ...range, startOccurrence: slice.occurrence },
      aoiSelectionId,
    }
    return instances.flatMap(inst => {
      const result = queryGroup(inst, groupScope)
      if (result.shape !== 'participant-pair-matrix') return []
      if (result.provenance.refMissing) refMissingMap.set(inst.id, true)
      return [{ inst, result }]
    })
  }

  if (options.format === 'long') {
    const cols = longFormatMetricColumns(selectedInstances, options.factors?.names, sliceColumns)
    const { header } = cols
    // The stimulus's own columns: its name, then its factors.
    const stimulusCells = (stimulusId: number) => [
      getStimulus(engine, stimulusId).name,
      ...(options.factors?.of(stimulusId) ?? []),
    ]

    // One row builder for every shape: the fixed key columns, then only the
    // coordinate columns this export reserves, then the metric/unit/value tail.
    const pushRow = (
      participantId: number,
      participantName: string,
      stimulus: string[],
      label: string,
      unit: string,
      cell: ExportCell
    ) => {
      const row = [participantId.toString(), participantName, ...stimulus]
      if (cols.needWindow) {
        row.push(
          cell.window ? cell.window.start.toString() : '',
          cell.window ? cell.window.end.toString() : ''
        )
      }
      if (cols.needAoi) row.push(cell.aoi ? slotText(cell.aoi) : '')
      if (cols.needMatrix) {
        row.push(cell.fromAoi ? slotText(cell.fromAoi) : '', cell.toAoi ? slotText(cell.toAoi) : '')
      }
      if (cols.needParticipantB) row.push(cell.participantB ?? '')
      row.push(label, unit, formatNumberForCsv(cell.value, decimalSeparator))
      dataRows.push(row)
    }

    for (const stimulusId of options.stimulusIds) {
      const stimulusName = getStimulus(engine, stimulusId).name
      const participantIds = recorded(stimulusId, options.participantIds)
      const aoiNames = getAois(engine, stimulusId, aoiSelectionId).map(a => a.name)
      const perParticipantHere = computableOn(perParticipantInstances, stimulusId)
      const relationalHere = computableOn(relationalInstances, stimulusId)
      const slices = slicesOf(stimulusId, participantIds)

      // Per-participant metrics: each result flattens to cells via resultCells.
      for (const participantId of participantIds) {
        count++
        const participantName = getParticipant(engine, participantId).name

        await reportProgress(onProgress, count, total, `Computing metrics for ${participantName} · ${stimulusName}`)

        for (const slice of slices) {
          const window = windowOf(stimulusId, participantId, slice)
          if (!window) continue
          const keys = [...stimulusCells(stimulusId), ...sliceCells(slice, window), classifiedByOf(stimulusId, participantId)]
          const instances = computableOver(perParticipantHere, stimulusId, slice)
          for (const { inst, result } of participantResults(stimulusId, participantId, window.spans, instances)) {
            const label = resolvedLabels.get(inst.id) ?? inst.label
            for (const cell of resultCells(result, inst, aoiNames)) {
              if (keepCell(cell)) pushRow(participantId, participantName, keys, label, result.unit, cell)
            }
          }
        }
      }

      // Relational metrics are group-level: the upper triangle of the
      // participant×participant matrix, one row per unordered pair.
      for (const slice of slices) {
        for (const { inst, result } of pairMatrices(stimulusId, slice, participantIds, computableOver(relationalHere, stimulusId, slice))) {
          const label = resolvedLabels.get(inst.id) ?? inst.label
          const size = result.size
          const names = result.participantIds.map(id => getParticipant(engine, id).name)

          for (let i = 0; i < size; i++) {
            // The row is participant A's: its range and occurrence cells.
            const window = windowOf(stimulusId, result.participantIds[i], slice)
            if (!window) continue
            const keys = [...stimulusCells(stimulusId), ...sliceCells(slice, window), classifiedByOf(stimulusId, result.participantIds[i])]
            for (let j = i + 1; j < size; j++) {
              pushRow(result.participantIds[i], names[i], keys, label, result.unit, {
                participantB: names[j],
                value: result.matrix[i * size + j],
              })
            }
          }
        }
      }
    }

    return buildResponse(generateCsvString(header, dataRows, options.csvOptions))
  } else {
    // WIDE format
    //
    // A relational metric IS a matrix over participants, so its wide layout
    // is the matrix grid: the row is participant A, one column per
    // participant B (the layout the former standalone scanpath-similarity
    // export produced). Values are emitted verbatim from the group result,
    // including the diagonal.
    const pairColId = (metricId: string, participantId: number) => `${metricId}:pair:${participantId}`

    // Union of displayed AOI names across the selected stimuli, in first-seen
    // order (stable, selection-order dependent). Computed ONCE.
    const unionAoiNames: string[] = []
    {
      const seen = new Set<string>()
      for (const stimulusId of options.stimulusIds) {
        for (const aoi of getAois(engine, stimulusId, aoiSelectionId)) {
          if (!seen.has(aoi.name)) {
            seen.add(aoi.name)
            unionAoiNames.push(aoi.name)
          }
        }
      }
    }

    // Column axis for relational (participant-pair) metrics: the explicit
    // participant selection (deduplicated defensively).
    const unionParticipantIds = Array.from(new Set(options.participantIds))

    // The rows first, as values by column id: an instance gets a column for
    // a slot past the AOIs (No_AOI, Outside_Stimulus, Any_Fixation) only
    // where some of its results carry that slot, so the columns follow them.
    const carried = new Map<string, Set<SlotRef['kind']>>()
    const wideRows: { keys: string[]; values: Map<string, number> }[] = []

    for (const stimulusId of options.stimulusIds) {
      const stimulusName = getStimulus(engine, stimulusId).name
      const participantIds = recorded(stimulusId, options.participantIds)
      const aoiNames = getAois(engine, stimulusId, aoiSelectionId).map(a => a.name)
      const perParticipantHere = computableOn(perParticipantInstances, stimulusId)
      const relationalHere = computableOn(relationalInstances, stimulusId)
      const slices = slicesOf(stimulusId, participantIds)

      // Relational results are group-level: computed ONCE per slice, then
      // read per row. `indexByPid` avoids an indexOf per cell.
      const relationalResults = slices.map(slice =>
        pairMatrices(stimulusId, slice, participantIds, computableOver(relationalHere, stimulusId, slice)).map(({ inst, result }) => ({
          metricId: inst.id,
          matrix: result.matrix,
          size: result.size,
          indexByPid: new Map(result.participantIds.map((pid, idx) => [pid, idx])),
        }))
      )

      for (const participantId of participantIds) {
        count++
        const participantName = getParticipant(engine, participantId).name

        await reportProgress(onProgress, count, total, `Computing metrics for ${participantName} · ${stimulusName}`)

        slices.forEach((slice, sliceIndex) => {
          const window = windowOf(stimulusId, participantId, slice)
          if (!window) return
          // Each per-participant result's cells by column id. A union column
          // with no cell this stimulus (AOI absent here) stays empty. Wide
          // forbids windowing, so no result carries a window.
          const values = new Map<string, number>()
          const instances = computableOver(perParticipantHere, stimulusId, slice)
          for (const { inst, result } of participantResults(stimulusId, participantId, window.spans, instances)) {
            let kinds = carried.get(inst.id)
            if (!kinds) carried.set(inst.id, (kinds = new Set()))
            for (const cell of resultCells(result, inst, aoiNames)) {
              if (!keepCell(cell)) continue
              values.set(wideColId(inst.id, cell), cell.value)
              for (const ref of [cell.aoi, cell.fromAoi, cell.toAoi]) if (ref && ref.kind !== 'name') kinds.add(ref.kind)
            }
          }
          for (const rel of relationalResults[sliceIndex]) {
            const idxA = rel.indexByPid.get(participantId)
            if (idxA === undefined) continue
            for (const pid of unionParticipantIds) {
              const idxB = rel.indexByPid.get(pid)
              if (idxB !== undefined) values.set(pairColId(rel.metricId, pid), rel.matrix[idxA * rel.size + idxB])
            }
          }

          wideRows.push({
            keys: [
              participantId.toString(),
              participantName,
              stimulusName,
              ...(options.factors?.of(stimulusId) ?? []),
              ...sliceCells(slice, window),
              classifiedByOf(stimulusId, participantId),
            ],
            values,
          })
        })
      }
    }

    // Column identity is by AOI displayedName: same displayedName = the same
    // functional AOI, within a stimulus (the engine's `getAois` already merges
    // and dedupes by displayed name) and ACROSS stimuli (the app's
    // user-controlled-naming paradigm: a "Face" column collects Face from
    // every selected stimulus). The No_AOI, Outside_Stimulus and Any_Fixation
    // columns are typed slots, not name strings, so a real AOI
    // displayed-named "No_AOI" keeps its own column instead of hijacking the
    // synthetic one.
    const PAST_AOIS = ['noAoi', 'outside', 'anyFixation'] as const
    const slotRefs = (metricId: string): SlotRef[] => [
      ...unionAoiNames.map(name => ({ kind: 'name', name }) as const),
      ...PAST_AOIS.filter(kind => carried.get(metricId)?.has(kind)).map(kind => ({ kind })),
    ]
    const rawColumns: { id: string; header: string }[] = []
    for (const inst of selectedInstances) {
      const label = resolvedLabels.get(inst.id) ?? inst.label
      const shape = projectionOutputShape(inst.projection)

      if (shape === 'scalar') {
        rawColumns.push({ id: inst.id, header: label })
      } else if (shape === 'aoi-vector') {
        for (const aoi of slotRefs(inst.id)) {
          rawColumns.push({ id: wideColId(inst.id, { aoi }), header: `${label}_${slotText(aoi)}` })
        }
      } else if (shape === 'aoi-pair-matrix') {
        const refs = slotRefs(inst.id)
        for (const fromAoi of refs) {
          for (const toAoi of refs) {
            rawColumns.push({
              id: wideColId(inst.id, { fromAoi, toAoi }),
              header: `${label}_${slotText(fromAoi)}_to_${slotText(toAoi)}`,
            })
          }
        }
      } else if (shape === 'participant-pair-matrix') {
        for (const pid of unionParticipantIds) {
          rawColumns.push({ id: pairColId(inst.id, pid), header: `${label}_${getParticipant(engine, pid).name}` })
        }
      }
    }

    // Collision-proof header dedup: every suffixed candidate is re-checked
    // against ALL names already taken (including the fixed key columns), so a
    // base that itself ends in `_2` can never yield a duplicate header.
    const wideHeader: string[] = [...KEY_COLUMNS, ...(options.factors?.names ?? []), ...sliceColumns, CLASSIFIED_BY_COLUMN]
    const usedHeaders = new Set<string>(wideHeader)
    for (const col of rawColumns) {
      const base = sanitizeColumnName(col.header)
      let candidate = base
      for (let n = 2; usedHeaders.has(candidate); n++) candidate = `${base}_${n}`
      usedHeaders.add(candidate)
      wideHeader.push(candidate)
    }

    for (const row of wideRows) {
      dataRows.push([
        ...row.keys,
        ...rawColumns.map(col => {
          const value = row.values.get(col.id)
          return value === undefined ? '' : formatNumberForCsv(value, decimalSeparator)
        }),
      ])
    }

    return buildResponse(generateCsvString(wideHeader, dataRows, options.csvOptions))
  }

  function buildResponse(dataContent: string) {
    let codebookContent: string | null = null
    if (includeCodebook) {
      // Metric_ID joins a table row to its instance in the operations (metric <id> = ...).
      const codebookHeader = [
        'Metric',
        'Metric_ID',
        'Base_Metric',
        'Base_Id',
        'Unit',
        'Measurement_Class',
        'Parameters',
        'Projection',
        'Window',
        'Output_Shape',
        'Empty_When',
        'Time_Range',
        'AOIs',
        'Participants',
        'Stimuli',
        'AOI_Missing',
        'Precision',
        'Classification',
      ]

      const participantNames = options.participantIds
        .map(id => getParticipant(engine, id).name)
        .join(', ')
      const outside = (engine.bitsOver(options.stimulusIds) & bitOf('stimulusSize')) !== 0
      const aoisUsed =
        (options.aoiNames ? Array.from(options.aoiNames).join('; ') : 'All') +
        (hideNoAoi ? (outside ? ' (No_AOI and Outside_Stimulus left out)' : ' (No_AOI left out)') : '')
      const stimuliNames = options.stimulusIds
        .map(id => getStimulus(engine, id).name)
        .join(', ')

      // One cell for every metric: the ranges, then the rules they bring.
      const timeRangeStr = [
        (options.ranges?.length ? options.ranges : [undefined]).map(rangeNotation).join('; '),
        ...(ranges.some(takesEvery) ? [EVERY_OCCURRENCE_RULES] : []),
        ...(perOccurrence ? [OCCURRENCE_ROW_RULES] : []),
      ].join(' ')
      // Why a metric's column is empty over the range taking every occurrence (recording rows).
      const refused = (inst: MetricInstance) =>
        perOccurrence ? null : ranges.map(range => refusesRange(getMetric(inst.baseId)?.meta ?? {}, range)).find(Boolean) ?? null

      const cbRows: string[][] = []

      for (const inst of selectedInstances) {
        const metric = getMetric(inst.baseId)
        const deDupLabel = resolvedLabels.get(inst.id) ?? inst.label
        const isRefMissing = refMissingMap.get(inst.id) === true

        let windowStr = ''
        if (inst.projection.kind === 'windowed') {
          windowStr = windowLabel(inst.projection.window, metric?.meta.windowUnit ?? 'ms')
        }


        cbRows.push([
          deDupLabel,
          inst.id,
          metric?.meta.label ?? '',
          inst.baseId,
          metric?.meta.unit ?? '',
          metric?.meta.measurementClass ?? '',
          // instanceReadout includes the summary statistic + reduction; params
          // alone can't distinguish median/max/min in the codebook.
          [...instanceReadout(inst), ...autoValues(engine, inst, options.stimulusIds)].join(', '),
          formatProjectionReadout(inst) ?? '',
          windowStr,
          projectionOutputShape(inst.projection),
          [emptyWhen(inst), ...(refused(inst) ? [refused(inst)] : [])].join(' '),
          timeRangeStr,
          aoisUsed,
          participantNames,
          stimuliNames,
          isRefMissing.toString(),
          // The rule of the CSV writer: what float32 storage holds.
          '7 significant digits',
          // The methods paragraph of the eye movements the metrics read, as the Classification page gives it, and what is not known of the gaze positions.
          [sources?.methods, positionsText(engine, options.stimulusIds)].filter(Boolean).join(' '),
        ])
      }

      codebookContent = generateCsvString(codebookHeader, cbRows, options.csvOptions)
    }

    return {
      dataContent,
      codebookContent,
      rows: dataRows.length,
      metricCount: selectedInstances.length,
      stimulusCount: options.stimulusIds.length,
      refMissing: [...refMissingMap.keys()],
      leftOut: [...leftOut.values()],
      noFixation: [...noFixation.values()],
      notComputed: [...notComputed.values()],
    }
  }
}

/** The metrics the table leaves out where the AOIs refuse them, in words, with the first one's cause: the app's toast and the CLI's note say it alike. */
export const notComputedText = (list: readonly { metric: string; stimulus: string; cause: string }[]) =>
  `${list[0]?.metric ?? ''} on ${list[0]?.stimulus ?? ''}${list.length > 1 ? ` and ${list.length - 1} more` : ''} not computed, ${list[0]?.cause ?? ''}`
