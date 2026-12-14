import type { Action } from 'svelte/action'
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
import type { Position, Alignment } from '$lib/shared/placement'
import type {
  ContextMenuOptions,
} from './types'
import { DEFAULT_OFFSET, MENU_SELECTOR } from './const'
import type { GazePlotterSession } from '$lib/session'

interface InternalState {
  anchor: HTMLElement
  position: Position
  vAlign: Alignment
  hAlign: Alignment
  offset: number
  disabled: boolean
}

const resolveInternalState = (
  node: HTMLElement,
  previous: InternalState | null,
  options: ContextMenuOptions
): InternalState => ({
  anchor: options.anchor ?? previous?.anchor ?? node,
  position: options.position ?? previous?.position ?? 'bottom',
  vAlign: options.verticalAlign ?? previous?.vAlign ?? 'start',
  hAlign: options.horizontalAlign ?? previous?.hAlign ?? 'start',
  offset: options.offset ?? previous?.offset ?? DEFAULT_OFFSET,
  disabled: options.disabled ?? previous?.disabled ?? false,
})

/** Session-bound action; resolve at init, use as `use:contextMenuAction`. */
export function useContextMenuAction(): Action<HTMLElement, ContextMenuOptions> {
  const menu = useContextMenu()
  return (node, opts) => contextMenuAction(() => menu, node, opts)
}

/** The same menu for host chrome outside the GazePlotter tree, resolved
 *  through the session when it opens (it may not exist yet at mount). */
export function hostContextMenuAction(
  getSession: () => GazePlotterSession | undefined
): Action<HTMLElement, ContextMenuOptions> {
  const resolve = () => {
    const session = getSession()
    return session ? useContextMenu(session) : undefined
  }
  return (node, opts) => contextMenuAction(resolve, node, opts)
}

const contextMenuAction = (
  resolveMenu: () => ContextMenuState | undefined,
  node: HTMLElement,
  opts: ContextMenuOptions = {}
) => {
  let options = { ...opts }
  let state = resolveInternalState(node, null, options)

  const ownerId = Symbol('context-menu-owner')

  let ownsMenu = false
  let detachDismiss: (() => void) | null = null
  const atPointer = () => options.trigger === 'pointer'

  const attachGlobalListeners = () => {
    if (detachDismiss) return
    detachDismiss = attachOutsideDismiss({
      isInside: target =>
        Boolean(
          target.closest?.(MENU_SELECTOR) ||
            (!atPointer() &&
              state.anchor &&
              (state.anchor === target || state.anchor.contains(target))) ||
            target.closest?.('[data-context-menu-ignore]')
        ),
      onDismiss: close,
      // Scrolling anywhere but within the menu itself closes it.
      scroll: {
        anchor: state.anchor,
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
    options.onClose?.()
  }

  const close = () => {
    if (!ownsMenu) return
    resolveMenu()?.clearOwned(ownerId)
  }

  const openAt = (rect: DOMRect = state.anchor.getBoundingClientRect()) => {
    const menu = resolveMenu()
    if (state.disabled || !menu) return

    ownsMenu = true
    const computedZIndex = computeZIndex(state.anchor)

    const hasContent = Boolean(options.content)
    const baseSize = getMenuSize(options.items, hasContent, options)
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
      content: options.content,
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
    attachGlobalListeners()
  }

  const onTriggerClick = (e: MouseEvent) => {
    if (state.disabled || atPointer()) return
    e.preventDefault()
    e.stopPropagation()

    if (ownsMenu) {
      close()
      return
    }

    openAt()
  }

  const onContextMenu = (e: MouseEvent) => {
    if (state.disabled) return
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

  return {
    update(next: ContextMenuOptions) {
      options = { ...options, ...next }
      state = resolveInternalState(node, state, options)

      if (state.disabled) {
        close()
      }
    },
    destroy() {
      close()
      node.removeEventListener('click', onTriggerClick)
      node.removeEventListener('contextmenu', onContextMenu)
      detachGlobalListeners()
    },
  }
}
