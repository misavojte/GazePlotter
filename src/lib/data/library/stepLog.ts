import type { WorkspaceCommand } from '$lib/workspace/commands/types'
import type { LibraryKey } from '$lib/data/libraries'
import type { Focus } from '$lib/prepare/aoi-library/libraryData'

/** The library a Prepare step was made in, by its data key. */
export type StepLibrary = LibraryKey | 'aois'

/** Where a step shows: a row of a part library (its id), or a screen of the AOI library. */
export type StepFocus = number | Focus

/** A library's step as the history entry keeps it: its name ("Rename"), its library, and where it shows before it (Undo lands there) and after it (Redo). */
export interface StepNote {
  label: string
  library: StepLibrary
  before: StepFocus | null
  after: StepFocus | null
}

/** A Prepare step just taken back or replayed: its chain id, its name and where it lands. */
export interface TakenStep {
  chain: number
  /** Its name ("Rename"); "Last change" for a step no library named (an upload). */
  label: string
  /** The library that made it; null for a step no library named. */
  library: StepLibrary | null
  focus: StepFocus | null
}

/**
 * Prepare's walk through the workspace history: one step at a time, over
 * the run of Prepare steps on top, never past a workspace step. The
 * history router decides when it may act; this only takes the step.
 */
export interface PrepareHistory {
  /** The step Undo would take back, as its chain id; null at a workspace step or none. */
  undoHead(): number | null
  /** The step Redo would replay; null before a workspace step or none. */
  redoHead(): number | null
  /** The step as the Undo button names it ("Undo rename"); null when there is none. */
  undoLabel(): string | null
  redoLabel(): string | null
  undo(): TakenStep | null
  redo(): TakenStep | null
}

/** What a library needs of the command bus: the verb (a step made in Prepare, with its note), the history's position, and Prepare's walk through it. */
export interface LibraryBus {
  apply(command: WorkspaceCommand, surface: 'prepare', note: StepNote): boolean
  readonly history: { readonly head: number | null }
  readonly prepare: PrepareHistory
}

/**
 * What every library on the workspace shares, as the kit's data contract
 * asks it: a version that moves when what the library reads moves, and
 * Prepare's walk through the workspace history. `applyStep` makes a step
 * with its name and landing on its history entry; Undo and Redo read them
 * from there. `F` is where a step shows in this
 * library (an AOI library screen, a list row).
 */
export abstract class LoggedLibraryData<F> {
  // Two key lists that take turns, so reading `version` allocates nothing.
  #key: unknown[] = []
  #lastKey: unknown[] = []
  #counter = 0
  /** Join can keep the joined items as items too: only data that counts an item's parts says so. */
  readonly keepsParts: boolean = false

  constructor(protected readonly bus: LibraryBus) {}

  /** Pushes what the library reads onto `key` (empty): when any of it moves, so does `version`. */
  protected abstract versionKey(key: unknown[]): void

  get version(): number {
    const key = this.#key
    const last = this.#lastKey
    key.length = 0
    this.versionKey(key)
    let moved = key.length !== last.length
    for (let i = 0; i < key.length && !moved; i++) moved = key[i] !== last[i]
    if (moved) {
      this.#key = last
      this.#lastKey = key
      this.#counter++
    }
    return this.#counter
  }

  /** The library's key, as its steps carry it. */
  abstract readonly library: StepLibrary

  /** Prepare's walk through the history (the bus's). */
  get history(): PrepareHistory {
    return this.bus.prepare
  }

  /** A step's landing as this library shows it; null when it is not one of its places. */
  abstract focusOf(focus: StepFocus): F | null

  /** Applies `command` as one Prepare step, named by `step` on its history entry; false when it did not apply. */
  protected applyStep(command: WorkspaceCommand, step: { label: string; before: (F & StepFocus) | null; after: (F & StepFocus) | null }): boolean {
    return this.bus.apply(command, 'prepare', { ...step, library: this.library })
  }
}
