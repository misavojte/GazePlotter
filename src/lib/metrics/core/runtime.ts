import type { AoiNarrowing } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois, getParticipantEndTime, getParticipantStartTime, mediumOfCell, shownMedium } from '$lib/data/engine'
import type { CellView } from '$lib/data/engine/cellView'
import { FRAME_SOURCES, type MediaTable, type ShownMedium } from '$lib/data/media/table'
import { FITS } from '$lib/data/media/placement'
import { memoKeyed, refId } from '$lib/shared/memo'
import type { PartTable } from '$lib/data/parts/table'
import { absentSlots, buildAoiSlots, CellHitReader, isBySlot, isUnjudged, maskAbsent, scopeVisibility } from './aoiSlots'
import {
  categoryCacheToken,
  categoryGroupNames,
  resolveScanIndex,
} from './categoryScan'
import {
  eventCacheToken,
  eventGroupNames,
  resolveEventScan,
  type EventScanStream,
} from './eventScan'
import { resolveParams } from './params'
import { getRecipe } from './defineMetric'
import {
  applyProjection,
  PROJECTION_LEAVES,
  projectionCacheKey,
  projectionOutputShape,
  projectionSummaryStatistic,
  type Projection,
  type WindowedProjection,
} from './projection'
import type { ColouredItemView } from '$lib/data/types'
import { fillWindowFrame, refusesRange, segmentInRange } from './dsl'
import { coveredLength, spansAt, type Ranges } from '$lib/data/engine/timeRange'
import type { AoiSlotInfo, FixationEvent, GroupResult, GroupScope, InitCtx, MetricRecipe, OutputShape, VisibleSpans, WindowFrame } from './dsl'
import type { GroupReduction } from './measurement'
import type { MetricInstance } from '../instances'

/**
 * Naming convention in this module:
 * - `run*`     — public entry points; may answer from the result cache.
 * - `compute*` — pure computation, always executes; never touches the cache.
 * - `scan*`    — one pass over a participant's scan source (fixation
 *                segments or event occurrences).
 * - `cache*`   — result-cache access (see `_resultCache`).
 */
export interface Scope {
  engine: DataEngine
  stimulusId: number
  participantId: number
  /** The window, `[start, end)` pairs (see `RecordingRange`); the whole recording is `wholeRecording()`. */
  spans: Float64Array
  /**
   * Per-plot AOI SELECTION id, threaded into every buildAoiSlots /
   * getAoiNames / slot-signature below so the plot's reduced alphabet drives
   * its numbers. Out-of-selection AOI fixations resolve to no-AOI
   * (compute-honest). `undefined` → all AOIs.
   */
  aoiSelectionId?: AoiNarrowing
}

/** The single-participant scope of the group's `index`-th participant. */
export function participantScope(group: GroupScope, index: number): Scope {
  return {
    engine: group.engine,
    stimulusId: group.stimulusId,
    participantId: group.ranges.participantIds[index],
    spans: spansAt(group.ranges, index),
    aoiSelectionId: group.aoiSelectionId,
  }
}


/**
 * Metric result cache, keyed per block: one map per (cell view, stimulus).
 *
 * The cell view is rebuilt on every `loadDataset`, so a workspace switch
 * makes the prior buckets unreachable. Within one, a stimulus's map is
 * versioned by its hit version (`HitIndex.versionOf`): an
 * outline drag on one stimulus re-derives only that stimulus's results,
 * and a colour or name edit keeps every entry (pinned by tests).
 *
 * Two things the token cannot see ride in the cache KEY as slot signatures
 * instead: slot ORDER (a pure reorder moves no hit) and, for windowed
 * results, AOI display NAMES (inner leaves resolve AoiRefs by name).
 *
 * Lookups build no key. A result sits on a SHELF, one per distinct
 * (kind, inputs, slot signatures, recipe, params, statistic or projection),
 * holding each participant's entries by id and time range. Each instance
 * remembers per bucket which shelf its key parts chose (`shelfOf`), and the
 * parts are memoized on the identity of their immutable inputs (the frozen
 * AOI list, the category, channel and media tables), so a repeat lookup is a
 * few identity checks and two map reads. Two instances with equal
 * definitions reach the same shelf by its resolved key, built once per
 * (instance, bucket); equal strings share it, so a colour edit that rebuilds
 * the AOI list still finds every entry.
 */
type ShelfEntry = { spans: Float64Array; value: unknown; next: ShelfEntry | null }
/**
 * A group result and the group it is of: per participant, in order, its id,
 * its span count and its spans. Compared number by number, so a lookup builds
 * no key.
 */
type GroupEntry = { group: Float64Array; value: unknown; next: GroupEntry | null }
/** A shelf: each participant's entries by id, and the group results of its kind. */
type Shelf = { entries: Map<number, ShelfEntry>; groups: GroupEntry | null }
type MetricCacheBucket = {
  version: number
  shelves: Map<string, Shelf>
  ids: Map<string, number>
}
const _resultCache = new WeakMap<CellView, Map<number, MetricCacheBucket>>()

function cacheBucketFor(engine: DataEngine, stimulusId: number): MetricCacheBucket | null {
  const cells = engine.cells
  const hits = engine.hits
  if (!cells || !hits) return null
  const version = hits.versionOf(stimulusId)
  let byStimulus = _resultCache.get(cells)
  if (!byStimulus) {
    byStimulus = new Map()
    _resultCache.set(cells, byStimulus)
  }
  let bucket = byStimulus.get(stimulusId)
  if (!bucket || bucket.version !== version) {
    bucket = { version, shelves: new Map(), ids: new Map() }
    byStimulus.set(stimulusId, bucket)
  }
  return bucket
}

/** The bucket's id for a memoized key part, from 1. */
function idIn(bucket: MetricCacheBucket, part: string): number {
  let id = bucket.ids.get(part)
  if (id === undefined) bucket.ids.set(part, (id = bucket.ids.size + 1))
  return id
}

/** Equal times, NaN equal to NaN. */
const sameTime = (a: number, b: number) => a === b || (a !== a && b !== b)

/** Equal windows: as many spans, each bound the same. */
function sameSpans(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (!sameTime(a[i], b[i])) return false
  return true
}

function shelfGet(shelf: Shelf, participantId: number, spans: Float64Array): unknown {
  for (let e: ShelfEntry | null | undefined = shelf.entries.get(participantId); e; e = e.next) {
    if (sameSpans(e.spans, spans)) return e.value
  }
  return undefined
}

function shelfSet(shelf: Shelf, participantId: number, spans: Float64Array, value: unknown): void {
  const head = shelf.entries.get(participantId) ?? null
  for (let e = head; e; e = e.next) {
    if (sameSpans(e.spans, spans)) {
      e.value = value
      return
    }
  }
  // A copy: the key never aliases a plot's packed windows.
  shelf.entries.set(participantId, { spans: spans.slice(), value, next: head })
}

/** Whether `packed` is `group`: the same participants in the same order, each with the same spans. */
function isGroup(packed: Float64Array, group: GroupScope): boolean {
  const { participantIds: ids, offsets, spans } = group.ranges
  if (packed.length !== ids.length * 2 + offsets[ids.length] * 2) return false
  for (let i = 0, j = 0; i < ids.length; i++) {
    const from = offsets[i] * 2
    const n = offsets[i + 1] * 2 - from
    if (packed[j] !== ids[i] || packed[j + 1] !== n) return false
    j += 2
    for (let k = 0; k < n; k++, j++) if (!sameTime(packed[j], spans[from + k])) return false
  }
  return true
}

function groupGet(shelf: Shelf, group: GroupScope): unknown {
  for (let e = shelf.groups; e; e = e.next) if (isGroup(e.group, group)) return e.value
  return undefined
}

function groupSet(shelf: Shelf, group: GroupScope, value: unknown): void {
  const { participantIds: ids, offsets, spans } = group.ranges
  const packed = new Float64Array(ids.length * 2 + offsets[ids.length] * 2)
  for (let i = 0, j = 0; i < ids.length; i++) {
    const from = offsets[i] * 2
    const n = offsets[i + 1] * 2 - from
    packed[j++] = ids[i]
    packed[j++] = n
    packed.set(spans.subarray(from, from + n), j)
    j += n
  }
  shelf.groups = { group: packed, value, next: shelf.groups }
}

