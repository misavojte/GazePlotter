import { describe, expect, it } from 'vitest'
import { cellsOf } from './helpers/evidenceFixtures'
import { fixationsInside, stimulusFixations, viewWorld } from '$lib/prepare/aoiOutlines'

// The stimulus viewer: its fixations and the rectangle it shows.

// Two participants on one stimulus: three fixations and one saccade with a
// gaze point, one fixation without.
function buffers() {
  return cellsOf(
    [[
      [[0, 100, 0, 0], [100, 200, 1, 0], [200, 300, 0, 0]],
      [[0, 100, 0, 0], [100, 200, 0, 0]],
    ]],
    [[
      [[5, 5], [6, 6], [50, 50]],
      [[8, 8], null],
    ]]
  )
}

describe('fixations on the stimulus', () => {
  it('collects every participant’s fixation gaze points, skipping other movements and missing points', () => {
    expect([...stimulusFixations(buffers(), 0).points]).toEqual([5, 5, 50, 50, 8, 8])
  })

  it('thins evenly above the limit', () => {
    expect(stimulusFixations(buffers(), 0, 2).points.length / 2).toBeLessThanOrEqual(2)
  })

  it('keeps each point’s segment, so its AOI hits can be looked up', () => {
    expect([...stimulusFixations(buffers(), 0).segments]).toEqual([0, 2, 3])
  })

  it('spans the medium and the fixations', () => {
    const world = viewWorld({ x: 0, y: 0, width: 100, height: 50 }, Float64Array.of(110, 60))
    expect(world.x).toBeLessThan(0)
    expect(world.x + world.width).toBeGreaterThan(110)
    expect(world.y + world.height).toBeGreaterThan(60)
  })

  it('counts every fixation with a gaze point on a rectangle, out of all of them', () => {
    const rect = { x: 0, y: 0, width: 10, height: 10 }
    expect(fixationsInside(buffers(), 0, rect)).toEqual({ inside: 2, total: 3 })
    expect(fixationsInside(buffers(), 0, rect, 1)).toEqual({ inside: 1, total: 1 })
  })
})
