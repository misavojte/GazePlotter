import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  UndoRedoStateStore,
  estimatePayloadBytes,
  type WorkspaceCommandChain,
} from '$lib/workspace/commands'

describe('workspaceCommandHistory', () => {
  it('throws a named history error when a child command is recorded without a pending chain', () => {
    const history = new UndoRedoStateStore()
    const childCommand: WorkspaceCommandChain = {
      type: 'updateLayout',
      updates: [{ itemId: 1, layout: { x: 2 } }],
      source: 'workspace',
      chainId: 1,
      isRootCommand: false,
    }

    try {
      history.recordCommand(childCommand, childCommand)
      throw new Error('Expected recordCommand to throw')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).name).toBe('WorkspaceHistoryError')
      expect((error as Error).message).toBe(
        'Child command recorded without a pending chain'
      )
    }
  })

  it('throws a named history error when a child command chain does not match the pending chain', () => {
    const history = new UndoRedoStateStore()
    const rootCommand: WorkspaceCommandChain = {
      type: 'updateLayout',
      updates: [{ itemId: 1, layout: { x: 1 } }],
      source: 'workspace',
      chainId: 1,
      isRootCommand: true,
    }
    const childCommand: WorkspaceCommandChain = {
      type: 'updateLayout',
      updates: [{ itemId: 1, layout: { x: 2 } }],
      source: 'workspace',
      chainId: 2,
      isRootCommand: false,
    }

    history.recordCommand(rootCommand, rootCommand)

    try {
      history.recordCommand(childCommand, childCommand)
      throw new Error('Expected recordCommand to throw')
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
      expect((error as Error).name).toBe('WorkspaceHistoryError')
      expect((error as Error).message).toBe(
        'Child command chainId does not match pending chain'
      )
    }
  })
})

describe('settings edit coalescing', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  let chainId = 0
  const edit = (
    history: UndoRedoStateStore,
    settings: Record<string, unknown>,
    before: Record<string, unknown>,
    itemId = 1
  ) => {
    chainId += 1
    const command = (s: Record<string, unknown>): WorkspaceCommandChain => ({
      type: 'updateSettings',
      updates: [{ itemId, settings: s }],
      source: 'pane',
      chainId,
      isRootCommand: true,
    })
    history.recordCommand(command(settings), command(before))
    history.finalizeChain()
  }

  const undoSettings = (history: UndoRedoStateStore) => {
    const commands = history.undo()
    return commands?.map(command =>
      command.type === 'updateSettings' ? command.updates[0].settings : null
    )
  }

  it('merges quick keystrokes on one field into one undo step', () => {
    vi.useFakeTimers()
    const history = new UndoRedoStateStore()
    edit(history, { radius: 5 }, { radius: 20 })
    vi.advanceTimersByTime(200)
    edit(history, { radius: 50 }, { radius: 5 })
    vi.advanceTimersByTime(200)
    edit(history, { radius: 500 }, { radius: 50 })

    expect(history.undoStack).toHaveLength(1)
    expect(history.lastUndoCommand).toMatchObject({
      updates: [{ settings: { radius: 500 } }],
    })
    expect(undoSettings(history)).toEqual([{ radius: 20 }])
    expect(history.canUndo).toBe(false)
  })

  it('keeps separate steps after a pause, another field, an undo or a save', () => {
    vi.useFakeTimers()
    const history = new UndoRedoStateStore()
    edit(history, { radius: 5 }, { radius: 20 })
    vi.advanceTimersByTime(1500)
    edit(history, { radius: 50 }, { radius: 5 })
    edit(history, { opacity: 1 }, { opacity: 0.5 })
    edit(history, { radius: 60 }, { radius: 50 }, 2)
    expect(history.undoStack).toHaveLength(4)

    history.markSaved(history.head)
    edit(history, { radius: 70 }, { radius: 60 }, 2)
    expect(history.undoStack).toHaveLength(5)
    expect(history.isDirty).toBe(true)

    undoSettings(history)
    edit(history, { radius: 80 }, { radius: 60 }, 2)
    expect(history.undoStack).toHaveLength(5)
  })

  it('drops no old step when a full history merges a quick edit', () => {
    vi.useFakeTimers()
    // Room for three chains of 2 KB payload (original + reverse) and bookkeeping.
    const history = new UndoRedoStateStore(8500)
    const bulky = (radius: number) => ({ radius, samples: new Uint8Array(1000) })
    for (let i = 0; i < 5; i++) {
      edit(history, bulky(i + 1), bulky(i))
      vi.advanceTimersByTime(1500)
    }
    expect(history.undoStack).toHaveLength(3)
    const oldest = history.undoStack[0].chainId
    edit(history, { radius: 100 }, { radius: 50 })
    vi.advanceTimersByTime(200)
    edit(history, { radius: 101 }, { radius: 100 })

    // The new step fit (it is small); the merge added none, so dropped none.
    expect(history.undoStack).toHaveLength(4)
    expect(history.undoStack[0].chainId).toBe(oldest)
  })
})