/**
 * Memoized on the frozen array `getAois` returns: that reference is stable per
 * (reader, stimulus, appearanceVersion) and swaps on every AOI edit, so the
 * array identity IS the invalidation token and the strings are built once per
 * edit rather than once per query.
 */
type SlotSignatures = { order: string; names: string }
const EMPTY_SIGNATURES: SlotSignatures = { order: '', names: '' }
const _signatureCache = new WeakMap<
  readonly ColouredItemView[],
  SlotSignatures
>()

function slotSignatures(
  engine: DataEngine,
  stimulusId: number,
  aoiSelectionId?: AoiNarrowing
): SlotSignatures {
  let aois: readonly ColouredItemView[]
  try {
    aois = getAois(engine, stimulusId, aoiSelectionId)
  } catch {
    return EMPTY_SIGNATURES
  }
  let sig = _signatureCache.get(aois)
  if (!sig) {
    sig = {
      order: aois.map(a => a.id).join('.'),
      names: aois.map(a => a.name).join('\x1f'),
    }
    _signatureCache.set(aois, sig)
  }
  return sig
}

/** Shared placeholder for a reused ApplyContext's `rawValues` and an event scan's empty AOI axis (never written). */
const EMPTY_NUMBER_ARRAY: number[] = []

/**
 * Scalar / vector / matrix result for one metric instance over a scope.
 * `timeline` holds window start times (ms, or fixation indices when
 * fixation-windowed). `vectors` is populated only for
 * `aoi-vector-timeseries`: one flat array, window w's aoi-vector at
 * `[w × slots.totalSlots, (w + 1) × slots.totalSlots)`.
 *
 * `slots` is built once and threaded through both paths, so no downstream
 * consumer reconstructs slot indices from vector lengths.
 */
export interface ProjectedResult {
  shape: OutputShape
  values: readonly number[]
  vectors?: Float64Array
  slots: AoiSlotInfo
  refMissing: boolean
  timeline?: readonly number[]
}

/**
 * The scan source's canonical axis names for the name-picking leaves:
 * `categoryGroups` (workspace-global) for category-vector recipes, the
 * scope stimulus's `eventGroups` for event-vector ones — the reason every
 * caller carries a `stimulusId` — undefined for every other shape.
 */
function axisNamesFor(
  recipe: MetricRecipe<any, any>,
  engine: DataEngine,
  stimulusId: number,
): readonly string[] | undefined {
  if (recipe.rawShape === 'category-vector') return categoryGroupNames(engine)
  if (recipe.rawShape === 'event-vector') return eventGroupNames(engine, stimulusId)
  return undefined
}

/**
 * Apply a LEAF projection to one finalize output and wrap it — the single
 * declaration of which `ApplyContext` a recipe gets (see `axisNamesFor`) and
 * how applied values become a result. Shared by `runProjected`,
 * `queryBatch`, and `queryGroup`.
 *
 * The windowed drivers do NOT use this: they re-point one reused
 * `ApplyContext` per window instead of constructing one per call.
 */
export function projectLeaf(
  recipe: MetricRecipe<any, any>,
  projection: Projection,
  engine: DataEngine,
  stimulusId: number,
  aoiNames: readonly string[],
  rawValues: readonly number[],
  slots: AoiSlotInfo,
): ProjectedResult {
  const applied = applyProjection(projection, {
    aoiNames,
    slots,
    rawValues,
    axisNames: axisNamesFor(recipe, engine, stimulusId),
  })
  return {
    shape: projectionOutputShape(projection),
    values: applied.values,
    slots,
    refMissing: applied.refMissing,
  }
}

/**
 * Run an instance's recipe and apply its projection. Single entry point for
 * consumers; dispatches on projection.kind (leaf vs windowed).
 */
export function runProjected(instance: MetricInstance, scope: Scope): ProjectedResult | null {
  const recipe = getRecipe(instance.baseId)
  if (!recipe) return null
  // Group-shape recipes have no scan trio; queryGroup owns them via scanGroup.
  if (recipe.rawShape === 'participant-pair-matrix') return null
  const slots = buildAoiSlots(scope.engine, scope.stimulusId, scope.aoiSelectionId)
  if (!slots) return null
  const projection = instance.projection

  if (projection.kind !== 'windowed') {
    const raw = runSingleWindow(recipe, instance, scope)
    return projectLeaf(recipe, projection, scope.engine, scope.stimulusId, getAoiNames(scope), raw, slots)
  }

  return runWindowed(recipe, instance, scope, projection, slots)
}

/**
 * Per-event values for EVERY slot from ONE participant scan. No per-slot
 * variant exists on purpose: it would invite a full rescan per (slot ×
 * participant). `null` for recipes with no `individuals` — the caller falls
 * back to the cached aggregate. Cached beside the raw result it samples (same
 * inputs, same key), so a distribution plot's redraw does not rescan every
 * participant. Read-only by type, like the raw entries.
 */
export function runIndividualsAllSlots(
  recipe: MetricRecipe<any, any>,
  instance: MetricInstance,
  scope: Scope,
): readonly (readonly number[])[] | null {
  if (!recipe.individuals) return null
  const bucket = cacheBucketFor(scope.engine, scope.stimulusId)
  const shelf = bucket ? shelfOf(bucket, 'sample', scope.engine, instance, scope.stimulusId, scope.aoiSelectionId) : null
  const cached = shelf ? shelfGet(shelf, scope.participantId, scope.spans) as readonly (readonly number[])[] | undefined : undefined
  if (cached) return cached
  const out = scanAccumulator(recipe, instance, scope)
  if (!out) return null
  recipe.flush?.(out.acc, out.ctx.slots)
  const sample = recipe.individuals(out.acc)
  if (isBySlot(recipe.rawShape)) {
    const slots = buildAoiSlots(scope.engine, scope.stimulusId, scope.aoiSelectionId)
    if (slots) {
      for (const slot of absentSlots(slots, scope.participantId)) sample[slot] = []
      if (recipe.restsOnAois && isUnjudged(slots, scope.participantId)) sample[slots.anyFixationSlot] = []
    }
  }
  if (shelf) shelfSet(shelf, scope.participantId, scope.spans, sample)
  return sample
}

// ─── Windowed dispatch ────────────────────────────────────────────────────────

/**
 * THE cached entry point for every windowed projection, direct or per
 * participant of a group fold. The most expensive query in the app, so a
 * redraw that didn't touch AOIs is answered entirely from here.
 *
 * Driver choice by `windowUnit`, in ONE place: fixation-windowed recipes slice
 * their accumulated sequence; time-windowed ones take the fused numeric pass
 * when their `accumulation` allows it, the scan trio otherwise.
 */
function runWindowed(
  recipe: MetricRecipe<any, any>,
  instance: MetricInstance,
  scope: Scope,
  projection: WindowedProjection,
  slots: AoiSlotInfo,
): ProjectedResult {
  const bucket = cacheBucketFor(scope.engine, scope.stimulusId)
  const shelf = bucket ? shelfOf(bucket, 'windowed', scope.engine, instance, scope.stimulusId, scope.aoiSelectionId) : null
  const hit = shelf ? shelfGet(shelf, scope.participantId, scope.spans) as ProjectedResult | undefined : undefined
  if (hit) return hit
  const result = freezeProjectedResult(
    recipe.windowUnit === 'fixations'
      ? computeFixationWindowed(recipe, instance, scope, projection, slots)
      : recipe.scanSource === 'events'
        ? computeTimeWindowedEvents(recipe, instance, scope, projection, slots)
        : computeTimeWindowedFused(recipe, scope, projection, slots) ??
            computeTimeWindowed(recipe, instance, scope, projection, slots)
  )
  if (shelf) shelfSet(shelf, scope.participantId, scope.spans, result)
  return result
}

/**
 * Window starts that FULLY fit within `[tStart, tEnd)` — the invariant,
 * declared once for all three drivers. A partial trailing window is never
 * emitted: its value would rest on less data than every window it is compared
 * against.
 */
function buildTimeline(tStart: number, tEnd: number, windowSize: number, step: number): number[] {
  const timeline: number[] = []
  // A non-positive window or step never advances: no windows, not a hang.
  if (!(windowSize > 0) || !(step > 0)) return timeline
  for (let wStart = tStart; wStart + windowSize <= tEnd; wStart += step) timeline.push(wStart)
  return timeline
}

