import type { OutlineShape } from '$lib/data/types'
import { boundsOf, centreOf, cornerPoints, frameOf, frameShape, rebase, toAxes, toScreen, type Point } from '$lib/data/aois/shape'

/**
 * What the outline editor does with a shape in medium pixels: the shape a
 * drag draws, the frame's handles (resize and rotate, any kind) and a
 * polygon's corner handles, which of them fit on screen, the cursor each
 * takes, and the shape a handle drag makes. Every edit works in the shape's
 * own axes, so its angle stays as it is unless the rotate handle turns it.
 * Pure.
 */

/** An upright box or oval spanning two corners. */
export function fromCorners(kind: 'box' | 'ellipse', a: Point, b: Point): OutlineShape {
  const left = Math.min(a.x, b.x)
  const right = Math.max(a.x, b.x)
  const top = Math.min(a.y, b.y)
  const bottom = Math.max(a.y, b.y)
  return frameShape(kind, (left + right) / 2, (top + bottom) / 2, right - left, bottom - top)
}

/** Whether a drawn shape is big enough to keep (a click is not an outline). */
export function isUsable(shape: OutlineShape, min = 6): boolean {
  const b = boundsOf(shape)
  return b.right - b.left >= min && b.bottom - b.top >= min
}

// ── Handles ─────────────────────────────────────────────────────────────────

/**
 * What a drag can take. On the frame: its eight resize handles (`sx`, `sy`
 * the side, 0 the middle) and the rotate handle. On a polygon's corners: a
 * corner, and the middle of the edge before corner `index`, where a click
 * adds a corner.
 */
export type Handle =
  | { kind: 'edge'; sx: -1 | 0 | 1; sy: -1 | 0 | 1 }
  | { kind: 'rotate' }
  | { kind: 'corner'; index: number }
  | { kind: 'insert'; index: number }

/** Which handles show: the frame (any shape), or a polygon's corners. */
export type HandleMode = 'frame' | 'corners'

/** How the frame's handles are placed on screen: the zoom (screen pixels per medium pixel), how far the rotate handle stands off the frame, and whether it stands below (the top is off screen). */
export interface HandlePlace {
  zoom: number
  /** Screen pixels between the frame's edge and the rotate handle. */
  lift: number
  below: boolean
}

/** Under this many screen pixels the frame's shorter side drops its middle squares; under {@link CORNERS_FROM}, its corner squares too (move and rotate stay). */
export const MIDDLES_FROM = 24
export const CORNERS_FROM = 12

/** Which resize squares fit a frame of this screen size: about three handles a side for all, half that for the corners alone. */
export function squaresFor(widthPx: number, heightPx: number): 'all' | 'corners' | 'none' {
  const side = Math.min(widthPx, heightPx)
  return side >= MIDDLES_FROM ? 'all' : side >= CORNERS_FROM ? 'corners' : 'none'
}

/** The middle of the frame's top edge (or, `below`, its bottom edge), where the rotate handle's stem starts. */
export function rotateStem(shape: OutlineShape, below: boolean): Point {
  const f = frameOf(shape)
  return toScreen(f.angle, (f.u0 + f.u1) / 2, below ? f.v1 : f.v0)
}

/** The handles of a shape and where they are on screen (medium pixels). */
export function handlesOf(shape: OutlineShape, mode: HandleMode, place: HandlePlace): { handle: Handle; at: Point }[] {
  const out: { handle: Handle; at: Point }[] = []
  if (mode === 'corners' && shape.kind === 'polygon') {
    const p = cornerPoints(shape)
    const n = p.length / 2
    for (let i = 0; i < n; i++) {
      const j = (i + n - 1) % n
      out.push({ handle: { kind: 'insert', index: i }, at: { x: (p[2 * j] + p[2 * i]) / 2, y: (p[2 * j + 1] + p[2 * i + 1]) / 2 } })
    }
    // Corners last, so they win over a nearby insert handle.
    for (let i = 0; i < n; i++) out.push({ handle: { kind: 'corner', index: i }, at: { x: p[2 * i], y: p[2 * i + 1] } })
    return out
  }
  const f = frameOf(shape)
  const mu = (f.u0 + f.u1) / 2
  const mv = (f.v0 + f.v1) / 2
  const lift = place.lift / place.zoom
  out.push({ handle: { kind: 'rotate' }, at: toScreen(f.angle, mu, place.below ? f.v1 + lift : f.v0 - lift) })
  const squares = squaresFor((f.u1 - f.u0) * place.zoom, (f.v1 - f.v0) * place.zoom)
  if (squares === 'none') return out
  const signs: (-1 | 0 | 1)[] = [-1, 0, 1]
  for (const sy of signs) {
    for (const sx of signs) {
      if (sx === 0 && sy === 0) continue
      if (squares === 'corners' && (sx === 0 || sy === 0)) continue
      const u = sx < 0 ? f.u0 : sx > 0 ? f.u1 : mu
      const v = sy < 0 ? f.v0 : sy > 0 ? f.v1 : mv
      out.push({ handle: { kind: 'edge', sx, sy }, at: toScreen(f.angle, u, v) })
    }
  }
  return out
}

