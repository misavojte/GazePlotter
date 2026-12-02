// ── Motion (Material 3) ─────────────────────────────────────────────────────
// M3 motion = easing + duration tokens. "Emphasized decelerate" starts fast and
// eases into rest, which suits things that arrive somewhere (a card settling
// into its slot, neighbours making room). Using one named curve everywhere
// makes the drag feel like one system instead of three unrelated tweens.

/** Evaluates a CSS cubic-bezier(x1, y1, x2, y2) as an easing function t → y.
    Solves x(s) = t for the curve parameter s (bisection), then returns y(s). */
function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const axis = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3
  return (t: number) => {
    if (t <= 0 || t >= 1) return t
    let lo = 0
    let hi = 1
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2
      if (axis(x1, x2, mid) < t) lo = mid
      else hi = mid
    }
    return axis(y1, y2, (lo + hi) / 2)
  }
}

const EMPHASIZED_DECELERATE = [0.05, 0.7, 0.1, 1] as const

/** For svelte `animate:flip` — neighbours gliding aside. */
export const reorderEasing = cubicBezier(...EMPHASIZED_DECELERATE)
/** Duration of neighbours making room (M3 "medium 1/2" range). */
export const REORDER_FLIP_MS = 250

const cssEase = `cubic-bezier(${EMPHASIZED_DECELERATE.join(',')})`
const LIFT_MS = 200 // pick-up: raise + scale
const SETTLE_MS = 280 // drop: glide into the slot, lower
const LIFT_SCALE = 1.03
// M3 elevation levels 0 → 3 (key + ambient shadow).
const SHADOW_REST = '0 0 0 0 rgba(0,0,0,0), 0 0 0 0 rgba(0,0,0,0)'
const SHADOW_LIFTED = '0 1px 3px 0 rgba(0,0,0,0.30), 0 4px 8px 3px rgba(0,0,0,0.15)'

export interface ListReorderConfig<TId = number> {
  /** Selector for draggable item (e.g. '.aoi-card', '.accordion-item') */
  itemSelector: string
  /** Selector for container holding all items (e.g. '.aoi-grid', '.accordion') */
  containerSelector: string
  /** Called on drag start — modal sets its drag state */
  onDragStart?: (itemId: TId) => void
  /** Called on drag end — modal clears its drag state */
  onDragEnd?: () => void
  /** Called when items should swap — modal performs its own array reorder */
  onReorder: (fromIndex: number, toIndex: number) => void
}

