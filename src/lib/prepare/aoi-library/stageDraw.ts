import type { OutlineShape } from '$lib/data/types'
import type { Track } from '$lib/data/hits/types'
import { holds, keyIndexAt } from '$lib/data/aois/outlines'
import { centreOf, cornerPoints, crossingEdges, type Point } from '$lib/data/aois/shape'
import { turnCos, turnSin } from '$lib/data/hits/track'
import { toScreen, type View } from '$lib/shared/camera/core'
import { frameCorners, handlesOf, rotateStem, type HandleMode, type HandlePlace } from './geometry'
import * as P from './paint'

/**
 * Pure canvas drawing helpers for the AOI library stage: outline paths,
 * crossing-edge highlights, motion paths, and selection handles.
 */

/** Begins a path tracing world `points` projected to screen space. */
export function traceScreenPoints(ctx: CanvasRenderingContext2D, view: View, points: readonly Point[], close = false) {
  ctx.beginPath()
  for (let i = 0; i < points.length; i++) {
    const q = toScreen(view, points[i].x, points[i].y)
    if (i === 0) ctx.moveTo(q.x, q.y)
    else ctx.lineTo(q.x, q.y)
  }
  if (close) ctx.closePath()
}

/** Paints a square handle centred at `(x, y)` in screen px with its ink border and halo. */
export function drawSquareHandle(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, fill: string) {
  ctx.beginPath()
  ctx.rect(x - size / 2, y - size / 2, size, size)
  ctx.fillStyle = fill
  ctx.fill()
  P.haloStroke(ctx, P.INK, P.HANDLE_BORDER)
}

/** Begins the canvas path for an outline shape (box, polygon, or rotated ellipse). */
export function shapePath(ctx: CanvasRenderingContext2D, view: View, shape: OutlineShape) {
  ctx.beginPath()
  if (shape.kind !== 'ellipse') {
    const pts = cornerPoints(shape)
    for (let i = 0; i < pts.length; i += 2) {
      const q = toScreen(view, pts[i], pts[i + 1])
      if (i === 0) ctx.moveTo(q.x, q.y)
      else ctx.lineTo(q.x, q.y)
    }
    ctx.closePath()
    return
  }
  const c = toScreen(view, centreOf(shape).x, centreOf(shape).y)
  const w = (shape.u1 - shape.u0) * view.zoom
  const h = (shape.v1 - shape.v0) * view.zoom
  ctx.save()
  ctx.translate(c.x, c.y)
  ctx.rotate(shape.angle)
  ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2)
  ctx.restore()
}

/**
 * The one handle look: an 8 px square with an ink border, over its halo;
 * ink-filled on a keyframe, white between keyframes. On the frame: its
 * thin outline, eight squares and a round rotate handle on a stem above.
 * On a polygon's corners: a square per corner and a small white dot in
 * the middle of each edge, where a corner can be added.
 */
export function drawHandles(
  ctx: CanvasRenderingContext2D,
  view: View,
  shape: OutlineShape,
  mode: HandleMode,
  place: HandlePlace,
  keyed: boolean,
  selectedAt: number | null
) {
  if (mode === 'frame' && shape.kind !== 'box') {
    traceScreenPoints(ctx, view, frameCorners(shape), true)
    P.haloStroke(ctx, P.INK, 1)
  }
  for (const h of handlesOf(shape, mode, place)) {
    const q = toScreen(view, h.at.x, h.at.y)
    if (h.handle.kind === 'insert' || h.handle.kind === 'rotate') {
      if (h.handle.kind === 'rotate') {
        const s = rotateStem(shape, place.below)
        const stem = toScreen(view, s.x, s.y)
        ctx.beginPath()
        ctx.moveTo(stem.x, stem.y)
        ctx.lineTo(q.x, q.y)
        P.haloStroke(ctx, P.INK, 1)
      }
      ctx.beginPath()
      ctx.arc(q.x, q.y, h.handle.kind === 'insert' ? P.HANDLE / 2 - 1 : P.HANDLE / 2 + 1, 0, Math.PI * 2)
      ctx.fillStyle = h.handle.kind === 'insert' || !keyed ? P.WHITE : P.INK
      ctx.fill()
      P.haloStroke(ctx, P.INK, P.HANDLE_BORDER)
    } else {
      drawSquareHandle(ctx, q.x, q.y, P.HANDLE, keyed ? P.INK : P.WHITE)
    }
    if (h.handle.kind === 'corner' && h.handle.index === selectedAt) {
      ctx.beginPath()
      ctx.rect(q.x - P.HANDLE / 2 - 3, q.y - P.HANDLE / 2 - 3, P.HANDLE + 6, P.HANDLE + 6)
      P.haloStroke(ctx, P.INK, P.HANDLE_BORDER)
    }
  }
}