/**
 * What a time-windowed run tiles: the scope's spans laid end to end. The
 * whole trial's open bounds read as time 0 and the participant's last record;
 * spans without length drop. Windows are laid on the COVERED clock, which
 * starts at the first span's start and skips the time between spans: window
 * k covers covered `[origin + k × step, + windowSize)`, and in span j that is
 * recording time shifted by `shifts[j]`. With one span the shift is 0 and the
 * covered clock is recording time.
 */
interface WindowedExtent {
  spans: Float64Array
  shifts: Float64Array
  origin: number
  /** `origin` plus the covered length. */
  end: number
}

function windowedExtent(spans: Float64Array, recordingEnd: number): WindowedExtent {
  const kept: number[] = []
  for (let i = 0; i < spans.length; i += 2) {
    const start = spans[i] === -Infinity ? 0 : spans[i]
    const end = spans[i + 1] === Infinity ? recordingEnd : spans[i + 1]
    if (end > start) kept.push(start, end)
  }
  const out = Float64Array.from(kept)
  const shifts = new Float64Array(out.length / 2)
  const origin = out.length > 0 ? out[0] : 0
  let covered = 0
  for (let j = 0; j < shifts.length; j++) {
    shifts[j] = out[j * 2] - origin - covered
    covered += out[j * 2 + 1] - out[j * 2]
  }
  return { spans: out, shifts, origin, end: origin + covered }
}

/**
 * Whether a segment belongs to window `[binStart, binEnd)` within the span
 * `[spanStart, spanEnd)` (both in recording time): the part of the window
 * that lies in the span, by `segmentInRange`. A window that misses the span
 * holds nothing of it.
 */
function inWindowPiece(
  start: number,
  end: number,
  binStart: number,
  binEnd: number,
  spanStart: number,
  spanEnd: number,
  rStart: number,
  rEnd: number,
): boolean {
  const lo = binStart > spanStart ? binStart : spanStart
  const hi = binEnd < spanEnd ? binEnd : spanEnd
  return hi > lo && segmentInRange(start, end, lo, hi, rStart, rEnd)
}

/**
 * The one place the vector/scalar arms are written. Callers must pass FRESH
 * arrays — results are cached and shared, never written after.
 */
function timeseriesResult(
  isVector: boolean,
  slots: AoiSlotInfo,
  timeline: number[],
  values: number[],
  vectors: Float64Array,
  refMissing: boolean,
): ProjectedResult {
  return isVector
    ? { shape: 'aoi-vector-timeseries', values: [], vectors, slots, refMissing, timeline }
    : { shape: 'scalar-timeseries', values, slots, refMissing, timeline }
}

const NO_VECTORS = new Float64Array(0)

/** Fresh arrays per call (see above). */
function emptyTimeseries(isVector: boolean, slots: AoiSlotInfo): ProjectedResult {
  return timeseriesResult(isVector, slots, [], [], NO_VECTORS, false)
}

/**
 * One time-windowed run: the windows laid on the scope's covered clock, and
 * the one place a window's raw finalized values become its output. A vector
 * run writes window w's vector at `w × slots.totalSlots` of one flat array;
 * `emit` copies identity leaves straight in (no ApplyContext literal) and
 * reshapes every other leaf through one shared ApplyContext. Null when the
 * scope covers no full window.
 */
interface WindowedRun {
  extent: WindowedExtent
  timeline: number[]
  W: number
  windowSize: number
  step: number
  emit(w: number, raw: ArrayLike<number>): void
  result(): ProjectedResult
}

function windowedRun(
  recipe: MetricRecipe<any, any>,
  scope: Scope,
  projection: WindowedProjection,
  isVector: boolean,
  slots: AoiSlotInfo,
  recordingEnd: number,
): WindowedRun | null {
  const { window, inner } = projection
  const extent = windowedExtent(scope.spans, recordingEnd)
  if (extent.spans.length === 0) return null
  const windowSize = window.windowSize
  const step = window.stepSize > 0 ? window.stepSize : windowSize
  const timeline = buildTimeline(extent.origin, extent.end, windowSize, step)
  const W = timeline.length
  if (W === 0) return null

  const isIdentity = inner.kind === 'identity-aoi-vector' || inner.kind === 'identity-scalar'
  const projCtx = {
    aoiNames: getAoiNames(scope),
    slots,
    rawValues: EMPTY_NUMBER_ARRAY as readonly number[],
    axisNames: axisNamesFor(recipe, scope.engine, scope.stimulusId),
  }
  const stride = slots.totalSlots
  const values: number[] = isVector ? [] : new Array(W)
  const vectors = isVector ? new Float64Array(W * stride).fill(Number.NaN) : NO_VECTORS
  let refMissing = false
  const put = (w: number, row: ArrayLike<number>): void => {
    const n = row.length < stride ? row.length : stride
    for (let s = 0; s < n; s++) vectors[w * stride + s] = row[s]
  }
  return {
    extent,
    timeline,
    W,
    windowSize,
    step,
    emit(w, raw) {
      if (isIdentity) {
        if (isVector) put(w, raw)
        else values[w] = raw.length > 0 ? raw[0] : Number.NaN
        return
      }
      projCtx.rawValues = Array.isArray(raw) ? raw : Array.from(raw)
      const out = applyProjection(inner, projCtx)
      if (out.refMissing) refMissing = true
      if (isVector) put(w, out.values)
      else values[w] = out.values[0] ?? Number.NaN
    },
    result: () => timeseriesResult(isVector, slots, timeline, values, vectors, refMissing),
  }
}

/** What {@link walkWindows} hands each window piece to. */
interface WindowSink {
  /** Window w is reached by a segment, before membership is judged; null when nothing is kept per window. */
  open: ((w: number) => void) | null
  /** Window w ended before every segment still to come; null when no window holds state to close. */
  close: ((w: number) => void) | null
  /** A piece of the segment in window w: `frame` is the piece, `fixEvent` the segment with its hits in the piece. */
  piece(w: number): void
}

/**
 * THE walk of a time-windowed run, for every driver that tiles one scan
 * source: each segment of the scan index in the run's spans, in time order,
 * to every window piece it belongs to by `segmentInRange` and the recipe's
 * declared membership, with `frame` and `fixEvent` filled for the piece.
 *
 * Hits are read once per segment over the whole of it. A row without a
 * moving outline ({@link CellHitReader.clips}) answers any clip from that one
 * read, rescaled to the piece's length; a row with one is read clipped only
 * on the pieces that clip it (at most the first and last window), and read
 * whole again for the windows between. A category scan reads no hits.
 *
 * With a `close`, windows are finalized as soon as the covered start passes
 * their end, and the remaining ones after the walk: at most ~overlapFactor
 * stay open at once.
 */
