/**
 * The filter between a plot's `PlotMetricContract` and the metric library:
 * does this instance match, could this recipe instantiate into it, which
 * instances apply — always against what the DATASET can feed it.
 */
import { maskOf, meets, type Requirement } from '$lib/data/capabilities'
import type { Metric, MetricMeta, MetricNeed, OutputShape } from './core/dsl'
import type { MetricInstance } from './instances'
import type { Reads } from '$lib/data/engine/selectors/selectionSelectors'
import { getRecipe } from './core/defineMetric'
import {
  PROJECTION_LEAVES,
  inWindow,
  leafOf,
  type LeafKind,
  type LeafProjection,
  type Projection,
} from './core/projection'
import { recipeSupports } from './core/validation'
import { paramIsOn } from './core/params'
import {
  soundReductions,
  distributionStatistics,
  supportedMatrixReducers,
  type GroupReduction,
  type DistributionStat,
} from './core/measurement'

/**
 * How a plot treats the cross-participant dimension. With a metric's
 * `measurementClass`, this decides which controls the library offers.
 *
 *   - `reduce`          one value per cell → a {@link GroupReduction}
 *     (AOI Timeline, Transition matrix).
 *   - `distribution`    the per-participant distribution → a
 *     {@link DistributionStat} overlay (AOI Comparison / bar).
 *   - `per-participant` one series each, no reduction (Metric Timeline).
 *   - `samples`         participants are the N of a statistic (Correlation).
 *   - `group-axis`      participants are the matrix axes (Scanpath comparison).
 */
type CrossParticipantMode =
  | 'reduce'
  | 'distribution'
  | 'per-participant'
  | 'samples'
  | 'group-axis'

export type PlotMetricContract = {
  outputShape: OutputShape | readonly OutputShape[]
  windowing: 'forbidden' | 'required' | 'allowed'
  crossParticipant: CrossParticipantMode
  multiSelect?: boolean
}

/** The intersection of plot capability and metric nature: the metric's sound
 *  set when the plot reduces to one value per cell, else `[]`. */
export function contractReductions(c: PlotMetricContract, meta: MetricMeta): GroupReduction[] {
  return c.crossParticipant === 'reduce' ? soundReductions(meta.measurementClass) : []
}

function contractLeafKinds(c: PlotMetricContract): LeafKind[] {
  const shapes: readonly OutputShape[] = Array.isArray(c.outputShape) ? c.outputShape : [c.outputShape]
  return (Object.keys(PROJECTION_LEAVES) as LeafKind[]).filter(k =>
    shapes.includes(PROJECTION_LEAVES[k].outputShape)
  )
}

/**
 * A minimal valid leaf of `kind`, only ever passed to {@link recipeSupports}
 * to ask whether the kind is reachable. AOI names are irrelevant to validity
 * (name-refs always pass), but a reducer-bearing kind must carry a reducer the
 * metric actually offers or its gate fails spuriously.
 */
function representativeLeaf(meta: MetricMeta, kind: LeafKind): LeafProjection {
  switch (kind) {
    case 'pick-aoi':
    case 'matrix-row':
    case 'matrix-col':
      return { kind, aoiRef: { by: 'name', name: '' } }
    case 'pick-category':
      return { kind, categoryName: '' }
    case 'pick-event':
      return { kind, eventName: '' }
    case 'matrix-cell':
      return { kind, fromAoi: { by: 'name', name: '' }, toAoi: { by: 'name', name: '' } }
    case 'aggregate-aoi':
      return { kind, reducer: meta.aoiAggregate?.max ? 'max' : 'min' }
    case 'matrix-aggregate':
      return { kind, reducer: supportedMatrixReducers(meta.measurementClass)[0] ?? 'mean' }
    default:
      return { kind } as LeafProjection
  }
}

/**
 * "What could I build from this metric here?" — the contract's allowed leaves,
 * each validated through {@link recipeSupports}, which is the ONE authority on
 * availability (raw shape, `providesAnyFixation`, `aoiAggregate`,
 * `sampleSummary`, windowing, author `rejects`). Never pre-filter through a
 * second enumerator; the one that existed re-encoded three of those gates and
 * drifted.
 */
