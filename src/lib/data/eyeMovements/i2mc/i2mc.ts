import { field } from '$lib/data/fields'
import { BREAK_US, type GazeInput } from '$lib/data/eyeMovements/gaze'
import { sameValue } from '$lib/data/fields'
import { FilterWork, lowPass } from './filter'
import { label, LabelWork } from './fixations'
import { interpolate, InterpolationWork } from './interpolate'
import { TwoMeans } from './kmeans'
import { i2mcRefusalText, rateRefusal, samplesIn, type I2mcRefusal } from './refusals'
import { averageSignal, eyeStream, MEASURED, Plane, signalArrays, streamArrays, type I2mcSignal, type I2mcStream } from './streams'
import type { I2mcParams, I2mcResult } from './types'
import { clusterWeights, WindowWork, type WindowPlan } from './weights'

/** The algorithm version: raised whenever a change can move any interval. */
export const I2MC_VERSION = 1

/**
 * The authors' defaults. Hessels Table 1 (300 Hz): interpolation of gaps up
 * to 100 ms with two samples at each edge, a 200 ms window stepping 20 ms,
 * down-sampling to 150, 60 and 30 Hz (factors 2, 5 and 10), a cutoff 2 SD
 * above the mean weight, merging within 0.7 degrees and 40 ms, fixations of
 * 40 ms or more. The paper leaves three steps unstated, which the authors'
 * implementation adds, with its defaults: the order 8 Chebyshev low-pass
 * before down-sampling, fixation edges moved past samples 3 MADs out, and
 * interpolation only where the gaze moved at most 0.2 * sqrt(2) display
 * widths across the gap. The reference's own defaults differ from the paper
 * in the merge (30 px and 30 ms); the paper's are taken.
 */
export const I2MC_DEFAULTS = {
  interpolation: { maxGapUs: 100_000, edgeSamples: 2, maxDisplacement: 0.2 * Math.SQRT2 },
  windowUs: 200_000,
  stepUs: 20_000,
  downsample: [2, 5, 10],
  chebyshevOrder: 8,
  cutoffSd: 2,
  edgeMad: 3,
  merge: { maxTimeUs: 40_000, maxAngleDeg: 0.7 },
  minFixationUs: 40_000,
} as const satisfies I2mcParams

/**
 * The rate the authors' README splits their suggestions at
 * (github.com/royhessels/I2MC, "How to use", step 4): "For data with
 * sampling frequencies > 120Hz, the defaults should be a good starting
 * point. For 120Hz data, we suggest to start with opt.downsamples set to
 * [2 3 5], and opt.chebyOrder to 7. For data with lower frequencies, we
 * suggest to start with opt.downsampFilter set to 0, opt.downsamples to
 * [2 3], and opt.steptime to 0." Above it the defaults, at it the 120 Hz
 * set, below it the set for lower rates.
 */
export const I2MC_AUTHORS_SPLIT_HZ = 120

/** The authors' suggested values for data at `hz` (`I2MC_AUTHORS_SPLIT_HZ`); every value they do not name stays the default. */
export function i2mcAuthorsAt(hz: number): I2mcParams {
  if (hz > I2MC_AUTHORS_SPLIT_HZ) return I2MC_DEFAULTS
  if (hz === I2MC_AUTHORS_SPLIT_HZ) return { ...I2MC_DEFAULTS, downsample: [2, 3, 5], chebyshevOrder: 7 }
  return { ...I2MC_DEFAULTS, downsample: [2, 3], chebyshevOrder: null, stepUs: 0 }
}

/**
 * The values a recording at `hz` is classified with. The authors' values
 * (`I2MC_DEFAULTS`, as the setting stores them) are the authors' rule over
 * rates, so they resolve to their suggestion for `hz`; at 120 Hz and below
 * the defaults themselves could never run (their order 8 filter needs 25
 * samples in the 200 ms window). Other values apply as they are.
 */
export const i2mcValuesAt = (params: I2mcParams, hz: number): I2mcParams => (sameValue(params, I2MC_DEFAULTS) ? i2mcAuthorsAt(hz) : params)

