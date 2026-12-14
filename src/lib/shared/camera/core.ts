/**
 * The camera's view maths, pure, shared with the engine and the plots.
 * WORLD units (grid px, gaze units, medium px) to SCREEN px from the frame's
 * top left, one uniform zoom: screen = world × zoom + (x, y).
 */
export type Point = { x: number; y: number }
export type View = { x: number; y: number; zoom: number }
export type Bounds = {
  left: number
  top: number
  right: number
  bottom: number
}
export type Size = { width: number; height: number }
export type Insets = {
  top: number
  right: number
  bottom: number
  left: number
}

export const boundsOf = (r: {
  x: number
  y: number
  width: number
  height: number
}): Bounds => ({
  left: r.x,
  top: r.y,
  right: r.x + r.width,
  bottom: r.y + r.height,
})

export const toScreen = (v: View, x: number, y: number): Point => ({
  x: x * v.zoom + v.x,
  y: y * v.zoom + v.y,
})
export const toWorld = (v: View, x: number, y: number): Point => ({
  x: (x - v.x) / v.zoom,
  y: (y - v.y) / v.zoom,
})

const NONE: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

/** The zoom that shows all of `world` in the room `insets` leave. */
export function fitZoom(world: Bounds, frame: Size, insets = NONE): number {
  const roomW = Math.max(1, frame.width - insets.left - insets.right)
  const roomH = Math.max(1, frame.height - insets.top - insets.bottom)
  return Math.min(
    roomW / (world.right - world.left || 1),
    roomH / (world.bottom - world.top || 1)
  )
}

/** `world` centred in the room `insets` leave, at `zoom` (default: the fit). */
export function fitView(
  world: Bounds,
  frame: Size,
  insets = NONE,
  zoom = fitZoom(world, frame, insets)
): View {
  const roomW = Math.max(1, frame.width - insets.left - insets.right)
  const roomH = Math.max(1, frame.height - insets.top - insets.bottom)
  return {
    zoom,
    x:
      insets.left +
      (roomW - (world.right - world.left) * zoom) / 2 -
      world.left * zoom,
    y:
      insets.top +
      (roomH - (world.bottom - world.top) * zoom) / 2 -
      world.top * zoom,
  }
}

/** `v` at `zoom`, the world point under screen point `anchor` held still. */
export function zoomAround(v: View, zoom: number, anchor: Point | null): View {
  if (!anchor) return { ...v, zoom }
  const k = zoom / v.zoom
  return {
    zoom,
    x: anchor.x - (anchor.x - v.x) * k,
    y: anchor.y - (anchor.y - v.y) * k,
  }
}