function walkWindows(
  run: WindowedRun,
  cells: CellView,
  scan: ReturnType<typeof resolveScanIndex>,
  recordingStart: number,
  recordingEnd: number,
  ownWindowOnly: boolean,
  frame: WindowFrame,
  fixEvent: FixationEvent,
  reader: CellHitReader | null,
  sink: WindowSink,
): void {
  const { extent, timeline, W, windowSize, step } = run
  const { idx, start: sStart, end: sEnd, catSlots } = scan
  const { open, close } = sink
  const startMs = cells.startMs
  const endMs = cells.endMs
  const origin = extent.origin
  let nextClose = 0
  let from = sStart
  for (let j = 0; j < extent.shifts.length; j++) {
    const spanStart = extent.spans[j * 2]
    const spanEnd = extent.spans[j * 2 + 1]
    const shift = extent.shifts[j]
    frame.span = j
    while (from < sEnd && endMs[idx[from]] < spanStart) from++
    for (let k = from; k < sEnd; k++) {
      const i = idx[k]
      // Null on every fixation scan: one predictable branch.
      if (catSlots !== null) fixEvent.axisSlot = catSlots[k]
      const start = startMs[i]
      const end = endMs[i]
      // Segments ascend by start; once past the span none can overlap.
      if (start > spanEnd) break
      if (!segmentInRange(start, end, spanStart, spanEnd, recordingStart, recordingEnd)) continue

      // Close every window the cursor has passed: the covered start only grows.
      if (close !== null) {
        const coveredStart = (start > spanStart ? start : spanStart) - shift
        while (nextClose < W && timeline[nextClose] + windowSize < coveredStart) close(nextClose++)
      }

      const duration = end - start
      fixEvent.start = start
      fixEvent.duration = duration
      // A superset of the windows arithmetically, trimmed on both edges by the
      // exact predicate (robust to float ms); they are contiguous, as the timeline ascends.
      let wLo = Math.floor((start - shift - windowSize - origin) / step)
      let wHi = Math.ceil((end - shift - origin) / step)
      if (wLo < nextClose) wLo = nextClose
      if (wHi > W - 1) wHi = W - 1
      while (wLo <= wHi && !inWindowPiece(start, end, timeline[wLo] + shift, timeline[wLo] + shift + windowSize, spanStart, spanEnd, recordingStart, recordingEnd)) wLo++
      while (wHi >= wLo && !inWindowPiece(start, end, timeline[wHi] + shift, timeline[wHi] + shift + windowSize, spanStart, spanEnd, recordingStart, recordingEnd)) wHi--

      const mid = start + duration * 0.5
      // The hits held: 0 none read yet, 1 the whole segment, 2 a clip of it.
      let held = 0
      let whole = false
      let clips = false
      let rested = false
      for (let w = wLo; w <= wHi; w++) {
        // Opened BEFORE the membership gate: a window whose overlapping segments
        // are all non-members has still been evaluated (a count reports 0, not NaN).
        if (open !== null) open(w)
        const binStart = timeline[w] + shift
        const binEnd = binStart + windowSize
        const wStart = binStart > spanStart ? binStart : spanStart
        const wEnd = binEnd < spanEnd ? binEnd : spanEnd
        // THE membership gate, for every metric, written once (`windowMembership`).
        if (ownWindowOnly && end > start && !(mid >= wStart && mid < wEnd)) continue
        const lo = start > wStart ? start : wStart
        const hi = end < wEnd ? end : wEnd
        frame.windowStart = wStart
        frame.windowEnd = wEnd
        frame.start = lo
        frame.end = hi
        frame.duration = hi - lo
        if (reader !== null) {
          if (held === 0) {
            whole = reader.read(fixEvent, i, start, end)
            clips = reader.clips
            rested = fixEvent.restMs > 0
            held = 1
          }
          if (!clips) {
            if (!whole) continue
            reader.rescale(fixEvent, hi > lo ? hi - lo : 0, rested)
          } else if (lo === start && hi === end) {
            if (held === 2) {
              whole = reader.read(fixEvent, i, start, end)
              held = 1
            }
            if (!whole) continue
          } else {
            held = 2
            if (!reader.read(fixEvent, i, lo, hi)) continue
          }
        }
        sink.piece(w)
      }
    }
  }
  // Every window still open after the last segment (trailing gaps included).
  if (close !== null) while (nextClose < W) close(nextClose++)
}

/**
 * Fused driver for the additive `recipe.accumulation` kinds (see dsl.ts): one
 * flat Float64Array(W × slots) of sums, touching no accumulator objects. Null
 * for 'stateful' recipes, which take the general driver.
 */
function computeTimeWindowedFused(
  recipe: MetricRecipe<any, any>,
  scope: Scope,
  projection: WindowedProjection,
  slots: AoiSlotInfo,
): ProjectedResult | null {
  const accumulation = recipe.accumulation
  // Also keeps category-scanning recipes out — they are 'stateful' by
  // registration invariant. Event recipes are routed to their own driver
  // before this one and are stateful besides.
  if (!accumulation || accumulation === 'stateful') return null

  const isVector = PROJECTION_LEAVES[projection.inner.kind].outputShape === 'aoi-vector'
  const resolved = buildAoiSlots(scope.engine, scope.stimulusId, scope.aoiSelectionId)
  if (!resolved) return emptyTimeseries(isVector, slots)
  const { cells } = resolved
  const rStart = cells.startTime(scope.stimulusId, scope.participantId)
  const rEnd = cells.endTime(scope.stimulusId, scope.participantId)
  const run = windowedRun(recipe, scope, projection, isVector, slots, rEnd)
  if (!run) return emptyTimeseries(isVector, slots)
  const { W } = run

  const stride = slots.totalSlots
  const anyIdx = slots.anyFixationSlot
  const noIdx = slots.noAoiSlot
  const sums = new Float64Array(W * stride)
  const hitSlots: number[] = []
  const hitMs: number[] = []
  const { frame, fixEvent } = makeScanCursor(hitSlots, hitMs)
  const reader = new CellHitReader(resolved, scope.stimulusId, scope.participantId, hitSlots, hitMs)
  const scan = resolveScanIndex(recipe, scope.engine, cells, scope.stimulusId, scope.participantId)
  // KEEP IN SYNC with the recipes' onFixation (absoluteTime, relativeTime,
  // fixationCount): the windowed==oracle suite pins it.
  const piece =
    accumulation === 'midpointCount'
      ? (w: number): void => {
          const row = w * stride
          sums[row + anyIdx] += 1
          if (hitSlots.length === 0) sums[row + noIdx] += 1
          else for (let h = 0; h < hitSlots.length; h++) sums[row + hitSlots[h]] += 1
        }
      : (w: number): void => {
          const row = w * stride
          sums[row + anyIdx] += frame.duration
          sums[row + noIdx] += fixEvent.restMs
          for (let h = 0; h < hitSlots.length; h++) sums[row + hitSlots[h]] += hitMs[h]
        }
  walkWindows(run, cells, scan, rStart, rEnd, recipe.windowMembership === 'own', frame, fixEvent, reader, { open: null, close: null, piece })

  // Per-window normalize + inner projection, as the general driver's finalize does.
  const absent = recipe.rawShape === 'aoi-vector' ? absentSlots(resolved, scope.participantId) : NO_ABSENT
  const share = accumulation === 'clippedDurationShare'
  for (let w = 0; w < W; w++) {
    const row = sums.subarray(w * stride, (w + 1) * stride)
    if (share) {
      const total = row[anyIdx]
      for (let s = 0; s < stride; s++) row[s] = total > 0 ? (row[s] / total) * 100 : Number.NaN
    }
    for (const slot of absent) row[slot] = Number.NaN
    run.emit(w, row)
  }
  return run.result()
}

/**
 * Time-windowed projection over one participant, as a single-scan fan-out:
 * each segment is read once and dispatched to every window it overlaps.
 * Equivalent to an isolated `scanAccumulator` per window — each window keeps
 * its own accumulator and sees the same segments in time order, with the
 * same {@link WindowFrame} — at `segments × overlapFactor` cost. Accumulators
 * are created on reach and finalized + freed as the walk passes their end.
 */
function computeTimeWindowed(
  recipe: MetricRecipe<any, any>,
  instance: MetricInstance,
  scope: Scope,
  projection: WindowedProjection,
  slots: AoiSlotInfo,
): ProjectedResult {
  const isVector = PROJECTION_LEAVES[projection.inner.kind].outputShape === 'aoi-vector'
  // No per-participant trio → nothing to scan (group-shape recipes never reach here).
  const { init, onFixation, finalize } = recipe
  if (!init || !onFixation || !finalize) return emptyTimeseries(isVector, slots)

  const resolved = buildAoiSlots(scope.engine, scope.stimulusId, scope.aoiSelectionId)
  if (!resolved) return emptyTimeseries(isVector, slots)
  const { cells } = resolved
  const rStart = cells.startTime(scope.stimulusId, scope.participantId)
  const rEnd = cells.endTime(scope.stimulusId, scope.participantId)
  const run = windowedRun(recipe, scope, projection, isVector, slots, rEnd)
  if (!run) return emptyTimeseries(isVector, slots)

  const scan = resolveScanIndex(recipe, scope.engine, cells, scope.stimulusId, scope.participantId)
  // Every window of a run shares one extent, so scopeDurationMs is a per-scan
  // constant. Never a recipe that reads visibility: those are not windowed.
  const ctx = scanCtx(recipe, instance, slots, run.windowSize, scan.categorySlotCount, null)
  const hitSlots: number[] = []
  const hitMs: number[] = []
  const { frame, fixEvent } = makeScanCursor(hitSlots, hitMs)
  // A category scan reads no AOI slot, so it resolves no hits and visits every
  // segment, a saccade without a gaze point included (see scanAccumulator).
  const reader = scan.catSlots === null ? new CellHitReader(resolved, scope.stimulusId, scope.participantId, hitSlots, hitMs) : null

  // accs[w] holds an accumulator only while window w is open (sparse).
  const accs: any[] = new Array(run.W)
  walkWindows(run, cells, scan, rStart, rEnd, recipe.windowMembership === 'own', frame, fixEvent, reader, {
    open: w => {
      if (accs[w] === undefined) accs[w] = init(ctx)
    },
    close: w => {
      // An untouched window finalizes a fresh empty acc — what an isolated scan
      // over an empty range would produce.
      const raw = finalize(accs[w] ?? init(ctx), slots, ctx)
      maskAbsent(recipe, raw, resolved, scope.participantId)
      accs[w] = undefined // free the accumulator and anything it retained
      run.emit(w, raw)
    },
    piece: w => onFixation(accs[w], fixEvent, ctx),
  })
  return run.result()
}

