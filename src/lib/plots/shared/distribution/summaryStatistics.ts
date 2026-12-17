import { medianSorted, percentileSorted, sampleSd, tMultiplier95 } from '$lib/metrics/core/numeric'
import type { SummaryStatistics } from './types'

/**
 * The one stats bundle every distribution slot is summarised by, whatever the
 * category axis is (AOIs, eye-movement types, ...). Boxplot whiskers follow the
 * standard 1.5*IQR rule, clamped to observed values.
 *
 * The confidence interval of the mean respects who each value came from:
 * `clusters[i]` is the participant of `values[i]` (their index in the plot's
 * participants, so two people of one name stay two). Several fixations of one
 * participant are not independent observations, so the standard error is the
 * cluster-robust one (CR1: the residuals summed per participant), with
 * Student's t on (participants − 1) degrees of freedom. With one value per
 * participant, or without `clusters`, it is exactly the ordinary SD / √n.
 */
export function computeSummaryStatistics(values: ArrayLike<number>, clusters?: ArrayLike<number>): SummaryStatistics {
  const empty: SummaryStatistics = {
    mean: 0,
    median: 0,
    q1: 0,
    q3: 0,
    sd: Number.NaN,
    ci95: Number.NaN,
    participants: 0,
    whiskerLow: 0,
    whiskerHigh: 0,
    count: 0,
  }

  if (values.length === 0) return empty

  // Finite by contract, so the typed array's numeric sort is the ascending order.
  const sorted = Float64Array.from(values).sort()
  const n = sorted.length

  let sum = 0
  for (let i = 0; i < n; i++) sum += sorted[i]
  const mean = sum / n

  const median = medianSorted(sorted)

  const q1 = percentileSorted(sorted, 0.25)
  const q3 = percentileSorted(sorted, 0.75)

  const sd = sampleSd(sorted, mean)

  // Residuals summed per participant (each value its own when unnamed).
  const residualSums = new Map<number, number>()
  for (let i = 0; i < values.length; i++) {
    const key = clusters ? clusters[i] : i
    residualSums.set(key, (residualSums.get(key) ?? 0) + (values[i] - mean))
  }
  const participants = residualSums.size
  let sumSqResidualSums = 0
  for (const e of residualSums.values()) sumSqResidualSums += e * e
  const se = Math.sqrt((participants / (participants - 1)) * sumSqResidualSums) / n
  const ci95 = participants > 1 ? se * tMultiplier95(participants) : Number.NaN

  const iqr = q3 - q1
  const whiskerLowBound = q1 - 1.5 * iqr
  const whiskerHighBound = q3 + 1.5 * iqr

  let whiskerLow = sorted[0]
  for (let i = 0; i < n; i++) {
    if (sorted[i] >= whiskerLowBound) {
      whiskerLow = sorted[i]
      break
    }
  }

  let whiskerHigh = sorted[n - 1]
  for (let i = n - 1; i >= 0; i--) {
    if (sorted[i] <= whiskerHighBound) {
      whiskerHigh = sorted[i]
      break
    }
  }

  return {
    mean,
    median,
    q1,
    q3,
    sd,
    ci95,
    participants,
    whiskerLow,
    whiskerHigh,
    count: n,
  }
}
