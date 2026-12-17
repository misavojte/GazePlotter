/**
 * The history router: one place decides what Undo and Redo may take now.
 * The surface in front (workspace, a library's dialog, another dialog), a
 * held gesture, a running task and a focused text field each change the
 * answer; header buttons, keys and toasts all ask the same router.
 */
import { describe, expect, it, vi } from 'vitest'
import { HistoryRouter, HistoryScope, type HistoryKey, type HistoryStepper, type StepLanding, type TaskSteps } from '$lib/workspace/commands/historyRouter.svelte'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { GridState } from '$lib/workspace/grid'
import type { ToastAction } from '$lib/toaster/types'
import { createMockGridStore, createScarfGridItem } from './helpers/workspaceCommandFixtures'
import { makeDataType } from './helpers/dataTypeFixtures'
import { ParticipantLibraryData } from '$lib/data/library/participantLibraryData'
import { LibraryUi } from '$lib/prepare/kit/libraryUi.svelte'

/** A history of named steps (ids 1, 2, ...) that records how each move landed. */
function history() {
  const done: { id: number; name: string }[] = []
  const undone: { id: number; name: string }[] = []
  const moves: string[] = []
  let next = 1
  const stepper: HistoryStepper = {
    undoHead: () => done.at(-1)?.id ?? null,
    redoHead: () => undone.at(-1)?.id ?? null,
    undoLabel: () => (done.length ? `Undo ${done.at(-1)?.name}` : null),
    redoLabel: () => (undone.length ? `Redo ${undone.at(-1)?.name}` : null),
    undo: (landing: StepLanding) => {
      const step = done.pop()
      if (!step) return
      undone.push(step)
      moves.push(`undo ${step.name} ${landing}`)
    },
    redo: (landing: StepLanding) => {
      const step = undone.pop()
      if (!step) return
      done.push(step)
      moves.push(`redo ${step.name} ${landing}`)
    },
  }
  const make = (name: string) => {
    done.push({ id: next++, name })
    undone.length = 0
  }
  return { stepper, make, done, moves }
}

/** A drawing task's own steps: placed corners first, and what it hears of its history steps. */
function drawing() {
  const corners: number[] = []
  const lifted: number[] = []
  const heard: string[] = []
  const steps: TaskSteps = {
    undoLabel: () => (corners.length ? 'Place corner' : null),
    redoLabel: () => (lifted.length ? 'Place corner' : null),
    undo: () => void lifted.push(corners.pop() ?? 0),
    redo: () => void corners.push(lifted.pop() ?? 0),
    undone: id => void heard.push(`undone ${id}`),
    redone: id => void heard.push(`redone ${id}`),
  }
  return { steps, corners, heard }
}

describe('HistoryRouter: the surface in front', () => {
  function setup() {
    const workspace = history()
    const library = history()
    const dialogs: { activeModal: { id: number } | null } = { activeModal: null }
    let busy = false
    const router = new HistoryRouter(new HistoryScope(workspace.stepper), dialogs, () => busy)
    const libraryScope = new HistoryScope(library.stepper)
    workspace.make('Remove plot')
    library.make('Rename')
    return { workspace, library, dialogs, router, libraryScope, setBusy: (on: boolean) => (busy = on) }
  }

  it('acts on the workspace with no dialog open', () => {
    const { router, workspace } = setup()
    expect(router.undoLabel).toBe('Undo Remove plot')
    router.undo()
    expect(workspace.moves).toEqual(['undo Remove plot land'])
  })

  it('acts on a library while its dialog is in front, and on none once it is removed', () => {
    const { router, dialogs, libraryScope, library, workspace } = setup()
    dialogs.activeModal = { id: 7 }
    const remove = router.place(7, libraryScope)
    expect(router.undoLabel).toBe('Undo Rename')
    router.undo()
    expect(library.moves).toEqual(['undo Rename land'])
    expect(workspace.moves).toEqual([])
    remove()
    expect(router.front).toBeNull()
  })

  it('takes nothing while another dialog is in front of the library, and the header shows Undo and Redo disabled', () => {
    const { router, dialogs, libraryScope, library } = setup()
    library.make('Recolour')
    library.stepper.undo('land')
    library.moves.length = 0
    router.place(7, libraryScope)
    dialogs.activeModal = { id: 8 }
    expect(router.front).toBeNull()
    expect(router.canUndo).toBe(false)
    expect(router.canRedo).toBe(false)
    expect(router.undoLabel).toBeNull()
    router.undo()
    router.redo()
    expect(library.moves).toEqual([])
  })

  it('takes nothing while a load replaces the workspace', () => {
    const { router, workspace, setBusy } = setup()
    setBusy(true)
    expect(router.canUndo).toBe(false)
    router.undo()
    expect(workspace.moves).toEqual([])
  })
})

