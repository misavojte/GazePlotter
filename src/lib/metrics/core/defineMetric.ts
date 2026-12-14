import type { ParamDef, ParamsOf } from './params'
import { reduceNumeric } from './numeric'
import { maskSlots, type Metric, type MetricMeta, type MetricRecipe } from './dsl'

// On globalThis so it survives the module-graph re-evaluations Vite dev mode
// performs across SSR / client / HMR passes — otherwise a definition file runs
// twice and throws on duplicate registration.
interface RegistryState {
  recipes: Map<string, MetricRecipe<any, any>>
  order: string[]
}
const REGISTRY_KEY = Symbol.for('gazeplotter.metrics.registry')
const _state: RegistryState =
  (globalThis as Record<symbol, unknown>)[REGISTRY_KEY] as RegistryState ??
  ((globalThis as Record<symbol, unknown>)[REGISTRY_KEY] = {
    recipes: new Map<string, MetricRecipe<any, any>>(),
    order: [],
  })
const _recipes = _state.recipes
const _order = _state.order

export function defineMetric<
  const Params extends readonly ParamDef<any>[],
  Acc,
>(recipe: MetricRecipe<ParamsOf<Params>, Acc> & { params?: Params }): Metric {
  const stored = withKeptEntries(withDerivedFinalize(recipe as MetricRecipe<any, any>))
  assertShapeLifecycleInvariant(stored)
  // Idempotent on the id: an HMR re-evaluation swaps in the fresh closure but
  // keeps registration order.
  if (!_recipes.has(recipe.id)) _order.push(recipe.id)
  _recipes.set(recipe.id, stored)
  return metricFor(stored)
}

/**
 * A `sampleSummary` recipe's `finalize` IS its sample collapsed per slot by
 * `ctx.summaryStatistic` — what the declaration MEANS — so the DSL writes it
 * rather than trusting each recipe to spell the same sentence. An explicit
 * `finalize` still wins, for a sample whose vector isn't the plain collapse.
 */
function withDerivedFinalize(r: MetricRecipe<any, any>): MetricRecipe<any, any> {
  if (!r.sampleSummary || r.finalize || typeof r.individuals !== 'function') return r
  const { individuals, flush } = r
  return {
    ...r,
    finalize: (acc, slots, ctx) => {
      flush?.(acc, slots)
      return individuals(acc).map(sample => reduceNumeric(sample, ctx.summaryStatistic))
    },
  }
}

/**
 * The runtime half of {@link MetricRecipe.keptEntries}: every `finalize`
 * output loses the non-AOI entries the instance does not keep (NaN), so each
 * scan path (plain, batched, windowed) and each finalizer reads one rule.
 */
function withKeptEntries(r: MetricRecipe<Record<string, unknown>, unknown>): MetricRecipe<Record<string, unknown>, unknown> {
  const { keptEntries, finalize } = r
  if (!keptEntries || !finalize) return r
  return {
    ...r,
    finalize: (acc, slots, ctx) => {
      const raw = finalize(acc, slots, ctx)
      const kept = keptEntries(ctx.params, slots)
      maskSlots(r.rawShape, raw, slots.entries.filter(slot => !kept.includes(slot)))
      return raw
    },
  }
}

/**
 * `participant-pair-matrix` recipes compute via {@link MetricRecipe.scanGroup}
 * and must NOT define the scan trio; every other shape is the reverse. Codified
 * here so no recipe slides into a hybrid mode where the runtime would have to
 * pick between two APIs.
 */