export function metricLeafKindsInContract(
  m: Metric,
  c: PlotMetricContract,
  /** The params being configured; omitted, every param is at its default. */
  params?: Record<string, unknown>,
): LeafKind[] {
  const recipe = getRecipe(m.meta.id)
  if (!recipe) return []
  const windowed = c.windowing === 'required'
  return contractLeafKinds(c).filter(kind => {
    const leaf = representativeLeaf(m.meta, kind)
    const projection = inWindow(leaf, windowed ? { windowSize: 500, stepSize: 500 } : undefined)
    return recipeSupports(recipe, projection, params) === true
  })
}

/** What an instance reads, for who was recorded for it (`isRecordedFor`): the scan source {@link metricRequires} keys on. */
export const instanceReads = (inst: MetricInstance): Reads => (getRecipe(inst.baseId)?.rawShape === 'event-vector' ? 'events' : 'eyeMovements')

const requirements = new Map<string, { keys: Requirement; mask: number }>()

/**
 * What a metric asks of a trial's data (`$lib/data/capabilities`):
 * event-vector recipes scan event occurrences, every other shape scans eye
 * movements (shape and scan source are a registration invariant), and a
 * recipe reading fixation x/y also needs gaze positions. Memoized by id.
 * Without it in the study a metric is hidden EVERYWHERE (library, pickers,
 * plots, exports): the same picker/compute parity the correlation gate pins.
 */
export function metricRequires(m: { id: string; rawShape: OutputShape; needsCoordinates?: boolean }): { keys: Requirement; mask: number } {
  let known = requirements.get(m.id)
  if (!known) {
    const keys: Requirement = m.rawShape === 'event-vector' ? ['events'] : m.needsCoordinates ? ['eyeMovements', 'gazePositions'] : ['eyeMovements']
    known = { keys, mask: maskOf(keys) }
    requirements.set(m.id, known)
  }
  return known
}

/** The data half of {@link instanceMatchesContract} alone, against the study's bits (`DataEngine.studyBits`): for lists
 *  that still SHOW contract-mismatched rows (disabled, with a reason) but
 *  never ones the data cannot feed, e.g. the metric-export picker. */
export function datasetCanFeed(
  inst: MetricInstance,
  bits: number,
): boolean {
  const recipe = getRecipe(inst.baseId)
  return !!recipe && meets(bits, metricRequires(recipe).mask)
}

export function instanceMatchesContract(
  inst: MetricInstance,
  c: PlotMetricContract,
  bits: number,
): boolean {
  const p = inst.projection
  const windowed = p.kind === 'windowed'
  if (c.windowing === (windowed ? 'forbidden' : 'required')) return false
  if (!contractLeafKinds(c).includes(leafOf(p).kind)) return false
  if (!datasetCanFeed(inst, bits)) return false
  const recipe = getRecipe(inst.baseId)
  return !!recipe && recipeSupports(recipe, p, inst.params) === true
}

/**
 * What the instance asks of the shown AOIs on a stimulus: its recipe's
 * declared needs, then those of its boolean params that are on, each once.
 * Pure data, so the gate (`unmetNeed` in aoiSlots.ts), describe and valid
 * read one answer.
 */
export function instanceNeeds(inst: MetricInstance): MetricNeed[] {
  const recipe = getRecipe(inst.baseId)
  if (!recipe) return []
  const out = new Set<MetricNeed>(recipe.needs ?? [])
  for (const def of recipe.params ?? []) {
    if (def.whenOn?.needs && paramIsOn(def, inst.params)) for (const need of def.whenOn.needs) out.add(need)
  }
  return [...out]
}

export function metricIsCreatableInContract(
  m: Metric,
  c: PlotMetricContract,
  bits: number,
): boolean {
  if (!meets(bits, metricRequires(m.meta).mask)) return false
  if (c.windowing === 'required' && m.meta.supportsWindowing === false) return false
  return contractLeafKinds(c).some(leaf =>
    PROJECTION_LEAVES[leaf].rawShapes.includes(m.meta.rawShape),
  )
}
