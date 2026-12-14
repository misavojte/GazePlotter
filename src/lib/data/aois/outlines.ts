import type { OutlineKey, OutlineShape } from '../types'
import { FRAME_KEY_LENGTH, INTERPOLATION_LINEAR, INTERPOLATION_STEP, cornersOf, type ShapeKind, type Track } from '../hits/types'
import { evaluateInto } from '../hits/track'
import { firstAbove, firstAtOrAbove } from '../sorted'
import { asKind } from './shape'

/**
 * One outline of a part on one medium is the hit kernel's `Track`, stored as
 * it is: key times, geometry and flags in typed arrays (a loaded file's
 * arrays are views into its buffer). Nothing here copies an outline to read
 * it, and nothing writes into one: an edit is a `TrackChange` (steps: the keys
 * it removes and puts by time, the hidden spans, a polygon's corners), `applyChange` makes the
 * changed outline, and `inverseChange` the change that takes it back. Undo
 * holds changes, never whole outlines.
 *
 * Still and moving: an outline whose only key has no time (NaN) is still. It
 * holds over the whole medium, and an edit moves it everywhere; pictures
 * hold still outlines only. Adding a keyframe gives the key a time and makes
 * the outline moving; from then on an edit at a frame without a key adds
 * one. Removing the last timed key makes it still again.
 *
 * Keys say where: between keys each number interpolates (or holds, after a
 * step key); before the first key the first key's shape holds, after the
 * last the last key's. Hidden spans say when: the outline counts only
 * outside them. Times are µs on the cell clock (the clock of every cell that
 * reads the medium: a video's frame i shows at its medium's start plus the
 * frame's time), frame starts as the screens snap them; key times compare with a tolerance of {@link KEY_TOLERANCE_US}.
 */

/** Two key times closer than this are one time. */
export const KEY_TOLERANCE_US = 1

/**
 * The end of a hidden span that runs to the end of the medium. Finite, so a
 * span survives JSON; far past any recording (about 285 years).
 */
export const UNTIL_END_US = Number.MAX_SAFE_INTEGER

/** Key flag: hold this key's geometry until the next key (else lerp). The kernel's code, and the only flag. */
export const FLAG_STEP = INTERPOLATION_STEP

/**
 * Where an outline key can come from: each key stores one byte, an index
 * into this list, so a methods section can say which keys a person drew and
 * which a file or a tool made, and which a tool proposed and a person
 * accepted without seeing it or after viewing it. The
 * workspace file writes the list beside the keys; a new source is a new
 * entry at the end, so stored indices keep their meaning.
 */
export const OUTLINE_SOURCES: readonly { name: string }[] = [{ name: 'Drawn by hand' }, { name: 'File import' }, { name: 'Accepted unseen' }, { name: 'Accepted after viewing' }]
/** The source of a key a person drew or edited. */
export const SOURCE_DRAWN = 0
/** The source of a key read from a file. */
export const SOURCE_FILE = 1
/** The source of a key copied from another screen and not looked at yet (Copied, not checked). */
export const SOURCE_ACCEPTED_UNSEEN = 2
/** The source of a copied key a person looked at on its own video and kept (Looks right). */
export const SOURCE_ACCEPTED_VIEWED = 3

/** Shape kinds by their stored code (the workspace file's kind column). */
const KINDS: readonly ShapeKind[] = ['box', 'ellipse', 'polygon']
export const isShapeKind = (code: number): boolean => code >= 0 && code < KINDS.length
export const shapeKindOf = (code: number): ShapeKind => KINDS[code] ?? 'polygon'
export const shapeKindCode = (kind: ShapeKind): number => KINDS.indexOf(kind)

// ── Reading ─────────────────────────────────────────────────────────────────

/** Whether the outline is still: one key without a time. */
export function isStill(t: Track): boolean {
  return t.keyTimeUs.length === 1 && Number.isNaN(t.keyTimeUs[0])
}

/** Whether the outline is bound to time: timed keys or a hidden span. */
export function isTimeBound(t: Track): boolean {
  return t.hidden.length > 0 || !isStill(t)
}

/** The timed keys of an outline (none when still). */
export const timedKeys = (t: Track): number => (isStill(t) ? 0 : t.keyTimeUs.length)

/** Whether key `k` holds its shape until the next key. */
export const holds = (t: Track, k: number): boolean => (t.flags[k] & FLAG_STEP) !== 0

/** The index of the timed key at `timeUs` (within the tolerance), or -1. A still outline has none. */
export function keyIndexAt(t: Track, timeUs: number): number {
  const times = t.keyTimeUs
  const lo = firstAtOrAbove(times, timeUs - KEY_TOLERANCE_US)
  return lo < times.length && Math.abs(times[lo] - timeUs) <= KEY_TOLERANCE_US ? lo : -1
}

/** The key whose span holds `timeUs`: the last key at or before it, else the first. */
function keyBefore(t: Track, timeUs: number): number {
  return Math.max(0, firstAbove(t.keyTimeUs, timeUs) - 1)
}

