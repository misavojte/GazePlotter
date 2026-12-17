import type { TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import type { NoAoiHandling } from '$lib/metrics/core/noAoi'
export type RecurrenceMethod = 'fixedDistance' | 'fixedGrid' | 'aoi'

export type RecurrenceHighlight =
  | 'none'
  | 'diagonal'
  | 'horizontal'
  | 'vertical'

export type RecurrenceMasking = 'none' | 'diagonal' | 'diagonalLower'

export type RecurrencePlotSettings = TimelineRangeSettings & {
  stimulusId: number
  participantId: number
  /** Per-plot AOI SELECTION id; unset/0 = all AOIs. */
  aoiSelectionId?: number
  recurrenceMethod: RecurrenceMethod
  /** The AOI method's fixations in no AOI, as RQA's `no_aoi`; the spatial methods keep every fixation with a gaze position. */
  noAoi: NoAoiHandling
  radius: number
  gridSize: number
  showDuration: boolean
  minLineLength: number
  highlight: RecurrenceHighlight
  masking: RecurrenceMasking
}

export interface RecurrenceData {
  /** Flat NxN binary matrix (1 = recurrent, 0 = not) */
  matrix: Uint8Array
  /** Whether cell intensity and tooltips weight recurrent pairs by combined dwell duration (`t_i + t_j`). */
  showDuration: boolean
  /** Number of fixations (N) */
  fixationCount: number
  /** Per-fixation label colour (hex string); null in no AOI, or on a stimulus where shown AOIs share fixations */
  fixationAoiColors: (string | null)[]
  /** Per-fixation AOI names, comma-joined, or the entry it is in (No AOI, Outside the stimulus) when it hits none; null when the stimulus has no AOIs. */
  fixationAois: string[] | null
  /** Per-fixation absolute onset / end (ms), ascending. Resolves a shared TIME to
   *  the fixation it falls in; the gap between `ends[i]` and `starts[i+1]` is the
   *  saccade, where this participant was fixating nothing. */
  fixationStarts: Float64Array
  fixationEnds: Float64Array
  /** Over several spans of the time window: the fixation indices where a new
   *  span begins. No pair across a join recurs (as in RQA); a line marks each. */
  joins: Uint32Array
}

export interface FixationRecord {
  x: number
  y: number
  /** Absolute onset (ms from this participant's first sample on the stimulus).
   *  NEVER a cumulative sum of durations — that ignores saccades and gaps. */
  start: number
  duration: number
  /** Plot slots of every shown AOI the fixation hits. */
  aoiIds: number[]
  /** The plot slot held longest in the fixation (`CellHitReader.read`): an AOI, or the No AOI or outside slot. */
  label: number
  /** The span of the time window its onset falls in (0 for a window of one span). */
  span: number
}
