import type { IvtGaze } from './eyes'
import { directionAngle } from './velocity'
import { EYES_NOT_FOUND, FIXATION, SACCADE, UNCLASSIFIED, type MovementIntervals } from '../gaze'
import type { IvtFixations, IvtParams, IvtResult } from './types'

/**
 * Olsen 3.1.5, the I-VT classifier, then 3.1.6 merge and 3.1.7 discard, over
 * runs of samples held in typed arrays (sample ranges and kinds).
 *
 * Classes per sample (3.1.5): velocity below the threshold is fixation, the
 * same or higher is saccade; a valid sample without a velocity is
 * unclassified; a sample without valid gaze is eyes not found.
 *
 * Runs of one class become intervals. A boundary between two runs lies
 * halfway between the last sample of one and the first of the next (3.1.5:
 * "the exact point in time between these two samples"), so intervals tile the
 * time line and each lasts one sampling interval longer than its samples
 * span. Before the first sample and after the last the boundary is half the
 * nominal sampling interval away; so it is on both sides of a break (a step
 * longer than `breakUs`), and the time between is eyes not found. Boundaries are whole
 * microseconds, a halfway point rounded down: Pro Lab's are, and a fixation
 * of 18 samples at 300 Hz lasts 60,000 µs there, not 59,999.5, so it survives
 * a 60 ms minimum.
 */
export function classify(
  timeUs: Float64Array,
  gaze: IvtGaze,
  velocity: Float64Array,
  params: IvtParams,
  intervalUs: number,
  breakUs: number,
  runs: Runs
): IvtResult {
  const n = gaze.n
  const halfStep = Math.floor(intervalUs / 2)
  runs.count = 0
  for (let i = 0; i < n; i++) {
    const v = velocity[i]
    const kind = !gaze.valid[i]
      ? EYES_NOT_FOUND
      : Number.isNaN(v)
        ? UNCLASSIFIED
        : v < params.thresholdDegPerS
          ? FIXATION
          : SACCADE
    const broken = i > 0 && timeUs[i] - timeUs[i - 1] > breakUs
    // A break is an empty gap run between its two samples.
    if (broken) runs.push(i, i, EYES_NOT_FOUND)
    if (runs.count > 0 && !broken && runs.kind[runs.count - 1] === kind) runs.end[runs.count - 1] = i + 1
    else runs.push(i, i + 1, kind)
  }
  // The start of a run beginning at sample s, and the end of one ending before sample e.
  const startUs = (s: number) =>
    s === 0 || timeUs[s] - timeUs[s - 1] > breakUs ? timeUs[s] - halfStep : Math.floor((timeUs[s - 1] + timeUs[s]) / 2)
  const endUs = (e: number) =>
    e === n || timeUs[e] - timeUs[e - 1] > breakUs ? timeUs[e - 1] + halfStep : Math.floor((timeUs[e - 1] + timeUs[e]) / 2)

  if (params.merge) merge(runs, gaze, params.merge.maxTimeUs, params.merge.maxAngleDeg, startUs, endUs)
  if (params.minFixationUs !== null) {
    for (let r = 0; r < runs.count; r++) {
      if (runs.kind[r] === FIXATION && endUs(runs.end[r]) - startUs(runs.start[r]) < params.minFixationUs) {
        runs.kind[r] = UNCLASSIFIED
      }
    }
  }
  return result(runs, gaze, startUs, endUs)
}

/**
 * Runs of samples: `[start, end)` sample ranges and their kind, an empty
 * range a break; their times once final. Kept across classifier runs and
 * grown by doubling, never shrunk: runs are a few per hundred samples, so
 * they are not sized by the sample count.
 */
export class Runs {
  count = 0
  start = new Uint32Array(1024)
  end = new Uint32Array(1024)
  kind = new Uint8Array(1024)
  fromUs = new Float64Array(1024)
  toUs = new Float64Array(1024)
  push(start: number, end: number, kind: number) {
    if (this.count === this.start.length) this.grow()
    this.start[this.count] = start
    this.end[this.count] = end
    this.kind[this.count] = kind
    this.count++
  }
  private grow() {
    const size = 2 * this.start.length
    const start = new Uint32Array(size)
    const end = new Uint32Array(size)
    const kind = new Uint8Array(size)
    start.set(this.start)
    end.set(this.end)
    kind.set(this.kind)
    this.start = start
    this.end = end
    this.kind = kind
    // Times are written after the last push.
    this.fromUs = new Float64Array(size)
    this.toUs = new Float64Array(size)
  }
}

