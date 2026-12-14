import { getContext, setContext, type Snippet } from 'svelte'

/**
 * What a dialog's content can add to the frame it sits in: controls in the
 * header beside the title, a first claim on Escape (cancel what is in
 * progress before the dialog closes). Nothing it registers keeps the
 * dialog open: Close always closes.
 */
export interface ModalEntryControls {
  /** The dialog's place in the stack (`ModalStackEntry.id`): what the history router puts in front with it. */
  readonly id: number
  /** The dialog is the front one. */
  readonly isActive: boolean
  setHeader(header: Snippet | null): void
  /** Answers whether it used the key; false lets the dialog close. */
  setEscape(handler: ((target: EventTarget | null) => boolean) | null): void
}

const KEY = Symbol('modal-entry')

export const setModalEntry = (controls: ModalEntryControls): void => {
  setContext(KEY, controls)
}

export const getModalEntry = (): ModalEntryControls | undefined =>
  getContext<ModalEntryControls | undefined>(KEY)
