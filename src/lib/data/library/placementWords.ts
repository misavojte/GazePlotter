import type { Fit } from '$lib/data/media/placement'

/** How each placement rule reads: its label in the Stimuli library, and its word in a `placement` operation (`at` is followed by the position). */
export const PLACEMENT_WORDS: Record<Fit, { label: string; word: string }> = {
  fit: { label: 'Fitted', word: 'fitted' },
  centre: { label: 'Own size, centred', word: 'centred' },
  corner: { label: 'Own size, top left', word: 'top-left' },
  stretch: { label: 'Stretched', word: 'stretched' },
  custom: { label: 'At a position', word: 'at' },
  unknown: { label: 'It moved, or not known', word: 'unknown' },
}

/** The rules as offered: the most common in experiment software first, then the typed position and the way out. */
export const PLACEMENT_ORDER: readonly Fit[] = ['fit', 'centre', 'corner', 'stretch', 'custom', 'unknown']
