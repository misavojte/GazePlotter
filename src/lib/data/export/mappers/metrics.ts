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
  type Scope,
  type GroupScope,
  formatProjectionReadout,
  instanceReadout,
  defaultInstanceLabel,
  getMetric,
  instanceMatchesContract,
  projectionOutputShape,
  windowLabel,
  windowOf,
  reduceFinite,
  resolveReduction,
} from '$lib/metrics'
import { sampleSd } from '$lib/metrics/core/numeric'
import {
  formatNumberForCsv,
  generateCsvString,
  type CsvFormatOptions,
  resolveCsvFormatOptions,
} from '../encoders/csv'
import type { PlotMetricContract } from '$lib/metrics/filters'
import { eventRangeText, resolveTimeWindow, type EventPoint, type TimeRange } from '$lib/data/engine/timeWindow'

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
 * rows for a trial shorter than one window (a partial window is never computed).
 */
export function emptyWhen(inst: MetricInstance): string {
  const rule = baseEmptyWhen(inst.baseId)
  return inst.projection.kind === 'windowed' ? `${rule} A trial shorter than one window has no rows.` : rule
}

export type MetricDataExportOptions = {
  fileName: string
  /** Explicit participant selection, in engine order. Participant selections are
   *  presets in the modal, never an export parameter: the export
   *  receives exactly the participants it emits. */
  participantIds: number[]
  /**
   * Long format only: one row per group and stimulus where there would be one
   * per participant. The value is the metric's reduction across the group's
   * participants (the mean of their values or their sum: the instance's, else
   * the metric's default), the same as a plot that reduces across participants
   * draws, named in `Reduction`, with `N` (participants with a value) and `SD`.
   */
  groups?: { name: string; participantIds: number[] }[]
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
  /** ms from time 0, or, with `startEvent`/`endEvent`, from that event's first
   *  onset in each trial (see `resolveTimeWindow`). `timeEnd` 0 = open. */
  timeStart?: number
  timeEnd?: number
  startEvent?: string
  endEvent?: string
  /** Which occurrence (1-based, -1 = last) and point of it; see `TimeRange`. */
  startOccurrence?: number
  endOccurrence?: number
  startPoint?: EventPoint
  endPoint?: EventPoint
  /** Displayed names of the AOIs to compute on, as a plot's AOI selection
   *  does: fixations on the other AOIs count as No AOI. Unset = all AOIs. */
  aoiNames?: ReadonlySet<string>
  /** Leave out the No_AOI rows and columns, as a plot's Hide No AOI toggle
   *  does; no other value changes. */
  hideNoAoi?: boolean
  includeCodebook?: boolean
}

/**
 * The identity of one AOI column/row slot: a real (displayed-named) AOI, or one
 * of the two synthetic slots. Synthetic slots are typed, never name strings, so
 * a real AOI displayed-named "No_AOI" stays distinct from the synthetic one.
 */
type SlotRef =
  | { kind: 'name'; name: string }
  | { kind: 'noAoi' }
  | { kind: 'anyFixation' }

