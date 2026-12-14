/**
 * Olsen 3.1.3, noise reduction: each valid sample replaced by the median
 * (3.1.3.2) or the mean (3.1.3.1) of the samples in a window centred on it,
 * every coordinate on its own ("the new x- and y- screen coordinates are
 * calculated independently": [12, 5], [10, 30], [15, 20] give [12, 20]).
 * Applied to the 2D point and to the gaze direction: Pro Lab's fixation
 * positions and saccade velocities match only with both filtered.
 *
 * Windows lie within one run of valid samples (no invalid sample, no step
 * longer than `breakUs`). Near the ends of a run the window shrinks and stays
 * symmetric, as the paper's moving average does (3.1.3.1) and as Pro Lab
 * stores it (`AllowSmallerWindowNearEndpoints: true`): the first and last
 * sample of a run keep their value. The Pro Lab manual (Appendix C2.3)
 * describes no output at all there instead; the stored setting and the
 * agreement with Pro Lab's output say otherwise.
 *
 * `values` and `out` hold `stride` coordinates per sample for the first `n`
 * samples. `samples` is the full window, odd. The 2D point is Float32 (its
 * positions agree with Pro Lab's to 0.0003 px), the direction Float64.
 */
export function smooth(
  kind: 'median' | 'mean',
  values: Float32Array | Float64Array,
  out: Float32Array | Float64Array,
  stride: number,
  n: number,
  valid: Uint8Array,
  timeUs: Float64Array,
  breakUs: number,
  samples: number
): void {
  const half = (samples - 1) >> 1
  const window = new Float64Array(2 * half + 1)
  const joined = (i: number) => valid[i] === 1 && valid[i + 1] === 1 && timeUs[i + 1] - timeUs[i] <= breakUs
  out.set(values.subarray(0, n * stride))
  let runStart = 0
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue
    if (i === 0 || !joined(i - 1)) runStart = i
    // Samples of the run after i, up to half a window.
    let ahead = 0
    while (ahead < half && i + ahead + 1 < n && joined(i + ahead)) ahead++
    const h = Math.min(half, i - runStart, ahead)
    if (h === 0) continue
    const size = 2 * h + 1
    for (let c = 0; c < stride; c++) {
      if (kind === 'mean') {
        let sum = 0
        for (let k = 0; k < size; k++) sum += values[(i - h + k) * stride + c]
        out[i * stride + c] = sum / size
      } else {
        for (let k = 0; k < size; k++) window[k] = values[(i - h + k) * stride + c]
        out[i * stride + c] = medianOf(window, size)
      }
    }
  }
}

/** Median of the first `size` values (size odd), sorting them in place. */
function medianOf(a: Float64Array, size: number): number {
  for (let i = 1; i < size; i++) {
    const v = a[i]
    let j = i - 1
    while (j >= 0 && a[j] > v) {
      a[j + 1] = a[j]
      j--
    }
    a[j + 1] = v
  }
  return a[size >> 1]
}