/** A shape of `kind` from numbers as stored: the angle first, then the numbers along its axes. */
function shapeOfNumbers(kind: ShapeKind, n: ArrayLike<number>, from: number, to: number): OutlineShape {
  if (kind === 'polygon') {
    const points: number[] = []
    for (let i = from + 1; i < to; i++) points.push(n[i])
    return { kind, angle: n[from], points }
  }
  return { kind, angle: n[from], u0: n[from + 1], v0: n[from + 2], u1: n[from + 3], v1: n[from + 4] }
}

/** Key `k`'s shape, as stored. */
export function keyShape(t: Track, k: number): OutlineShape {
  return shapeOfNumbers(t.kind, t.geometry, t.keyOffsets[k], t.keyOffsets[k + 1])
}

/** Key `k` as a value: what a change puts back. */
export function keyOf(t: Track, k: number): OutlineKey {
  const time = t.keyTimeUs[k]
  return {
    timeUs: Number.isNaN(time) ? null : time,
    shape: keyShape(t, k),
    interpolation: t.flags[k] & FLAG_STEP ? 'step' : 'linear',
    source: t.source[k],
  }
}

/** The outline's shape at `timeUs`, interpolated between its keys as the hit kernel does (the kernel's own rule, `evaluateInto`). */
export function shapeAt(t: Track, timeUs: number): OutlineShape {
  const k = keyBefore(t, timeUs)
  const time = t.keyTimeUs[k]
  const next = t.keyTimeUs[k + 1]
  if (Number.isNaN(time) || timeUs <= time || next === undefined || holds(t, k)) return keyShape(t, k)
  const out = new Float64Array(t.keyOffsets[k + 1] - t.keyOffsets[k])
  const length = evaluateInto(t, k, (timeUs - time) / (next - time), out, 0)
  return shapeOfNumbers(t.kind, out, 0, length)
}

// ── Hidden spans ────────────────────────────────────────────────────────────

/** The index of the first hidden span ending after `timeUs`, as a pair index. */
function spanAfter(hidden: ArrayLike<number>, timeUs: number): number {
  let lo = 0
  let hi = hidden.length >> 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (hidden[mid * 2 + 1] <= timeUs) lo = mid + 1
    else hi = mid
  }
  return lo * 2
}

/** Whether an outline with these hidden spans is shown at `timeUs`: outside every one. */
export function isShownAt(hidden: ArrayLike<number>, timeUs: number): boolean {
  const i = spanAfter(hidden, timeUs)
  return !(i < hidden.length && hidden[i] <= timeUs)
}

/** The hidden span holding `timeUs`, as [start, end), or null when shown there. */
export function hiddenSpanAt(hidden: ArrayLike<number>, timeUs: number): [number, number] | null {
  const i = spanAfter(hidden, timeUs)
  return i < hidden.length && hidden[i] <= timeUs ? [hidden[i], hidden[i + 1]] : null
}

/** The shown span holding `timeUs`, as [start, end), or null when hidden there. */
export function shownSpanAt(hidden: ArrayLike<number>, timeUs: number): [number, number] | null {
  if (!isShownAt(hidden, timeUs)) return null
  const i = spanAfter(hidden, timeUs)
  const start = i > 0 ? hidden[i - 1] : 0
  return [start, i < hidden.length ? hidden[i] : UNTIL_END_US]
}

/** The shown spans from medium time 0, as [start, end) pairs; the last may end at {@link UNTIL_END_US}. */
export function shownSpans(hidden: ArrayLike<number>): number[] {
  const out: number[] = []
  let from = 0
  for (let i = 0; i < hidden.length; i += 2) {
    const s = hidden[i]
    const e = hidden[i + 1]
    if (s > from) out.push(from, s)
    from = Math.max(from, e)
  }
  if (from < UNTIL_END_US) out.push(from, UNTIL_END_US)
  return out
}

/**
 * Hidden spans with [start, end) hidden too, in ascending disjoint spans.
 * Only spans that overlap it merge with it; a span that merely touches it
 * stays its own, so a later Show inside one never touches the other. With
 * `joinTouching` (a trim handle dragged up to a hidden span) touching spans
 * merge as well.
 */
function hideRange(hidden: ArrayLike<number>, start: number, end: number, joinTouching = false): number[] {
  if (!(end > start)) return Array.from(hidden)
  const out: number[] = []
  let a = start
  let b = end
  let placed = false
  const before = (e: number) => (joinTouching ? e < a : e <= a)
  const after = (s: number) => (joinTouching ? s > b : s >= b)
  for (let i = 0; i < hidden.length; i += 2) {
    const s = hidden[i]
    const e = hidden[i + 1]
    if (before(e)) out.push(s, e)
    else if (after(s)) {
      if (!placed) {
        out.push(a, b)
        placed = true
      }
      out.push(s, e)
    } else {
      a = Math.min(a, s)
      b = Math.max(b, e)
    }
  }
  if (!placed) out.push(a, b)
  return out
}

