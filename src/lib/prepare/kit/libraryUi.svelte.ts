import type { ToastState } from '$lib/toaster/toastState.svelte'
import Merge from 'lucide-svelte/icons/merge'
import Replace from 'lucide-svelte/icons/replace'
import ArrowDownAZ from 'lucide-svelte/icons/arrow-down-a-z'
import ArrowUpZA from 'lucide-svelte/icons/arrow-up-z-a'
import type { MenuItem } from '$lib/context-menu'
import { takenWords } from '$lib/data/library/words'
import { matches, namePattern, newNamePattern, readName, type NamePattern, type PatternPiece, type PatternRead } from '$lib/data/library/format'
import { renameByPattern } from '$lib/data/library/namedItems'
import { nameKey, writtenName } from '$lib/data/parts/table'
import type { KitCommand, KitGroups, KitHistoryStep, KitItem, KitOutcome, KitSelection, ListLibraryData } from './libraryData'
import type { PickItem } from '$lib/shared/components/steps/pick'
import { SavedSelections } from './savedSelections.svelte'
import { TaskGuard } from './taskGuard'
import { sortedKeys } from './order'
import type { PageLink } from './PageLinks.svelte'
import { JoinTask, RenameNamesTask } from './tasks.svelte'
import { HistoryScope, type StepLanding } from '$lib/workspace/commands/historyRouter.svelte'
import type { TakenStep } from '$lib/data/library/stepLog'

/** What a library needs of the app's Toaster: refusals, and notices about changes whose result leaves the view. */
export type Notices = Pick<ToastState, 'addWarning' | 'addSuccess' | 'remove' | 'lift'>

/** The list's Find field shows above this many rows. */
export const FIND_FROM = 12

/** The tasks NamedTask runs for every library (tasks.svelte.ts): Join, Rename several. */
export type KitTask = JoinTask | RenameNamesTask

/** Whether a command is the change of one saved selection (a library's own commands never take its kind). */
function isSelectionCommand(command: unknown): command is Extract<KitCommand, { kind: 'selection' }> {
  return typeof command === 'object' && command !== null && 'kind' in command && command.kind === 'selection' && 'edit' in command
}

/** The keys of an item's page and of a library's own screen (`place`). What opens one carries its key (`data-opens`), so the focus finds it again on the way back. */
export const itemKey = (id: number): string => `item:${id}`
/** A library's own screen: a name, or a view with what it shows (fixed words, numbers, number lists, a trial). */
export type ScreenValue = string | { readonly [field: string]: string | number | null | readonly number[] }
export const screenKey = (screen: ScreenValue): string =>
  typeof screen === 'string'
    ? `screen:${screen}`
    : `screen:${Object.keys(screen)
        .sort()
        .map(field => `${field}=${String(screen[field])}`)
        .join(';')}`

/** Whether a running task is NamedTask's (else the library's own). */
export function isKitTask<T extends { kind: string }>(task: KitTask | T): task is KitTask {
  return task.kind === 'join' || task.kind === 'rename-names'
}

/** What a library's right side previews of a running Join: the rows that join, and the row they join into (null: none chosen yet, or a new name). */
export interface JoinPreview {
  ids: readonly number[]
  into: number | null
}

/**
 * A running Join as its answers stand: the rows picked, what they join
 * into (a row, or with keep a new name), the rows that join (the picks
 * but the one joined into), whether they stay as items too (null: not
 * chosen yet; false where the library keeps no parts), and what the join
 * changes beyond the rows.
 */
export interface RunningJoin {
  picked: readonly number[]
  into: number | string | null
  joining: readonly number[]
  keep: boolean | null
  note: string | null
}

/** One name Rename several catches: what each gap caught, and what it becomes (null until Change to is typed), with the name it joins when it lands on a name another row has or gets. */
export interface RenameRow<I> {
  item: I
  read: PatternRead
  becomes: string | null
  joins: string | null
}

/**
 * A running Rename several as its two fields stand: the pattern and the new
 * name read into pieces, why nothing can change (`problem`), the names the
 * pattern catches in list order, those it leaves, the gaps the new name
 * does not use (what they caught is dropped), the counts the commit names,
 * and what the joins change beyond the rows.
 */
export interface RunningRename<I> {
  pattern: NamePattern | null
  to: readonly PatternPiece[] | null
  problem: string | null
  rows: readonly RenameRow<I>[]
  uncaught: readonly I[]
  unused: readonly number[]
  renamed: number
  joins: number
  notes: readonly string[]
}