describe('HistoryScope: gestures and tasks', () => {
  it('a held gesture turns Undo and Redo off until it is released; a second release is harmless', () => {
    const h = history()
    h.make('Move')
    const scope = new HistoryScope(h.stepper)
    const release = scope.hold()
    expect(scope.canUndo).toBe(false)
    scope.undo()
    expect(h.moves).toEqual([])
    release()
    release()
    expect(scope.canUndo).toBe(true)
    const a = scope.hold()
    const b = scope.hold()
    a()
    expect(scope.canUndo).toBe(false)
    b()
    expect(scope.canUndo).toBe(true)
  })

  it('a pick-only task turns history off: Undo and Redo show disabled', () => {
    const h = history()
    h.make('Rename')
    h.make('Join')
    h.stepper.undo('land')
    let picking = true
    const scope = new HistoryScope(h.stepper, () => picking)
    expect(scope.canUndo).toBe(false)
    expect(scope.canRedo).toBe(false)
    expect(scope.undoLabel).toBeNull()
    picking = false
    expect(scope.canUndo).toBe(true)
    expect(scope.canRedo).toBe(true)
  })

  it('a drawing task walks its own corners, then its own steps, and stops at its start', () => {
    const h = history()
    h.make('Rename')
    const scope = new HistoryScope(h.stepper, () => true)
    const task = drawing()
    scope.beginTask(task.steps)
    expect(scope.canUndo).toBe(false)
    task.corners.push(1, 2)
    expect(scope.undoLabel).toBe('Undo place corner')
    scope.undo()
    expect(task.corners).toEqual([1])
    expect(scope.redoLabel).toBe('Redo place corner')
    scope.redo()
    expect(task.corners).toEqual([1, 2])
    // The outline is drawn: its corners are in the step now.
    task.corners.length = 0
    h.make('Add outline')
    h.make('Move')
    scope.undo()
    scope.undo()
    expect(task.heard).toEqual(['undone 3', 'undone 2'])
    expect(h.moves).toEqual(['undo Move stay', 'undo Add outline stay'])
    // Rename was made before the task: Undo stops here.
    expect(scope.canUndo).toBe(false)
    scope.redo()
    expect(task.heard.at(-1)).toBe('redone 2')
  })

  it('inside a task, Redo never replays a step undone before it began', () => {
    const h = history()
    h.make('Rename')
    h.stepper.undo('land')
    const scope = new HistoryScope(h.stepper, () => true)
    scope.beginTask(drawing().steps)
    expect(scope.canRedo).toBe(false)
  })

  it('Cancel takes the task steps back quietly, and one Redo brings them all again', () => {
    const h = history()
    h.make('Rename')
    const scope = new HistoryScope(h.stepper)
    scope.beginTask(drawing().steps)
    h.make('Add outline')
    h.make('Move')
    h.make('Rotate')
    scope.cancelTask()
    expect(scope.inTask).toBe(false)
    expect(h.done.map(s => s.name)).toEqual(['Rename'])
    expect(h.moves).toEqual(['undo Rotate quiet', 'undo Move quiet', 'undo Add outline quiet'])
    h.moves.length = 0
    scope.redo()
    expect(h.done.map(s => s.name)).toEqual(['Rename', 'Add outline', 'Move', 'Rotate'])
    expect(h.moves).toEqual(['redo Add outline quiet', 'redo Move quiet', 'redo Rotate land'])
  })

  it('after a Cancel, an Undo first makes Redo one step again', () => {
    const h = history()
    h.make('Rename')
    const scope = new HistoryScope(h.stepper)
    scope.beginTask(drawing().steps)
    h.make('Add outline')
    h.make('Move')
    scope.cancelTask()
    scope.undo()
    h.moves.length = 0
    scope.redo()
    scope.redo()
    expect(h.moves).toEqual(['redo Rename land', 'redo Add outline land'])
  })
})