/** The four corners of the frame on screen, from (u0, v0) clockwise: the thin frame line. */
export function frameCorners(shape: OutlineShape): Point[] {
  const f = frameOf(shape)
  return [toScreen(f.angle, f.u0, f.v0), toScreen(f.angle, f.u1, f.v0), toScreen(f.angle, f.u1, f.v1), toScreen(f.angle, f.u0, f.v1)]
}

const RESIZE_CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'] as const

/**
 * The resize cursor of the frame square at side (`sx`, `sy`) of a frame
 * turned by `angle`: the direction it pulls on screen, rounded to 45
 * degrees.
 */
export function resizeCursor(sx: -1 | 0 | 1, sy: -1 | 0 | 1, angle: number): (typeof RESIZE_CURSORS)[number] {
  const direction = Math.atan2(sy, sx) + angle
  const eighth = Math.round(direction / (Math.PI / 4))
  return RESIZE_CURSORS[((eighth % 4) + 4) % 4]
}

/** A turning arrow, drawn in ink with a white edge, for the rotate handle (CSS has no rotate cursor). */
export const ROTATE_CURSOR =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24' fill='none' stroke-linecap='round' stroke-linejoin='round'%3E%3Cg stroke='white' stroke-width='5'%3E%3Cpath d='M21 12a9 9 0 1 1-3-6.7'/%3E%3Cpath d='M21 3v6h-6'/%3E%3C/g%3E%3Cg stroke='%231e293b' stroke-width='2'%3E%3Cpath d='M21 12a9 9 0 1 1-3-6.7'/%3E%3Cpath d='M21 3v6h-6'/%3E%3C/g%3E%3C/svg%3E\") 12 12, grab"

/** The cursor over a handle of a shape turned by `angle`. */
export function handleCursor(handle: Handle, angle: number): string {
  if (handle.kind === 'edge') return resizeCursor(handle.sx, handle.sy, angle)
  if (handle.kind === 'rotate') return ROTATE_CURSOR
  return handle.kind === 'insert' ? 'copy' : 'move'
}

// ── Dragging ────────────────────────────────────────────────────────────────

/** A turn lands on a multiple of this when it comes within {@link SNAP_REACH}. */
export const SNAP_STEP = Math.PI / 12
export const SNAP_REACH = (2 * Math.PI) / 180

/**
 * An angle held to the nearest multiple of 15 degrees when it is within
 * about 2 degrees of one, so a straight box is easy to hit, also by touch.
 * The snapped value is the exact multiple (0 is exactly 0). `free` (Shift)
 * turns the snap off.
 */
export function snapAngle(angle: number, free: boolean): number {
  if (free) return angle
  const k = Math.round(angle / SNAP_STEP)
  if (Math.abs(angle - k * SNAP_STEP) > SNAP_REACH) return angle
  return k === 0 ? 0 : k * SNAP_STEP
}

/**
 * The angle the rotate handle points at when dragged to `to`, about the
 * shape's frame centre: straight up from the centre is the shape's own
 * angle 0 (below: straight down). The turn adds up continuously across a
 * drag: `last` is the angle the drag reached before, and the new one is the
 * one nearest it.
 */
export function rotateAngle(shape: OutlineShape, to: Point, last: number, below: boolean): number {
  const m = centreOf(shape)
  const pointing = Math.atan2(to.y - m.y, to.x - m.x) + (below ? -Math.PI / 2 : Math.PI / 2)
  return rebase(pointing, last)
}

/** The shape turned to `angle` about its frame centre, its numbers otherwise as they are. */
export function turnTo(shape: OutlineShape, angle: number): OutlineShape {
  if (angle === shape.angle) return shape
  const f = frameOf(shape)
  const mu = (f.u0 + f.u1) / 2
  const mv = (f.v0 + f.v1) / 2
  const m = toScreen(f.angle, mu, mv)
  const c = toAxes(angle, m.x, m.y)
  return mapNumbers(shape, angle, (u, v) => ({ x: c.x + u - mu, y: c.y + v - mv }))
}

/** Every number of the shape (in its axes) mapped through `map`. */
function mapNumbers(shape: OutlineShape, angle: number, map: (u: number, v: number) => Point): OutlineShape {
  if (shape.kind === 'polygon') {
    const points: number[] = []
    for (let i = 0; i + 1 < shape.points.length; i += 2) {
      const q = map(shape.points[i], shape.points[i + 1])
      points.push(q.x, q.y)
    }
    return { kind: 'polygon', angle, points }
  }
  const a = map(shape.u0, shape.v0)
  const b = map(shape.u1, shape.v1)
  return { kind: shape.kind, angle, u0: Math.min(a.x, b.x), v0: Math.min(a.y, b.y), u1: Math.max(a.x, b.x), v1: Math.max(a.y, b.y) }
}

