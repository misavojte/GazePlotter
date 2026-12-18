import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import {
  getParticipant,
  getParticipantsIds,
  getParticipantOrderVector,
  getNumberOfFixations,
  getAois,
  isRecordedFor,
} from '$lib/data/engine'
import { resolveRange, spansAt } from '$lib/data/engine/timeRange'
import { getMetric, query } from '$lib/metrics'
import { instanceReads } from '$lib/metrics/filters'
import { fixationsInSpans } from '$lib/metrics/core/fixations'
import { columnRanges, comparisonColumns } from '$lib/plots/shared/columns'
import { refusalMessage, unmetNeed } from '$lib/metrics/core/aoiSlots'
import { asShape, resolveMetric, type Sample } from '$lib/plots/shared'
import { METRIC_MATRIX_CONTRACT } from '../const'
import type {
  CellState,
  MetricMatrixAxisEntry,
  MetricMatrixData,
  MetricMatrixPlotSettings,
} from '../types'

/**
 * Build the participant × column metric grid — PURE `(engine, settings)`,
 * mirrors the metric-correlation transformer (id-keyed, one row per recording).
 *
 * The correctness-critical work is the per-cell classification: a cell's quality
 * verdict is computed metric-INDEPENDENTLY. `absent` and `no-fixations` are
 * decided from segment/fixation presence BEFORE the metric value is touched, so
 * a capture failure classifies identically under an extensive metric (which
 * would finalize to a finite 0 for a fixation-less scan) and an intensive one
 * (which returns NaN). Only a present, fixation-bearing recording ever reaches
 * `query()`, and there a benign unresolved reference (`refMissing` provenance,
 * an AOI or eye-movement type this dataset lacks) is kept
 * distinct from a genuine non-finite (`not-computable`). A finite 0 is a REAL
 * value, never NA.
 */
export function getMetricMatrixData(
  engine: DataEngine,
  settings: MetricMatrixPlotSettings
): MetricMatrixData {
  const meta = engine.metadata
  if (!meta) return { ...emptyData(), empty: 'no-rows' }

  const resolved = resolveMetric({
    engine,
    id: settings.metricInstanceIds?.[0] ?? null,
    contract: METRIC_MATRIX_CONTRACT,
  })
  if (!resolved.ok) return { ...emptyData(), noMetric: true }

  const instance = resolved.instance
  const reads = instanceReads(instance)
  const metric = getMetric(instance.baseId)
  const unit = metric?.meta.unit ?? ''

  // Columns: (stimulus, time range) pairs, in display order: the stimulus
  // SELECTION's members (all stimuli when unset) over their whole trial, or
  // lasting events of one stimulus. A metric the AOIs of a stimulus refuse
  // (`unmetNeed`) is refused there: only that stimulus's columns.
  const columns = comparisonColumns(engine, settings)
  const refusals = new Map<number, ReturnType<typeof unmetNeed>>()
  const cols: MetricMatrixAxisEntry[] = columns.map(column => {
    const sid = column.stimulusId
    if (!refusals.has(sid)) refusals.set(sid, unmetNeed(engine, instance, sid))
    const refusal = refusals.get(sid)
    return refusal
      ? { id: sid, label: column.label, refusal: { need: refusal.need, why: refusalMessage(refusal, getAois(engine, sid).map(a => a.name), null) } }
      : { id: sid, label: column.label }
  })

  // Rows: one per participant id (no displayed-name merge), in the global
  // participant order rather than first appearance, so a row never moves with
  // the data. `hideEmptyParticipants` keeps those recorded on any shown stimulus.
  const eligible = new Set<number>()
  for (const sid of refusals.keys()) {
    for (const pid of getParticipantsIds(engine, settings, sid)) eligible.add(pid)
  }
  const rowIds = getParticipantOrderVector(engine).filter(pid => eligible.has(pid))
  const rows = labelRows(engine, rowIds)

  const colCount = cols.length
  const rowCount = rows.length
  if (colCount === 0)
    return { ...emptyData(), cols, rows, unit, empty: 'no-cols' }
  if (rowCount === 0)
    return { ...emptyData(), cols, rows, unit, empty: 'no-rows' }

  const values = new Float64Array(rowCount * colCount)
  const state: CellState[] = new Array(rowCount * colCount)
  // -1 = absent (no recording); 0 = present but no fixations; ≥1 = fixation count.
  const fixations = new Int32Array(rowCount * colCount).fill(-1)
  const why = new Map<number, string>()
  const samples: Sample[] = []
  let anyFinite = false

  for (let c = 0; c < colCount; c++) {
    const column = columns[c]
    const sid = column.stimulusId
    // Every row's window in this column; `participantIds` keeps the row order.
    const windows = columnRanges(engine, column, rowIds)
    const sample = { used: 0, leftOut: 0 }
    samples.push(sample)
    let w = 0
    for (let r = 0; r < rowCount; r++) {
      const pid = rows[r].id
      const at = windows.participantIds[w] === pid ? w++ : -1
      const i = r * colCount + c
      let st: CellState
      let v = Number.NaN

      const held = (engine.cells?.recording(sid, pid) ?? -1) >= 0
      if (held) fixations[i] = getNumberOfFixations(engine, sid, pid)
      if (!held) {
        st = 'absent' // no recording
      } else if (!isRecordedFor(engine, sid, pid, reads)) {
        // Not recorded for what the metric reads: no fixation here, or no event import covering it.
        st = reads === 'events' ? 'no-events' : 'no-fixations'
      } else if (at < 0) {
        st = 'no-window' // the column's range is not defined in this trial
        sample.leftOut++
        const window = resolveRange(engine, sid, pid, column.range)
        if (!window.ok) why.set(i, window.reason)
      } else {
        const spans = spansAt(windows, at)
        sample.used++
        // The sample size behind the value is the window's own.
        fixations[i] = fixationsInSpans(engine, sid, pid, spans)
        if (cols[c].refusal) {
          st = 'refused' // the stimulus's AOIs refuse the metric (the column's refusal)
        } else {
          const res = asShape(query(instance, { engine, stimulusId: sid, participantId: pid, spans }), 'scalar')
          if (res?.provenance.refMissing) {
            st = 'aoi-not-present' // benign: the instance's AOI ref isn't on this stimulus
          } else if (!res || !res.isFinite) {
            st = 'not-computable' // present + fixations, yet non-finite
          } else {
            st = null // finite value (incl. a legitimate 0)
            v = res.value
            anyFinite = true
          }
        }
      }

      values[i] = v
      state[i] = st
    }
  }

  return {
    rows,
    cols,
    values,
    state,
    fixations,
    why,
    samples,
    unit,
    ...(anyFinite ? {} : { empty: 'all-na' as const }),
  }
}

/** One label per participant: its name (participant names are unique). */
function labelRows(engine: DataEngine, ids: number[]): MetricMatrixAxisEntry[] {
  return ids.map(id => ({ id, label: getParticipant(engine, id).name }))
}

function emptyData(): MetricMatrixData {
  return {
    rows: [],
    cols: [],
    values: new Float64Array(0),
    state: [],
    fixations: new Int32Array(0),
    why: new Map(),
    samples: [],
    unit: '',
  }
}