export function createListReorder<TId = number>(
  config: ListReorderConfig<TId>
): (node: HTMLElement, itemId: TId) => { destroy(): void } {
  return (node: HTMLElement, itemId: TId) => {
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()

      const item = node.closest(config.itemSelector) as HTMLElement | null
      if (!item) return

      config.onDragStart?.(itemId)

      // Floating clone. It is positioned with the `translate` property and
      // lifted with `scale` + shadow: separate properties, so the lift can
      // transition while the pointer-following translate stays instant (a
      // transition on translate would make the card lag behind the cursor).
      const reduceMotion = window.matchMedia(
        '(prefers-reduced-motion: reduce)'
      ).matches
      const rect = item.getBoundingClientRect()
      const clone = item.cloneNode(true) as HTMLElement
      clone.style.cssText = `
        position:fixed; left:${rect.left}px; top:${rect.top}px;
        width:${rect.width}px; z-index:9999; pointer-events:none;
        translate:0 0; scale:1; box-shadow:${SHADOW_REST};
        will-change:translate,scale; cursor:grabbing;
        transition:${
          reduceMotion
            ? 'none'
            : `scale ${LIFT_MS}ms ${cssEase}, box-shadow ${LIFT_MS}ms ${cssEase}`
        };
      `
      document.body.appendChild(clone)
      void clone.offsetWidth // commit the resting style so the lift transitions
      clone.style.scale = `${LIFT_SCALE}`
      clone.style.boxShadow = SHADOW_LIFTED

      const offsetX = e.clientX - rect.left
      const offsetY = e.clientY - rect.top
      let swapCooldown = false
      const SWAP_COOLDOWN_MS = 150

      const container = item.closest(
        config.containerSelector
      ) as HTMLElement | null
      const scrollContainer = item.closest('.body') as HTMLElement | null

      // Auto-scroll when cursor is outside modal edges — speed builds up over time
      const MIN_SPEED = 1
      const MAX_SPEED = 10
      const RAMP_FRAMES = 30
      let lastClientY = e.clientY
      let scrollRafId: number | null = null
      let scrollFrames = 0

      const autoScrollTick = () => {
        if (!scrollContainer) return
        const r = scrollContainer.getBoundingClientRect()
        let direction = 0

        if (lastClientY < r.top && scrollContainer.scrollTop > 0) {
          direction = -1
        } else if (lastClientY > r.bottom) {
          const maxScroll =
            scrollContainer.scrollHeight - scrollContainer.clientHeight
          if (scrollContainer.scrollTop < maxScroll) direction = 1
        }

        if (direction !== 0) {
          scrollFrames = Math.min(scrollFrames + 1, RAMP_FRAMES)
          const t = scrollFrames / RAMP_FRAMES
          const speed = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * t
          scrollContainer.scrollBy(0, direction * speed)
        } else {
          scrollFrames = 0
        }

        scrollRafId = requestAnimationFrame(autoScrollTick)
      }

      scrollRafId = requestAnimationFrame(autoScrollTick)

      const onPointerMove = (e: PointerEvent) => {
        clone.style.translate = `${e.clientX - offsetX - rect.left}px ${e.clientY - offsetY - rect.top}px`
        lastClientY = e.clientY

        if (swapCooldown || !container) return

        const items = container.querySelectorAll(config.itemSelector)
        const midpoints = Array.from(items).map(el => {
          const r = el.getBoundingClientRect()
          return r.top + r.height / 2
        })

        // Find the dragged item's current DOM index
        const itemsArray = Array.from(items)
        const fromIndex = itemsArray.indexOf(item)
        if (fromIndex === -1) return

        const cursorY = e.clientY
        let targetIndex = midpoints.length
        for (let i = 0; i < midpoints.length; i++) {
          if (cursorY < midpoints[i]) {
            targetIndex = i
            break
          }
        }

        // Dead zone — cursor within the dragged item's own range
        if (targetIndex === fromIndex || targetIndex === fromIndex + 1) return

        // Adjust for removal offset
        const insertIndex =
          targetIndex > fromIndex ? targetIndex - 1 : targetIndex

        config.onReorder(fromIndex, insertIndex)

        swapCooldown = true
        setTimeout(() => {
          swapCooldown = false
        }, SWAP_COOLDOWN_MS)
      }

      const onPointerUp = () => {
        if (scrollRafId !== null) {
          cancelAnimationFrame(scrollRafId)
          scrollRafId = null
        }
        document.removeEventListener('pointermove', onPointerMove)
        document.removeEventListener('pointerup', onPointerUp)
        document.removeEventListener('pointercancel', onPointerUp)

        const finish = () => {
          config.onDragEnd?.()
          clone.remove()
        }
        if (reduceMotion || !item.isConnected) return finish()

        // Settle: the card glides into its slot and lowers, and only then does
        // the real row reappear (onDragEnd un-dims it) — so the drop reads as
        // "placed", not as a clone vanishing and a row popping in.
        const target = item.getBoundingClientRect()
        clone.style.transition = `translate ${SETTLE_MS}ms ${cssEase}, scale ${SETTLE_MS}ms ${cssEase}, box-shadow ${SETTLE_MS}ms ${cssEase}`
        clone.style.translate = `${target.left - rect.left}px ${target.top - rect.top}px`
        clone.style.scale = '1'
        clone.style.boxShadow = SHADOW_REST
        let done = false
        const once = () => {
          if (done) return
          done = true
          finish()
        }
        clone.addEventListener('transitionend', e => {
          if (e.propertyName === 'translate') once()
        })
        setTimeout(once, SETTLE_MS + 80) // fallback if no transitionend fires
      }

      document.addEventListener('pointermove', onPointerMove)
      document.addEventListener('pointerup', onPointerUp)
      document.addEventListener('pointercancel', onPointerUp)
    }

    node.addEventListener('pointerdown', onPointerDown)
    return {
      destroy() {
        node.removeEventListener('pointerdown', onPointerDown)
      },
    }
  }
}
