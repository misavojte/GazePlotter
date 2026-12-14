/**
 * The stimulus under a gaze plot (Fixation Heatmap, Scanpath): how its image
 * or video frame is shown, the medium a plot shows, and the pane field
 * choosing the mode. It is drawn by the shared chrome (`render/chrome/stimulus.ts`).
 */
import { commonIs, type SectionField } from '$lib/plots/definePlot'
import type { MediaKind } from '$lib/data/media/stimulusMedia'
import { shownMedium } from '$lib/data/engine/selectors/entitySelectors'
import { getParticipantsIds } from '$lib/data/engine/selectors/selectionSelectors'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { ShownMedium } from '$lib/data/media/table'
import type { ParticipantScope } from '$lib/data/types'

export type StimulusBackground = 'image' | 'grayscale' | 'dimmed' | 'none'

/**
 * The medium a plot shows: its one participant's (`participantId`), or the
 * one its participants share. Null on a pooled plot of each participant's
 * own video, which shows an empty screen.
 */
export function plotMedium(
  engine: DataEngine,
  s: { stimulusId?: number; participantId?: number } & ParticipantScope
): ShownMedium | null {
  const stimulusId = s.stimulusId ?? 0
  return shownMedium(engine, stimulusId, typeof s.participantId === 'number' ? [s.participantId] : getParticipantsIds(engine, s, stimulusId))
}

/** The Background pane field, shown while every edited plot's medium is of `kinds`. */
export function stimulusBackgroundField(kinds: readonly MediaKind[]): SectionField {
  return {
    kind: 'enum',
    key: 'background',
    label: 'Background',
    options: [
      { label: 'Full color', value: 'image', detail: 'The stimulus as shown to participants' },
      { label: 'Grayscale', value: 'grayscale', detail: 'Without color, so the plot colors stand out' },
      { label: 'Dimmed grayscale', value: 'dimmed', detail: 'Grayscale faded toward white' },
      { label: 'None', value: 'none', detail: 'White, within the stimulus outline' },
    ],
    // Every edited plot must show a medium, or the control would be dead on some.
    showWhen: commonIs((s, ctx) => {
      const kind = plotMedium(ctx.engine, s)?.kind
      return !!kind && kinds.includes(kind)
    }, true),
  }
}
