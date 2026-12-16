import { describe, expect, it } from 'vitest'
import { axisMarks, splitInside } from '$lib/prepare/stage'

// The Prepare panes' stage: the screen the picture sits on, its axes and the fixations on and off it.
// The camera (zoom, pinch, pan) is the shared one: tests/camera.test.ts.

describe('the gaze axes', () => {
  it('end on the screen size and label the picture edges', () => {
    const marks = axisMarks(1920, 672, 'horizontal', [320, 1600], 34)
    const plain = marks.filter(m => !m.edge)
    expect(plain.at(-1)).toEqual({ at: 672, label: '1920', edge: false })
    expect(marks.filter(m => m.edge).map(m => [m.at, m.label])).toEqual([
      [112, '320'],
      [560, '1600'],
    ])
  })

  it('drop a plain label too close to an edge label, keeping its tick', () => {
    const marks = axisMarks(1000, 500, 'horizontal', [505], 34)
    const near = marks.find(m => !m.edge && Math.abs(m.at - 252.5) < 34)
    expect(near?.label).toBe('')
  })

  it('draw nothing without a length', () => {
    expect(axisMarks(1920, 0, 'horizontal', [], 34)).toEqual([])
  })
})

describe('fixations on and off the picture', () => {
  it('splits the points at the picture, edges on it', () => {
    const { inside, outside } = splitInside(Float64Array.of(0, 0, 10, 10, 11, 5, 5, 5), { x: 0, y: 0, width: 10, height: 10 })
    expect([...inside]).toEqual([0, 0, 10, 10, 5, 5])
    expect([...outside]).toEqual([11, 5])
  })
})
