import type { TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import type { ColorScale } from '$lib/color/scale'
import type { LeftOut } from '$lib/data/engine/timeRange'
import type { TimelineDomain } from '$lib/plots/shared/timelineUtils'
import type { ParticipantScope } from '$lib/data/types'
import type { PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'

export type EvolvingMetricsSettings = ParticipantScope & TimelineRangeSettings & {
  stimulusId: number
  /** Per-plot AOI SELECTION id; unset/0 = all AOIs. */
  aoiSelectionId?: number
  /**
   * Slug(s) of the windowed × scalar MetricInstance this plot renders.
   * Stored as an array for uniformity with multi-select plots; the contract
   * is single-select so length is 0 (none) or 1 (selected).
   */
  metricInstanceIds: string[]
  presentation?: 'heatmap' | 'overlay'
  colorScale?: ColorScale
}

/**
 * A single windowed measurement. `centerMs` is where the value is
 * scientifically anchored — the temporal midpoint of the window (midpoint of
 * the middle fixation for fixation-windowed metrics).
 *
 * `startMs`/`endMs` are the PAINT span, and the rules differ per branch — see
 * `core/windowSpans.ts`, the single source of truth. Coverage is NOT gap-free:
 * where a window was dropped its span stays unpainted rather than being
 * inherited by a neighbour.
 */
export interface EvolvingMetricsWindow {
  startMs: number
  endMs: number
  centerMs: number
  value: number
  /**
   * The WINDOW this value summarises — `windowSize` wide and so identical for
   * every window of a time-windowed metric, first fixation's onset to last
   * fixation's end for a fixation-windowed one. Bounds `startMs`/`endMs`, and is
   * what the hover band shows. Required: both construction sites set it, and a
   * fallback here would have to invent a duration.
   */
  windowStartMs: number
  windowEndMs: number
}

export interface EvolvingMetricsParticipant {
  id: number
  label: string
  windows: EvolvingMetricsWindow[]
}

/** Pre-packed columnar window spans across all participants, ready for `scenePrepare` without repacking. */
export interface PackedEvolvingWindows {
  readonly ids: Int32Array
  readonly labels: readonly string[]
  readonly rowStart: Uint32Array
  readonly start: Float64Array
  readonly end: Float64Array
  readonly value: Float64Array
  readonly windowStart: Float64Array
  readonly windowEnd: Float64Array
  readonly lowest: number
  readonly highest: number
}

export interface EvolvingMetricsResult {
  participants: EvolvingMetricsParticipant[]
  /** Present when built by `getEvolvingMetricsData`; omitted by synthetic test literals. */
  packed?: PackedEvolvingWindows
  timeline: TimelineDomain
  xAxisLabel: string
  yAxisLabel: string
  maxTime: number
  valueMin: number
  valueMax: number
  /** Why no metric draws: the instance is missing, or shown AOIs share fixations on the stimulus. */
  refusal?: PlotPlaceholderContent
  /** Participants without a time window over an event range: no row, and said. */
  leftOut?: LeftOut
  /** Over every occurrence (covered time): where participants' windows join, ticked on the time axis. */
  joins?: Float64Array
}
