import type { IvtGaze } from './eyes'

/** The fewest samples a velocity window may hold: two give no centre sample. */
export const MIN_WINDOW_SAMPLES = 3

/**
 * Olsen 3.1.4: the velocity window in samples. The window length is divided
 * by the nominal sampling interval and one is added ("there will always be
 * one sample at the beginning of an interval"). The quotient is truncated:
 * the window never spans more than its length (20 ms at 300 Hz: 6 + 1 = 7).
 * Pro Lab converts with the tracker's nominal interval (`NominalSampleGap`,
 * 3333 µs at 300 Hz), not a measured one; so does this.
 */
export function windowSamples(windowUs: number, nominalHz: number): number {
  return Math.floor((windowUs * nominalHz) / 1e6 + 1e-9) + 1
}

/**
 * Olsen 3.1.4, velocity calculator: per sample of the first `gaze.n`, deg/s,
 * NaN where none, written into `out`.
 *
 * The window of `samples` samples holds the sample in its middle (`before`
 * samples before it, the rest after; an even window leans forward). The
 * velocity is the angle between the gaze directions of the window's first and
 * last sample divided by the time between them.
 *
 * Windows lie within one run of valid samples (no invalid sample, no step
 * longer than `breakUs`). A run shorter than the window has no velocity. Near
 * either end of a longer run, where the centred window would leave the run,
 * a sample takes the velocity of the nearest full window inside it. The paper
 * leaves these samples without a velocity ("no velocity calculated for
 * samples within half a Window length duration from a gap", 3.1.4); Pro Lab
 * does not: against its cached output, the nearest full window agrees on
 * every one of 1,077,572 samples, while no velocity there leaves 2.6 % of
 * fixations different, a window clipped to the run 0.8 % and a symmetric
 * shrinking window 1.6 %.
 */
export function velocities(timeUs: Float64Array, gaze: IvtGaze, samples: number, breakUs: number, out: Float64Array): void {
  const { n, dir, valid } = gaze
  out.fill(NaN, 0, n)
  const before = (samples - 1) >> 1
  const after = samples - 1 - before
  let a = 0
  while (a < n) {
    if (!valid[a]) {
      a++
      continue
    }
    let b = a
    while (b + 1 < n && valid[b + 1] && timeUs[b + 1] - timeUs[b] <= breakUs) b++
    if (b - a + 1 >= samples) {
      for (let i = a; i <= b; i++) {
        const middle = Math.min(Math.max(i, a + before), b - after)
        const first = middle - before
        const last = middle + after
        out[i] = directionAngle(dir, first, dir, last) / ((timeUs[last] - timeUs[first]) / 1e6)
      }
    }
    a = b + 1
  }
}

/** The angle in degrees between direction `i` of `a` and direction `j` of `b` (3 values each). */
export function directionAngle(a: Float64Array, i: number, b: Float64Array, j: number): number {
  return angleBetween(a[3 * i], a[3 * i + 1], a[3 * i + 2], b[3 * j], b[3 * j + 1], b[3 * j + 2])
}

/** The angle between two vectors, degrees; atan2 of cross and dot stays exact for tiny angles. */
function angleBetween(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  const cx = ay * bz - az * by
  const cy = az * bx - ax * bz
  const cz = ax * by - ay * bx
  return (Math.atan2(Math.sqrt(cx * cx + cy * cy + cz * cz), ax * bx + ay * by + az * bz) * 180) / Math.PI
}
