import { throttleByRaf } from '$lib/shared/throttle'
import { createPointerSession, type PointerSessionOptions } from './pointerSession'
import type { GridInteractionController } from './controller.svelte'
import type { Gesture, GridInteractionRect, InteractionPoint } from './model'

export type GridGestureParams = Omit<PointerSessionOptions, 'onStart' | 'onMove' | 'onEnd'> & {
  interaction: GridInteractionController
  /** What a press on this element starts; read when the drag begins. */
  gesture: Gesture
  /**
   * Worn by the page and by this element while the drag lasts. A deferred
   * drag never prevented its press, so a text selection it began is cleared.
   */
  cursor: string
  onStart?: () => void
  /** After every pointer step, the release included. */
  onUpdate?: () => void
  /** What a move or resize lands on. Not called for a cancelled gesture. */
  onCommit?: (rects: GridInteractionRect[]) => void
}

/** One drag on the workspace grid: move, resize, pan or marquee. */
export function gridGestureAction(node: HTMLElement, initialParams: GridGestureParams) {
  let params = initialParams
  let active = false

  const setCursor = (cursor: string) => {
    document.body.style.cursor = cursor
    document.body.style.userSelect = cursor ? 'none' : ''
    if (cursor) window.getSelection?.()?.removeAllRanges()
    node.style.cursor = cursor
  }

  const step = (point: InteractionPoint) => {
    params.interaction.update(point)
    params.onUpdate?.()
  }
  const throttledStep = throttleByRaf(step)

  const sessionOptions = (): PointerSessionOptions => {
    const { interaction, gesture, cursor, onStart, onUpdate, onCommit, ...pointer } = params
    return {
      ...pointer,
      onStart(point) {
        active = true
        setCursor(params.cursor)
        params.onStart?.()
        params.interaction.begin(params.gesture, point)
      },
      onMove: throttledStep,
      onEnd(point) {
        active = false
        setCursor('')
        if (!point) return params.interaction.cancel()
        // The last sliver of the drag, which the frame throttle may not have
        // applied yet, lands before the gesture closes.
        step(point)
        const rects = params.interaction.finish()
        if (rects.length > 0) params.onCommit?.(rects)
      },
    }
  }

  const session = createPointerSession(node, sessionOptions())

  return {
    update(nextParams: GridGestureParams) {
      params = nextParams
      session.update(sessionOptions())
    },
    destroy() {
      if (active) setCursor('')
      session.destroy()
    },
  }
}
