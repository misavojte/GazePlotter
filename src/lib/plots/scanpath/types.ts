import type { ColorScale } from '$lib/color/scale'
import type { PlaybackSettings } from '$lib/plots/shared/playbackFields'
import type { StimulusBackground } from '$lib/plots/shared/stimulusBackground'

export type ScanpathPlotSettings = PlaybackSettings & {
  participantId: number
  showFixationOrder: boolean
  showNumbers: boolean
  /** Fixation marker coloring: a gradient over the recording's time extent
      (default) or one solid color. */
  colorMode: 'time' | 'solid'
  /** Gradient stops for the time-extent coloring (shared colorScale field). */
  colorScale: ColorScale
  /** Marker fill in 'solid' mode. */
  solidColor: string
  /** How the stimulus image or video frame is drawn under the path. */
  background: StimulusBackground
  /** Recording-time range (ms) of the fixations drawn; 0 end = to the end. */
  timelineStart?: number
  timelineEnd?: number
  /** Event anchoring the bounds (see `TimelineRangeSettings`). */
  timelineStartEvent?: string
  timelineEndEvent?: string
  timelineStartOccurrence?: number
  timelineEndOccurrence?: number
  timelineStartPoint?: 'onset' | 'end'
  timelineEndPoint?: 'onset' | 'end'
}

export interface ScanpathFixation {
  /** 1-based rank among the recording's located fixations; a time range
      never renumbers them. */
  rank: number
  x: number
  y: number
  /** Onset in recording time (ms) — for the hover tooltip. */
  start: number
  /** Fixation duration in the workspace's native time units (ms). */
  duration: number
}

export interface ScanpathBBox {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface ScanpathData {
  /** The participant's time window, recording ms (end 0 = to the end): the play span. */
  window: { start: number; end: number }
  fixations: ScanpathFixation[]
  bbox: ScanpathBBox
  /** min/max duration across rendered fixations (≥ 0; equal if N === 1). */
  minDuration: number
  maxDuration: number
}

export type ScanpathUnavailableReason =
  | 'no-spatial-data'
  | 'no-fixations'
  | 'no-spatial-coords'
  | 'none-in-range'
  /** The trial has no time window (an event it lacks): `detail` says why. */
  | 'no-window'

export type ScanpathTransformResult =
  | { kind: 'ok'; data: ScanpathData }
  | { kind: 'unavailable'; reason: ScanpathUnavailableReason; detail?: string }
