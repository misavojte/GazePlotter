import { EYES_NOT_FOUND, FIXATION, UNCLASSIFIED, type MovementFixations, type MovementIntervals } from '$lib/data/eyeMovements/gaze'
import { median } from './interpolate'
import { MEASURED, USABLE, type I2mcSignal, type Plane } from './streams'
import type { I2mcParams, I2mcResult } from './types'

/** Sample ranges `[start, end]`, inclusive, grown by doubling: fixations are a few per hundred samples. */
export class Spans {
  count = 0
  start = new Int32Array(256)
  end = new Int32Array(256)
  push(start: number, end: number) {
    if (this.count === this.start.length) {
      const s = new Int32Array(2 * this.count)
      const e = new Int32Array(2 * this.count)
      s.set(this.start)
      e.set(this.end)
      this.start = s
      this.end = e
    }
    this.start[this.count] = start
    this.end[this.count] = end
    this.count++
  }
}

/** Intervals as they are built, grown by doubling. */
export class Tiles {
  count = 0
  from = new Float64Array(256)
  to = new Float64Array(256)
  kind = new Uint8Array(256)
  /** Adds an interval; one of the same non-fixation kind that it continues joins the last. */
  push(kind: number, from: number, to: number) {
    const last = this.count - 1
    if (last >= 0 && kind !== FIXATION && this.kind[last] === kind && this.to[last] === from) {
      this.to[last] = to
      return
    }
    if (this.count === this.from.length) {
      const f = new Float64Array(2 * this.count)
      const t = new Float64Array(2 * this.count)
      const k = new Uint8Array(2 * this.count)
      f.set(this.from)
      t.set(this.to)
      k.set(this.kind)
      this.from = f
      this.to = t
      this.kind = k
    }
    this.from[this.count] = from
    this.to[this.count] = to
    this.kind[this.count] = kind
    this.count++
  }
}

/** Working arrays of fixation labeling, kept across runs: values for medians (one per sample), the spans and intervals. */
export class LabelWork {
  values = new Float64Array(0)
  readonly spans = new Spans()
  readonly tiles = new Tiles()

  take(n: number): void {
    if (n > this.values.length) this.values = new Float64Array(n)
  }
}

/**
 * Hessels "Fixation labeling" and the reference's `get_fixations`, with
 * fixation positions, on the combined weights `w` and the averaged signal `s`.
 *
 * 1. Candidates: runs of samples whose weight is below the cutoff, the mean
 *    weight plus `cutoffSd` sample standard deviations (Hessels: "the mean
 *    clustering weight plus two standard deviations").
 * 2. (The reference, `edgeMad`.) Each candidate's start moves forward, and
 *    its end back, past samples further from the candidate's median gaze
 *    point than `edgeMad` times the median of those distances (mm on the
 *    display), so a fixation does not eat into the saccades around it. A
 *    candidate starting at the first sample keeps its start. A walk stops at
 *    the other edge; the reference's is unbounded.
 * 3. Merge (Hessels: "less than 0.7 degrees apart and separated by less than
 *    40 ms"): from the last candidate back, a candidate joins the one before
 *    when the time between them is under `maxTimeUs` and the angle between
 *    their median gaze points, seen from the median eye position of both,
 *    under `maxAngleDeg`. The reference compares pixels and the timestamps of
 *    the two facing samples (gap plus one interval); this compares the angle
 *    and the time between the two intervals, as the paper words it. No merge
 *    spans a break.
 * 4. A candidate of interpolated samples only is dropped; one starting or
 *    ending on interpolated samples is cut back to measured ones.
 * 5. Fixations shorter than `minFixationUs` are dropped.
 *
 * Interval edges are I-VT's: halfway between two samples, rounded down to
 * the microsecond, or half a nominal interval out at either end of the stream
 * and at a break. Position: the median gaze point of the measured samples.
 */