/** What a change says, read before it is made: a notice when its result leaves the view, and the live region's sentence when it raises none (the notice is said when it does; with neither, "<Undo label> done."). */
export interface ChangeWords {
  notice: string | null
  spoken: string | null
}

/** A change's notice, built once when it is made: the change itself, and what it does that no view shows (`afterWords`). */
interface Notice {
  change: string | null
  after: string | null
}

/** The toast of a notice: on a Redo (`again`) the change reads "Shelf deleted again.", while the after sentence reads as it did the first time. */
function noticeText({ change, after }: Notice, again: boolean): string | null {
  const said = again && change !== null ? change.replace(/\.$/, ' again.') : change
  return [said, after].filter(s => s !== null).join(' ') || null
}

/**
 * What a library shows right now, the same in every library: the shown
 * item (the list holds no selection, a click opens a page), the saved
 * selections and their page or task, the running task (a shared one, or
 * the library's own `T`), a screen of the library's own `S` in place of
 * the list (Eye movements' Classification, an AOI bucket). Data is read and changed only through `data`;
 * every read follows its version. Every change goes through `run`, so a
 * refusal, a notice, Undo and where the screen lands work one way
 * everywhere: a change shows where it happened (a confirm tint, rows
 * gliding after a join or a new order); a toast with Undo only when the
 * library's words say its result leaves the view; the live region says
 * every change once. A refusal is a warning toast that says why.
 *
 * A library with more to show (the AOI library) extends it and overrides
 * the landing hooks.
 */
export class LibraryUi<
  I extends KitItem,
  C extends { kind: string },
  T extends { kind: string } = never,
  O extends KitOutcome = KitOutcome,
  F = number,
  D extends ListLibraryData<I, C, O, F> = ListLibraryData<I, C, O, F>,
  S extends ScreenValue = never,