/**
 * Windowed driver for event recipes: a per-window rescan of the once-resolved
 * occurrence stream. Streams are orders of magnitude sparser than fixation
 * streams, so W bounded walks ARE the oracle semantics at negligible cost —
 * port a fan-out sweep only if profiling ever demands it. The inner leaf is
 * scalar-producing by validation (identity-event-vector is never windowed).
 */
function computeTimeWindowedEvents(
  recipe: MetricRecipe<any, any>,
  instance: MetricInstance,
  scope: Scope,
  projection: WindowedProjection,
  slots: AoiSlotInfo,
): ProjectedResult {
  if (!recipe.init || !recipe.onFixation || !recipe.finalize) return emptyTimeseries(false, slots)
  const rEnd = getParticipantEndTime(scope.engine, scope.stimulusId, scope.participantId)
  const run = windowedRun(recipe, scope, projection, false, slots, rEnd)
  if (!run) return emptyTimeseries(false, slots)
  const { extent, timeline, W, windowSize } = run

  const stream = resolveEventScan(scope.engine, scope.stimulusId, scope.participantId)
  const rStart = getParticipantStartTime(scope.engine, scope.stimulusId, scope.participantId)
  // Every window of a run shares one extent (see InitCtx.scopeDurationMs).
  const ctx = scanCtx(recipe, instance, slots, windowSize, stream.slotCount, null)
  const ownWindowOnly = recipe.windowMembership === 'own'
  const init = recipe.init
  const finalize = recipe.finalize
  // No AOI axis on an event scan; the shared empty arrays are never written.
  const { frame, fixEvent } = makeScanCursor(EMPTY_NUMBER_ARRAY, EMPTY_NUMBER_ARRAY)
  for (let w = 0; w < W; w++) {
    const acc = init(ctx)
    // The window's piece in each span it reaches, in order.
    for (let j = 0; j < extent.shifts.length; j++) {
      const binStart = timeline[w] + extent.shifts[j]
      const lo = Math.max(binStart, extent.spans[j * 2])
      const hi = Math.min(binStart + windowSize, extent.spans[j * 2 + 1])
      if (hi > lo) scanEventRange(recipe, stream, acc, ctx, frame, fixEvent, lo, hi, j, rStart, rEnd, ownWindowOnly)
    }
    run.emit(w, finalize(acc, slots, ctx))
  }
  return run.result()
}

function computeFixationWindowed(
  recipe: MetricRecipe<any, any>,
  instance: MetricInstance,
  scope: Scope,
  projection: WindowedProjection,
  slots: AoiSlotInfo,
): ProjectedResult {
  // These slice the accumulator directly, and the registry + validator pin the
  // inner leaf to identity-scalar, so a window is just windowedFinalize.
  if (!recipe.windowedFinalize) {
    throw new Error(`[metrics] recipe ${recipe.id} uses windowUnit 'fixations' but defines no windowedFinalize hook`)
  }
  if (projection.inner.kind !== 'identity-scalar') {
    throw new Error(`[metrics] fixation-windowed recipe ${recipe.id} requires identity-scalar inner, got ${projection.inner.kind}`)
  }

  const out = scanAccumulator(recipe, instance, scope)
  if (!out) return emptyTimeseries(false, slots)
  const acc: any = out.acc
  const seq: number[] | undefined = acc?.seq
  if (!Array.isArray(seq)) {
    throw new Error(`[metrics] recipe ${recipe.id} with windowUnit 'fixations' must accumulate into { seq: number[] }`)
  }

  const N = seq.length
  const { windowSize, stepSize } = projection.window
  // Same normalisation the two time-windowed drivers do; a persisted 0 would
  // hang the loop below.
  const step = stepSize > 0 ? stepSize : windowSize
  if (N < windowSize) return emptyTimeseries(false, slots)

  const values: number[] = []
  const timeline: number[] = []
  for (let start = 0; start + windowSize <= N; start += step) {
    values.push(recipe.windowedFinalize!(out.acc, start, start + windowSize, out.ctx))
    timeline.push(start)
  }
  return timeseriesResult(false, slots, timeline, values, NO_VECTORS, false)
}

// ─── Group-aggregated windowed dispatch ──────────────────────────────────────

/**
 * Aggregate a windowed projection across a `GroupScope` by the effective
 * `reduction`. Emits the same timeseries shapes as per-participant `query()`,
 * so consumers need no separate code path.
 *
 * The windows are ALIGNED: window k of every participant starts k × step
 * into THAT participant's own window (on its covered clock, see
 * `windowedExtent`), so the result's `timeline` holds the offsets from the
 * window start (0, step, …). Each participant's window is cut to their own
 * last record, so a shorter recording simply contributes nothing at trailing
 * windows rather than a synthesised 0, and every window reduces over only
 * the participants present in it.
 */
export function runWindowedGroup(
  recipe: MetricRecipe<any, any>,
  instance: MetricInstance,
  group: GroupScope,
  projection: WindowedProjection,
  method: GroupReduction,
): ProjectedResult | null {
  const slots = buildAoiSlots(group.engine, group.stimulusId, group.aoiSelectionId)
  if (!slots) return null
  const isVector = PROJECTION_LEAVES[projection.inner.kind].outputShape === 'aoi-vector'
  const { windowSize } = projection.window
  // Same normalisation the per-participant drivers do; a persisted 0 step would hang.
  const step = projection.window.stepSize > 0 ? projection.window.stepSize : windowSize
  if (!(windowSize > 0)) return emptyTimeseries(isVector, slots)

  // Each participant's scope: its spans cut to its recording end. Without the
  // cut, windows past their last fixation are still synthesised and finalize
  // to a real 0 (counts, dwell) or 0% (relativeTime), not NaN, dragging the
  // group mean toward zero in the tail.
  // A window start before time 0 (a plot's grid from an early event with a
  // negative offset) keeps its grid: the windows that would start before 0
  // are skipped (`skip`), never shifted.
  const runs: { scope: Scope; skip: number }[] = []
  let W = 0
  const { participantIds } = group.ranges
  participantIds.forEach((pid, index) => {
    const pEnd = getParticipantEndTime(group.engine, group.stimulusId, pid)
    const own = spansAt(group.ranges, index)
    const first = own[0] === -Infinity ? 0 : own[0]
    const skip = first < 0 ? Math.ceil(-first / step) : 0
    const cut: number[] = []
    for (let i = 0; i < own.length; i += 2) {
      const start = i === 0 ? first + skip * step : own[i]
      const end = Math.min(own[i + 1], pEnd)
      if (end > start) cut.push(start, end)
    }
    const spans = Float64Array.from(cut)
    const count = buildTimeline(0, coveredLength(spans, pEnd), windowSize, step).length
    if (count === 0) return
    W = Math.max(W, skip + count)
    runs.push({ scope: { engine: group.engine, stimulusId: group.stimulusId, participantId: pid, spans, aoiSelectionId: group.aoiSelectionId }, skip })
  })
  const timeline = Array.from({ length: W }, (_, k) => k * step)
  const fold = groupFold(W, isVector ? slots.totalSlots : 1)
  for (const { scope, skip } of runs) foldIn(fold, runWindowed(recipe, instance, scope, projection, slots), isVector, skip)
  return reduceFold(fold, method, isVector, slots, timeline)
}

