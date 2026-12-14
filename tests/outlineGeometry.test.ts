import { describe, expect, it } from 'vitest'
import type { OutlineShape } from '$lib/data/types'
import {
  asKind,
  boundsOf,
  containsPoint,
  cornerPoints,
  cornersCross,
  fitAngle,
  fittedPolygon,
  frameOf,
  frameShape,
  rebase,
  shapeCrosses,
  translateShape,
} from '$lib/data/aois/shape'
import {
  degreesOf,
  frameNumbers,
  handleCursor,
  handlesOf,
  moveCorner,
  resizeCursor,
  resizeTo,
  rotateAngle,
  snapAngle,
  squaresFor,
  turnTo,
  withFrameNumber,
  type HandlePlace,
} from '$lib/prepare/aoi-library/geometry'
import { deleteCornerWords } from '$lib/data/library/words'
import { box, polygon } from './helpers/outlines'

// Outline shapes as values (frame, kind changes, the fitted frame of a drawn
// polygon, crossed edges) and the outline editor's handles and drags.

/** Handles at zoom 1 with the rotate handle 24 px above the frame. */
const at1: HandlePlace = { zoom: 1, lift: 24, below: false }
/** Zoomed in 4 times (room for every square on a small shape), the rotate handle 24 medium pixels above the frame. */
const at4: HandlePlace = { zoom: 4, lift: 96, below: false }

/** The screen corners of a box of this centre and size turned by `angle`. */
function turnedCorners(cx: number, cy: number, w: number, h: number, angle: number): number[] {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const out: number[] = []
  for (const [u, v] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) out.push(cx + u * c - v * s, cy + u * s + v * c)
  return out
}

const close = (a: readonly number[], b: readonly number[], digits = 9) => {
  expect(a).toHaveLength(b.length)
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits))
}

describe('a shape as screen points', () => {
  it('an upright box reads its numbers as x and y', () => {
    expect(cornerPoints(box(15, 25, 10, 30))).toEqual([10, 10, 20, 10, 20, 40, 10, 40])
    expect(boundsOf(box(15, 25, 10, 30))).toEqual({ left: 10, top: 10, right: 20, bottom: 40 })
  })

  it('a turned box places its corners by its angle, about its centre', () => {
    close(cornerPoints(frameShape('box', 100, 80, 40, 20, Math.PI / 6)), turnedCorners(100, 80, 40, 20, Math.PI / 6))
  })

  it('a box contains by the half-open rule, an ellipse strictly inside, also turned', () => {
    const b = box(15, 25, 10, 30)
    expect([containsPoint(b, 10, 10), containsPoint(b, 20, 20), containsPoint(b, 15, 40), containsPoint(b, 19.9, 39.9)]).toEqual([true, false, false, true])
    const oval = frameShape('ellipse', 50, 50, 20, 10, Math.PI / 2)
    expect([containsPoint(oval, 50, 59), containsPoint(oval, 50, 60), containsPoint(oval, 54.9, 50), containsPoint(oval, 55, 50)]).toEqual([true, false, true, false])
  })

  it('moving a turned shape moves it on screen, its angle kept', () => {
    const turned = frameShape('box', 100, 80, 40, 20, 0.5)
    const moved = translateShape(turned, 7, -3)
    expect(moved.angle).toBe(0.5)
    close(cornerPoints(moved), turnedCorners(107, 77, 40, 20, 0.5))
  })

  it('rebase adds the whole turns that bring an angle nearest another', () => {
    expect(rebase(0.1, 2 * Math.PI)).toBeCloseTo(0.1 + 2 * Math.PI, 12)
    expect(rebase(-3, 3)).toBeCloseTo(-3 + 2 * Math.PI, 12)
    expect(rebase(1, 1)).toBe(1)
  })
})

