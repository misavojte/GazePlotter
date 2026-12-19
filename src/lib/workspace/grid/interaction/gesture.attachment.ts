import { throttleByRaf } from '$lib/shared/throttle'
import type { Attachment } from 'svelte/attachments'
import { createPointerSession, type PointerSessionOptions } from './pointerSession.svelte'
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

/**
 * One drag on the workspace grid: move, resize, pan or marquee
 * (`{@attach gridGesture(() => params)}`). The params are a getter, read at
 * each event, so a change never ends a drag in progress.
 */
export const gridGesture = (getParams: () => GridGestureParams): Attachment<HTMLElement> => node => {
  let active = false

  const setCursor = (cursor: string) => {
    document.body.style.cursor = cursor
    document.body.style.userSelect = cursor ? 'none' : ''
    if (cursor) window.getSelection?.()?.removeAllRanges()
    node.style.cursor = cursor
  }

  const step = (point: InteractionPoint) => {
    const params = getParams()
    params.interaction.update(point)
    params.onUpdate?.()
  }
  const throttledStep = throttleByRaf(step)

  const sessionOptions = (): PointerSessionOptions => {
    const { interaction, gesture, cursor, onStart, onUpdate, onCommit, ...pointer } = getParams()
    return {
      ...pointer,
      onStart(point) {
        active = true
        setCursor(cursor)
        onStart?.()
        interaction.begin(gesture, point)
      },
      onMove: throttledStep,
      onEnd(point) {
        active = false
        setCursor('')
        if (!point) return interaction.cancel()
        // The last sliver of the drag, which the frame throttle may not have
        // applied yet, lands before the gesture closes.
        step(point)
        const rects = interaction.finish()
        if (rects.length > 0) onCommit?.(rects)
      },
    }
  }

  const endSession = createPointerSession(node, sessionOptions)

  return () => {
    if (active) setCursor('')
    endSession()
  }
}