/**
 * Olsen 3.1.6, merge adjacent fixations. Each fixation from the classifier is
 * tested against the one before it: they merge when the time from the end of
 * the first to the start of the next is shorter than `maxTimeUs` and the
 * angle between their directions is at most `maxAngleDeg`. A fixation's
 * direction is the mean of its samples' gaze directions. Merged fixations
 * span both and everything between them (saccades, unclassified samples and
 * gaps alike), and chains of merges join into one.
 *
 * The paper does not say whether a merged fixation is tested again as a
 * whole; Pro Lab tests the classifier's fixations pairwise: so 100 % of its
 * fixations agree, testing the growing merged fixation instead 99.4 %. The
 * paper's angle (fixation positions seen from the mean eye position of the
 * two neighbouring samples) is replaced by the angle between directions, as
 * Pro Lab stores a fixation's mean direction and every angle here is one
 * between directions (`selectEyes`). Rewrites `runs` in place.
 */
function merge(
  runs: Runs,
  gaze: IvtGaze,
  maxTimeUs: number,
  maxAngleDeg: number,
  startUs: (s: number) => number,
  endUs: (e: number) => number
) {
  // Direction sums of the previous fixation (slot 0) and this one (slot 1).
  const sums = new Float64Array(6)
  // The output run of the previous fixation, -1 before the first.
  let open = -1
  let w = 0
  for (let r = 0; r < runs.count; r++) {
    const s = runs.start[r]
    const e = runs.end[r]
    const kind = runs.kind[r]
    if (kind === FIXATION) {
      directionSum(gaze.dir, s, e, sums, 1)
      const join =
        open >= 0 && startUs(s) - endUs(runs.end[open]) < maxTimeUs && directionAngle(sums, 0, sums, 1) <= maxAngleDeg
      sums.copyWithin(0, 3, 6)
      if (join) {
        // The open fixation absorbs every run since it, and this one.
        w = open + 1
        runs.end[open] = e
        continue
      }
      open = w
    }
    runs.start[w] = s
    runs.end[w] = e
    runs.kind[w] = kind
    w++
  }
  runs.count = w
}

/** The sum of directions `[s, e)` into slot `slot` of `to`. */
function directionSum(dir: Float64Array, s: number, e: number, to: Float64Array, slot: number) {
  let x = 0
  let y = 0
  let z = 0
  for (let i = s; i < e; i++) {
    x += dir[3 * i]
    y += dir[3 * i + 1]
    z += dir[3 * i + 2]
  }
  to[3 * slot] = x
  to[3 * slot + 1] = y
  to[3 * slot + 2] = z
}

/**
 * Intervals and fixations from the final runs. Neighbouring runs of one kind
 * other than fixation (a discarded fixation next to unclassified samples, a
 * break next to eyes not found) join, as in Pro Lab's output. A fixation's
 * position is the mean of the 2D points of its valid samples after eye
 * selection and noise reduction (3.1.5: "the average of the gaze position
 * data from the samples"), merged fixations included with the samples between
 * their parts: Pro Lab's positions agree within 0.0003 px, and without the
 * noise reduction differ by up to 89 px.
 */
function result(runs: Runs, gaze: IvtGaze, startUs: (s: number) => number, endUs: (e: number) => number): IvtResult {
  // Times first, joins after: a joined run keeps the start of its first part and the end of its last, so a gap
  // of invalid samples next to a break spans the break too.
  const from = runs.fromUs
  const to = runs.toUs
  let w = 0
  for (let r = 0; r < runs.count; r++) {
    const s = runs.start[r]
    const e = runs.end[r]
    // An empty run is a break: from half an interval after its last sample to half before its next.
    const a = s === e ? endUs(s) : startUs(s)
    const b = s === e ? startUs(s) : endUs(e)
    if (w > 0 && runs.kind[w - 1] === runs.kind[r] && runs.kind[r] !== FIXATION) {
      runs.end[w - 1] = e
      to[w - 1] = b
      continue
    }
    runs.start[w] = s
    runs.end[w] = e
    runs.kind[w] = runs.kind[r]
    from[w] = a
    to[w] = b
    w++
  }
  runs.count = w
  const intervals: MovementIntervals = {
    count: w,
    startUs: from.slice(0, w),
    endUs: to.slice(0, w),
    kind: runs.kind.slice(0, w),
  }
  let f = 0
  for (let r = 0; r < w; r++) if (runs.kind[r] === FIXATION) f++
  const fixations: IvtFixations = {
    count: f,
    startUs: new Float64Array(f),
    endUs: new Float64Array(f),
    x: new Float64Array(f),
    y: new Float64Array(f),
    samples: new Uint32Array(f),
  }
  f = 0
  for (let r = 0; r < w; r++) {
    if (runs.kind[r] !== FIXATION) continue
    let sx = 0
    let sy = 0
    let k = 0
    for (let i = runs.start[r]; i < runs.end[r]; i++) {
      if (!gaze.valid[i]) continue
      sx += gaze.x[i]
      sy += gaze.y[i]
      k++
    }
    fixations.startUs[f] = intervals.startUs[r]
    fixations.endUs[f] = intervals.endUs[r]
    fixations.x[f] = sx / k
    fixations.y[f] = sy / k
    fixations.samples[f] = k
    f++
  }
  return { intervals, fixations }
}