describe('the fitted frame of a drawn polygon', () => {
  it('an upright drawing frames upright', () => {
    expect(fitAngle([0, 0, 10, 0, 10, 5, 0, 5])).toBe(0)
  })

  it.each([
    ['30 degrees', Math.PI / 6, Math.PI / 6],
    ['-20 degrees', -Math.PI / 9, -Math.PI / 9],
    // Past an eighth of a turn the frame takes the nearer quarter: width and height swap.
    ['60 degrees', Math.PI / 3, -Math.PI / 6],
  ])('corners turned %s frame along their own sides', (_, angle, want) => {
    expect(fitAngle(turnedCorners(100, 80, 40, 20, angle))).toBeCloseTo(want, 9)
  })

  it('the fitted polygon keeps its screen corners', () => {
    const corners = turnedCorners(100, 80, 40, 20, 0.4)
    close(cornerPoints(fittedPolygon(corners)), corners)
  })
})

describe('kind changes never shrink what a shape covers', () => {
  const turned: OutlineShape = { kind: 'box', angle: 0.4, u0: 10, v0: 20, u1: 50, v1: 40 }

  it('box to polygon is its corners; back is the same box', () => {
    const p = asKind(turned, 'polygon')
    expect(p).toEqual({ kind: 'polygon', angle: 0.4, points: [10, 20, 50, 20, 50, 40, 10, 40] })
    expect(asKind(p, 'box')).toEqual(turned)
  })

  it('a polygon to a box encloses every corner', () => {
    const p: OutlineShape = { kind: 'polygon', angle: 0.7, points: [0, 0, 12, 3, 9, 14, -4, 8, 2, 5] }
    const b = asKind(p, 'box')
    const f = frameOf(b)
    expect(b.angle).toBe(0.7)
    // The box's frame, in the shared axes, closes over every corner.
    const pts = p.kind === 'polygon' ? p.points : []
    for (let i = 0; i < pts.length; i += 2) {
      expect(pts[i] >= f.u0 && pts[i] <= f.u1 && pts[i + 1] >= f.v0 && pts[i + 1] <= f.v1).toBe(true)
    }
    expect(frameOf(b)).toEqual(frameOf(p))
  })

  it('box and ellipse share their frame both ways', () => {
    expect(asKind(turned, 'ellipse')).toEqual({ ...turned, kind: 'ellipse' })
    expect(asKind(asKind(turned, 'ellipse'), 'box')).toEqual(turned)
  })
})

describe('crossed edges', () => {
  it('a bow tie crosses; a square does not', () => {
    expect(cornersCross([0, 0, 10, 10, 10, 0, 0, 10])).toBe(true)
    expect(cornersCross([0, 0, 10, 0, 10, 10, 0, 10])).toBe(false)
    expect(shapeCrosses(box(0, 0, 10, 10))).toBe(false)
  })

  it('a hole cut by a seam does not cross, and its inside counts outside', () => {
    // Out around 0..30, in along the seam at y = 15, round the hole 10..20 the other way, back along the seam.
    const seamed = polygon([0, 0, 30, 0, 30, 15, 20, 15, 20, 10, 10, 10, 10, 20, 20, 20, 20, 15, 30, 15, 30, 30, 0, 30])
    expect(shapeCrosses(seamed)).toBe(false)
    expect(containsPoint(seamed, 15, 12)).toBe(false)
    expect(containsPoint(seamed, 15, 18)).toBe(false)
    expect(containsPoint(seamed, 5, 5)).toBe(true)
    expect(containsPoint(seamed, 25, 25)).toBe(true)
    expect(containsPoint(seamed, 25, 15.5)).toBe(true)
  })
})

