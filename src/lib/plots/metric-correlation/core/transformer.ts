import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getParticipantsIds } from '$lib/data/engine'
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
  CorrelationPoint,
  MetricCorrelationResult,
  MetricCorrelationSettings,
  MetricDescriptor,
  MetricVector,
} from '../types'
import { correlate } from './correlations'
import { METRIC_CORRELATION_CONTRACT, MIN_CORRELATION_SAMPLES } from '../const'

interface BuildOptions {
  /** Whether to populate paired-sample points for SPLOM rendering. */
  includePoints: boolean
}

/**
 * Correlates scalar-valued metric instances across participants. The context
 * filter already ensures every selected instance has projection.target =
 * 'scalar' — any AOI binding is baked into the instance's projection, not the
 * plot — so the transformer has no plot-level scope to resolve.
 */
export function getMetricCorrelationData(
  engine: DataEngine,
  settings: MetricCorrelationSettings,
  options: BuildOptions = { includePoints: false }
): MetricCorrelationResult {
  const meta = engine.metadata
  if (!meta) return emptyResult(settings)

  // Each participant's own window; one without (an event the trial lacks) is left out, and said.
  const windows = resolveRanges(
    engine,
    settings.stimulusId,
    getParticipantsIds(engine, settings, settings.stimulusId),
    timeRangeOf(settings)
  )
  const { participantIds, leftOut } = windows

  const { metrics, instances } = resolveMetrics(
    settings.metricInstanceIds,
    meta.metricInstances,
    engine.studyBits
  )
  if (metrics.length < 2) return emptyResult(settings, true)
  // A metric the shown AOIs refuse on the stimulus (they share fixations, or
  // when one is visible is not known): every cell of its row and column would
  // fail, so the plot does.
  const { stimulusId, aoiSelectionId } = settings
  for (const inst of instances) {
    const refusal = refusalOf(engine, inst, stimulusId, aoiSelectionId)
    if (refusal) return { ...emptyResult(settings), refusal }
  }
  if (participantIds.length === 0) return emptyResult(settings)

  const vectors: MetricVector[] = metrics.map(m => ({
    metricId: m.id,
    values: new Array<number>(participantIds.length),
  }))

  for (let p = 0; p < participantIds.length; p++) {
    const pid = participantIds[p]
    const pScope: Scope = {
      engine,
      stimulusId: settings.stimulusId,
      participantId: pid,
      spans: spansAt(windows, p),
      aoiSelectionId: settings.aoiSelectionId,
    }
    const results = queryBatch(instances, pScope)
    for (let mIdx = 0; mIdx < metrics.length; mIdx++) {
      const result = results.get(instances[mIdx].id)
      const scalar = result ? asShape(result, 'scalar') : null
      vectors[mIdx].values[p] = scalar?.value ?? Number.NaN
    }
  }

  const cells = computeCells(
    metrics,
    vectors,
    settings.correlationMethod,
    options.includePoints
  )

  return {
    metrics,
    vectors,
    cells,
    correlationMethod: settings.correlationMethod,
    sampleSize: participantIds.length,
    participantIds,
    ...rangeFields(settings),
    ...(leftOut ? { leftOut } : {}),
  }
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
  method: MetricCorrelationSettings['correlationMethod'],
  includePoints: boolean
): CorrelationCell[] {
  const cells: CorrelationCell[] = []
  for (let row = 0; row < metrics.length; row++) {
    for (let col = 0; col < metrics.length; col++) {
      const rowVec = vectors[row].values
      const colVec = vectors[col].values
      const outcome = correlate(colVec, rowVec, method)
      const n = outcome.n
      // Statistical-soundness display floor: a coefficient over too few complete
      // pairs is uninformative, so render the cell as missing ("—") rather than
      // painting near-deterministic noise as signal. The math is unchanged; only
      // the display is gated. (n is still carried for the tooltip.)
      const r = n < MIN_CORRELATION_SAMPLES ? null : outcome.r

      let points: CorrelationPoint[] | undefined
      if (includePoints && row !== col) {
        points = []
        for (let i = 0; i < rowVec.length; i++) {
          const x = colVec[i]
          const y = rowVec[i]
          if (Number.isNaN(x) || Number.isNaN(y)) continue
          points.push({ x, y })
        }
      }

      cells.push({
        rowMetricId: metrics[row].id,
        colMetricId: metrics[col].id,
        r,
        n,
        points,
      })
    }
  }
  return cells
}

function emptyResult(settings: MetricCorrelationSettings, noMetric = false): MetricCorrelationResult {
  return {
    metrics: [],
    vectors: [],
    cells: [],
    correlationMethod: settings.correlationMethod,
    sampleSize: 0,
    participantIds: [],
    ...(noMetric ? { noMetric: true as const } : {}),
  }
}
