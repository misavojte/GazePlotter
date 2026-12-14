import { cubicInOut } from 'svelte/easing'

// Shared timing for the Pane's desktop slide and its phone sheet.
export const PANE_TRANSITION = {
  duration: 320,
  easing: cubicInOut,
} as const

/** The desktop panel's width: a 120px label column, a 200px control column and the edges. */
export const PANE_WIDTH = 360