/**
 * The group reduction STREAMS: each participant's result folds into flat typed
 * sufficient-statistics (sum + finite-count per window·slot) and is then
 * discarded. Peak memory O(W·slots), never O(P·W·slots).
 */
interface GroupFold {
  W: number
  stride: number
  sum: Float64Array
  count: Int32Array
  refMissing: boolean
}

const groupFold = (W: number, stride: number): GroupFold => ({
  W,
  stride,
  sum: new Float64Array(W * stride),
  count: new Int32Array(W * stride),
  refMissing: false,
})

/** Fold one participant's windows in, its window 0 at group window `offset`. */
function foldIn(fold: GroupFold, r: ProjectedResult, isVector: boolean, offset: number): void {
  const { W, stride, sum, count } = fold
  if (r.refMissing) fold.refMissing = true
  if (isVector) {
    const vs = r.vectors ?? NO_VECTORS
    const n = Math.min(vs.length, (W - offset) * stride)
    const base = offset * stride
    for (let c = 0; c < n; c++) {
      const x = vs[c]
      if (Number.isFinite(x)) {
        sum[base + c] += x
        count[base + c]++
      }
    }
  } else {
    const vals = r.values ?? []
    const wMax = Math.min(vals.length, W - offset)
    for (let w = 0; w < wMax; w++) {
      const x = vals[w]
      if (Number.isFinite(x)) {
        sum[w + offset] += x
        count[w + offset]++
      }
    }
  }
}

/** The exact result `reduceFinite` produces over the same finite cell values. */
function reduceFold(
  fold: GroupFold,
  method: GroupReduction,
  isVector: boolean,
  slots: AoiSlotInfo,
  timeline: number[],
): ProjectedResult {
  const { W, stride, sum, count, refMissing } = fold
  const isSum = method === 'sum'
  if (isVector) {
    const vectors = new Float64Array(W * stride)
    for (let c = 0; c < vectors.length; c++) {
      const n = count[c]
      vectors[c] = n === 0 ? Number.NaN : isSum ? sum[c] : sum[c] / n
    }
    return timeseriesResult(true, slots, timeline, [], vectors, refMissing)
  }
  const values = new Array<number>(W)
  for (let w = 0; w < W; w++) {
    const c = count[w]
    values[w] = c === 0 ? Number.NaN : isSum ? sum[w] : sum[w] / c
  }
  return timeseriesResult(false, slots, timeline, values, NO_VECTORS, refMissing)
}

// ─── Internals ────────────────────────────────────────────────────────────────

/**
 * THE reused-per-scan frame + event pair. `onFixation` reads them
 * synchronously and never retains them — the invariant that lets one pair
 * (and one shared `slots` array) serve millions of items with zero
 * allocation; a fresh pair per item dominated the scan in profiling.
 * Setup-only: called once per scan, never per item.
 */
export function makeScanCursor(
  slots: ReadonlyArray<number>,
  hitMs: ReadonlyArray<number>,
): { frame: WindowFrame; fixEvent: FixationEvent } {
  const frame: WindowFrame = { windowStart: 0, windowEnd: 0, start: 0, end: 0, duration: 0, span: 0 }
  return {
    frame,
    fixEvent: { start: 0, duration: 0, frame, slots, hitMs, restMs: 0, label: -1, axisSlot: -1 },
  }
}

/**
 * The accumulator plus the very `InitCtx` the scan ran with. Carrying the ctx
 * OBJECT means `finalize` receives exactly what `init`/`onFixation` saw, and a
 * new InitCtx field is declared once in dsl.ts and filled once here rather
 * than threaded through every caller's rebuilt literal.
 */
interface ScanOutput<A> {
  acc: A
  ctx: InitCtx<Record<string, unknown>>
}

/** THE InitCtx literal every scan (and scanBatch) builds. */
export function scanCtx(
  recipe: MetricRecipe<any, any>,
  instance: MetricInstance,
  slots: AoiSlotInfo,
  scopeDurationMs: number,
  axisSlotCount: number,
  visible: VisibleSpans | null,
): InitCtx<Record<string, unknown>> {
  return {
    params: resolveParams(recipe.params, instance.params),
    slots,
    visible,
    scopeDurationMs,
    axisSlotCount,
    summaryStatistic: projectionSummaryStatistic(instance.projection),
  }
}

/** Exported for scanBatch, where category-scanning recipes compute per instance. */
export function runSingleWindow(
  recipe: MetricRecipe<any, any>,
  instance: MetricInstance,
  scope: Scope,
): number[] {
  if (!recipe.finalize) return []
  const cached = cacheGetRaw(scope.engine, instance, scope.stimulusId, scope.participantId, scope.spans, scope.aoiSelectionId)
  if (cached) return cached
  const out = scanAccumulator(recipe, instance, scope)
  if (!out) return []
  const result = recipe.finalize(out.acc, out.ctx.slots, out.ctx)
  maskOf(recipe, result, scope)
  cacheSetRaw(scope.engine, instance, scope.stimulusId, scope.participantId, scope.spans, result, scope.aoiSelectionId)
  return result
}

const NO_ABSENT = new Int32Array(0)

/** Presence per cell: a raw result of one participant loses what its cell cannot tell (`maskAbsent`). */
function maskOf(recipe: MetricRecipe<any, any>, raw: number[], scope: Scope): void {
  if (!isBySlot(recipe.rawShape) && !recipe.restsOnAois) return
  const slots = buildAoiSlots(scope.engine, scope.stimulusId, scope.aoiSelectionId)
  if (slots) maskAbsent(recipe, raw, slots, scope.participantId)
}

/**
 * One participant's scan into a fresh accumulator, span by span of the
 * scope's window (see `WindowFrame.span`); a `firstSpanOnly` recipe stops
 * after the first span.
 */
export function scanAccumulator(
  recipe: MetricRecipe<any, any>,
  instance: MetricInstance,
  scope: Scope,
): ScanOutput<any> | null {
  // Group-shape recipes never reach here — filtered upstream.
  if (!recipe.init || !recipe.onFixation) return null
  const ownWindowOnly = recipe.windowMembership === 'own'
  const slots = buildAoiSlots(scope.engine, scope.stimulusId, scope.aoiSelectionId)
  if (!slots) return null
  const { cells } = slots
  const { spans } = scope
  const spanCount = recipe.firstSpanOnly ? Math.min(1, spans.length / 2) : spans.length / 2
  // See InitCtx.scopeDurationMs. The GAZE recording extent for event recipes
  // too, so shares stay comparable with the fixation metrics' denominators.
  const rStart = cells.startTime(scope.stimulusId, scope.participantId)
  const rEnd = cells.endTime(scope.stimulusId, scope.participantId)
  const scopeDurationMs = coveredLength(spans, rEnd)
  const visible = scopeVisibility(slots, instance, scope.participantId, spans, rEnd)
  // Event recipes iterate the occurrence stream, never segment buffers. Same
  // ScanOutput contract, so callers and caches flow through unchanged;
  // `ctx.slots` still carries the AOI layout, though no event recipe reads it.
  if (recipe.scanSource === 'events') {
    const stream = resolveEventScan(scope.engine, scope.stimulusId, scope.participantId)
    const ctx = scanCtx(recipe, instance, slots, scopeDurationMs, stream.slotCount, visible)
    const acc = recipe.init(ctx)
    // No AOI axis on an event scan; the shared empty arrays are never written.
    const { frame, fixEvent } = makeScanCursor(EMPTY_NUMBER_ARRAY, EMPTY_NUMBER_ARRAY)
    for (let j = 0; j < spanCount; j++) {
      scanEventRange(recipe, stream, acc, ctx, frame, fixEvent, spans[j * 2], spans[j * 2 + 1], j, rStart, rEnd, ownWindowOnly)
    }
    return { acc, ctx }
  }
  const scan = resolveScanIndex(recipe, scope.engine, cells, scope.stimulusId, scope.participantId)
  const ctx = scanCtx(recipe, instance, slots, scopeDurationMs, scan.categorySlotCount, visible)
  const acc = recipe.init(ctx)
  const onFixation = recipe.onFixation
  const hitSlots: number[] = []
  const hitMs: number[] = []
  const { frame, fixEvent } = makeScanCursor(hitSlots, hitMs)
  // Only a fixation scan reads AOI slots. A category scan ranges over segment
  // types, so a row an outline cannot judge (a saccade or blink with no gaze
  // point) is still its unit: it resolves no hits and skips no row.
  const reader = scan.catSlots === null ? new CellHitReader(slots, scope.stimulusId, scope.participantId, hitSlots, hitMs) : null
  walkSpans(cells, scan, spans, spanCount, rStart, rEnd, ownWindowOnly, frame, fixEvent, reader, () => onFixation(acc, fixEvent, ctx))
  return { acc, ctx }
}

