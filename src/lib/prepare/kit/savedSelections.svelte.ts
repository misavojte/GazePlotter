import type { KitSelection } from './libraryData'
import type { SelectionEdit } from '$lib/data/library/selectionEdit'
import { nameKey, writtenName } from '$lib/data/parts/table'
import type { TaskGuard } from './taskGuard'
import { MembersTask, NewSelectionTask } from './tasks.svelte'

/**
 * The saved selections of every library (slice 3a). They live in the list
 * head ("All 13 participants": Selections, each saved one, New
 * selection…), never as checks in the list. Opening one shows its page in
 * the kit's page frame: its name, changed in place, and its members.
 * Changing members and making one are tasks; deleting one is a red link
 * on its page, at once. Each commit, rename and delete is one undo step,
 * named on Undo.
 *
 * Rows are known by id only. A saved selection is the rows it holds; the
 * library maps that to how it stores them (names for AOIs, every part of a
 * joined row elsewhere). Each change names the one selection it edits, so
 * the others keep what they store, members the data lacks now included.
 */

/** A selection task with its answers (tasks.svelte.ts). */
export type SelectionTask = NewSelectionTask | MembersTask

export interface SavedSelectionsConfig {
  /** The saved selections, as the data holds them now. */
  selections: () => readonly KitSelection[]
  /** Makes one selection's change, one undo step named `undoLabel`. False when refused (the library said why). */
  save: (edit: SelectionEdit, undoLabel: string) => boolean
  /** The selection id each plot names, one entry per plot: a new selection never takes one, and the head menu counts them. */
  reservedIds?: () => Iterable<number>
  /** Names a selection may not have, beside the other selections'. */
  taken?: () => readonly string[]
  /** The library's Esc guard: a selection task holding work keeps Esc on its Cancel. */
  guard: TaskGuard
}

const SELECTION_UNDO = {
  create: 'New selection',
  rename: 'Rename selection',
  members: 'Change members',
} as const

export class SavedSelections {
  readonly #cfg: SavedSelectionsConfig
  /** The selection whose page shows. */
  openId = $state<number | null>(null)
  task = $state.raw<SelectionTask | null>(null)
  readonly guard: TaskGuard

  constructor(config: SavedSelectionsConfig) {
    this.#cfg = config
    this.guard = config.guard
  }

  get list(): readonly KitSelection[] {
    return this.#cfg.selections()
  }

  /** The selection whose page shows, or null (also when an undo took it away). */
  get open(): KitSelection | null {
    const id = this.openId
    return id === null ? null : (this.list.find(s => s.id === id) ?? null)
  }

  find(id: number): KitSelection | null {
    return this.list.find(s => s.id === id) ?? null
  }

  /** Opens a selection's page (from the list head). */
  show(id: number): void {
    this.task = null
    this.openId = id
  }

  /** Back to the list: the page and any selection task end. */
  close(): void {
    this.task = null
    this.openId = null
  }

  /** New selection: its name offered filled in, no members yet. */
  startNew(): void {
    this.task = new NewSelectionTask(this.suggestedName())
  }

  /** Change members of a selection, from what it holds now. */
  startMembers(id: number): void {
    const sel = this.find(id)
    this.task = new MembersTask(id, sel?.rows ?? [], sel?.absent ?? [])
  }

  leaveTask(): void {
    this.task = null
  }

  /** The name a new selection is offered: "Selection 4", never one in use. */
  suggestedName(): string {
    let n = this.list.length + 1
    while (this.nameTaken(`Selection ${n}`)) n++
    return `Selection ${n}`
  }

  /** Whether another selection, or what the library names beside them, has this name (one `nameKey`). */
  nameTaken(name: string, self: number | null = null): boolean {
    const key = nameKey(name)
    return this.list.some(s => s.id !== self && nameKey(s.name) === key) || (this.#cfg.taken?.() ?? []).some(t => nameKey(t) === key)
  }

  /** A new saved selection of `rows`, its page shown after. One undo step. */
  create(name: string, rows: readonly number[]): boolean {
    const text = writtenName(name)
    if (text === '' || this.nameTaken(text)) return false
    const id = this.#nextId()
    if (!this.#cfg.save({ kind: 'create', id, name: text, rows: [...rows] }, SELECTION_UNDO.create)) return false
    this.task = null
    this.openId = id
    return true
  }

  /** A new name, typed on the selection's page. One undo step. */
  rename(id: number, name: string): 'done' | 'keep' | 'revert' {
    const text = writtenName(name)
    const sel = this.find(id)
    if (!sel || text === '' || text === sel.name) return 'revert'
    if (this.nameTaken(text, id)) return 'keep'
    return this.#cfg.save({ kind: 'rename', id, name: text }, SELECTION_UNDO.rename) ? 'done' : 'revert'
  }

  /** The members after Change members: the rows, and the names not in the study still ticked. One undo step. */
  setMembers(id: number, rows: readonly number[], absent: readonly string[]): boolean {
    if (!this.find(id)) return false
    if (!this.#cfg.save({ kind: 'members', id, rows: [...rows], absent: [...absent] }, SELECTION_UNDO.members)) return false
    this.task = null
    return true
  }

  /** Deletes a saved selection at once; plots that showed it show every row. One undo step, "Delete <name>". */
  remove(id: number): boolean {
    const gone = this.find(id)
    if (!gone) return false
    if (!this.#cfg.save({ kind: 'delete', id }, `Delete ${gone.name}`)) return false
    this.close()
    return true
  }

  /** Esc: a task holding work focuses its Cancel; else the task ends, then the page. False: nothing to end. */
  escape(): boolean {
    if (this.task) {
      if (!this.guard.hold()) this.task = null
      return true
    }
    if (this.openId !== null) {
      this.openId = null
      return true
    }
    return false
  }

  /** How many plots show this selection (each plot names at most one per axis). */
  plotsUsing(id: number): number {
    let n = 0
    for (const used of this.#cfg.reservedIds?.() ?? []) if (used === id) n++
    return n
  }

  /** Ids are never reused: a plot pointing at a deleted selection must not pick up a new one. */
  #nextId(): number {
    let max = 0
    for (const s of this.list) max = Math.max(max, s.id)
    for (const id of this.#cfg.reservedIds?.() ?? []) max = Math.max(max, id)
    return max + 1
  }
}