function assertShapeLifecycleInvariant(r: MetricRecipe<any, any>): void {
  const isGroupShape = r.rawShape === 'participant-pair-matrix'
  const hasGroup = typeof r.scanGroup === 'function'
  const hasPerParticipant =
    typeof r.init === 'function' &&
    typeof r.onFixation === 'function' &&
    typeof r.finalize === 'function'

  if (isGroupShape) {
    if (!hasGroup) {
      throw new Error(
        `[metrics] recipe "${r.id}" has rawShape 'participant-pair-matrix' but defines no scanGroup`,
      )
    }
    if (r.init || r.onFixation || r.finalize) {
      throw new Error(
        `[metrics] recipe "${r.id}" has rawShape 'participant-pair-matrix'; init/onFixation/finalize must be omitted`,
      )
    }
    if (r.accumulation) {
      throw new Error(
        `[metrics] recipe "${r.id}" computes via scanGroup and has no per-fixation accumulation; omit 'accumulation'`,
      )
    }
    return
  }

  if (hasGroup) {
    throw new Error(
      `[metrics] recipe "${r.id}" defines scanGroup but rawShape is "${r.rawShape}"; scanGroup is reserved for participant-pair-matrix`,
    )
  }
  if (!hasPerParticipant) {
    throw new Error(
      `[metrics] recipe "${r.id}" must define init, onFixation, and finalize`,
    )
  }
  if (!r.accumulation) {
    throw new Error(
      `[metrics] recipe "${r.id}" must declare its accumulation semantics ` +
        `('clippedDuration' | 'clippedDurationShare' | 'midpointCount' | 'stateful') — ` +
        `see MetricRecipe.accumulation`,
    )
  }
  // The eye-movement-type and event axes are SHAPES, never parameters, so
  // scanning a source and declaring its vector shape are inseparable. And the
  // fused driver's per-AOI-slot assembly assumes fixation scans, so these stay
  // 'stateful', on the trio path.
  const axisSources = [['categories', 'category-vector'], ['events', 'event-vector']] as const
  for (const [source, shape] of axisSources) {
    if (r.scanSource === source && r.rawShape !== shape) {
      throw new Error(
        `[metrics] recipe "${r.id}" scans ${source} and must declare rawShape: '${shape}'`,
      )
    }
    if (r.rawShape === shape && r.scanSource !== source) {
      throw new Error(
        `[metrics] recipe "${r.id}" declares rawShape '${shape}' and must scan with scanSource: '${source}'`,
      )
    }
    if (r.scanSource === source && r.accumulation !== 'stateful') {
      throw new Error(
        `[metrics] recipe "${r.id}" scans ${source} and must declare accumulation: 'stateful'`,
      )
    }
  }
  // MEMBERSHIP. Additivity is the only thing that depends on this rule, so the
  // `extensive` class must say it out loud rather than inherit a default — a count
  // that silently takes 'all' stops summing to the unwindowed total, and a mean
  // that silently takes 'own' reports NaN for a window a fixation plainly covers.
  if (r.windowUnit === 'ms' && r.measurementClass === 'extensive' && !r.windowMembership) {
    throw new Error(
      `[metrics] recipe "${r.id}" is extensive and windowed in ms, so it must declare ` +
        `windowMembership: 'own' (indivisible events, keeps per-window values summing to ` +
        `the total) or 'all' (divisible contribution, e.g. clipped dwell)`,
    )
  }
  // The fused driver's `midpointCount` kernel IS the 'own' rule; a clipped kernel
  // IS the 'all' rule. Declaring the opposite is the contradiction `fixated` shipped
  // with (clipped dwell, midpoint gate), so make it unrepresentable.
  if (r.accumulation === 'midpointCount' && r.windowMembership !== 'own') {
    throw new Error(
      `[metrics] recipe "${r.id}" accumulates 'midpointCount' but declares ` +
        `windowMembership '${r.windowMembership}'; counting an indivisible event requires 'own'`,
    )
  }
  if (
    (r.accumulation === 'clippedDuration' || r.accumulation === 'clippedDurationShare') &&
    r.windowMembership === 'own'
  ) {
    throw new Error(
      `[metrics] recipe "${r.id}" clips its contribution to the window, which already ` +
        `partitions divisible time; windowMembership 'own' would also drop the clipped ` +
        `remainder of every boundary-crossing fixation`,
    )
  }
  // ONE declaration channel for the summary statistic: the SUMMARY projection.
  // A recipe-level `statistic` param is the retired second channel, rejected
  // here so it cannot be reinvented on any recipe.
  if (r.params?.some(p => p.id === 'statistic')) {
    throw new Error(
      `[metrics] recipe "${r.id}" declares a 'statistic' param — the summary choice lives on the SUMMARY projection (declare sampleSummary + individuals), never on the recipe`,
    )
  }
  // Known visibility is cut to one scope per scan; windows share one ctx.
  const needsVisibility = (r.needs ?? []).includes('known-visibility') || (r.params ?? []).some(p => p.whenOn?.needs?.includes('known-visibility'))
  if (needsVisibility && r.supportsWindowing !== false) {
    throw new Error(
      `[metrics] recipe "${r.id}" can need known visibility, which is read per scope; declare supportsWindowing: false`,
    )
  }
  if (r.keptEntries && ((r.rawShape !== 'aoi-vector' && r.rawShape !== 'aoi-pair-matrix') || r.accumulation !== 'stateful')) {
    throw new Error(
      `[metrics] recipe "${r.id}" declares keptEntries, which only a by-slot shape finalized by its own scan has; use rawShape 'aoi-vector' or 'aoi-pair-matrix' with accumulation 'stateful'`,
    )
  }
  for (const p of r.params ?? []) {
    if (p.options && p.type !== 'enum') {
      throw new Error(`[metrics] recipe "${r.id}" declares options on param '${p.id}', which is not an enum`)
    }
    for (const o of p.options ?? []) {
      // An option offered only where a fact holds acts as an offered one elsewhere.
      const actsAs = p.options?.find(other => other.value === o.worksAs)
      if (o.onlyWith ? !actsAs || actsAs.onlyWith : o.worksAs !== undefined) {
        throw new Error(
          `[metrics] recipe "${r.id}" param '${p.id}' option '${o.value}': an option with onlyWith names worksAs, an option offered everywhere; only such an option names worksAs`,
        )
      }
    }
  }
  if (r.params?.some(p => p.whenOn && p.type !== 'boolean')) {
    throw new Error(`[metrics] recipe "${r.id}" declares whenOn on a param that is not boolean`)
  }
  if (r.sampleSummary) {
    if (typeof r.individuals !== 'function') {
      throw new Error(
        `[metrics] recipe "${r.id}" declares sampleSummary but no individuals — a summarized sample must stay inspectable`,
      )
    }
  } else if (r.flush) {
    // Without a sample, `flush` is an unrun hook.
    throw new Error(
      `[metrics] recipe "${r.id}" defines flush without sampleSummary — fold it into finalize`,
    )
  }
}

