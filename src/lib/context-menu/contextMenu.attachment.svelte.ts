import { untrack } from 'svelte'
import type { Attachment } from 'svelte/attachments'
import {
  useContextMenu,
  type ContextMenuState,
} from './contextMenuState.svelte'
import {
  getMenuSize,
} from './layout'
import {
  placeInViewport,
  computePlacement,
  VIEWPORT_PADDING,
  attachOutsideDismiss,
  computeZIndex,
} from '$lib/shared/placement'
import type {
  ContextMenuOptions,
} from './types'
import { DEFAULT_OFFSET, MENU_SELECTOR } from './const'
import type { GazePlotterSession } from '$lib/session'

/** The options as they stand, their defaults filled in. */
const resolve = (node: HTMLElement, options: ContextMenuOptions) => ({
  anchor: options.anchor ?? node,
  position: options.position ?? 'bottom',
  vAlign: options.verticalAlign ?? 'start',
  hAlign: options.horizontalAlign ?? 'start',
  offset: options.offset ?? DEFAULT_OFFSET,
  disabled: options.disabled ?? false,
})

/**
 * Session-bound menu; resolve at init, use as `{@attach contextMenu(() => options)}`.
 * The options are a getter, read when the menu opens: a change never tears
 * down an open menu, and the menu closes when they turn disabled.
 */
export function useContextMenuAttachment(): (options: () => ContextMenuOptions) => Attachment<HTMLElement> {
  const menu = useContextMenu()
  return options => node => menuOn(() => menu, node, options)
}

/** The same menu for host chrome outside the GazePlotter tree, resolved
 *  through the session when it opens (it may not exist yet at mount). */
export function hostContextMenuAttachment(
  getSession: () => GazePlotterSession | undefined
): (options: () => ContextMenuOptions) => Attachment<HTMLElement> {
  const resolveMenu = () => {
    const session = getSession()
    return session ? useContextMenu(session) : undefined
  }
  return options => node => menuOn(resolveMenu, node, options)
}

const menuOn = (
  resolveMenu: () => ContextMenuState | undefined,
  node: HTMLElement,
  getOptions: () => ContextMenuOptions
) => {
  const ownerId = Symbol('context-menu-owner')

  let ownsMenu = false
  let detachDismiss: (() => void) | null = null
  const atPointer = () => getOptions().trigger === 'pointer'

  const attachGlobalListeners = (anchor: HTMLElement) => {
    if (detachDismiss) return
    detachDismiss = attachOutsideDismiss({
      isInside: target =>
        Boolean(
          target.closest?.(MENU_SELECTOR) ||
            (!atPointer() && (anchor === target || anchor.contains(target))) ||
            target.closest?.('[data-context-menu-ignore]')
        ),
      onDismiss: close,
      // Scrolling anywhere but within the menu itself closes it.
      scroll: {
        anchor,
        keepWithin: target => Boolean(target.closest?.(MENU_SELECTOR)),
      },
    })
  }

  const detachGlobalListeners = () => {
    detachDismiss?.()
    detachDismiss = null
  }

  const finalizeClosure = () => {
    if (!ownsMenu) return
    ownsMenu = false
    detachGlobalListeners()
    getOptions().onClose?.()
  }

  const close = () => {
    if (!ownsMenu) return
    resolveMenu()?.clearOwned(ownerId)
  }

  const openAt = (at?: DOMRect) => {
    const options = getOptions()
    const state = resolve(node, options)
    const menu = resolveMenu()
    if (state.disabled || !menu) return
    const rect = at ?? state.anchor.getBoundingClientRect()

    ownsMenu = true
    const computedZIndex = computeZIndex(state.anchor)

    const baseSize = getMenuSize(options.items, options)
    const menuSize =
      options.width !== undefined
        ? { ...baseSize, width: options.width }
        : baseSize
    const { left, top } = placeInViewport(rect, menuSize, state)
    // Above its anchor (opened upward, or pushed up by the window's foot), the
    // menu hangs from the bottom edge it asked for, kept in the window: the
    // edge then holds against the anchor, and a list taller than the room
    // above scrolls instead of covering the anchor.
    const rises = top < rect.top
    const asked = computePlacement(rect, menuSize, state.position, state.offset, state.hAlign, state.vAlign)
    const bottom = Math.min(asked.y + menuSize.height, window.innerHeight - VIEWPORT_PADDING)

    menu.update({
      items: options.items,
      x: left,
      y: rises ? bottom : top,
      rises,
      selectionMode: options.selectionMode,
      width: options.width,
      search: options.search,
      maxHeight: options.maxHeight,
      ownerId,
      zIndex: computedZIndex + 1,
      cleanup: finalizeClosure,
    })

    options.onOpen?.()
    attachGlobalListeners(state.anchor)
  }

  const disabled = () => getOptions().disabled ?? false

  const onTriggerClick = (e: MouseEvent) => {
    if (disabled() || atPointer()) return
    e.preventDefault()
    e.stopPropagation()

    if (ownsMenu) {
      close()
      return
    }

    openAt()
  }

  const onContextMenu = (e: MouseEvent) => {
    if (disabled()) return
    e.preventDefault()
    if (atPointer()) {
      // Each right-click reopens the menu where it happened.
      e.stopPropagation()
      openAt(new DOMRect(e.clientX, e.clientY, 0, 0))
      return
    }
    onTriggerClick(e)
  }

  node.addEventListener('click', onTriggerClick)
  node.addEventListener('contextmenu', onContextMenu)

  $effect(() => {
    if (disabled()) untrack(close)
  })

  return () => {
    close()
    node.removeEventListener('click', onTriggerClick)
    node.removeEventListener('contextmenu', onContextMenu)
    detachGlobalListeners()
  }
}
