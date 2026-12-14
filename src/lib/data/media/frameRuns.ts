/**
 * A video file's frame times as runs, µs from its first frame: frame `i` of
 * run `r` shows at `startUs[r] + i * stepUs[r]`, `count[r]` frames a run. A
 * constant-rate video is one run; each dropped frame starts a new one. A run
 * of one frame has step 0 (none is known). The times are the file's own: a
 * property of the media file, set when it is attached.
 */
export interface FrameRuns {
  startUs: Float64Array
  stepUs: Float64Array
  count: Uint32Array
}

/** Steps longer than this are no frame rate: a frame after such a stall starts a run. */
const MAX_STEP_US = 60e6

/** The convex polygon `poly` (flat s, d pairs) cut by the half-plane `a * s + b * d <= c`. */
function clip(poly: number[], a: number, b: number, c: number): number[] {
  const out: number[] = []
  const n = poly.length / 2
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const s1 = poly[2 * i]
    const d1 = poly[2 * i + 1]
    const s2 = poly[2 * j]
    const d2 = poly[2 * j + 1]
    const v1 = a * s1 + b * d1 - c
    const v2 = a * s2 + b * d2 - c
    if (v1 <= 0) out.push(s1, d1)
    if ((v1 < 0 && v2 > 0) || (v1 > 0 && v2 < 0)) {
      const f = v1 / (v1 - v2)
      out.push(s1 + f * (s2 - s1), d1 + f * (d2 - d1))
    }
  }
  return out
}

/**
 * The runs of a video's frame times, fitted greedily: a run goes on while one
 * start and one step put every frame of it within `toleranceUs` of
 * `start + i * step` (half the container's time resolution: a 24 fps video
 * stored in ms as 41 and 42 ms steps is one run). The start and step kept
 * are the middle of all that fit. `timeUs` is in presentation order from the
 * first frame; a frame `shows` marks as repeating an earlier picture
 * (`shows[i] !== i`), or at a time not after the one before, brings no new
 * picture and is left out, so the picture before it runs on.
 */
export function fitFrameRuns(timeUs: ArrayLike<number>, shows: ArrayLike<number> | null, toleranceUs: number): FrameRuns {
  const tol = Math.max(toleranceUs, 0.5)
  const starts: number[] = []
  const steps: number[] = []
  const counts: number[] = []
  let t0 = Number.NaN
  let last = Number.NEGATIVE_INFINITY
  let k = 0
  let poly: number[] = []
  const close = () => {
    if (k === 0) return
    let s = 0
    let d = 0
    const n = poly.length / 2
    for (let i = 0; i < n; i++) {
      s += poly[2 * i]
      d += poly[2 * i + 1]
    }
    starts.push(t0 + s / n)
    steps.push(k > 1 ? d / n : 0)
    counts.push(k)
  }
  const open = (t: number) => {
    t0 = t
    k = 1
    // The start within the tolerance of the first frame, the step anything up to a stall.
    poly = [-tol, 0, tol, 0, tol, MAX_STEP_US, -tol, MAX_STEP_US]
  }
  for (let i = 0; i < timeUs.length; i++) {
    const t = timeUs[i]
    if ((shows && shows[i] !== i) || !(t > last)) continue
    last = t
    if (k === 0) {
      open(t)
      continue
    }
    // start + k * step within the tolerance of t, on the run's own clock.
    const at = t - t0
    const cut = clip(clip(poly, 1, k, at + tol), -1, -k, -(at - tol))
    if (cut.length > 0) {
      poly = cut
      k++
    } else {
      close()
      open(t)
    }
  }
  close()
  return { startUs: Float64Array.from(starts), stepUs: Float64Array.from(steps), count: Uint32Array.from(counts) }
}

/** The nominal frame time of fitted runs: the step of the run with the most frames; NaN without one. */
export function nominalStepUs(runs: FrameRuns): number {
  let best = -1
  for (let r = 0; r < runs.count.length; r++) if (runs.stepUs[r] > 0 && (best < 0 || runs.count[r] > runs.count[best])) best = r
  return best < 0 ? Number.NaN : runs.stepUs[best]
}
