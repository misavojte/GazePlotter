/**
 * The stimulus under a gaze plot (Fixation Heatmap, Scanpath): how its image
 * or video frame is drawn, and the pane field choosing that. Its gaze-space
 * frame is `stimulusSpace.ts`.
 */
import { commonIs, type SectionField } from '$lib/plots/definePlot'
import type { MediaKind } from '$lib/data/media/stimulusMedia'
import { shownMedium } from '$lib/data/engine/selectors/entitySelectors'
import { getParticipantsIds } from '$lib/data/engine/selectors/selectionSelectors'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { ShownMedium } from '$lib/data/media/table'
import type { ParticipantScope } from '$lib/data/types'
import { strokeCrispRect } from './canvasUtils'
import { GRIDLINE_PRIMARY } from './const'

export type StimulusBackground = 'image' | 'grayscale' | 'dimmed' | 'none'

const PAPER = '#ffffff'
/** Grey whose zero saturation, composited with 'saturation', desaturates the image. */
const DESATURATE = '#808080'
const DIM_ALPHA = 0.5

/**
 * The stimulus at its projected rect (`x, y, w, h` in canvas px): the image or
 * video frame in the chosen mode, else white inside the stimulus outline.
 */
export function drawStimulusBackground(
  ctx: CanvasRenderingContext2D,
  element: CanvasImageSource | null,
  x: number,
  y: number,
  w: number,
  h: number,
  mode: StimulusBackground
): void {
  if (!element || mode === 'none') {
    ctx.fillStyle = PAPER
    ctx.fillRect(x, y, w, h)
    strokeCrispRect(ctx, x, y, w, h, GRIDLINE_PRIMARY.COLOR, 1)
    return
  }
  const desaturated = mode === 'grayscale' || mode === 'dimmed'
  ctx.save()
  // Opaque underlay: 'saturation' would turn transparent pixels grey.
  if (desaturated) {
    ctx.fillStyle = PAPER
    ctx.fillRect(x, y, w, h)
  }
  ctx.drawImage(element, x, y, w, h)
  if (desaturated) {
    // Zero saturation keeps the image's luminosity: grayscale without a filter or a copy.
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    ctx.globalCompositeOperation = 'saturation'
    ctx.fillStyle = DESATURATE
    ctx.fillRect(x, y, w, h)
    if (mode === 'dimmed') {
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = DIM_ALPHA
      ctx.fillStyle = PAPER
      ctx.fillRect(x, y, w, h)
    }
  }
  ctx.restore()
}

/**
 * A video is drawn only under the moment shown, never under everything: its
 * frame at that moment (the player hands no other). An image is always drawn.
 */
export function mediaBackground(mode: StimulusBackground, s: { isVideo: boolean; playTime: number | null }): StimulusBackground {
  return s.isVideo && s.playTime === null ? 'none' : mode
}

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
