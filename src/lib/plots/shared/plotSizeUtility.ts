import { GRID_ITEM_BODY_PADDING } from '$lib/workspace/grid/const'
import { gridToPixelDimensions } from '$lib/workspace/grid/pixels'
import type { GridConfig } from '$lib/workspace/grid/types'

// Keep plot sizing aligned with the visual body padding inside GridItem.svelte.
const PLOT_CONTAINER_HORIZONTAL_PADDING = GRID_ITEM_BODY_PADDING * 2

/**
 * The drawable figure width in pixels for a plot spanning `gridWidth` grid
 * units: `gridToPixelDimensions().width` minus the grid-item body padding.
 * Used to size the display budget (windows worth evaluating, about one per
 * pixel), so the budget tracks the real available space instead of a
 * hardcoded units-to-px factor.
 */
export function calculatePlotWidthPx(
  gridWidth: number,
  gridConfig: GridConfig
): number {
  const { width } = gridToPixelDimensions(gridWidth, 1, gridConfig)
  return Math.max(0, width - PLOT_CONTAINER_HORIZONTAL_PADDING)
}
