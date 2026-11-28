/**
 * What a loaded dataset contains, as plain JSON: the names a caller needs
 * to choose stimuli, participants, selections, and metric instances, and
 * the recording spans the metrics will range over.
 */
import type { DataEngine } from '../engine/dataEngine.svelte'
import {
  getAllCategories,
  getAllParticipants,
  getAois,
  getEventChannels,
  getNumberOfFixations,
  getParticipantEndTime,
  getStimuli,
} from '../engine/selectors'
import type { DataCapabilities } from '../types'
import { getMetric, getRecipe, listMetrics } from '$lib/metrics/core/defineMetric'
import { SUMMARY_STATISTIC_OPTIONS } from '$lib/metrics/core/params'
import { soundReductions } from '$lib/metrics/core/measurement'
import { effectiveReduction } from '$lib/metrics/core/aggregation'
import {
  PROJECTION_LEAVES,
  isSummaryLeafKind,
  projectionOutputShape,
  type LeafProjection,
} from '$lib/metrics/core/projection'
import { recipeSupports } from '$lib/metrics/core/validation'
import { datasetCanFeed, instanceMatchesContract } from '$lib/metrics/filters'
import { METRIC_EXPORT_CONTRACT_LONG, baseEmptyWhen } from '../export/mappers/metrics'
import type { OutputShape } from '$lib/metrics/core/dsl'
import type { MetricInstance } from '$lib/metrics/instances'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { acceptedProjections, exportAnalysis, type Analysis } from './analysis'

export interface Inspection {
  gazeplotter: string
  capabilities: DataCapabilities
  participants: string[]
  stimuli: {
    name: string
    aois: string[]
    events: string[]
    /** Participants with no fixation on this stimulus: not recorded on it. */
    missing: string[]
    /** Latest recording end on this stimulus, in ms. */
    endMs: number
  }[]
  categories: string[]
  selections: Analysis['selections']
  /** The dataset's metric library, less what these files cannot feed
   *  (event metrics without events, spatial ones without coordinates). */
  metrics: {
    id: string
    label: string
    baseId: string
    shape: OutputShape
    unit: string
    params: Record<string, unknown>
    projection: MetricInstance['projection']
    /** Present, and false, on an instance a metrics table cannot hold as it is. */
    table?: false
  }[]
}

export function inspect(engine: DataEngine): Inspection {
  const data = engine.toDataType()
  if (!data) throw new Error('No dataset loaded')
  const participants = getAllParticipants(engine)
  return {
    gazeplotter: GAZEPLOTTER_VERSION,
    capabilities: engine.capabilities,
    participants: participants.map(p => p.displayedName),
    stimuli: getStimuli(engine).map(s => ({
      name: s.displayedName,
      aois: getAois(engine, s.id).map(a => a.displayedName),
      events: getEventChannels(engine, s.id).map(c => c.displayedName),
      missing: participants
        .filter(p => getNumberOfFixations(engine, s.id, p.id) === 0)
        .map(p => p.displayedName),
      endMs: Math.max(0, ...participants.map(p => getParticipantEndTime(engine, s.id, p.id))),
    })),
    categories: getAllCategories(engine).map(c => c.displayedName),
    selections: exportAnalysis(data).selections,
    metrics: data.metricInstances.filter(inst => datasetCanFeed(inst, engine.capabilities)).map(inst => ({
      id: inst.id,
      label: inst.label,
      baseId: inst.baseId,
      shape: projectionOutputShape(inst.projection),
      unit: getMetric(inst.baseId)?.meta.unit ?? '',
      params: inst.params,
      projection: inst.projection,
      ...(instanceMatchesContract(inst, METRIC_EXPORT_CONTRACT_LONG, engine.capabilities) ? {} : { table: false as const }),
    })),
  }
}

/** The metric library itself: every base metric an instance can be built on. */
export function metricCatalog() {
  return listMetrics().map(({ meta }) => ({
    id: meta.id,
    label: meta.label,
    unit: meta.unit,
    shape: meta.rawShape,
    description: meta.description,
    params: meta.params.map(p => p.id),
  }))
}

