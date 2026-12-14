/**
 * The low-pass filter the reference runs before each down-sampling, as
 * MATLAB's `decimate` does: a Chebyshev type I filter of the given order,
 * 0.05 dB passband ripple, cutoff at 0.8 of the down-sampled Nyquist
 * frequency (`scipy.signal.cheby1(order, .05, .8 / factor)`), run forwards
 * and backwards over the window so it shifts nothing in time
 * (`scipy.signal.filtfilt`, odd extension of 3 * order samples at each end,
 * initial state from `lfilter_zi`). Designed here as SciPy designs it:
 * analog prototype poles, prewarped, bilinear transform, polynomial form.
 */
export interface LowPass {
  /** Numerator and denominator, `order + 1` each, `a[0] = 1`. */
  b: Float64Array
  a: Float64Array
  /** The steady state for a unit step (`lfilter_zi`). */
  zi: Float64Array
  /** Samples of odd extension at each end. */
  pad: number
}

const RIPPLE_DB = 0.05

/** The fewest window samples `filtfilt` accepts with a filter of `order`: more than its padding. */
export const filterSamples = (order: number): number => 3 * order + 1

export function lowPass(order: number, factor: number): LowPass {
  const { b, a } = chebyshev1(order, RIPPLE_DB, 0.8 / factor)
  return { b, a, zi: steadyState(b, a), pad: 3 * order }
}

/** `scipy.signal.cheby1(order, rippleDb, wn)` for a digital low-pass, `wn` relative to Nyquist. */
export function chebyshev1(order: number, rippleDb: number, wn: number): { b: Float64Array; a: Float64Array } {
  const eps = Math.sqrt(10 ** (0.1 * rippleDb) - 1)
  const mu = Math.asinh(1 / eps) / order
  // Analog prototype poles -sinh(mu + i theta), theta = pi m / (2 order), m = -order+1, -order+3, ..., order-1.
  const pr = new Float64Array(order)
  const pi = new Float64Array(order)
  for (let j = 0; j < order; j++) {
    const theta = (Math.PI * (-order + 1 + 2 * j)) / (2 * order)
    pr[j] = -Math.sinh(mu) * Math.cos(theta)
    pi[j] = -Math.cosh(mu) * Math.sin(theta)
  }
  // Gain: the real part of prod(-p), divided by sqrt(1 + eps^2) for an even order.
  let kr = 1
  let ki = 0
  for (let j = 0; j < order; j++) [kr, ki] = mul(kr, ki, -pr[j], -pi[j])
  let k = order % 2 === 0 ? kr / Math.sqrt(1 + eps * eps) : kr
  // Prewarp (fs = 2), scale the poles to the cutoff.
  const warped = 4 * Math.tan((Math.PI * wn) / 2)
  for (let j = 0; j < order; j++) {
    pr[j] *= warped
    pi[j] *= warped
  }
  k *= warped ** order
  // Bilinear transform, fs2 = 4: z = (4 + p) / (4 - p); the gain times 1 / prod(4 - p); every zero at -1.
  let dr = 1
  let di = 0
  for (let j = 0; j < order; j++) {
    ;[dr, di] = mul(dr, di, 4 - pr[j], -pi[j])
    const [zr, zi] = div(4 + pr[j], pi[j], 4 - pr[j], -pi[j])
    pr[j] = zr
    pi[j] = zi
  }
  k *= div(1, 0, dr, di)[0]
  // b = k (z + 1)^order; a = prod(z - p_j), real part.
  const b = new Float64Array(order + 1)
  let binom = 1
  for (let j = 0; j <= order; j++) {
    b[j] = k * binom
    binom = (binom * (order - j)) / (j + 1)
  }
  const ar = new Float64Array(order + 1)
  const ai = new Float64Array(order + 1)
  ar[0] = 1
  for (let j = 0; j < order; j++) {
    for (let c = j + 1; c >= 1; c--) {
      const [mr, mi] = mul(ar[c - 1], ai[c - 1], pr[j], pi[j])
      ar[c] -= mr
      ai[c] -= mi
    }
  }
  return { b, a: ar }
}

