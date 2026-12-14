import type { AoiAggregateLabels, AoiSlotInfo, OutputShape, WindowUnit } from './dsl'
import { reduceNumeric, type AoiReducer } from './numeric'
import type { SummaryStatistic } from './params'

/**
 * Projection is a tree: a LeafProjection reshapes one window's raw finalize
 * output, and an optional `windowed` wrapper carries a WindowSpec + an inner
 * leaf that produces a scalar or an aoi-vector. Every registered leaf has one
 * entry in PROJECTION_LEAVES that owns its effective shape, label, cache key,
 * and apply function — all dispatch reduces to a single registry lookup.
 *
 * Synthesized output shapes from windowing:
 *   windowed × scalar-leaf      → 'scalar-timeseries'
 *   windowed × aoi-vector-leaf  → 'aoi-vector-timeseries'
 */

export type AoiRef =
  | { by: 'name'; name: string }
  | { by: 'slot'; slot: number }

export const MATRIX_REDUCERS = ['sum', 'mean', 'max', 'min'] as const
export type MatrixReducer = typeof MATRIX_REDUCERS[number]

export interface WindowSpec {
  windowSize: number
  /** Required. `stepSize === windowSize` means non-overlapping (the former "epoch"); anything smaller means sliding/overlapping. */
  stepSize: number
}

// ─── Projection tree ────────────────────────────────────────────────────────

export type LeafKind =
  | 'identity-scalar'
  | 'identity-aoi-vector'
  | 'identity-category-vector'
  | 'identity-event-vector'
  | 'identity-aoi-pair-matrix'
  | 'identity-participant-pair-matrix'
  | 'pick-aoi'
  | 'pick-category'
  | 'pick-event'
  | 'pick-any-fixation'
  | 'aggregate-aoi'
  | 'matrix-diagonal'
  | 'matrix-row'
  | 'matrix-col'
  | 'matrix-cell'
  | 'matrix-aggregate'

export type LeafProjection =
  | { kind: 'identity-scalar' }
  | { kind: 'identity-aoi-vector' }
  | { kind: 'identity-category-vector' }
  | { kind: 'identity-event-vector' }
  | { kind: 'identity-aoi-pair-matrix' }
  | { kind: 'identity-participant-pair-matrix' }
  /**
   * ── The SUMMARY leaves ────────────────────────────────────────────────
   * The three that collapse a vector to one number, and so the only ones that
   * may carry `statistic` (see `sampleSummary`). It threads into the scan via
   * `InitCtx.summaryStatistic`, collapsing each participant's sample BEFORE
   * any cross-participant reduction. Absent from the leaf LABEL on purpose:
   * `summaryStatQualifier` discloses it once, so it shows on every plot rather
   * than only those printing a projection readout.
   */
  | { kind: 'pick-aoi';          aoiRef: AoiRef; statistic?: SummaryStatistic }
  /** By displayed name only — portable and MERGE-stable, like name AoiRefs. */
  | { kind: 'pick-category';     categoryName: string; statistic?: SummaryStatistic }
  /** By displayed name only, resolved per stimulus against its event axis. */
  | { kind: 'pick-event';        eventName: string; statistic?: SummaryStatistic }
  | { kind: 'pick-any-fixation'; statistic?: SummaryStatistic }
  | { kind: 'aggregate-aoi';     reducer: AoiReducer }
  | { kind: 'matrix-diagonal' }
  | { kind: 'matrix-row';        aoiRef: AoiRef }
  | { kind: 'matrix-col';        aoiRef: AoiRef }
  | { kind: 'matrix-cell';       fromAoi: AoiRef; toAoi: AoiRef }
  | { kind: 'matrix-aggregate';  reducer: MatrixReducer; exclude?: 'diagonal' }

export interface WindowedProjection {
  kind: 'windowed'
  window: WindowSpec
  /** Invariant: PROJECTION_LEAVES[inner.kind].outputShape ∈ { 'scalar', 'aoi-vector' }. */
  inner: LeafProjection
}

export type Projection = LeafProjection | WindowedProjection

