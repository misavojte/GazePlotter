import { isTextField, resolveWorkspaceShortcut, type ShortcutKey } from '../keys'
import type { ToastAction } from '$lib/toaster/types'
import type { Surface } from './undoRedoState.svelte'

/**
 * Undo and Redo, decided in one place. The workspace history is one stack
 * (the bus's); what may take a step of it now depends on what is in front
 * and what is going on there:
 *
 * - the front surface: the workspace when no dialog is open, a library when
 *   its dialog is in front; any other dialog in front takes none;
 * - a held gesture (a drag, a trim, a scrub): none, until it ends;
 * - a task: a pick-only one (Join, Rename several, a selection's members)
 *   takes none; one that makes steps (drawing an outline) walks its own
 *   steps and stops at its start, and its Cancel takes them all back, which
 *   one Redo brings again;
 * - a focused text or number field keeps Cmd+Z, Shift+Cmd+Z and Ctrl+Y for
 *   its own typing (Enter commits a name or number and leaves the field).
 *
 * A surface's {@link HistoryScope} holds its gestures, its task and the
 * toasts that offer Undo or Redo of one of its steps; the {@link HistoryRouter}
 * picks the scope in front and reads the keys. Every Undo and Redo (header
 * buttons, keys, a toast's Undo) goes through them.
 *
 * Invariant: a scope in a task (`inTask`) is placed (its dialog is open)
 * and its task's start is still on the history. Closing the dialog ends
 * the task as Done does, and every history move the task did not make (a
 * step from another library, a load, a workspace Undo) ends it too.
 */

/** How a step lands: on what it changed, staying where the screen is (inside a task), or quietly (a Cancel). */
export type StepLanding = 'land' | 'stay' | 'quiet'

/** A surface's way into the history: where it stands, and one step each way with its landing. */
export interface HistoryStepper {
  /** The step Undo would take, as its chain id; null when there is none. */
  undoHead(): number | null
  /** The step Redo would replay; null when there is none. */
  redoHead(): number | null
  /** The step as the Undo button names it ("Undo rename"); null when it has no name. */
  undoLabel(): string | null
  redoLabel(): string | null
  undo(landing: StepLanding): void
  redo(landing: StepLanding): void
}

/**
 * A running task that makes steps (a drawing task). Its own steps not yet
 * in the history (a polygon's placed corners) come first, newest last; the
 * history steps it made follow its outline (an undone draw returns it to Draw).
 */
export interface TaskSteps {
  /** The newest own step, as Undo names it ("Place corner"); null when none. */
  undoLabel(): string | null
  /** The own step Redo would place again; null when none. */
  redoLabel(): string | null
  undo(): void
  redo(): void
  /** A history step made since the task began was taken back (`id`, its chain id). */
  undone(id: number): void
  /** One was replayed. */
  redone(id: number): void
}

/** "Undo" + "Delete Price tag" reads "Undo delete Price tag": only the first letter drops its capital, names keep theirs. */
export function stepTitle(verb: 'Undo' | 'Redo', name: string | null): string | null {
  return name ? `${verb} ${name.charAt(0).toLowerCase()}${name.slice(1)}` : null
}

interface RunningTask {
  steps: TaskSteps
  /** The step Undo would have taken when it began: Undo stops there. */
  floor: number | null
  /** The step Redo would have replayed then: a step from before the task, never replayed inside it. */
  redoFloor: number | null
}

/** One surface's Undo and Redo: its gestures, its task, its stepper, its Undo toasts. */
export class HistoryScope {
  #holds = $state(0)
  #task = $state.raw<RunningTask | null>(null)
  /** The steps the last Cancel took back: one Redo brings them all again. */
  #cancelled: { first: number; count: number } | null = null
  /** The router it is placed in (its dialog is open); the workspace's always is. */
  #router = $state.raw<HistoryRouter | null>(null)
  /** Toasts offering Undo or Redo of one step (`chain`), each with its way out. */
  readonly #notices = new Set<{ chain: number; verb: 'undo' | 'redo'; dismiss: () => void }>()

  /**
   * `picking`: a task runs that makes no step (a pick-only task); history
   * is off while it runs, unless it began with {@link beginTask}.
   * `leave`: ends whatever task runs here as Done does (its steps stay,
   * unfinished work goes), for when its dialog closes or the history moves
   * under it.
   */
  constructor(
    readonly stepper: HistoryStepper,
    private readonly picking: () => boolean = () => false,
    private readonly leave: () => void = () => {}
  ) {}

