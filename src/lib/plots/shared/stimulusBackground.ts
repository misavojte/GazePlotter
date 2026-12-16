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
import { mediaWord } from '$lib/data/library/format'
import { placementOpen, unplacedReason } from '$lib/data/library/placementOpen'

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

const plotStimulus = (s: { stimulusId?: unknown }): number => (typeof s.stimulusId === 'number' ? s.stimulusId : 0)

/** Why a plot draws its gaze without the picture or video the stimulus has, as a sentence; null where it draws it, or has none. */
export function notDrawnText(engine: DataEngine, s: { stimulusId?: number; participantId?: number } & ParticipantScope): string | null {
  const medium = plotMedium(engine, s)
  if (!medium?.kind || !medium.unplaced) return null
  const reason = unplacedReason(engine, plotStimulus(s))
  return `The ${mediaWord([medium.kind])} is not drawn${reason ? `: ${reason}` : ''}`
}

/** The Background pane fields, shown while every edited plot draws a medium of `kinds`; where every one has a medium without a place, why instead. */
export function stimulusBackgroundFields(kinds: readonly MediaKind[]): SectionField[] {
  const background: SectionField = {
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
      const medium = plotMedium(ctx.engine, s)
      return !!medium?.kind && !medium.unplaced && kinds.includes(medium.kind)
    }, true),
  }
  const missing: SectionField = {
    kind: 'info',
    description: ctx => {
      const { value, mixed } = ctx.common(s => notDrawnText(ctx.engine, s))
      const asked = placementOpen(ctx.engine, plotStimulus(ctx.settings)) !== null
      return `${mixed || !value ? 'The pictures are not drawn' : value}.${asked ? ' Prepare, Stimuli asks for it.' : ''}`
    },
    showWhen: commonIs((s, ctx) => notDrawnText(ctx.engine, s) !== null, true),
  }
  return [background, missing]
}
