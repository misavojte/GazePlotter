import Modal from './Modal.svelte'
import { defineModal } from '$lib/modals/defineModal'

/** 'add': into the loaded dataset; 'new': replace it with an event-only one. */
export type AddEventsChoice = 'add' | 'new'

export const addEventsModal = defineModal<typeof Modal, AddEventsChoice>({
  component: Modal,
  title: 'Add events to the loaded data?',
})
