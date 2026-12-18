import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getParticipantsIds, isRecordedFor } from '$lib/data/engine'
import { instanceReads } from '$lib/metrics/filters'
import { resolveRanges, spansAt } from '$lib/data/engine/timeRange'
import { rangeFields, timeRangeOf } from '$lib/plots/shared/timeRange'
import {
  getMetric,
  instanceMatchesContract,
  queryBatch,
  type MetricInstance,
  type Scope,
} from '$lib/metrics'
import { asShape, buildMetricLabel } from '$lib/plots/shared'
import { refusalOf } from '$lib/plots/shared/refusalPlaceholder'
import type {
  CorrelationCell,
  MetricCorrelationResult,
  MetricCorrelationSettings,
  MetricDescriptor,
  MetricVector,
} from '../types'
import { correlate } from './correlations'
import { METRIC_CORRELATION_CONTRACT, MIN_CORRELATION_SAMPLES } from '../const'

export type MetricCorrelationBase = Omit<MetricCorrelationResult, 'cells' | 'correlationMethod'> & {
  /** Contiguous metric-major values (`M * P`), shared with `vectors[m].values` subarrays. */
  flatValues?: Float64Array
}

/**
 * Stage 1: evaluates the selected scalar metric instances across participants
 * into one contiguous `Float64Array(M * P)`. Independent of `view` and
 * `correlationMethod`, so toggling Pearson ↔ Spearman or Heatmap ↔ SPLOM
 * never re-queries the metric runtime.
 */
export function computeMetricCorrelationVectors(
  engine: DataEngine,
  settings: MetricCorrelationSettings
): MetricCorrelationBase {
  const meta = engine.metadata
  if (!meta) return emptyBase(settings)

  const { metrics, instances } = resolveMetrics(
    settings.metricInstanceIds,
    meta.metricInstances,
    engine.studyBits
  )
  if (metrics.length < 2) return emptyBase(settings, true)

  // Who was recorded for what any of the metrics reads (fixations, or an event
  // import); a metric whose reads a participant lacks has no value there, so
  // only its cells lose them. Each participant's own window; one without (an
  // event the trial lacks) is left out, and said.
  const reads = instances.map(instanceReads)
  const windows = resolveRanges(
    engine,
    settings.stimulusId,
    getParticipantsIds(engine, settings, settings.stimulusId).filter(id => reads.some(r => isRecordedFor(engine, settings.stimulusId, id, r))),
    timeRangeOf(settings)
  )
  const { participantIds, leftOut } = windows
  const { stimulusId, aoiSelectionId } = settings
  for (const inst of instances) {
    const refusal = refusalOf(engine, inst, stimulusId, aoiSelectionId)
    if (refusal) return { ...emptyBase(settings), refusal }
  }
  const P = participantIds.length
  if (P === 0) return emptyBase(settings)

  const M = metrics.length
  const flatValues = new Float64Array(M * P)
  const vectors: MetricVector[] = metrics.map((m, mIdx) => ({
    metricId: m.id,
    values: flatValues.subarray(mIdx * P, (mIdx + 1) * P),
  }))

  for (let p = 0; p < P; p++) {
    const pid = participantIds[p]
    const pScope: Scope = {
      engine,
      stimulusId: settings.stimulusId,
      participantId: pid,
      spans: spansAt(windows, p),
      aoiSelectionId: settings.aoiSelectionId,
    }
    const results = queryBatch(instances, pScope)
    for (let mIdx = 0; mIdx < M; mIdx++) {
      const result = results.get(instances[mIdx].id)
      const scalar = result && isRecordedFor(engine, settings.stimulusId, pid, reads[mIdx]) ? asShape(result, 'scalar') : null
      flatValues[mIdx * P + p] = scalar?.value ?? Number.NaN
    }
  }

  return {
    metrics,
    vectors,
    flatValues,
    sampleSize: P,
    participantIds,
    ...rangeFields(settings),
    ...(leftOut ? { leftOut } : {}),
  }
}

export function withCorrelationCells(
  base: MetricCorrelationBase,
  correlationMethod: MetricCorrelationSettings['correlationMethod']
): MetricCorrelationResult {
  const cells = base.metrics.length >= 2 && base.sampleSize > 0
    ? computeCells(base.metrics, base.vectors, correlationMethod)
    : []
  return { ...base, cells, correlationMethod }
}

/**
 * Correlates scalar-valued metric instances across participants. The context
 * filter already ensures every selected instance has projection.target =
 * 'scalar' — any AOI binding is baked into the instance's projection, not the
 * plot — so the transformer has no plot-level scope to resolve.
 */
export function getMetricCorrelationData(
  engine: DataEngine,
  settings: MetricCorrelationSettings
): MetricCorrelationResult {
  return withCorrelationCells(computeMetricCorrelationVectors(engine, settings), settings.correlationMethod)
}

function resolveMetrics(
  enabledIds: readonly string[],
  workspaceInstances: readonly MetricInstance[] | undefined,
  bits: number
): { metrics: MetricDescriptor[]; instances: MetricInstance[] } {
  const library: readonly MetricInstance[] = workspaceInstances ?? []
  const enabledSet = new Set(enabledIds)

  const selected = library.filter(inst => enabledSet.has(inst.id))

  const metrics: MetricDescriptor[] = []
  const instances: MetricInstance[] = []
  for (const inst of selected) {
    const metric = getMetric(inst.baseId)
    if (!metric) continue
    // Same gate the picker applies (recipeSupports via the shared contract):
    // an instance invalidated after save — e.g. an aggregate-aoi extreme its
    // metric no longer names — must not silently compute here while being
    // hidden everywhere else.
    if (!instanceMatchesContract(inst, METRIC_CORRELATION_CONTRACT, bits)) continue
    // Correlation rows/cols must self-distinguish: name + derived qualifiers (so
    // two variants of one base metric don't collide). Unit is shown on the
    // diagonal, not here — hence `unit: false`.
    const label = buildMetricLabel(inst, { unit: false, projection: 'full' })
    metrics.push({ id: inst.id, label, unit: metric.meta.unit })
    instances.push(inst)
  }
  return { metrics, instances }
}

function computeCells(
  metrics: MetricDescriptor[],
  vectors: MetricVector[],
  method: MetricCorrelationSettings['correlationMethod']
): CorrelationCell[] {
  const M = metrics.length
  const cells = new Array<CorrelationCell>(M * M)
  for (let row = 0; row < M; row++) {
    const rowVec = vectors[row].values
    for (let col = row; col < M; col++) {
      const outcome = correlate(vectors[col].values, rowVec, method)
      const n = outcome.n
      // Statistical-soundness display floor: a coefficient over too few complete
      // pairs is uninformative, so render the cell as missing ("—") rather than
      // painting near-deterministic noise as signal.
      const r = n < MIN_CORRELATION_SAMPLES ? null : outcome.r
      cells[row * M + col] = { rowMetricId: metrics[row].id, colMetricId: metrics[col].id, r, n }
      if (col !== row) {
        cells[col * M + row] = { rowMetricId: metrics[col].id, colMetricId: metrics[row].id, r, n }
      }
    }
  }
  return cells
}

function emptyBase(_settings: MetricCorrelationSettings, noMetric = false): MetricCorrelationBase {
  return {
    metrics: [],
    vectors: [],
    sampleSize: 0,
    participantIds: [],
    ...(noMetric ? { noMetric: true as const } : {}),
  }
}
