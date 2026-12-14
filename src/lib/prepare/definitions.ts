import LibraryDialog from './LibraryDialog.svelte'
import { defineModal } from '$lib/modals/defineModal'
import { LIBRARY_LABELS, type Library } from './panelState.svelte'

/** One dialog per data library, nearly full screen, titled by its name. */
const define = (library: Library) =>
  defineModal({
    component: LibraryDialog,
    title: LIBRARY_LABELS[library],
    size: 'fill',
    keepsShortcuts: true,
  })

export type LibraryModal = ReturnType<typeof define>

export const libraryModals: Record<Library, ReturnType<typeof define>> = {
  stimuli: define('stimuli'),
  aois: define('aois'),
  participants: define('participants'),
  events: define('events'),
  eyeMovements: define('eyeMovements'),
}
