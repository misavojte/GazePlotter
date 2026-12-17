import './init'
import { getRecipe } from './core/defineMetric'
import {
  cachedGroupResult,
  projectLeaf,
  runProjected,
  runIndividualsAllSlots,
  participantScope,
  runSingleWindow,
  runScanGroup,
  runWindowedGroup,
  type ProjectedResult,
  type Scope,
} from './core/runtime'
import { scanBatch } from './core/scanner'
import { buildAoiSlots } from './core/aoiSlots'
import { reduceFinite } from './core/aggregation'
import type { GroupReduction } from './core/measurement'
import { projectionOutputShape, type Projection } from './core/projection'
import type { AoiSlotInfo, GroupScope, MetricRecipe } from './core/dsl'
import { resolveParams } from './core/params'
import { getAois } from '$lib/data/engine'
import { resolveReduction, type MetricInstance } from './instances'

export type { Scope } from './core/runtime'
export type { GroupScope } from './core/dsl'

/** How the number was produced — recipe + params + projection. Every
 *  MetricResult carries one, so a paper export can cite it verbatim. */
export interface MetricProvenance {
  baseId: string
  params: Record<string, unknown>
  projection: Projection
  /** True when a reference the projection names (an AOI, an eye-movement
   *  type, an event channel) could not be resolved in this dataset. */
  refMissing?: boolean
}

export type MetricResult =
  | { shape: 'scalar';                     metricId: string; unit: string; value: number; isFinite: boolean; provenance: MetricProvenance }
  | { shape: 'aoi-vector';                 metricId: string; unit: string; values: readonly number[]; slots: AoiSlotInfo; provenance: MetricProvenance }
  /** One value per eye-movement type, in the canonical `categoryGroups` order
      (consumers derive names via `categoryGroupNames(engine)`). */
  | { shape: 'category-vector';            metricId: string; unit: string; values: readonly number[]; provenance: MetricProvenance }
  /** One value per event channel of the scope's stimulus, in `eventGroups`
      order (consumers derive names via `eventGroupNames(engine, stimulusId)`). */
  | { shape: 'event-vector';               metricId: string; unit: string; values: readonly number[]; provenance: MetricProvenance }
  /** Row and column index = slot (AOIs, No AOI, Outside): `size` is `slots.anyFixationSlot`. */
  | { shape: 'aoi-pair-matrix';            metricId: string; unit: string; matrix: readonly number[]; size: number; slots: AoiSlotInfo; provenance: MetricProvenance }
  | { shape: 'participant-pair-matrix';    metricId: string; unit: string; matrix: readonly number[]; size: number; participantIds: readonly number[]; provenance: MetricProvenance }
  | { shape: 'scalar-timeseries';          metricId: string; unit: string; values: readonly number[]; timeline: readonly number[]; provenance: MetricProvenance }
  /** Window w's aoi-vector at `[w × slots.totalSlots, (w + 1) × slots.totalSlots)` of one flat array (read it, never write: it is cached). */
  | { shape: 'aoi-vector-timeseries';      metricId: string; unit: string; vectors: Float64Array; timeline: readonly number[]; slots: AoiSlotInfo; provenance: MetricProvenance }

/** Compute a metric instance for a single participant. */
export function query(instance: MetricInstance, scope: Scope): MetricResult {
  const recipe = getRecipe(instance.baseId)
  if (!recipe) return emptyResult(instance, 'scalar', '')
  // Group-shape recipes need a participant SET, not a single Scope.
  if (recipe.rawShape === 'participant-pair-matrix') {
    return emptyResult(instance, 'participant-pair-matrix', recipe.unit)
  }
  const projected = runProjected(instance, scope)
  if (!projected) return emptyResult(instance, 'scalar', recipe.unit)
  return wrapProjectedResult(recipe, instance, projected)
}

/**
 * Compute many instances in a single segment pass per participant. Windowed
 * instances fall back to the standard `query()` path (separate scans).
 */
