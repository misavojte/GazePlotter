import { MEASURED, USABLE, type I2mcStream } from './streams'

/** Scratch of the interpolation, grown to the longest gap met, never per sample. */
export class InterpolationWork {
  anchors = new Int32Array(64)
  t = new Float64Array(64)
  v = new Float64Array(64)
  slope = new Float64Array(64)
  /** Medians of the edge samples. */
  edge = new Float64Array(16)

  fit(anchors: number, edge: number) {
    if (anchors > this.anchors.length) {
      const size = Math.max(anchors, 2 * this.anchors.length)
      this.anchors = new Int32Array(size)
      this.t = new Float64Array(size)
      this.v = new Float64Array(size)
      this.slope = new Float64Array(size)
    }
    if (edge > this.edge.length) this.edge = new Float64Array(edge)
  }
}

/**
 * Hessels "Interpolation", with the reference's rules (`find_interp_wins`,
 * `windowed_interpolate`): fills runs of missing samples of one signal with
 * Steffen interpolation of its gaze points, in place, and marks them
 * `USABLE` (not `MEASURED`: fixation positions and precision use measured
 * samples only, as in the reference).
 *
 * A gap is filled when
 * - it spans at most `maxGapUs` in samples: the time from the last measured
 *   sample before it to the first after it, in nominal intervals rounded to
 *   the nearest (so timestamp jitter does not count), less one, is at most
 *   `maxGapUs` in nominal intervals rounded (the reference's
 *   `round(windowtimeInterp / (1 / freq))`: 30 samples at 300 Hz for 100 ms);
 * - `edge` measured samples lie on either side (Hessels: "valid data had to
 *   be available for at least two samples at each end"). Gaps separated by
 *   fewer measured samples join into one, the samples between them anchoring
 *   the curve, as in the reference. The reference also leaves a gap starting
 *   at sample `edge` unfilled (`miss_start < edge+1`); this fills it, having
 *   its two samples;
 * - across each missing run, the median gaze point of the `edge` samples
 *   before it and of the `edge` after it lie at most `maxDisplacementPx`
 *   apart (the reference's `maxdisp`).
 *
 * Steffen (1990) interpolation is a cubic Hermite curve whose slopes keep it
 * monotonic between anchors, so a filled gap never overshoots its edges. Its
 * abscissa is the sample time; the reference uses the sample index, the same
 * for evenly spaced samples.
 */
export function interpolate(
  timeUs: Float64Array,
  n: number,
  s: I2mcStream,
  maxGapUs: number,
  edge: number,
  maxDisplacementPx: number,
  intervalUs: number,
  work: InterpolationWork
): void {
  const { state } = s
  const measured = (i: number) => (state[i] & MEASURED) !== 0
  let a = 0
  while (a < n) {
    if (measured(a)) {
      a++
      continue
    }
    let e = a
    while (e + 1 < n && !measured(e + 1)) e++
    // Join the next gap while fewer than `edge` measured samples separate them.
    for (;;) {
      let r = e + 1
      while (r < n && measured(r) && r - (e + 1) < edge) r++
      if (r >= n || measured(r)) break
      e = r
      while (e + 1 < n && !measured(e + 1)) e++
    }
    if (
      a >= edge &&
      e + edge < n &&
      Math.round((timeUs[e + 1] - timeUs[a - 1]) / intervalUs) - 1 <= Math.round(maxGapUs / intervalUs) &&
      displacementsWithin(s, a, e, n, edge, maxDisplacementPx, work)
    ) {
      fill(timeUs, s, a, e, edge, work)
    }
    a = e + 1
  }
}

/** Whether every missing run in `[a, e]` keeps its edges' median gaze points within `maxPx`. */
function displacementsWithin(s: I2mcStream, a: number, e: number, n: number, edge: number, maxPx: number, work: InterpolationWork): boolean {
  work.fit(0, edge)
  const { state, x, y } = s
  let on = a
  while (on <= e) {
    if (state[on] & MEASURED) {
      on++
      continue
    }
    let off = on
    while (off + 1 <= e && !(state[off + 1] & MEASURED)) off++
    const dx = edgeMedian(x, state, on - edge, on - 1, work.edge) - edgeMedian(x, state, off + 1, Math.min(off + edge, n - 1), work.edge)
    const dy = edgeMedian(y, state, on - edge, on - 1, work.edge) - edgeMedian(y, state, off + 1, Math.min(off + edge, n - 1), work.edge)
    // A missing median (no measured edge sample) compares false, as NaN does in the reference.
    if (Math.hypot(dx, dy) > maxPx) return false
    on = off + 1
  }
  return true
}