describe('undo byte budget', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  let chainId = 1000
  /** One root chain carrying `bytes` of typed-array payload in each direction. */
  const bulkyEdit = (history: UndoRedoStateStore, bytes: number): number => {
    chainId += 1
    const command = (): WorkspaceCommandChain => {
      const settings: Record<string, unknown> = { samples: new Uint8Array(bytes) }
      return {
        type: 'updateSettings',
        updates: [{ itemId: chainId, settings }],
        source: 'pane',
        chainId,
        isRootCommand: true,
      }
    }
    history.recordCommand(command(), command())
    history.finalizeChain()
    return chainId
  }

  it('estimates typed arrays, strings, numbers and nested objects', () => {
    expect(estimatePayloadBytes(new Float64Array(10))).toBe(80)
    expect(estimatePayloadBytes('abcd')).toBe(8)
    expect(estimatePayloadBytes(3.5)).toBe(8)
    // Keys count as strings: "a" 2 + 8, "bb" 4 + ([8 + 8] + 6 bytes).
    expect(estimatePayloadBytes({ a: 1, bb: [2, 3, new Uint8Array(6)] })).toBe(36)
    // The same buffer reached twice counts once.
    const shared = new Uint8Array(100)
    expect(estimatePayloadBytes([shared, shared])).toBe(100)
  })

  it('keeps more than 50 small steps', () => {
    const history = new UndoRedoStateStore()
    for (let i = 0; i < 120; i++) bulkyEdit(history, 8)
    expect(history.undoStack).toHaveLength(120)
  })

  it('drops the oldest chains past the budget and keeps the newest', () => {
    // Each chain holds 2 x 1000 bytes plus a little bookkeeping.
    const history = new UndoRedoStateStore(6000)
    const ids = [1, 2, 3, 4].map(() => bulkyEdit(history, 1000))
    expect(history.undoStack.map(chain => chain.chainId)).toEqual(ids.slice(-2))
    // Undo lands on the oldest kept step, then stops.
    expect(history.undo()).not.toBeNull()
    expect(history.undo()).not.toBeNull()
    expect(history.canUndo).toBe(false)
    expect(history.head).toBe(ids[1])
  })

  it('keeps the newest chain even when it alone is over the budget', () => {
    const history = new UndoRedoStateStore(6000)
    bulkyEdit(history, 1000)
    const huge = bulkyEdit(history, 10_000)
    expect(history.undoStack.map(chain => chain.chainId)).toEqual([huge])
    // The next step drops the huge one, it no longer is the newest.
    const small = bulkyEdit(history, 10)
    expect(history.undoStack.map(chain => chain.chainId)).toEqual([small])
  })

  it('counts a payload restored by redo again', () => {
    const history = new UndoRedoStateStore(6000)
    const first = bulkyEdit(history, 1000)
    const second = bulkyEdit(history, 1000)
    history.undo()
    history.redo()
    expect(history.undoStack.map(chain => chain.chainId)).toEqual([first, second])
    const third = bulkyEdit(history, 1000)
    expect(history.undoStack.map(chain => chain.chainId)).toEqual([second, third])
  })
})

describe('layout nudge coalescing', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('merges a quick run of moves of the same plots into one step', () => {
    vi.useFakeTimers()
    const history = new UndoRedoStateStore()
    const move = (chainId: number, x: number, from: number) => {
      const command = (value: number): WorkspaceCommandChain => ({
        type: 'updateLayout',
        updates: [{ itemId: 1, layout: { x: value, y: 0 } }],
        source: 'grid',
        chainId,
        isRootCommand: true,
      })
      history.recordCommand(command(x), command(from))
      history.finalizeChain()
    }
    move(101, 1, 0)
    vi.advanceTimersByTime(150)
    move(102, 2, 1)
    vi.advanceTimersByTime(150)
    move(103, 3, 2)
    expect(history.undoStack).toHaveLength(1)

    const reverse = history.undo()
    expect(reverse).toMatchObject([{ updates: [{ layout: { x: 0 } }] }])
  })
})
