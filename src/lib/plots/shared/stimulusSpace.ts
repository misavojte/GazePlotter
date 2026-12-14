/**
 * What a stimulus-space plot (Scanpath, Fixation Heatmap) carries besides its
 * data: the settings and time span its player reads (`PlotView.stimulus`), the
 * play rail over every occurrence of an event, and the medium drawn under it.
 */
import type { ShownMedium } from '$lib/data/media/table'
import type { PlotPlaceholderContent } from './placeholderContent'
import type { PlaybackSettings } from './playbackFields'
import type { StimulusBackground } from './stimulusBackground'

/** The settings a stimulus-space plot's player reads. */
export type StimulusSettings = PlaybackSettings & {
  background: StimulusBackground
  /** The one participant the plot is about (a scanpath panel): a rail hover marks it with the time. */
  participantId?: number
}

/** The play rail over every occurrence of an event (`StimulusInput.covered`). */
export interface CoveredPlay {
  spans: Float64Array
  event: string
}

/** The play rail of a range that takes every occurrence; null for one stretch, or no time. `end` closes an open last span. */
export function coveredPlay(spans: Float64Array, every: boolean, event: string | null, end: number): CoveredPlay | null {
  if (!every || !event || spans.length < 4) return null
  const finite = Float64Array.from(spans, v => (v === Infinity ? end : Math.max(0, v)))
  return { spans: finite, event }
}

/** What the playback says when the stimulus's file cannot be decoded in this browser. */
export function mediaNote(kind: 'image' | 'video'): string {
  return kind === 'video'
    ? "Video can't be decoded in this browser. Reattach it as MP4 (H.264) or WebM in Edit stimuli & selections."
    : "Image can't be decoded in this browser. Reattach it as PNG, JPEG or WebP in Edit stimuli & selections."
}

/** What every stimulus-space input carries besides its data; the plot host's player reads it (`PlotView.stimulus`). */
export interface StimulusInput {
  settings: StimulusSettings
  /**
   * Recording-time end of the data (the last fixation's end): the span's end
   * without a time range. Null when the view has nothing to play (a
   * placeholder): no play bar, an empty span.
   */
  dataEnd: number | null
  /**
   * The time window the data was cut to, in recording ms (end 0 = to the data's
   * end): the play span follows it. An event range resolves to the one
   * participant's own window.
   */
  span: { start: number; end: number }
  /**
   * Why playback is off, said on the play bar; null when it plays. A pooled
   * plot over an event range has no recording time all its participants share.
   */
  playbackOff: string | null
  /**
   * A range over every occurrence of its start event: the spans the play rail
   * runs over (recording ms, pairs, finite), the time between them left out,
   * and the event, which names each join ("2nd Task 3 starts"). Null for one
   * stretch of time.
   */
  covered: CoveredPlay | null
  /** Why there is nothing to draw: the data placeholder. */
  unavailableMessage: PlotPlaceholderContent | null
  /**
   * The one medium the plot's cells read, drawn under the data: where it
   * sits, its file and when its time starts. Null when they read different
   * media or none: an empty screen in gaze coordinates.
   */
  medium: ShownMedium | null
  /** Trail length in ms; 0 = the whole range so far. */
  trailLength: number
}
