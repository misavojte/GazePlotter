/**
 * What a loaded dataset contains, as plain JSON: the names a caller needs
 * to choose stimuli, participants and selections, and the recording spans
 * the metrics will range over. The metrics are `metricInstances`.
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
import type { DataCapabilities, DataType, DatasetHistoryEntry, StudyDesign } from '../types'
import { getMetric, getRecipe, listMetrics } from '$lib/metrics/core/defineMetric'
import { SUMMARY_STATISTIC_OPTIONS } from '$lib/metrics/core/params'
import { soundReductions } from '$lib/metrics/core/measurement'
import { effectiveReduction } from '$lib/metrics/core/aggregation'
import {
  PROJECTION_LEAVES,
  projectionOutputShape,
  type LeafProjection,
} from '$lib/metrics/core/projection'
import { recipeSupports } from '$lib/metrics/core/validation'
import { datasetCanFeed, instanceMatchesContract } from '$lib/metrics/filters'
import { METRIC_EXPORT_CONTRACT_LONG, baseEmptyWhen } from '../export/mappers/metrics'
import { significant } from '../export/encoders/csv'
import type { OutputShape } from '$lib/metrics/core/dsl'
import { createMetricInstance, type MetricInstance } from '$lib/metrics/instances'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { acceptedProjections, exportAnalysis, type Analysis } from './analysis'
import { printMetric, scopesFor } from './metricWords'

export interface Inspection {
  gazeplotter: string
  capabilities: DataCapabilities
  participants: string[]
  /** The AOIs and the event channels, once, when every stimulus has the same; else each stimulus lists its own. */
  aois?: string[]
  events?: string[]
  stimuli: {
    name: string
    aois?: string[]
    events?: string[]
    /** Participants with no fixation on this stimulus: not recorded on it. Left out when there are none. */
    missing?: string[]
    /** Latest recording end on this stimulus, in ms. */
    endMs: number
  }[]
  categories: string[]
  /** Why a table has fewer rows than participants × stimuli: a trial with no fixation has none. */
  trials: { total: number; withoutFixation: number }
  selections: Analysis['selections']
  /**
   * Per axis, a name shown that is not just its name in the file, with the
   * names in the file it stands for (`"Women faces": ["Maid-head", "Wife-head"]`):
   * where a name came from, for a Methods section. Absent when none is.
   */
  renamed?: Partial<Record<'participants' | 'stimuli' | 'categories' | 'aois' | 'events', Record<string, string[]>>>
  /**
   * The metric instances these data can feed, to name in `--metrics`; `table: false` marks one a
   * metrics table cannot hold as it is.
   */
  metrics: { id: string; shape: OutputShape; table?: false }[]
  /** What the names say (the `design` of an Analysis); absent when none is set. */
  design?: StudyDesign
  /** Every `set` on this study, oldest first; absent in files made elsewhere. */
  history?: DatasetHistoryEntry[]
}

/** A dataset's metric instances, less what these files cannot feed
 *  (event metrics without events, spatial ones without coordinates). */
export interface MetricInstances {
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
  const stimuli = getStimuli(engine).map(s => ({
    s,
    aois: getAois(engine, s.id).map(a => a.displayedName),
    events: getEventChannels(engine, s.id).map(c => c.displayedName),
  }))
  // A list every stimulus shares is said once; stimuli that differ each say theirs, when it is not empty.
  const same = (of: (row: (typeof stimuli)[number]) => string[]) =>
    stimuli.length > 0 && stimuli.every(row => of(row).join('\u0000') === of(stimuli[0]).join('\u0000'))
  const sharedAois = same(row => row.aois)
  const sharedEvents = same(row => row.events)
  const rows = stimuli.map(({ s, aois, events }) => {
    const missing = participants
      .filter(p => getNumberOfFixations(engine, s.id, p.id) === 0)
      .map(p => p.displayedName)
    return {
      name: s.displayedName,
      ...(!sharedAois && aois.length > 0 ? { aois } : {}),
      ...(!sharedEvents && events.length > 0 ? { events } : {}),
      ...(missing.length > 0 ? { missing } : {}),
      // To the digits float32 storage holds, as the tables write it.
      endMs: Number(significant(Math.max(0, ...participants.map(p => getParticipantEndTime(engine, s.id, p.id))))),
    }
  })
  return {
    gazeplotter: GAZEPLOTTER_VERSION,
    capabilities: engine.capabilities,
    participants: participants.map(p => p.displayedName),
    ...(sharedAois && stimuli[0].aois.length > 0 ? { aois: stimuli[0].aois } : {}),
    ...(sharedEvents && stimuli[0].events.length > 0 ? { events: stimuli[0].events } : {}),
    stimuli: rows,
    categories: getAllCategories(engine).map(c => c.displayedName),
    trials: { total: participants.length * rows.length, withoutFixation: rows.reduce((n, row) => n + (row.missing?.length ?? 0), 0) },
    selections: exportAnalysis(data).selections,
    ...renamedOf(data),
    metrics: metricInstances(engine).map(({ id, shape, table }) => ({ id, shape, ...(table === false ? { table } : {}) })),
    ...(data.design ? { design: data.design } : {}),
    ...(data.history ? { history: data.history } : {}),
  }
}

