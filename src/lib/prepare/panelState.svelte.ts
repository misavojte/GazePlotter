import type { ModalState, ModalStackEntry } from '$lib/modals/modalState.svelte'
import type { LibraryModal } from './definitions'
import type { LibraryUis } from './libraryUis.svelte'
import type { StepLibrary, TakenStep } from '$lib/data/library/stepLog'

/**
 * The data libraries, each opened from the Prepare menu or a plot pane's
 * Edit link into its own dialog, nearly full screen over the workspace.
 * Opening one from the workspace replaces the one open; a library opened
 * from another sits over it, and closing it returns there.
 */
export const LIBRARIES = ['stimuli', 'aois', 'participants', 'events', 'eyeMovements'] as const
export type Library = (typeof LIBRARIES)[number]

/** The names the menu, the dialog title, the pane links and the docs share. */
export const LIBRARY_LABELS: Record<Library, string> = {
  stimuli: 'Stimuli',
  aois: 'Areas of Interest',
  participants: 'Participants',
  events: 'Events',
  eyeMovements: 'Eye movements',
}

/** Which stimulus a stimulus-scoped library (AOIs, Events) shows; AOIs
 *  also edit every stimulus at once. */
export type LibraryStimulus = number | 'all'

/** The library a step's data key names. */
const LIBRARY_OF: Record<StepLibrary, Library> = {
  stimuli: 'stimuli',
  participants: 'participants',
  channels: 'events',
  categories: 'eyeMovements',
  aois: 'aois',
}

const isLibrary = (value: unknown): value is Library =>
  LIBRARIES.some(library => library === value)

const libraryOf = (entry: ModalStackEntry): Library | null => {
  const library = entry.props.library
  return entry.definition.size === 'fill' && isLibrary(library) ? library : null
}

export class LibraryPanelState {
  /** The stimulus last shown; null: the first. Kept across closes, so a
      library opened from the menu shows the last stimulus used. Each open
      library keeps its own (LibraryDialog). */
  stimulus = $state<LibraryStimulus | null>(null)

  /** What each library shows, its running task included: it outlives the dialog, so a reopen finds it as it was. */
  readonly uis: LibraryUis

  readonly #modals: ModalState
  readonly #dialogs: Record<Library, LibraryModal>

  /** `dialogs`: each library's dialog (see prepare/definitions.ts). */
  constructor(modals: ModalState, dialogs: Record<Library, LibraryModal>, uis: LibraryUis) {
    this.#modals = modals
    this.#dialogs = dialogs
    this.uis = uis
  }

  /** The front-most library open (under any dialog it opened); null while
      none is. Read from the dialog stack, so it is right however the
      dialog closed. */
  get current(): Library | null {
    for (let i = this.#modals.stack.length - 1; i >= 0; i--) {
      const library = libraryOf(this.#modals.stack[i])
      if (library) return library
    }
    return null
  }

  get isOpen(): boolean {
    return this.current !== null
  }

  /** Opens a library, on a stimulus for the stimulus-scoped ones, in place
   *  of every dialog open; the one already in front stays as it is. Focus
   *  returns to what had it when the dialog closes. */
  open(library: Library, stimulus: LibraryStimulus | null = this.stimulus): void {
    if (library === this.current) return
    this.stimulus = stimulus
    void this.#modals.open(this.#dialogs[library], { library, stimulus })
  }

  /** Opens a library on a stimulus over the dialog in front (Stimuli from
   *  an AOI's page); closing it returns there as it was. */
  push(library: Library, stimulus: LibraryStimulus): void {
    this.stimulus = stimulus
    void this.#modals.push(this.#dialogs[library], { library, stimulus })
  }

  /** An Undo or Redo inside Prepare took a step another library made: that library opens, landed on the step. */
  land(step: TakenStep): void {
    if (step.library === null) return
    const library = LIBRARY_OF[step.library]
    // Stimuli opens on its stimulus's page, the AOIs on the step's stimulus.
    const focus = step.focus
    const on = typeof focus === 'number' ? (library === 'stimuli' ? focus : this.stimulus) : (focus?.stimulus ?? this.stimulus)
    this.open(library, on)
    this.uis[library].land(step)
  }

  /**
   * Closes the front dialog (a library's edits are kept already, and its
   * running task waits in `uis`). `force` closes every library and what
   * sits over them, for when the data is being replaced (a load).
   */
  close({ force = false }: { force?: boolean } = {}): void {
    const first = this.#modals.stack.findIndex(entry => libraryOf(entry) !== null)
    if (first < 0) return
    if (force) this.#modals.closeAbove(first)
    else this.#modals.close()
  }
}