export function label(
  timeUs: Float64Array,
  n: number,
  w: Float32Array,
  s: I2mcSignal,
  plane: Plane,
  params: I2mcParams,
  intervalUs: number,
  breakUs: number,
  work: LabelWork
): I2mcResult {
  const halfStep = Math.floor(intervalUs / 2)
  const brokenAfter = (i: number) => i + 1 < n && timeUs[i + 1] - timeUs[i] > breakUs
  const startUs = (i: number) => (i === 0 || brokenAfter(i - 1) ? timeUs[i] - halfStep : Math.floor((timeUs[i - 1] + timeUs[i]) / 2))
  const endUs = (i: number) => (i === n - 1 || brokenAfter(i) ? timeUs[i] + halfStep : Math.floor((timeUs[i] + timeUs[i + 1]) / 2))
  const { values } = work
  const { sx, sy } = plane

  // 1. Cutoff and candidates.
  let k = 0
  let mean = 0
  let m2 = 0
  for (let i = 0; i < n; i++) {
    const v = w[i]
    if (v !== v) continue
    k++
    const d = v - mean
    mean += d / k
    m2 += d * (v - mean)
  }
  const cutoff = mean + params.cutoffSd * Math.sqrt(m2 / (k - 1))
  const spans = work.spans
  spans.count = 0
  for (let i = 0; i < n; i++) {
    if (!(w[i] < cutoff)) continue
    let e = i
    while (e + 1 < n && w[e + 1] < cutoff && !brokenAfter(e)) e++
    spans.push(i, e)
    i = e
  }

  // 2. Edges.
  if (params.edgeMad !== null) {
    for (let p = 0; p < spans.count; p++) {
      const a = spans.start[p]
      const b = spans.end[p]
      const mx = medianOf(s.x, s.state, USABLE, a, b, values)
      const my = medianOf(s.y, s.state, USABLE, a, b, values)
      // A sample without a gaze point is NaN away, which stops a walk as it does in the reference.
      const away = (i: number) => Math.hypot((s.x[i] - mx) * sx, (s.y[i] - my) * sy)
      let m = 0
      for (let i = a; i <= b; i++) {
        const d = away(i)
        if (d === d) values[m++] = d
      }
      const limit = params.edgeMad * median(values, m)
      let i = a
      if (a > 0) while (i < b && away(i) > limit) i++
      let j = b
      while (j > i && away(j) > limit) j--
      spans.start[p] = i
      spans.end[p] = j
    }
  }

  // 3. Merge, from the last back; a merged candidate is marked by a start of -1.
  if (params.merge) {
    const { maxTimeUs, maxAngleDeg } = params.merge
    for (let p = spans.count - 1; p > 0; p--) {
      const a = spans.start[p]
      const b = spans.end[p]
      const pa = spans.start[p - 1]
      const pb = spans.end[p - 1]
      if (startUs(a) - endUs(pb) >= maxTimeUs) continue
      let broken = false
      for (let i = pb; i < a && !broken; i++) broken = brokenAfter(i)
      if (broken) continue
      const angle = plane.angle(
        medianOf(s.x, s.state, USABLE, a, b, values),
        medianOf(s.y, s.state, USABLE, a, b, values),
        medianOf(s.x, s.state, USABLE, pa, pb, values),
        medianOf(s.y, s.state, USABLE, pa, pb, values),
        medianOf(s.ox, s.state, MEASURED, pa, b, values),
        medianOf(s.oy, s.state, MEASURED, pa, b, values),
        medianOf(s.oz, s.state, MEASURED, pa, b, values)
      )
      if (!(angle < maxAngleDeg)) continue
      spans.end[p - 1] = b
      spans.start[p] = -1
    }
  }

  // 4 and 5. Measured edges, minimum duration; compacted in place.
  const measured = (i: number) => (s.state[i] & MEASURED) !== 0
  let f = 0
  for (let p = 0; p < spans.count; p++) {
    let a = spans.start[p]
    let b = spans.end[p]
    if (a < 0) continue
    while (a <= b && !measured(a)) a++
    while (b >= a && !measured(b)) b--
    if (a > b) continue
    if (params.minFixationUs !== null && endUs(b) - startUs(a) < params.minFixationUs) continue
    spans.start[f] = a
    spans.end[f] = b
    f++
  }
  spans.count = f

  const fixations = describe(s, spans, startUs, endUs, work)
  return { intervals: tile(n, s, spans, startUs, endUs, brokenAfter, work.tiles), fixations, cutoff }
}

/** The median of `v` over `[a, b]` where `state` has `bit`, NaN values skipped. */
function medianOf(v: Float32Array, state: Uint8Array, bit: number, a: number, b: number, values: Float64Array): number {
  let m = 0
  for (let i = a; i <= b; i++) if (state[i] & bit && v[i] === v[i]) values[m++] = v[i]
  return median(values, m)
}

function describe(
  s: I2mcSignal,
  spans: Spans,
  startUs: (i: number) => number,
  endUs: (i: number) => number,
  work: LabelWork
): MovementFixations {
  const { values } = work
  const count = spans.count
  const out: MovementFixations = {
    count,
    startUs: new Float64Array(count),
    endUs: new Float64Array(count),
    x: new Float64Array(count),
    y: new Float64Array(count),
  }
  const { state, x, y } = s
  for (let p = 0; p < count; p++) {
    const a = spans.start[p]
    const b = spans.end[p]
    out.startUs[p] = startUs(a)
    out.endUs[p] = endUs(b)
    out.x[p] = medianOf(x, state, MEASURED, a, b, values)
    out.y[p] = medianOf(y, state, MEASURED, a, b, values)
  }
  return out
}

/** The intervals: fixations, and between them unclassified gaze and eyes not found, a break being eyes not found. */
function tile(
  n: number,
  s: I2mcSignal,
  spans: Spans,
  startUs: (i: number) => number,
  endUs: (i: number) => number,
  brokenAfter: (i: number) => boolean,
  tiles: Tiles
): MovementIntervals {
  tiles.count = 0
  const sample = (i: number, kind: number) => {
    if (i > 0 && brokenAfter(i - 1)) tiles.push(EYES_NOT_FOUND, endUs(i - 1), startUs(i))
    tiles.push(kind, startUs(i), endUs(i))
  }
  let i = 0
  for (let p = 0; p <= spans.count; p++) {
    const a = p < spans.count ? spans.start[p] : n
    for (; i < a; i++) sample(i, s.state[i] & MEASURED ? UNCLASSIFIED : EYES_NOT_FOUND)
    if (p === spans.count) break
    if (a > 0 && brokenAfter(a - 1)) tiles.push(EYES_NOT_FOUND, endUs(a - 1), startUs(a))
    tiles.push(FIXATION, startUs(a), endUs(spans.end[p]))
    i = spans.end[p] + 1
  }
  return { count: tiles.count, startUs: tiles.from.slice(0, tiles.count), endUs: tiles.to.slice(0, tiles.count), kind: tiles.kind.slice(0, tiles.count) }
}