/** Hidden spans with [start, end) shown. */
function showRange(hidden: ArrayLike<number>, start: number, end: number): number[] {
  if (!(end > start)) return Array.from(hidden)
  const out: number[] = []
  for (let i = 0; i < hidden.length; i += 2) {
    const s = hidden[i]
    const e = hidden[i + 1]
    if (e <= start || s >= end) {
      out.push(s, e)
      continue
    }
    if (s < start) out.push(s, start)
    if (e > end) out.push(end, e)
  }
  return out
}

/**
 * The hidden spans with shown span `spanIndex` (see {@link shownSpans}) and
 * its `edge` dragged to `timeUs`. An edge cannot pass the span's other edge;
 * a span dragged over a hidden span joins the shown span beyond it. Null
 * when the index is out of range.
 */
export function trimmedSpans(hidden: ArrayLike<number>, spanIndex: number, edge: 'start' | 'end', timeUs: number): number[] | null {
  const spans = shownSpans(hidden)
  if (!Number.isInteger(spanIndex) || spanIndex < 0 || spanIndex * 2 >= spans.length) return null
  const start = spans[spanIndex * 2]
  const end = spans[spanIndex * 2 + 1]
  if (edge === 'end') {
    const to = Math.max(timeUs, start)
    return to < end ? hideRange(hidden, to, end, true) : showRange(hidden, end, to)
  }
  const to = Math.min(timeUs, end)
  return to > start ? hideRange(hidden, start, to, true) : showRange(hidden, to, start)
}

