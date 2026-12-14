import type { GridConfig } from './types'
import { GRID_ITEM_FOOT_HEIGHT, GRID_ITEM_HEADER_HEIGHT } from './const'

/** All the grid-to-pixel maths reads: the cell geometry, nothing else. */
export type PixelConfig = Pick<GridConfig, 'cellSize' | 'gap'>

/** A box in grid px: the camera's content, a selection, a marquee. */
export type PixelBounds = {
  left: number
  top: number
  right: number
  bottom: number
}

export function gridToPixelPosition(
  x: number,
  y: number,
  gridConfig: PixelConfig
): { left: number; top: number } {
  return {
    left: x * (gridConfig.cellSize.width + gridConfig.gap),
    top: y * (gridConfig.cellSize.height + gridConfig.gap),
  }
}

/**
 * The pixel box a set of grid items spans, or null for an empty set. One
 * plot and a whole selection are the same question asked of one or many.
 */
export function gridBoundsOf(
  items: { x: number; y: number; w: number; h: number }[],
  gridConfig: PixelConfig
): PixelBounds | null {
  if (items.length === 0) return null

  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const item of items) {
    const position = gridToPixelPosition(item.x, item.y, gridConfig)
    const size = gridToPixelDimensions(item.w, item.h, gridConfig)
    left = Math.min(left, position.left)
    top = Math.min(top, position.top)
    right = Math.max(right, position.left + size.width)
    bottom = Math.max(bottom, position.top + size.height)
  }
  return { left, top, right, bottom }
}

export function gridToPixelDimensions(
  w: number,
  h: number,
  gridConfig: PixelConfig
): { width: number; height: number } {
  return {
    width: w * (gridConfig.cellSize.width + gridConfig.gap) - gridConfig.gap,
    height: h * (gridConfig.cellSize.height + gridConfig.gap) - gridConfig.gap,
  }
}

/** A rectangle in board px. */
export type BoardRect = { x: number; y: number; width: number; height: number }

/** The three rectangles of a tile, board px. */
export type TileRects = { tile: BoardRect; sheet: BoardRect; strip: BoardRect }

/**
 * Where a tile stands on the board, unrounded: the whole tile (the name's band,
 * the sheet and the strip under it), the sheet, which is the plot's rectangle,
 * and the strip, where a plot that plays has its playback and any other is
 * board. Every tile keeps the strip, so sheets of one grid size line up.
 * `travel` is how far a hand has moved it from its cells.
 */
export function tileRects(
  item: { x: number; y: number; w: number; h: number },
  travel: { x: number; y: number },
  gridConfig: PixelConfig
): TileRects {
  const { left, top } = gridToPixelPosition(item.x, item.y, gridConfig)
  const { width, height } = gridToPixelDimensions(item.w, item.h, gridConfig)
  const x = left + travel.x
  const y = top + travel.y
  const sheet = { x, y: y + GRID_ITEM_HEADER_HEIGHT, width, height: Math.max(0, height - GRID_ITEM_HEADER_HEIGHT - GRID_ITEM_FOOT_HEIGHT) }
  return {
    tile: { x, y, width, height },
    sheet,
    strip: { x, y: sheet.y + sheet.height, width, height: GRID_ITEM_FOOT_HEIGHT },
  }
}
