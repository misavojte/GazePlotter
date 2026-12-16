import type { Action } from 'svelte/action'
import type { Attachment } from 'svelte/attachments'
import { flip } from 'svelte/animate'
import type { AnimationConfig } from 'svelte/animate'
import type { TransitionConfig } from 'svelte/transition'
import { colorToRgb } from '$lib/color/conversions'

/**
 * Motion only where it means something (five uses): a dialog
 * arriving, a task's next step
 * uncovering, a commit confirming itself on the changed object, a
 * reordered row moving, and a view drilling in or out (`drill`: the panel
 * and the canvas beside it, one motion for both). Tabs, buttons, titles and
 * headers swap at once. Durations and curves come from the motion tokens in
 * DesignTokens.svelte, read where they run, so CSS stays their one source.
 *
 * Input never waits: `finishOnInput` jumps whatever runs to its end at the
 * next press or key. Under reduced motion nothing moves.
 */

export type Span = 'short' | 'medium' | 'drill'
export type Curve = 'standard' | 'emphasized' | 'drill' | 'decelerate' | 'accelerate'
type Points = [number, number, number, number]

const CURVE_TOKENS: Record<Curve, string> = {
  standard: '--ease-standard',
  emphasized: '--ease-emphasized',
  drill: '--ease-drill',
  decelerate: '--ease-emphasized-decelerate',
  accelerate: '--ease-emphasized-accelerate',
}
const CURVE_FALLBACK: Record<Curve, Points> = {
  standard: [0.2, 0, 0, 1],
  emphasized: [0.2, 0, 0, 1],
  drill: [0.33, 1, 0.68, 1],
  decelerate: [0.05, 0.7, 0.1, 1],
  accelerate: [0.3, 0, 0.8, 0.15],
}
const SPAN_FALLBACK: Record<Span, number> = { short: 150, medium: 300, drill: 200 }

// ── Tokens ──────────────────────────────────────────────────────────────────

/** A duration token's milliseconds ("300ms", "0.3s"), or null. */
export function parseDuration(text: string): number | null {
  const m = /^(\d*\.?\d+)(ms|s)$/.exec(text.trim())
  return m ? Number(m[1]) * (m[2] === 's' ? 1000 : 1) : null
}

/** A `cubic-bezier()` token's four numbers, or null. */
export function parseBezier(text: string): Points | null {
  const m = /^cubic-bezier\(([^)]*)\)$/.exec(text.trim())
  const v = m ? m[1].split(',').map(Number) : []
  return v.length === 4 && v.every(Number.isFinite) ? [v[0], v[1], v[2], v[3]] : null
}

/** CSS's `cubic-bezier()` as a function of progress. */
export function bezier([x1, y1, x2, y2]: Points): (t: number) => number {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const x = (t: number) => ((ax * t + bx) * t + cx) * t
  const y = (t: number) => ((ay * t + by) * t + cy) * t
  return progress => {
    if (progress <= 0) return 0
    if (progress >= 1) return 1
    let lo = 0
    let hi = 1
    let t = progress
    for (let i = 0; i < 32; i++) {
      const v = x(t)
      if (Math.abs(v - progress) < 1e-5) break
      if (v < progress) lo = t
      else hi = t
      t = (lo + hi) / 2
    }
    return y(t)
  }
}

function token(name: string): string {
  return typeof document === 'undefined' ? '' : getComputedStyle(document.documentElement).getPropertyValue(name)
}

/** A motion duration token, in ms. */
export function ms(span: Span): number {
  return parseDuration(token(`--motion-${span}`)) ?? SPAN_FALLBACK[span]
}

function points(curve: Curve): Points {
  return parseBezier(token(CURVE_TOKENS[curve])) ?? CURVE_FALLBACK[curve]
}

/** An easing token as a function, for Svelte transitions. */
export function ease(curve: Curve): (t: number) => number {
  return bezier(points(curve))
}

export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

const STILL: TransitionConfig = { duration: 0 }

// ── A step uncovers ─────────────────────────────────────────────────────────

/**
 * A task's steps trade places as one accordion (M3 expand and collapse):
 * the open step's work grows from nothing while the one it replaces
 * shrinks to nothing, on the same curve, so the panel's height moves once.
 * Content fades: the closing work in the first 30%, the opening work after
 * it. The folding node has no padding of its own, so it reaches zero.
 *
 * Balanced for any height: the duration grows with the distance (M3: longer
 * travel, longer motion; 250 ms for a short field up to 450 ms), and only
 * what fits on screen is animated: a taller step unfolds to the screen's
 * height and the rest, off screen, simply follows; a taller step folding
 * away goes at once, so the page never drags its full height past the eye.
 */
const FOLD_FADE = 0.3

