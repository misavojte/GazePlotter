import type { Fit } from '$lib/data/media/placement'

/** How each placement rule reads on a stimulus's page and in the Stimuli library's batch action: what the experiment did with the picture. */
export const PLACEMENT_WORDS: Record<Fit, { label: string; description: string }> = {
  fit: { label: 'Fit to the screen', description: 'Scaled up or down until it meets the screen edges, proportions kept, centred. What most experiment software calls Fit or Scale to screen.' },
  centre: { label: 'Own size, centred', description: 'Its own pixels, in the middle of the screen.' },
  corner: { label: 'Own size, top left', description: "Its own pixels, from the screen's top left corner." },
  stretch: { label: 'Stretched to the screen', description: 'Filling the whole screen, proportions changed.' },
  custom: { label: 'Typed position', description: 'Typed in screen pixels, in the fields under the figure. For pictures a lab script placed at an offset.' },
}

/** The rules as offered: the most common in experiment software first, the typed position last. */
export const PLACEMENT_ORDER: readonly Fit[] = ['fit', 'centre', 'corner', 'stretch', 'custom']