/** Human-readable slot label (long-format AOI cell, wide-format column stem). */
function slotText(ref: SlotRef): string {
  return ref.kind === 'name' ? ref.name : ref.kind === 'noAoi' ? 'No_AOI' : 'Any_Fixation'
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

/** An aoi-vector slot index → its ref (per-stimulus slot semantics). */
function vectorSlotRef(slotIndex: number, slots: AoiSlotInfo, aoiNames: readonly string[]): SlotRef {
  if (slotIndex === slots.noAoiSlot) return { kind: 'noAoi' }
  if (slotIndex === slots.anyFixationSlot) return { kind: 'anyFixation' }
  return { kind: 'name', name: aoiNames[slotIndex] ?? `Slot_${slotIndex}` }
}

/** A matrix slot index → its ref (matrices carry No_AOI but never Any_Fixation). */
function matrixSlotRef(slotIndex: number, aoiNames: readonly string[]): SlotRef {
  if (slotIndex === aoiNames.length) return { kind: 'noAoi' }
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
  const skipSlot = (s: number, slots: AoiSlotInfo) =>
    s === slots.anyFixationSlot && !providesAnyFixation(inst)
  switch (result.shape) {
    case 'scalar':
      yield { value: result.value }
      return
    case 'aoi-vector':
      for (let s = 0; s < result.slots.totalSlots; s++) {
        if (skipSlot(s, result.slots)) continue
        yield { aoi: vectorSlotRef(s, result.slots, aoiNames), value: result.values[s] }
      }
      return
    case 'aoi-pair-matrix': {
      const side = result.size
      for (let from = 0; from < side; from++) {
        for (let to = 0; to < side; to++) {
          yield {
            fromAoi: matrixSlotRef(from, aoiNames),
            toAoi: matrixSlotRef(to, aoiNames),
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
    case 'aoi-vector-timeseries':
      for (let w = 0; w < result.timeline.length; w++) {
        const start = result.timeline[w]
        const vector = result.vectors[w] ?? []
        for (let s = 0; s < result.slots.totalSlots; s++) {
          if (skipSlot(s, result.slots)) continue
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

/** Every column a table can have besides one per metric: a factor may not be named like one. */
export const TABLE_COLUMNS = [
  ...KEY_COLUMNS, 'Window_Start', 'Window_End', 'AOI', 'From_AOI', 'To_AOI',
  'Participant_B', 'Metric', 'Unit', 'Value', 'Selection', 'Reduction', 'N', 'SD',
] as const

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
  factorNames: readonly string[] = []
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

  const header: string[] = [...KEY_COLUMNS, ...factorNames]
  if (needWindow) header.push('Window_Start', 'Window_End')
  if (needAoi) header.push('AOI')
  if (needMatrix) header.push('From_AOI', 'To_AOI')
  if (needParticipantB) header.push('Participant_B')
  header.push('Metric', 'Unit', 'Value')

  return { header, needWindow, needAoi, needMatrix, needParticipantB }
}

/** The trials the table leaves out for want of a fixation, in words: the app's toast and the CLI's note say it alike. */
export const noFixationText = (count: number) =>
  `${countText(count, 'trial')} with no fixation (not recorded)`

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
  /** Trials left out for having no time window (an event they lack). */
  leftOut: { participant: string; stimulus: string; reason: string }[]
  /** Trials with no fixation: the participant was not recorded there, so they have no rows. */
  noFixation: { participant: string; stimulus: string }[]
}> {
  const { decimalSeparator } = resolveCsvFormatOptions(options.csvOptions)
  const timeStart = options.timeStart ?? 0
  const timeEnd = options.timeEnd ?? 0
  // An offset from an event may be negative; a time from time 0 may not.
  if (
    !Number.isFinite(timeStart) ||
    !Number.isFinite(timeEnd) ||
    (timeStart < 0 && !options.startEvent) ||
    (timeEnd < 0 && !options.endEvent)
  ) {
    throw new Error('Time range must be a non-negative number of milliseconds')
  }
  if (!options.startEvent && !options.endEvent && timeEnd > 0 && timeEnd <= timeStart) {
    throw new Error('Time end must be greater than time start')
  }
  const range: TimeRange = {
    start: timeStart,
    end: timeEnd,
    startEvent: options.startEvent,
    endEvent: options.endEvent,
    startOccurrence: options.startOccurrence,
    endOccurrence: options.endOccurrence,
    startPoint: options.startPoint,
    endPoint: options.endPoint,
  }
  // Trials with no window (an event they lack), each said once.
  const leftOut = new Map<string, { participant: string; stimulus: string; reason: string }>()
  // A participant with no fixation on a stimulus was not recorded there: no rows, since their zeros would read as
  // data. Said once per trial, in the result.
  const noFixation = new Map<string, { participant: string; stimulus: string }>()
  const recorded = (stimulusId: number, participantIds: number[]) =>
    participantIds.filter(id => {
      if (getNumberOfFixations(engine, stimulusId, id) > 0) return true
      noFixation.set(`${stimulusId}|${id}`, {
        participant: getParticipant(engine, id).displayedName,
        stimulus: getStimulus(engine, stimulusId).displayedName,
      })
      return false
    })
  /** The trial's scope window, clamped to the participant's own recording end
   *  (so windowed timelines stay ragged per participant), or null without one. */
  const windowOf = (stimulusId: number, participantId: number) => {
    const window = resolveTimeWindow(engine, stimulusId, participantId, range)
    if (!window.ok) {
      leftOut.set(`${stimulusId}|${participantId}`, {
        participant: getParticipant(engine, participantId).displayedName,
        stimulus: getStimulus(engine, stimulusId).displayedName,
        reason: window.reason,
      })
      return null
    }
    const end = window.timeEnd > 0 ? window.timeEnd : getStimulusHighestEndTime(engine, stimulusId)
    return { timeStart: window.timeStart, timeEnd: Math.min(end, getParticipantEndTime(engine, stimulusId, participantId)) }
  }
  const includeCodebook = !!options.includeCodebook
  // Passed where a plot passes its selection id; getAois resolves either.
  const aoiSelectionId = options.aoiNames
  const hideNoAoi = !!options.hideNoAoi
  const keepCell = (cell: ExportCell) =>
    !hideNoAoi || ![cell.aoi, cell.fromAoi, cell.toAoi].some(ref => ref?.kind === 'noAoi')

  const selectedInstances = options.metricInstanceIds
    .map(id => engine.metadata?.metricInstances.find(i => i.id === id))
    .filter((inst): inst is MetricInstance => !!inst)

  // The format's contract is enforced HERE, not only in the modal UI: an
  // incompatible instance is an explicit error, never a silently missing
  // column (request === result, and no discarded windowed computation).
  const contract =
    options.format === 'long' ? METRIC_EXPORT_CONTRACT_LONG : METRIC_EXPORT_CONTRACT_WIDE
  const incompatible = selectedInstances.filter(
    inst => !instanceMatchesContract(inst, contract, engine.capabilities)
  )
  if (incompatible.length > 0) {
    const names = incompatible
      .map(inst => inst.label || defaultInstanceLabel(inst.baseId))
      .join(', ')
    throw new Error(`Not exportable in ${options.format} format: ${names}`)
  }

  const resolvedLabels = deduplicateMetricLabels(selectedInstances)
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

  if (options.format === 'long') {
    const cols = longFormatMetricColumns(selectedInstances, options.factors?.names)
    const { header } = cols
    // The stimulus's own columns: its name, then its factors.
    const stimulusCells = (stimulusId: number) => [
      getStimulus(engine, stimulusId).displayedName,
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

    if (options.groups) {
      if (relationalInstances.length > 0)
        throw new Error('A metric that compares participants with each other has no value per group')
      // The participant columns give way to the group's name; N and SD follow the value.
      // Which reduction a value is goes beside it: a metric's own default may be the sum.
      const groupHeader = ['Selection', ...header.slice(2, -1), 'Reduction', 'Value', 'N', 'SD']
      for (const stimulusId of options.stimulusIds) {
        const aoiNames = getAois(engine, stimulusId, aoiSelectionId).map(a => a.displayedName)
        for (const group of options.groups) {
          const participantIds = recorded(stimulusId, group.participantIds)
          // Each participant's cells first, as in the table per participant;
          // then one row per cell, reduced across those who have a value there.
          const cells = new Map<string, { inst: MetricInstance; unit: string; cell: ExportCell; values: number[] }>()
          for (const participantId of participantIds) {
            const window = windowOf(stimulusId, participantId)
            if (!window) continue
            const scope: Scope = {
              engine,
              stimulusId,
              participantId,
              ...window,
              aoiSelectionId,
            }
            const batchResult = queryBatch(perParticipantInstances, scope)
            for (const inst of perParticipantInstances) {
              const result = batchResult.get(inst.id)
              if (!result) continue
              if (result.provenance.refMissing) refMissingMap.set(inst.id, true)
              for (const cell of resultCells(result, inst, aoiNames)) {
                if (!keepCell(cell)) continue
                const key = `${wideColId(inst.id, cell)}|${cell.window?.start ?? ''}`
                const entry = cells.get(key) ?? { inst, unit: result.unit, cell, values: [] }
                if (Number.isFinite(cell.value)) entry.values.push(cell.value)
                cells.set(key, entry)
              }
            }
          }
          for (const { inst, unit, cell, values } of cells.values()) {
            const n = values.length
            const reduction = resolveReduction(inst)
            const value = reduceFinite(values, reduction)
            const mean = n > 0 ? values.reduce((a, b) => a + b, 0) / n : Number.NaN
            const sd = sampleSd(values, mean)
            const row = [group.name, ...stimulusCells(stimulusId)]
            if (cols.needWindow)
              row.push(cell.window ? cell.window.start.toString() : '', cell.window ? cell.window.end.toString() : '')
            if (cols.needAoi) row.push(cell.aoi ? slotText(cell.aoi) : '')
            if (cols.needMatrix) row.push(cell.fromAoi ? slotText(cell.fromAoi) : '', cell.toAoi ? slotText(cell.toAoi) : '')
            row.push(
              resolvedLabels.get(inst.id) ?? inst.label,
              unit,
              reduction,
              formatNumberForCsv(value, decimalSeparator),
              n.toString(),
              formatNumberForCsv(sd, decimalSeparator)
            )
            dataRows.push(row)
          }
        }
      }
      return buildResponse(generateCsvString(groupHeader, dataRows, options.csvOptions))
    }

    for (const stimulusId of options.stimulusIds) {
      const stimulusName = getStimulus(engine, stimulusId).displayedName
      const participantIds = recorded(stimulusId, options.participantIds)
      const aoiNames = getAois(engine, stimulusId, aoiSelectionId).map(a => a.displayedName)

      // Per-participant metrics: each result flattens to cells via resultCells.
      for (const participantId of participantIds) {
        count++
        const participantName = getParticipant(engine, participantId).displayedName

        await reportProgress(onProgress, count, total, `Computing metrics for ${participantName} · ${stimulusName}`)

        // Clamp to the participant's own recording end so windowed timelines
        // stay ragged per participant: a short recording must not receive
        // fabricated zero-value windows up to the stimulus-global end (the
        // evolving-metrics pattern). Plain metrics are unaffected — no segment
        // exists past the participant's end, so the clip is a no-op for them.
        const window = windowOf(stimulusId, participantId)
        if (!window) continue
        const scope: Scope = {
          engine,
          stimulusId,
          participantId,
          ...window,
          aoiSelectionId,
        }

        const batchResult = queryBatch(perParticipantInstances, scope)
        for (const inst of perParticipantInstances) {
          const result = batchResult.get(inst.id)
          if (!result) continue
          if (result.provenance.refMissing) refMissingMap.set(inst.id, true)

          const label = resolvedLabels.get(inst.id) ?? inst.label
          for (const cell of resultCells(result, inst, aoiNames)) {
            if (keepCell(cell)) {
              pushRow(participantId, participantName, stimulusCells(stimulusId), label, result.unit, cell)
            }
          }
        }
      }

      // Relational metrics are group-level: the upper triangle of the
      // participant×participant matrix, one row per unordered pair.
      if (relationalInstances.length > 0) {
        const windowed = participantIds.flatMap(pid => {
          const window = windowOf(stimulusId, pid)
          return window ? [{ pid, window }] : []
        })
        const groupScope: GroupScope = {
          engine,
          stimulusId,
          participantIds: windowed.map(w => w.pid),
          windows: windowed.map(w => w.window),
          aoiSelectionId,
        }
        for (const inst of relationalInstances) {
          const result = queryGroup(inst, groupScope)
          if (result.shape !== 'participant-pair-matrix') continue
          if (result.provenance.refMissing) refMissingMap.set(inst.id, true)

          const label = resolvedLabels.get(inst.id) ?? inst.label
          const size = result.size
          const names = result.participantIds.map(id => getParticipant(engine, id).displayedName)

          for (let i = 0; i < size; i++) {
            for (let j = i + 1; j < size; j++) {
              pushRow(result.participantIds[i], names[i], stimulusCells(stimulusId), label, result.unit, {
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
    // Column identity is by AOI displayedName: same displayedName = the same
    // functional AOI, within a stimulus (the engine's `getAois` already merges
    // and dedupes by displayed name) and ACROSS stimuli (the app's
    // user-controlled-naming paradigm — a "Face" column collects Face from
    // every selected stimulus). The synthetic No AOI / Any fixation columns
    // are typed slots, not name strings, so a real AOI displayed-named
    // "No_AOI" keeps its own column instead of hijacking the synthetic one.
    type WideColumn =
      | { type: 'scalar'; id: string; metricId: string; header: string }
      | { type: 'aoi-vector'; id: string; metricId: string; header: string; aoi: SlotRef }
      | {
          type: 'aoi-pair-matrix'
          id: string
          metricId: string
          header: string
          fromAoi: SlotRef
          toAoi: SlotRef
        }
      // A relational metric IS a matrix over participants, so its wide layout
      // is the matrix grid: the row is participant A, one column per
      // participant B (the layout the former standalone scanpath-similarity
      // export produced). Values are emitted verbatim from the group result,
      // including the diagonal.
      | {
          type: 'participant-pair'
          id: string
          metricId: string
          header: string
          otherParticipantId: number
        }

    // Union of displayed AOI names across the selected stimuli, in first-seen
    // order (stable, selection-order dependent). Computed ONCE.
    const unionAoiNames: string[] = []
    {
      const seen = new Set<string>()
      for (const stimulusId of options.stimulusIds) {
        for (const aoi of getAois(engine, stimulusId, aoiSelectionId)) {
          if (!seen.has(aoi.displayedName)) {
            seen.add(aoi.displayedName)
            unionAoiNames.push(aoi.displayedName)
          }
        }
      }
    }

    // Column axis for relational (participant-pair) metrics: the explicit
    // participant selection (deduplicated defensively).
    const unionParticipantIds = Array.from(new Set(options.participantIds))

    const rawColumns: WideColumn[] = []

    for (const inst of selectedInstances) {
      const label = resolvedLabels.get(inst.id) ?? inst.label
      const shape = projectionOutputShape(inst.projection)

      if (shape === 'scalar') {
        rawColumns.push({ type: 'scalar', id: inst.id, metricId: inst.id, header: label })
      } else if (shape === 'aoi-vector') {
        const refs: SlotRef[] = [
          ...unionAoiNames.map(name => ({ kind: 'name', name }) as const),
          ...(hideNoAoi ? [] : [{ kind: 'noAoi' } as const]),
          ...(providesAnyFixation(inst) ? [{ kind: 'anyFixation' } as const] : []),
        ]
        for (const aoi of refs) {
          rawColumns.push({
            type: 'aoi-vector',
            id: wideColId(inst.id, { aoi }),
            metricId: inst.id,
            header: `${label}_${slotText(aoi)}`,
            aoi,
          })
        }
      } else if (shape === 'aoi-pair-matrix') {
        const refs: SlotRef[] = [
          ...unionAoiNames.map(name => ({ kind: 'name', name }) as const),
          ...(hideNoAoi ? [] : [{ kind: 'noAoi' } as const]),
        ]
        for (const fromAoi of refs) {
          for (const toAoi of refs) {
            rawColumns.push({
              type: 'aoi-pair-matrix',
              id: wideColId(inst.id, { fromAoi, toAoi }),
              metricId: inst.id,
              header: `${label}_${slotText(fromAoi)}_to_${slotText(toAoi)}`,
              fromAoi,
              toAoi,
            })
          }
        }
      } else if (shape === 'participant-pair-matrix') {
        for (const pid of unionParticipantIds) {
          rawColumns.push({
            type: 'participant-pair',
            id: `${inst.id}:pair:${pid}`,
            metricId: inst.id,
            header: `${label}_${getParticipant(engine, pid).displayedName}`,
            otherParticipantId: pid,
          })
        }
      }
    }

    // Collision-proof header dedup: every suffixed candidate is re-checked
    // against ALL names already taken (including the fixed key columns), so a
    // base that itself ends in `_2` can never yield a duplicate header.
    const usedHeaders = new Set<string>([...KEY_COLUMNS, ...(options.factors?.names ?? [])])
    const colIdToHeader = new Map<string, string>()
    for (const col of rawColumns) {
      const base = sanitizeColumnName(col.header)
      let candidate = base
      for (let n = 2; usedHeaders.has(candidate); n++) candidate = `${base}_${n}`
      usedHeaders.add(candidate)
      colIdToHeader.set(col.id, candidate)
    }

    const wideHeader: string[] = [...KEY_COLUMNS, ...(options.factors?.names ?? [])]
    for (const col of rawColumns) {
      wideHeader.push(colIdToHeader.get(col.id)!)
    }

    for (const stimulusId of options.stimulusIds) {
      const stimulus = getStimulus(engine, stimulusId)
      const stimulusName = stimulus.displayedName
      const participantIds = recorded(stimulusId, options.participantIds)
      const aoiNames = getAois(engine, stimulusId, aoiSelectionId).map(a => a.displayedName)

      // Relational results are group-level: computed ONCE per stimulus, then
      // read per row. `indexByPid` avoids an indexOf per cell.
      const relationalResults = new Map<
        string,
        { matrix: readonly number[]; size: number; indexByPid: Map<number, number> }
      >()
      if (relationalInstances.length > 0) {
        const windowed = participantIds.flatMap(pid => {
          const window = windowOf(stimulusId, pid)
          return window ? [{ pid, window }] : []
        })
        const groupScope: GroupScope = {
          engine,
          stimulusId,
          participantIds: windowed.map(w => w.pid),
          windows: windowed.map(w => w.window),
          aoiSelectionId,
        }
        for (const inst of relationalInstances) {
          const result = queryGroup(inst, groupScope)
          if (result.shape !== 'participant-pair-matrix') continue
          if (result.provenance.refMissing) refMissingMap.set(inst.id, true)
          const indexByPid = new Map<number, number>()
          result.participantIds.forEach((pid, idx) => indexByPid.set(pid, idx))
          relationalResults.set(inst.id, {
            matrix: result.matrix,
            size: result.size,
            indexByPid,
          })
        }
      }

      for (const participantId of participantIds) {
        count++
        const participantName = getParticipant(engine, participantId).displayedName

        await reportProgress(onProgress, count, total, `Computing metrics for ${participantName} · ${stimulusName}`)

        const window = windowOf(stimulusId, participantId)
        if (!window) continue
        const scope: Scope = {
          engine,
          stimulusId,
          participantId,
          ...window,
          aoiSelectionId,
        }

        // Scatter each per-participant result's cells into their column by id.
        // A union column with no matching cell this stimulus (AOI absent here)
        // stays empty. Wide forbids windowing, so no result carries a window.
        const batchResult = queryBatch(perParticipantInstances, scope)
        const cellByCol = new Map<string, number>()
        for (const inst of perParticipantInstances) {
          const result = batchResult.get(inst.id)
          if (!result) continue
          if (result.provenance.refMissing) refMissingMap.set(inst.id, true)
          for (const cell of resultCells(result, inst, aoiNames)) {
            cellByCol.set(wideColId(inst.id, cell), cell.value)
          }
        }

        const rowValues = [
          participantId.toString(),
          participantName,
          stimulusName,
          ...(options.factors?.of(stimulusId) ?? []),
        ]
        for (const col of rawColumns) {
          if (col.type === 'participant-pair') {
            const rel = relationalResults.get(col.metricId)
            const idxA = rel?.indexByPid.get(participantId)
            const idxB = rel?.indexByPid.get(col.otherParticipantId)
            rowValues.push(
              rel && idxA !== undefined && idxB !== undefined
                ? formatNumberForCsv(rel.matrix[idxA * rel.size + idxB], decimalSeparator)
                : ''
            )
            continue
          }
          const value = cellByCol.get(col.id)
          rowValues.push(value === undefined ? '' : formatNumberForCsv(value, decimalSeparator))
        }

        dataRows.push(rowValues)
      }
    }

    return buildResponse(generateCsvString(wideHeader, dataRows, options.csvOptions))
  }

  function buildResponse(dataContent: string) {
    let codebookContent: string | null = null
    if (includeCodebook) {
      // Metric_ID joins a table row to its instance in the Analysis JSON.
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
      ]

      const participantNames = options.participantIds
        .map(id => getParticipant(engine, id).displayedName)
        .join(', ')
      const aoisUsed =
        (options.aoiNames ? Array.from(options.aoiNames).join('; ') : 'All') +
        (hideNoAoi ? ' (No_AOI left out)' : '')
      const stimuliNames = options.stimulusIds
        .map(id => getStimulus(engine, id).displayedName)
        .join(', ')

      const cbRows: string[][] = []

      for (const inst of selectedInstances) {
        const metric = getMetric(inst.baseId)
        const deDupLabel = resolvedLabels.get(inst.id) ?? inst.label
        const isRefMissing = refMissingMap.get(inst.id) === true

        let windowStr = ''
        if (inst.projection.kind === 'windowed') {
          windowStr = windowLabel(inst.projection.window, metric?.meta.windowUnit ?? 'ms')
        }

        const maxEndStr = timeEnd > 0 ? `${timeEnd}` : 'max'
        const timeRangeStr =
          eventRangeText(range) ??
          (timeStart === 0 && timeEnd === 0 ? 'full' : `t ∈ [${timeStart}, ${maxEndStr}] ms`)

        cbRows.push([
          deDupLabel,
          inst.id,
          metric?.meta.label ?? '',
          inst.baseId,
          metric?.meta.unit ?? '',
          metric?.meta.measurementClass ?? '',
          // instanceReadout includes the summary statistic + reduction; params
          // alone can't distinguish median/max/min in the codebook.
          instanceReadout(inst).join(', '),
          formatProjectionReadout(inst) ?? '',
          windowStr,
          projectionOutputShape(inst.projection),
          emptyWhen(inst),
          timeRangeStr,
          aoisUsed,
          participantNames,
          stimuliNames,
          isRefMissing.toString(),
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
    }
  }
}
