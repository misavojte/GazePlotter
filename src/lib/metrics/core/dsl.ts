import type { AoiNarrowing } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { ParamDef, SummaryStatistic } from './params'
import type { Projection } from './projection'
import type { MeasurementClass, GroupReduction } from './measurement'

export type OutputShape =
  | 'scalar'
  | 'aoi-vector'
  | 'category-vector'
  | 'event-vector'
  | 'aoi-pair-matrix'
  | 'participant-pair-matrix'
  | 'scalar-timeseries'
  | 'aoi-vector-timeseries'
export type WindowUnit = 'ms' | 'fixations'
/** See {@link MetricRecipe.windowMembership}. */
export type WindowMembership = 'all' | 'own'

/** See {@link MetricRecipe.accumulation}. */
type WindowAccumulation =
  | 'clippedDuration'
  | 'clippedDurationShare'
  | 'midpointCount'
  | 'stateful'

/**
 * Evaluation context for recipes whose computation is inherently pairwise
 * across participants (scanpath similarity) — carries the SET of participants
 * the comparison ranges over, unlike the single-participant {@link Scope}.
 */
export interface GroupScope {
  engine: DataEngine
  stimulusId: number
  participantIds: readonly number[]
  timeStart?: number
  timeEnd?: number
  /**
   * Each participant's own window, parallel to `participantIds`: a range
   * anchored on an event differs per trial. Unset, every participant has
   * `timeStart`/`timeEnd`. Read through {@link participantWindow}. A windowed
   * projection over them is ALIGNED: window k of each participant starts at
   * its own window start + k × step (see `runWindowedGroup`).
   */
  windows?: readonly { timeStart: number; timeEnd: number }[]
  /** Copied into each per-participant child scope, so a grouped view honors the
   *  same reduced AOI alphabet as a single-participant one. */
  aoiSelectionId?: AoiNarrowing
}

/** The window of the group's `index`-th participant. */
export function participantWindow(group: GroupScope, index: number): { timeStart: number; timeEnd: number } {
  return group.windows?.[index] ?? { timeStart: group.timeStart ?? 0, timeEnd: group.timeEnd ?? 0 }
}

/** The group's windows as a cache-key fragment. */
export const windowsKey = (group: GroupScope): string =>
  group.windows ? group.windows.map(w => `${w.timeStart}-${w.timeEnd}`).join(',') : `${group.timeStart ?? 0}|${group.timeEnd ?? 0}`

/**
 * Row-major M×M, `M === participantIds.length`. A recipe may filter or reorder
 * participants (e.g. drop empty scanpaths) — the returned `participantIds` is
 * the authoritative axis labelling.
 */
export interface GroupResult {
  matrix: readonly number[]
  participantIds: readonly number[]
}

/**
 * The slot LAYOUT of a stimulus: `[aoi_0 … aoi_{n-1}, noAoi, anyFixation]`.
 * Pure numbers, safe to embed in results. The scan-side superset (reader +
 * rawId→slot table) is `ResolvedAoiSlots` in aoiSlots.ts.
 */
export interface AoiSlotInfo {
  totalSlots: number
  noAoiSlot: number
  anyFixationSlot: number
}

/**
 * A fixation projected onto the current scope's time range. Carried on every
 * {@link FixationEvent}, so a recipe declares its windowing semantics by which
 * field it reads rather than by a meta flag.
 *
 * Unbounded scopes (`timeStart === 0 && timeEnd === 0`): `windowStart` 0,
 * `windowEnd` +Infinity, `start`/`end`/`duration` mirror the fixation.
 *
 * CONTRIBUTION only. Whether a fixation is a MEMBER of the window is not a field
 * here — a gate is not something you read to compute a value — it is declared by
 * {@link MetricRecipe.windowMembership} and enforced once by the driver.
 */