describe('the frame handles', () => {
  it('the rotate handle stands above the top edge, and the frame has eight resize handles', () => {
    const list = handlesOf(box(15, 25, 10, 30), 'frame', at4)
    expect(list.find(h => h.handle.kind === 'rotate')?.at).toEqual({ x: 15, y: 25 - 15 - 24 })
    expect(list.filter(h => h.handle.kind === 'edge')).toHaveLength(8)
  })

  it('with its top off screen, the rotate handle stands below the bottom edge', () => {
    const list = handlesOf(box(15, 25, 10, 30), 'frame', { ...at4, below: true })
    expect(list.find(h => h.handle.kind === 'rotate')?.at).toEqual({ x: 15, y: 25 + 15 + 24 })
  })

  it('the lift is screen pixels: zoomed in 2 times it is half as many medium pixels', () => {
    const list = handlesOf(box(15, 25, 10, 30), 'frame', { zoom: 2, lift: 24, below: false })
    expect(list.find(h => h.handle.kind === 'rotate')?.at).toEqual({ x: 15, y: 25 - 15 - 12 })
  })

  it('a small frame on screen drops its middle squares, then its corner squares; move and rotate stay', () => {
    expect(squaresFor(24, 100)).toBe('all')
    expect(squaresFor(23, 100)).toBe('corners')
    expect(squaresFor(12, 100)).toBe('corners')
    expect(squaresFor(11, 100)).toBe('none')
    const small = handlesOf(box(0, 0, 16, 40), 'frame', at1)
    expect(small.filter(h => h.handle.kind === 'edge')).toHaveLength(4)
    expect(small.some(h => h.handle.kind === 'edge' && (h.handle.sx === 0 || h.handle.sy === 0))).toBe(false)
    const tiny = handlesOf(box(0, 0, 8, 40), 'frame', at1)
    expect(tiny.map(h => h.handle.kind)).toEqual(['rotate'])
    // Zoomed in, the same small box has room for all of them.
    expect(handlesOf(box(0, 0, 8, 40), 'frame', { ...at1, zoom: 4 }).filter(h => h.handle.kind === 'edge')).toHaveLength(8)
  })

  it('a polygon frames by its own angle: the frame never re-fits after an edit', () => {
    const p: OutlineShape = { kind: 'polygon', angle: 0.3, points: [0, 0, 10, 0, 14, 9, 0, 10] }
    const list = handlesOf(p, 'frame', at4)
    close([list.find(h => h.handle.kind === 'edge' && h.handle.sx === -1 && h.handle.sy === -1)?.at.x ?? NaN], [0])
  })
})

describe('cursors', () => {
  it('each resize square pulls along its direction, turned with the shape and rounded to 45 degrees', () => {
    expect(resizeCursor(1, 0, 0)).toBe('ew-resize')
    expect(resizeCursor(-1, 0, 0)).toBe('ew-resize')
    expect(resizeCursor(0, 1, 0)).toBe('ns-resize')
    expect(resizeCursor(1, 1, 0)).toBe('nwse-resize')
    expect(resizeCursor(1, -1, 0)).toBe('nesw-resize')
    expect(resizeCursor(1, 0, Math.PI / 4)).toBe('nwse-resize')
    expect(resizeCursor(1, 0, Math.PI / 2)).toBe('ns-resize')
    expect(resizeCursor(1, 0, 0.3)).toBe('ew-resize')
    expect(resizeCursor(0, -1, -Math.PI / 4)).toBe('nwse-resize')
  })

  it('the rotate handle turns, a corner moves, an edge middle adds', () => {
    expect(handleCursor({ kind: 'rotate' }, 0)).toContain('grab')
    expect(handleCursor({ kind: 'corner', index: 0 }, 0)).toBe('move')
    expect(handleCursor({ kind: 'insert', index: 0 }, 0)).toBe('copy')
  })
})