  get canUndo(): boolean {
    if (this.#holds > 0) return false
    const task = this.#task
    if (task) return task.steps.undoLabel() !== null || this.#taskUndo(task)
    return !this.picking() && this.stepper.undoHead() !== null
  }

  get canRedo(): boolean {
    if (this.#holds > 0) return false
    const task = this.#task
    if (task) return task.steps.redoLabel() !== null || this.#taskRedo(task)
    return !this.picking() && this.stepper.redoHead() !== null
  }

  /** What Undo takes, named ("Undo rename", "Undo place corner"); null when it cannot or the step has no name. */
  get undoLabel(): string | null {
    if (!this.canUndo) return null
    const own = this.#task?.steps.undoLabel() ?? null
    return own !== null ? stepTitle('Undo', own) : this.stepper.undoLabel()
  }

  get redoLabel(): string | null {
    if (!this.canRedo) return null
    const own = this.#task?.steps.redoLabel() ?? null
    return own !== null ? stepTitle('Redo', own) : this.stepper.redoLabel()
  }

  /** Whether a task that makes steps runs (begun with {@link beginTask}). */
  get inTask(): boolean {
    return this.#task !== null
  }

  /** The history step Undo takes now; null when it takes none, or takes a task's own step (a corner). */
  get undoStep(): number | null {
    if (!this.canUndo || (this.#task !== null && this.#task.steps.undoLabel() !== null)) return null
    return this.stepper.undoHead()
  }

  /** The history step Redo replays now; null when it replays none, or a task's own step. */
  get #redoStep(): number | null {
    if (!this.canRedo || (this.#task !== null && this.#task.steps.redoLabel() !== null)) return null
    return this.stepper.redoHead()
  }

  /** Whether this scope is the one its router acts on now. */
  get #inFront(): boolean {
    return this.#router !== null && this.#router.front === this
  }

  /**
   * The Undo (or, with `verb` redo, the Redo) of a toast about step
   * `chain`: it shows and acts only while this scope is in front and its
   * next Undo (Redo) takes that step, through the router like every Undo.
   * Once the history moves off that step, or the dialog closes, `dismiss`
   * takes the toast away for good.
   */
  notice(chain: number, dismiss: () => void, verb: 'undo' | 'redo' = 'undo'): ToastAction {
    this.#notices.add({ chain, verb, dismiss })
    const ready = () => this.#inFront && (verb === 'undo' ? this.undoStep : this.#redoStep) === chain
    return {
      label: verb === 'undo' ? 'Undo' : 'Redo',
      onAction: () => {
        if (!ready()) return
        if (verb === 'undo') this.#router?.undo()
        else this.#router?.redo()
      },
      isAvailable: ready,
    }
  }

  /** The router places it (its dialog opened), or lets it go (closed): then any task ends as Done does, and its toasts go. */
  placeIn(router: HistoryRouter | null): void {
    this.#router = router
    if (router !== null) return
    this.#dismiss(() => true)
    this.endAny()
  }

  /** Any task here ends as Done does: a stepped one, a pick-only one. */
  endAny(): void {
    if (this.#task !== null || this.picking()) this.leave()
    this.#task = null
  }

  /** The history moved: a toast whose step is no longer this scope's next Undo (Redo), in front, goes. */
  moved(): void {
    const front = this.#inFront
    const undo = front ? this.stepper.undoHead() : null
    const redo = front ? this.stepper.redoHead() : null
    this.#dismiss(notice => notice.chain !== (notice.verb === 'undo' ? undo : redo))
  }

  #dismiss(gone: (notice: { chain: number; verb: 'undo' | 'redo' }) => boolean): void {
    for (const notice of this.#notices) {
      if (!gone(notice)) continue
      this.#notices.delete(notice)
      notice.dismiss()
    }
  }

  /** Inside a task, Undo takes a history step only one the task made. */
  #taskUndo(task: RunningTask): boolean {
    const head = this.stepper.undoHead()
    return head !== null && head !== task.floor
  }

  /** Inside a task, Redo replays only a step the task made, and none while the task holds newer work of its own. */
  #taskRedo(task: RunningTask): boolean {
    const next = this.stepper.redoHead()
    return next !== null && next !== task.redoFloor && task.steps.undoLabel() === null
  }

  undo(): void {
    if (!this.canUndo) return
    const task = this.#task
    if (task) {
      if (task.steps.undoLabel() !== null) return task.steps.undo()
      const id = this.stepper.undoHead()
      this.stepper.undo('stay')
      if (id !== null) task.steps.undone(id)
      return
    }
    this.#cancelled = null
    this.stepper.undo('land')
  }

  redo(): void {
    if (!this.canRedo) return
    const task = this.#task
    if (task) {
      if (task.steps.redoLabel() !== null) return task.steps.redo()
      const id = this.stepper.redoHead()
      this.stepper.redo('stay')
      if (id !== null) task.steps.redone(id)
      return
    }
    const cancelled = this.#cancelled
    this.#cancelled = null
    if (cancelled && this.stepper.redoHead() === cancelled.first) {
      for (let i = 1; i < cancelled.count; i++) this.stepper.redo('quiet')
      this.stepper.redo('land')
      return
    }
    this.stepper.redo('land')
  }

  /**
   * A gesture starts (a press that drags, trims or scrubs): Undo and Redo
   * do nothing until the returned release runs (at up or cancel). Releasing
   * twice is harmless.
   */
  hold(): () => void {
    this.#holds++
    let held = true
    return () => {
      if (!held) return
      held = false
      this.#holds--
    }
  }

  /** A task that makes steps begins: Undo and Redo walk its steps from here. */
  beginTask(steps: TaskSteps): void {
    this.#task = { steps, floor: this.stepper.undoHead(), redoFloor: this.stepper.redoHead() }
    this.#cancelled = null
  }

  /** The task ends, keeping its steps (a commit, Done), or ends having made none. */
  endTask(): void {
    this.#task = null
  }

  /** Cancel: every step the task made is taken back, newest first, quietly, and the task ends. One Redo brings them all again. */
  cancelTask(): void {
    const task = this.#task
    this.#task = null
    if (!task) return
    let count = 0
    for (let head = this.stepper.undoHead(); head !== null && head !== task.floor; ) {
      this.stepper.undo('quiet')
      const next = this.stepper.undoHead()
      // A step that would not go back ends the walk.
      if (next === head) break
      head = next
      count++
    }
    const first = this.stepper.redoHead()
    this.#cancelled = count > 0 && first !== null ? { first, count } : null
  }
}

/** A key press as the router reads it (a KeyboardEvent is one). */
export interface HistoryKey extends ShortcutKey {
  readonly target: object | null
  readonly defaultPrevented: boolean
  preventDefault(): void
}

/** What the router reads of the dialogs: the one in front, if any. */
export interface FrontDialog {
  readonly activeModal: { readonly id: number } | null
}

/**
 * The one way in for Undo and Redo: the workspace's header, a library's
 * header, Cmd+Z, Shift+Cmd+Z and Ctrl+Y, and every toast's Undo. It acts on
 * the scope in front: the workspace's with no dialog open, a library's when
 * its dialog is in front (placed with {@link place}), none under any other
 * dialog or while a load replaces the workspace.
 */
export class HistoryRouter {
  /** Each open library dialog's placement (one object per place call), by dialog id. */
  #placed = $state.raw<ReadonlyMap<number, { scope: HistoryScope }>>(new Map())

  constructor(
    readonly workspace: HistoryScope,
    private readonly dialogs: FrontDialog,
    private readonly busy: () => boolean
  ) {
    workspace.placeIn(this)
  }

  /** The scope Undo and Redo act on now, or null when none may. */
  get front(): HistoryScope | null {
    if (this.busy()) return null
    const dialog = this.dialogs.activeModal
    return dialog === null ? this.workspace : (this.#placed.get(dialog.id)?.scope ?? null)
  }

  /** Where a step made now is made: in Prepare while any library dialog is open (under another dialog too), else on the workspace. */
  get surface(): Surface {
    return this.#placed.size > 0 ? 'prepare' : 'workspace'
  }

  get canUndo(): boolean {
    return this.front?.canUndo ?? false
  }

  get canRedo(): boolean {
    return this.front?.canRedo ?? false
  }

  get undoLabel(): string | null {
    return this.front?.undoLabel ?? null
  }

  get redoLabel(): string | null {
    return this.front?.redoLabel ?? null
  }

  undo(): void {
    this.front?.undo()
  }

  redo(): void {
    this.front?.redo()
  }

  /**
   * A library's scope, in front whenever its dialog (`dialogId`) is.
   * Returns the removal, for when the dialog goes: its task ends as Done
   * does, and its Undo toasts go.
   */
  place(dialogId: number, scope: HistoryScope): () => void {
    const placement = { scope }
    this.#placed = new Map(this.#placed).set(dialogId, placement)
    scope.placeIn(this)
    return () => {
      if (this.#placed.get(dialogId) === placement) {
        const next = new Map(this.#placed)
        next.delete(dialogId)
        this.#placed = next
      }
      // The library closes unless it is open again (a dialog that took the id over may show it).
      for (const other of this.#placed.values()) if (other.scope === scope) return
      scope.placeIn(null)
    }
  }

  /**
   * The history moved: a step made, taken back or replayed, or the history
   * replaced (the bus says so after each). Only the scope in front moves
   * it, so a task in any other scope ends as Done does before its start
   * can leave the history; an Undo toast whose step is no longer next goes.
   */
  moved(): void {
    const front = this.front
    for (const { scope } of this.#placed.values()) {
      if (scope !== front && scope.inTask) scope.endAny()
      scope.moved()
    }
    this.workspace.moved()
  }

  /**
   * Cmd+Z, Shift+Cmd+Z and Ctrl+Y: true when the key was a history key and
   * went to the history (its default prevented). A focused text or number
   * field keeps them for its own typing; under a dialog that is no library
   * the key does nothing here.
   */
  key(event: HistoryKey): boolean {
    if (event.defaultPrevented) return false
    const shortcut = resolveWorkspaceShortcut(event)
    if (shortcut !== 'undo' && shortcut !== 'redo') return false
    if (isTextField(event.target)) return false
    const front = this.front
    if (!front) return false
    event.preventDefault()
    if (shortcut === 'undo') front.undo()
    else front.redo()
    return true
  }
}