export interface WindowFrame {
  /** Active scope's lower bound (inclusive). `0` for unbounded scopes. */
  windowStart: number
  /** Active scope's upper bound (exclusive). `+Infinity` for unbounded scopes. */
  windowEnd: number
  /** `max(fix.start, windowStart)`. */
  start: number
  /** `min(fix.end, windowEnd)`. */
  end: number
  /**
   * Sub-bin overlap: `end - start`. For additive dwell metrics, so a fixation
   * crossing a boundary contributes only its in-window portion and per-window
   * sums equal the unwindowed total. THE established "AOI occupancy"
   * semantics, matching the legacy aoi-stream collector; never drift.
   */
  duration: number
}

/**
 * Fills a {@link WindowFrame} for the two unwindowed scans; the windowed driver
 * inlines the same math to avoid a call per dispatch. Writes into
 * `out` and allocates nothing: scans reuse ONE frame across millions of
 * fixations, safe because `onFixation` reads synchronously and never retains it.
 */
export function fillWindowFrame(
  out: WindowFrame,
  start: number,
  end: number,
  timeStart: number,
  timeEnd: number,
): boolean {
  // A Start-only range (`timeEnd` 0 = open end) is bounded too: it clips and
  // gates like any window, it just has no upper edge.
  const bounded = timeStart > 0 || timeEnd > 0
  const windowStart = bounded ? timeStart : 0
  const windowEnd = timeEnd > 0 ? timeEnd : Number.POSITIVE_INFINITY
  const frameStart = Math.max(start, windowStart)
  const frameEnd = Math.min(end, windowEnd)
  out.windowStart = windowStart
  out.windowEnd = windowEnd
  out.start = frameStart
  out.end = frameEnd
  out.duration = frameEnd - frameStart
  // A bounded scope IS one window, so membership applies here too. This returns the
  // FACT (is the midpoint inside?); the POLICY is the recipe's `windowMembership`,
  // applied by the caller — one fact per fixation, N recipes may judge it differently.
  // An instant (`end === start`) has no midpoint rule: its membership IS the
  // scope check (`segmentInRange`), which every scan applies before this.
  return !bounded || end === start || ((start + end) / 2 >= windowStart && (start + end) / 2 < windowEnd)
}

/**
 * THE scope membership of a segment in `[timeStart, timeEnd)` (`timeEnd` 0 =
 * open end): a positive-length segment overlaps it; a zero-length segment lies
 * where its instant lies, so an instant on a cut belongs to the window that
 * starts there (as the half-open midpoint rule) and to exactly one window of
 * a tiling. The recording end `R` closes the last range: the instant at `R`
 * belongs to the range that reaches `R` (so `a..R` holds what `a..0` holds),
 * not to one starting at `R`, past the recording, unless the recording is
 * that one instant (`R` is also its start). Keyed on the recording's own
 * start, not on 0, so shifting the clock changes no answer.
 */
export function segmentInRange(
  start: number,
  end: number,
  timeStart: number,
  timeEnd: number,
  recordingStart: number,
  recordingEnd: number
): boolean {
  const hi = timeEnd > 0 ? timeEnd : Number.POSITIVE_INFINITY
  if (end > start) return start < hi && end > timeStart
  if (start !== recordingEnd) return start >= timeStart && start < hi
  return hi >= start && (timeStart < start || (timeStart === start && start === recordingStart))
}

/** `InitCtx.scopeDurationMs` of a scan range; `recordingEnd` closes an open end. */
export function scopeDurationOf(timeStart: number, timeEnd: number, recordingEnd: number): number {
  return Math.max(0, (timeEnd > 0 ? timeEnd : recordingEnd) - timeStart)
}

/**
 * A single fixation passed to a recipe's `onFixation`. The field read picks
 * the semantics: `fix.duration`/`fix.start` are the actual fixation's
 * properties, irrespective of the window (right for mean-of-actual-durations
 * and start-time metrics); `fix.frame.*` is its projection onto the window
 * (right for additive dwell and count metrics).
 */
export interface FixationEvent {
  start: number
  duration: number
  frame: WindowFrame
  slots: ReadonlyArray<number>
  index: number
  /**
   * The item's slot on the scan source's canonical axis: `categoryGroups` for
   * `scanSource: 'categories'`, `eventGroups(stimulus)` for `'events'`. `-1`
   * on fixation-index scans, which carry no such dimension.
   */
  axisSlot: number
}

