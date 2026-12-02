import Modal from './Modal.svelte'
import { defineModal } from '$lib/modals/defineModal'

/** Any format's question; its title is set when it opens. */
export const ingestQuestionModal = defineModal<typeof Modal, string>({
  component: Modal,
  title: '',
})