const IDENTITY_MAP: Record<OutputShape, LeafProjection> = {
  scalar: { kind: 'identity-scalar' },
  'aoi-vector': { kind: 'identity-aoi-vector' },
  'category-vector': { kind: 'identity-category-vector' },
  'event-vector': { kind: 'identity-event-vector' },
  'aoi-pair-matrix': { kind: 'identity-aoi-pair-matrix' },
  'participant-pair-matrix': { kind: 'identity-participant-pair-matrix' },
  'scalar-timeseries': { kind: 'identity-scalar' },
  'aoi-vector-timeseries': { kind: 'identity-aoi-vector' },
}

export function identityFor(raw: OutputShape): LeafProjection {
  const id = IDENTITY_MAP[raw]
  if (!id) throw new Error(`identityFor: no identity leaf for output shape "${raw}"`)
  return id
}

export function leafOf(p: Projection): LeafProjection {
  return p.kind === 'windowed' ? p.inner : p
}

export function windowOf(p: Projection): WindowSpec | undefined {
  return p.kind === 'windowed' ? p.window : undefined
}

export function inWindow(leaf: LeafProjection, window?: WindowSpec | null): Projection {
  return window ? { kind: 'windowed', window, inner: leaf } : leaf
}

/** The fields of leaf type `L` that pick an AOI. */
type AoiRefFields<L> = { [P in keyof L]-?: L[P] extends AoiRef ? P : never }[keyof L]

/**
 * Every leaf kind with the fields that pick an AOI. Typed so that a leaf, or
 * a field on one, that picks an AOI fails to compile until it is listed: the
 * AOI name registry renames these, and the slot checks read them.
 */
const LEAF_AOI_REFS: {
  [K in LeafKind]: { [P in AoiRefFields<Extract<LeafProjection, { kind: K }>>]-?: true }
} = {
  'identity-scalar': {},
  'identity-aoi-vector': {},
  'identity-category-vector': {},
  'identity-event-vector': {},
  'identity-aoi-pair-matrix': {},
  'identity-participant-pair-matrix': {},
  'pick-aoi': { aoiRef: true },
  'pick-category': {},
  'pick-event': {},
  'pick-any-fixation': {},
  'aggregate-aoi': {},
  'matrix-diagonal': {},
  'matrix-row': { aoiRef: true },
  'matrix-col': { aoiRef: true },
  'matrix-cell': { fromAoi: true, toAoi: true },
  'matrix-aggregate': {},
}

const isAoiRef = (value: unknown): value is AoiRef =>
  typeof value === 'object' &&
  value !== null &&
  'by' in value &&
  ((value.by === 'name' && 'name' in value && typeof value.name === 'string') ||
    (value.by === 'slot' && 'slot' in value && typeof value.slot === 'number'))

/** The AOIs a leaf picks, in field order. */
export function leafAoiRefs(leaf: LeafProjection): AoiRef[] {
  const refs: AoiRef[] = []
  for (const field of Object.keys(LEAF_AOI_REFS[leaf.kind])) {
    const ref: unknown = Reflect.get(leaf, field)
    if (isAoiRef(ref)) refs.push(ref)
  }
  return refs
}

/** `projection` with every AOI it picks passed through `map`; the projection itself when none changes. */
export function mapProjectionAoiRefs(projection: Projection, map: (ref: AoiRef) => AoiRef): Projection {
  const leaf = leafOf(projection)
  let next: LeafProjection = leaf
  for (const field of Object.keys(LEAF_AOI_REFS[leaf.kind])) {
    const ref: unknown = Reflect.get(leaf, field)
    if (!isAoiRef(ref)) continue
    const mapped = map(ref)
    if (mapped !== ref) next = Object.assign({}, next, { [field]: mapped })
  }
  if (next === leaf) return projection
  return projection.kind === 'windowed' ? { ...projection, inner: next } : next
}

/**
 * `projection` with the eye-movement type or event channel it picks passed
 * through `rename` (undefined: unchanged); the projection itself when none
 * changes. Picks hold names, so a library rename or join rewrites them.
 */