export interface InitCtx<P> {
  params: P
  slots: AoiSlotInfo
  /**
   * The scan's effective extent in ms — the denominator for
   * share-of-recording metrics, which a per-segment scan cannot see. Bounded
   * scope: `timeEnd - timeStart`; Start-only: recording end minus `timeStart`
   * (see {@link scopeDurationOf}). Unbounded: the participant's recording
   * length. Windowed: the window size (shared by every window of one run, so
   * the per-scan ctx stays shared). `0` with no segments → finalize to NaN.
   */
  scopeDurationMs: number
  /** Length of the scan source's canonical axis — `categoryGroups` for
   *  `'categories'`, `eventGroups(stimulus)` for `'events'` — whose finalize
   *  returns a vector of exactly this length. `0` on fixation-index scans. */
  axisSlotCount: number
  /**
   * How a {@link MetricRecipe.sampleSummary} recipe collapses each slot's
   * sample in `finalize`. Set by the instance's SUMMARY projection, and always
   * `'mean'` for vector outputs — a vector IS the unmarked per-slot mean.
   */
  summaryStatistic: SummaryStatistic
}

/**
 * What each extreme across AOIs MEANS for a metric ("most-dwelled AOI",
 * "first-reached AOI"). Lowercase noun phrases, to slot into the mid-dot
 * grammar: `"Absolute dwell time / ms · most-dwelled AOI"`. Declaration order
 * is presentation order — name the canonical extreme first (TTFF names `min`
 * before the caveat-laden `max`).
 */
export interface AoiAggregateLabels {
  readonly max?: string
  readonly min?: string
}

export interface MetricMeta {
  readonly id: string
  readonly label: string
  readonly unit: string
  /**
   * Leaf-neutral summary at the metric's natural shape, so it reads correctly
   * under every supported projection. Lead per shape: "Per AOI: …" /
   * "Per AOI pair (row → column): …" / "Stimulus-level: …", then how the value
   * is computed, then any interpretation and caveats (NaN behaviour, mode
   * rules).
   */
  readonly description: string
  readonly category: string
  /** Shape produced by the recipe's `finalize` call — before any projection. */
  readonly rawShape: OutputShape
  /** See {@link MetricRecipe.needsCoordinates}. */
  readonly needsCoordinates: boolean
  readonly windowUnit: WindowUnit
  readonly params: readonly ParamDef<any>[]
  readonly searchTags: readonly string[]
  /** The one declarative property the capability algebra
   *  (`core/measurement.ts`) reads to answer every aggregation question. */
  readonly measurementClass: MeasurementClass
  /** Headline reduction when an instance pins no override. Consulted only for
   *  `extensive` metrics (the only class offering both); `'mean'` otherwise. */
  readonly defaultReduction: GroupReduction
  /** Lets a recipe say "never windowed" (e.g. TTFF). Compatibility as such is
   *  gated by `recipeSupports` — the inner leaf must produce scalar. */
  readonly supportsWindowing: boolean
  /** True when the recipe writes a meaningful stimulus-level aggregate into
   *  the `anyFixationSlot` sentinel. Gates `pick-any-fixation`. */
  readonly providesAnyFixation: boolean
  /**
   * Opt-in to `aggregate-aoi` — reducing the per-AOI vector to ONE AOI's value
   * WITHIN each participant (the winning AOI may differ between them). The
   * declared phrase is at once the gate, the configure-UI option, and the
   * figure qualifier, so declaration and disclosure cannot drift.
   *
   * Only extremes exist here: max/min are order statistics, invariant to how
   * many AOIs the analyst drew, while sum/mean/median across AOIs are biased
   * by the segmentation (the stimulus-level total is `providesAnyFixation`).
   * Omit when no extreme reads clearly — notably on metrics with a settable
   * Summary `statistic`, where it would be a double reduction.
   */
  readonly aoiAggregate?: AoiAggregateLabels
  /** See {@link MetricRecipe.sampleSummary}. */
  readonly sampleSummary: boolean
  /** See {@link MetricRecipe.emptyWhen}. */
  readonly emptyWhen?: string
}