> {
  readonly data: D
  readonly notices: Notices
  task = $state.raw<KitTask | T | null>(null)
  /** The item last opened, as the id held (a row of a lead-id library): its data shows on the right. Null when none was opened, or after its item went. */
  picked = $state<number | null>(null)
  /** Its page stands where the list was. */
  pageOpen = $state(false)
  #screen = $state.raw<S | null>(null)
  /** Told when the user opens a row's page (Stimuli: the stimulus shown is the one the other libraries open on). */
  onopen: ((id: number) => void) | null = null
  /** While a task runs, the row last tapped in it: its data shows on the right, the page underneath stays. */
  peek = $state<number | null>(null)
  readonly selections: SavedSelections
  /**
   * Its Undo and Redo, which the history router acts on while its dialog is
   * in front: off while a pick-only task runs (Join, Rename several, a
   * selection's members) or a gesture is held; a task that makes steps
   * begins its own scope there (`history.beginTask`).
   */
  readonly history: HistoryScope
  /** Esc on a running task holding work focuses its Cancel. */
  readonly guard = new TaskGuard(text => this.say(text))
  /** The object a commit landed on ("row:12", "field:name", "rule"), with a stamp: its surface plays the confirm tint. */
  confirmed = $state.raw<{ target: string; stamp: number } | null>(null)
  /** Rows a join or a new plot order just moved glide to their places. */
  moving = $state(false)
  /** The live region's sentence. */
  spoken = $state('')
  /** The list's Find text. */
  find = $state('')
  #group = $state<number | null>(null)
  #confirms = 0
  #tick = $state(0)
  #movingTimer: ReturnType<typeof setTimeout> | undefined
  /** The words of the notices changes made here raised, by their step's chain id: a Redo may raise them again. */
  readonly #notices = new Map<number, Notice>()
  /** Where a step another library made lands: that library opens on it. */
  readonly #away: (step: TakenStep) => void
  /** The gesture under way (a drag, a trim, a scrub, an arrow nudge): what Esc does to it, and the end of its hold. */
  #gesture: { cancel: () => void; release: () => void } | null = null
  readonly version = $derived.by(() => {
    void this.#tick
    return this.data.version
  })

  readonly items = $derived.by((): readonly I[] => {
    void this.version
    return this.data.items()
  })

  /** What the list can be narrowed to, as its head's menu offers it. */
  readonly groups = $derived.by((): readonly KitGroups[] => {
    void this.version
    return this.data.groups?.() ?? []
  })

  /** The value the list is narrowed to ("Group: A"), by its id, so a new name keeps it; null for all, also once the value is gone. */
  readonly group = $derived.by((): { id: number; label: string; ids: readonly number[] } | null => {
    for (const { heading, entries } of this.groups) {
      const entry = entries.find(e => e.id === this.#group)
      if (entry) return { ...entry, label: `${heading}: ${entry.label}` }
    }
    return null
  })

  /** The items the list shows: those of the chosen group that Find matches. */
  readonly listed = $derived.by((): readonly I[] => {
    const within = this.group ? new Set(this.group.ids) : null
    const { find } = this
    if (!within && find === '') return this.items
    return this.items.filter(i => (within?.has(i.id) ?? true) && (find === '' || matches(i.name, find)))
  })

  readonly savedSelections = $derived.by((): readonly KitSelection[] => {
    void this.version
    return this.data.selections()
  })

  /** The items as the kit's pick steps and the selection page list them. */
  readonly pickItems = $derived.by((): PickItem<number>[] => this.items.map(i => ({ key: i.id, name: i.name, swatch: i.color })))

  /** The running Join as its answers stand (NamedTask asks them; the right side previews it); null while none runs. A locked item (Fixation) is never joined. */
  readonly join = $derived.by((): RunningJoin | null => {
    const task = this.task
    if (!(task instanceof JoinTask)) return null
    const open = this.items.filter(i => this.data.lockedReason(i) === null)
    const keep = this.data.keepsParts ? task.keep : false
    const byName = task.byName.trim()
    // Join into another joins its one item; Join several the rows tapped, else those Pick by name matches.
    const picked = task.pick ? open.filter(i => task.tapped.get(i.id) ?? (byName !== '' && matches(i.name, byName))).map(i => i.id) : task.ids.slice(0, 1)
    let into: number | string | null = null
    if (keep) {
      const name = writtenName(task.intoName)
      into = name === '' ? null : (open.find(i => nameKey(i.name) === nameKey(name))?.id ?? name)
    } else if (task.chosen !== null && (!task.pick || picked.includes(task.chosen))) into = task.chosen
    const joining = picked.filter(id => id !== into)
    const note = keep || typeof into !== 'number' || joining.length === 0 ? null : (this.data.joinNote?.(joining, into) ?? null)
    return { picked, into, joining, keep, note }
  })

  /** The running Rename several as its fields stand (NamedTask asks them; the right side shows what each name becomes); null while none runs. A locked item (Fixation) is never renamed. */
  readonly renaming = $derived.by((): RunningRename<I> | null => {
    const task = this.task
    if (!(task instanceof RenameNamesTask)) return null
    const open = this.items.filter(i => this.data.lockedReason(i) === null)
    const pattern = namePattern(task.pattern)
    const typedTo = task.patternTo.trim() !== ''
    const built = pattern && typedTo ? newNamePattern(task.patternTo, pattern.gaps.length) : null
    const result = renameByPattern(open, task.pattern, task.patternTo)
    const moved = new Map(result.moves.map(m => [m.row, m.to] as const))
    // The row that keeps a name the rename joins rows into: the one holding it now, else the first renamed to it.
    const keeper = (name: string): I | null =>
      open.find(i => i.name === name && !moved.has(i)) ?? result.moves.find(m => m.to === name && result.renamed.some(r => r.from === m.row.name))?.row ?? null
    const rows: RenameRow<I>[] = []
    const uncaught: I[] = []
    for (const item of open) {
      const read = pattern ? readName(pattern, item.name) : null
      if (!read) {
        uncaught.push(item)
        continue
      }
      const to = moved.get(item)
      const group = to === undefined ? undefined : result.joined.find(j => j.from.includes(item.name))
      rows.push({ item, read, becomes: built && built.problem === null ? (to ?? item.name) : null, joins: group ? group.into : null })
    }
    const used = new Set((built?.pieces ?? []).flatMap(p => ('gap' in p ? [p.gap] : [])))
    const unused = built && built.problem === null ? (pattern?.gaps ?? []).map((_, i) => i + 1).filter(g => !used.has(g)) : []
    const notes = result.joined.flatMap(j => {
      const kept = keeper(j.into)
      const from = result.moves.filter(m => j.from.includes(m.row.name) && m.row !== kept).map(m => m.row.id)
      const note = kept && from.length > 0 ? (this.data.joinNote?.(from, kept.id) ?? null) : null
      return note ? [note] : []
    })
    return {
      pattern,
      to: built?.pieces ?? null,
      problem: built?.problem ?? null,
      rows,
      uncaught,
      unused,
      renamed: result.renamed.length,
      joins: result.moves.length - result.renamed.length,
      notes: [...new Set(notes)],
    }
  })

  /**
   * `data` as both D and the list contract, so `new LibraryUi(data, …)`
   * infers the row, command and focus types from it. `away`: where an Undo
   * or Redo of another library's step lands (Prepare opens that library);
   * a library on its own lands nowhere else.
   */
  constructor(data: D & ListLibraryData<I, C, O, F>, notices: Notices, reservedIds: () => Iterable<number> = () => [], away: (step: TakenStep) => void = () => {}) {
    this.data = data
    this.notices = notices
    this.#away = away
    this.selections = new SavedSelections({
      selections: () => this.savedSelections,
      save: (edit, undoLabel) => this.run({ kind: 'selection', edit, undoLabel }, { stay: true }).ok,
      reservedIds,
      taken: () => this.data.takenNames?.() ?? [],
      guard: this.guard,
    })
    // Every read follows `version`, so the header's Undo and Redo follow each change.
    const read = <R>(value: () => R): R => {
      void this.version
      return value()
    }
    this.history = new HistoryScope(
      {
        undoHead: () => read(() => this.data.history.undoHead()),
        redoHead: () => read(() => this.data.history.redoHead()),
        undoLabel: () => read(() => this.data.history.undoLabel()),
        redoLabel: () => read(() => this.data.history.redoLabel()),
        undo: landing => this.#undo(landing),
        redo: landing => this.#redo(landing),
      },
      () => this.task !== null || this.selections.task !== null,
      () => {
        this.selections.leaveTask()
        this.leaveTask()
      }
    )
  }

  /** The item a row id names. */
  item(id: number): I | null {
    return this.items.find(i => i.id === id) ?? null
  }

  /** The id of the item opened (its held row resolved, so a join keeps it open on the result); null when none is, or its item is gone. */
  get shownId(): number | null {
    const held = this.picked
    if (held === null) return null
    const id = this.data.itemOf?.(held) ?? held
    return this.items.some(i => i.id === id) ? id : null
  }

  /** A screen of the library's own stands where the list was; null when none does, also once what it shows is gone. */
  get screen(): S | null {
    const screen = this.#screen
    return screen !== null && this.stands(screen) ? screen : null
  }
  set screen(screen: S | null) {
    this.#screen = screen
  }

  /** Whether what a screen of the library's own shows is still in the data. */
  protected stands(_screen: S): boolean {
    return true
  }

  /** After a change, an undo or a redo: a page, a screen or a group whose object is gone gives way to the list, and is let go, so its return does not reopen it. */
  #forgetGone(): void {
    if (this.screen === null) this.#screen = null
    if (this.group === null) this.#group = null
    if (this.picked === null || this.shownId !== null) return
    this.picked = null
    this.pageOpen = false
  }

  /** Whether the list shows its Find field: only a long list does. */
  get findShown(): boolean {
    return this.items.length > FIND_FROM
  }

  /** After a change, an undo or a redo that leaves the list too short for Find: its text goes with its field, so no hidden filter narrows the list. */
  #dropHiddenFind(): void {
    if (this.find !== '' && !this.findShown) this.find = ''
  }

  /** A page within the item's page (an AOI's outline), by key: it stands one level deeper. Null when none does. */
  get subpage(): string | null {
    return null
  }

  /** What the left shows, the library's one place: its key, and how deep it stands (the list 0). */
  get place(): { key: string; depth: number } {
    const shown = this.pageOpen ? this.shown : null
    const under =
      this.screen !== null
        ? { key: screenKey(this.screen), depth: this.pageOpen ? 2 : 1 }
        : shown
          ? this.subpage !== null
            ? { key: `${itemKey(shown.id)}:${this.subpage}`, depth: 2 }
            : { key: itemKey(shown.id), depth: 1 }
          : { key: 'list', depth: 0 }
    if (this.task) return { key: `task:${this.task.kind}`, depth: under.depth + 1 }
    if (this.selections.task) return { key: 'selection-task', depth: 2 }
    if (this.selections.open) return { key: `selection:${this.selections.open.id}`, depth: 1 }
    return under
  }

  /** A task runs, a selection's included: it waits for its Cancel or its end, wherever the library is opened from. */
  get busy(): boolean {
    return this.task !== null || this.selections.task !== null
  }

  /** The item whose page opens on the left. */
  get shown(): I | null {
    const id = this.shownId
    return id === null ? null : this.item(id)
  }

  /** The item whose data shows on the right: the row tapped in a task, else the item last opened. */
  get dataItem(): I | null {
    const peek = this.peek
    return (peek !== null ? this.item(peek) : null) ?? this.shown
  }

  /** Actions: the shared work on the whole list (Join several…, Rename several…, the two sorts). */
  listMenu(): MenuItem[] {
    const items = this.items
    const open = items.filter(i => this.data.lockedReason(i) === null).length
    const words = this.data.words
    const reason = `Needs at least 2 ${words.many}.`
    const now = items.map(i => i.id)
    const sorted = (how: 'az' | 'za') => sortedKeys(items.map(i => ({ key: i.id, name: i.name })), how)
    const same = (next: number[]) => next.every((k, i) => k === now[i])
    const az = sorted('az')
    const za = sorted('za')
    return [
      { label: 'Join several…', icon: Merge, disabled: open < 2, disabledReason: reason, onAction: () => this.start(new JoinTask([], null, true)) },
      { label: 'Rename several…', icon: Replace, disabled: open < 1, disabledReason: `No ${words.one} can be renamed.`, onAction: () => this.start(new RenameNamesTask()) },
      { isDivider: true },
      { label: 'Sort A to Z', icon: ArrowDownAZ, disabled: now.length < 2 || same(az), disabledReason: now.length < 2 ? reason : 'Already A to Z.', onAction: () => this.reorder(az) },
      { label: 'Sort Z to A', icon: ArrowUpZA, disabled: now.length < 2 || same(za), disabledReason: now.length < 2 ? reason : 'Already Z to A.', onAction: () => this.reorder(za) },
    ]
  }

  /** What every item's page offers before the library's own links: Join into another, or why not. */
  itemLinks(item: I): PageLink[] {
    const words = this.data.words
    const locked = this.data.lockedReason(item)
    const joinable = this.items.some(i => i.id !== item.id && this.data.lockedReason(i) === null)
    return [
      {
        label: `Join into another ${words.one}…`,
        icon: Merge,
        onclick: () => this.start(new JoinTask([item.id], null, false)),
        reason: locked ?? (joinable ? null : `${item.name} is the only ${words.one}.`),
      },
    ]
  }

  /** A new plot order: a row dragged or a sort, one undo step "Change order". */
  reorder(ids: readonly number[]): void {
    this.run({ kind: 'reorder', ids })
  }

  /** Narrows the list to a value of `groups`; null: back to all. */
  chooseGroup(id: number | null): void {
    this.moveOn()
    this.selections.close()
    this.#group = id
  }

  /** Leaving a screen for another: what the last one confirmed stops tinting, and the library's own screen closes. */
  protected moveOn(): void {
    this.confirmed = null
    this.screen = null
  }

  /** A screen of the library's own in place of the list, or over the page it was opened from. */
  showScreen(screen: S): void {
    this.moveOn()
    this.task = null
    this.peek = null
    this.selections.close()
    this.screen = screen
  }

  /** Back from the library's own screen to what it covered. */
  closeScreen(): void {
    this.moveOn()
  }

  /** A click on a row: its page stands where the list was, its data on the right. */
  open(id: number): void {
    this.moveOn()
    this.task = null
    this.peek = null
    this.selections.close()
    this.picked = id
    this.pageOpen = true
    this.onopen?.(id)
  }

  /** Back to the list; the right keeps showing the item last opened. */
  closePage(): void {
    this.moveOn()
    this.pageOpen = false
  }

  /** One sentence to the live region (a zero-width toggle so the same words are said again). */
  say(text: string): void {
    this.spoken = this.spoken === text ? `${text}​` : text
  }

  /** The confirm tint on one object ("row:12", "field:name", "field:colour", "rule"). */
  confirmOn(target: string): void {
    this.confirmed = { target, stamp: ++this.#confirms }
  }

  /** The stamp for an object's confirm tint: a number right after its commit, else null. */
  confirmFor(target: string): number | null {
    const c = this.confirmed
    return c && c.target === target ? c.stamp : null
  }

  // ── Doing ────────────────────────────────────────────────────────────────

  /** What a change says (read before it is made): a removal toasts with Undo in every library. */
  protected wordsOf(command: KitCommand | C): ChangeWords {
    return { notice: this.selectionDeleted(command) ?? this.data.notice?.(command) ?? null, spoken: null }
  }

  /** "Shelf deleted." when the change deletes a saved selection (named as it was before the change). */
  protected selectionDeleted(command: KitCommand | C): string | null {
    if (!isSelectionCommand(command) || command.edit.kind !== 'delete') return null
    const id = command.edit.id
    const gone = this.data.selections().find(s => s.id === id)
    return gone ? `${gone.name} deleted.` : null
  }

  /**
   * Runs one change. Done: it shows where it happened (unless `stay`), a
   * neutral toast with Undo when its words carry a notice, and the live
   * region says it. Refused: a warning that says why; nothing changed.
   */
  run(command: KitCommand | C, options: { stay?: boolean } = {}): O {
    const words = this.wordsOf(command)
    const after = this.data.afterWords?.(command) ?? null
    // Where it lands is read before it is made: the data plans it on the list as it is.
    const landing = this.data.landing?.(command) ?? null
    const outcome = this.data.apply(command)
    this.#tick++
    const result: KitOutcome = outcome
    if (!result.ok) {
      this.refuse(result.reason)
      return outcome
    }
    const chain = this.data.history.undoHead()
    const notice: Notice = { change: words.notice, after: after?.() ?? null }
    const text = noticeText(notice, false)
    if (text !== null && chain !== null) this.#notify(chain, notice)
    this.say(text ?? words.spoken ?? `${result.undoLabel} done.`)
    if (command.kind === 'join' || command.kind === 'reorder') this.#glide()
    this.#forgetGone()
    this.#dropHiddenFind()
    this.landRun(command, outcome, options.stay ?? false, landing)
    return outcome
  }

  /** Where a done change lands: the item the data says (a join on the item joined into, a part made its own on its new item); its row tints. */
  protected landRun(command: KitCommand | C, _outcome: O, _stay: boolean, landing: number | null): void {
    let landed = landing
    if (landed === null && command.kind === 'join' && 'into' in command) {
      const into = command.into
      if (typeof into === 'number') landed = into
      else if (typeof into === 'string') landed = this.items.find(i => nameKey(i.name) === nameKey(into))?.id ?? null
    }
    if (landed === null) return
    this.selections.close()
    this.picked = landed
    this.confirmOn(`row:${landed}`)
  }

  /** A refused change, or a key with nothing to act on: a warning that says why, with at most one action. Nothing changed. */
  refuse(reason: string, action: { label: string; onAction: () => void } | null = null): void {
    this.notices.addWarning(reason, action ?? undefined)
  }

  /** Rows glide for a moment after a commit that moved them. */
  #glide(): void {
    clearTimeout(this.#movingTimer)
    this.moving = true
    this.#movingTimer = setTimeout(() => (this.moving = false), 400)
  }

  /** The item other than `id` that holds `name` (one `nameKey`), so a rename to it is a join; a case-only change of its own name is a rename. */
  protected takenBy(id: number, name: string): I | null {
    const key = nameKey(name)
    return this.items.find(i => i.id !== id && nameKey(i.name) === key) ?? null
  }

  /**
   * A new name typed on an item's page. A free name renames at once (its
   * field tints); a taken one is refused with a warning whose Join opens
   * Join at its Check (unless the owner is locked, which says why instead).
   */
  rename(id: number, to: string, via: 'enter' | 'blur'): 'done' | 'keep' | 'revert' {
    const owner = this.takenBy(id, to)
    if (owner) {
      if (via === 'enter') {
        const locked = this.data.lockedReason(owner)
        if (locked !== null) this.refuse(locked)
        else this.refuse(takenWords(writtenName(to)), { label: 'Join', onAction: () => this.start(new JoinTask([id], owner.id, false)) })
      }
      return 'keep'
    }
    if (!this.run({ kind: 'rename', id, to }, { stay: true }).ok) return 'revert'
    this.confirmOn('field:name')
    return 'done'
  }

  start(task: KitTask | T): void {
    this.selections.close()
    this.peek = null
    this.task = task
  }

  /** The task ends, keeping what it did (a commit, Done). */
  leaveTask(): void {
    this.task = null
    this.peek = null
    this.history.endTask()
  }

  /**
   * Cancel, a crumb and Esc: the task ends and every step it made is taken
   * back, newest first, without a word. One Redo brings them all again.
   * A task that made no step just ends.
   */
  cancelTask(): void {
    this.history.cancelTask()
    this.leaveTask()
  }

  /**
   * A notice for step `chain` ({@link noticeText}). Its Undo is the history
   * scope's: through the router, only while that step is next, and the
   * toast goes once the history moves off it.
   */
  #notify(chain: number, notice: Notice, again = false): void {
    const text = noticeText(notice, again)
    if (text === null) return
    let toast = 0
    toast = this.notices.addSuccess(text, this.history.notice(chain, () => this.notices.remove(toast)))
    this.#notices.set(chain, notice)
  }

  /**
   * One step back, as the history scope takes it: it says what it took
   * back and lands on what it changed, unless it stays (inside a task) or
   * is quiet (a Cancel).
   */
  #undo(landing: StepLanding): void {
    const step = this.data.history.undo()
    this.#tick++
    this.#forgetGone()
    this.#dropHiddenFind()
    if (!step || landing === 'quiet') return
    this.say(`${step.label} undone.`)
    if (landing === 'land') this.#landStep(step)
  }

  /** One step forward, landing like Undo; a result still out of view after landing raises its notice with "again". */
  #redo(landing: StepLanding): void {
    const step = this.data.history.redo()
    this.#tick++
    this.#forgetGone()
    this.#dropHiddenFind()
    if (!step) return
    if (landing !== 'quiet') this.say(`${step.label} redone.`)
    if (landing !== 'land') return
    const shown = this.#landStep(step)
    const notice = this.#notices.get(step.chain)
    if (notice !== undefined && shown && this.outOfView(shown)) this.#notify(step.chain, notice, true)
  }

  /** Lands a step here when this library made it (or no library did); another library's opens there. The step as this library shows it, or null. */
  #landStep(step: TakenStep): KitHistoryStep<F> | null {
    if (step.library !== null && step.library !== this.data.library) {
      this.#away(step)
      return null
    }
    return this.land(step)
  }

  /** Where an Undo or Redo of this library's step lands (also when Prepare opened this library for it). */
  land(step: TakenStep): KitHistoryStep<F> {
    this.#dropHiddenFind()
    const shown = { label: step.label, focus: step.focus === null ? null : this.data.focusOf(step.focus) }
    this.landHistory(shown)
    return shown
  }

  /** Where an undo or redo lands: the item it changed, when it is there, is the one held (an open page shows it; a closed one stays closed). */
  protected landHistory(step: KitHistoryStep<F>): void {
    const focus = step.focus
    if (typeof focus === 'number' && this.item(focus)) this.picked = focus
  }

  /** Whether a redone change's result is out of view after landing, so its notice is raised again. */
  protected outOfView(_step: KitHistoryStep<F>): boolean {
    return false
  }

  /**
   * A gesture starts (a row drag, an outline drag, a trim, a scrub): Undo and
   * Redo do nothing until the returned end runs (at its release or its
   * pointercancel; running it twice is harmless). Esc meanwhile cancels the
   * gesture only: `cancel` reverts its preview, and the hold ends.
   */
  grab(cancel: () => void): () => void {
    const gesture = { cancel, release: this.history.hold() }
    this.#gesture = gesture
    return () => {
      gesture.release()
      if (this.#gesture === gesture) this.#gesture = null
    }
  }

  /**
   * Esc climbs one level: a gesture under way (it is cancelled, nothing
   * else), a task (one holding typed or picked work only focuses its
   * Cancel), then a selection's task or page, then the library's own
   * screen or an item's page, then the group the list is narrowed to. False: the library may close, from its list
   * or from `home`, the place another library opened it on.
   */
  escape(home: string | null = null): boolean {
    const gesture = this.#gesture
    if (gesture) {
      this.#gesture = null
      gesture.release()
      gesture.cancel()
      return true
    }
    if (this.task) {
      if (!this.guard.hold()) this.cancelTask()
      return true
    }
    if (home !== null && this.place.key === home) return false
    if (this.selections.escape()) return true
    return this.escapePage()
  }

  /** The library's own screen goes back to what it covered, then an item's page to the list, then a narrowed list to all. */
  protected escapePage(): boolean {
    if (this.screen !== null) {
      this.moveOn()
      return true
    }
    if (this.pageOpen) this.closePage()
    else if (this.group !== null) this.chooseGroup(null)
    else return false
    return true
  }
}
