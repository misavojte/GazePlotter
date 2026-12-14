import { INTERPOLATION_LINEAR, cornersOf, type Track } from './types'
import { firstAbove } from '../sorted'

/**
 * Evaluates outline parts at a time and tests points against them.
 *
 * A point is turned into the part's own axes once (u = x cos + y sin,
 * v = y cos - x sin, see {@link turnCos}), then tested by half-open rules so
 * that adjacent shapes never both claim a point:
 * - box: u in [u0, u1), v in [v0, v1);
 * - polygon: crossing number with each edge taken from its lower end, so the
 *   lower end counts and the upper end does not, and a point on an edge
 *   counts only for the polygon lying to its right. Two polygons sharing an
 *   edge compute the same sign for it, so a tiling covers the plane once;
 * - ellipse: strictly inside.
 * Shapes that share an angle and an edge value partition the plane exactly,
 * as stored numbers, since both turn a point by the same cos and sin.
 *
 * State lives in typed arrays sized once per part; nothing is allocated
 * per query. The geometry of a part is evaluated lazily and cached by
 * (key, fraction), so a still or stepped part is evaluated once per key.
 */

const KIND_BOX = 0
const KIND_ELLIPSE = 1
const KIND_POLYGON = 2

const QUARTER = Math.PI / 2
/** An angle within this many quarter turns of a quarter turn is that quarter turn (float32 angles miss pi/2 by about 3e-8 of one). */
const QUARTER_SNAP = 1e-6

/** Relative pad on cull boxes, so rounding in a lerp never escapes them. */
const BOX_PAD = 1e-9

/** The quarter turn (0 to 3) `angle` is, or -1 when it is none. */
function quarterOf(angle: number): number {
  const r = angle / QUARTER
  const k = Math.round(r)
  return Math.abs(r - k) <= QUARTER_SNAP ? ((k % 4) + 4) % 4 : -1
}

/** The cosine of an outline angle: exactly 1, 0 or -1 at a quarter turn, so turned boxes stay exact there. */
export function turnCos(angle: number): number {
  switch (quarterOf(angle)) {
    case 0:
      return 1
    case 1:
    case 3:
      return 0
    case 2:
      return -1
    default:
      return Math.cos(angle)
  }
}

/** The sine of an outline angle, exact at quarter turns like {@link turnCos}. */
export function turnSin(angle: number): number {
  switch (quarterOf(angle)) {
    case 0:
    case 2:
      return 0
    case 1:
      return 1
    case 3:
      return -1
    default:
      return Math.sin(angle)
  }
}

/** Whether `t` lies inside one of the [start, end) pairs. */
export function insideSpans(spans: Float64Array, t: number): boolean {
  let lo = 0
  let hi = spans.length >> 1
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (spans[mid * 2] <= t) lo = mid + 1
    else hi = mid
  }
  return lo > 0 && t < spans[lo * 2 - 1]
}

/** Whether the segment from key `i` to the next interpolates. */
export const segmentIsLinear = (track: Track, i: number): boolean => i + 1 < track.keyTimeUs.length && (track.flags[i] & 1) === INTERPOLATION_LINEAR

/** The centre of the key's numbers in its own axes: (u0 + u1) / 2 and (v0 + v1) / 2 of its box, or of a polygon's corners. Written to out[at], out[at + 1]. */
function frameCentre(g: Float32Array, o: number, q: number, out: Float64Array, at: number): void {
  let u0 = Infinity
  let v0 = Infinity
  let u1 = -Infinity
  let v1 = -Infinity
  for (let j = o + 1; j + 1 < q; j += 2) {
    const u = g[j]
    const v = g[j + 1]
    if (u < u0) u0 = u
    if (u > u1) u1 = u
    if (v < v0) v0 = v
    if (v > v1) v1 = v
  }
  out[at] = (u0 + u1) / 2
  out[at + 1] = (v0 + v1) / 2
}

const centreScratch = new Float64Array(4)

