import type { OutlineShape } from '../types'
import { turnCos, turnSin } from '../hits/track'

/**
 * Outline shapes as values: where their numbers land on screen, their frame,
 * bounds and hit test (the kernel's rules), moving them, the kind changes,
 * the fitted frame of a drawn polygon, and crossed edges. Pure.
 *
 * A shape's numbers are read along the axes its angle turns (see
 * `OutlineShape`): screen x = u cos - v sin, y = u sin + v cos.
 */

export interface Point {
  x: number
  y: number
}

export interface Bounds {
  left: number
  top: number
  right: number
  bottom: number
}

/** A shape's frame: its angle and the box around its numbers, in its own axes. A box's and an ellipse's frame is their box. */
export interface Frame {
  angle: number
  u0: number
  v0: number
  u1: number
  v1: number
}

const TWO_PI = Math.PI * 2
const QUARTER = Math.PI / 2

/** The screen point of (u, v) read along `angle`'s axes. */
export function toScreen(angle: number, u: number, v: number): Point {
  const c = turnCos(angle)
  const s = turnSin(angle)
  return { x: u * c - v * s, y: u * s + v * c }
}

/** A screen point read along `angle`'s axes, as { x: u, y: v }. */
export function toAxes(angle: number, x: number, y: number): Point {
  const c = turnCos(angle)
  const s = turnSin(angle)
  return { x: x * c + y * s, y: y * c - x * s }
}

/** `angle` plus the whole turns that bring it nearest `near`: how any freshly made angle joins the keys around it. */
export function rebase(angle: number, near: number): number {
  return angle + TWO_PI * Math.round((near - angle) / TWO_PI)
}

/** The shape's frame (see {@link Frame}). */
export function frameOf(shape: OutlineShape): Frame {
  if (shape.kind !== 'polygon') return { angle: shape.angle, u0: shape.u0, v0: shape.v0, u1: shape.u1, v1: shape.v1 }
  let u0 = Infinity
  let v0 = Infinity
  let u1 = -Infinity
  let v1 = -Infinity
  const p = shape.points
  for (let i = 0; i + 1 < p.length; i += 2) {
    u0 = Math.min(u0, p[i])
    u1 = Math.max(u1, p[i])
    v0 = Math.min(v0, p[i + 1])
    v1 = Math.max(v1, p[i + 1])
  }
  return { angle: shape.angle, u0, v0, u1, v1 }
}

/** The screen point of the frame's centre: what a shape turns about. */
export function centreOf(shape: OutlineShape): Point {
  const f = frameOf(shape)
  return toScreen(f.angle, (f.u0 + f.u1) / 2, (f.v0 + f.v1) / 2)
}

/** The corners of a box (from (u0, v0), clockwise on screen) or a polygon, as screen x, y pairs. An ellipse has none. */
export function cornerPoints(shape: OutlineShape): number[] {
  if (shape.kind === 'ellipse') return []
  const uv = shape.kind === 'box' ? [shape.u0, shape.v0, shape.u1, shape.v0, shape.u1, shape.v1, shape.u0, shape.v1] : shape.points
  const c = turnCos(shape.angle)
  const s = turnSin(shape.angle)
  const out: number[] = []
  for (let i = 0; i + 1 < uv.length; i += 2) out.push(uv[i] * c - uv[i + 1] * s, uv[i] * s + uv[i + 1] * c)
  return out
}

/** The shape's upright bounds on screen. */
export function boundsOf(shape: OutlineShape): Bounds {
  if (shape.kind === 'ellipse') {
    const a = (shape.u1 - shape.u0) / 2
    const b = (shape.v1 - shape.v0) / 2
    const c = turnCos(shape.angle)
    const s = turnSin(shape.angle)
    const m = centreOf(shape)
    const ex = Math.hypot(a * c, b * s)
    const ey = Math.hypot(a * s, b * c)
    return { left: m.x - ex, top: m.y - ey, right: m.x + ex, bottom: m.y + ey }
  }
  const p = cornerPoints(shape)
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (let i = 0; i + 1 < p.length; i += 2) {
    left = Math.min(left, p[i])
    right = Math.max(right, p[i])
    top = Math.min(top, p[i + 1])
    bottom = Math.max(bottom, p[i + 1])
  }
  return { left, top, right, bottom }
}

