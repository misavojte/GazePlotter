import { describe, expect, it } from 'vitest'
import type { OutlineShape } from '$lib/data/types'
import { shapeAt, trackOf } from '$lib/data/aois/outlines'
import { trackContainsAt, turnCos, turnSin } from '$lib/data/hits/track'
import { centreOf, containsPoint, frameOf, frameShape } from '$lib/data/aois/shape'
import { key } from './helpers/outlines'

// Turning outlines: a shape keeps its size all the way through a turn, the
// angle counts on past a half or a whole turn, turned boxes still split the
// screen exactly, and the kernel and shapeAt agree on every point.

const S = 1_000_000

const turning = (from: OutlineShape, to: OutlineShape) => trackOf([key(0, from), key(S, to)])

/** The polygon's area in its own axes (the shoelace formula). */
function polygonArea(shape: OutlineShape): number {
  if (shape.kind !== 'polygon') return NaN
  const p = shape.points
  let sum = 0
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length
    sum += p[i] * p[j + 1] - p[j] * p[i + 1]
  }
  return Math.abs(sum) / 2
}

/** A polygon square of this centre and side, turned by `angle` about its centre. */
function turnedSquare(cx: number, cy: number, side: number, angle: number): OutlineShape {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const u = cx * c + cy * s
  const v = cy * c - cx * s
  const h = side / 2
  return { kind: 'polygon', angle, points: [u - h, v - h, u + h, v - h, u + h, v + h, u - h, v + h] }
}

const TURNS: [string, number][] = [
  ['30 degrees', Math.PI / 6],
  ['90 degrees', Math.PI / 2],
  ['180 degrees', Math.PI],
  ['400 degrees', (400 / 180) * Math.PI],
]

describe('no shrink midway through a turn', () => {
  it.each(TURNS)('a box turned %s keeps its size and centre', (_, angle) => {
    const t = turning(frameShape('box', 300, 200, 120, 40), frameShape('box', 300, 200, 120, 40, angle))
    for (const s of [0.25, 0.5, 0.75]) {
      const mid = shapeAt(t, s * S)
      const f = frameOf(mid)
      expect(mid.angle).toBeCloseTo(angle * s, 5)
      expect(f.u1 - f.u0).toBeCloseTo(120, 3)
      expect(f.v1 - f.v0).toBeCloseTo(40, 3)
      expect(centreOf(mid).x).toBeCloseTo(300, 3)
      expect(centreOf(mid).y).toBeCloseTo(200, 3)
    }
  })

  it.each(TURNS)('an ellipse turned %s keeps its size', (_, angle) => {
    const t = turning(frameShape('ellipse', 50, 60, 30, 10), frameShape('ellipse', 50, 60, 30, 10, angle))
    const f = frameOf(shapeAt(t, S / 2))
    expect(f.u1 - f.u0).toBeCloseTo(30, 4)
    expect(f.v1 - f.v0).toBeCloseTo(10, 4)
  })

  it.each(TURNS)('a polygon turned %s keeps its area', (_, angle) => {
    const t = turning(turnedSquare(500, 400, 80, 0), turnedSquare(500, 400, 80, angle))
    const mid = shapeAt(t, S / 2)
    expect(polygonArea(mid)).toBeCloseTo(6400, 0)
    expect(centreOf(mid).x).toBeCloseTo(500, 3)
    expect(centreOf(mid).y).toBeCloseTo(400, 3)
  })

  it('a box that also moves and grows turns about its moving centre', () => {
    const t = turning(frameShape('box', 100, 100, 40, 20), frameShape('box', 300, 200, 80, 20, Math.PI))
    const mid = shapeAt(t, S / 2)
    const f = frameOf(mid)
    expect(f.u1 - f.u0).toBeCloseTo(60, 3)
    expect(centreOf(mid).x).toBeCloseTo(200, 3)
    expect(centreOf(mid).y).toBeCloseTo(150, 3)
  })
})

