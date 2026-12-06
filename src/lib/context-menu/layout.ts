import {
  MENU_WIDTH,
  MENU_MAX_HEIGHT,
  ITEM_HEIGHT,
  DIVIDER_HEIGHT,
  HEADING_HEIGHT,
  THUMBNAIL_ITEM_HEIGHT,
  SEARCH_HEIGHT,
  DEFAULT_COMPONENT_HEIGHT,
} from './const'
import { type MenuFlyoutItem, type MenuItem, isMenuComponentItem } from './types'
import { adjustForViewport, type Dimensions } from '$lib/shared/placement'

const estimateMenuHeight = (
  items: MenuItem[] | undefined,
  hasContent: boolean
): number => {
  if (hasContent) return 50
  if (items && items.length > 0) {
    return items.reduce((acc, it) => {
      if (it.isDivider) return acc + (it.label ? HEADING_HEIGHT : DIVIDER_HEIGHT)
      return acc + (it.thumbnail ? THUMBNAIL_ITEM_HEIGHT : ITEM_HEIGHT)
    }, 0)
  }
  return 0
}

export const getMenuSize = (
  items: MenuItem[] | undefined,
  hasContent: boolean,
  options: { search?: string; maxHeight?: number } = {}
): Dimensions => {
  const estimatedHeight =
    estimateMenuHeight(items, hasContent) + (options.search ? SEARCH_HEIGHT : 0)
  return {
    width: MENU_WIDTH,
    height: Math.min(estimatedHeight, options.maxHeight ?? MENU_MAX_HEIGHT),
  }
}

/** Where a flyout opens beside its row: overlapping it by 4px, mirrored to
 *  the left when the right side has no room. */
export const flyoutPlacement = (
  item: MenuFlyoutItem,
  row: DOMRect
): { x: number; y: number; width: number } => {
  const size = isMenuComponentItem(item)
    ? {
        width: item.componentWidth ?? MENU_WIDTH,
        height: item.componentHeight ?? DEFAULT_COMPONENT_HEIGHT,
      }
    : {
        width: item.childrenWidth ?? MENU_WIDTH,
        height: getMenuSize(item.children, false).height,
      }
  const placed = adjustForViewport(
    { x: row.right - 4, y: row.top - 2 },
    size,
    { width: window.innerWidth, height: window.innerHeight },
    row,
    true
  )
  const x = placed.isFlippedX ? row.left - size.width + 4 : placed.left
  return { x, y: placed.top, width: size.width }
}
