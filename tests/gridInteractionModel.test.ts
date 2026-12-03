import { describe, expect, it } from 'vitest'
import type { GridConfig } from '$lib/workspace/grid'
import {
  followPointer,
  itemIdsTouchedByMarquee,
  marqueeBoundsOf,
  startSession,
  withPreviews,
  type Gesture,
  type GridInteractionSession,
  type InteractionPoint,
} from '$lib/workspace/grid/interaction/model'

const gridConfig: GridConfig = {
  cellSize: { width: 40, height: 40 },
  gap: 10,
  minWidth: 3,
  minHeight: 3,
}

const origin = { x: 0, y: 0 }

// Press at `from`, drag to `to` (both grid px); the session's previews.
function drag(gesture: Gesture, from: InteractionPoint, to: InteractionPoint) {
  const session: GridInteractionSession = followPointer(
    startSession(gesture, from, origin, origin),
    to,
    gridConfig
  )
  if (session.kind === 'moving') return session.members.map(m => m.preview)
  if (session.kind === 'resizing') return [session.preview]
  throw new Error(`no previews for ${session.kind}`)
}

describe('gridInteractionModel', () => {
  it('moves by whole cells of grid px travelled, rounded to the nearest', () => {
    // Cell pitch 50: 160 px across is 3.2 cells, -45 px down is -0.9.
    expect(
      drag({ kind: 'moving', items: [{ id: 7, x: 2, y: 3, w: 4, h: 5 }] }, { x: 100, y: 120 }, { x: 260, y: 75 })
    ).toEqual([{ id: 7, x: 5, y: 2, w: 4, h: 5 }])
  })

  it('moves every member of a group by one shared delta, past the origin too', () => {
    // Drag 100px up-left (2 cells): id 1 goes above the origin. No clamp
    // there; the commit shifts the layout back (translateLayout).
    const items = [
      { id: 1, x: 2, y: 1, w: 3, h: 3 },
      { id: 2, x: 6, y: 4, w: 3, h: 3 },
    ]
    expect(drag({ kind: 'moving', items }, { x: 100, y: 100 }, origin)).toEqual([
      { id: 1, x: 0, y: -1, w: 3, h: 3 },
      { id: 2, x: 4, y: 2, w: 3, h: 3 },
    ])
  })

  it('clamps resize previews to the configured minimum size', () => {
    const item = { id: 9, x: 1, y: 1, w: 6, h: 4 }
    expect(
      drag({ kind: 'resizing', item, min: { w: 4, h: 3 }, direction: 'br' }, { x: 200, y: 200 }, { x: 50, y: 30 })
    ).toEqual([{ id: 9, x: 1, y: 1, w: 4, h: 3 }])
  })

  it('keeps the opposite edge put when resizing from the top-left corner', () => {
    // Two cells right and one down from tl: w and h shrink, x and y follow.
    const item = { id: 9, x: 1, y: 1, w: 6, h: 4 }
    expect(
      drag({ kind: 'resizing', item, min: { w: 3, h: 3 }, direction: 'tl' }, origin, { x: 100, y: 50 })
    ).toEqual([{ id: 9, x: 3, y: 2, w: 4, h: 3 }])
  })

  it('puts previewed items at their previews and leaves the rest', () => {
    expect(
      withPreviews(
        [
          { id: 1, x: 0, y: 0, w: 3, h: 3 },
          { id: 2, x: 4, y: 0, w: 3, h: 3 },
        ],
        [{ id: 2, x: 6, y: 2, w: 5, h: 4 }]
      )
    ).toEqual([
      { id: 1, x: 0, y: 0, w: 3, h: 3 },
      { id: 2, x: 6, y: 2, w: 5, h: 4 },
    ])
  })
})

describe('marquee selection', () => {
  // Cell pitch 50: item 1 covers 0..140 px both ways, item 2 sits at 200..290
  // across and 0..90 down, so 140..200 is the gap between them.
  const positions = [
    { id: 1, x: 0, y: 0, w: 3, h: 3 },
    { id: 2, x: 4, y: 0, w: 2, h: 2 },
  ]

  function boundsFrom(
    origin: { x: number; y: number },
    current: { x: number; y: number }
  ) {
    const session = followPointer(
      startSession({ kind: 'selecting' }, origin, origin, origin),
      current,
      gridConfig
    )
    if (session.kind !== 'selecting') throw new Error('not a marquee')
    return marqueeBoundsOf(session)
  }

  it('spans the same rectangle whichever way it was dragged', () => {
    const downRight = boundsFrom({ x: 10, y: 20 }, { x: 110, y: 220 })
    const upLeft = boundsFrom({ x: 110, y: 220 }, { x: 10, y: 20 })

    expect(downRight).toEqual({ left: 10, top: 20, right: 110, bottom: 220 })
    expect(upLeft).toEqual(downRight)
  })

  it('takes every item the rectangle overlaps, however little', () => {
    const bounds = boundsFrom({ x: 130, y: 130 }, { x: 210, y: 10 })

    expect(itemIdsTouchedByMarquee(positions, bounds, gridConfig)).toEqual([
      1, 2,
    ])
  })

  it('takes nothing when the rectangle stays in the gap', () => {
    const bounds = boundsFrom({ x: 150, y: 10 }, { x: 190, y: 120 })

    expect(itemIdsTouchedByMarquee(positions, bounds, gridConfig)).toEqual([])
  })

  it('does not take an item the rectangle only meets along an edge', () => {
    const bounds = boundsFrom({ x: 140, y: 0 }, { x: 160, y: 120 })

    expect(itemIdsTouchedByMarquee(positions, bounds, gridConfig)).toEqual([])
  })
})
