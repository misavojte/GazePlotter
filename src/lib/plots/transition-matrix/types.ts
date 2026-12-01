import type { ColorScale } from '$lib/color/scale'
import type { LeftOut } from '$lib/data/engine/timeWindow'
import type { ExtendedInterpretedDataType, ParticipantScope } from '$lib/data/types'
import type { OutOfBoundsSettings } from '$lib/plots/shared/outOfBounds'

export type TransitionMatrixPlotSettings = ParticipantScope & OutOfBoundsSettings & {
  stimulusId: number
  /** Per-plot AOI SELECTION id; unset/0 = all AOIs. */
  aoiSelectionId?: number
  /**
   * Slug(s) of the aoi-pair-matrix MetricInstance(s) this plot renders.
   * Stored as an array for uniformity with multi-select plots; the contract
   * is single-select so length is 0 (none) or 1 (selected). Presentation
   * transforms (probability, relative frequency, mean dwell) live on the
   * metric — the plot just renders whatever matrix the metric produces.
   */
  metricInstanceIds: string[]
  timelineStart?: number
  timelineEnd?: number
  /** Event anchoring the bounds (see `TimelineRangeSettings`). */
  timelineStartEvent?: string
  timelineEndEvent?: string
  timelineStartOccurrence?: number
  timelineEndOccurrence?: number
  timelineStartPoint?: 'onset' | 'end'
  timelineEndPoint?: 'onset' | 'end'
  stimuliColorValueRanges: [number, number][]
  colorScale: ColorScale
  hideNoAoi?: boolean
  /** Highlighted AOI ids (No AOI is -1), toggled on the axis labels. */
  highlights?: string[]
}

export interface TransitionMatrixData {
  matrix: Float64Array | number[]
  aoiLabels: string[]
  aoiList: readonly ExtendedInterpretedDataType[]
  /** True when the plot's `metricInstanceIds[0]` points to a missing instance. */
  noMetric?: boolean
  /** Participants with no time window here (an event their trial lacks). */
  leftOut?: LeftOut
}