export function getRecipe(id: string): MetricRecipe<any, any> | undefined {
  return _recipes.get(id)
}


export function getMetric(id: string): Metric | undefined {
  const r = _recipes.get(id)
  return r ? metricFor(r) : undefined
}

export function listMetrics(): Metric[] {
  return _order.map(id => metricFor(_recipes.get(id)!))
}

/**
 * The public `Metric` view, built ONCE per recipe object (a recipe is
 * immutable after registration, so its meta is too). Memoized for IDENTITY
 * rather than allocation: `getMetric(id) === getMetric(id)` holds, so a
 * `$derived` over a metric never re-runs on a rebuilt wrapper.
 *
 * Keyed on the recipe OBJECT, so an HMR re-registration misses and rebuilds.
 */
const _metricCache = new WeakMap<MetricRecipe<any, any>, Metric>()

function metricFor(r: MetricRecipe<any, any>): Metric {
  let m = _metricCache.get(r)
  if (!m) {
    m = Object.freeze({ meta: Object.freeze(toMeta(r)) })
    _metricCache.set(r, m)
  }
  return m
}

function toMeta(r: MetricRecipe<any, any>): MetricMeta {
  return {
    id: r.id,
    label: r.label,
    unit: r.unit,
    description: r.description,
    category: r.category,
    rawShape: r.rawShape,
    needsCoordinates: r.needsCoordinates ?? false,
    windowUnit: r.windowUnit,
    params: r.params ?? [],
    searchTags: r.searchTags ?? [],
    measurementClass: r.measurementClass,
    defaultReduction: r.defaultReduction ?? 'mean',
    supportsWindowing: r.supportsWindowing ?? true,
    firstSpanOnly: r.firstSpanOnly ?? false,
    oneSpan: r.oneSpan ?? false,
    providesAnyFixation: r.providesAnyFixation ?? false,
    aoiAggregate: r.aoiAggregate,
    sampleSummary: r.sampleSummary ?? false,
    emptyWhen: r.emptyWhen,
    needs: r.needs ?? [],
  }
}
