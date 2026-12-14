import type { SampleDisplay } from '$lib/data/evidence/types'
import { eyeValid, type GazeEye } from '$lib/data/eyeMovements/gaze'

/** A sample the tracker measured. */
export const MEASURED = 1
/** A sample with a gaze point: measured, or filled by interpolation. */
export const USABLE = 2

/**
 * One gaze signal of I2MC (an eye, or the two eyes averaged), its first `n`
 * samples used. Views into `I2mcBuffers`, valid until the next run.
 *
 * The signal is the gaze point on the display, as in the reference: two-means
 * clustering, the fixation edges and the position work on it, in mm on the
 * display plane (`Plane`), so that a fixation is gaze held on one place of
 * the stimulus. Degrees (the merge distance, RMS and BCEA) are angles at the
 * eye between gaze points on that plane, the vertex the fixation's median eye
 * position: each recording's own geometry, never an assumed viewing
 * distance. The vertex is a median, not each sample's eye position, because
 * the tracker's eye position carries noise of its own: on the 13 demo
 * recordings, clustering directions from each sample's eye position left
 * 16 % of fixations with an edge more than a sample from the reference's,
 * against 4 % on the gaze points (the reference against itself with another
 * random start: 1.3 %).
 */
export interface I2mcStream {
  /** Gaze point, px; NaN where not `USABLE` (interpolation fills it). */
  x: Float32Array
  y: Float32Array
  /** `MEASURED` and `USABLE` bits. */
  state: Uint8Array
}

/** The averaged signal also keeps the eye position, mm, NaN where not measured: the vertex of its angles. */
export interface I2mcSignal extends I2mcStream {
  ox: Float32Array
  oy: Float32Array
  oz: Float32Array
}

export function streamArrays(n: number): I2mcStream {
  return { x: new Float32Array(n), y: new Float32Array(n), state: new Uint8Array(n) }
}

export function signalArrays(n: number): I2mcSignal {
  return { ...streamArrays(n), ox: new Float32Array(n), oy: new Float32Array(n), oz: new Float32Array(n) }
}

/** The display plane: px to mm, from its top-left, top-right and bottom-left corners. */
export class Plane {
  readonly c: number[]
  /** mm per px along the display's rows and columns, as vectors. */
  readonly u: [number, number, number]
  readonly v: [number, number, number]
  /** mm per px along each axis: the clustering scale. */
  readonly sx: number
  readonly sy: number

  constructor(display: SampleDisplay) {
    const c = display.corners
    this.c = c
    this.u = [(c[3] - c[0]) / display.widthPx, (c[4] - c[1]) / display.widthPx, (c[5] - c[2]) / display.widthPx]
    this.v = [(c[6] - c[0]) / display.heightPx, (c[7] - c[1]) / display.heightPx, (c[8] - c[2]) / display.heightPx]
    this.sx = Math.hypot(this.u[0], this.u[1], this.u[2])
    this.sy = Math.hypot(this.v[0], this.v[1], this.v[2])
  }

  /**
   * The angle in degrees at (ox, oy, oz) mm between gaze points (ax, ay) and
   * (bx, by) px; atan2 of cross and dot stays exact for tiny angles.
   */
  angle(ax: number, ay: number, bx: number, by: number, ox: number, oy: number, oz: number): number {
    const { c, u, v } = this
    const px = c[0] + ax * u[0] + ay * v[0] - ox
    const py = c[1] + ax * u[1] + ay * v[1] - oy
    const pz = c[2] + ax * u[2] + ay * v[2] - oz
    const qx = c[0] + bx * u[0] + by * v[0] - ox
    const qy = c[1] + bx * u[1] + by * v[1] - oy
    const qz = c[2] + bx * u[2] + by * v[2] - oz
    const cx = py * qz - pz * qy
    const cy = pz * qx - px * qz
    const cz = px * qy - py * qx
    return (Math.atan2(Math.sqrt(cx * cx + cy * cy + cz * cz), px * qx + py * qy + pz * qz) * 180) / Math.PI
  }
}

/** One eye's measured gaze points into `out`; a sample is measured when all five of the eye's columns hold numbers. */
export function eyeStream(eye: GazeEye, n: number, out: I2mcStream): void {
  const { x, y, state } = out
  for (let i = 0; i < n; i++) {
    if (eyeValid(eye, i)) {
      x[i] = eye.x[i]
      y[i] = eye.y[i]
      state[i] = MEASURED | USABLE
    } else {
      x[i] = y[i] = NaN
      state[i] = 0
    }
  }
}

/**
 * The averaged signal into `out`, as the reference's `average_eyes`: the mean
 * gaze point of both eyes where both were measured, the one eye's where one
 * was, missing where neither; the eye position likewise. The reference places
 * fixations on this signal (their edges, merging and position), while the
 * clustering weights come from each eye on its own (Hessels: "run on the
 * data for the left and right eyes separately"). With one eye in the
 * recording, it is that eye's signal.
 */
export function averageSignal(left: GazeEye | null, right: GazeEye | null, n: number, out: I2mcSignal): void {
  const { x, y, state, ox, oy, oz } = out
  for (let i = 0; i < n; i++) {
    const l = left !== null && eyeValid(left, i)
    const r = right !== null && eyeValid(right, i)
    if (l && r && left && right) {
      x[i] = (left.x[i] + right.x[i]) / 2
      y[i] = (left.y[i] + right.y[i]) / 2
      ox[i] = (left.ox[i] + right.ox[i]) / 2
      oy[i] = (left.oy[i] + right.oy[i]) / 2
      oz[i] = (left.oz[i] + right.oz[i]) / 2
      state[i] = MEASURED | USABLE
      continue
    }
    const one = l ? left : r ? right : null
    if (!one) {
      x[i] = y[i] = ox[i] = oy[i] = oz[i] = NaN
      state[i] = 0
      continue
    }
    x[i] = one.x[i]
    y[i] = one.y[i]
    ox[i] = one.ox[i]
    oy[i] = one.oy[i]
    oz[i] = one.oz[i]
    state[i] = MEASURED | USABLE
  }
}