describe('HistoryRouter.key: the text field rule', () => {
  function keyEvent(init: { code: string; shiftKey?: boolean; target?: object | null }): HistoryKey {
    let prevented = false
    return {
      code: init.code,
      key: '',
      metaKey: false,
      ctrlKey: true,
      shiftKey: init.shiftKey ?? false,
      altKey: false,
      target: init.target ?? null,
      get defaultPrevented() {
        return prevented
      },
      preventDefault: () => (prevented = true),
    }
  }
  function setup() {
    const h = history()
    h.make('Remove plot')
    h.make('Resize')
    h.stepper.undo('land')
    h.moves.length = 0
    const router = new HistoryRouter(new HistoryScope(h.stepper), { activeModal: null }, () => false)
    return { h, router }
  }
  const field = (type: string, value: string) => ({ tagName: 'INPUT', type, value })

  it('Ctrl+Z undoes, Shift+Ctrl+Z and Ctrl+Y redo, and each claims the key', () => {
    const { h, router } = setup()
    for (const init of [{ code: 'KeyZ' }, { code: 'KeyZ', shiftKey: true }, { code: 'KeyY' }]) {
      const event = keyEvent(init)
      expect(router.key(event)).toBe(true)
      expect(event.defaultPrevented).toBe(true)
    }
    expect(h.moves).toEqual(['undo Remove plot land', 'redo Remove plot land', 'redo Resize land'])
  })

  it('a focused text or number field keeps Cmd+Z, Shift+Cmd+Z and Ctrl+Y, whatever it holds (an empty Find box too)', () => {
    const { h, router } = setup()
    const targets = [field('text', 'Shelf'), field('search', ''), field('number', '12'), { tagName: 'TEXTAREA' }, { tagName: 'DIV', isContentEditable: true }]
    for (const target of targets) {
      for (const init of [{ code: 'KeyZ' }, { code: 'KeyZ', shiftKey: true }, { code: 'KeyY' }]) {
        const event = keyEvent({ ...init, target })
        expect(router.key(event)).toBe(false)
        expect(event.defaultPrevented).toBe(false)
      }
    }
    expect(h.moves).toEqual([])
  })

  it('a checkbox or a slider in focus does not keep the keys', () => {
    const { h, router } = setup()
    expect(router.key(keyEvent({ code: 'KeyZ', target: field('checkbox', 'on') }))).toBe(true)
    expect(router.key(keyEvent({ code: 'KeyY', target: field('range', '5') }))).toBe(true)
    expect(h.moves).toEqual(['undo Remove plot land', 'redo Remove plot land'])
  })

  it('leaves other keys and a key already claimed alone', () => {
    const { h, router } = setup()
    expect(router.key(keyEvent({ code: 'KeyS' }))).toBe(false)
    const claimed = keyEvent({ code: 'KeyZ' })
    claimed.preventDefault()
    expect(router.key(claimed)).toBe(false)
    expect(h.moves).toEqual([])
  })
})