export function queryBatch(instances: readonly MetricInstance[], scope: Scope): Map<string, MetricResult> {
  const out = new Map<string, MetricResult>()
  const windowed: MetricInstance[] = []
  const plain: MetricInstance[] = []
  for (const inst of instances) {
    // Group-shape recipes don't compose with per-participant batching;
    // consumers call queryGroup directly.
    const r = getRecipe(inst.baseId)
    if (r?.rawShape === 'participant-pair-matrix') continue
    ;(inst.projection.kind === 'windowed' ? windowed : plain).push(inst)
  }

  if (plain.length > 0) {
    const raws = scanBatch(
      scope.engine,
      scope.stimulusId,
      scope.participantId,
      plain,
      scope.spans,
      scope.aoiSelectionId,
    )
    const slots = buildAoiSlots(scope.engine, scope.stimulusId, scope.aoiSelectionId)
    if (slots) {
      const aoiNames = getAois(scope.engine, scope.stimulusId, scope.aoiSelectionId).map(a => a.name)
      for (const inst of plain) {
        const recipe = getRecipe(inst.baseId)
        if (!recipe) continue
        const raw = raws.get(inst.id)
        if (!raw) continue
        out.set(inst.id, wrapProjectedResult(recipe, inst,
          projectLeaf(recipe, inst.projection, scope.engine, scope.stimulusId, aoiNames, raw, slots)))
      }
    }
  }
  for (const inst of windowed) out.set(inst.id, query(inst, scope))
  return out
}

/** Compute a metric instance reduced across participants per the effective `reduction`. */
export function queryGroup(instance: MetricInstance, group: GroupScope): MetricResult {
  const recipe = getRecipe(instance.baseId)
  if (!recipe) return emptyResult(instance, 'scalar', '')
  // Group-shape recipes own the full computation: participants ARE the axis,
  // so there is nothing to reduce across.
  if (recipe.rawShape === 'participant-pair-matrix') {
    if (!recipe.scanGroup) return emptyResult(instance, 'participant-pair-matrix', recipe.unit)
    const groupResult = runScanGroup(recipe, instance, group)
    return {
      shape: 'participant-pair-matrix',
      metricId: recipe.id,
      unit: recipe.unit,
      matrix: groupResult.matrix,
      size: groupResult.participantIds.length,
      participantIds: groupResult.participantIds,
      provenance: provenanceOf(instance),
    }
  }
  // Resolved in ONE place, shared with the label, so what is computed always
  // matches what is disclosed.
  const method = resolveReduction(instance)
  const projection = instance.projection
  const projected = cachedGroupResult(instance, group, () => {
    // Into the runtime, so plot transformers don't reimplement per-cell reduction.
    if (projection.kind === 'windowed') return runWindowedGroup(recipe, instance, group, projection, method)
    const aoiNames = getAois(group.engine, group.stimulusId, group.aoiSelectionId).map(a => a.name)
    const slots = buildAoiSlots(group.engine, group.stimulusId, group.aoiSelectionId)
    if (!slots) return null
    // Project WITHIN each participant first, then reduce: the group value is the
    // per-participant mean (or cohort total) of what `query` gives each of them.
    // Order matters for `aggregate-aoi`, whose winning AOI may differ between
    // participants; the mean vector's extreme is not the mean of their extremes.
    const perParticipant = group.ranges.participantIds.map((_, index) =>
      projectLeaf(recipe, projection, group.engine, group.stimulusId, aoiNames,
        runSingleWindow(recipe, instance, participantScope(group, index)), slots)
    )
    return {
      shape: projectionOutputShape(projection),
      values: reducePerSlot(perParticipant.map(p => p.values), method),
      slots,
      refMissing: perParticipant.some(p => p.refMissing),
    }
  })
  if (!projected) return emptyResult(instance, 'scalar', recipe.unit)
  return wrapProjectedResult(recipe, instance, projected)
}