export function mapProjectionPick(projection: Projection, axis: 'category' | 'event', rename: (name: string) => string | undefined): Projection {
  const leaf = leafOf(projection)
  let next: LeafProjection = leaf
  if (axis === 'category' && leaf.kind === 'pick-category') {
    const to = rename(leaf.categoryName)
    if (to !== undefined && to !== leaf.categoryName) next = { ...leaf, categoryName: to }
  } else if (axis === 'event' && leaf.kind === 'pick-event') {
    const to = rename(leaf.eventName)
    if (to !== undefined && to !== leaf.eventName) next = { ...leaf, eventName: to }
  }
  if (next === leaf) return projection
  return projection.kind === 'windowed' ? { ...projection, inner: next } : next
}

/** `instances` with each projection passed through `map`, or null when none changes. */
export function mapMetricProjections<T extends { projection: Projection }>(instances: readonly T[], map: (projection: Projection) => Projection): T[] | null {
  let changed = false
  const next = instances.map(instance => {
    const projection = map(instance.projection)
    if (projection === instance.projection) return instance
    changed = true
    return { ...instance, projection }
  })
  return changed ? next : null
}

/** The AOIs (by name), eye-movement type and event channel a projection names, as written, in that order. */
export function namedReferences(p: Projection): { what: 'AOI' | 'eye-movement type' | 'event channel'; name: string }[] {
  const leaf = leafOf(p)
  const aois = leafAoiRefs(leaf)
  return [
    ...aois.flatMap(ref => (ref.by === 'name' ? [{ what: 'AOI' as const, name: ref.name }] : [])),
    ...('categoryName' in leaf ? [{ what: 'eye-movement type' as const, name: leaf.categoryName }] : []),
    ...('eventName' in leaf ? [{ what: 'event channel' as const, name: leaf.eventName }] : []),
  ]
}

// ─── Apply context + result ─────────────────────────────────────────────────

export interface ApplyContext {
  /** AOI display names in slot order. length = aoiCount (excluding No AOI, Outside and Any fixation). */
  aoiNames: readonly string[]
  /** The slot layout the raw values are by: a vector has `totalSlots` values, a matrix a row and a column per slot before Any fixation. */
  slots: AoiSlotInfo
  /** Raw finalize output for the current window. */
  rawValues: readonly number[]
  /**
   * Display names of the scan source's canonical axis — `categoryGroups`
   * order for category-vector queries (workspace-global), the scope
   * stimulus's `eventGroups` order for event-vector ones (see
   * `axisNamesFor`). The name-picking leaves' resolution axis; only
   * vector-over-an-axis queries supply it.
   */
  axisNames?: readonly string[]
}

export interface ApplyResult {
  values: number[]
  /**
   * True when a REFERENCE the projection names could not be resolved to a slot:
   * an AOI (by name or index) for the pick/matrix leaves, an eye-movement type
   * for `pick-category`, an event channel for `pick-event`. Not AOI-specific —
   * a vector metric can raise it with no AOI involved at all.
   */
  refMissing: boolean
}

// ─── Registry ───────────────────────────────────────────────────────────────

/**
 * Metric-level naming context for projection labels. Labels are metric-blind
 * except where the metric itself declares the wording: `aggregate-aoi` prints
 * the metric's named meaning for the extreme ("most-dwelled AOI") instead of
 * the generic operator phrase. Callers with an instance in hand
 * (`formatProjectionReadout`) pass the metric's `aoiAggregate` here.
 */
export interface ProjectionLabelContext {
  aoiAggregate?: AoiAggregateLabels
}

export interface LeafKindDef<K extends LeafKind = LeafKind> {
  outputShape: OutputShape
  rawShapes: readonly OutputShape[]
  /**
   * Generic, instance-blind display name of the kind — the configure-metric
   * projection picker's option title. Distinct from {@link LeafKindDef.label},
   * which renders a CONCRETE projection's readout ("most-dwelled AOI", 'type
   * "Saccade"'); this is the kind-level vocabulary.
   */
  title: string
  /** One-line plain-language description of what the kind produces (picker copy). */
  hint: string
  label:    (p: Extract<LeafProjection, { kind: K }>, ctx?: ProjectionLabelContext) => string
  cacheKey: (p: Extract<LeafProjection, { kind: K }>) => string
  apply:    (p: Extract<LeafProjection, { kind: K }>, ctx: ApplyContext) => ApplyResult
}

