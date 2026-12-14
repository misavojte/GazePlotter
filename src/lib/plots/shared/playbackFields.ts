/**
 * The PLAYER's pane fields and settings (Scanpath, Fixation Heatmap), kept
 * apart from the runtime module so plot definitions import no clock code.
 */
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { plotMedium } from './stimulusBackground'
import type { ParticipantScope } from '$lib/data/types'
import type { SectionField } from '$lib/plots/definePlot'

/** Trail length (ms) on a video when none is set: a moving frame needs a short window. */
export const VIDEO_TRAIL_MS = 2000

/** The settings every player carries. */
export type PlaybackSettings = {
  stimulusId: number
  /** Trail length in ms: during playback only fixations within it stay on
      screen. 0 = all; unset = 2 s on a video, all on an image. */
  trailLength?: number
  /** Relative to recording time. Plots played together run at the speed of
      the one that started them. */
  playbackSpeed: number
  /** The moment shown while paused (recording ms): restored on load, drawn by
      export. Unset = parked: a video's first trail, an image's everything. */
  playTime?: number
}

/** Trail length in ms: the set value, else a short one on a video and all on an image. */
export function trailLengthOf(
  settings: Partial<Pick<PlaybackSettings, 'stimulusId' | 'trailLength'>> & { participantId?: number } & ParticipantScope,
  engine: DataEngine
): number {
  if (settings.trailLength !== undefined) return settings.trailLength
  return plotMedium(engine, settings)?.kind === 'video' ? VIDEO_TRAIL_MS : 0
}

/** The playback pane rows: trail length and speed. */
export const playbackPaneFields: SectionField[] = [
  {
    kind: 'number',
    key: 'trailLength',
    label: 'Trail length',
    unit: 'ms',
    emptyLabel: 'All',
    min: 0,
    step: 500,
    default: 0,
    read: trailLengthOf,
  },
  {
    kind: 'enum',
    key: 'playbackSpeed',
    label: 'Playback speed',
    valueKind: 'number',
    options: [
      { label: '0.25×', value: '0.25' },
      { label: '0.5×', value: '0.5' },
      { label: '1×', value: '1' },
      { label: '1.25×', value: '1.25' },
      { label: '1.5×', value: '1.5' },
      { label: '2×', value: '2' },
    ],
  },
]
