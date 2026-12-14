/**
 * Prepare runs: the Prepare steps on top of the workspace history. Inside
 * Prepare, Undo and Redo walk them one at a time and stop at a workspace
 * step; from the workspace, Undo takes the whole run back at once and Redo
 * replays exactly that batch.
 */
import { describe, expect, it, vi } from 'vitest'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { UndoRedoStateStore, type WorkspaceCommandChain } from '$lib/workspace/commands'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { GridState } from '$lib/workspace/grid'
import type { ToastAction } from '$lib/toaster/types'
import { createScarfGridItem } from './helpers/workspaceCommandFixtures'

function setup() {
  const grid = new GridState({ getAvailableColumns: () => 24 })
  grid.items = [createScarfGridItem()]
  const toasts: { message: string; action: ToastAction | undefined }[] = []
  const ws = new WorkspaceCommandBus({
    engine: new DataEngine(),
    errorService: { report: vi.fn() },
    grid,
    toastState: {
      addSuccess: (message: string, action?: ToastAction) => {
        toasts.push({ message, action })
        return 0
      },
      remove: () => {},
    },
  })
  const id = grid.items[0].id
  // x and y take turns, so no two steps merge into one.
  let n = 0
  const step = (surface: 'prepare' | 'workspace') => {
    n++
    const layout = n % 2 === 0 ? { x: n } : { y: n }
    ws.apply({ type: 'updateLayout', updates: [{ itemId: id, layout }], source: 'test' }, surface)
    return ws.history.head
  }
  const at = () => ({ x: grid.items[0].x, y: grid.items[0].y })
  return { ws, grid, toasts, step, at }
}

describe('a Prepare run', () => {
  it('is the Prepare steps on top: the workspace step below ends it', () => {
    const { ws, step } = setup()
    step('prepare')
    step('workspace')
    step('prepare')
    step('prepare')
    step('prepare')
    expect(ws.history.undoRun).toBe(3)
    expect(ws.router.undoLabel).toBe('Undo 3 Prepare edits')
    step('workspace')
    expect(ws.history.undoRun).toBe(0)
  })

  it('from the workspace, Undo takes the whole run back at once, says so, and Redo replays exactly it', () => {
    const { ws, step, at, toasts } = setup()
    step('workspace')
    const before = at()
    step('prepare')
    step('prepare')
    step('prepare')
    const after = at()
    ws.router.undo()
    expect(at()).toEqual(before)
    expect(toasts.at(-1)?.message).toBe('3 Prepare edits undone.')
    expect(toasts.at(-1)?.action?.label).toBe('Redo')
    // The workspace step below is the next Undo, one at a time.
    expect(ws.history.undoRun).toBe(0)
    expect(ws.router.redoLabel).toBe('Redo 3 Prepare edits')
    ws.router.redo()
    expect(at()).toEqual(after)
    expect(ws.history.undoRun).toBe(3)
    expect(toasts.at(-1)?.message).toBe('3 Prepare edits redone.')
  })

  it("the toast's Redo replays the batch while it is next, and only then", () => {
    const { ws, step, at, toasts } = setup()
    step('prepare')
    step('prepare')
    const after = at()
    ws.router.undo()
    const redo = toasts.at(-1)?.action
    expect(redo?.isAvailable?.()).toBe(true)
    redo?.onAction()
    expect(at()).toEqual(after)
    expect(redo?.isAvailable?.()).toBe(false)
  })

  it('one Prepare edit is counted as one', () => {
    const { ws, step, toasts } = setup()
    step('prepare')
    expect(ws.router.undoLabel).toBe('Undo 1 Prepare edit')
    ws.router.undo()
    expect(toasts.at(-1)?.message).toBe('1 Prepare edit undone.')
  })

  it('inside Prepare, Undo walks the run one step at a time and stops at a workspace step', () => {
    const { ws, step } = setup()
    const wsStep = step('workspace')
    const first = step('prepare')
    const second = step('prepare')
    expect(ws.prepare.undoHead()).toBe(second)
    expect(ws.prepare.undo()?.chain).toBe(second)
    expect(ws.prepare.undo()?.chain).toBe(first)
    expect(ws.prepare.undoHead()).toBe(null)
    expect(ws.prepare.undo()).toBe(null)
    expect(ws.history.head).toBe(wsStep)
    // Redo walks back up, one at a time.
    expect(ws.prepare.redo()?.chain).toBe(first)
    expect(ws.history.head).toBe(first)
  })

  it('inside Prepare, Redo stops before a workspace step', () => {
    const { ws, step } = setup()
    step('prepare')
    step('workspace')
    ws.router.undo()
    expect(ws.prepare.redoHead()).toBe(null)
    expect(ws.prepare.redo()).toBe(null)
  })

  it('Prepare steps undone inside Prepare are redone only inside Prepare', () => {
    const { ws, step } = setup()
    step('workspace')
    step('prepare')
    ws.prepare.undo()
    expect(ws.router.canRedo).toBe(false)
    expect(ws.router.redoLabel).toBe(null)
    ws.router.redo()
    expect(ws.prepare.redoHead()).not.toBe(null)
  })

  it("a Prepare Redo takes one step of a workspace batch, so the batch is no longer the workspace's to replay", () => {
    const { ws, step } = setup()
    step('prepare')
    step('prepare')
    ws.router.undo()
    expect(ws.prepare.redo()).not.toBe(null)
    expect(ws.router.canRedo).toBe(false)
  })

  it('a step carries the name its library gave it; Prepare names it, the workspace counts it', () => {
    const { ws, grid } = setup()
    ws.apply({ type: 'updateLayout', updates: [{ itemId: grid.items[0].id, layout: { x: 3 } }], source: 'test' }, 'prepare', { label: 'Rename', library: 'stimuli', before: 4, after: 4 })
    const chain = ws.history.head
    expect(ws.prepare.undoLabel()).toBe('Undo rename')
    expect(ws.router.undoLabel).toBe('Undo 1 Prepare edit')
    expect(ws.prepare.undo()).toEqual({ chain, label: 'Rename', library: 'stimuli', focus: 4 })
  })
})

describe('trimming', () => {
  let chainId = 5000
  const bulky = (history: UndoRedoStateStore, surface: 'prepare' | 'workspace'): number => {
    chainId += 1
    const command = (): WorkspaceCommandChain => ({
      type: 'updateSettings',
      updates: [{ itemId: chainId, settings: { metricInstanceIds: ['x'.repeat(500)] } }],
      source: 'pane',
      chainId,
      isRootCommand: true,
    })
    history.recordCommand(command(), command(), surface)
    history.finalizeChain()
    return chainId
  }

  it('a run the byte budget cut leaves the workspace taking back what remains', () => {
    const history = new UndoRedoStateStore(6000)
    for (let i = 0; i < 4; i++) bulky(history, 'prepare')
    expect(history.undoStack).toHaveLength(2)
    expect(history.undoRun).toBe(2)
    expect(history.undo(history.undoRun, true)).toHaveLength(2)
    expect(history.canUndo).toBe(false)
    expect(history.redoBatch).toBe(2)
  })
})