describe('resizing and rotating by the frame', () => {
  const upright = box(15, 25, 10, 30) // left 10, top 10, right 20, bottom 40

  it('dragging an edge keeps the opposite edge in place', () => {
    expect(resizeTo(upright, 1, 0, { x: 40, y: 99 }, false)).toEqual({ kind: 'box', angle: 0, u0: 10, v0: 10, u1: 40, v1: 40 })
    expect(resizeTo(upright, 0, -1, { x: -5, y: 0 }, false)).toEqual({ kind: 'box', angle: 0, u0: 10, v0: 0, u1: 20, v1: 40 })
  })

  it('Shift on a corner keeps the proportions', () => {
    expect(resizeTo(upright, 1, 1, { x: 30, y: 41 }, true)).toEqual({ kind: 'box', angle: 0, u0: 10, v0: 10, u1: 30, v1: 70 })
  })

  it('Shift on an edge middle scales the other side alike, about its middle', () => {
    expect(resizeTo(upright, 1, 0, { x: 30, y: 0 }, true)).toEqual({ kind: 'box', angle: 0, u0: 10, v0: -5, u1: 30, v1: 55 })
  })

  it('a side never shrinks below the minimum, nor flips', () => {
    expect(resizeTo(upright, 1, 0, { x: -100, y: 25 }, false)).toEqual({ kind: 'box', angle: 0, u0: 10, v0: 10, u1: 14, v1: 40 })
    expect(resizeTo(upright, -1, -1, { x: 500, y: 500 }, false)).toEqual({ kind: 'box', angle: 0, u0: 16, v0: 36, u1: 20, v1: 40 })
  })

  it('a turned box resizes along its own sides, its angle kept, also dragged past the opposite side', () => {
    const angle = Math.PI / 6
    const turned = frameShape('box', 100, 80, 40, 20, angle)
    const to = { x: 100 + 30 * Math.cos(angle), y: 80 + 30 * Math.sin(angle) }
    const out = resizeTo(turned, 1, 0, to, false)
    expect(out.angle).toBe(angle)
    close(cornerPoints(out), turnedCorners(100 + 5 * Math.cos(angle), 80 + 5 * Math.sin(angle), 50, 20, angle))
    const past = resizeTo(turned, 1, 0, { x: 100 - 80 * Math.cos(angle), y: 80 - 80 * Math.sin(angle) }, false)
    expect(past.angle).toBe(angle)
    const f = frameOf(past)
    expect(f.u1 - f.u0).toBeCloseTo(4, 9)
    expect(f.u0).toBeCloseTo(frameOf(turned).u0, 9)
  })

  it('the rotate handle points the shape: up from its centre is its angle 0, a quarter turn right is 90 degrees', () => {
    expect(rotateAngle(upright, { x: 15, y: -100 }, 0, false)).toBeCloseTo(0, 12)
    expect(rotateAngle(upright, { x: 115, y: 25 }, 0, false)).toBeCloseTo(Math.PI / 2, 12)
    // Below the frame, straight down is angle 0.
    expect(rotateAngle(upright, { x: 15, y: 200 }, 0, true)).toBeCloseTo(0, 12)
  })

  it('a turn adds up across the drag: past half a turn and past a full circle it keeps counting', () => {
    let angle = 0
    for (let step = 1; step <= 16; step++) {
      const a = (step * Math.PI) / 4
      angle = rotateAngle(upright, { x: 15 + 50 * Math.sin(a), y: 25 - 50 * Math.cos(a) }, angle, false)
    }
    expect(angle).toBeCloseTo(4 * Math.PI, 9)
  })

  it('turning keeps the frame centre and the numbers in the shape\'s own axes', () => {
    const p: OutlineShape = { kind: 'polygon', angle: 0, points: [0, 0, 10, 0, 5, 8] }
    const out = turnTo(p, Math.PI / 2)
    expect(out.angle).toBe(Math.PI / 2)
    const before = p.kind === 'polygon' ? p.points : []
    const after = out.kind === 'polygon' ? out.points : []
    close(after.map((v: number, i: number) => v - after[i % 2]), before.map((v: number, i: number) => v - before[i % 2]))
    close([frameNumbers(out).x, frameNumbers(out).y], [frameNumbers(p).x, frameNumbers(p).y])
    close(cornerPoints(turnTo(upright, Math.PI / 2)), turnedCorners(15, 25, 10, 30, Math.PI / 2))
  })

  it('a turn within 2 degrees of a 15 degree step lands on it exactly; Shift frees it', () => {
    const deg = Math.PI / 180
    expect(snapAngle(1.9 * deg, false)).toBe(0)
    expect(Object.is(snapAngle(-1.9 * deg, false), 0)).toBe(true)
    expect(snapAngle(2.1 * deg, false)).toBe(2.1 * deg)
    expect(snapAngle(44 * deg, false)).toBe(3 * (Math.PI / 12))
    expect(snapAngle(361 * deg, false)).toBe(24 * (Math.PI / 12))
    expect(snapAngle(1.9 * deg, true)).toBe(1.9 * deg)
  })
})

