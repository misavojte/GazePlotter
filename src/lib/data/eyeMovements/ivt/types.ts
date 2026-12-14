/**
 * Inputs, parameters and results of GazePlotter's I-VT fixation classifier,
 * after Olsen A. (2012), "The Tobii I-VT Fixation Filter: Algorithm
 * description", Tobii Technology (sections cited as "Olsen 3.1.x").
 *
 * Everything is typed arrays over samples or intervals: no object per sample.
 */

import type { MovementIntervals } from '../gaze'

/** Olsen 3.1.2: which eye's data the classification uses. */
export type IvtEyeSelection = 'left' | 'right' | 'average' | 'strictAverage'

/** The parameters of one run. Every optional stage is null when off. */
export interface IvtParams {
  /** Olsen 3.1.2. */
  eye: IvtEyeSelection
  /** Olsen 3.1.1: longest gap filled by linear interpolation, µs. */
  gapFillMaxUs: number | null
  /** Olsen 3.1.3: moving median or mean over `samples` samples (odd, at least 3). */
  noise: { kind: 'median' | 'mean'; samples: number } | null
  /** Olsen 3.1.4: velocity window, µs. */
  windowUs: number
  /** Olsen 3.1.5: velocity threshold, degrees per second; below it a sample is fixation. */
  thresholdDegPerS: number
  /** Olsen 3.1.6: merge adjacent fixations less than `maxTimeUs` and at most `maxAngleDeg` apart. */
  merge: { maxTimeUs: number; maxAngleDeg: number } | null
  /** Olsen 3.1.7: shortest fixation kept, µs; shorter ones become unclassified. */
  minFixationUs: number | null
}

export interface IvtFixations {
  count: number
  startUs: Float64Array
  endUs: Float64Array
  /** Mean of the fixation's valid samples after eye selection and noise reduction, px. */
  x: Float64Array
  y: Float64Array
  /** Samples averaged into the position. */
  samples: Uint32Array
}

export interface IvtResult {
  intervals: MovementIntervals
  fixations: IvtFixations
}
