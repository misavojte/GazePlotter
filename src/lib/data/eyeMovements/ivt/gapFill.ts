import { eyeValid, type GazeEye } from '../gaze'

/**
 * Olsen 3.1.1, gap fill-in: one eye's first `n` samples copied into `out`,
 * with every short run of invalid samples replaced by a straight line between
 * the valid samples on either side, for each eye separately.
 *
 * A run is filled when the time from the last valid sample before it to the
 * first valid sample after it is less than `maxUs` (3.1.1.1: "the time
 * difference in the time stamps from the last sample with valid gaze data and
 * the current sample is less than the set Max gap length"). A run at either
 * end of the stream has no valid neighbour and stays invalid. Each filled
 * sample gets `last + f * (next - last)` with `f = (t - tLast) / (tNext -
 * tLast)` (3.1.1.3, Equation 1), for the 2D point and the eye origin alike;
 * the display plane is flat, so the 3D gaze point moves on the same line.
 */
export function fillGaps(timeUs: Float64Array, n: number, eye: GazeEye, maxUs: number, out: GazeEye): void {
  const columns = ['x', 'y', 'ox', 'oy', 'oz'] as const
  for (const c of columns) out[c].set(eye[c].subarray(0, n))
  let last = -1
  for (let i = 0; i < n; i++) {
    if (!eyeValid(eye, i)) continue
    if (last >= 0 && i - last > 1 && timeUs[i] - timeUs[last] < maxUs) {
      const span = timeUs[i] - timeUs[last]
      for (let k = last + 1; k < i; k++) {
        const f = (timeUs[k] - timeUs[last]) / span
        for (const c of columns) {
          const v = eye[c]
          out[c][k] = v[last] + f * (v[i] - v[last])
        }
      }
    }
    last = i
  }
}