describe('the bus and its router', () => {
  function bus(activeModal: { id: number } | null) {
    const grid = new GridState({ getAvailableColumns: () => 24 })
    grid.items = [createScarfGridItem()]
    const actions: ToastAction[] = []
    const removed: number[] = []
    let toasts = 0
    const dialogs: { activeModal: { id: number } | null } = { activeModal }
    const ws = new WorkspaceCommandBus({
      engine: new DataEngine(),
      errorService: { report: vi.fn() },
      grid,
      toastState: {
        addSuccess: (_message: string, action?: ToastAction) => {
          if (action) actions.push(action)
          return ++toasts
        },
        remove: id => void removed.push(id),
      },
      dialogs,
    })
    return { ws, grid, actions, removed, dialogs }
  }

  it('names the workspace step and takes it', () => {
    const { ws, grid } = bus(null)
    const id = grid.items[0].id
    const x = grid.items[0].x
    ws.apply({ type: 'updateLayout', updates: [{ itemId: id, layout: { x: x + 3 } }], source: 'test' })
    expect(ws.router.canUndo).toBe(true)
    expect(ws.router.undoLabel).toMatch(/^Undo /)
    ws.router.undo()
    expect(grid.items[0].x).toBe(x)
    expect(ws.router.canRedo).toBe(true)
  })

  it("a removal toast's Undo goes through the router: under a dialog it takes nothing", () => {
    const { ws, grid, actions } = bus({ id: 3 })
    ws.apply({ type: 'removeGridItems', itemIds: [grid.items[0].id], source: 'test' })
    expect(grid.items).toHaveLength(0)
    expect(actions).toHaveLength(1)
    actions[0].onAction()
    expect(grid.items).toHaveLength(0)
  })

  it("a Prepare run's Undo toast offers Redo of the batch only with the workspace in front, and goes once the history moves off it", () => {
    const { ws, grid, actions, removed, dialogs } = bus(null)
    const id = grid.items[0].id
    ws.apply({ type: 'updateLayout', updates: [{ itemId: id, layout: { x: 5 } }], source: 'test' }, 'prepare')
    ws.apply({ type: 'updateLayout', updates: [{ itemId: id, layout: { y: 6 } }], source: 'test' }, 'prepare')
    const after = { x: grid.items[0].x, y: grid.items[0].y }
    ws.router.undo()
    const before = { x: grid.items[0].x, y: grid.items[0].y }
    const redo = actions.at(-1)
    if (!redo) throw new Error('no toast action')
    expect(redo.label).toBe('Redo')
    expect(redo.isAvailable?.()).toBe(true)
    dialogs.activeModal = { id: 3 }
    expect(redo.isAvailable?.()).toBe(false)
    redo.onAction()
    expect({ x: grid.items[0].x, y: grid.items[0].y }).toEqual(before)
    dialogs.activeModal = null
    redo.onAction()
    expect({ x: grid.items[0].x, y: grid.items[0].y }).toEqual(after)
    expect(ws.history.undoRun).toBe(2)
    expect(removed).toEqual([1])
    expect(redo.isAvailable?.()).toBe(false)
  })

  it("a Prepare run's Redo toast goes when a new step clears the redo history", () => {
    const { ws, grid, removed } = bus(null)
    const id = grid.items[0].id
    ws.apply({ type: 'updateLayout', updates: [{ itemId: id, layout: { x: 5 } }], source: 'test' }, 'prepare')
    ws.router.undo()
    expect(removed).toEqual([])
    ws.apply({ type: 'updateLayout', updates: [{ itemId: id, layout: { y: 6 } }], source: 'test' })
    expect(removed).toEqual([1])
  })
})

describe('a toast that offers Undo of one step', () => {
  function setup() {
    const h = history()
    const dialogs: { activeModal: { id: number } | null } = { activeModal: { id: 7 } }
    const router = new HistoryRouter(new HistoryScope(history().stepper), dialogs, () => false)
    const scope = new HistoryScope(h.stepper)
    const remove = router.place(7, scope)
    const gone: number[] = []
    h.make('Delete Shelf')
    const action = scope.notice(1, () => gone.push(1))
    return { h, dialogs, router, scope, remove, gone, action }
  }

  it('takes back its step through the router while that step is next', () => {
    const { h, action, gone } = setup()
    expect(action.isAvailable?.()).toBe(true)
    action.onAction()
    expect(h.moves).toEqual(['undo Delete Shelf land'])
    expect(gone).toEqual([])
  })

  it('goes for good once the history moves off its step, even when the head comes back', () => {
    const { h, router, action, gone } = setup()
    router.moved()
    expect(gone).toEqual([])
    h.make('Rename')
    router.moved()
    expect(gone).toEqual([1])
    expect(action.isAvailable?.()).toBe(false)
    action.onAction()
    expect(h.moves).toEqual([])
    h.stepper.undo('land')
    router.moved()
    expect(gone).toEqual([1])
  })

  it('under another dialog it shows no Undo and takes nothing', () => {
    const { h, dialogs, action } = setup()
    dialogs.activeModal = { id: 8 }
    expect(action.isAvailable?.()).toBe(false)
    action.onAction()
    expect(h.moves).toEqual([])
  })

  it('goes when its dialog closes', () => {
    const { remove, gone } = setup()
    remove()
    expect(gone).toEqual([1])
  })
})