/**
 * The shape of `track` at key `k` and fraction `s` (negative: key `k` as it
 * holds), written to `out` from `base`: its angle, then its numbers in the
 * axes of that angle. Returns how many numbers it wrote. The one
 * interpolation rule (see `Track`): the kernel and every screen read shapes
 * through it. Between keys of different lengths (a corner count changing,
 * which only a step key allows) key `k` holds.
 */
export function evaluateInto(track: Track, k: number, s: number, out: Float64Array, base: number): number {
  const g = track.geometry
  const o = track.keyOffsets[k]
  const q = track.keyOffsets[k + 1]
  const length = q - o
  if (s < 0 || track.keyOffsets[k + 2] - q !== length) {
    for (let i = 0; i < length; i++) out[base + i] = g[o + i]
    return length
  }
  const a0 = g[o]
  const a1 = g[q]
  if (a0 === a1) {
    out[base] = a0
    for (let i = 1; i < length; i++) out[base + i] = g[o + i] + (g[q + i] - g[o + i]) * s
    return length
  }
  // Turning: the frame centres lerp in x, y, the angle lerps, the numbers lerp as offsets from the centres.
  const c = centreScratch
  frameCentre(g, o, q, c, 0)
  frameCentre(g, q, q + length, c, 2)
  const c0 = turnCos(a0)
  const s0 = turnSin(a0)
  const c1 = turnCos(a1)
  const s1 = turnSin(a1)
  const x0 = c[0] * c0 - c[1] * s0
  const y0 = c[0] * s0 + c[1] * c0
  const x1 = c[2] * c1 - c[3] * s1
  const y1 = c[2] * s1 + c[3] * c1
  const angle = a0 + (a1 - a0) * s
  const x = x0 + (x1 - x0) * s
  const y = y0 + (y1 - y0) * s
  const cs = turnCos(angle)
  const sn = turnSin(angle)
  const uc = x * cs + y * sn
  const vc = y * cs - x * sn
  out[base] = angle
  for (let i = 1; i + 1 < length; i += 2) {
    const du = g[o + i] - c[0] + (g[q + i] - c[2] - (g[o + i] - c[0])) * s
    const dv = g[o + i + 1] - c[1] + (g[q + i + 1] - c[3] - (g[o + i + 1] - c[1])) * s
    out[base + i] = uc + du
    out[base + i + 1] = vc + dv
  }
  return length
}

