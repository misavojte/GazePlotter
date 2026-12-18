import type { Sample } from '$lib/plots/shared/labels'
import type { ColorScale } from '$lib/color/scale'
import type { OutOfBoundsSettings } from '$lib/plots/shared/outOfBounds'
import type { ParticipantScope } from '$lib/data/types'
import type { MetricNeed } from '$lib/metrics/core/dsl'
import type { ColumnSettings } from '$lib/plots/shared/columns'

/**
 * Rows = participants, columns = (stimulus, time range) pairs: the stimuli of
 * a selection over the plot's time range, or lasting events of one stimulus
 * (`ColumnSettings`); cell = one scalar metric value.
 */
export type MetricMatrixPlotSettings = ParticipantScope & OutOfBoundsSettings & ColumnSettings & {
  /**
   * Single-select (the contract sets `multiSelect: false`); stored as an array
   * so the on-disk shape is uniform with every other metric-consuming plot.
   */
  metricInstanceIds: string[]
  /** Gradient stops (2 or 3 colors) for the finite-value mapping. */
  colorScale: ColorScale
  /**
   * `[min, max]`; `max === 0` means auto (data max). NON-optional: the
   * `scaleRange` field carries no self-default, so registration
   * (`assertSettingsSchema`) requires this key materialised in
   * `getDefaultSettings()`.
   */
  scaleRange: [number, number]
}

/**
 * Metric-INDEPENDENT quality classification of a (participant, column) cell.
 *
 *   - `null`            a finite value (INCLUDING a legitimate 0) → gradient.
 *   - `absent`          no recording for this pair.
 *   - `no-fixations`    recording present but zero fixation segments (a capture
 *                       failure), counted over the whole trial.
 *   - `no-window`       the column's time range is not defined in this trial
 *                       (the event is missing, or its markers do not
 *                       pair); the reason is in `MetricMatrixData.why`. A
 *                       window holding no fixation is not this: its value is
 *                       computed, as on a plot over that range.
 *   - `aoi-not-present` the instance's AOI ref is undefined on this stimulus
 *                       (a benign config artifact).
 *   - `not-computable`  present + fixations, yet the metric is non-finite.
 *   - `refused`         the stimulus's AOIs refuse the metric: they share
 *                       fixations, or when one is visible is not known (the
 *                       column's `refusal`).
 *
 * `absent` / `no-fixations` / `no-events` / `no-window` are decided BEFORE the value is computed and
 * `aoi-not-present` / `not-computable` come from provenance/finiteness — never
 * from `value === 0` or `isFinite` alone — so the verdict never flips with the
 * chosen metric's measurement class.
 */
export type CellState =
  | null
  | 'absent'
  | 'no-fixations'
  | 'no-events'
  | 'no-window'
  | 'aoi-not-present'
  | 'not-computable'
  | 'refused'

export interface MetricMatrixAxisEntry {
  /** A row's participant; a column's stimulus. */
  id: number
  label: string
  /** A stimulus column whose cells are `refused`: the unmet need, and why in words. */
  refusal?: { need: MetricNeed; why: string }
}

export interface MetricMatrixData {
  /** Participants (y-axis), one row per recording id. */
  rows: MetricMatrixAxisEntry[]
  /** Columns (x-axis), in display order: stimuli, or lasting events of one stimulus. */
  cols: MetricMatrixAxisEntry[]
  /** Row-major (rows × cols). `NaN` wherever `state[i] !== null`. */
  values: Float64Array
  /** Parallel to `values`; drives the fill bucket and the tooltip reason. */
  state: CellState[]
  /**
   * Parallel to `values`: the number of fixation segments behind each cell —
   * the sample size backing the metric value (a mean over 1 fixation vs 500 is
   * the trust signal the value alone hides). `-1` marks an absent recording (no
   * fixation count is meaningful); `0` marks a present-but-fixationless
   * recording; otherwise the fixation count (≥ 1). Under an event column,
   * the fixations in its window, which may be 0.
   */
  fixations: Int32Array
  /** Why a `no-window` cell has no window ("no Task 5"), by cell index. */
  why: Map<number, string>
  /** Per column, the rows with a window there and the `no-window` rows: the legend's N. */
  samples: Sample[]
  /** Metric unit (IUPAC quantity/unit), '' when dimensionless. */
  unit: string
  /** True when the metric id doesn't resolve / fails the scalar contract. */
  noMetric?: boolean
  /** Non-null when the grid is degenerate: no participants, no stimuli, all-NA. */
  empty?: 'no-rows' | 'no-cols' | 'all-na'
}