const passthrough = (_p: LeafProjection, c: ApplyContext): ApplyResult =>
  ({ values: [...c.rawValues], refMissing: false })

/** Empty for absent AND for `mean`: an unset statistic resolves to `mean`, so
 *  the two describe one computation and must share a cache entry. */
const statisticKey = (s: SummaryStatistic | undefined): string =>
  s && s !== 'mean' ? `~${s}` : ''

/** The recipe's own shape, passed through untouched. The five kinds differ
 *  only in that shape, their cache token, and their picker copy. */
const identityLeaf = <K extends LeafKind>(
  shape: OutputShape,
  key: string,
  title: string,
  hint: string,
): LeafKindDef<K> => ({
  outputShape: shape,
  rawShapes: [shape],
  title,
  hint,
  label: () => '',
  cacheKey: () => key,
  apply: passthrough,
})

export const PROJECTION_LEAVES: { [K in LeafKind]: LeafKindDef<K> } = {
  'identity-scalar': identityLeaf('scalar', 'id:s',
    'Single value', "the metric's single value"),
  'identity-aoi-vector': identityLeaf('aoi-vector', 'id:v',
    'Per AOI', 'one value for each AOI'),
  'identity-category-vector': identityLeaf('category-vector', 'id:cv',
    'Per eye-movement type', 'one value for each eye-movement type'),
  'identity-event-vector': identityLeaf('event-vector', 'id:ev',
    'Per event', 'one value for each event'),
  'identity-aoi-pair-matrix': identityLeaf('aoi-pair-matrix', 'id:m',
    'AOI matrix', 'every AOI-to-AOI pair'),
  'identity-participant-pair-matrix': identityLeaf('participant-pair-matrix', 'id:pm',
    'Participant matrix', 'a value for every participant pair'),
  'pick-aoi': {
    outputShape: 'scalar',
    rawShapes: ['aoi-vector'],
    title: 'One AOI',
    hint: 'the value at one chosen AOI',
    label:    (p) => aoiRefLabel(p.aoiRef),
    cacheKey: (p) => `pick:${aoiRefKey(p.aoiRef)}${statisticKey(p.statistic)}`,
    apply:    (p, c) => pickAoi(p.aoiRef, c),
  },
  'pick-category': {
    outputShape: 'scalar',
    rawShapes: ['category-vector'],
    title: 'One type',
    hint: 'the value at one chosen eye-movement type',
    label:    (p) => `type "${p.categoryName}"`,
    cacheKey: (p) => `pickcat:n=${p.categoryName}${statisticKey(p.statistic)}`,
    apply:    (p, c) => pickAxisName(p.categoryName, c),
  },
  'pick-event': {
    outputShape: 'scalar',
    rawShapes: ['event-vector'],
    title: 'One event',
    hint: 'the value at one chosen event',
    label:    (p) => `channel "${p.eventName}"`,
    cacheKey: (p) => `pickev:n=${p.eventName}${statisticKey(p.statistic)}`,
    apply:    (p, c) => pickAxisName(p.eventName, c),
  },
  'pick-any-fixation': {
    outputShape: 'scalar',
    rawShapes: ['aoi-vector'],
    title: 'Whole stimulus',
    hint: 'one number from all fixations together (AOIs ignored)',
    label:    () => 'any fixation',
    cacheKey: (p) => `pick:any${statisticKey(p.statistic)}`,
    apply:    (_p, c) => pickAnyFixation(c),
  },
  'aggregate-aoi': {
    outputShape: 'scalar',
    rawShapes: ['aoi-vector'],
    title: 'Highest / lowest AOI',
    hint: 'the highest- or lowest-scoring AOI, per participant',
    // The metric's named meaning of the extreme when provided; the generic
    // operator phrase only as a metric-less fallback.
    label: (p, ctx) => {
      const named =
        p.reducer === 'max' || p.reducer === 'min'
          ? ctx?.aoiAggregate?.[p.reducer]
          : undefined
      return named || `${p.reducer} across AOIs`
    },
    cacheKey: (p) => `agg:${p.reducer}`,
    apply:    (p, c) => aggregateAoi(p.reducer, c),
  },
  'matrix-diagonal': {
    outputShape: 'aoi-vector',
    rawShapes: ['aoi-pair-matrix'],
    title: 'Self-transitions',
    hint: "each AOI's transitions to itself",
    label: () => 'self-transitions',
    cacheKey: () => 'diag',
    apply: (_p, c) => matrixDiagonal(c),
  },
  'matrix-row': {
    outputShape: 'aoi-vector',
    rawShapes: ['aoi-pair-matrix'],
    title: 'From an AOI',
    hint: 'transitions leaving one chosen AOI',
    label:    (p) => `from ${aoiRefLabel(p.aoiRef)}`,
    cacheKey: (p) => `row:${aoiRefKey(p.aoiRef)}`,
    apply:    (p, c) => matrixRowOrCol(p.aoiRef, c, 'row'),
  },
  'matrix-col': {
    outputShape: 'aoi-vector',
    rawShapes: ['aoi-pair-matrix'],
    title: 'To an AOI',
    hint: 'transitions arriving at one chosen AOI',
    label:    (p) => `to ${aoiRefLabel(p.aoiRef)}`,
    cacheKey: (p) => `col:${aoiRefKey(p.aoiRef)}`,
    apply:    (p, c) => matrixRowOrCol(p.aoiRef, c, 'col'),
  },
  'matrix-cell': {
    outputShape: 'scalar',
    rawShapes: ['aoi-pair-matrix'],
    title: 'One transition',
    hint: 'a single from → to AOI pair',
    label:    (p) => `${aoiRefLabel(p.fromAoi)} → ${aoiRefLabel(p.toAoi)}`,
    cacheKey: (p) => `cell:${aoiRefKey(p.fromAoi)}>${aoiRefKey(p.toAoi)}`,
    apply:    (p, c) => matrixCell(p.fromAoi, p.toAoi, c),
  },
  'matrix-aggregate': {
    outputShape: 'scalar',
    rawShapes: ['aoi-pair-matrix'],
    title: 'Matrix summary',
    hint: 'one number for the whole matrix',
    label: (p) =>
      p.exclude === 'diagonal'
        ? `${p.reducer} excluding self-transitions`
        : `${p.reducer} across all pairs`,
    cacheKey: (p) => `mat:${p.reducer}${p.exclude === 'diagonal' ? ':off' : ''}`,
    apply:    (p, c) => matrixAggregate(p.reducer, p.exclude, c),
  },
}

