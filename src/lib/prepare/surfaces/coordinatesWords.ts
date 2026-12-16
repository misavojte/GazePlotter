import type { Coordinates } from '$lib/data/media/screens'

/** Each way to count gaze as it is offered: where zero is, and the software that writes it so. */
export const COORDINATES_WORDS: Record<Coordinates, { label: string; used: string }> = {
  'px-top-left': { label: 'Top left', used: 'Most software' },
  'px-bottom-left': { label: 'Bottom left', used: 'Some lab scripts' },
  'px-centre-down': { label: 'Centre, y down', used: 'Some lab scripts' },
  'px-centre-up': { label: 'Centre, y up', used: 'PsychoPy, pix' },
  'share-top-left': { label: 'Top left', used: 'Tobii Pro SDK' },
  'share-bottom-left': { label: 'Bottom left', used: 'Pupil Labs' },
  norm: { label: 'Centre, edges at 1', used: 'PsychoPy, norm' },
  height: { label: 'Centre, in heights', used: 'PsychoPy, height' },
}

/** Where zero is on a screen of 1 by 1, and which way y runs (1 down). */
export function originOf(c: Coordinates): { x: number; y: number; down: 1 | -1 } {
  if (c === 'px-top-left' || c === 'share-top-left') return { x: 0, y: 0, down: 1 }
  if (c === 'px-bottom-left' || c === 'share-bottom-left') return { x: 0, y: 1, down: -1 }
  return { x: 0.5, y: 0.5, down: c === 'px-centre-down' ? 1 : -1 }
}
