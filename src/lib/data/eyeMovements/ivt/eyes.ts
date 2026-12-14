import type { SampleDisplay } from '$lib/data/evidence/types'
import type { GazeEye } from '../gaze'
import { eyeValid } from '../gaze'
import type { IvtEyeSelection } from './types'

/**
 * One gaze stream after eye selection, its first `n` samples used: the 2D
 * point for positions and the gaze direction (3n, x y z interleaved) for
 * every angle. Views into `IvtBuffers`, valid until the next run. The point
 * is Float32, as stored; the direction Float64, so that every velocity and
 * merge angle rounds only once, from the tracker's own floats.
 */
export interface IvtGaze {
  n: number
  x: Float32Array
  y: Float32Array
  valid: Uint8Array
  /** Unit gaze direction per valid sample (no longer exactly unit after noise reduction); 0 where invalid. */
  dir: Float64Array
}

/**
 * Olsen 3.1.2, eye selection: two eyes into one stream, written into `out`.
 *
 * - `left`, `right` (3.1.2.1): that eye's samples only.
 * - `average` (3.1.2.2): both eyes when both are valid, else the one valid eye.
 * - `strictAverage` (3.1.2.3): both eyes; a sample with one valid eye is invalid.
 *
 * Positions: the mean of the two 2D points, or the one valid eye's point.
 *
 * Angles use gaze directions: each eye's runs from its gaze origin to its
 * gaze point, the 2D point placed on the display plane in mm. Two eyes
 * combine as the normalised sum of their unit directions. In `average`, a
 * sample with one valid eye still has two: the missing eye's gaze point and
 * gaze origin are the valid eye's, shifted by the right-minus-left
 * differences of the last sample with both eyes (none before the first such
 * sample: the valid eye alone). Without this, every switch between two eyes
 * and one jumps by the angle between the eyes and reads as a saccade.
 *
 * Evidence, 13 recordings of a Pro Lab project against Pro Lab's cached
 * output: these directions reproduce Pro Lab's saccade peak velocities to
 * 1e-6 deg/s and its fixation directions to 3e-6 deg (median). The paper's
 * own angle (two gaze points seen from the middle sample's eye position,
 * 3.1.4, Figure 11) reads about 1 % higher; the mean of the two gaze points
 * and origins about 0.25 % higher; without the missing-eye estimate 6.4 % of
 * fixations differ; shifting the 2D position as well moves fixations by up
 * to 700 px, so Pro Lab does not. Pro Lab's own 3D gaze point is the display
 * plane at the 2D point (p99 0.0001 mm), so it is not stored.
 *
 * The paper's calibration exception (one eye calibrated, so every sample is
 * that eye's) is the tracker's: validity per eye arrives already settled.
 */
export function selectEyes(
  left: GazeEye | null,
  right: GazeEye | null,
  mode: IvtEyeSelection,
  display: SampleDisplay,
  out: IvtGaze
): void {
  const { n, x, y, valid, dir } = out
  const leftAt = rays(left, display)
  const rightAt = rays(right, display)
  // Gaze point (0..2) and origin (3..5) of the left eye, of the right eye, and the last right-minus-left offset.
  const a = new Float64Array(6)
  const b = new Float64Array(6)
  const offset = new Float64Array(6)
  let hasOffset = false
  for (let i = 0; i < n; i++) {
    const k = 3 * i
    dir[k] = dir[k + 1] = dir[k + 2] = 0
    const l = mode !== 'right' && left !== null && eyeValid(left, i)
    const r = mode !== 'left' && right !== null && eyeValid(right, i)
    if (mode === 'strictAverage' ? !(l && r) : !(l || r)) {
      valid[i] = 0
      x[i] = y[i] = NaN
      continue
    }
    valid[i] = 1
    if (l && r && left && right) {
      x[i] = (left.x[i] + right.x[i]) / 2
      y[i] = (left.y[i] + right.y[i]) / 2
      leftAt(i, a)
      rightAt(i, b)
      for (let c = 0; c < 6; c++) offset[c] = b[c] - a[c]
      hasOffset = true
    } else {
      const one = l ? left : right
      if (!one) continue
      x[i] = one.x[i]
      y[i] = one.y[i]
      ;(l ? leftAt : rightAt)(i, a)
      if (mode !== 'average' || !hasOffset) {
        addUnit(dir, k, a)
        continue
      }
      const sign = l ? 1 : -1
      for (let c = 0; c < 6; c++) b[c] = a[c] + sign * offset[c]
    }
    addUnit(dir, k, a)
    addUnit(dir, k, b)
    const len = Math.hypot(dir[k], dir[k + 1], dir[k + 2])
    dir[k] /= len
    dir[k + 1] /= len
    dir[k + 2] /= len
  }
}

/** A reader of one eye's gaze point (0..2, on the display plane) and gaze origin (3..5) at a sample, mm. */
type Rays = (i: number, to: Float64Array) => void

function rays(eye: GazeEye | null, display: SampleDisplay): Rays {
  if (!eye) return () => {}
  const c = display.corners
  const ux = (c[3] - c[0]) / display.widthPx
  const uy = (c[4] - c[1]) / display.widthPx
  const uz = (c[5] - c[2]) / display.widthPx
  const vx = (c[6] - c[0]) / display.heightPx
  const vy = (c[7] - c[1]) / display.heightPx
  const vz = (c[8] - c[2]) / display.heightPx
  const { x, y, ox, oy, oz } = eye
  return (i, to) => {
    const px = x[i]
    const py = y[i]
    to[0] = c[0] + px * ux + py * vx
    to[1] = c[1] + px * uy + py * vy
    to[2] = c[2] + px * uz + py * vz
    to[3] = ox[i]
    to[4] = oy[i]
    to[5] = oz[i]
  }
}

/** Adds the unit vector from origin to point of `ray` to `dir` at `k`. */
function addUnit(dir: Float64Array, k: number, ray: Float64Array) {
  const dx = ray[0] - ray[3]
  const dy = ray[1] - ray[4]
  const dz = ray[2] - ray[5]
  const len = Math.hypot(dx, dy, dz)
  dir[k] += dx / len
  dir[k + 1] += dy / len
  dir[k + 2] += dz / len
}