/** Whether two span lists are the same. */
export function sameSpans(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * Whether two outlines count the same fixations: the same kind, keys (time,
 * numbers, hold) and hidden spans. Where a key came from does not matter.
 */
export function sameTrack(a: Track, b: Track): boolean {
  if (a.kind !== b.kind || !sameSpans(a.keyOffsets, b.keyOffsets) || !sameSpans(a.geometry, b.geometry)) return false
  if (!sameSpans(a.flags, b.flags) || !sameSpans(a.hidden, b.hidden)) return false
  for (let k = 0; k < a.keyTimeUs.length; k++) {
    const ta = a.keyTimeUs[k]
    const tb = b.keyTimeUs[k]
    // A still outline's one key has no time (NaN).
    if (Number.isNaN(ta) ? !Number.isNaN(tb) : !(Math.abs(ta - tb) <= KEY_TOLERANCE_US)) return false
  }
  return true
}

// ── Making ──────────────────────────────────────────────────────────────────

const lerp = (a: number, b: number, s: number) => a + (b - a) * s

const numbersOf = (shape: OutlineShape): number => (shape.kind === 'polygon' ? 1 + shape.points.length : FRAME_KEY_LENGTH)

/** Writes a key's numbers: the angle, then the numbers along its axes. */
function writeShape(geometry: Float32Array, at: number, shape: OutlineShape): number {
  geometry[at] = shape.angle
  if (shape.kind === 'polygon') {
    geometry.set(shape.points, at + 1)
    return at + 1 + shape.points.length
  }
  geometry[at + 1] = shape.u0
  geometry[at + 2] = shape.v0
  geometry[at + 3] = shape.u1
  geometry[at + 4] = shape.v1
  return at + FRAME_KEY_LENGTH
}

const flagsOf = (key: OutlineKey): number => (key.interpolation === 'step' ? FLAG_STEP : 0)

/** An outline of these keys (ascending, one kind) and hidden spans. */
export function trackOf(keys: readonly OutlineKey[], hidden: ArrayLike<number> = []): Track {
  const n = keys.length
  let numbers = 0
  for (const key of keys) numbers += numbersOf(key.shape)
  const t: Track = {
    kind: keys[0]?.shape.kind ?? 'polygon',
    keyTimeUs: new Float64Array(n),
    keyOffsets: new Uint32Array(n + 1),
    geometry: new Float32Array(numbers),
    flags: new Uint8Array(n),
    source: new Uint8Array(n),
    hidden: Float64Array.from(hidden),
  }
  let g = 0
  keys.forEach((key, k) => {
    t.keyTimeUs[k] = key.timeUs ?? Number.NaN
    t.flags[k] = flagsOf(key)
    t.source[k] = key.source
    t.keyOffsets[k] = g
    g = writeShape(t.geometry, g, key.shape)
  })
  t.keyOffsets[n] = g
  return t
}

/** A still outline: one timeless key, always shown. */
export function stillTrack(shape: OutlineShape, source = SOURCE_DRAWN): Track {
  return trackOf([{ timeUs: null, shape, interpolation: 'linear', source }])
}

/**
 * The outline moved by `deltaUs` on the cell clock: its keys, and its
 * hidden spans except where they hold from the start or to the end. With
 * `source`, every key takes that origin.
 */
export function retimed(t: Track, deltaUs: number, source: number | null = null): Track {
  const hidden: number[] = []
  for (let i = 0; i < t.hidden.length; i += 2) {
    const s = t.hidden[i] === 0 ? 0 : Math.max(0, t.hidden[i] + deltaUs)
    const e = t.hidden[i + 1] === UNTIL_END_US ? UNTIL_END_US : Math.max(0, t.hidden[i + 1] + deltaUs)
    if (e > s) hidden.push(s, e)
  }
  return {
    ...t,
    keyTimeUs: t.keyTimeUs.map(v => (Number.isNaN(v) ? v : v + deltaUs)),
    source: source === null ? t.source : new Uint8Array(t.source.length).fill(source),
    hidden: Float64Array.from(hidden),
  }
}

// ── Changing ────────────────────────────────────────────────────────────────

/**
 * Keys by time: each `remove` time loses its key, then each `put` key takes
 * its time (replacing a key there). A null time is a still outline's key.
 */
export interface KeyPatch {
  remove: readonly (number | null)[]
  put: readonly OutlineKey[]
}

/**
 * A polygon's corners in every key of one run: the keys its shape glides
 * through, linked by keys that do not hold (so all with one corner count).
 * `run` names it by a time in it; null on a still outline. Corner `index`
 * counts from the first corner, as stored.
 */
export type CornerEdit =
  /** A new corner `index`, `along` the edge from corner `index - 1` to the one now at `index` (wrapping), in each key. */
  | { kind: 'insert'; run: number | null; index: number; along: number }
  /** Corner `index` back at these x, y pairs, one per key of the run in time order: what takes a removal back. */
  | { kind: 'restore'; run: number | null; index: number; points: Float32Array }
  /** Corner `index` gone from each key. */
  | { kind: 'remove'; run: number | null; index: number }

/** One step of a change: keys by time, the hidden spans (replaced whole), or the corners of a run. */
export type TrackStep = { keys: KeyPatch } | { hidden: readonly number[] } | { corners: CornerEdit }

/** One edit of one outline: its steps, made in order. */
export type TrackChange = readonly TrackStep[]

/** The key a time names: a timed key within the tolerance, or a still outline's key for null; -1 for none. */
function keyNamed(t: Track, time: number | null): number {
  if (time === null) return isStill(t) ? 0 : -1
  return keyIndexAt(t, time)
}

/** How a key from a value would interpolate when added at `timeUs`: like the key before it. */
const interpolationAt = (t: Track, timeUs: number): OutlineKey['interpolation'] => {
  if (isStill(t)) return 'linear'
  const k = t.keyTimeUs[0] < timeUs ? keyBefore(t, timeUs) : -1
  return k >= 0 && holds(t, k) ? 'step' : 'linear'
}

/**
 * `shape` at `timeUs`. A still outline keeps its one timeless key and takes
 * the shape everywhere (any kind). A moving outline replaces the key at
 * `timeUs`, or gains one there (held like the key before it); it keeps its
 * shape kind: another kind throws.
 */
export function setShapeAt(t: Track, timeUs: number, shape: OutlineShape): TrackChange {
  if (isStill(t)) return [{ keys: { remove: [], put: [{ ...keyOf(t, 0), shape, source: SOURCE_DRAWN }] } }]
  if (shape.kind !== t.kind) throw new Error('A moving outline keeps its shape kind.')
  const at = keyIndexAt(t, timeUs)
  const key: OutlineKey = at >= 0 ? { ...keyOf(t, at), shape, source: SOURCE_DRAWN } : { timeUs, shape, interpolation: interpolationAt(t, timeUs), source: SOURCE_DRAWN }
  return [{ keys: { remove: [], put: [key] } }]
}

/**
 * A keyframe at `timeUs`. A still outline's key takes this time, and the
 * outline becomes moving with one key. A moving outline gains a key there
 * with its current shape; with a key already there, null.
 */
export function addKey(t: Track, timeUs: number): TrackChange | null {
  if (isStill(t)) return [{ keys: { remove: [null], put: [{ ...keyOf(t, 0), timeUs }] } }]
  if (keyIndexAt(t, timeUs) >= 0) return null
  return [{ keys: { remove: [], put: [{ timeUs, shape: shapeAt(t, timeUs), interpolation: interpolationAt(t, timeUs), source: SOURCE_DRAWN }] } }]
}

/**
 * The key at `timeUs` removed. Removing the last timed key makes the outline
 * still: its time goes back to null and its shape stays. Without a key
 * there, null.
 */
export function removeKey(t: Track, timeUs: number): TrackChange | null {
  const at = keyIndexAt(t, timeUs)
  if (at < 0) return null
  const time = t.keyTimeUs[at]
  if (t.keyTimeUs.length === 1) return [{ keys: { remove: [time], put: [{ ...keyOf(t, at), timeUs: null, interpolation: 'linear' }] } }]
  return [{ keys: { remove: [time], put: [] } }]
}

/**
 * The key at `fromUs` moved to `toUs`. Null when it would reach or pass a
 * neighbouring key, or when there is no key at `fromUs`.
 */
export function moveKey(t: Track, fromUs: number, toUs: number): TrackChange | null {
  const at = keyIndexAt(t, fromUs)
  if (at < 0) return null
  const prev = t.keyTimeUs[at - 1]
  const next = t.keyTimeUs[at + 1]
  if (prev !== undefined && toUs <= prev + KEY_TOLERANCE_US) return null
  if (next !== undefined && toUs >= next - KEY_TOLERANCE_US) return null
  if (Math.abs(toUs - t.keyTimeUs[at]) <= KEY_TOLERANCE_US) return null
  return [{ keys: { remove: [t.keyTimeUs[at]], put: [{ ...keyOf(t, at), timeUs: toUs }] } }]
}

/**
 * "Hold until next keyframe": with `hold`, the key at `timeUs` holds its
 * shape until the next key (step); without, every number lerps to the next
 * key (linear). Null without a key there or when it already does.
 */
export function setHold(t: Track, timeUs: number, hold: boolean): TrackChange | null {
  const at = keyIndexAt(t, timeUs)
  if (at < 0 || holds(t, at) === hold) return null
  return [{ keys: { remove: [], put: [{ ...keyOf(t, at), interpolation: hold ? 'step' : 'linear' }] } }]
}

/** Hidden from `timeUs` until the next hidden span, or to the end. Null when hidden there already. */
export function hideFrom(t: Track, timeUs: number): TrackChange | null {
  if (!isShownAt(t.hidden, timeUs)) return null
  const i = spanAfter(t.hidden, timeUs)
  const end = i < t.hidden.length ? t.hidden[i] : UNTIL_END_US
  // The new span stops at the next one and stays apart from it, so a later Show inside it leaves that one hidden.
  return [{ hidden: hideRange(t.hidden, timeUs, end) }]
}

/** Shown from `timeUs` until the next hidden span, or to the end. Null when shown there already. */
export function showFrom(t: Track, timeUs: number): TrackChange | null {
  if (isShownAt(t.hidden, timeUs)) return null
  const i = spanAfter(t.hidden, timeUs)
  return [{ hidden: showRange(t.hidden, timeUs, t.hidden[i + 1]) }]
}

/**
 * An edit of one outline over time, as the screens name it, with what it
 * needs. `wholeVideo` and `toUs` only say what happened (the words).
 */
export type TrackEdit =
  /** `shape` at `timeUs`: a still outline takes it everywhere (`wholeVideo`: on a video, past its start), a moving one at its keyframe there. */
  | { kind: 'shape'; timeUs: number; shape: OutlineShape; wholeVideo: boolean }
  /** A keyframe at `timeUs`: drawn as `shape`, or (null) with the shape it has there. */
  | { kind: 'keyframe'; timeUs: number; shape: OutlineShape | null }
  | { kind: 'change-keyframe'; timeUs: number; shape: OutlineShape }
  | { kind: 'remove-keyframe'; timeUs: number }
  | { kind: 'move-keyframe'; fromUs: number; timeUs: number }
  | { kind: 'hold'; timeUs: number; hold: boolean }
  /** Hidden from `timeUs` (to the next hidden span); [timeUs, toUs) is what got hidden. */
  | { kind: 'hide'; timeUs: number; toUs: number }
  | { kind: 'show'; timeUs: number; toUs: number }
  /** Shown span `span` with its `edge` dragged to `timeUs`. */
  | { kind: 'trim'; span: number; edge: 'start' | 'end'; timeUs: number }
  /**
   * A corner added to a polygon in every keyframe it glides through at
   * `timeUs` (see {@link CornerEdit}), then, when dragged out, `shape` at
   * `timeUs` as a shape edit makes it.
   */
  | { kind: 'add-corner'; timeUs: number; index: number; along: number; shape: OutlineShape | null }
  /** Corner `index` gone from every keyframe of the run holding `timeUs` ({@link cornerRunKeys} says how many). */
  | { kind: 'remove-corner'; timeUs: number; index: number }
  /** Every key as `to` (see `asKind` in `shape.ts`: a box from a polygon encloses it, never shrinks), times, holds and sources kept. */
  | { kind: 'kind'; to: ShapeKind }
  /** The whole outline as given: these keys (ascending, one kind) and hidden spans. What an import, a tool or an agent puts in one step. */
  | { kind: 'outline'; keys: readonly OutlineKey[]; hidden: readonly number[] }

/** The keys of the run holding `time` (see {@link CornerEdit}), first and last; a still outline's one key for null. */
function runOf(t: Track, time: number | null): [number, number] {
  if (time === null || isStill(t)) return [0, 0]
  const k = keyBefore(t, time)
  let first = k
  let last = k
  while (first > 0 && !holds(t, first - 1)) first--
  while (last + 1 < t.keyTimeUs.length && !holds(t, last)) last++
  return [first, last]
}

/** The corner count of the run holding `time`, or 0 for a box or an ellipse. */
export function cornerCountAt(t: Track, time: number | null): number {
  if (t.kind !== 'polygon') return 0
  const k = runOf(t, time)[0]
  return cornersOf(t.keyOffsets[k + 1] - t.keyOffsets[k])
}

/** How many keyframes a corner edit at `time` changes: the keys of its run (1 on a still outline). What "Delete from N keyframes" counts. */
export function cornerRunKeys(t: Track, time: number | null): number {
  const [first, last] = runOf(t, time)
  return last - first + 1
}

/** Every key of `t` as a value, its shape mapped by `shape`. */
function mappedKeys(t: Track, shape: (s: OutlineShape) => OutlineShape): OutlineKey[] {
  const keys: OutlineKey[] = []
  for (let k = 0; k < t.keyTimeUs.length; k++) {
    const key = keyOf(t, k)
    keys.push({ ...key, shape: shape(key.shape) })
  }
  return keys
}

/** Every key replaced by `keys` in one step (a kind may change: all keys go). */
function replaceKeys(t: Track, keys: readonly OutlineKey[]): TrackStep {
  const remove: (number | null)[] = []
  for (let k = 0; k < t.keyTimeUs.length; k++) remove.push(Number.isNaN(t.keyTimeUs[k]) ? null : t.keyTimeUs[k])
  return { keys: { remove, put: keys } }
}

/** The change an edit makes on `t`, or null when it changes nothing. */
export function changeOf(t: Track, edit: TrackEdit): TrackChange | null {
  switch (edit.kind) {
    case 'shape':
    case 'change-keyframe':
      return setShapeAt(t, edit.timeUs, edit.shape)
    case 'keyframe':
      if (edit.shape === null) return addKey(t, edit.timeUs)
      return isStill(t) ? [{ keys: { remove: [null], put: [{ ...keyOf(t, 0), timeUs: edit.timeUs, shape: edit.shape, source: SOURCE_DRAWN }] } }] : setShapeAt(t, edit.timeUs, edit.shape)
    case 'remove-keyframe':
      return removeKey(t, edit.timeUs)
    case 'move-keyframe':
      return moveKey(t, edit.fromUs, edit.timeUs)
    case 'hold':
      return setHold(t, edit.timeUs, edit.hold)
    case 'hide':
      return hideFrom(t, edit.timeUs)
    case 'show':
      return showFrom(t, edit.timeUs)
    case 'trim': {
      const hidden = trimmedSpans(t.hidden, edit.span, edit.edge, edit.timeUs)
      return hidden === null || sameSpans(hidden, t.hidden) ? null : [{ hidden }]
    }
    case 'add-corner':
    case 'remove-corner': {
      const count = cornerCountAt(t, edit.timeUs)
      const run = isStill(t) ? null : edit.timeUs
      if (edit.kind === 'add-corner') {
        if (!(count > 0 && edit.index >= 0 && edit.index <= count)) return null
        const insert: TrackStep = { corners: { kind: 'insert', run, index: edit.index, along: edit.along } }
        return edit.shape ? [insert, ...setShapeAt(applyChange(t, [insert]), edit.timeUs, edit.shape)] : [insert]
      }
      return count > 3 && edit.index >= 0 && edit.index < count ? [{ corners: { kind: 'remove', run, index: edit.index } }] : null
    }
    case 'kind':
      return t.kind === edit.to ? null : [replaceKeys(t, mappedKeys(t, shape => asKind(shape, edit.to)))]
    case 'outline':
      return edit.keys.length === 0 ? null : [replaceKeys(t, edit.keys), { hidden: edit.hidden }]
  }
}

/** The outline after `change`, step by step: new arrays for what it changes, the rest shared. Puts of another shape kind than the outline keeps throw. */
export function applyChange(t: Track, change: TrackChange): Track {
  let out = t
  for (const step of change) out = applyStep(out, step)
  return out
}

function applyStep(t: Track, step: TrackStep): Track {
  if ('keys' in step) return applyKeys(t, step.keys)
  if ('hidden' in step) return { ...t, hidden: Float64Array.from(step.hidden) }
  return applyCorners(t, step.corners)
}

/** Keys `first` on taking these shapes, times and flags kept, the other keys copied as stored. */
function withShapes(t: Track, first: number, shapes: readonly OutlineShape[]): Track {
  const n = t.keyTimeUs.length
  const last = first + shapes.length
  let numbers = t.keyOffsets[n] - t.keyOffsets[0] - (t.keyOffsets[last] - t.keyOffsets[first])
  for (const shape of shapes) numbers += numbersOf(shape)
  const out: Track = { ...t, keyOffsets: new Uint32Array(n + 1), geometry: new Float32Array(numbers) }
  let g = 0
  for (let k = 0; k < n; k++) {
    out.keyOffsets[k] = g
    if (k >= first && k < last) g = writeShape(out.geometry, g, shapes[k - first])
    else {
      out.geometry.set(t.geometry.subarray(t.keyOffsets[k], t.keyOffsets[k + 1]), g)
      g += t.keyOffsets[k + 1] - t.keyOffsets[k]
    }
  }
  out.keyOffsets[n] = g
  return out
}

/** The corners of the run's keys as `edit` says. A key it would leave under three corners, or an index past them, throws. */
function applyCorners(t: Track, edit: CornerEdit): Track {
  if (t.kind !== 'polygon') throw new Error('Only a polygon has corners.')
  const [first, last] = runOf(t, edit.run)
  const shapes: OutlineShape[] = []
  for (let k = first; k <= last; k++) {
    const key = keyShape(t, k)
    if (key.kind !== 'polygon') throw new Error('Only a polygon has corners.')
    const points = key.points
    const n = points.length / 2
    const i = edit.index
    if (edit.kind === 'remove') {
      if (n <= 3 || i < 0 || i >= n) throw new Error('A polygon keeps at least three corners.')
      points.splice(2 * i, 2)
    } else {
      if (i < 0 || i > n) throw new Error('No such corner.')
      const j = k - first
      const a = (i + n - 1) % n
      const b = i % n
      const x = edit.kind === 'insert' ? lerp(points[2 * a], points[2 * b], edit.along) : edit.points[2 * j]
      const y = edit.kind === 'insert' ? lerp(points[2 * a + 1], points[2 * b + 1], edit.along) : edit.points[2 * j + 1]
      points.splice(2 * i, 0, x, y)
    }
    shapes.push({ kind: 'polygon', angle: key.angle, points })
  }
  return withShapes(t, first, shapes)
}

function applyKeys(t: Track, patch: KeyPatch): Track {
  const hidden = t.hidden
  const n = t.keyTimeUs.length
  const gone = new Uint8Array(n)
  let goneCount = 0
  const drop = (time: number | null) => {
    const k = keyNamed(t, time)
    if (k >= 0 && gone[k] === 0) {
      gone[k] = 1
      goneCount++
    }
  }
  for (const time of patch.remove) drop(time)
  for (const key of patch.put) drop(key.timeUs)
  const puts = [...patch.put].sort((a, b) => (a.timeUs ?? -Infinity) - (b.timeUs ?? -Infinity))
  const kept = n - goneCount
  const kind = kept > 0 ? t.kind : (puts[0]?.shape.kind ?? t.kind)
  let numbers = 0
  for (let k = 0; k < n; k++) if (gone[k] === 0) numbers += t.keyOffsets[k + 1] - t.keyOffsets[k]
  for (const key of puts) {
    if (key.shape.kind !== kind) throw new Error('Every key of an outline has the same shape kind.')
    numbers += numbersOf(key.shape)
  }
  const count = kept + puts.length
  const out: Track = {
    kind,
    keyTimeUs: new Float64Array(count),
    keyOffsets: new Uint32Array(count + 1),
    geometry: new Float32Array(numbers),
    flags: new Uint8Array(count),
    source: new Uint8Array(count),
    hidden,
  }
  let k = 0
  let p = 0
  let g = 0
  for (let i = 0; i < count; i++) {
    while (k < n && gone[k] === 1) k++
    const put = puts[p]
    const takePut = put !== undefined && (k >= n || (put.timeUs ?? -Infinity) < t.keyTimeUs[k] || Number.isNaN(t.keyTimeUs[k]))
    out.keyOffsets[i] = g
    if (takePut) {
      out.keyTimeUs[i] = put.timeUs ?? Number.NaN
      out.flags[i] = flagsOf(put)
      out.source[i] = put.source
      g = writeShape(out.geometry, g, put.shape)
      p++
    } else {
      out.keyTimeUs[i] = t.keyTimeUs[k]
      out.flags[i] = t.flags[k]
      out.source[i] = t.source[k]
      const a = t.keyOffsets[k]
      const b = t.keyOffsets[k + 1]
      out.geometry.set(t.geometry.subarray(a, b), g)
      g += b - a
      k++
    }
  }
  out.keyOffsets[count] = g
  return out
}

/** The change that takes `change` back on `t` (as it is before `change`): each step's inverse, last first. */
export function inverseChange(t: Track, change: TrackChange): TrackChange {
  const steps: TrackStep[] = []
  let at = t
  for (const step of change) {
    steps.unshift(inverseStep(at, step))
    at = applyStep(at, step)
  }
  return steps
}

function inverseStep(t: Track, step: TrackStep): TrackStep {
  if ('hidden' in step) return { hidden: Array.from(t.hidden) }
  if ('corners' in step) {
    const edit = step.corners
    if (edit.kind !== 'remove') return { corners: { kind: 'remove', run: edit.run, index: edit.index } }
    const [first, last] = runOf(t, edit.run)
    const points = new Float32Array((last - first + 1) * 2)
    for (let k = first; k <= last; k++) {
      const key = keyShape(t, k)
      if (key.kind !== 'polygon') continue
      points[2 * (k - first)] = key.points[2 * edit.index]
      points[2 * (k - first) + 1] = key.points[2 * edit.index + 1]
    }
    return { corners: { kind: 'restore', run: edit.run, index: edit.index, points } }
  }
  const patch = step.keys
  const old = new Set<number>()
  for (const time of patch.remove) old.add(keyNamed(t, time))
  for (const key of patch.put) old.add(keyNamed(t, key.timeUs))
  old.delete(-1)
  return { keys: { remove: patch.put.map(key => key.timeUs), put: [...old].sort((a, b) => a - b).map(k => keyOf(t, k)) } }
}

const sameKeyTime = (a: number | null, b: number | null): boolean => (a === null || b === null ? a === b : Math.abs(a - b) <= KEY_TOLERANCE_US)

/** `a` then `b` as one change on the same outline: their steps in order, two key steps or two hidden steps in a row made one. */
export function composeChanges(a: TrackChange, b: TrackChange): TrackChange {
  const steps = [...a]
  for (const step of b) {
    const prev = steps[steps.length - 1]
    if (prev && 'keys' in prev && 'keys' in step) steps[steps.length - 1] = { keys: composeKeys(prev.keys, step.keys) }
    else if (prev && 'hidden' in prev && 'hidden' in step) steps[steps.length - 1] = step
    else steps.push(step)
  }
  return steps
}

function composeKeys(a: KeyPatch, b: KeyPatch): KeyPatch {
  const later = [...b.remove, ...b.put.map(k => k.timeUs)]
  return {
    // A's puts replace whatever stood at their times: the old keys there go too.
    remove: [...a.remove, ...a.put.map(k => k.timeUs), ...b.remove],
    put: [...a.put.filter(k => !later.some(time => sameKeyTime(time, k.timeUs))), ...b.put],
  }
}

// ── Checking ────────────────────────────────────────────────────────────────

const finite = (value: number) => Number.isFinite(value)

/**
 * Why an outline breaks the outline rules, or null: keys ascending (further
 * apart than the tolerance), a timeless key only as the single key, a known
 * kind with valid geometry per key, known flags, and hidden spans as
 * ascending disjoint [start, end) pairs.
 */
export function trackProblem(t: Track): string | null {
  const n = t.keyTimeUs.length
  if (n === 0) return 'an outline needs a key'
  if (shapeKindCode(t.kind) < 0) return 'unknown shape kind'
  if (t.keyOffsets.length !== n + 1 || t.flags.length !== n || t.source.length !== n) return 'its key columns differ in length'
  for (let k = 0; k < n; k++) {
    const time = t.keyTimeUs[k]
    if (Number.isNaN(time)) {
      if (n > 1) return 'only the single key of a still outline has no time'
    } else {
      if (!finite(time)) return 'key times must be finite'
      if (k > 0 && !(time - t.keyTimeUs[k - 1] > KEY_TOLERANCE_US)) return 'key times must ascend'
    }
    if ((t.flags[k] & ~FLAG_STEP) !== 0) return 'unknown key flags'
    if (t.source[k] >= OUTLINE_SOURCES.length) return 'unknown key source'
    const a = t.keyOffsets[k]
    const b = t.keyOffsets[k + 1]
    if (!(b >= a && b <= t.geometry.length)) return 'its geometry offsets are out of range'
    const length = b - a
    for (let i = a; i < b; i++) if (!finite(t.geometry[i])) return 'shape numbers must be finite'
    const g = t.geometry
    if (t.kind === 'polygon') {
      if (length < 7 || length % 2 !== 1) return 'a polygon needs an angle and at least three corners'
      if (k > 0 && (t.flags[k - 1] & FLAG_STEP) === INTERPOLATION_LINEAR && cornersOf(length) !== cornersOf(a - t.keyOffsets[k - 1])) {
        return 'the corner count changes only after a held keyframe'
      }
    } else {
      if (length !== FRAME_KEY_LENGTH) return `a ${t.kind} key holds ${FRAME_KEY_LENGTH} numbers`
      if (t.kind === 'box' && !(g[a + 1] < g[a + 3] && g[a + 2] < g[a + 4])) return 'a box needs some width and height'
      if (t.kind === 'ellipse' && !(g[a + 1] <= g[a + 3] && g[a + 2] <= g[a + 4])) return 'ellipse width and height must not be negative'
    }
  }
  const { hidden } = t
  if (hidden.length % 2 !== 0) return 'hidden spans must be [start, end) pairs'
  for (let i = 0; i < hidden.length; i += 2) {
    if (!finite(hidden[i]) || !finite(hidden[i + 1]) || !(hidden[i] < hidden[i + 1])) return 'each hidden span must end after it starts'
    if (i > 0 && hidden[i] < hidden[i - 1]) return 'hidden spans must be ascending and disjoint'
  }
  return null
}

/** Why a change cannot apply to `t`, or null: what it makes must keep the outline rules. */
export function changeProblem(t: Track, change: TrackChange): string | null {
  try {
    return trackProblem(applyChange(t, change))
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}
