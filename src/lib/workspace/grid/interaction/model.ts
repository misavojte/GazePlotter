import {
  gridToPixelDimensions,
  gridToPixelPosition,
  type PixelBounds,
} from '../pixels'
import type { GridConfig, GridItemPosition } from '../types'

export type InteractionPoint = {
  x: number
  y: number
}

/** What the interaction layer moves and resizes: one item's placement. */
export type GridInteractionRect = GridItemPosition

export type ResizeDirection = 'tl' | 'tr' | 'bl' | 'br'

export type MarqueeBounds = PixelBounds

/** What a press asks for. A single-item move is a group of one. */
export type Gesture =
  | { kind: 'moving'; items: GridInteractionRect[] }
  | {
      kind: 'resizing'
      item: GridInteractionRect
      min: { w: number; h: number }
      direction: ResizeDirection
    }
  | { kind: 'panning' }
  | { kind: 'selecting' }

type MoveMember = {
  id: number
  origin: GridInteractionRect
  preview: GridInteractionRect
}

/**
 * A gesture under way. Move, resize and marquee keep the press in GRID px, so
 * whatever the camera does mid-drag (edge auto-pan, a zoom) the grabbed point
 * stays under the pointer. A pan keeps it in screen px: it moves the camera.
 */
export type GridInteractionSession =
  | { kind: 'idle' }
  | {
      kind: 'panning'
      pointerStart: InteractionPoint
      cameraStart: InteractionPoint
    }
  | { kind: 'moving'; startGrid: InteractionPoint; members: MoveMember[] }
  | {
      kind: 'resizing'
      startGrid: InteractionPoint
      origin: GridInteractionRect
      preview: GridInteractionRect
      min: { w: number; h: number }
      direction: ResizeDirection
    }
  | { kind: 'selecting'; startGrid: InteractionPoint; currentGrid: InteractionPoint }

export type GridInteractionMode = GridInteractionSession['kind']

export function startSession(
  gesture: Gesture,
  grid: InteractionPoint,
  pointer: InteractionPoint,
  camera: InteractionPoint
): GridInteractionSession {
  switch (gesture.kind) {
    case 'panning':
      return { kind: 'panning', pointerStart: pointer, cameraStart: camera }
    case 'selecting':
      return { kind: 'selecting', startGrid: grid, currentGrid: grid }
    case 'moving':
      return {
        kind: 'moving',
        startGrid: grid,
        members: gesture.items.map(rect => ({
          id: rect.id,
          origin: { ...rect },
          preview: { ...rect },
        })),
      }
    case 'resizing':
      return {
        kind: 'resizing',
        startGrid: grid,
        origin: { ...gesture.item },
        preview: { ...gesture.item },
        min: gesture.min,
        direction: gesture.direction,
      }
  }
}

/** The session with the pointer at `grid` (grid px). A pan is the camera's. */
export function followPointer(
  session: GridInteractionSession,
  grid: InteractionPoint,
  config: GridConfig
): GridInteractionSession {
  if (session.kind === 'selecting') return { ...session, currentGrid: grid }
  if (session.kind !== 'moving' && session.kind !== 'resizing') return session

  // Whole cells travelled since the press, to the nearest.
  const dx = Math.round((grid.x - session.startGrid.x) / (config.cellSize.width + config.gap))
  const dy = Math.round((grid.y - session.startGrid.y) / (config.cellSize.height + config.gap))

  // No clamp at the origin: a preview may sit above or left of it, and the
  // commit shifts the whole layout back to non-negative cells
  // (`translateLayout`). One shared delta keeps a group's relative layout.
  if (session.kind === 'moving') {
    return {
      ...session,
      members: session.members.map(member => ({
        ...member,
        preview: { ...member.origin, x: member.origin.x + dx, y: member.origin.y + dy },
      })),
    }
  }

  // Left corners (tl, bl) invert dx so dragging right shrinks w; top corners
  // (tl, tr) invert dy. The opposite edge stays put, so a shrink from the
  // left or top slides x or y by the amount removed (negative is fine).
  const { origin, min, direction } = session
  const fromLeft = direction === 'tl' || direction === 'bl'
  const fromTop = direction === 'tl' || direction === 'tr'
  const w = Math.max(min.w, origin.w + (fromLeft ? -dx : dx))
  const h = Math.max(min.h, origin.h + (fromTop ? -dy : dy))
  return {
    ...session,
    preview: {
      ...origin,
      x: fromLeft ? origin.x + origin.w - w : origin.x,
      y: fromTop ? origin.y + origin.h - h : origin.y,
      w,
      h,
    },
  }
}

/**
 * A resize as the hand holds it, in cells and parts of a cell: the dragged
 * corner under the pointer (`travel` grid px since the press), the opposite
 * one where it was, never under the plot's least size. The release rounds it
 * to whole cells (the session's preview).
 */
export function heldRectOf(
  session: Extract<GridInteractionSession, { kind: 'resizing' }>,
  travel: InteractionPoint,
  config: GridConfig
): GridInteractionRect {
  const { origin, min, direction } = session
  const pitchX = config.cellSize.width + config.gap
  const pitchY = config.cellSize.height + config.gap
  const fromLeft = direction === 'tl' || direction === 'bl'
  const fromTop = direction === 'tl' || direction === 'tr'
  const w = Math.max(min.w, origin.w + (fromLeft ? -travel.x : travel.x) / pitchX)
  const h = Math.max(min.h, origin.h + (fromTop ? -travel.y : travel.y) / pitchY)
  return {
    id: origin.id,
    x: fromLeft ? origin.x + origin.w - w : origin.x,
    y: fromTop ? origin.y + origin.h - h : origin.y,
    w,
    h,
  }
}

/** The rectangle the two corners span, in grid px, however it was dragged. */
export function marqueeBoundsOf(
  session: Extract<GridInteractionSession, { kind: 'selecting' }>
): MarqueeBounds {
  const { startGrid: a, currentGrid: b } = session
  return {
    left: Math.min(a.x, b.x),
    top: Math.min(a.y, b.y),
    right: Math.max(a.x, b.x),
    bottom: Math.max(a.y, b.y),
  }
}

/** Items the rectangle touches: any overlap counts, as on a design canvas. */
export function itemIdsTouchedByMarquee(
  positions: GridItemPosition[],
  bounds: MarqueeBounds,
  config: GridConfig
): number[] {
  return positions
    .filter(position => {
      const { left, top } = gridToPixelPosition(position.x, position.y, config)
      const { width, height } = gridToPixelDimensions(position.w, position.h, config)
      return (
        left < bounds.right &&
        left + width > bounds.left &&
        top < bounds.bottom &&
        top + height > bounds.top
      )
    })
    .map(position => position.id)
}

/** The layout as it would land: each previewed item at its preview. */
export function withPreviews<T extends GridItemPosition>(
  positions: T[],
  previews: GridInteractionRect[]
): T[] {
  if (previews.length === 0) return positions
  const byId = new Map(previews.map(preview => [preview.id, preview]))
  return positions.map(position => {
    const preview = byId.get(position.id)
    return preview ? { ...position, ...preview } : position
  })
}
