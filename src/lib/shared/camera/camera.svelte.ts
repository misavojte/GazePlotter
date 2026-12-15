/**
 * The one camera, with one feel on the workspace grid and both Prepare
 * stages: content moved by one view (core.ts) in a frame that never
 * scrolls. Zoom steps are factors, animated moves take 200 ms (at once
 * under reduced motion), and a soft wall keeps some content in view.
 * Surfaces differ only in how far in they zoom and the room their chrome
 * takes. Gestures: `{@attach camera.surface()}`.
 *
 * A fit stays fitted while the frame changes size: each resize refits at
 * once, the same fit as fitting by hand at the new size. Any other move
 * (a gesture, a zoom step, a pan, a reveal, a jump) makes the view the
 * user's, and it never moves by itself again until the next fit.
 */
import { untrack } from 'svelte'
import { clamp } from '$lib/shared/math'
import {
  fitView,
  fitZoom,
  zoomAround,
  type Bounds,
  type Insets,
  type Point,
  type Size,
  type View,
} from './core'
import { surface, type SurfaceParams } from './gestures'

export const ZOOM_STEP = 1.25
/** The most zoomed out, unless the content needs more to fit. */
export const ZOOM_MIN = 0.25
const ANIMATION_MS = 200
const WHEEL_ANIMATION_MS = 180
const WHEEL_PAN_TAU_MS = 55
/** Content px that always stay in the frame when panning. */
const WALL = 120
/** Ctrl + wheel: zoom × e^(−rate·Δy px), so a mouse notch and a trackpad pinch both feel right. */
const WHEEL_RATE = 0.002
const WHEEL_NOTCH_PX = 60
const WHEEL_PAN_NOTCH_PX = 100
const TRACKPAD_HOLD_MS = 80
export const FRAME_INSET: Insets = { top: 24, right: 24, bottom: 24, left: 24 }

export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3)
export const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

export type CameraOptions = {
  /** The most zoomed in, in screen px per world unit. */
  maxZoom: () => number
  /** Room the surface's chrome takes when fitting (default 24 px). */
  insets?: () => Insets
  /** The content's extent in world units (or later, `setContentBounds`). */
  content?: () => Bounds | null
  /**
   * The furthest out a fit goes (manual zoom keeps `limits`): content that
   * does not fit at it shows at it, from its top left on each axis it
   * overflows, centred on an axis it fits.
   */
  fitZoomMin?: number
  initial?: View
}

const isWheelNotchDelta = (v: number) =>
  Math.abs(v) >= 30 && (v % 120 === 0 || 120 % Math.abs(v) === 0)

const sameView = (a: View, b: View) =>
  Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.zoom - b.zoom) < 1e-4

export class Camera {
  #x = $state(0)
  #y = $state(0)
  #zoom = $state(1)
  #resized = $state(0)
  #frame: HTMLElement | null = null
  #observer: ResizeObserver | null = null
  #content: () => Bounds | null = () => null
  #animation: number | null = null
  /** Exponential glide is running (retargetable without restarting the loop). */
  #gliding = false
  /** Where a running animation ends, so repeated steps build on it. */
  #target: View | null = null
  /** The zoom of `#target`, for readers that follow it (see `restingZoom`). */
  #targetZoom = $state<number | null>(null)
  #grab = $state.raw<Point | null>(null)
  /** The view is a fit (or one is waiting for a size): a resize refits. */
  #fitted = false
  /** What the fit shows: null for the whole content. */
  #fitBounds: Bounds | null = null
  #visit: { from: View; at: View } | null = null
  #o: CameraOptions
  /** Two fingers are down (set by the surface): a surface's own gestures wait. */
  pinching = false
  #trackpadUntil = 0

  constructor(options: CameraOptions) {
    this.#o = options
    if (options.initial) this.#set(options.initial)
    if (options.content) this.#content = options.content
  }