/** Per-event values by slot from ONE participant scan — the beeswarm's dots.
 *  `null` for recipes with no `individuals`; use the aggregate `query`. */
export function queryIndividualsAllSlots(instance: MetricInstance, scope: Scope): readonly (readonly number[])[] | null {
  const recipe = getRecipe(instance.baseId)
  if (!recipe) return null
  return runIndividualsAllSlots(recipe, instance, scope)
}

/**
 * Per-slot pooled sample, parallel to the requested `slots`: each dot's value,
 * and who contributed it as an index into `participantNames` (the table the
 * caller passed, shared, never copied per dot).
 */
export interface PooledIndividuals {
  values: Float64Array[]
  owners: Uint32Array[]
  participantNames: readonly string[]
}

/**
 * THE beeswarm-pooling rule for every distribution plot: pool each
 * participant's per-EVENT sample per slot, tagged with who contributed it.
 *
 * A metric declaring `individuals` contributes EVERY event as its own dot; one
 * without contributes a single dot per participant from the cached aggregate.
 * Non-finite values drop — NaN means "no such sample here" and must leave the
 * distribution rather than sit at zero and drag it, while a real 0 is data.
 *
 * ONE scan per participant regardless of slot count: the per-slot individuals
 * come from a single accumulator, and the aggregate is fetched lazily, only
 * for slots needing the fallback. Callers pass the slots they will draw, so a
 * narrowed plot does no extra work. Within a slot, values stay in participant
 * order — the dot order the tooltips rely on.
 */
export function queryPooledIndividuals(
  instance: MetricInstance,
  scopes: readonly Scope[],
  participantNames: readonly string[],
  slots: readonly number[],
): PooledIndividuals {
  const perParticipant = scopes.map(scope => queryIndividualsAllSlots(instance, scope))
  // Lazy + reused per participant: the fallback for slots with no individuals,
  // and the only source for metrics without the hook. `query` is cached, so
  // this scans at most once per participant.
  const aggregates: (readonly number[] | undefined)[] = new Array(scopes.length)
  const dotOf = (p: number, slot: number): number => {
    let aggregate = aggregates[p]
    if (!aggregate) {
      const r = query(instance, scopes[p])
      // Whichever vector shape the plot's contract admitted.
      aggregate = aggregates[p] = r.shape === 'aoi-vector' || r.shape === 'category-vector' || r.shape === 'event-vector' ? r.values : []
    }
    return aggregate[slot] ?? Number.NaN
  }

  const values: Float64Array[] = []
  const owners: Uint32Array[] = []
  for (const slot of slots) {
    // Two passes over the participants: count the dots, then fill exactly sized arrays.
    let n = 0
    for (let p = 0; p < scopes.length; p++) {
      const individuals = perParticipant[p]?.[slot]
      if (individuals && individuals.length > 0) {
        for (let k = 0; k < individuals.length; k++) if (Number.isFinite(individuals[k])) n++
      } else if (Number.isFinite(dotOf(p, slot))) n++
    }
    const v = new Float64Array(n)
    const o = new Uint32Array(n)
    let at = 0
    for (let p = 0; p < scopes.length; p++) {
      const individuals = perParticipant[p]?.[slot]
      if (individuals && individuals.length > 0) {
        for (let k = 0; k < individuals.length; k++) {
          const x = individuals[k]
          if (Number.isFinite(x)) {
            v[at] = x
            o[at++] = p
          }
        }
      } else {
        const x = dotOf(p, slot)
        if (Number.isFinite(x)) {
          v[at] = x
          o[at++] = p
        }
      }
    }
    values.push(v)
    owners.push(o)
  }
  return { values, owners, participantNames }
}

/**
 * The non-AOI entries a result of `instance` carries on `layout`: those its
 * recipe keeps (`MetricRecipe.keptEntries`), else every entry. The others hold NaN.
 */
