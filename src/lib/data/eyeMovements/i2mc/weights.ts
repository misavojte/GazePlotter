import { filtfilt, type FilterWork, type LowPass } from './filter'
import type { TwoMeans } from './kmeans'
import { USABLE, type I2mcStream } from './streams'

/** The windows of one run in samples, and each down-sampling level. */
export interface WindowPlan {
  /** Samples per window. */
  size: number
  /** Samples per step, 1 or more. */
  step: number
  levels: {
    factor: number
    /** The low-pass before picking every `factor`-th sample, or null. */
    filter: LowPass | null
    /** The first sample picked: picks end on the window's last sample. */
    first: number
    /** Samples picked. */
    count: number
  }[]
}

/** Scratch of one window, allocated once per run. */
export class WindowWork {
  /** The window's gaze points in mm, one channel of `size` values per axis. */
  readonly channels: Float64Array
  readonly filtered: Float64Array
  /** Points to cluster, x y interleaved. */
  readonly points: Float64Array
  readonly labels: Uint8Array

  constructor(
    size: number,
    readonly means: TwoMeans,
    readonly filter: FilterWork
  ) {
    this.channels = new Float64Array(2 * size)
    this.filtered = new Float64Array(size)
    this.points = new Float64Array(2 * size)
    this.labels = new Uint8Array(size)
  }
}

/**
 * Hessels steps 1 to 5 for one signal: per sample the mean clustering weight
 * of every window holding it, into `out` (NaN for a sample no window held).
 *
 * Windows of `plan.size` samples step by `plan.step` through each run of
 * usable samples (measured or interpolated, no step between samples longer
 * than `breakUs`); a run shorter than a window gets none. A run's last window
 * ends on its last sample, so each sample of a long enough run is in one at
 * least (the reference's `two_cluster_weighting` does the same at missing
 * data; at the end of the recording it leaves the very last sample out, this
 * does not).
 *
 * In each window the gaze points, in mm on the display plane (`sx`, `sy`
 * mm per px), are clustered into two means at the full
 * rate and at each down-sampled rate (step 3; the reference low-passes the
 * window first). At each rate, every switch of cluster between consecutive
 * samples weighs 1 / the number of switches at that rate (step 2), given at
 * full rate to the sample before the switch and down-sampled to the
 * `factor` samples from the picked sample before it on; the rates' weights
 * add (step 4). A sample's weight is the mean over the windows holding it
 * (step 5). `sum` and `count` are working arrays of `n`.
 */
export function clusterWeights(
  timeUs: Float64Array,
  n: number,
  s: I2mcStream,
  plan: WindowPlan,
  sx: number,
  sy: number,
  breakUs: number,
  work: WindowWork,
  sum: Float64Array,
  count: Uint16Array,
  out: Float32Array
): void {
  sum.fill(0, 0, n)
  count.fill(0, 0, n)
  const { size, step } = plan
  let a = 0
  while (a < n) {
    if (!(s.state[a] & USABLE)) {
      a++
      continue
    }
    let b = a
    while (b + 1 < n && s.state[b + 1] & USABLE && timeUs[b + 1] - timeUs[b] <= breakUs) b++
    if (b - a + 1 >= size) {
      let i = a
      for (;;) {
        window(s, i, plan, sx, sy, work, sum, count)
        if (i + size - 1 === b) break
        i = Math.min(i + step, b - size + 1)
      }
    }
    a = b + 1
  }
  for (let i = 0; i < n; i++) out[i] = count[i] > 0 ? sum[i] / count[i] : NaN
}

/** One window starting at sample `i`: its weights added to `sum`, its samples counted. */
function window(s: I2mcStream, i: number, plan: WindowPlan, sx: number, sy: number, work: WindowWork, sum: Float64Array, count: Uint16Array) {
  const { size } = plan
  const { channels, filtered, points, labels } = work
  for (let k = 0; k < size; k++) {
    const x = s.x[i + k] * sx
    const y = s.y[i + k] * sy
    channels[k] = x
    channels[size + k] = y
    points[2 * k] = x
    points[2 * k + 1] = y
  }
  work.means.cluster(points, size, labels)
  let switches = 0
  for (let k = 0; k + 1 < size; k++) if (labels[k] !== labels[k + 1]) switches++
  if (switches > 0) {
    const w = 1 / switches
    for (let k = 0; k + 1 < size; k++) if (labels[k] !== labels[k + 1]) sum[i + k] += w
  }
  for (let l = 0; l < plan.levels.length; l++) {
    const { factor, filter, first, count: m } = plan.levels[l]
    for (let c = 0; c < 2; c++) {
      const from = c * size
      if (filter) {
        filtfilt(filter, channels, from, size, filtered, 0, work.filter)
        for (let j = 0; j < m; j++) points[2 * j + c] = filtered[first + j * factor]
      } else {
        for (let j = 0; j < m; j++) points[2 * j + c] = channels[from + first + j * factor]
      }
    }
    work.means.cluster(points, m, labels)
    let levelSwitches = 0
    for (let j = 0; j + 1 < m; j++) if (labels[j] !== labels[j + 1]) levelSwitches++
    if (levelSwitches === 0) continue
    const w = 1 / levelSwitches
    for (let j = 0; j + 1 < m; j++) {
      if (labels[j] === labels[j + 1]) continue
      const at = i + first + j * factor
      for (let o = 0; o < factor; o++) sum[at + o] += w
    }
  }
  for (let k = 0; k < size; k++) count[i + k]++
}