  get view(): View {
    return { x: this.#x, y: this.#y, zoom: this.#zoom }
  }
  get x(): number {
    return this.#x
  }
  get y(): number {
    return this.#y
  }
  get zoom(): number {
    return this.#zoom
  }
  /** The zoom the view is at, or is on its way to: constant through an animation. */
  get restingZoom(): number {
    return this.#targetZoom ?? this.#zoom
  }

  /** The frame's size, reactive; null before it is laid out. */
  get size(): Size | null {
    void this.#resized
    const f = this.#frame
    return f && f.clientWidth > 0 && f.clientHeight > 0
      ? { width: f.clientWidth, height: f.clientHeight }
      : null
  }
  get frame(): HTMLElement | null {
    return this.#frame
  }
  get limits(): { min: number; max: number } {
    const content = this.#content()
    const size = this.size
    const fit = content && size ? fitZoom(content, size, this.#insets()) : 1
    return { min: Math.min(ZOOM_MIN, fit), max: this.#o.maxZoom() }
  }
  get canZoomIn(): boolean {
    return this.zoom < this.limits.max - 1e-9
  }
  get canZoomOut(): boolean {
    return this.zoom > this.limits.min + 1e-9
  }
  /** A pan drag is under way: a surface's hover feedback waits. */
  get panning(): boolean {
    return this.#grab !== null
  }

  setFrame(element: HTMLElement | null): void {
    if (element === this.#frame) return
    this.#observer?.disconnect()
    this.#frame = element
    this.#observer =
      element && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => this.#resize())
        : null
    if (element) this.#observer?.observe(element)
    this.#resize()
  }

  /** The gestures on the element it is attached to: `{@attach camera.surface()}` (gestures.ts). */
  surface(params: SurfaceParams = {}) {
    return surface(this, params)
  }

  setContentBounds(read: () => Bounds | null): void {
    this.#content = read
  }

  /** At once, within the limits and the wall. */
  jump(view: View): void {
    this.#fitted = false
    this.#stop()
    this.#set(this.#clamped(view))
  }

  animateTo(view: View, ms = ANIMATION_MS, ease = easeOutCubic): void {
    const from = this.view
    const to = this.#clamped(view)
    this.#fitted = false
    this.#stop()
    if (from.x === to.x && from.y === to.y && from.zoom === to.zoom) {
      this.#set(to)
      return
    }
    const raf = globalThis.requestAnimationFrame
    const reduced = globalThis.matchMedia?.(
      '(prefers-reduced-motion: reduce)'
    ).matches
    if (!raf || reduced) return this.#set(to)
    this.#target = to
    this.#targetZoom = to.zoom
    let start = globalThis.performance.now()
    const step = (now: number) => {
      if (now < start) start = now
      const t = clamp((now - start) / ms, 0, 1)
      const k = ease(t)
      this.#set({
        x: from.x + (to.x - from.x) * k,
        y: from.y + (to.y - from.y) * k,
        zoom: from.zoom + (to.zoom - from.zoom) * k,
      })
      if (t < 1) this.#animation = raf(step)
      else this.#animation = this.#target = this.#targetZoom = null
    }
    this.#animation = raf(step)
  }

  panTo(x: number, y: number): void {
    this.jump({ x, y, zoom: this.zoom })
  }
  panBy(dx: number, dy: number): void {
    this.panTo(this.x + dx, this.y + dy)
  }

  /** A press the surface does not claim becomes a pan drag (the surface moves and ends it). */
  pan(event: PointerEvent): void {
    this.#stop()
    this.#grab = this.#toFrame({ x: event.clientX, y: event.clientY })
    const target = event.target instanceof Element ? event.target : null
    target?.setPointerCapture(event.pointerId)
  }
  drag(event: PointerEvent): void {
    const from = this.#grab
    if (!from) return
    const at = this.#toFrame({ x: event.clientX, y: event.clientY })
    this.panBy(at.x - from.x, at.y - from.y)
    this.#grab = at
  }
  release(): void {
    this.#grab = null
  }

  /** The content's coordinates shifted by (dx, dy) world units: nothing moves on screen. Not clamped. */
  followShift(dx: number, dy: number): void {
    this.#fitted = false
    this.#stop()
    this.#set({
      x: this.#x - dx * this.#zoom,
      y: this.#y - dy * this.#zoom,
      zoom: this.#zoom,
    })
  }

  in(): void {
    this.#stepTo((this.#target ?? this.view).zoom * ZOOM_STEP)
  }
  out(): void {
    this.#stepTo((this.#target ?? this.view).zoom / ZOOM_STEP)
  }
  /** One screen px per world unit. */
  reset(): void {
    this.#stepTo(1)
  }

  /** The whole content, or `bounds`, fitted within the limits; it stays fitted as the frame resizes. */
  fit(bounds: Bounds | null = null): void {
    const view = this.#fitView(bounds)
    if (view) this.animateTo(view)
    this.#fitted = true
    this.#fitBounds = bounds
  }