/** The edges of a polygon that cross another, red over the outline: it counts the overlap of its loops as outside. */
export function drawCrossed(ctx: CanvasRenderingContext2D, view: View, shape: OutlineShape) {
  if (shape.kind !== 'polygon') return
  const edges = crossingEdges(shape.points)
  if (edges.length === 0) return
  const p = cornerPoints(shape)
  const n = p.length / 2
  ctx.beginPath()
  for (const i of edges) {
    const a = toScreen(view, p[2 * i], p[2 * i + 1])
    const j = (i + 1) % n
    const b = toScreen(view, p[2 * j], p[2 * j + 1])
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
  }
  P.haloStroke(ctx, P.CROSSED, P.FOCUS_STROKE)
}

/** Each key's centre (the middle of its frame) as x, y pairs, read from the outline's geometry. */
export function keyCentres(part: Track): Float32Array {
  const n = part.keyTimeUs.length
  const out = new Float32Array(n * 2)
  const g = part.geometry
  for (let k = 0; k < n; k++) {
    const a = part.keyOffsets[k]
    let u0 = Infinity
    let u1 = -Infinity
    let v0 = Infinity
    let v1 = -Infinity
    for (let i = a + 1; i + 1 < part.keyOffsets[k + 1]; i += 2) {
      u0 = Math.min(u0, g[i])
      u1 = Math.max(u1, g[i])
      v0 = Math.min(v0, g[i + 1])
      v1 = Math.max(v1, g[i + 1])
    }
    const c = turnCos(g[a])
    const s = turnSin(g[a])
    const mu = (u0 + u1) / 2
    const mv = (v0 + v1) / 2
    out[k * 2] = mu * c - mv * s
    out[k * 2 + 1] = mu * s + mv * c
  }
  return out
}

/**
 * The motion path: the keys' centres joined in time order, a dot per key
 * (squares hold), the one at the playhead filled. However dense the keys,
 * one line and two batched dot paths: a dot closer than its own size to
 * the last one drawn is left out, the playhead's never.
 */
export function drawMotionPath(ctx: CanvasRenderingContext2D, view: View, part: Track, at: Float32Array, timeUs: number) {
  const times = part.keyTimeUs
  const n = times.length
  if (n === 0 || (n === 1 && Math.abs(times[0] - timeUs) <= 1)) return
  const p0 = toScreen(view, at[0], at[1])
  ctx.beginPath()
  ctx.moveTo(p0.x, p0.y)
  for (let k = 1; k < n; k++) {
    const q = toScreen(view, at[k * 2], at[k * 2 + 1])
    ctx.lineTo(q.x, q.y)
  }
  P.haloStroke(ctx, P.INK, P.PATH_STROKE)
  const here = keyIndexAt(part, timeUs)
  for (const square of [false, true]) {
    ctx.beginPath()
    let lastX = -Infinity
    let lastY = -Infinity
    for (let k = 0; k < n; k++) {
      if (k === here || holds(part, k) !== square) continue
      const q = toScreen(view, at[k * 2], at[k * 2 + 1])
      if (Math.hypot(q.x - lastX, q.y - lastY) < P.PATH_DOT * 2) continue
      lastX = q.x
      lastY = q.y
      if (square) ctx.rect(q.x - P.PATH_DOT, q.y - P.PATH_DOT, P.PATH_DOT * 2, P.PATH_DOT * 2)
      else {
        ctx.moveTo(q.x + P.PATH_DOT, q.y)
        ctx.arc(q.x, q.y, P.PATH_DOT, 0, Math.PI * 2)
      }
    }
    ctx.fillStyle = P.WHITE
    ctx.fill()
    P.haloStroke(ctx, P.INK, P.HANDLE_BORDER)
  }
  if (here >= 0) {
    const q = toScreen(view, at[here * 2], at[here * 2 + 1])
    ctx.beginPath()
    if (holds(part, here)) ctx.rect(q.x - P.PATH_DOT, q.y - P.PATH_DOT, P.PATH_DOT * 2, P.PATH_DOT * 2)
    else ctx.arc(q.x, q.y, P.PATH_DOT, 0, Math.PI * 2)
    ctx.fillStyle = P.INK
    ctx.fill()
    P.haloStroke(ctx, P.INK, P.HANDLE_BORDER)
  }
}