const WINDOW = { windowSize: 1000, stepSize: 1000 }

/** The shapes a metrics table holds. */
const TABLE_SHAPES = [METRIC_EXPORT_CONTRACT_LONG.outputShape].flat()

/**
 * Everything needed to write an instance of one base metric into an
 * Analysis: its parameters with their defaults and allowed values, every
 * projection it accepts with what it gives (the first is the default;
 * `table: false` marks one a metrics table cannot hold), and `example`, an
 * entry of `metrics` as it would be written. `undefined` for an unknown id.
 */
export function metricDetail(id: string) {
  const recipe = getRecipe(id)
  const meta = getMetric(id)?.meta
  if (!recipe || !meta) return undefined
  const projections = acceptedProjections(id)
  const fitsTable = (leaf: LeafProjection) => TABLE_SHAPES.includes(PROJECTION_LEAVES[leaf.kind].outputShape)
  // Written out in full: a summary leaf carries its statistic.
  const written = projections.map(leaf => ({
    leaf,
    projection: {
      ...leaf,
      ...(meta.sampleSummary && isSummaryLeafKind(leaf.kind) ? { statistic: 'mean' as const } : {}),
    },
  }))
  return {
    ...metricCatalog().find(m => m.id === id)!,
    /** When a Value is empty (undefined), not a number. */
    emptyWhen: baseEmptyWhen(id),
    params: meta.params.map(p => ({
      id: p.id,
      label: p.label,
      type: p.type,
      default: p.default,
      ...(p.options ? { options: p.options.map(o => o.value) } : {}),
      ...(p.min !== undefined ? { min: p.min } : {}),
      ...(p.max !== undefined ? { max: p.max } : {}),
      ...(p.description ? { description: p.description } : {}),
    })),
    // One entry per kind; a kind with a reducer lists the reducers it takes.
    projections: written
      .filter(({ leaf }, i) => written.findIndex(w => w.leaf.kind === leaf.kind) === i)
      .map(({ leaf, projection }) => ({
        projection,
        ...('reducer' in leaf
          ? { reducers: projections.flatMap(l => (l.kind === leaf.kind && 'reducer' in l ? [l.reducer] : [])) }
          : {}),
        gives:
          PROJECTION_LEAVES[leaf.kind].hint +
          (leaf.kind === 'matrix-aggregate' ? '; add "exclude": "diagonal" to leave out self-transitions' : ''),
        ...(fitsTable(leaf) ? {} : { table: false }),
      })),
    /** The values `"reduction"` takes: how participants' values become one, in a table per selection and in plots. */
    reductions: soundReductions(meta.measurementClass),
    /** The one used when an entry sets none. */
    ...(soundReductions(meta.measurementClass).length > 0 ? { reduction: effectiveReduction(meta, undefined) } : {}),
    /** The values `"statistic"` takes: how each participant's sample collapses. */
    ...(meta.sampleSummary ? { statistics: SUMMARY_STATISTIC_OPTIONS.map(o => o.value) } : {}),
    /** Whether a projection giving one value or one per AOI can be cut into time windows. */
    windowed: projections.some(
      leaf => recipeSupports(recipe, { kind: 'windowed', window: WINDOW, inner: leaf }) === true
    )
      ? {
          kind: 'windowed',
          window: meta.windowUnit === 'ms' ? WINDOW : { windowSize: 10, stepSize: 10 },
          inner: '<a projection above>',
        }
      : false,
    /** What a window is counted in: milliseconds, or fixations. */
    windowUnit: meta.windowUnit,
    example: {
      id: `my-${id}`,
      baseId: id,
      params: Object.fromEntries(meta.params.map(p => [p.id, p.default])),
      // The first projection a metrics table can hold.
      projection: (written.find(w => fitsTable(w.leaf)) ?? written[0]).projection,
    },
  }
}

