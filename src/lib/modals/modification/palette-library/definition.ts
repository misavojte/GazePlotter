import { defineModal } from '$lib/modals/defineModal'
import Modal from './Modal.svelte'

export const paletteLibraryModal = defineModal({
  component: Modal,
  title: 'Color Palette Library',
})