describe('a task never outlives its dialog, nor a history move it did not make', () => {
  function setup() {
    const h = history()
    h.make('Rename')
    const dialogs: { activeModal: { id: number } | null } = { activeModal: { id: 7 } }
    let busy = false
    const router = new HistoryRouter(new HistoryScope(history().stepper), dialogs, () => busy)
    let left = 0
    let picking = false
    const scope = new HistoryScope(h.stepper, () => picking, () => left++)
    const remove = router.place(7, scope)
    return { h, dialogs, router, scope, remove, left: () => left, pick: () => (picking = true), setBusy: (on: boolean) => (busy = on) }
  }

  it('closing the dialog ends the task as Done: its steps stay', () => {
    const { h, scope, remove, left } = setup()
    scope.beginTask(drawing().steps)
    h.make('Add outline')
    remove()
    expect(scope.inTask).toBe(false)
    expect(left()).toBe(1)
    expect(h.done.map(s => s.name)).toEqual(['Rename', 'Add outline'])
    expect(h.moves).toEqual([])
  })

  it('closing the dialog ends a pick-only task too', () => {
    const { scope, remove, left, pick } = setup()
    pick()
    remove()
    expect(left()).toBe(1)
  })

  it("the task's own moves keep it; a move made in front of it ends it", () => {
    const { dialogs, router, scope, left } = setup()
    scope.beginTask(drawing().steps)
    router.moved()
    expect(scope.inTask).toBe(true)
    dialogs.activeModal = { id: 8 }
    router.moved()
    expect(scope.inTask).toBe(false)
    expect(left()).toBe(1)
  })

  it('a dialog that shows another library in its place ends the task of the one that left', () => {
    const { router, scope, remove, left } = setup()
    scope.beginTask(drawing().steps)
    const other = new HistoryScope(history().stepper)
    router.place(7, other)
    remove()
    expect(scope.inTask).toBe(false)
    expect(left()).toBe(1)
    expect(router.front).toBe(other)
  })

  it('a load ends it', () => {
    const { router, scope, setBusy } = setup()
    scope.beginTask(drawing().steps)
    setBusy(true)
    router.moved()
    expect(scope.inTask).toBe(false)
  })

  it('so whenever a scope is in a task, its dialog is placed and its start is on the history', () => {
    const { h, dialogs, router, scope, remove } = setup()
    scope.beginTask(drawing().steps)
    h.make('Add outline')
    // A step from the library in front (another dialog) takes the floor's ground away: the task has already ended.
    dialogs.activeModal = { id: 8 }
    h.stepper.undo('land')
    h.stepper.undo('land')
    router.moved()
    expect(scope.inTask).toBe(false)
    dialogs.activeModal = { id: 7 }
    scope.beginTask(drawing().steps)
    remove()
    expect(scope.inTask).toBe(false)
    expect(router.front).toBeNull()
  })
})

describe('a library notice on the real bus', () => {
  function mount() {
    const engine = new DataEngine()
    engine.loadDataset(makeDataType([[[[0, 100, 0, 0]], []], [[], [[0, 100, 0, 0]]]]))
    const dialogs: { activeModal: { id: number } | null } = { activeModal: { id: 1 } }
    const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() }, dialogs })
    const shown: { id: number; text: string; action: ToastAction | undefined }[] = []
    let next = 0
    const ui = new LibraryUi(new ParticipantLibraryData(engine, bus), {
      addWarning: () => 0,
      addSuccess: (text: string, action?: ToastAction) => {
        shown.push({ id: ++next, text, action })
        return next
      },
      remove: (id: number) => {
        const at = shown.findIndex(s => s.id === id)
        if (at >= 0) shown.splice(at, 1)
      },
      lift: null,
    })
    const remove = bus.router.place(1, ui.history)
    return { ui, bus, shown, dialogs, remove }
  }

  function deleteSelection(ui: ReturnType<typeof mount>['ui']) {
    ui.selections.create('Fast', [ui.items[0].id])
    const id = ui.savedSelections[0].id
    ui.run({ kind: 'selection', edit: { kind: 'delete', id }, undoLabel: 'Delete Fast' })
  }

  it("its Undo goes through the router and takes back the step it announced", () => {
    const { ui, shown } = mount()
    deleteSelection(ui)
    expect(shown.map(s => s.text)).toEqual(['Fast deleted.'])
    expect(shown[0].action?.isAvailable?.()).toBe(true)
    shown[0].action?.onAction()
    expect(ui.savedSelections.map(s => s.name)).toEqual(['Fast'])
    // The Undo moved the history off the step: the toast is gone.
    expect(shown).toEqual([])
  })

  it('a later change takes the toast away for good', () => {
    const { ui, shown } = mount()
    deleteSelection(ui)
    const action = shown[0].action
    ui.run({ kind: 'rename', id: ui.items[0].id, to: 'Zed' })
    expect(shown).toEqual([])
    ui.history.undo()
    expect(shown).toEqual([])
    expect(action?.isAvailable?.()).toBe(true)
  })

  it('closing the dialog ends a running task and takes the toast away', () => {
    const { ui, shown, remove } = mount()
    deleteSelection(ui)
    ui.selections.startNew()
    expect(ui.selections.task).not.toBeNull()
    remove()
    expect(ui.selections.task).toBeNull()
    expect(shown).toEqual([])
  })
})