export interface Metric { readonly meta: MetricMeta }

export interface MetricRecipe<P, A> {
  id: string
  label: string
  unit: string
  description: string
  /**
   * When a value is undefined (NaN, an empty cell in a table) rather than a
   * number, as a sentence a reader can check against the data ("The AOI was
   * never fixated."). Omitted: the metric always has a value, and nothing
   * observed is 0. Shown by the codebook and `catalog`.
   */
  emptyWhen?: string
  category: string
  rawShape: OutputShape
  /** Reads fixation x/y, so datasets without coordinates hide it like an
   *  event metric without events. */
  needsCoordinates?: boolean
  windowUnit: WindowUnit
  /**
   * WHICH windows a fixation belongs to. The driver enforces it once, so no
   * recipe writes a membership `if`.
   *
   *   - `'all'` (default) — every window the item overlaps. Right whenever the
   *     contribution is divisible (`frame.duration` clips it, so per-window sums
   *     still equal the total), for any question of the form "did this happen
   *     in this interval" or "how big were the events around here", and for
   *     PRESENCE counts of items that persist (event occurrences active in a
   *     window count in each window they span — a concurrency reading whose
   *     per-window values deliberately do not tile to a total).
   *   - `'own'` — only the window holding the fixation's midpoint. For sums of
   *     INDIVISIBLE events (a count), where it is what makes per-window values add
   *     up to the unwindowed total OVER NON-OVERLAPPING windows (a sliding window
   *     shares each event with its neighbours by design). Absence is still 0, never NaN: the window was
   *     evaluated, it just owns nothing.
   *
   * Required for `extensive` metrics — the class whose additivity depends on it —
   * so a new count cannot silently inherit the wrong rule. Never gate an
   * intensive MEAN on `'own'`: it reports NaN, i.e. a hole, for a window a
   * fixation plainly covers.
   */
  windowMembership?: WindowMembership
  params?: readonly ParamDef<any>[]
  searchTags?: readonly string[]
  /** See {@link MeasurementClass}. Required. */
  measurementClass: MeasurementClass
  /** Defaults to `'mean'`; set `'sum'` for `extensive` metrics whose
   *  conventional headline is the cohort total. Ignored for other classes. */
  defaultReduction?: GroupReduction
  /** Defaults to true. Set false when windowing is not meaningful (e.g. TTFF). */
  supportsWindowing?: boolean
  /**
   * What `onFixation` does with each fixation. Required for every scan-trio
   * recipe, forbidden for `scanGroup` ones (both enforced at registration).
   *
   * A CONTRACT, not a hint: on the additive kinds the windowed driver replaces
   * the trio with one fused numeric pass (no FixationEvent, no per-window
   * accumulators; ~an order of magnitude faster cold), and its output MUST be
   * bit-identical to running the trio per window. The windowed==oracle suite
   * pins that; the trio stays the definition, used verbatim when unwindowed.
   *
   * - `'clippedDuration'` — sums the fixation∩window overlap (ms) per slot
   *   (anyFixation always, noAoi when unlabeled, else each resolved slot).
   * - `'clippedDurationShare'` — same sums, finalized per window as a
   *   percentage of that window's anyFixation total (NaN when it is 0).
   * - `'midpointCount'` — adds 1 per slot in the window containing the
   *   fixation midpoint.
   * - `'stateful'` — anything else (visits, sequences, first-hit latencies):
   *   the accumulator carries cross-fixation state, so windowing runs the trio.
   */
  accumulation?: WindowAccumulation
  /**
   * Which segments the per-participant scan iterates.
   *
   * - `'fixationIndex'` (default) — the prebuilt category-0 index; the scan
   *   never reads segment categories.
   * - `'categories'` — EVERY segment, with `fix.axisSlot` set. The type is
   *   a DIMENSION the metric ranges over, never a parameter: one type is
   *   extracted downstream by the `pick-category` PROJECTION, as aoi-vector
   *   recipes pair with `pick-aoi`. Registration enforces `rawShape:
   *   'category-vector'` and `accumulation: 'stateful'` — the fused driver's
   *   per-AOI-slot assembly assumes fixation scans.
   * - `'events'` — the stimulus's event occurrence stream, merged across
   *   channels and sorted by onset, with `fix.axisSlot` set on the
   *   `eventGroups` axis. One channel is extracted downstream by the
   *   `pick-event` PROJECTION. Registration enforces `rawShape:
   *   'event-vector'` and `accumulation: 'stateful'`.
   */
  scanSource?: 'fixationIndex' | 'categories' | 'events'
  /** Defaults to false. True opens `pick-any-fixation` for the metric. */
  providesAnyFixation?: boolean
  /** Opt in to `aggregate-aoi` by naming each extreme, e.g.
   *  `{ max: 'most-dwelled AOI' }` — see {@link MetricMeta.aoiAggregate}. */
  aoiAggregate?: AoiAggregateLabels
  /**
   * Declares that `finalize` collapses a per-slot sample by
   * {@link InitCtx.summaryStatistic} — the gate for a statistic-bearing
   * summary projection, as `aoiAggregate` gates `aggregate-aoi`. Registration
   * requires `individuals` (the sample must stay inspectable) and rejects a
   * `statistic` param: the summary choice has ONE declaration channel.
   */
  sampleSummary?: boolean
  /**
   * Author-level veto. Receives the full `Projection` — use
   * `p.kind === 'windowed' ? p.inner : p` when the check applies to the leaf
   * regardless of windowing. Return a non-null reason to reject.
   */
  rejects?: (projection: Projection) => string | null

