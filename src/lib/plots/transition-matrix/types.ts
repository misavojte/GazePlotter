import type { TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import type { ColorScale } from '$lib/color/scale'
import type { Sample } from '$lib/plots/shared/labels'
import type { ParticipantScope } from '$lib/data/types'
import type { OutOfBoundsSettings } from '$lib/plots/shared/outOfBounds'
import type { PlotPlaceholderContent } from '$lib/plots/shared/drawCanvasPlaceholder'
import type { HighlightRef } from '$lib/data/highlightRef'

export type TransitionMatrixPlotSettings = ParticipantScope & OutOfBoundsSettings & TimelineRangeSettings & {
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
  stimuliColorValueRanges: [number, number][]
  colorScale: ColorScale
  hideNoAoi?: boolean
  /** Highlighted AOI ids (No AOI is -1, Outside the stimulus -2), toggled on the axis labels. */
  highlights?: HighlightRef[]
}

export interface TransitionMatrixData {
  /** Row-major over the axes; non-finite marks a cell without a value. */
  matrix: Float64Array
  /** The axes, rows and columns alike: the AOIs, then the entries the result carries (No AOI, Outside the stimulus). */
  labels: string[]
  /** Highlight ref per axis entry: an AOI, No AOI or Outside the stimulus. */
  labelIds: HighlightRef[]
  /** Per axis entry, its compact-axis mark; null for an AOI. */
  compactMarks: (string | null)[]
  /** Whether "AOIs only" hid an entry the result carries. */
  hidEntries: boolean
  /** Why no metric draws: the instance is missing, or shown AOIs share fixations on the stimulus. */
  refusal?: PlotPlaceholderContent
  /** The participants the matrix pools, and those with no time window here (an event their trial lacks). */
  sample?: Sample
}
