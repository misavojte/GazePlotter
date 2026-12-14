/**
 * Parameters and results of GazePlotter's I2MC fixation classifier, after
 * Hessels R.S., Niehorster D.C., Kemner C. and Hooge I.T.C. (2017),
 * "Noise-robust fixation detection in eye movement data: Identification by
 * two-means clustering (I2MC)", Behavior Research Methods 49, 1802-1823
 * ("Hessels" below), and the authors' reference implementation, I2MC_Python
 * 2.2.8 by J. van Leeuwen and D.C. Niehorster (github.com/dcnieho/I2MC_Python;
 * "the reference" below). The reference's package is under the MIT licence;
 * its README and the MATLAB original's (github.com/royhessels/I2MC) put most
 * parts of the algorithm under Creative Commons Attribution 4.0, so the
 * authors and both implementations are credited here and in the methods text.
 *
 * The input is every classifier's (`GazeInput`): per eye the 2D point in px and the eye
 * origin in mm, NaN where the tracker lost the eye, and the display plane.
 * Everything is typed arrays over samples or fixations: no object per sample.
 */

import type { MovementFixations, MovementIntervals } from '$lib/data/eyeMovements/gaze'

/** The parameters of one run. Every optional stage is null when off. */
export interface I2mcParams {
  /**
   * Hessels "Interpolation": runs of missing samples filled by Steffen
   * interpolation when at most `maxGapUs` long, with `edgeSamples` valid
   * samples (2 or more) on either side, and the gaze, the median of those
   * edge samples, moved by at most `maxDisplacement` display widths across
   * the gap (the reference's `maxdisp`).
   */
  interpolation: { maxGapUs: number; edgeSamples: number; maxDisplacement: number } | null
  /** Hessels step 1: the moving window clustered, µs. */
  windowUs: number
  /** Hessels step 5: the window's step, µs; one sample at least, so 0 moves it sample by sample (the reference's `steptime` 0). */
  stepUs: number
  /** Hessels step 3: down-sampling factors, each dividing the nominal rate. */
  downsample: number[]
  /** The reference: Chebyshev type I low-pass of this order before each down-sampling, null for none. */
  chebyshevOrder: number | null
  /** Hessels "Fixation labeling": the cutoff is the mean clustering weight plus this many standard deviations. */
  cutoffSd: number
  /** The reference: fixation starts and ends moved inward past samples further than this many median absolute deviations from the fixation's median. */
  edgeMad: number | null
  /** Hessels: fixations less than `maxTimeUs` apart in time and less than `maxAngleDeg` apart merge. */
  merge: { maxTimeUs: number; maxAngleDeg: number } | null
  /** Hessels: shortest fixation kept, µs. */
  minFixationUs: number | null
}

export interface I2mcResult {
  /** Fixation, unclassified (gaze outside a fixation) and eyes not found, tiling the stream as I-VT's do. */
  intervals: MovementIntervals
  fixations: MovementFixations
  /** The clustering weight below which a sample is a fixation candidate. */
  cutoff: number
}
