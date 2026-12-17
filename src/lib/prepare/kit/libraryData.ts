import type { NamedCommand, NamedItem, NamedWords } from '$lib/data/library/namedItems'
import type { PrepareHistory, StepFocus, StepLibrary } from '$lib/data/library/stepLog'

/**
 * What every library built from the kit asks of its data, beyond reading
 * it: changes as commands (data), each one undo step on the workspace's
 * history, named for the header's Undo ("Undo rename"). A library whose
 * outcomes or landing places say more (the AOI library: an effect and a
 * Focus) widens `O` and `F`.
 *
 * `preview(command)` and `apply(command)` run the same planning: a task's
 * Check says exactly what its commit does, or why it is refused.
 */

/**
 * A saved selection as the kit sees it: the rows (item ids) it holds, and
 * the names it stores that are not in the study (`absentNames`). Those show
 * greyed at the bottom of its members and never count toward a plot or N.
 */
export interface KitSelection {
  id: number
  name: string
  rows: readonly number[]
  absent: readonly string[]
}

/**
 * One thing known about the items, and the items each of its values holds:
 * the list narrows to a value (`LibraryUi.group`). Without entries it has
 * too many values to be groups; the menu names it.
 */
export interface KitGroups {
  heading: string
  entries: readonly { id: number; label: string; ids: readonly number[] }[]
}

export type KitOutcome = { ok: true; undoLabel: string } | { ok: false; reason: string }

/** What came back on Undo or went again on Redo, and where it shows (a row id by default; null: nowhere in particular). */
export interface KitHistoryStep<F = number> {
  label: string
  focus: F | null
}

/** A list row as the kit's controller reads it: its id, name and colour (null in a library whose items have none). */
export interface KitItem {
  id: number
  name: string
  color: string | null
}

/** The shared commands every library takes by row id (making a part its own is the named libraries' only). */
export type KitCommand = Exclude<NamedCommand, { kind: 'own' }>

/**
 * Every library's list (rows `I` by id), its saved selections and the
 * shared commands beside its own (`C`), as the kit's LibraryUi reads them.
 */
export interface ListLibraryData<I extends KitItem, C, O extends KitOutcome = KitOutcome, F = number> {
  /** What `apply(command)` would do, without doing it. */
  preview(command: KitCommand | C): O
  /** Does it as one undo step, or refuses with the reason and changes nothing. */
  apply(command: KitCommand | C): O
  /** Prepare's walk through the workspace history: the run of Prepare steps on top, one step at a time. */
  readonly history: PrepareHistory
  /** This library, as its steps name it. */
  readonly library: StepLibrary
  /** A step's landing as this library shows it; null when it is not one of its places. */
  focusOf(focus: StepFocus): F | null
  /** Moves after every change, undo and redo, and when the data under it moves. */
  readonly version: number
  readonly words: NamedWords
  /** Join can keep the joined items as items too (Keep them as AOIs too). */
  readonly keepsParts: boolean
  /** The list, in plot order. */
  items(): readonly I[]
  /** The saved selections, as the rows they hold. */
  selections(): readonly KitSelection[]
  /** What the list can be narrowed to beside Find: the participants' values. */
  groups?(): readonly KitGroups[]
  /** Names a saved selection may not have, beside the other selections' (the participants' variables). */
  takenNames?(): readonly string[]
  /** Why an item can be neither renamed, joined nor joined into (Fixation), or null. */
  lockedReason(item: I): string | null
  /** The toast (with Undo) of a library's own removal, read before it is made; null for a change that shows itself. */
  notice?(command: KitCommand | C): string | null
  /** What a change does that no view shows (fixations counting anew), read before it is made: the reader, asked once it is made, gives the sentence for the toast or null. */
  afterWords?(command: KitCommand | C): () => string | null
  /** What joining `ids` into `into` changes beyond the rows, one sentence under them; null when nothing more. */
  joinNote?(ids: readonly number[], into: number): string | null
  /** The item a change lands on (the item joined into, a part's new item), read before it is made; null for none. */
  landing?(command: KitCommand | C): number | null
  /** The item an id held outside the list names now: a row of a lead-id library resolves through its table, since a join or own moves rows. */
  itemOf?(held: number): number
}

/**
 * A named library on the part table (participants, stimuli, event channels,
 * eye-movement types): the shared commands (`NamedCommand`) and the
 * library's own (`X`, a colour or a picture), and the parts its pages show.
 */
export interface NamedLibraryData<X extends { kind: string }> extends ListLibraryData<NamedItem, NamedCommand | X> {
  /** The "Made from" table's second column ("Stimuli recorded"), and each part's value in it. */
  readonly partColumn: string
  partValue(part: number): string
}