  /** Fitted at once, as soon as the frame has a size: a newly shown picture. */
  fitNow(): void {
    this.#fitted = true
    this.#fitBounds = null
    this.#settle()
  }

  /** Room the surface's chrome takes now (floating bars, a docked panel). */
  get insets(): Insets {
    return this.#insets()
  }

  /**
   * A closer look with a way back: `bounds` fitted, and the view it left
   * kept. `comeBack` returns there, unless the view has moved since (then
   * the user has gone somewhere of their own and stays).
   */
  visit(bounds: Bounds): void {
    const from = this.#origin()
    this.fit(bounds)
    this.#visit = { from, at: this.#resting() }
  }

  comeBack(): void {
    const visit = this.#visit
    this.#visit = null
    if (visit && sameView(this.#resting(), visit.at)) this.animateTo(visit.from)
  }

  /** Where the view is, or is on its way to. */
  #resting(): View {
    return this.#target ?? this.view
  }

  /** Where a new visit comes back to: the place the running one left, else here. */
  #origin(): View {
    const visit = this.#visit
    return visit && sameView(this.#resting(), visit.at) ? visit.from : this.view
  }

  /**
   * The least pan, same zoom, that brings a world rectangle clear of the
   * chrome (`insets`), as a map moves a picked place out from under its
   * panel: nothing moves when it already shows. A rectangle larger than the
   * room shows from its top left. A visit: `comeBack` undoes the pan.
   */
  uncover(rect: Bounds): void {
    const size = this.size
    if (!size) return
    const { zoom } = this
    const insets = this.#insets()
    const axis = (p: number, start: number, end: number, frame: number, lead: number, trail: number) => {
      // The rectangle's start clears the lead inset, its end the trailing one.
      const lo = lead - start * zoom
      const hi = frame - trail - end * zoom
      return lo > hi ? lo : clamp(p, lo, hi)
    }
    const x = axis(this.#x, rect.left, rect.right, size.width, insets.left, insets.right)
    const y = axis(this.#y, rect.top, rect.bottom, size.height, insets.top, insets.bottom)
    if (x === this.#x && y === this.#y) return
    const from = this.#origin()
    this.animateTo({ zoom, x, y })
    this.#visit = { from, at: this.#resting() }
  }

  /** A world rectangle to the frame's middle, same zoom. */
  reveal(rect: Bounds): void {
    const size = this.size
    if (!size) return
    const zoom = this.zoom
    this.animateTo({
      zoom,
      x: size.width / 2 - ((rect.left + rect.right) / 2) * zoom,
      y: size.height / 2 - ((rect.top + rect.bottom) / 2) * zoom,
    })
  }

  /** Ctrl/Cmd + wheel (and trackpad pinch) zooms around the pointer. False for a plain wheel: it is the page's. */
  wheel(event: WheelEvent): boolean {
    if (!(event.ctrlKey || event.metaKey)) return false
    event.preventDefault()
    if (!this.#frame) return true
    const now = globalThis.performance?.now() ?? 0
    const discrete = this.#isDiscreteWheel(event, now)
    const legacy = event as WheelEvent & { wheelDeltaY?: number }
    const px = this.#wheelPixels(event.deltaY, legacy.wheelDeltaY, event.deltaMode, discrete, WHEEL_NOTCH_PX)
    const anchor = this.#toFrame({ x: event.clientX, y: event.clientY })
    const { min, max } = this.limits
    if (discrete) {
      const base = (this.#target ?? this.view).zoom
      const zoom = clamp(base * Math.exp(-px * WHEEL_RATE), min, max)
      this.animateTo(this.#around(this.view, zoom, anchor), WHEEL_ANIMATION_MS)
      return true
    }
    const from = this.#zoom
    this.#fitted = false
    this.#stop()
    const zoom = clamp(from * Math.exp(-px * WHEEL_RATE), min, max)
    // Every step lands at once, as the Shift pan does: the content stays under the
    // fingers and the system's own momentum is the only motion.
    this.#set(this.#clamped(this.#around(this.view, zoom, anchor)))
    return true
  }

  /** Canvas-first: a plain wheel pans; Shift + wheel pans sideways. */
  wheelPan(event: WheelEvent): void {
    event.preventDefault()
    const now = globalThis.performance?.now() ?? 0
    const discrete = this.#isDiscreteWheel(event, now)
    const legacy = event as WheelEvent & { wheelDelta?: number; wheelDeltaX?: number; wheelDeltaY?: number }
    const dx = this.#wheelPixels(
      event.deltaX ?? 0,
      legacy.wheelDeltaX || ((event.deltaY ?? 0) === 0 ? legacy.wheelDelta : undefined),
      event.deltaMode,
      discrete,
      WHEEL_PAN_NOTCH_PX
    )
    const dy = this.#wheelPixels(
      event.deltaY ?? 0,
      legacy.wheelDeltaY || ((event.deltaX ?? 0) === 0 ? legacy.wheelDelta : undefined),
      event.deltaMode,
      discrete,
      WHEEL_PAN_NOTCH_PX
    )
    // Shift pans sideways only, by the stronger axis: a trackpad's first
    // events of a gesture carry a little of both before the system settles
    // on one, and those must not pan down.
    const panX = event.shiftKey ? (Math.abs(dy) > Math.abs(dx) ? -dy : -dx) : -dx
    const panY = event.shiftKey ? 0 : -dy
    if (discrete) {
      const base = this.#target ?? this.view
      this.#glideTo({ ...base, x: base.x + panX, y: base.y + panY })
      return
    }
    this.panBy(panX, panY)
  }

  /** One two-finger step: the midpoint (client px) moved by `delta`, the spread changed by `scale`. */
  pinch(midpoint: Point, delta: Point, scale: number): void {
    this.#fitted = false
    this.#stop()
    const moved = {
      x: this.#x + delta.x,
      y: this.#y + delta.y,
      zoom: this.#zoom,
    }
    const anchor = this.#toFrame(midpoint)
    this.#set(this.#clamped(this.#around(moved, this.#zoom * scale, anchor)))
  }

  stop(): void {
    this.#stop()
  }

  destroy(): void {
    this.#stop()
    this.setFrame(null)
  }

  /** Written without reading, so an effect that sets the frame does not depend on the size. */
  #resize(): void {
    untrack(() => {
      this.#resized++
      this.#settle()
    })
  }

  /** A fitted view refits to the frame's size, at once; a waiting fit lands once the frame and the content are known. */
  #settle(): void {
    const view = this.#fitted ? this.#fitView(this.#fitBounds) : null
    if (!view) return
    this.#stop()
    this.#set(this.#clamped(view))
  }

  #insets(): Insets {
    return this.#o.insets?.() ?? FRAME_INSET
  }

  #fitView(bounds: Bounds | null = null): View | null {
    const content = bounds ?? this.#content()
    const size = this.size
    if (!content || !size) return null
    const insets = this.#insets()
    const { min, max } = this.limits
    const floor = Math.min(this.#o.fitZoomMin ?? min, max)
    const zoom = clamp(fitZoom(content, size, insets), Math.max(min, floor), max)
    const view = fitView(content, size, insets, zoom)
    // Past the floor the content overflows the room: its top left shows, at the inset.
    const overflowsX = (content.right - content.left) * zoom > size.width - insets.left - insets.right
    const overflowsY = (content.bottom - content.top) * zoom > size.height - insets.top - insets.bottom
    return {
      zoom,
      x: overflowsX ? insets.left - content.left * zoom : view.x,
      y: overflowsY ? insets.top - content.top * zoom : view.y,
    }
  }

  #stepTo(zoom: number): void {
    const from = this.#target ?? this.view
    this.animateTo(this.#around(from, zoom, this.#centre()))
  }

  /** `v` at `zoom` held within the limits, the point under `anchor` still. */
  #around(v: View, zoom: number, anchor: Point | null): View {
    const { min, max } = this.limits
    return zoomAround(v, clamp(zoom, min, max), anchor)
  }

  /** Within the limits (about the frame's middle) and the soft wall. */
  #clamped(view: View): View {
    const v = this.#around(view, view.zoom, this.#centre())
    const content = this.#content()
    const size = this.size
    if (!content || !size) return v
    const axis = (p: number, start: number, end: number, frame: number) => {
      const m = Math.min(WALL, frame / 4)
      const lo = m - end * v.zoom
      const hi = frame - m - start * v.zoom
      return lo > hi ? (lo + hi) / 2 : clamp(p, lo, hi)
    }
    return {
      zoom: v.zoom,
      x: axis(v.x, content.left, content.right, size.width),
      y: axis(v.y, content.top, content.bottom, size.height),
    }
  }