// ─── Public dispatchers ─────────────────────────────────────────────────────

/** The ONE localized cast correlating a union-typed leaf with its
 *  `PROJECTION_LEAVES` entry, whose methods it cannot otherwise call. */
export function leafDef(leaf: LeafProjection): LeafKindDef {
  return PROJECTION_LEAVES[leaf.kind] as LeafKindDef
}

export function applyProjection(projection: Projection, ctx: ApplyContext): ApplyResult {
  const leaf = leafOf(projection)
  return leafDef(leaf).apply(leaf, ctx)
}

/**
 * `'mean'` unless a SUMMARY leaf carries an explicit choice. Threaded into the
 * scan ctx, so the collapse happens in `finalize`; a non-mean value also keys
 * the raw cache. By the time `apply` runs the vector is already collapsed per
 * slot, so that step stays a plain slot select.
 */
export function projectionSummaryStatistic(p: Projection): SummaryStatistic {
  return leafSummaryStatistic(leafOf(p)) ?? 'mean'
}

/** The leaves that collapse a vector to one number. */
export type SummaryLeaf = Extract<
  LeafProjection,
  { kind: 'pick-aoi' | 'pick-category' | 'pick-event' | 'pick-any-fixation' }
>

/** THE predicate for "may carry a `statistic`" — read by the validator's gate,
 *  the label layer, and the configure modal's Summary select alike. */