export function keptEntriesOf(
  recipe: Pick<MetricRecipe<Record<string, unknown>, unknown>, 'params' | 'keptEntries'>,
  instance: MetricInstance,
  layout: AoiSlotInfo
): readonly number[] {
  return recipe.keptEntries ? recipe.keptEntries(resolveParams(recipe.params, instance.params), layout) : layout.entries
}

// ─── Internal helpers ────────────────────────────────────────────────────────

function wrapProjectedResult(
  recipe: Pick<MetricRecipe<Record<string, unknown>, unknown>, 'id' | 'unit' | 'params' | 'keptEntries'>,
  instance: MetricInstance,
  projected: ProjectedResult,
): MetricResult {
  const { id: metricId, unit } = recipe
  const provenance = provenanceOf(instance, projected.refMissing)
  const { values, shape } = projected
  // The layout only: the scan's superset holds the engine's cell view and
  // hit index, which a result must never carry.
  const { totalSlots, noAoiSlot, outsideSlot, anyFixationSlot } = projected.slots
  const layout: AoiSlotInfo = { totalSlots, noAoiSlot, outsideSlot, anyFixationSlot, entries: projected.slots.entries }
  const slots: AoiSlotInfo = { ...layout, entries: keptEntriesOf(recipe, instance, layout) }
  if (shape === 'scalar') {
    const v = values[0] ?? Number.NaN
    return { shape, metricId, unit, value: v, isFinite: Number.isFinite(v), provenance }
  }
  if (shape === 'aoi-vector') {
    return { shape, metricId, unit, values, slots, provenance }
  }
  if (shape === 'category-vector' || shape === 'event-vector') {
    return { shape, metricId, unit, values, provenance }
  }
  if (shape === 'scalar-timeseries') {
    return { shape, metricId, unit, values, timeline: projected.timeline ?? [], provenance }
  }
  if (shape === 'aoi-vector-timeseries') {
    const vectors = projected.vectors ?? new Float64Array(0)
    return { shape, metricId, unit, vectors, timeline: projected.timeline ?? [], slots, provenance }
  }
  if (shape === 'participant-pair-matrix') {
    // Unreachable today: queryGroup short-circuits scanGroup recipes upstream.
    const size = Math.round(Math.sqrt(values.length))
    return { shape, metricId, unit, matrix: values, size, participantIds: [], provenance }
  }
  const size = Math.round(Math.sqrt(values.length))
  return { shape: 'aoi-pair-matrix', metricId, unit, matrix: values, size, slots, provenance }
}

function provenanceOf(instance: MetricInstance, refMissing?: boolean): MetricProvenance {
  return {
    baseId: instance.baseId,
    params: instance.params,
    projection: instance.projection,
    refMissing: refMissing || undefined,
  }
}

/** Provenance always describes the real instance: there is no synthesized
 *  fallback, so an empty result stays as citable as a populated one. */
function emptyResult(
  instance: MetricInstance,
  shape: 'scalar' | 'participant-pair-matrix',
  unit: string,
): MetricResult {
  const metricId = instance.baseId
  const provenance = provenanceOf(instance)
  if (shape === 'scalar') return { shape: 'scalar', metricId, unit, value: Number.NaN, isFinite: false, provenance }
  return { shape: 'participant-pair-matrix', metricId, unit, matrix: [], size: 0, participantIds: [], provenance }
}

/** rows × slots → one value per slot. Only the iteration lives here; the
 *  reduction maths stays in `reduceFinite`. */
function reducePerSlot(rows: readonly (readonly number[])[], method: GroupReduction): number[] {
  if (rows.length === 0) return []
  const slotCount = rows[0].length
  const out = new Array<number>(slotCount)
  const column: number[] = new Array(rows.length)
  for (let s = 0; s < slotCount; s++) {
    for (let r = 0; r < rows.length; r++) column[r] = rows[r][s]
    out[s] = reduceFinite(column, method)
  }
  return out
}