/** Whether the screen point lies in the shape by the kernel's rules: a box half-open, an ellipse strictly inside, a polygon by crossings from each edge's lower end. */
export function containsPoint(shape: OutlineShape, x: number, y: number): boolean {
  const { x: u, y: v } = toAxes(shape.angle, x, y)
  if (shape.kind === 'box') return u >= shape.u0 && u < shape.u1 && v >= shape.v0 && v < shape.v1
  if (shape.kind === 'ellipse') {
    const hw = (shape.u1 - shape.u0) / 2
    const hh = (shape.v1 - shape.v0) / 2
    if (!(hw > 0 && hh > 0)) return false
    const du = (u - shape.u0 - hw) / hw
    const dv = (v - shape.v0 - hh) / hh
    return du * du + dv * dv < 1
  }
  const p = shape.points
  const n = p.length >> 1
  let inside = false
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pu = p[2 * j]
    const pv = p[2 * j + 1]
    const qu = p[2 * i]
    const qv = p[2 * i + 1]
    if (pv === qv) continue
    const lower = pv < qv
    const au = lower ? pu : qu
    const av = lower ? pv : qv
    const bu = lower ? qu : pu
    const bv = lower ? qv : pv
    if (v >= av && v < bv && (bu - au) * (v - av) - (bv - av) * (u - au) > 0) inside = !inside
  }
  return inside
}

/** The shape moved by (dx, dy) on screen. */
export function translateShape(shape: OutlineShape, dx: number, dy: number): OutlineShape {
  const { x: du, y: dv } = toAxes(shape.angle, dx, dy)
  if (shape.kind === 'polygon') return { ...shape, points: shape.points.map((n, i) => n + (i % 2 === 0 ? du : dv)) }
  return { ...shape, u0: shape.u0 + du, v0: shape.v0 + dv, u1: shape.u1 + du, v1: shape.v1 + dv }
}

/** An upright box or ellipse centred on (cx, cy), or turned by `angle` about it. */
export function frameShape(kind: 'box' | 'ellipse', cx: number, cy: number, width: number, height: number, angle = 0): OutlineShape {
  const { x: u, y: v } = toAxes(angle, cx, cy)
  return { kind, angle, u0: u - width / 2, v0: v - height / 2, u1: u + width / 2, v1: v + height / 2 }
}

/** A polygon of screen corners (x, y pairs) read along `angle`'s axes. */
export function polygonAt(angle: number, screen: readonly number[]): OutlineShape {
  const c = turnCos(angle)
  const s = turnSin(angle)
  const points: number[] = []
  for (let i = 0; i + 1 < screen.length; i += 2) points.push(screen[i] * c + screen[i + 1] * s, screen[i + 1] * c - screen[i] * s)
  return { kind: 'polygon', angle, points }
}

/** The angle in (-pi/4, pi/4] that frames the same box: a box looks alike every quarter turn. */
function quarterAngle(angle: number): number {
  let a = angle - QUARTER * Math.round(angle / QUARTER)
  if (a <= -Math.PI / 4) a += QUARTER
  return a
}

