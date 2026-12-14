/**
 * # Numeric collapse helpers
 *
 * The arithmetic recipes and projections compose from. A LEAF module by
 * design — it knows nothing of recipes, projections, slots or plots, and
 * imports only a type from `params.ts`. Anything may import it; that one-way
 * direction is what keeps `measurement` → `projection` → `aggregation` acyclic.
 */
import type { SummaryStatistic } from './params'

/**
 * Defined FROM {@link SummaryStatistic} so the subset relation is a type fact.
 * `sum` is the one operator a summary never offers: a total is its own metric
 * (absoluteTime, movementTime).
 */
export type AoiReducer = SummaryStatistic | 'sum'

/**
 * Collapse a multiset by a summary operator (finite-filtered; `NaN` when
 * empty). Shared by the `aggregate-aoi` leaf and by every `sampleSummary`
 * recipe's derived `finalize`.
 *
 * `reduceFinite` (aggregation.ts) is the allocation-free cross-participant
 * specialisation over the {mean, sum} subset — same semantics where they
 * overlap; the duplication is a size/speed trade, not an oversight.
 */
export function reduceNumeric(values: readonly number[], method: AoiReducer): number {
  const valid = values.filter(Number.isFinite)
  if (valid.length === 0) return Number.NaN
  switch (method) {
    case 'sum': return valid.reduce((a, b) => a + b, 0)
    case 'mean': return valid.reduce((a, b) => a + b, 0) / valid.length
    // Fold, not spread: a whole slot's per-fixation sample routes through here
    // and `Math.max(...huge)` would overflow the call stack.
    case 'max': return valid.reduce((a, b) => (b > a ? b : a))
    case 'min': return valid.reduce((a, b) => (b < a ? b : a))
    case 'median': return medianSorted([...valid].sort((a, b) => a - b))
  }
}

/**
 * Each value as a PERCENTAGE of `total` — the shared finalize of every
 * share-of-a-total recipe.
 *
 * `total <= 0` yields NaN, never 0: 0/0 is undefined, and a real 0 would
 * silently deflate every group and window mean averaging over it. A 0
 * numerator against a positive total is a genuine 0% and stays.
 *
 * KEEP IN SYNC with the fused driver's `clippedDurationShare` normalisation
 * (runtime.ts), which inlines this over a reused scratch row to stay
 * allocation-free; pinned by the windowed==oracle suite.
 */
export function percentShare(values: ArrayLike<number>, total: number): number[] {
  const out = new Array<number>(values.length)
  for (let i = 0; i < values.length; i++) {
    out[i] = total > 0 ? (values[i] / total) * 100 : Number.NaN
  }
  return out
}

/**
 * Linear-interpolated percentile of an ASCENDING-sorted array (the standard
 * "linear"/R-7 method). Callers guarantee `sorted.length >= 1`.
 *
 * @param sorted Values sorted ascending
 * @param p Percentile in [0, 1] (e.g. 0.25 for Q1)
 */
export function percentileSorted(
  sorted: ArrayLike<number>,
  p: number
): number {
  if (sorted.length === 1) return sorted[0]
  const index = p * (sorted.length - 1)
  const lower = Math.floor(index)
  const upper = Math.ceil(index)
  if (lower === upper) return sorted[lower]
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower)
}

/**
 * Far from the others: outside Tukey's fences (Q1 minus 1.5 IQR, Q3 plus
 * 1.5 IQR) over `values`. Under four values the quartiles say little, so
 * nothing is far.
 */
export function farFromOthers(values: readonly number[]): (value: number) => boolean {
  if (values.length < 4) return () => false
  const sorted = Float64Array.from(values).sort()
  const q1 = percentileSorted(sorted, 0.25)
  const q3 = percentileSorted(sorted, 0.75)
  const low = q1 - 1.5 * (q3 - q1)
  const high = q3 + 1.5 * (q3 - q1)
  return value => value < low || value > high
}

/** Median of the values in any order; 0 without any. */
export const median = (values: readonly number[]): number =>
  values.length === 0 ? 0 : medianSorted([...values].sort((a, b) => a - b))

/** Median of an ASCENDING-sorted array; `NaN` when empty. Not `percentileSorted(…, 0.5)`: its interpolation can differ in the last bit. */
export function medianSorted(sorted: ArrayLike<number>): number {
  const n = sorted.length
  if (n === 0) return Number.NaN
  const mid = Math.floor(n / 2)
  return n % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

/** Sample standard deviation (n − 1) about the given `mean`; `NaN` below two values. */
export function sampleSd(values: ArrayLike<number>, mean: number): number {
  const n = values.length
  if (n < 2) return Number.NaN
  let sumSqDiff = 0
  for (let i = 0; i < n; i++) {
    const diff = values[i] - mean
    sumSqDiff += diff * diff
  }
  return Math.sqrt(sumSqDiff / (n - 1))
}

/** Student's t at 0.975 (a two-sided 95 % interval) for 1 to 30 degrees of
 *  freedom, as R's `qt(0.975, df)` gives them. */
const T975 = [
  12.7062047, 4.3026527, 3.1824463, 2.7764451, 2.5705818, 2.4469119, 2.3646243, 2.3060041, 2.2621572, 2.2281389,
  2.2009852, 2.1788128, 2.1603687, 2.1447867, 2.1314495, 2.1199053, 2.1098155, 2.1009220, 2.0930241, 2.0859634,
  2.0796138, 2.0738731, 2.0686576, 2.0638986, 2.0595386, 2.0555294, 2.0518305, 2.0484071, 2.0452296, 2.0422725,
]

/**
 * The multiplier of the standard error for a two-sided 95 % confidence
 * interval of a mean of `n` values: Student's t with n − 1 degrees of freedom,
 * not the normal 1.96, which is too narrow for small samples (by 30 % at
 * n = 5). Tabulated to 30 degrees of freedom; above, the Cornish–Fisher
 * expansion (Abramowitz & Stegun 26.7.5), within 1e-7 of the exact value there.
 * `NaN` below n = 2, where a mean has no interval.
 */
export function tMultiplier95(n: number): number {
  const df = n - 1
  if (!(df >= 1)) return Number.NaN
  if (df <= T975.length) return T975[Math.floor(df) - 1]
  const z = 1.959963984540054
  const z3 = z ** 3
  const z5 = z ** 5
  const z7 = z ** 7
  const z9 = z ** 9
  return (
    z +
    (z3 + z) / 4 / df +
    (5 * z5 + 16 * z3 + 3 * z) / 96 / df ** 2 +
    (3 * z7 + 19 * z5 + 17 * z3 - 15 * z) / 384 / df ** 3 +
    (79 * z9 + 776 * z7 + 1482 * z5 - 1920 * z3 - 945 * z) / 92160 / df ** 4
  )
}