/**
 * THE walk of one window's spans, for every unwindowed scan of a scan index
 * (`scanAccumulator`, `scanBatch`): each segment in the first `spanCount`
 * spans, in time order, with `frame` filled for its piece (see
 * `fillWindowFrame`) and its hits as the union per unit, clipped to the frame.
 * A missing unit leaves numerator and denominator. With `ownWindowOnly` a
 * segment whose midpoint is outside its span is skipped before its hits are
 * read; else `visit` gets that fact, for callers judging it per recipe.
 */
export function walkSpans(
  cells: CellView,
  scan: ReturnType<typeof resolveScanIndex>,
  spans: Float64Array,
  spanCount: number,
  recordingStart: number,
  recordingEnd: number,
  ownWindowOnly: boolean,
  frame: WindowFrame,
  fixEvent: FixationEvent,
  reader: CellHitReader | null,
  visit: (midInScope: boolean, span: number) => void,
): void {
  const { idx, start: sStart, end: sEnd, catSlots } = scan
  const startMs = cells.startMs
  const endMs = cells.endMs
  // Segments ascend by start: a span's scan starts at the first segment not
  // ended before it, and the spans ascend, so the cursor never moves back.
  let from = sStart
  for (let j = 0; j < spanCount; j++) {
    const spanStart = spans[j * 2]
    const spanEnd = spans[j * 2 + 1]
    while (from < sEnd && endMs[idx[from]] < spanStart) from++
    for (let k = from; k < sEnd; k++) {
      const i = idx[k]
      // Null on every fixation scan: one predictable branch.
      if (catSlots !== null) fixEvent.axisSlot = catSlots[k]
      const start = startMs[i]
      const end = endMs[i]
      if (start > spanEnd) break
      if (!segmentInRange(start, end, spanStart, spanEnd, recordingStart, recordingEnd)) continue
      const midInScope = fillWindowFrame(frame, start, end, spanStart, spanEnd, j)
      // A span is one window, so the declared membership applies here too.
      if (ownWindowOnly && !midInScope) continue
      if (reader !== null && !reader.read(fixEvent, i, frame.start, frame.end)) continue
      fixEvent.start = start
      fixEvent.duration = end - start
      visit(midInScope, j)
    }
  }
}

/**
 * THE pass of an occurrence stream over one span into `acc`, shared by the
 * unwindowed scan and the per-window driver so the two cannot drift.
 * Scope membership is the segment scans' `segmentInRange`; contribution and
 * 'own' membership reuse their `fillWindowFrame` rules verbatim.
 */
function scanEventRange(
  recipe: MetricRecipe<any, any>,
  stream: EventScanStream,
  acc: any,
  ctx: InitCtx<Record<string, unknown>>,
  frame: WindowFrame,
  fixEvent: FixationEvent,
  spanStart: number,
  spanEnd: number,
  span: number,
  recordingStart: number,
  recordingEnd: number,
  ownWindowOnly: boolean,
): void {
  const onFixation = recipe.onFixation!
  for (let k = 0; k < stream.count; k++) {
    const start = stream.starts[k]
    // Sorted by start; once past the span none can overlap.
    if (start > spanEnd) break
    const duration = stream.durations[k]
    const end = start + duration
    if (!segmentInRange(start, end, spanStart, spanEnd, recordingStart, recordingEnd)) continue
    const midInScope = fillWindowFrame(frame, start, end, spanStart, spanEnd, span)
    if (ownWindowOnly && !midInScope) continue
    fixEvent.axisSlot = stream.slots[k]
    fixEvent.start = start
    fixEvent.duration = duration
    onFixation(acc, fixEvent, ctx)
  }
}

function getAoiNames(scope: Scope): string[] {
  try {
    return getAois(scope.engine, scope.stimulusId, scope.aoiSelectionId).map(
      a => a.name
    )
  } catch {
    return []
  }
}

// ─── Cache (per-reader bucket, keyed on baseId+params+scope+time range) ──────

/** Result kinds with shelves: raw finalize output, its per-event sample, windowed results, group results. */
type ShelfKind = 'raw' | 'sample' | 'windowed' | 'group'

/** What one lookup's shelf was chosen by: the memoized key parts, compared by identity. */
type ShelfChoice = { sig: SlotSignatures; categories: string; events: string; medium: number; shelf: Shelf }

/**
 * Per instance: its definition (compared by identity, as instances are
 * replaced, never edited in place) and, per bucket and kind, the shelf its
 * last lookup per slot signature chose.
 */
type InstanceShelves = {
  baseId: string
  params: Record<string, unknown>
  projection: Projection
  recipe: ReturnType<typeof getRecipe>
  definition: string
  byBucket: WeakMap<MetricCacheBucket, Record<ShelfKind, WeakMap<SlotSignatures, ShelfChoice>>>
}
const _instanceShelves = new WeakMap<MetricInstance, InstanceShelves>()

function instanceShelves(instance: MetricInstance): InstanceShelves {
  const { baseId, params, projection } = instance
  let memo = _instanceShelves.get(instance)
  if (!memo || memo.baseId !== baseId || memo.params !== params || memo.projection !== projection) {
    memo = { baseId, params, projection, recipe: getRecipe(baseId), definition: `${baseId}|${paramsKey(params)}`, byBucket: new WeakMap() }
    _instanceShelves.set(instance, memo)
  }
  return memo
}

/**
 * The shelf of `instance`'s `kind` results in `bucket`. The ORDER signature
 * comes from the selection-narrowed getAois, so it already discriminates
 * selections (and two resolving to the same visible set share, which is
 * correct). A non-mean summary statistic changes a sample-summarizing
 * recipe's finalize output, so it chooses its own raw shelf; 'mean' shares
 * with identity-vector raws, since both ARE the mean vector, and the sample
 * is the same whatever the statistic. Windowed results also key the AOI
 * NAMES (inner leaves resolve AoiRefs by name) and the projection.
 */
function shelfOf(bucket: MetricCacheBucket, kind: ShelfKind, engine: DataEngine, instance: MetricInstance, stimulusId: number, aoiSelectionId: AoiNarrowing | undefined): Shelf {
  const memo = instanceShelves(instance)
  const sig = slotSignatures(engine, stimulusId, aoiSelectionId)
  const source = memo.recipe?.scanSource
  const categories = categoryCacheToken(engine, source)
  const events = eventCacheToken(engine, source, stimulusId)
  const medium = memo.recipe?.needsCoordinates ? mediumToken(engine, stimulusId) : 0
  let kinds = memo.byBucket.get(bucket)
  if (!kinds) memo.byBucket.set(bucket, (kinds = { raw: new WeakMap(), sample: new WeakMap(), windowed: new WeakMap(), group: new WeakMap() }))
  const choice = kinds[kind].get(sig)
  if (choice && choice.categories === categories && choice.events === events && choice.medium === medium) return choice.shelf

  const inputs = categories || events || medium
    ? `${categories && idIn(bucket, categories)}.${events && idIn(bucket, events)}.${medium}`
    : ''
  const st = kind === 'raw' ? projectionSummaryStatistic(memo.projection) : 'mean'
  const shape = kind === 'windowed' || kind === 'group'
    ? `|${idIn(bucket, sig.names)}|${projectionCacheKey(memo.projection)}${kind === 'group' ? `|${instance.reduction ?? ''}` : ''}`
    : st === 'mean' ? '' : `|st:${st}`
  const key = `${kind}|${inputs}|${idIn(bucket, sig.order)}|${memo.definition}${shape}`
  let shelf = bucket.shelves.get(key)
  if (!shelf) bucket.shelves.set(key, (shelf = { entries: new Map(), groups: null }))
  kinds[kind].set(sig, { sig, categories, events, medium, shelf })
  return shelf
}

