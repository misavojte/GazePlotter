/**
 * Find all scrollable parent elements for the given element.
 */
const findScrollableParents = (
  element: HTMLElement
): (Window | HTMLElement)[] => {
  const scrollable: (Window | HTMLElement)[] = [window]
  let current: HTMLElement | null = element

  while (current && current !== document.body) {
    const style = window.getComputedStyle(current)
    const overflow = style.overflow
    const overflowX = style.overflowX
    const overflowY = style.overflowY

    const isScrollable =
      /auto|scroll|overlay/.test(overflow) ||
      /auto|scroll|overlay/.test(overflowX) ||
      /auto|scroll|overlay/.test(overflowY)

    const hasScrollableContent =
      current.scrollHeight > current.clientHeight ||
      current.scrollWidth > current.clientWidth

    if (isScrollable && hasScrollableContent) {
      scrollable.push(current)
    }

    current = current.parentElement
  }

  return scrollable
}

export type OutsideDismissOptions = {
  /** Pointerdown targets for which the floating UI stays open. */
  isInside: (target: HTMLElement) => boolean
  onDismiss: () => void
  /**
   * Esc closes this floating UI only: the key stops here (capture phase), so
   * the page under it keeps its own Esc for its own layer.
   */
  onEscape?: () => void
  /** Dismiss on scroll in the anchor's scrollable parents, except where `keepWithin`. */
  scroll?: {
    anchor: HTMLElement
    keepWithin: (target: HTMLElement) => boolean
  }
}

// Floating UI currently listening for an outside press.
let openFloating = 0

/** True while a menu or popup is open; read it before its dismissal runs. */
export const hasOpenFloating = (): boolean => openFloating > 0

/**
 * The one owner of outside-pointer dismissal for floating UI (context menu,
 * color popup). Capture-phase pointerdown: capture beats handlers that stop
 * propagation, and pointerdown survives flows that cancel the later
 * mousedown/click phases (e.g. grid panning). Callers attach after the
 * opening interaction's pointerdown has fired (open on click, or on mount of
 * the floating node), so the opening press can't reach the listener and no
 * attach delay is needed. Returns a detach function; safe to call twice.
 */
export const attachOutsideDismiss = (
  options: OutsideDismissOptions
): (() => void) => {
  const onPointerDown = (e: PointerEvent) => {
    const target = e.target as HTMLElement | null
    if (!target || !options.isInside(target)) options.onDismiss()
  }

  const onScroll = (e: Event) => {
    const target = e.target as HTMLElement | null
    if (!target || options.scroll!.keepWithin(target)) return
    options.onDismiss()
  }

  const scrollTargets = options.scroll
    ? findScrollableParents(options.scroll.anchor)
    : []

  const onEscape = options.onEscape
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !onEscape) return
    e.stopPropagation()
    e.preventDefault()
    onEscape()
  }

  document.addEventListener('pointerdown', onPointerDown, true)
  if (onEscape) window.addEventListener('keydown', onKeyDown, true)
  openFloating++
  for (const parent of scrollTargets) {
    parent.addEventListener('scroll', onScroll, true)
  }

  let detached = false
  return () => {
    if (detached) return
    detached = true
    openFloating--
    document.removeEventListener('pointerdown', onPointerDown, true)
    if (onEscape) window.removeEventListener('keydown', onKeyDown, true)
    for (const parent of scrollTargets) {
      parent.removeEventListener('scroll', onScroll, true)
    }
  }
}