describe('the angle unwraps', () => {
  it.each([
    ['across pi', 3, 3.3, 3.15],
    ['across minus pi', -3, -3.3, -3.15],
    ['across a whole turn', 6.2, 6.4, 6.3],
    ['through a whole turn, not standing still', 0, 2 * Math.PI, Math.PI],
    ['back the long way', 0.2, 0.2 - 1.5 * Math.PI, 0.2 - 0.75 * Math.PI],
  ])('%s', (_, a, b, mid) => {
    const t = turning(frameShape('box', 0, 0, 10, 4, a), frameShape('box', 0, 0, 10, 4, b))
    expect(shapeAt(t, S / 2).angle).toBeCloseTo(mid, 5)
  })
})

describe('the kernel and shapeAt agree', () => {
  it('on a grid of points through a turning box, ellipse and polygon', () => {
    const tracks = [
      turning(frameShape('box', 50, 50, 60, 20), frameShape('box', 60, 55, 40, 30, 2.5)),
      turning(frameShape('ellipse', 50, 50, 60, 20), frameShape('ellipse', 40, 50, 30, 50, -1.2)),
      turning(turnedSquare(50, 50, 40, 0.3), turnedSquare(55, 45, 50, 1.9)),
    ]
    for (const t of tracks) {
      for (const s of [0, 0.3, 0.5, 0.8]) {
        const shape = shapeAt(t, s * S)
        let differ = 0
        for (let x = 0.5; x < 100; x += 3) for (let y = 0.5; y < 100; y += 3) if (trackContainsAt(t, s * S, x, y) !== containsPoint(shape, x, y)) differ++
        expect(differ).toBe(0)
      }
    }
  })
})

describe('turned boxes split the screen exactly', () => {
  it('two turned boxes sharing an edge take every point on it once', () => {
    const angle = 0.5
    const left = trackOf([key(null, { kind: 'box', angle, u0: 0, v0: 0, u1: 10, v1: 10 })])
    const right = trackOf([key(null, { kind: 'box', angle, u0: 10, v0: 0, u1: 20, v1: 10 })])
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    let twice = 0
    let never = 0
    for (let v = 1; v < 9; v += 0.0137) {
      // Points a float32 step or two either side of the shared edge u = 10.
      const x0 = 10 * c - v * s
      const y0 = 10 * s + v * c
      for (const dx of [-2e-6, -1e-6, 0, 1e-6, 2e-6]) {
        const x = Math.fround(x0 + dx)
        const y = Math.fround(y0)
        const a = trackContainsAt(left, 0, x, y)
        const b = trackContainsAt(right, 0, x, y)
        if (a && b) twice++
        if (!a && !b) never++
      }
    }
    expect(twice).toBe(0)
    expect(never).toBe(0)
  })
})

describe('quarter turns are exact', () => {
  it('cos and sin are exactly 0 or 1 at every quarter, also past a whole turn', () => {
    for (let q = -8; q <= 8; q++) {
      const a = (q * Math.PI) / 2
      const c = [1, 0, -1, 0][((q % 4) + 4) % 4]
      const s = [0, 1, 0, -1][((q % 4) + 4) % 4]
      expect([turnCos(a), turnSin(a)]).toEqual([c, s])
      expect([turnCos(Math.fround(a)), turnSin(Math.fround(a))]).toEqual([c, s])
    }
  })

  it('a box at a quarter turn tests like the upright box of swapped sides', () => {
    // u along y, v along minus x: u in [0, 10), v in [0, 20) covers x in (-20, 0], y in [0, 10).
    for (const angle of [Math.PI / 2, Math.PI / 2 + 2 * Math.PI, Math.PI / 2 - 4 * Math.PI]) {
      const t = trackOf([key(null, { kind: 'box', angle, u0: 0, v0: 0, u1: 10, v1: 20 })])
      const at = (x: number, y: number) => trackContainsAt(t, 0, x, y)
      expect([at(0, 0), at(-19.999, 9.999), at(-20, 5), at(0.001, 5), at(-10, 10), at(-10, -0.001)]).toEqual([true, true, false, false, false, false])
    }
  })
})