/**
 * A group's reduced result, cached on the shelf of the per-participant
 * results it folds, so it goes with them on every invalidation. Its own key
 * adds what the fold reads beyond them: the AOI names and the projection
 * (leaf projections resolve AoiRefs by name and are applied per
 * participant), the reduction, the participant set and their windows. The
 * slot layout it carries must still be the current one (`buildAoiSlots` is
 * memoized, so this is an identity check). A redraw that changed none of
 * these is one lookup instead of a projection per participant and a fold.
 */
export function cachedGroupResult(
  instance: MetricInstance,
  group: GroupScope,
  compute: () => ProjectedResult | null,
): ProjectedResult | null {
  const { engine, stimulusId, aoiSelectionId } = group
  const bucket = cacheBucketFor(engine, stimulusId)
  const slots = buildAoiSlots(engine, stimulusId, aoiSelectionId)
  if (!bucket || !slots) return compute()
  const shelf = shelfOf(bucket, 'group', engine, instance, stimulusId, aoiSelectionId)
  const hit = groupGet(shelf, group) as ProjectedResult | undefined
  if (hit && hit.slots === slots) return hit
  const result = compute()
  if (result) {
    // A result whose slot layout went stale goes with the rest of its list.
    if (hit) shelf.groups = null
    groupSet(shelf, group, freezeProjectedResult(result))
  }
  return result
}

/**
 * The medium token, built once per (cell view, stimulus) while the media,
 * stimulus and participant tables and `mediaVersion` stay: the tables are
 * immutable, so their identities are its version. `shownMedium` walks every
 * participant, so a per-lookup build cost a pass over them. The token is a
 * number: the media's values packed as numbers ({@link mediumKey}) and given
 * one number per distinct packing, so equal media share a token again.
 */
type MediumMemo = { version: number; media: MediaTable; stimuli: PartTable; participants: PartTable; token: number }
const _mediumTokens = new WeakMap<CellView, Map<number, MediumMemo>>()
const _mediumIds = memoKeyed<CellView, number>(256)
let _nextMediumId = 1

function mediumToken(engine: DataEngine, stimulusId: number): number {
  const version = engine.mediaVersion
  const cells = engine.cells
  const meta = engine.metadata
  if (!cells || !meta) return 0
  let byStimulus = _mediumTokens.get(cells)
  if (!byStimulus) _mediumTokens.set(cells, (byStimulus = new Map()))
  const memo = byStimulus.get(stimulusId)
  if (memo && memo.version === version && memo.media === meta.media && memo.stimuli === meta.stimuli && memo.participants === meta.participants) {
    return memo.token
  }
  // Each participant's own video, when they saw different ones: a change to any of them changes the token.
  const shared = shownMedium(engine, stimulusId)
  const token = _mediumIds(cells, mediumKey(shared ? [shared] : cellMedia(engine, stimulusId)), () => _nextMediumId++)
  byStimulus.set(stimulusId, { version, media: meta.media, stimuli: meta.stimuli, participants: meta.participants, token })
  return token
}

/** Numbers per medium in {@link mediumKey}. */
const MEDIUM_FIELDS = 18

/**
 * What a medium is, as numbers: which medium, mapping and file, its rule, size,
 * place, timing and frames (their identity: frame runs are immutable). A
 * missing value is NaN; a missing medium is a row of NaN.
 */
function mediumKey(media: readonly (ShownMedium | null)[]): Float64Array {
  const key = new Float64Array(1 + media.length * MEDIUM_FIELDS).fill(Number.NaN)
  key[0] = media.length
  for (let i = 0; i < media.length; i++) {
    const m = media[i]
    if (!m) continue
    const r = m.region
    key.set(
      [
        m.medium,
        m.mapping,
        m.fit === null ? -1 : FITS.indexOf(m.fit),
        m.file,
        m.kind === null ? -1 : m.kind === 'video' ? 1 : 0,
        m.width,
        m.height,
        r ? r.x : Number.NaN,
        r ? r.y : Number.NaN,
        r ? r.width : Number.NaN,
        r ? r.height : Number.NaN,
        m.unplaced ? 1 : 0,
        m.startUs,
        m.timed ? 1 : 0,
        m.frameUs,
        m.frameSource === null ? -1 : FRAME_SOURCES.indexOf(m.frameSource),
        m.lengthUs,
        m.frames ? refId(m.frames) : 0,
      ],
      1 + i * MEDIUM_FIELDS
    )
  }
  return key
}

/** The distinct media the cells of a stimulus read, with their mappings, in participant order. */
function cellMedia(engine: DataEngine, stimulusId: number): (ShownMedium | null)[] {
  const seen = new Map<string, ShownMedium | null>()
  for (const p of engine.metadata?.participants.order ?? []) {
    const m = mediumOfCell(engine, stimulusId, p)
    const key = m ? `${m.medium}:${m.mapping}` : ''
    if (!seen.has(key)) seen.set(key, m)
  }
  return [...seen.values()]
}

function paramsKey(params: Record<string, unknown> | undefined): string {
  if (!params) return ''
  const keys = Object.keys(params).sort()
  return keys.map(k => `${k}=${String(params[k])}`).join(',')
}

/**
 * Raw (unprojected) finalize output — consulted by `runSingleWindow` and the
 * batch scanner so both single and batch paths share one entry per instance.
 */
export function cacheGetRaw(engine: DataEngine, instance: MetricInstance, stimulusId: number, participantId: number, spans: Float64Array, aoiSelectionId?: AoiNarrowing): number[] | undefined {
  const bucket = cacheBucketFor(engine, stimulusId)
  if (!bucket) return undefined
  return shelfGet(shelfOf(bucket, 'raw', engine, instance, stimulusId, aoiSelectionId), participantId, spans) as number[] | undefined
}

export function cacheSetRaw(engine: DataEngine, instance: MetricInstance, stimulusId: number, participantId: number, spans: Float64Array, value: number[], aoiSelectionId?: AoiNarrowing): void {
  const bucket = cacheBucketFor(engine, stimulusId)
  if (bucket) shelfSet(shelfOf(bucket, 'raw', engine, instance, stimulusId, aoiSelectionId), participantId, spans, value)
}

/** A {@link MetricRecipe.oneSpan} recipe over several spans: no pair has a value ({@link refusesRange} says why). */
function spanRefusal(participantIds: readonly number[]): GroupResult {
  return { matrix: new Array<number>(participantIds.length * participantIds.length).fill(Number.NaN), participantIds: [...participantIds] }
}

/**
 * A participant-pair recipe's matrix, cached like every other result. The
 * participant SET rides in the key. Cached results are shared and readonly,
 * like windowed ones.
 */
export function runScanGroup(recipe: MetricRecipe<any, any>, instance: MetricInstance, group: GroupScope): GroupResult {
  // Refused by the range asked for, never by what the data holds; before the
  // cache, whose key is the windows: the same windows under another range may have a value.
  if (refusesRange(recipe, group.range)) return Object.freeze(spanRefusal(group.ranges.participantIds))
  const bucket = cacheBucketFor(group.engine, group.stimulusId)
  const shelf = bucket ? shelfOf(bucket, 'raw', group.engine, instance, group.stimulusId, group.aoiSelectionId) : null
  const cached = shelf ? groupGet(shelf, group) as GroupResult | undefined : undefined
  if (cached) return cached
  const result = recipe.scanGroup!(group, resolveParams(recipe.params, instance.params))
  // Readonly by type; the object alone is frozen (see `freezeProjectedResult`).
  const frozen = Object.freeze({ matrix: result.matrix, participantIds: result.participantIds })
  if (shelf) groupSet(shelf, group, frozen)
  return frozen
}

/**
 * Cached windowed results are SHARED, with no defensive copies: their arrays
 * are readonly by type, so a consumer that would mutate one does not compile.
 * Only the result object is frozen. Freezing an array of numbers makes V8
 * box every element (about three times the bytes, and a pointer chase per
 * read), so the arrays stay plain.
 */
function freezeProjectedResult(r: ProjectedResult): ProjectedResult {
  return Object.freeze(r)
}

