import type { LibraryUis } from './libraryUis.svelte'
import type { StepLibrary, TakenStep } from '$lib/data/library/stepLog'

/**
 * The data libraries, each opened from the Prepare menu or a plot pane's
 * Edit link in the workspace's own panel, as a plot's settings are, with its
 * data on the grey surface over the board. Back returns to where a library
 * was opened from: the study, or the library it was opened in. Each library
 * is open once, so going to one already open under this one is going back to it.
 */
export const LIBRARIES = ['stimuli', 'aois', 'participants', 'events', 'eyeMovements'] as const
export type Library = (typeof LIBRARIES)[number]

/** The names the menu, the page title, the pane links and the docs share. */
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

/** One library open in the stack: a library, and the stimulus it was opened on. `id` is a layer id (the history router places the page's scope by it). */
export interface OpenLibrary {
  readonly id: number
  readonly library: Library
  readonly stimulus: LibraryStimulus | null
}

export class LibraryPanelState {
  /** The stimulus last shown; null: the first. Kept across closes, so a
      library opened from the menu shows the last stimulus used. Each open
      library keeps its own (LibraryPage.svelte). */
  stimulus = $state<LibraryStimulus | null>(null)

  /** What each library shows, its running task included: it outlives its page, so a reopen finds it as it was. */
  readonly uis: LibraryUis

  /** The libraries open, the front one last. Replaced whole on every change. */
  stack = $state.raw<readonly OpenLibrary[]>([])

  readonly #newId: () => number

  /** `newId`: the next layer id, shared with the dialogs so the front layer is told by its id. */
  constructor(newId: () => number, uis: LibraryUis) {
    this.#newId = newId
    this.uis = uis
  }

  /** The library in front; null while none is open. */
  get front(): OpenLibrary | null {
    return this.stack.at(-1) ?? null
  }

  get current(): Library | null {
    return this.front?.library ?? null
  }

  get isOpen(): boolean {
    return this.stack.length > 0
  }

  #entry(library: Library, stimulus: LibraryStimulus | null): OpenLibrary {
    return { id: this.#newId(), library, stimulus }
  }

  /** Opens a library, on a stimulus for the stimulus-scoped ones, in place
   *  of every library open; the one already in front stays as it is. */
  open(library: Library, stimulus: LibraryStimulus | null = this.stimulus): void {
    if (library === this.current) return
    this.stimulus = stimulus
    if (library === 'stimuli' && typeof stimulus === 'number') this.uis.stimuli.picked = stimulus
    this.stack = [this.#entry(library, stimulus)]
  }

  /** The one door of a table about the participants, wherever it came from: their library opens on its Add a table task. */
  addTable(text: string | null, file: string | null): void {
    if (this.uis.participants.takeTable(text, file)) this.open('participants')
  }

  /** Puts a library in front of the one open, or goes back to it when it waits under; null: on the stimulus it shows, or the last one used. Whether it is new in the stack. */
  #over(library: Library, stimulus: LibraryStimulus | null): boolean {
    if (stimulus !== null) this.stimulus = stimulus
    const at = this.stack.findIndex(open => open.library === library)
    if (at < 0) {
      this.stack = [...this.stack, this.#entry(library, this.stimulus)]
      return true
    }
    const waiting = this.stack[at]
    this.stack = [...this.stack.slice(0, at), stimulus === null ? waiting : { ...waiting, stimulus }]
    return false
  }

  /** Goes from the library in front to another, on a stimulus: Stimuli on that
   *  stimulus's page, another library on its list (one waiting under, as it was
   *  left). A running task there keeps its place. Back returns here as it was. */
  push(library: Library, stimulus: LibraryStimulus): void {
    const fresh = this.#over(library, stimulus)
    const ui = this.uis[library]
    if (ui.busy) return
    if (library === 'stimuli' && typeof stimulus === 'number') this.uis.stimuli.open(stimulus)
    else if (fresh) {
      ui.selections.close()
      ui.closePage()
    }
  }

  /** An Undo or Redo inside Prepare took a step another library made: that library comes in front, landed on the step; Back returns to where it was taken. */
  land(step: TakenStep): void {
    if (step.library === null) return
    const library = LIBRARY_OF[step.library]
    // Stimuli opens on its stimulus's page, the AOIs on the step's stimulus.
    const focus = step.focus
    const on = typeof focus === 'number' ? (library === 'stimuli' ? focus : null) : (focus?.stimulus ?? null)
    this.#over(library, on)
    this.uis[library].land(step)
  }

  /**
   * Closes the front library (a library's edits are kept already, and its
   * running task waits in `uis`). `force` closes them all, for when the
   * data is being replaced (a load).
   */
  close({ force = false }: { force?: boolean } = {}): void {
    this.stack = force ? [] : this.stack.slice(0, -1)
  }
}