export function isSummaryLeafKind(kind: LeafKind): kind is SummaryLeaf['kind'] {
  return (
    kind === 'pick-aoi' ||
    kind === 'pick-category' ||
    kind === 'pick-event' ||
    kind === 'pick-any-fixation'
  )
}

export function isSummaryLeaf(leaf: LeafProjection): leaf is SummaryLeaf {
  return isSummaryLeafKind(leaf.kind)
}

/**
 * The statistic a leaf explicitly CARRIES. Unlike
 * {@link projectionSummaryStatistic}, the absent case stays `undefined`: the
 * label layer needs it, because a collapse nobody chose is not a disclosed
 * choice.
 */
export function leafSummaryStatistic(leaf: LeafProjection): SummaryStatistic | undefined {
  return isSummaryLeaf(leaf) ? leaf.statistic : undefined
}

export function projectionOutputShape(projection: Projection): OutputShape {
  if (projection.kind === 'windowed') {
    const innerShape = PROJECTION_LEAVES[projection.inner.kind].outputShape
    return innerShape === 'aoi-vector' ? 'aoi-vector-timeseries' : 'scalar-timeseries'
  }
  return PROJECTION_LEAVES[projection.kind].outputShape
}

/**
 * How much of a projection a readout prints, since a caller may already be
 * showing part of it: `'leaf'` is WHICH slice ('AOI "Logo"', a matrix cell),
 * `'full'` adds HOW it is cut over time.
 *
 * Time-axis plots draw the window on the x axis and so ask for `'leaf'`.
 * There is no part that prints nothing: the slice always shows, so two plots
 * of different AOIs never wear identical axis labels.
 */
export type ProjectionLabelPart = 'leaf' | 'full'

export function projectionToLabel(
  projection: Projection,
  unit: WindowUnit,
  ctx?: ProjectionLabelContext,
  part: ProjectionLabelPart = 'full',
): string {
  const leaf = leafOf(projection)
  const label = leafDef(leaf).label(leaf, ctx)
  if (part === 'leaf' || projection.kind !== 'windowed') return label
  const wlabel = windowLabel(projection.window, unit)
  return label ? `${label} · ${wlabel}` : wlabel
}

export function projectionCacheKey(projection: Projection): string {
  if (projection.kind === 'windowed') {
    const inner = leafDef(projection.inner).cacheKey(projection.inner)
    return `w[${windowKey(projection.window)}]:${inner}`
  }
  return leafDef(projection).cacheKey(projection)
}

// ─── Window label / key ─────────────────────────────────────────────────────

/**
 * `"500 ms bins"` when non-overlapping, `"1000 ms bins, 100 ms step"` when
 * sliding. Comma-separated, never slash: `/` is the IUPAC quantity/unit
 * separator in axis labels.
 */
export function windowLabel(w: WindowSpec, unit: WindowUnit): string {
  const u = unit === 'fixations' ? 'fix' : 'ms'
  if (w.stepSize === w.windowSize) {
    return `${w.windowSize} ${u} bins`
  }
  return `${w.windowSize} ${u} bins, ${w.stepSize} ${u} step`
}

export function windowKey(w: WindowSpec): string {
  return `${w.windowSize}:${w.stepSize}`
}

// ─── Private reshape helpers ────────────────────────────────────────────────

function pickAoi(ref: AoiRef, c: ApplyContext): ApplyResult {
  const slot = resolveAoiRef(ref, c.aoiNames)
  const aoiCount = c.aoiNames.length
  if (slot < 0 || slot >= aoiCount) return { values: [Number.NaN], refMissing: true }
  return { values: [c.rawValues[slot] ?? Number.NaN], refMissing: false }
}

// One resolver for every name-picking leaf (pick-category, pick-event): the
// leaf kinds differ in vocabulary and cache key, never in resolution.
// Trimmed compare, the canonical displayed-name matching rule
// (as names are stored), so a ref never misses on stray whitespace.
function pickAxisName(name: string, c: ApplyContext): ApplyResult {
  const wanted = name.trim()
  const slot = (c.axisNames ?? []).findIndex(n => n.trim() === wanted)
  if (slot < 0) return { values: [Number.NaN], refMissing: true }
  return { values: [c.rawValues[slot] ?? Number.NaN], refMissing: false }
}

