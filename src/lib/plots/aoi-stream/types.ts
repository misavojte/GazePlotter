import type { TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import type { ColorScale } from '$lib/color/scale'
import type { LeftOut } from '$lib/data/engine/timeRange'
import type { TimelineDomain } from '$lib/plots/shared/timelineUtils'
import type { OutOfBoundsColors } from '$lib/plots/shared/outOfBounds'
import type { ParticipantScope } from '$lib/data/types'
import type { PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import type { HighlightRef } from '$lib/data/highlightRef'

export type AoiStreamPlotSettings = Pick<ParticipantScope, 'participantSelectionId'> & OutOfBoundsColors & TimelineRangeSettings & {
  stimulusId: number
  /** Per-plot AOI SELECTION id; unset/0 = all AOIs. */
  aoiSelectionId?: number
  /**
   * Slug(s) of the windowed × aoi-vector MetricInstance this plot renders.
   * Stored as an array for uniformity with multi-select plots; the contract
   * is single-select so length is 0 (none) or 1 (selected). The instance's
   * WindowedProjection owns the bin size — no separate `binSize` setting.
   */
  metricInstanceIds: string[]
  highlights?: HighlightRef[]
  alignment?: 'stream' | 'distribution' | 'ridgeline' | 'heatmap'
  colorScale?: ColorScale
  /** Per-stimulus color value ranges [min, max] for the heatmap gradient;
   *  `max === 0` means auto (data max). Like the out-of-bounds fills, inert
   *  outside `alignment: 'heatmap'`. */
  stimuliColorValueRanges: [number, number][]
  ridgelineScale?: number
  hideNoAoi?: boolean
}

export interface AoiStreamPlotSeries {
  id: number
  label: string
  color: string
  values: Float32Array
}

export interface AoiStreamPlotResult {
  /** The drawn series: every shown AOI, then the `entries` the plot lists. */
  series: AoiStreamPlotSeries[]
  /** Every non-AOI entry the plot can draw (No AOI, Outside the stimulus), in order. */
  entries: AoiStreamPlotSeries[]
  /** Highlight refs of the entries listed: those with a value in some bin, or a synced group's union. */
  listed: ReadonlySet<HighlightRef>
  timeline: TimelineDomain
  /** Number of windows produced by the metric — matches `series[0].values.length`. */
  binCount: number
  /**
   * Single-window length (ms). For non-overlapping windows this equals the
   * visual bin width; for sliding windows (`stepSize < windowSize`) the
   * window covers a *wider* time span than the spacing between adjacent
   * window centres — interpret bar/cell positions as window centres, not
   * disjoint slices.
   */
  windowSize: number
  /**
   * Distance between adjacent window starts (ms). Equals `windowSize` for
   * non-overlapping windows; smaller for sliding. Used by the figure for
   * tooltip time math (`binStartTime = timelineMin + binIndex × stepSize`)
   * and by the layout for x-position computation (window centre lands at
   * `binIndex × stepSize + windowSize / 2`).
   */
  stepSize: number
  maxTime: number
  participants: number
  /**
   * Largest stacked sum across all bins (sum over series per bin, then max
   * across bins). Drives stream/distribution y-axis range. In the metric's
   * native unit.
   */
  maxTotal: number
  /**
   * Largest single-cell value across all bins and series. Drives the ridge
   * scale and the heatmap's auto gradient max. In the metric's native unit.
   */
  maxValue: number
  /** Largest value of the first (top) series: the ridgeline's top strip leaves room for it. */
  topPeak: number
  /**
   * Y-axis / heatmap-legend label, formatted as `"<metric label> [<unit>]"`.
   * Values shown on the axis are in the metric's native unit (ms, count, %)
   * — there's no implicit normalisation, so picking a different metric in
   * the pane settings switches both the values and the unit.
   */
  yAxisLabel: string
  /**
   * The metric's native unit (`ms`, `count`, `%`, …), used by the bin tooltip
   * to show each AOI's value in the same unit as the axis. Empty when the
   * metric declares no unit.
   */
  unit: string
  /**
   * Standardised windowing descriptor — `"500 ms window"` (non-overlapping)
   * or `"1000 ms window / 100 ms step"` (sliding). Built via the shared
   * `windowLabel(window, windowUnit)` helper so every plot surfaces the
   * same phrasing regardless of metric.
   */
  windowLabel: string
  /** The time axis title: `Elapsed time / ms`, or the time from the start event, with its qualifiers. */
  timeAxisTitle: string
  /**
   * Why nothing is drawn: a missing or unfit metric, a metric the stacked
   * layouts cannot add up, or shown AOIs that share fixations where one AOI
   * per fixation is needed. Painted as the plot's placeholder.
   */
  refusal?: PlotPlaceholderContent
  /** Participants without a time window over an event range: not in the plot, and said. */
  leftOut?: LeftOut
  /** Over every occurrence (covered time): where participants' windows join, ticked on the time axis. */
  joins?: Float64Array
}
