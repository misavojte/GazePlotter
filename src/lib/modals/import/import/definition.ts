import Modal from './Modal.svelte'
import { defineModal } from '$lib/modals/defineModal'

export const importModal = defineModal({
  component: Modal,
  title: 'Import',
  takesFiles: true,
})
