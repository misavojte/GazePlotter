import {
  getMetric,
  query,
  queryPooledIndividuals,
  type MetricInstance,
  type PooledIndividuals,
  type PlotMetricContract,
} from '$lib/metrics'
import {
  resolveMetric,
  type MetricResolutionEngine,
} from '$lib/plots/shared/metricResolver'
import { METRIC_MISSING_MESSAGE, type PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { refusalOf } from '$lib/plots/shared/refusalPlaceholder'
import { applySorting, valueAxisTimeline } from './data'
import { computeSummaryStatistics } from './summaryStatistics'
import type { Sample } from '$lib/plots/shared/labels'
import type {
  CategoryDistribution,
  DistributionAxis,
  DistributionResult,
  StatisticalOverlayType,
} from './types'

/** The settings a distribution reads, declared here so this layer depends on no consumer's settings type. */
export interface DistributionSettings {
  metricInstanceIds?: string[]
  /** `'value'` sorts by the bar value; anything else keeps the axis order. */
  orderBy?: string
  orderDirection?: 'asc' | 'desc'
  scaleRange?: [number, number]
  statisticalOverlay?: StatisticalOverlayType
}

/**
 * The pooling where every slot has scopes of its own (a slot per stimulus): one
 * scalar per participant, one dot. As in `queryPooledIndividuals`, a non-finite
 * value leaves the distribution and a real 0 stays. A stimulus whose AOIs
 * refuse the metric (`unmetNeed`) gets no value (its row is left out, and
 * the subtitle says so); `refused` holds the first.
 */
function pooledScalars(instance: MetricInstance, slots: NonNullable<DistributionAxis['slotScopes']>) {
  const values: Float64Array[] = []
  const owners: Uint32Array[] = []
  const names: (readonly string[])[] = []
  let refused: PlotPlaceholderContent | null = null
  for (const { scopes, participantNames } of slots) {
    names.push(participantNames)
    const first = scopes[0]
    const refusal = first ? refusalOf(first.engine, instance, first.stimulusId, first.aoiSelectionId) : null
    if (refusal) {
      refused ??= refusal
      values.push(new Float64Array(0))
      owners.push(new Uint32Array(0))
      continue
    }
    const slotValues: number[] = []
    const slotOwners: number[] = []
    scopes.forEach((scope, i) => {
      const result = query(instance, scope)
      if (result.shape !== 'scalar' || !Number.isFinite(result.value)) return
      slotValues.push(result.value)
      slotOwners.push(i)
    })
    values.push(Float64Array.from(slotValues))
    owners.push(Uint32Array.from(slotOwners))
  }
  return { values, owners, names, refused }
}

/**
 * THE distribution derivation, one distribution per category slot, shared by
 * every comparison plot. The plot supplies only its contract and its axis; this
 * owns the whole rest of the pipeline, so the plots cannot drift on any of it:
 *
 *  - metric resolution + the `refusal` placeholder path, including the
 *    per-stimulus refusal of a metric that needs one AOI per fixation;
 *  - the PROPORTION rule (a `[0,1]` rate renders as a plain proportional bar,
 *    never a beeswarm of 0/1 dots) read off the metric's declared class;
 *  - the beeswarm pooling rule (see `queryPooledIndividuals`): one scan per
 *    participant, every event its own dot for metrics with an `individuals`
 *    recipe, per-slot fallback to the cached aggregate for the rest;
 *  - the per-slot summary statistics and the bar value (always the plain mean
 *    of individuals — every metric's values already match its declared unit,
 *    so there is no per-class scaling);
 *  - ordering, and the value-axis maximum: proportion bars scan the drawn bar
 *    values, distributions scan the raw dots (plus whiskers under a boxplot
 *    overlay).
 *
 * `axis` is a thunk: it is built only once a metric resolved, so an unpicked or
 * contract-failing instance costs no engine queries.
 */
export function collectDistribution(args: {
  engine: MetricResolutionEngine
  contract: PlotMetricContract
  settings: DistributionSettings
  axis: () => DistributionAxis
}): DistributionResult {
  const emptyResult = (): DistributionResult => ({
    data: [],
    timeline: valueAxisTimeline(0, undefined),
    dataMax: 0,
  })

  const resolved = resolveMetric({
    engine: args.engine,
    id: args.settings.metricInstanceIds?.[0] ?? null,
    contract: args.contract,
  })
  if (!resolved.ok) return { ...emptyResult(), refusal: METRIC_MISSING_MESSAGE }
  const { instance } = resolved
  const proportion =
    getMetric(instance.baseId)?.meta.measurementClass === 'proportion'

  const axis = args.axis()
  if (axis.slots.length === 0) return emptyResult()
  const leftOut = axis.leftOut ? { leftOut: axis.leftOut } : {}
  if (axis.scopes.length === 0) return { ...emptyResult(), noParticipants: true, ...leftOut }
  // On one stimulus, a metric the shown AOIs refuse refuses the whole plot.
  if (!axis.slotScopes) {
    const { engine, stimulusId, aoiSelectionId } = axis.scopes[0]
    const refusal = refusalOf(engine, instance, stimulusId, aoiSelectionId)
    if (refusal) return { ...emptyResult(), refusal }
  }

  const pooled = axis.slotScopes
    ? pooledScalars(instance, axis.slotScopes)
    : pooledOnOne(queryPooledIndividuals(instance, axis.scopes, axis.participantNames, axis.slots.map(s => s.slot)))

  // A stimulus on which nobody has a value has no row: a bar at 0 there would
  // read as a measured zero. (An AOI or a type with no values keeps its row,
  // it is part of the stimulus shown.)
  const drawn = axis.slots.map((slot, i) => ({ slot, i })).filter(({ i }) => !axis.slotScopes || pooled.values[i].length > 0)
  if (drawn.length === 0) return pooled.refused ? { ...emptyResult(), refusal: pooled.refused } : { ...emptyResult(), noParticipants: true }
  const data: CategoryDistribution[] = drawn.map(({ slot, i }) => {
    const values = pooled.values[i]
    const stats = computeSummaryStatistics(values, pooled.owners[i])
    return {
      value: stats.mean,
      id: slot.id,
      label: slot.label,
      color: slot.color,
      stats,
      individualValues: values,
      individualOwners: pooled.owners[i],
      ownerNames: pooled.names[i],
    }
  })

  const overlay = args.settings.statisticalOverlay ?? 'none'
  let dataMax = 0
  if (proportion) {
    // Percent bar values; the axis is data-driven (space-efficient).
    for (const item of data) {
      if (item.value > dataMax) dataMax = item.value
    }
  } else {
    for (const item of data) {
      for (const v of item.individualValues ?? []) {
        if (v > dataMax) dataMax = v
      }
      if (overlay === 'boxplot' && item.stats && item.stats.whiskerHigh > dataMax) {
        dataMax = item.stats.whiskerHigh
      }
    }
  }

  // The N of the value axis: per drawn column where slots are columns, else the one selection.
  const { slotScopes } = axis
  const samples = slotScopes ? drawn.map(({ i }) => sampleOf(slotScopes[i])) : [sampleOf(axis)]
  return {
    data: applySorting(
      data,
      args.settings.orderBy,
      args.settings.orderDirection ?? 'asc'
    ),
    timeline: valueAxisTimeline(dataMax, args.settings.scaleRange),
    dataMax,
    proportion,
    ...leftOut,
    samples,
  }
}

/** One selection's pool in the per-slot form `pooledScalars` gives: every slot names the same participants. */
const pooledOnOne = ({ values, owners, participantNames }: PooledIndividuals) => ({
  values,
  owners,
  names: values.map(() => participantNames),
  refused: null,
})

const sampleOf = (part: Pick<DistributionAxis, 'scopes' | 'leftOut'>): Sample => ({
  used: part.scopes.length,
  leftOut: part.leftOut?.count ?? 0,
})