const mul = (ar: number, ai: number, br: number, bi: number): [number, number] => [ar * br - ai * bi, ar * bi + ai * br]

function div(ar: number, ai: number, br: number, bi: number): [number, number] {
  const d = br * br + bi * bi
  return [(ar * br + ai * bi) / d, (ai * br - ar * bi) / d]
}

/** `scipy.signal.lfilter_zi`: solves (I - A^T) zi = b[1:] - a[1:] b[0] for the companion matrix A of `a`. */
export function steadyState(b: Float64Array, a: Float64Array): Float64Array {
  const m = a.length - 1
  const M = new Float64Array(m * m)
  const z = new Float64Array(m)
  for (let i = 0; i < m; i++) {
    M[i * m + i] = 1
    M[i * m] += a[i + 1]
    if (i + 1 < m) M[i * m + i + 1] = -1
    z[i] = b[i + 1] - a[i + 1] * b[0]
  }
  // Gaussian elimination with partial pivoting.
  for (let c = 0; c < m; c++) {
    let p = c
    for (let r = c + 1; r < m; r++) if (Math.abs(M[r * m + c]) > Math.abs(M[p * m + c])) p = r
    if (p !== c) {
      for (let k = 0; k < m; k++) [M[c * m + k], M[p * m + k]] = [M[p * m + k], M[c * m + k]]
      ;[z[c], z[p]] = [z[p], z[c]]
    }
    for (let r = c + 1; r < m; r++) {
      const f = M[r * m + c] / M[c * m + c]
      if (f === 0) continue
      for (let k = c; k < m; k++) M[r * m + k] -= f * M[c * m + k]
      z[r] -= f * z[c]
    }
  }
  for (let r = m - 1; r >= 0; r--) {
    let s = z[r]
    for (let k = r + 1; k < m; k++) s -= M[r * m + k] * z[k]
    z[r] = s / M[r * m + r]
  }
  return z
}

/** Scratch of `filtfilt`: the extended signal, the filter state. */
export class FilterWork {
  ext = new Float64Array(0)
  state = new Float64Array(0)
  fit(length: number, order: number) {
    if (length > this.ext.length) this.ext = new Float64Array(length)
    if (order > this.state.length) this.state = new Float64Array(order)
  }
}

/** `filtfilt(b, a, x)` of `n` values of `x` from `from` into `out` from `to`; `n` must exceed `f.pad`. */
export function filtfilt(f: LowPass, x: Float64Array, from: number, n: number, out: Float64Array, to: number, work: FilterWork): void {
  const { pad, b, a, zi } = f
  const order = a.length - 1
  const len = n + 2 * pad
  work.fit(len, order)
  const { ext, state } = work
  const x0 = x[from]
  const xn = x[from + n - 1]
  for (let k = 0; k < pad; k++) ext[k] = 2 * x0 - x[from + pad - k]
  for (let j = 0; j < n; j++) ext[pad + j] = x[from + j]
  for (let k = 0; k < pad; k++) ext[pad + n + k] = 2 * xn - x[from + n - 2 - k]
  // Forwards, in place.
  for (let i = 0; i < order; i++) state[i] = zi[i] * ext[0]
  for (let j = 0; j < len; j++) ext[j] = step(b, a, state, order, ext[j])
  // Backwards, in place.
  const last = ext[len - 1]
  for (let i = 0; i < order; i++) state[i] = zi[i] * last
  for (let j = len - 1; j >= 0; j--) ext[j] = step(b, a, state, order, ext[j])
  for (let j = 0; j < n; j++) out[to + j] = ext[pad + j]
}

/** One sample through the direct form II transposed filter. */
function step(b: Float64Array, a: Float64Array, z: Float64Array, order: number, x: number): number {
  const y = b[0] * x + z[0]
  for (let i = 0; i < order - 1; i++) z[i] = b[i + 1] * x + z[i + 1] - a[i + 1] * y
  z[order - 1] = b[order] * x - a[order] * y
  return y
}