function pickAnyFixation(c: ApplyContext): ApplyResult {
  const v = c.rawValues[c.slots.anyFixationSlot]
  return { values: [Number.isFinite(v) ? v : Number.NaN], refMissing: false }
}

function aggregateAoi(reducer: AoiReducer, c: ApplyContext): ApplyResult {
  const n = c.aoiNames.length
  return { values: [reduceNumeric(c.rawValues.slice(0, n), reducer)], refMissing: false }
}

// A matrix's row and column index is the slot, so a row, a column or the
// diagonal is an AOI vector as it stands: every slot the matrix has, Any
// fixation (which it has not) NaN.
function matrixDiagonal(c: ApplyContext): ApplyResult {
  const side = Math.round(Math.sqrt(c.rawValues.length))
  const out = new Array<number>(c.slots.totalSlots).fill(Number.NaN)
  for (let i = 0; i < side && i < out.length; i++) out[i] = c.rawValues[i * side + i]
  return { values: out, refMissing: false }
}

function matrixRowOrCol(ref: AoiRef, c: ApplyContext, axis: 'row' | 'col'): ApplyResult {
  const side = Math.round(Math.sqrt(c.rawValues.length))
  const out = new Array<number>(c.slots.totalSlots).fill(Number.NaN)
  const slot = resolveAoiRef(ref, c.aoiNames)
  if (slot < 0 || slot >= c.aoiNames.length || slot >= side) return { values: out, refMissing: true }
  for (let i = 0; i < side && i < out.length; i++) {
    out[i] = axis === 'row' ? c.rawValues[slot * side + i] : c.rawValues[i * side + slot]
  }
  return { values: out, refMissing: false }
}

function matrixCell(fromRef: AoiRef, toRef: AoiRef, c: ApplyContext): ApplyResult {
  const side = Math.round(Math.sqrt(c.rawValues.length))
  const fromSlot = resolveAoiRef(fromRef, c.aoiNames)
  const toSlot   = resolveAoiRef(toRef,   c.aoiNames)
  const validFrom = fromSlot >= 0 && fromSlot < side
  const validTo   = toSlot   >= 0 && toSlot   < side
  if (!validFrom || !validTo) return { values: [Number.NaN], refMissing: true }
  return { values: [c.rawValues[fromSlot * side + toSlot] ?? Number.NaN], refMissing: false }
}

function matrixAggregate(
  reducer: MatrixReducer,
  exclude: 'diagonal' | undefined,
  c: ApplyContext,
): ApplyResult {
  const side = Math.round(Math.sqrt(c.rawValues.length))
  const excludeDiag = exclude === 'diagonal'
  let sum = 0
  let count = 0
  let mn = Infinity
  let mx = -Infinity
  for (let i = 0; i < side; i++) {
    for (let j = 0; j < side; j++) {
      if (excludeDiag && i === j) continue
      const v = c.rawValues[i * side + j]
      if (!Number.isFinite(v)) continue
      sum += v
      count++
      if (v < mn) mn = v
      if (v > mx) mx = v
    }
  }
  if (count === 0) return { values: [Number.NaN], refMissing: false }
  switch (reducer) {
    case 'sum':  return { values: [sum], refMissing: false }
    case 'mean': return { values: [sum / count], refMissing: false }
    case 'max':  return { values: [mx], refMissing: false }
    case 'min':  return { values: [mn], refMissing: false }
  }
}

function resolveAoiRef(ref: AoiRef, aoiNames: readonly string[]): number {
  if (ref.by === 'slot') return ref.slot
  return aoiNames.findIndex(n => n === ref.name)
}

function aoiRefLabel(ref: AoiRef): string {
  return ref.by === 'name' ? `AOI "${ref.name}"` : `slot ${ref.slot}`
}

function aoiRefKey(ref: AoiRef): string {
  return ref.by === 'name' ? `n=${ref.name}` : `s=${ref.slot}`
}