/**
 * The shape with frame square (`sx`, `sy`) dragged to `to` (a screen
 * point), along the shape's own axes: the dragged side follows the pointer,
 * the opposite side stays. A side never passes the opposite one: it stops
 * at `min` pixels (the shape never flips). `keepRatio` (Shift) scales both
 * axes alike.
 */
export function resizeTo(shape: OutlineShape, sx: -1 | 0 | 1, sy: -1 | 0 | 1, to: Point, keepRatio: boolean, min = 4): OutlineShape {
  const at = toAxes(shape.angle, to.x, to.y)
  const f = frameOf(shape)
  const scaleOf = (side: -1 | 0 | 1, pointer: number, low: number, high: number): number => {
    const span = high - low
    if (side === 0 || span === 0) return 1
    const next = side > 0 ? pointer - low : high - pointer
    return Math.max(min, next) / span
  }
  let ku = scaleOf(sx, at.x, f.u0, f.u1)
  let kv = scaleOf(sy, at.y, f.v0, f.v1)
  if (keepRatio) {
    if (sx !== 0 && sy !== 0) ku = kv = Math.max(ku, kv)
    else if (sx === 0) ku = kv
    else kv = ku
  }
  const anchorU = sx === 0 ? (f.u0 + f.u1) / 2 : sx < 0 ? f.u1 : f.u0
  const anchorV = sy === 0 ? (f.v0 + f.v1) / 2 : sy < 0 ? f.v1 : f.v0
  return mapNumbers(shape, f.angle, (u, v) => ({ x: ku === 1 ? u : anchorU + (u - anchorU) * ku, y: kv === 1 ? v : anchorV + (v - anchorV) * kv }))
}

/** A polygon with corner `index` at the screen point `to`; a click on edge `index`'s middle inserts a corner there. Other shapes stay as they are. */
export function moveCorner(shape: OutlineShape, handle: { kind: 'corner' | 'insert'; index: number }, to: Point): OutlineShape {
  if (shape.kind !== 'polygon') return shape
  const at = toAxes(shape.angle, to.x, to.y)
  const points = [...shape.points]
  if (handle.kind === 'corner') {
    points[handle.index * 2] = at.x
    points[handle.index * 2 + 1] = at.y
  } else points.splice(handle.index * 2, 0, at.x, at.y)
  return { kind: 'polygon', angle: shape.angle, points }
}

// ── Exact numbers ───────────────────────────────────────────────────────────

/** A shape's frame as the numbers row shows it: centre x, y and size in medium pixels, angle in degrees within (-180, 180]. */
export interface FrameNumbers {
  x: number
  y: number
  width: number
  height: number
  angle: number
}

/** An angle in radians as degrees within (-180, 180]. */
export function degreesOf(angle: number): number {
  let d = (angle * 180) / Math.PI
  d -= 360 * Math.ceil((d - 180) / 360)
  return d
}

export function frameNumbers(shape: OutlineShape): FrameNumbers {
  const f = frameOf(shape)
  const m = centreOf(shape)
  return { x: m.x, y: m.y, width: f.u1 - f.u0, height: f.v1 - f.v0, angle: degreesOf(f.angle) }
}

/**
 * The shape with one frame number typed: the centre moves the shape, a size
 * scales it about its centre (at least `min` pixels), an angle (degrees)
 * turns it about its centre to the turn nearest its own angle, so a typed
 * 10 after 370 stays a small turn. Typed 0, 90, ... store exactly.
 */
export function withFrameNumber(shape: OutlineShape, field: keyof FrameNumbers, value: number, min = 4): OutlineShape {
  if (!Number.isFinite(value)) return shape
  const f = frameOf(shape)
  const now = frameNumbers(shape)
  if (field === 'angle') {
    const k = value / 15
    if (!Number.isInteger(k)) return turnTo(shape, rebase((value * Math.PI) / 180, f.angle))
    // A multiple of 15 degrees, in the whole turn nearest the shape's angle, as an exact multiple of the snap step.
    const m = k + 24 * Math.round((f.angle - k * SNAP_STEP) / (2 * Math.PI))
    return turnTo(shape, m === 0 ? 0 : m * SNAP_STEP)
  }
  if (field === 'x' || field === 'y') {
    const d = toAxes(f.angle, field === 'x' ? value - now.x : 0, field === 'y' ? value - now.y : 0)
    return mapNumbers(shape, f.angle, (u, v) => ({ x: u + d.x, y: v + d.y }))
  }
  const mu = (f.u0 + f.u1) / 2
  const mv = (f.v0 + f.v1) / 2
  const span = field === 'width' ? f.u1 - f.u0 : f.v1 - f.v0
  if (span === 0) return shape
  const k = Math.max(min, value) / span
  return mapNumbers(shape, f.angle, (u, v) => ({ x: field === 'width' ? mu + (u - mu) * k : u, y: field === 'height' ? mv + (v - mv) * k : v }))
}