describe('corners', () => {
  const square = polygon([10, 10, 20, 10, 20, 40, 10, 40])

  it('corner mode shows a handle per corner and one in the middle of each edge', () => {
    const list = handlesOf(square, 'corners', at1)
    expect(list.filter(h => h.handle.kind === 'corner').map(h => h.at)).toEqual([
      { x: 10, y: 10 },
      { x: 20, y: 10 },
      { x: 20, y: 40 },
      { x: 10, y: 40 },
    ])
    // The edge before corner 1 runs from corner 0 to corner 1.
    expect(list.find(h => h.handle.kind === 'insert' && h.handle.index === 1)?.at).toEqual({ x: 15, y: 10 })
    expect(list.find(h => h.handle.kind === 'insert' && h.handle.index === 0)?.at).toEqual({ x: 10, y: 25 })
    expect(list.some(h => h.handle.kind === 'rotate' || h.handle.kind === 'edge')).toBe(false)
  })

  it('a box and an ellipse have no corners: they show their frame', () => {
    expect(handlesOf(box(0, 0, 10, 4), 'corners', at1).some(h => h.handle.kind === 'corner')).toBe(false)
    expect(handlesOf(frameShape('ellipse', 0, 0, 10, 4), 'corners', at1).some(h => h.handle.kind === 'corner')).toBe(false)
    expect(moveCorner(box(0, 0, 10, 4), { kind: 'corner', index: 0 }, { x: 99, y: 99 })).toEqual(box(0, 0, 10, 4))
  })

  it('dragging one corner moves it alone', () => {
    expect(moveCorner(square, { kind: 'corner', index: 2 }, { x: 24, y: 44 })).toEqual(polygon([10, 10, 20, 10, 24, 44, 10, 40]))
  })

  it('dragging an edge middle adds a corner there, at the target', () => {
    expect(moveCorner(square, { kind: 'insert', index: 1 }, { x: 15, y: 2 })).toEqual(polygon([10, 10, 15, 2, 20, 10, 20, 40, 10, 40]))
  })

  it('the delete control says how many keyframes it changes', () => {
    expect(deleteCornerWords(1)).toBe('Delete corner')
    expect(deleteCornerWords(4)).toBe('Delete from 4 keyframes')
  })
})

describe('exact numbers', () => {
  const upright = box(15, 25, 10, 30)

  it('the frame reads as centre, size and an angle in degrees within (-180, 180]', () => {
    expect(frameNumbers(upright)).toEqual({ x: 15, y: 25, width: 10, height: 30, angle: 0 })
    expect(degreesOf(Math.PI)).toBeCloseTo(180, 12)
    expect(degreesOf(-Math.PI)).toBeCloseTo(180, 12)
    expect(degreesOf((3 * Math.PI) / 2)).toBeCloseTo(-90, 12)
    expect(degreesOf(4 * Math.PI + 0.5)).toBeCloseTo((0.5 * 180) / Math.PI, 9)
  })

  it('a typed centre moves it, a typed size scales it about its centre (never below the minimum)', () => {
    expect(withFrameNumber(upright, 'x', 115)).toEqual(box(115, 25, 10, 30))
    expect(withFrameNumber(upright, 'height', 50)).toEqual(box(15, 25, 10, 50))
    expect(frameNumbers(withFrameNumber(upright, 'width', -3)).width).toBe(4)
    const turned = frameShape('box', 100, 80, 40, 20, 0.4)
    const moved = frameNumbers(withFrameNumber(turned, 'y', 90))
    expect(moved.x).toBeCloseTo(100, 9)
    expect(moved.y).toBeCloseTo(90, 9)
  })

  it('a typed angle turns it about its centre, in the whole turn nearest its own; multiples of 15 store exactly', () => {
    expect(withFrameNumber(upright, 'angle', 90).angle).toBe(6 * (Math.PI / 12))
    expect(withFrameNumber(upright, 'angle', 0)).toBe(upright)
    const spun = frameShape('box', 0, 0, 10, 4, 2 * Math.PI + 0.3)
    expect(withFrameNumber(spun, 'angle', 0).angle).toBe(24 * (Math.PI / 12))
    expect(withFrameNumber(spun, 'angle', 10).angle).toBeCloseTo(2 * Math.PI + (10 * Math.PI) / 180, 12)
    expect(withFrameNumber(turnTo(upright, 0.2), 'angle', 0).angle).toBe(0)
  })
})
