import Modal from './Modal.svelte'
import { defineModal } from '$lib/modals/defineModal'

/**
 * Per row, the index of the screen picked from its options, or null to
 * leave the file out; whether the files whose names are close to a
 * participant's are read as that participant; and whether outlines already
 * on a screen stay.
 */
export interface CheckedFiles {
  picks: (number | null)[]
  near: boolean
  keep: boolean
}

export const checkFilesModal = defineModal<typeof Modal, CheckedFiles>({
  component: Modal,
  title: 'Check files',
})