function fold(node: Element, out: boolean): TransitionConfig {
  if (out) leaveQuietly(node)
  if (reducedMotion()) return STILL
  const full = node.getBoundingClientRect().height
  const screen = typeof window === 'undefined' ? full : window.innerHeight * 0.8
  if (out && full > screen) return STILL
  const height = Math.min(full, screen)
  const curve = ease('standard')
  return {
    duration: Math.round(Math.min(450, 250 + height * 0.4)),
    // In an outro Svelte runs t from 1 to 0; `u` is the time gone, for both.
    css: (t, u) => {
      const gone = out ? u : t
      const h = out ? height * (1 - curve(gone)) : height * curve(gone)
      const opacity = out ? 1 - clamp01(gone / FOLD_FADE) : clamp01((gone - FOLD_FADE) / (1 - FOLD_FADE))
      return `overflow: clip; height: ${h}px; opacity: ${opacity}`
    },
  }
}

export const stepOpen = (node: Element): TransitionConfig => fold(node, false)
export const stepClose = (node: Element): TransitionConfig => fold(node, true)

// ── A commit confirms itself ────────────────────────────────────────────────

/** How long a commit confirmation shows (the tint here, the outline pulse on the picture). */
export const CONFIRM_MS = 600

function successTint(alpha: number): string {
  const { r, g, b } = colorToRgb(token('--c-success') || '#15803d')
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/**
 * The changed object's own surface takes a success tint at 18% that fades
 * to nothing over 600 ms (rows, fields, tiles, lanes). Under reduced motion
 * the tint shows still for 600 ms, then goes. It plays whenever `stamp`
 * changes to a number; null rests.
 */
export const confirm: Action<HTMLElement, number | null> = (node, stamp) => {
  let last: number | null = null
  const play = () => {
    const tint = successTint(0.18)
    const frames = reducedMotion()
      ? [{ backgroundColor: tint }, { backgroundColor: tint, offset: 0.999 }, { backgroundColor: 'transparent' }]
      : [{ backgroundColor: tint }, { backgroundColor: 'transparent' }]
    node.animate(frames, { duration: CONFIRM_MS, easing: reducedMotion() ? 'linear' : 'ease-out' })
  }
  // A screen that opens on a fresh commit (a landing) plays it too.
  if (stamp !== null && stamp !== undefined) play()
  last = stamp ?? null
  return {
    update(next: number | null) {
      if (next !== null && next !== last) play()
      last = next
    },
  }
}

// ── A reordered row moves ───────────────────────────────────────────────────

/** Rows slide to their new place when reordered (250 ms). */
export function reorder(node: Element, rects: { from: DOMRect; to: DOMRect }): AnimationConfig {
  if (reducedMotion()) return { duration: 0 }
  return flip(node, rects, { duration: 250, easing: ease('emphasized') })
}

// ── A view drills in or out ─────────────────────────────────────────────────

/** Where a view change goes: deeper (a page from the list, a plot from the study) or back up. */
export type Way = 'forward' | 'back'

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

/**
 * The one drill of the panel and of the canvas beside it: the new view
 * slides 16 px in from the side it comes from (the right going in, the left
 * coming back) and settles in 200 ms; the old one goes at once. Short and
 * quiet: the owner preferred it to the M3 shared axis (2026-12-13).
 */
export function drill(_node: Element, { way }: { way: Way }): TransitionConfig {
  if (reducedMotion()) return STILL
  const from = way === 'forward' ? 16 : -16
  return { duration: ms('drill'), easing: ease('drill'), css: (t, u) => `opacity: ${t}; transform: translateX(${from * u}px)` }
}

/**
 * What waits mounted under another view (the panel's view and the board
 * under a library, a library under one opened from it) drills back when it
 * shows again, as a new view would. `translate`, not `transform`: the board
 * has a transform of its own.
 */
export function comesBack(covered: () => boolean): Attachment<HTMLElement> {
  let was = false
  return node => {
    const now = covered()
    if (was && !now && !reducedMotion()) {
      node.animate([{ opacity: 0, translate: '-16px 0' }, { opacity: 1, translate: '0 0' }], { duration: ms('drill'), easing: `cubic-bezier(${points('drill').join(', ')})` })
    }
    was = now
  }
}

/**
 * The dialog layer arriving, dim and dialog as one: opacity only, so what it
 * holds renders and measures at its final place from the first frame. It
 * leaves at once.
 */
export function appear(_node: Element): TransitionConfig {
  if (reducedMotion()) return STILL
  return { duration: ms('short'), easing: ease('standard'), css: t => `opacity: ${t}` }
}

/** A leaving screen takes no input, and gives up focus so the new screen's place can take it. */
function leaveQuietly(node: Element) {
  const focused = document.activeElement
  if (focused instanceof HTMLElement && node.contains(focused)) focused.blur()
  if (node instanceof HTMLElement) node.inert = true
}

// ── Input never waits ───────────────────────────────────────────────────────

/** Any press or key under `node` jumps every motion there to its end. */
export const finishOnInput: Action<HTMLElement> = node => {
  const finishAll = () => {
    for (const animation of node.getAnimations({ subtree: true })) {
      if (animation.playState !== 'running') continue
      const end = animation.effect?.getComputedTiming().endTime
      if (typeof end !== 'number' || !Number.isFinite(end)) continue
      animation.finish()
    }
  }
  node.addEventListener('pointerdown', finishAll, true)
  node.addEventListener('keydown', finishAll, true)
  return {
    destroy() {
      node.removeEventListener('pointerdown', finishAll, true)
      node.removeEventListener('keydown', finishAll, true)
    },
  }
}