/** The median of the measured values in `[from, to]`, NaN when none. */
function edgeMedian(v: Float32Array, state: Uint8Array, from: number, to: number, scratch: Float64Array): number {
  let k = 0
  for (let i = Math.max(0, from); i <= to; i++) if (state[i] & MEASURED) scratch[k++] = v[i]
  return median(scratch, k)
}

/** The median of the first `k` values of `v`, reordering them; NaN when `k` is 0. */
export function median(v: Float64Array, k: number): number {
  if (k === 0) return NaN
  // Insertion sort: edges hold a few values, fixations are sorted by `sortedMedian`.
  if (k > 32) return sortedMedian(v, k)
  for (let i = 1; i < k; i++) {
    const x = v[i]
    let j = i - 1
    while (j >= 0 && v[j] > x) {
      v[j + 1] = v[j]
      j--
    }
    v[j + 1] = x
  }
  return k % 2 ? v[k >> 1] : (v[(k >> 1) - 1] + v[k >> 1]) / 2
}

function sortedMedian(v: Float64Array, k: number): number {
  const s = v.subarray(0, k).sort()
  return k % 2 ? s[k >> 1] : (s[(k >> 1) - 1] + s[k >> 1]) / 2
}

/** Steffen interpolation of the gaze points of the missing samples in `[a, e]` from the measured ones around and inside. */
function fill(timeUs: Float64Array, s: I2mcStream, a: number, e: number, edge: number, work: InterpolationWork) {
  const { state } = s
  work.fit(e - a + 1 + 2 * edge, 0)
  const { anchors, t, v, slope } = work
  let m = 0
  for (let i = a - edge; i <= e + edge; i++) if (state[i] & MEASURED) anchors[m++] = i
  for (let i = 0; i < m; i++) t[i] = timeUs[anchors[i]]
  for (const column of [s.x, s.y]) {
    for (let i = 0; i < m; i++) v[i] = column[anchors[i]]
    steffenSlopes(t, v, m, slope)
    // Anchors bracket every missing sample; walk them alongside.
    let j = 0
    for (let i = a; i <= e; i++) {
      if (state[i] & MEASURED) continue
      const at = timeUs[i]
      while (t[j + 1] < at) j++
      column[i] = steffenAt(t, v, slope, j, at)
    }
  }
  for (let i = a; i <= e; i++) state[i] |= USABLE
}

/**
 * Steffen M. (1990), "A simple method for monotonic interpolation in one
 * dimension", Astronomy and Astrophysics 239, 443-450: the slope at each of
 * `m` (at least 3) anchors, as the reference's `steffen_interp` sets them.
 */
export function steffenSlopes(x: Float64Array, y: Float64Array, m: number, out: Float64Array): void {
  {
    const h1 = x[1] - x[0]
    const h2 = x[2] - x[1]
    const s1 = (y[1] - y[0]) / h1
    const s2 = (y[2] - y[1]) / h2
    const p1 = s1 * (1 + h1 / (h1 + h2)) - (s2 * h1) / (h1 + h2)
    out[0] = p1 * s1 <= 0 ? 0 : Math.abs(p1) > 2 * Math.abs(s1) ? 2 * s1 : p1
  }
  for (let i = 1; i < m - 1; i++) {
    const hi = x[i + 1] - x[i]
    const him1 = x[i] - x[i - 1]
    const si = (y[i + 1] - y[i]) / hi
    const sim1 = (y[i] - y[i - 1]) / him1
    const pi = (sim1 * hi + si * him1) / (him1 + hi)
    if (sim1 * si <= 0) out[i] = 0
    else if (Math.abs(pi) > 2 * Math.abs(sim1) || Math.abs(pi) > 2 * Math.abs(si)) out[i] = 2 * Math.sign(sim1) * Math.min(Math.abs(sim1), Math.abs(si))
    else out[i] = pi
  }
  {
    const hn1 = x[m - 1] - x[m - 2]
    const hn2 = x[m - 2] - x[m - 3]
    const sn1 = (y[m - 1] - y[m - 2]) / hn1
    const sn2 = (y[m - 2] - y[m - 3]) / hn2
    const pn = sn1 * (1 + hn1 / (hn1 + hn2)) - (sn2 * hn1) / (hn1 + hn2)
    out[m - 1] = pn * sn1 <= 0 ? 0 : Math.abs(pn) > 2 * Math.abs(sn1) ? 2 * sn1 : pn
  }
}

/** The Steffen curve at `at`, between anchors `j` and `j + 1`. */
export function steffenAt(x: Float64Array, y: Float64Array, slope: Float64Array, j: number, at: number): number {
  const h = x[j + 1] - x[j]
  const s = (y[j + 1] - y[j]) / h
  const a = (slope[j] + slope[j + 1] - 2 * s) / h / h
  const b = (3 * s - 2 * slope[j] - slope[j + 1]) / h
  const t = at - x[j]
  return y[j] + t * (slope[j] + t * (b + t * a))
}
