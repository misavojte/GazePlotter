import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VideoPlayer } from '../src/lib/shared/videoPlayer.svelte'

const FRAME_US = 40_000

describe('VideoPlayer.pause', () => {
  let frames: FrameRequestCallback[] = []
  beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
    vi.stubGlobal('cancelAnimationFrame', () => {})
  })
  afterEach(() => vi.unstubAllGlobals())

  it('stops a playing video on the frame shown; paused, it changes nothing', () => {
    // The wall clock runs the playhead.
    const player = new VideoPlayer({ blob: () => null, frameUs: () => FRAME_US, durationUs: () => 10_000_000, startUs: () => 0 })
    const start = performance.now()
    player.toggle()
    expect(player.playing).toBe(true)
    frames.shift()?.(start + 1_010)
    expect(player.us).toBe(25 * FRAME_US)
    player.pause()
    expect(player.playing).toBe(false)
    expect(player.us).toBe(25 * FRAME_US)
    const moves = player.moves
    player.pause()
    expect(player.moves).toBe(moves)
    expect(player.us).toBe(25 * FRAME_US)
  })
})