/** What is wrong with the parameters themselves, or null. */
export function i2mcParamsProblem(p: I2mcParams): string | null {
  const whole = (v: number) => Number.isInteger(v)
  if (p.interpolation) {
    const { maxGapUs, edgeSamples, maxDisplacement } = p.interpolation
    if (!(maxGapUs > 0)) return 'the longest interpolated gap must be above 0'
    if (!whole(edgeSamples) || edgeSamples < 2) return 'interpolation needs 2 or more edge samples'
    if (!(maxDisplacement > 0)) return 'the largest displacement across a gap must be above 0'
  }
  if (!(p.windowUs > 0)) return 'the window must be above 0'
  if (!(p.stepUs >= 0)) return 'the step must be 0 or more'
  if (!p.downsample.every(f => whole(f) && f >= 2)) return 'down-sampling factors must be whole numbers, 2 or more'
  if (p.chebyshevOrder !== null && (!whole(p.chebyshevOrder) || p.chebyshevOrder < 1)) return 'the filter order must be a whole number, 1 or more'
  if (!Number.isFinite(p.cutoffSd)) return 'the cutoff must be a number of standard deviations'
  if (p.edgeMad !== null && !(p.edgeMad > 0)) return 'the edge threshold must be above 0 MADs'
  if (p.merge && (!(p.merge.maxTimeUs > 0) || !(p.merge.maxAngleDeg > 0))) return 'the merge time and angle must be above 0'
  if (p.minFixationUs !== null && !(p.minFixationUs > 0)) return 'the minimum fixation duration must be above 0'
  return null
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number.NaN)
const numOrNull = (v: unknown): number | null => (v === null ? null : num(v))

/**
 * The parameters of an untyped value (a saved workspace), copied field by
 * field so nothing else rides along, or what is wrong with them: a missing
 * number reads as NaN, which `i2mcParamsProblem` refuses.
 */
export function i2mcParamsOf(value: unknown): I2mcParams | { problem: string } {
  const fill = field(value, 'interpolation')
  const merge = field(value, 'merge')
  const downsample = field(value, 'downsample')
  const params: I2mcParams = {
    interpolation:
      fill === null ? null : { maxGapUs: num(field(fill, 'maxGapUs')), edgeSamples: num(field(fill, 'edgeSamples')), maxDisplacement: num(field(fill, 'maxDisplacement')) },
    windowUs: num(field(value, 'windowUs')),
    stepUs: num(field(value, 'stepUs')),
    downsample: Array.isArray(downsample) ? downsample.map(num) : [Number.NaN],
    chebyshevOrder: numOrNull(field(value, 'chebyshevOrder')),
    cutoffSd: num(field(value, 'cutoffSd')),
    edgeMad: numOrNull(field(value, 'edgeMad')),
    merge: merge === null ? null : { maxTimeUs: num(field(merge, 'maxTimeUs')), maxAngleDeg: num(field(merge, 'maxAngleDeg')) },
    minFixationUs: numOrNull(field(value, 'minFixationUs')),
  }
  const problem = i2mcParamsProblem(params)
  return problem ? { problem } : params
}

/** Why I2MC cannot classify a recording at `nominalHz` with these parameters (resolved by `i2mcValuesAt`), or null. */
export function i2mcRefusal(params: I2mcParams, nominalHz: number): I2mcRefusal | null {
  return rateRefusal(i2mcValuesAt(params, nominalHz), nominalHz)
}

/**
 * The working arrays of I2MC, kept across recordings and grown to the
 * longest: one run allocates its results and its per-window scratch only.
 * Per sample: 9 bytes for each eye's signal (point and state), 21 for the
 * averaged one (with the eye position), 8 of weight sums, 2 of window
 * counts, 8 of weights and 8 for medians: 65 bytes, against 56 of a both-eye
 * samples entry. Not shared between runs at the same time.
 */
export class I2mcBuffers {
  size = 0
  left: I2mcStream = streamArrays(0)
  right: I2mcStream = streamArrays(0)
  average: I2mcSignal = signalArrays(0)
  sum = new Float64Array(0)
  count = new Uint16Array(0)
  weights = new Float32Array(0)
  other = new Float32Array(0)
  readonly interpolation = new InterpolationWork()
  readonly filter = new FilterWork()
  readonly label = new LabelWork()

  /** Grows the arrays to `n` samples when shorter. */
  take(n: number): void {
    if (n <= this.size) return
    this.size = n
    this.left = streamArrays(n)
    this.right = streamArrays(n)
    this.average = signalArrays(n)
    this.sum = new Float64Array(n)
    this.count = new Uint16Array(n)
    this.weights = new Float32Array(n)
    this.other = new Float32Array(n)
    this.label.take(n)
  }
}

