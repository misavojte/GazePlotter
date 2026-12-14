import { classify, Runs } from './events'
import { type IvtGaze, selectEyes } from './eyes'
import { fillGaps } from './gapFill'
import { smooth } from './noise'
import type { SampleEyes } from '$lib/data/evidence/types'
import { BREAK_US, type GazeEye, type GazeInput } from '../gaze'
import type { IvtParams, IvtResult } from './types'
import { velocities, windowSamples } from './velocity'
import { eyeRefusal, ivtRefusalText, rateRefusal, type IvtRefusal } from './refusals'

/**
 * The algorithm version: raised whenever a change can move any interval, so
 * rows made by another version are known as such.
 */
export const IVT_VERSION = 1

/**
 * Tobii Pro Lab's built-in I-VT filters (Pro Lab manual, Appendix C2.9; the
 * same values are stored in a Pro Lab project's transform cache). Fixation:
 * average eye, no gap fill-in, moving median of 3, 20 ms velocity window,
 * 30 deg/s, merge within 75 ms and 0.5 deg, discard below 60 ms. Attention:
 * the same at 100 deg/s. Olsen's paper defaults gap fill-in to 75 ms
 * (3.1.1.4); Pro Lab turns it off.
 */
export const IVT_PRESETS = {
  fixation: {
    eye: 'average',
    gapFillMaxUs: null,
    noise: { kind: 'median', samples: 3 },
    windowUs: 20_000,
    thresholdDegPerS: 30,
    merge: { maxTimeUs: 75_000, maxAngleDeg: 0.5 },
    minFixationUs: 60_000,
  },
  attention: {
    eye: 'average',
    gapFillMaxUs: null,
    noise: { kind: 'median', samples: 3 },
    windowUs: 20_000,
    thresholdDegPerS: 100,
    merge: { maxTimeUs: 75_000, maxAngleDeg: 0.5 },
    minFixationUs: 60_000,
  },
} as const satisfies Record<string, IvtParams>

/**
 * Why I-VT cannot classify a recording with these parameters, or null: a
 * window under 3 samples at its rate (refused, never stretched: a tracker
 * too slow for the window has no velocity at the scale the threshold was
 * chosen for), or an eye selection its eyes cannot serve.
 */
export function ivtRefusal(params: IvtParams, nominalHz: number, eyes: SampleEyes): IvtRefusal | null {
  return rateRefusal(params.windowUs, nominalHz) ?? eyeRefusal(params.eye, eyes)
}

/**
 * The working arrays of the classifier, kept across recordings and grown to
 * the longest: one run allocates its results only. Per sample: 41 bytes after
 * eye selection, 32 after noise reduction, 8 of velocity, and 40 more with
 * gap fill-in, against 56 of a both-eye samples entry. Not shared between
 * runs at the same time.
 */
export class IvtBuffers {
  private size = 0
  private filledLeft: GazeEye = emptyEye()
  private filledRight: GazeEye = emptyEye()
  /** After eye selection, and after noise reduction. */
  private selected: IvtGaze = gazeArrays(0, new Uint8Array(0))
  private smoothed: IvtGaze = gazeArrays(0, new Uint8Array(0))
  private velocity = new Float64Array(0)
  readonly runs = new Runs()

  /** Views of `n` samples, the arrays grown when shorter. */
  take(n: number, gapFill: boolean) {
    if (n > this.size) {
      this.size = n
      // Noise reduction keeps validity: one array serves both.
      const valid = new Uint8Array(n)
      this.selected = gazeArrays(n, valid)
      this.smoothed = gazeArrays(n, valid)
      this.velocity = new Float64Array(n)
      this.filledLeft = emptyEye()
      this.filledRight = emptyEye()
    }
    if (gapFill && this.filledLeft.x.length < this.size) {
      this.filledLeft = emptyEye(this.size)
      this.filledRight = emptyEye(this.size)
    }
    this.selected.n = n
    this.smoothed.n = n
    return {
      left: this.filledLeft,
      right: this.filledRight,
      selected: this.selected,
      smoothed: this.smoothed,
      velocity: this.velocity,
    }
  }
}

function emptyEye(n = 0): GazeEye {
  return { x: new Float32Array(n), y: new Float32Array(n), ox: new Float32Array(n), oy: new Float32Array(n), oz: new Float32Array(n) }
}

function gazeArrays(n: number, valid: Uint8Array): IvtGaze {
  return { n, x: new Float32Array(n), y: new Float32Array(n), valid, dir: new Float64Array(3 * n) }
}

/**
 * GazePlotter's I-VT fixation classifier (Olsen 2012), the stages applied in
 * the paper's order (3.1): gap fill-in per eye, eye selection, noise
 * reduction, velocity, classification, merge, discard. Throws the refusal
 * when `ivtRefusal` gives one.
 */
export function runIvt(input: GazeInput, params: IvtParams, buffers: IvtBuffers): IvtResult {
  const { gaze, velocity } = ivtVelocity(input, params, buffers)
  return classify(input.timeUs, gaze, velocity, params, 1e6 / input.nominalHz, BREAK_US, buffers.runs)
}

/**
 * The first four stages (gap fill-in, eye selection, noise reduction,
 * velocity): per sample the selected gaze with its validity and the
 * velocity in deg/s (NaN where none). Views into `buffers`, valid until
 * their next use. The library draws a recording's velocity from it.
 */
export function ivtVelocity(input: GazeInput, params: IvtParams, buffers: IvtBuffers): { gaze: IvtGaze; velocity: Float64Array } {
  const { timeUs, nominalHz, display } = input
  const eyes: SampleEyes = input.left && input.right ? 'both' : input.left ? 'left' : 'right'
  if (!input.left && !input.right) throw new Error('I-VT needs the samples of at least one eye.')
  const refusal = ivtRefusal(params, nominalHz, eyes)
  if (refusal) throw new Error(ivtRefusalText(refusal))
  const noise = params.noise
  if (noise && (noise.samples < 3 || noise.samples % 2 === 0)) {
    throw new Error(`The noise reduction window must be an odd number of samples, 3 or more, not ${noise.samples}.`)
  }
  const n = timeUs.length
  const fill = params.gapFillMaxUs
  const work = buffers.take(n, fill !== null)
  let left = input.left
  let right = input.right
  if (fill !== null) {
    if (left) {
      fillGaps(timeUs, n, left, fill, work.left)
      left = work.left
    }
    if (right) {
      fillGaps(timeUs, n, right, fill, work.right)
      right = work.right
    }
  }
  selectEyes(left, right, params.eye, display, work.selected)
  let gaze = work.selected
  if (noise) {
    const to = work.smoothed
    smooth(noise.kind, gaze.x, to.x, 1, n, gaze.valid, timeUs, BREAK_US, noise.samples)
    smooth(noise.kind, gaze.y, to.y, 1, n, gaze.valid, timeUs, BREAK_US, noise.samples)
    smooth(noise.kind, gaze.dir, to.dir, 3, n, gaze.valid, timeUs, BREAK_US, noise.samples)
    gaze = to
  }
  velocities(timeUs, gaze, windowSamples(params.windowUs, nominalHz), BREAK_US, work.velocity)
  return { gaze, velocity: work.velocity }
}
