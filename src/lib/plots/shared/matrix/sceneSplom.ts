// The SPLOM's cells for the matrix scene kit: the participants' values per metric as one typed
// array, read once from the correlation result. The kit draws a disc of constant radius per
// complete pair in the lower triangle, the coefficient in the upper triangle and the metric's unit
// on the diagonal, and rings the PLOT CURSOR's participants in its overlay.
import type { MetricCorrelationResult } from '$lib/plots/metric-correlation/types'

export interface SplomCells {
  /** Metric-major values: values[m * participantCount + p], NaN where the participant has none. */
  readonly values: Float64Array
  readonly participantCount: number
  /** Text of each diagonal cell: the metric's unit, else its label. */
  readonly units: readonly string[]
  /** Participant id per position, the PLOT CURSOR's key. */
  readonly participantIds: readonly number[]
}

/** Reads the result's vectors into one Float64Array (reusing `flatValues` directly when contiguous). */
export function splomCells(result: MetricCorrelationResult & { flatValues?: Float64Array }): SplomCells {
  const metricCount = result.metrics.length
  const participantCount = metricCount > 0 ? result.vectors[0].values.length : 0
  let values = result.flatValues
  if (!values || values.length !== metricCount * participantCount) {
    values = new Float64Array(metricCount * participantCount)
    for (let m = 0; m < metricCount; m++) {
      const v = result.vectors[m].values
      for (let p = 0; p < participantCount; p++) values[m * participantCount + p] = v[p]
    }
  }
  return {
    values,
    participantCount,
    units: result.metrics.map(m => m.unit || m.label),
    participantIds: result.participantIds,
  }
}

/**
 * Per metric: the low end and the span of its values. A constant metric is padded by 5 % of its
 * value (or 1), a metric without values spans 0 to 1.
 */
export function splomRanges(cells: SplomCells, metricCount: number): Float64Array {
  const out = new Float64Array(metricCount * 2)
  const n = cells.participantCount
  for (let m = 0; m < metricCount; m++) {
    let min = Infinity
    let max = -Infinity
    for (let p = 0; p < n; p++) {
      const v = cells.values[m * n + p]
      if (Number.isNaN(v)) continue
      if (v < min) min = v
      if (v > max) max = v
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      min = 0
      max = 1
    } else if (min === max) {
      const pad = Math.abs(min) > 0 ? Math.abs(min) * 0.05 : 1
      min -= pad
      max += pad
    }
    out[m * 2] = min
    out[m * 2 + 1] = max - min || 1
  }
  return out
}