  #set(v: View): void {
    this.#x = v.x
    this.#y = v.y
    this.#zoom = v.zoom
  }

  /** Exponentially damped pan toward `view`: adding notches never resets velocity or hitches a frame. */
  #glideTo(view: View, tau = WHEEL_PAN_TAU_MS): void {
    const to = this.#clamped(view)
    this.#fitted = false
    const raf = globalThis.requestAnimationFrame
    const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (!raf || reduced || sameView(this.view, to)) {
      this.#stop()
      return this.#set(to)
    }
    if (this.#gliding) {
      this.#target = to
      this.#targetZoom = to.zoom
      return
    }
    this.#stop()
    this.#target = to
    this.#targetZoom = to.zoom
    this.#gliding = true
    let prev = globalThis.performance.now()
    const step = (now: number) => {
      const target = this.#target
      if (!target) return
      const dt = clamp(now - prev, 0, 50)
      prev = Math.max(prev, now)
      const k = 1 - Math.exp(-dt / tau)
      const next = {
        x: this.#x + (target.x - this.#x) * k,
        y: this.#y + (target.y - this.#y) * k,
        zoom: this.#zoom + (target.zoom - this.#zoom) * k,
      }
      if (
        Math.abs(target.x - next.x) < 0.25 &&
        Math.abs(target.y - next.y) < 0.25 &&
        Math.abs(target.zoom - next.zoom) < 1e-4
      ) {
        this.#set(target)
        this.#stop()
        return
      }
      this.#set(next)
      this.#animation = raf(step)
    }
    this.#animation = raf(step)
  }

  #stop(): void {
    if (this.#animation !== null)
      globalThis.cancelAnimationFrame?.(this.#animation)
    this.#animation = this.#target = this.#targetZoom = null
    this.#gliding = false
  }

  #centre(): Point | null {
    const size = this.size
    return size ? { x: size.width / 2, y: size.height / 2 } : null
  }

  /** Discrete mouse wheels emit isolated single-axis detents; trackpads emit continuous micro-deltas. */
  #isDiscreteWheel(event: WheelEvent, now: number): boolean {
    if (event.deltaMode !== 0) {
      this.#trackpadUntil = 0
      return true
    }
    const legacy = event as WheelEvent & { wheelDelta?: number; wheelDeltaX?: number; wheelDeltaY?: number }
    const dx = event.deltaX ?? 0
    const dy = event.deltaY ?? 0
    const singleAxis = (dx === 0) !== (dy === 0)
    const delta = dy !== 0 ? dy : dx
    const legacyDelta = (dy !== 0 ? legacy.wheelDeltaY : legacy.wheelDeltaX) || legacy.wheelDelta
    const abs = Math.abs(delta)
    const hasLegacy = typeof legacyDelta === 'number' && legacyDelta !== 0
    const isNotch =
      singleAxis &&
      (hasLegacy
        ? abs >= 20 && isWheelNotchDelta(legacyDelta)
        : abs >= 60 && Math.abs(Math.round(delta * 3) - delta * 3) < 1e-2)
    if (!isNotch || now < this.#trackpadUntil) {
      this.#trackpadUntil = now + TRACKPAD_HOLD_MS
      return false
    }
    return true
  }

  /** Normalized delta in pixels for discrete mouse notches or raw pixels for trackpads. */
  #wheelPixels(
    delta: number,
    legacyDelta: number | undefined,
    mode: number,
    discrete: boolean,
    notchPx: number
  ): number {
    if (!discrete) return this.#pixels(delta, mode)
    if (typeof legacyDelta === 'number' && legacyDelta !== 0 && isWheelNotchDelta(legacyDelta)) {
      return Math.sign(delta || -legacyDelta) * (Math.abs(legacyDelta) / 120) * notchPx
    }
    if (mode === 1) return clamp(delta, -6, 6) * (notchPx / 3)
    if (mode === 2) return Math.sign(delta) * notchPx
    return delta
  }

  /** Wheel deltas in px: deltaMode 1 is lines (Firefox, some mice), 2 pages. */
  #pixels(delta: number, mode: number): number {
    const page = this.size?.height ?? 600
    return delta * (mode === 1 ? 16 : mode === 2 ? page : 1)
  }

  /** Client coordinates to the frame's padding box. */
  #toFrame(p: Point): Point {
    const f = this.#frame
    if (!f) return p
    const r = f.getBoundingClientRect()
    return { x: p.x - r.left - f.clientLeft, y: p.y - r.top - f.clientTop }
  }
}
