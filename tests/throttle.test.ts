import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { throttleByRaf } from '$lib/shared/throttle'

describe('throttleByRaf', () => {
  let frames: FrameRequestCallback[]
  const flushFrame = () => {
    const pending = frames
    frames = []
    pending.forEach(cb => cb(0))
  }

  beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb)
      return frames.length
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('does not run before the frame', () => {
    const func = vi.fn()
    throttleByRaf(func)(1)
    expect(func).not.toHaveBeenCalled()
  })

  it('runs once per frame with the last arguments', () => {
    const func = vi.fn()
    const throttled = throttleByRaf(func)
    throttled(1, 'a')
    throttled(2, 'b')
    throttled(3, 'c')
    flushFrame()
    expect(func).toHaveBeenCalledTimes(1)
    expect(func).toHaveBeenCalledWith(3, 'c')
  })

  it('runs again for a call in the next frame', () => {
    const func = vi.fn()
    const throttled = throttleByRaf(func)
    throttled(1)
    flushFrame()
    throttled(2)
    flushFrame()
    expect(func).toHaveBeenCalledTimes(2)
    expect(func).toHaveBeenLastCalledWith(2)
  })
})