/**
 * GazePlotter's I2MC fixation classifier (Hessels et al. 2017), the stages
 * in the paper's order: interpolation per eye and of the eyes' average,
 * two-means clustering weights per eye in moving windows at the full and
 * down-sampled rates, the eyes' weights averaged (Hessels: "These two
 * clustering-weight signals were then averaged"; one eye's alone where the
 * other has none), then fixation labeling on the averaged signal. The
 * authors' values resolve to their suggestion for the recording's rate
 * (`i2mcValuesAt`). Throws when the parameters are wrong or `i2mcRefusal`
 * refuses.
 */
export function runI2mc(input: GazeInput, given: I2mcParams, buffers: I2mcBuffers): I2mcResult {
  const problem = i2mcParamsProblem(given)
  if (problem) throw new Error(`I2MC cannot run: ${problem}.`)
  if (!input.left && !input.right) throw new Error('I2MC needs the samples of at least one eye.')
  const { timeUs, nominalHz, display } = input
  const params = i2mcValuesAt(given, nominalHz)
  const refusal = rateRefusal(params, nominalHz)
  if (refusal) throw new Error(i2mcRefusalText(refusal))
  const n = timeUs.length
  buffers.take(n)
  const intervalUs = 1e6 / nominalHz
  const plane = new Plane(display)
  const eyes: I2mcStream[] = []
  if (input.left) {
    eyeStream(input.left, n, buffers.left)
    eyes.push(buffers.left)
  }
  if (input.right) {
    eyeStream(input.right, n, buffers.right)
    eyes.push(buffers.right)
  }
  const signal = buffers.average
  averageSignal(input.left, input.right, n, signal)
  const fill = params.interpolation
  if (fill) {
    const maxPx = fill.maxDisplacement * display.widthPx
    for (const s of [...eyes, signal]) interpolate(timeUs, n, s, fill.maxGapUs, fill.edgeSamples, maxPx, intervalUs, buffers.interpolation)
  }
  const plan = windowPlan(params, nominalHz)
  const work = new WindowWork(plan.size, new TwoMeans(plan.size), buffers.filter)
  const { weights, other, sum, count } = buffers
  clusterWeights(timeUs, n, eyes[0], plan, plane.sx, plane.sy, BREAK_US, work, sum, count, weights)
  if (eyes.length === 2) {
    clusterWeights(timeUs, n, eyes[1], plan, plane.sx, plane.sy, BREAK_US, work, sum, count, other)
    for (let i = 0; i < n; i++) {
      const a = weights[i]
      const b = other[i]
      weights[i] = a !== a ? b : b !== b ? a : (a + b) / 2
    }
  }
  return label(timeUs, n, weights, signal, plane, params, intervalUs, BREAK_US, buffers.label)
}

/** The window, its step and the down-sampling levels in samples at `hz`. */
export function windowPlan(params: I2mcParams, hz: number): WindowPlan {
  const size = samplesIn(params.windowUs, hz)
  return {
    size,
    step: Math.max(1, samplesIn(params.stepUs, hz)),
    levels: params.downsample.map(factor => ({
      factor,
      filter: params.chebyshevOrder === null ? null : lowPass(params.chebyshevOrder, factor),
      // The reference's picks: every factor-th sample counted back from the window's last.
      first: (size - 1) % factor,
      count: Math.floor((size - 1) / factor) + 1,
    })),
  }
}


/**
 * One recording's final clustering weight under `params` (the eyes'
 * weights averaged) and the cutoff below which a sample is a fixation
 * candidate, for drawing; `found` is 1 where an eye was measured. The weight
 * is a view into `buffers` for the time column's length, valid until its
 * next use.
 */
export function i2mcTrace(input: GazeInput, params: I2mcParams, buffers: I2mcBuffers): { weight: Float32Array; found: Uint8Array; cutoff: number } {
  const { cutoff } = runI2mc(input, params, buffers)
  const n = input.timeUs.length
  const found = new Uint8Array(n)
  const { state } = buffers.average
  for (let i = 0; i < n; i++) found[i] = state[i] & MEASURED
  return { weight: buffers.weights.subarray(0, n), found, cutoff }
}
