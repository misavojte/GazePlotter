import { cubicInOut } from 'svelte/easing'
import type { TransitionConfig } from 'svelte/transition'

// Shared timing for the Pane's desktop slide and its phone sheet.
export const PANE_TRANSITION = {
  duration: 320,
  easing: cubicInOut,
} as const

/** The desktop pane's width: it lies over the field's right edge. */
export const PANE_WIDTH = 400

/** The desktop pane slides in from the field's right edge, over the plots. */
export function slideFromRight(
  _node: Element,
  { duration = PANE_TRANSITION.duration, easing = PANE_TRANSITION.easing } = {}
): TransitionConfig {
  return { duration, easing, css: t => `transform: translateX(${(1 - t) * 100}%)` }
}
