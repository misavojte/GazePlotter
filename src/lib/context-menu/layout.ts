import {
  MENU_WIDTH,
  MENU_MAX_HEIGHT,
  ITEM_HEIGHT,
  DIVIDER_HEIGHT,
  HEADING_HEIGHT,
  TALL_ITEM_HEIGHT,
  SEARCH_HEIGHT,
  DEFAULT_COMPONENT_HEIGHT,
} from './const'
import { type MenuFlyoutItem, type MenuItem, isMenuComponentItem } from './types'
import { adjustForViewport, VIEWPORT_PADDING, type Dimensions } from '$lib/shared/placement'

/** The scrolling body's 4 px inset above and below the rows. */
const MENU_PADDING = 8

const estimateMenuHeight = (
  items: MenuItem[] | undefined,
  hasContent: boolean
): number => {
  if (hasContent) return 50
  if (items && items.length > 0) {
    return items.reduce((acc, it) => {
      if (it.isDivider) return acc + (it.label ? HEADING_HEIGHT : DIVIDER_HEIGHT)
      const tall = it.thumbnail || it.detail || (it.disabled && it.disabledReason)
      return acc + (tall ? TALL_ITEM_HEIGHT : ITEM_HEIGHT)
    }, 0) + MENU_PADDING
  }
  return 0
}

export const getMenuSize = (
  items: MenuItem[] | undefined,
  hasContent: boolean,
  options: { search?: string; maxHeight?: number } = {}
): Dimensions => {
  // The cap is the list's (ContextMenu): a search box stands above it, so a
  // menu opened above its anchor is placed by both and never covers it.
  const list = Math.min(estimateMenuHeight(items, hasContent), options.maxHeight ?? MENU_MAX_HEIGHT)
  return {
    width: MENU_WIDTH,
    height: list + (options.search ? SEARCH_HEIGHT : 0),
  }
}

/** The CSS max-height of a menu's scrolling list: its cap, or less where
 *  the window ends first (a `header` above the list, a search box, counts
 *  against the room). The list is border-box: the cap includes its inset,
 *  as `getMenuSize` estimates it. */
export const listMaxHeight = (
  cap: number,
  y: number,
  rises: boolean,
  header = 0
): string => {
  const room = rises ? `${y - header - VIEWPORT_PADDING}px` : `calc(100dvh - ${y + header + VIEWPORT_PADDING}px)`
  return `min(${cap}px, ${room})`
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