  /** Per-participant scan trio. Required for every participant-local shape,
   *  absent for `participant-pair-matrix` (which uses {@link scanGroup}).
   *  Pairing enforced at registration. */
  init?(ctx: InitCtx<P>): A
  onFixation?(acc: A, fix: FixationEvent, ctx: InitCtx<P>): void
  /**
   * The per-participant vector. OMIT on a {@link sampleSummary} recipe, where
   * it is by definition `individuals` collapsed slot-by-slot with
   * `ctx.summaryStatistic` and `defineMetric` derives exactly that — spelling
   * it out per recipe is what let the sample metrics drift apart.
   */
  finalize?(acc: A, slots: AoiSlotInfo, ctx: InitCtx<P>): number[]
  /**
   * WHERE the per-event sample lives — one array per slot, allocated in
   * `init`. The beeswarm's raw dots: every fixation, visit or segment that
   * contributed. Whole array at once, so no caller needs a recipe's slot count.
   *
   * Omit when the per-participant value IS the single observation (a count, a
   * total, a 0/100 indicator): `queryPooledIndividuals` then contributes one
   * dot per participant from the cached aggregate — same number, no extra scan.
   */
  individuals?(acc: A): number[][]
  /**
   * Close state still open at scan end so `individuals` is complete
   * (visitDuration's in-progress visits). BOTH readers call it — the derived
   * `finalize` and `runIndividualsAllSlots` — so the summary and the dots can
   * never describe different events. Must be idempotent: clear what you flush.
   */
  flush?(acc: A, slots: AoiSlotInfo): void
  /** Fixation-windowed metrics (RQA) slice the accumulator per window. */
  windowedFinalize?(acc: A, fromIndex: number, toIndex: number, ctx: InitCtx<P>): number
  /** Required for `rawShape === 'participant-pair-matrix'`, forbidden
   *  otherwise. Returns a row-major M×M matrix plus its axis ordering. */
  scanGroup?(scope: GroupScope, params: P): GroupResult
}

/**
 * A latency (time to the first fixation, segment, or event): from the start of
 * the scope (time 0, or the start of the time range) to the item's onset. An
 * item already in progress when a time range starts was there from its start,
 * so its latency is 0. Without a range, onsets before time 0 (allowed in event
 * files) stay negative. One rule for every latency metric.
 */
export function latencyInScope(start: number, frame: WindowFrame): number {
  const latency = start - frame.windowStart
  return latency < 0 && frame.windowStart > 0 ? 0 : latency
}
