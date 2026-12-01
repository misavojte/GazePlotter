import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDragCursor } from '../src/lib/workspace/grid/interaction/dragCursor'

const newStyle = () => ({ cursor: '', userSelect: '' })
const fakeElement = () => ({ style: newStyle() }) as unknown as HTMLElement

describe('createDragCursor', () => {
  const body = { style: newStyle() }
  const removeAllRanges = vi.fn()

  beforeEach(() => {
    body.style = newStyle()
    removeAllRanges.mockClear()
    vi.stubGlobal('document', { body })
    vi.stubGlobal('window', { getSelection: () => ({ removeAllRanges }) })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sets cursor and userSelect, then clears both on empty string', () => {
    const set = createDragCursor()
    set('grabbing')
    expect(body.style).toEqual({ cursor: 'grabbing', userSelect: 'none' })
    set('')
    expect(body.style).toEqual({ cursor: '', userSelect: '' })
  })

  it('clears the selection only when a cursor is set', () => {
    const set = createDragCursor()
    set('grabbing')
    expect(removeAllRanges).toHaveBeenCalledTimes(1)
    set('')
    expect(removeAllRanges).toHaveBeenCalledTimes(1)
  })

  it('reads function targets on every call and skips null ones', () => {
    const direct = fakeElement()
    const late = fakeElement()
    let current: HTMLElement | null = null
    const set = createDragCursor(direct, () => current)
    set('move')
    expect(direct.style.cursor).toBe('move')
    expect(late.style.cursor).toBe('')
    current = late
    set('copy')
    expect(late.style.cursor).toBe('copy')
    set('')
    expect(late.style.cursor).toBe('')
    expect(direct.style.cursor).toBe('')
  })
})