/** `renamed`: each name shown with the names in the file under it, where those are not just itself. */
function renamedOf(data: DataType): Pick<Inspection, 'renamed'> {
  const rowsOf = {
    participants: [data.participants.data],
    stimuli: [data.stimuli.data],
    categories: [data.categories.data],
    aois: data.aois.data,
    events: data.eventData.data,
  }
  const renamed: NonNullable<Inspection['renamed']> = {}
  for (const [axis, tables] of Object.entries(rowsOf) as [keyof typeof rowsOf, (string[][] | null | undefined)[]][]) {
    const files = new Map<string, Set<string>>()
    for (const row of tables.flatMap(rows => rows ?? [])) {
      if (!row) continue
      const name = row[1] || row[0]
      files.set(name, (files.get(name) ?? new Set()).add(row[0]))
    }
    const differ = [...files].filter(([name, from]) => from.size > 1 || !from.has(name))
    if (differ.length > 0) renamed[axis] = Object.fromEntries(differ.map(([name, from]) => [name, [...from]]))
  }
  return Object.keys(renamed).length > 0 ? { renamed } : {}
}

export function metricInstances(engine: DataEngine): MetricInstances['metrics'] {
  const data = engine.toDataType()
  if (!data) throw new Error('No dataset loaded')
  return data.metricInstances
    .filter(inst => datasetCanFeed(inst, engine.capabilities))
    .map(inst => ({
      id: inst.id,
      label: inst.label,
      baseId: inst.baseId,
      shape: projectionOutputShape(inst.projection),
      unit: getMetric(inst.baseId)?.meta.unit ?? '',
      params: inst.params,
      projection: inst.projection,
      ...(instanceMatchesContract(inst, METRIC_EXPORT_CONTRACT_LONG, engine.capabilities) ? {} : { table: false as const }),
    }))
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
const NAMELESS: LeafProjection['kind'][] = ['pick-any-fixation', 'aggregate-aoi', 'matrix-diagonal', 'matrix-aggregate']

/** The shapes a metrics table holds. */
const TABLE_SHAPES = [METRIC_EXPORT_CONTRACT_LONG.outputShape].flat()

/**
 * Everything needed to write an instance of one base metric into an
 * Analysis: its parameters with their defaults and allowed values, every
 * scope it accepts after `of` with what it gives (`table: false` marks one a
 * metrics table cannot hold), and `example`, a `metric` line as it would be
 * written. `undefined` for an unknown id.
 */
export function metricDetail(id: string) {
  const recipe = getRecipe(id)
  const meta = getMetric(id)?.meta
  if (!recipe || !meta) return undefined
  const projections = acceptedProjections(id)
  const fitsKind = (kind: LeafProjection['kind']) => TABLE_SHAPES.includes(PROJECTION_LEAVES[kind].outputShape)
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
    /** What follows `of` in a metric line, and what each gives. Without `of`: the metric's own shape. */
    scopes: [...new Set(scopesFor(id).map(s => s.kind))].map(kind => ({
      of: scopesFor(id).filter(s => s.kind === kind).map(s => s.words).join(' | '),
      gives:
        PROJECTION_LEAVES[kind].hint +
        (kind === 'matrix-aggregate' ? '; add `excluding self-transitions` to leave out self-transitions' : ''),
      ...(fitsKind(kind) ? {} : { table: false }),
    })),
    /** The values `across` takes: how participants' values become one in the plots that summarise participants. */
    reductions: soundReductions(meta.measurementClass),
    /** The one used when an entry sets none. */
    ...(soundReductions(meta.measurementClass).length > 0 ? { reduction: effectiveReduction(meta, undefined) } : {}),
    /** The values `stat` takes: how each participant's sample collapses, before `across` reduces the participants. */
    ...(meta.sampleSummary ? { statistics: SUMMARY_STATISTIC_OPTIONS.map(o => o.value) } : {}),
    /** Whether a projection giving one value or one per AOI can be cut into time windows. */
    windowed: projections.some(
      leaf => recipeSupports(recipe, { kind: 'windowed', window: WINDOW, inner: leaf }) === true
    )
      ? meta.windowUnit === 'ms'
        ? 'window 1000ms [step 500ms]'
        : 'window 10fix [step 5fix]'
      : false,
    /** What a window is counted in: milliseconds (`ms`), or fixations (`fix`); the unit is always written. */
    windowUnit: meta.windowUnit === 'ms' ? 'ms' : 'fix',
    /** A line to copy: a scope a metrics table can hold that needs no name (the bare line is the metric's own shape), everything written out. */
    example: printMetric(
      createMetricInstance({
        id: `my-${id}`,
        baseId: id,
        label: `my-${id}`,
        // A scope that needs no name (an AOI the reader has not got yet), when there is one; else the metric's own shape.
        projection: projections.find(leaf => NAMELESS.includes(leaf.kind) && fitsKind(leaf.kind)) ?? projections[0],
      })!
    ),
  }
}