function polygonContains(uv: Float64Array, base: number, vertexCount: number, x: number, y: number): boolean {
  if (vertexCount < 3) return false
  let inside = false
  let px = uv[base + 2 * vertexCount - 2]
  let py = uv[base + 2 * vertexCount - 1]
  for (let i = 0; i < vertexCount; i++) {
    const qx = uv[base + 2 * i]
    const qy = uv[base + 2 * i + 1]
    if (py !== qy) {
      // Canonical direction: from the lower end, so a shared edge gives
      // both polygons the same sign.
      const lower = py < qy
      const ax = lower ? px : qx
      const ay = lower ? py : qy
      const bx = lower ? qx : px
      const by = lower ? qy : py
      if (y >= ay && y < by && (bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0) {
        inside = !inside
      }
    }
    px = qx
    py = qy
  }
  return inside
}

/** Whether (u, v), already in the shape's axes, lies in the shape held at `base` of `local` (its angle first), by the rules above. */
export function containsLocal(kind: number, local: Float64Array, base: number, length: number, u: number, v: number): boolean {
  if (kind === KIND_BOX) return u >= local[base + 1] && u < local[base + 3] && v >= local[base + 2] && v < local[base + 4]
  if (kind === KIND_POLYGON) return polygonContains(local, base + 1, cornersOf(length), u, v)
  const hw = (local[base + 3] - local[base + 1]) / 2
  const hh = (local[base + 4] - local[base + 2]) / 2
  if (!(hw > 0 && hh > 0)) return false
  const du = (u - (local[base + 1] + hw)) / hw
  const dv = (v - (local[base + 2] + hh)) / hh
  return du * du + dv * dv < 1
}

/** The kernel's code of a shape kind. */
export const kindCode = (kind: Track['kind']): number => (kind === 'box' ? KIND_BOX : kind === 'ellipse' ? KIND_ELLIPSE : KIND_POLYGON)

export class PartEvaluator {
  readonly count: number
  private readonly tracks: readonly Track[]
  private readonly kinds: Uint8Array
  /** First key slot of each part in the per-key arrays. */
  private readonly keyBase: Uint32Array
  /** Per key slot: x0, y0, x1, y1 of the shape swept to the next key. */
  private readonly segBounds: Float64Array
  /** Per key slot: 1 when the segment to the next key interpolates. */
  private readonly linear: Uint8Array
  /** Per part: where its evaluated shape starts in `local` (angle, then numbers in its axes). */
  private readonly localBase: Uint32Array
  private readonly localLen: Uint32Array
  private readonly local: Float64Array
  /** Per part: cos and sin of the evaluated angle. */
  private readonly turn: Float64Array
  /** Time of the cached location, NaN when none. */
  private readonly locTime: Float64Array
  private readonly locKey: Int32Array
  /** Lerp fraction of the cached location, -1 when holding a key. */
  private readonly locFrac: Float64Array
  private readonly present: Uint8Array
  private readonly geomKey: Int32Array
  private readonly geomFrac: Float64Array

  constructor(tracks: readonly Track[]) {
    const n = tracks.length
    this.count = n
    this.tracks = tracks
    this.kinds = new Uint8Array(n)
    this.keyBase = new Uint32Array(n)
    this.localBase = new Uint32Array(n)
    this.localLen = new Uint32Array(n)
    let keySlots = 0
    let localNumbers = 0
    for (let p = 0; p < n; p++) {
      const track = tracks[p]
      this.kinds[p] = kindCode(track.kind)
      this.keyBase[p] = keySlots
      keySlots += track.keyTimeUs.length
      this.localBase[p] = localNumbers
      let widest = 0
      const offsets = track.keyOffsets
      for (let i = 0; i + 1 < offsets.length; i++) widest = Math.max(widest, offsets[i + 1] - offsets[i])
      localNumbers += widest
    }
    this.segBounds = new Float64Array(keySlots * 4)
    this.linear = new Uint8Array(keySlots)
    this.local = new Float64Array(localNumbers)
    this.turn = new Float64Array(n * 2)
    this.locTime = new Float64Array(n).fill(NaN)
    this.locKey = new Int32Array(n).fill(-1)
    this.locFrac = new Float64Array(n).fill(-1)
    this.present = new Uint8Array(n)
    this.geomKey = new Int32Array(n).fill(-1)
    this.geomFrac = new Float64Array(n).fill(-1)

    const scratch = new Float64Array(8)
    for (let p = 0; p < n; p++) {
      const track = tracks[p]
      const keys = track.keyTimeUs.length
      for (let i = 0; i < keys; i++) {
        const slot = this.keyBase[p] + i
        const linear = segmentIsLinear(track, i)
        this.linear[slot] = linear ? 1 : 0
        writeSegmentBounds(track, i, linear, this.segBounds, slot * 4, scratch)
      }
    }
  }

  /**
   * Locates part `p` at time `t`: its key, lerp fraction and visibility.
   * Returns whether the part has a key and is visible then. Before the first
   * key the part holds the first key's geometry. Cached by time.
   */
  locate(p: number, t: number): boolean {
    if (this.locTime[p] === t) return this.present[p] === 1
    this.locTime[p] = t
    const track = this.tracks[p]
    const times = track.keyTimeUs
    if (times.length === 0 || insideSpans(track.hidden, t)) {
      this.present[p] = 0
      this.locKey[p] = -1
      return false
    }
    // Before the first key the first key's geometry holds.
    const k = Math.max(0, firstAbove(times, t) - 1)
    this.present[p] = 1
    this.locKey[p] = k
    this.locFrac[p] = t > times[k] && this.linear[this.keyBase[p] + k] === 1 ? (t - times[k]) / (times[k + 1] - times[k]) : -1
    return true
  }

  /** Locates a time-independent part at its only key. */
  locateStill(p: number): boolean {
    const times = this.tracks[p].keyTimeUs
    return times.length > 0 && this.locate(p, times[0])
  }

  /**
   * Whether the point lies in the located part's cull box: the closed box
   * swept between the two keys bracketing the located time. Call after a
   * `locate` that returned true.
   */
  cullContains(p: number, x: number, y: number): boolean {
    const b = (this.keyBase[p] + this.locKey[p]) * 4
    const bounds = this.segBounds
    return x >= bounds[b] && x <= bounds[b + 2] && y >= bounds[b + 1] && y <= bounds[b + 3]
  }

  /** Writes the located part's cull box (x0, y0, x1, y1) into `out`. */
  writeCullBox(p: number, out: Float64Array, offset: number): void {
    const b = (this.keyBase[p] + this.locKey[p]) * 4
    out[offset] = this.segBounds[b]
    out[offset + 1] = this.segBounds[b + 1]
    out[offset + 2] = this.segBounds[b + 2]
    out[offset + 3] = this.segBounds[b + 3]
  }

  /**
   * Whether the point can lie inside part `p` at any time in [tA, tB],
   * by the swept boxes of every key segment in that range. Visibility is
   * not consulted.
   */
  mayContainDuring(p: number, tA: number, tB: number, x: number, y: number): boolean {
    const times = this.tracks[p].keyTimeUs
    if (times.length === 0) return false
    const last = Math.max(0, firstAbove(times, tB) - 1)
    const first = Math.max(0, firstAbove(times, tA) - 1)
    const bounds = this.segBounds
    const base = this.keyBase[p]
    for (let k = first; k <= last; k++) {
      const b = (base + k) * 4
      if (x >= bounds[b] && x <= bounds[b + 2] && y >= bounds[b + 1] && y <= bounds[b + 3]) return true
    }
    return false
  }

  /**
   * Whether the located part contains the point, by the half-open rules.
   * Call after a `locate` that returned true.
   */
  contains(p: number, x: number, y: number): boolean {
    if (this.geomKey[p] !== this.locKey[p] || this.geomFrac[p] !== this.locFrac[p]) this.evaluate(p)
    const c = this.turn[p * 2]
    const s = this.turn[p * 2 + 1]
    let u = x
    let v = y
    if (!(c === 1 && s === 0)) {
      u = x * c + y * s
      v = y * c - x * s
    }
    return containsLocal(this.kinds[p], this.local, this.localBase[p], this.localLen[p], u, v)
  }

  private evaluate(p: number): void {
    const k = this.locKey[p]
    const s = this.locFrac[p]
    const base = this.localBase[p]
    this.localLen[p] = evaluateInto(this.tracks[p], k, s, this.local, base)
    const angle = this.local[base]
    this.turn[p * 2] = turnCos(angle)
    this.turn[p * 2 + 1] = turnSin(angle)
    this.geomKey[p] = k
    this.geomFrac[p] = s
  }
}

/** The largest distance from the key's frame centre to its shape (an ellipse within its larger half axis, a box or polygon at a corner). */
function keyRadius(track: Track, i: number, centre: Float64Array): number {
  const g = track.geometry
  const o = track.keyOffsets[i]
  const q = track.keyOffsets[i + 1]
  frameCentre(g, o, q, centre, 0)
  if (track.kind === 'ellipse') return Math.max(g[o + 3] - g[o + 1], g[o + 4] - g[o + 2]) / 2
  if (track.kind === 'box') return Math.hypot(g[o + 3] - g[o + 1], g[o + 4] - g[o + 2]) / 2
  let r = 0
  for (let j = o + 1; j + 1 < q; j += 2) r = Math.max(r, Math.hypot(g[j] - centre[0], g[j + 1] - centre[1]))
  return r
}

/** The world box of the key's u, v box [u0, u1] x [v0, v1] turned by `angle`, written as x0, y0, x1, y1 to out[at]. */
function turnedBox(angle: number, u0: number, v0: number, u1: number, v1: number, out: Float64Array, at: number): void {
  const c = turnCos(angle)
  const s = turnSin(angle)
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let j = 0; j < 4; j++) {
    const u = j === 1 || j === 2 ? u1 : u0
    const v = j >= 2 ? v1 : v0
    const x = u * c - v * s
    const y = u * s + v * c
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  out[at] = x0
  out[at + 1] = y0
  out[at + 2] = x1
  out[at + 3] = y1
}

/** The u, v box of key `i`'s numbers, written as u0, v0, u1, v1 to out[at]. */
function frameBox(track: Track, i: number, out: Float64Array, at: number): void {
  const g = track.geometry
  const o = track.keyOffsets[i]
  const q = track.keyOffsets[i + 1]
  let u0 = Infinity
  let v0 = Infinity
  let u1 = -Infinity
  let v1 = -Infinity
  for (let j = o + 1; j + 1 < q; j += 2) {
    if (g[j] < u0) u0 = g[j]
    if (g[j] > u1) u1 = g[j]
    if (g[j + 1] < v0) v0 = g[j + 1]
    if (g[j + 1] > v1) v1 = g[j + 1]
  }
  out[at] = u0
  out[at + 1] = v0
  out[at + 2] = u1
  out[at + 3] = v1
}

const radiusScratch = new Float64Array(2)

/**
 * The cull box of key `i`'s segment, as x0, y0, x1, y1 in `bounds` at `out`.
 * Held, the key's own box turned. Lerped at one angle, every number stays in
 * the union of the two keys' u, v boxes, turned. Turning, the shape stays
 * within the larger key radius of the lerped centre, which runs straight
 * between the two centres.
 */
function writeSegmentBounds(track: Track, i: number, linear: boolean, bounds: Float64Array, out: number, scratch: Float64Array): void {
  const g = track.geometry
  const a = track.keyOffsets[i]
  frameBox(track, i, scratch, 0)
  if (!linear || track.keyOffsets[i + 2] - track.keyOffsets[i + 1] !== track.keyOffsets[i + 1] - a) {
    turnedBox(g[a], scratch[0], scratch[1], scratch[2], scratch[3], scratch, 0)
  } else {
    const b = track.keyOffsets[i + 1]
    if (g[a] === g[b]) {
      frameBox(track, i + 1, scratch, 4)
      turnedBox(g[a], Math.min(scratch[0], scratch[4]), Math.min(scratch[1], scratch[5]), Math.max(scratch[2], scratch[6]), Math.max(scratch[3], scratch[7]), scratch, 0)
    } else {
      const c = radiusScratch
      const r0 = keyRadius(track, i, c)
      const x0 = c[0] * turnCos(g[a]) - c[1] * turnSin(g[a])
      const y0 = c[0] * turnSin(g[a]) + c[1] * turnCos(g[a])
      const r1 = keyRadius(track, i + 1, c)
      const x1 = c[0] * turnCos(g[b]) - c[1] * turnSin(g[b])
      const y1 = c[0] * turnSin(g[b]) + c[1] * turnCos(g[b])
      const r = Math.max(r0, r1)
      scratch[0] = Math.min(x0, x1) - r
      scratch[1] = Math.min(y0, y1) - r
      scratch[2] = Math.max(x0, x1) + r
      scratch[3] = Math.max(y0, y1) + r
    }
  }
  bounds[out] = scratch[0] - BOX_PAD * (1 + Math.abs(scratch[0]))
  bounds[out + 1] = scratch[1] - BOX_PAD * (1 + Math.abs(scratch[1]))
  bounds[out + 2] = scratch[2] + BOX_PAD * (1 + Math.abs(scratch[2]))
  bounds[out + 3] = scratch[3] + BOX_PAD * (1 + Math.abs(scratch[3]))
}

/**
 * Reference test of one part at one time: whether it exists, is visible
 * and contains the point. Allocates per call; for tests and single picks,
 * not for loops over units.
 */
export function trackContainsAt(track: Track, timeUs: number, x: number, y: number): boolean {
  const evaluator = new PartEvaluator([track])
  return evaluator.locate(0, timeUs) && evaluator.contains(0, x, y)
}