/** The convex hull of screen x, y pairs (monotone chain). */
function hull(points: readonly number[]): Point[] {
  const ps: Point[] = []
  for (let i = 0; i + 1 < points.length; i += 2) ps.push({ x: points[i], y: points[i + 1] })
  ps.sort((a, b) => a.x - b.x || a.y - b.y)
  if (ps.length < 3) return ps
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const lower: Point[] = []
  for (const p of ps) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: Point[] = []
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
    upper.push(p)
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

/**
 * The frame angle of a drawn polygon: the smallest box around its screen
 * corners lies along one hull side (upright wins a tie). Of the quarter
 * turns that frame the same box, the one in (-pi/4, pi/4].
 */
export function fitAngle(screen: readonly number[]): number {
  const area = (angle: number) => {
    const f = frameOf(polygonAt(angle, screen))
    return (f.u1 - f.u0) * (f.v1 - f.v0)
  }
  let best = 0
  let least = area(0)
  const h = hull(screen)
  for (let i = 0; i < h.length; i++) {
    const a = h[i]
    const b = h[(i + 1) % h.length]
    const angle = quarterAngle(Math.atan2(b.y - a.y, b.x - a.x))
    if (angle === 0) continue
    const value = area(angle)
    if (value < least * (1 - 1e-9)) {
      best = angle
      least = value
    }
  }
  return best
}

/** A drawn polygon (screen corners) in its fitted frame (see {@link fitAngle}). */
export const fittedPolygon = (screen: readonly number[]): OutlineShape => polygonAt(fitAngle(screen), screen)

/** The box of the shape's frame, at its angle: it encloses the shape, so a box from a polygon never shrinks what it covers, and a box made a polygon and back is the same box. */
export function toBox(shape: OutlineShape): OutlineShape {
  return { kind: 'box', ...frameOf(shape) }
}

/** The ellipse inscribed in the shape's frame, at its angle. */
export function toEllipse(shape: OutlineShape): OutlineShape {
  return { kind: 'ellipse', ...frameOf(shape) }
}

/** The shape as a polygon at its angle: a box its four corners exactly (from (u0, v0), clockwise on screen); an ellipse the corners of its frame. */
export function toPolygon(shape: OutlineShape): OutlineShape {
  if (shape.kind === 'polygon') return shape
  return { kind: 'polygon', angle: shape.angle, points: [shape.u0, shape.v0, shape.u1, shape.v0, shape.u1, shape.v1, shape.u0, shape.v1] }
}

/** The shape as `kind` (see {@link toBox}, {@link toEllipse}, {@link toPolygon}). */
export function asKind(shape: OutlineShape, kind: OutlineShape['kind']): OutlineShape {
  if (shape.kind === kind) return shape
  return kind === 'box' ? toBox(shape) : kind === 'ellipse' ? toEllipse(shape) : toPolygon(shape)
}

const orient = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax))

/**
 * Whether two edges of a polygon's corners (u, v pairs) cross: meet at one
 * point inside both. Edges that touch at a corner, or lie on one line (the
 * two sides of a seam that cuts a hole: they cancel in the crossing rule),
 * do not cross. A crossed polygon counts the overlap of its loops as
 * outside, so the editor shows and refuses it.
 */
export function cornersCross(points: ArrayLike<number>, from = 0, count = points.length >> 1): boolean {
  return crossings(points, from, count, true).length > 0
}

/** The edges of a polygon's corners (u, v pairs) that cross another (see {@link cornersCross}): edge i runs from corner i to the next. What the editor draws red. */
export function crossingEdges(points: ArrayLike<number>): number[] {
  return crossings(points, 0, points.length >> 1, false)
}

function crossings(points: ArrayLike<number>, from: number, count: number, first: boolean): number[] {
  const u = (i: number) => points[from + 2 * (i % count)]
  const v = (i: number) => points[from + 2 * (i % count) + 1]
  const out = new Set<number>()
  for (let i = 0; i < count; i++) {
    for (let j = i + 2; j < count; j++) {
      if (i === 0 && j === count - 1) continue
      const d1 = orient(u(i), v(i), u(i + 1), v(i + 1), u(j), v(j))
      const d2 = orient(u(i), v(i), u(i + 1), v(i + 1), u(j + 1), v(j + 1))
      const d3 = orient(u(j), v(j), u(j + 1), v(j + 1), u(i), v(i))
      const d4 = orient(u(j), v(j), u(j + 1), v(j + 1), u(i + 1), v(i + 1))
      if (d1 * d2 < 0 && d3 * d4 < 0) {
        out.add(i)
        out.add(j)
        if (first) return [...out]
      }
    }
  }
  return [...out].sort((a, b) => a - b)
}

/** Whether a shape is a polygon whose edges cross (see {@link cornersCross}). */
export const shapeCrosses = (shape: OutlineShape): boolean => shape.kind === 'polygon' && cornersCross(shape.points)
