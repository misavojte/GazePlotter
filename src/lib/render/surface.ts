// The surface and the backend: what a driver sees. A surface holds placed plots and a camera and
// has one frame function; a board is a surface with many plots, an export or an embedded plot is a
// surface with one. The backend is the narrow seam to a GPU API: WebGL2 now, WebGPU could follow.
//
// Only the backend touches a GPU context, and only attachCanvas touches the DOM. The surface
// itself runs in Node against a recording backend.
//
// Contract file. Implemented by
//   board/surface.ts   createSurface: CreateSurface
//   board/clock.ts     createClock: CreateClock
//   board/attach.ts    attachCanvas: AttachCanvas
//   gl/backend.ts      createWebGLBackend: CreateWebGLBackend, openWebGLContext: OpenWebGLContext
import type { Font, Typesetter } from './font'
import type { Decision, PlotKit } from './kit'
import type { ImagePixels, PlotPlacement } from './placement'
import type { Scene } from './scene'

// ---------------------------------------------------------------------------------------------
// Clock: frames run only while something is pending. At rest nothing is scheduled.
// ---------------------------------------------------------------------------------------------

/** Asks for one callback at the next display frame: requestAnimationFrame in a browser, a manual queue in a test. */
export type Schedule = (callback: (now: number) => void) => void

export interface Clock {
  /** Asks for a frame. Several requests before the frame give one frame. */
  request(): void
  /** Whether a frame is scheduled. */
  readonly pending: boolean
  /** Drops the scheduled frame's effect and refuses further requests. */
  stop(): void
}
/** `frame` returns whether it needs another frame (a fade is running, a video plays); the clock then schedules it. */
export type CreateClock = (schedule: Schedule, frame: (now: number) => boolean) => Clock

// ---------------------------------------------------------------------------------------------
// Surface
// ---------------------------------------------------------------------------------------------

/** Board position of the target's top left corner and the zoom, in float64. Plot rectangles are in board units. */
export interface Camera {
  x: number
  y: number
  zoom: number
}

/** A pixel source for an image slot on screen. */
export type ImageSource = ImagePixels | TexImageSource

/** One placed plot. Every setter asks for a frame and does its work inside that frame. */
export interface PlotHandle<I, H = unknown, S = unknown> {
  readonly id: number
  /** New data or settings: decide, and emit when the decision's emitKey or the input changed. */
  setInput(input: I): void
  /** Hover, highlights, shared cursor: runs the kit's overlay and tint. Never a rebuild of the main scene. */
  setState(state: S): void
  /** Position and size in board units. */
  setRect(x: number, y: number, width: number, height: number): void
  /** Playback time and trail in milliseconds; PARKED (the default) shows every timed mark whole and no playhead. */
  setTime(timeMs: number, trailMs: number): void
  /** The domain of a ramp (the colour scale). */
  setDomain(ramp: number, lo: number, hi: number): void
  setImage(slot: number, source: ImageSource | null): void
  /** Fades to `opacity` over FADE_MS (at once with reduced motion, or before the plot was first drawn). */
  setOpacity(opacity: number): void
  /** Moves the plot to the top of the paint order. */
  raise(): void
  /** The plot's current scene and placement, for an export of exactly what is shown. */
  snapshot(): { scene: Scene; overlay: Scene | null; placement: PlotPlacement }
  /** Frees the plot's slot and everything the backend holds for it. */
  remove(): void
  /** What the kit's hit says at a point of the target in CSS pixels, or null outside the plot. */
  hit(x: number, y: number): H | null
}

/** What lies under a point. `region` and `role` come from the scene's hit index; `box` is the topmost declared box under the point. */
export interface SurfaceHit {
  plot: number
  /** Id of the hit region under the point, or 0. */
  region: number
  /** ROLE of the region, else of the box. */
  role: number
  box: number
}

export interface Surface {
  readonly camera: Readonly<Camera>
  /** Device pixels per CSS pixel the surface lays out with: the ratio given to resize, lowered when the buffer is smaller. */
  readonly pixelRatio: number
  setCamera(x: number, y: number, zoom: number): void
  /**
   * Size of the target in CSS pixels and its pixel ratio. The drawing buffer is width * ratio by
   * height * ratio device pixels, unless that is past the backend's maxSize or the context gives
   * less: then the surface lowers the ratio it lays out with, the same on both axes, until the
   * layout fits the buffer it really has. While the context is lost the size is kept and set on
   * restore. Setting a buffer size clears it: draw (frame) in the same task.
   */
  resize(width: number, height: number, pixelRatio: number): void
  add<I, D extends Decision, H, S>(kit: PlotKit<I, D, H, S>, input: I, x: number, y: number, width: number, height: number): PlotHandle<I, H, S>
  /** The topmost plot under a point in CSS pixels and what of it is there. */
  hit(x: number, y: number): SurfaceHit | null
  /**
   * The one frame function. For every plot that changed: decide at a stepped size, retarget the
   * fades, place at the exact size, emit when needed, hand the backend what changed; then draw.
   * Positions come out of place alone, so the frame of the last input is final; afterwards only
   * opacities move, for FADE_MS. Returns whether another frame is needed.
   *
   * A plot that throws is reported to onError and drawn no more until one of its own setters runs;
   * the other plots, the clock and whenIdle go on. A plot outside the view keeps its old decision
   * and comes into view with the fades of its current one settled, as on its first frame.
   *
   * `now` is in milliseconds. The surface passes the backend a clock relative to an epoch that it
   * moves to `now` whenever no fade is running, so fade times stay small enough for a float32.
   */
  frame(now: number): boolean
  /** True when no frame is scheduled and none is needed. */
  readonly idle: boolean
  /** Resolves at the end of the next frame after which the surface is idle (at once when it already is). */
  whenIdle(): Promise<void>
  /** The context is gone: stop drawing. */
  contextLost(): void
  /** The context is back: give the backend the font and every scene, placement and image again, then draw. */
  contextRestored(): void
  /** Removes every plot and disposes the backend. */
  dispose(): void
}

export interface SurfaceOptions {
  /** Clear colour behind the plots: r, g, b, a in encoded sRGB, straight alpha. Default transparent. */
  background?: readonly [number, number, number, number]
  /** Fades end at once (prefers-reduced-motion, stills). */
  reducedMotion?: boolean
  /** What a frame threw: by a plot (its id), or by the draw (null). Default console.error. */
  onError?: (error: unknown, plot: number | null) => void
}
export type CreateSurface = (backend: Backend, text: Typesetter, schedule: Schedule, options?: SurfaceOptions) => Surface

/**
 * Wires a canvas to a surface: context loss and restore events, size and pixel ratio changes. A
 * size change resizes and draws in the same task, so no blank frame is shown. Returns the function
 * that removes the listeners.
 */
export type AttachCanvas = (surface: Surface, canvas: HTMLCanvasElement) => () => void

// ---------------------------------------------------------------------------------------------
// Backend
// ---------------------------------------------------------------------------------------------

/** A plot has two scenes: the main one and the overlay drawn over it with the same placement. */
export const LAYER_MAIN = 0
export const LAYER_OVERLAY = 1

export interface BackendStats {
  /** Bytes of GPU memory the backend holds, by its own count. */
  bytes: number
  textures: number
  buffers: number
  programs: number
  /** Draw calls of the last frame. */
  drawCalls: number
  /** Bytes uploaded for the last frame drawn: by the calls before its draw and by the draw itself (parameter rows). */
  uploaded: number
}

/**
 * Sizes: every texture is checked against the context's MAX_TEXTURE_SIZE before it is made; a
 * scene, an image or a board past it fails with a RangeError that names what was too large. The
 * arenas grow by doubling and shrink by halving once their use falls under a quarter (at
 * destroyPlot and setScene(null)), so the memory held follows the scenes held.
 *
 * Ownership: every GPU object is created and deleted by the backend and belongs to exactly one
 * owner inside it (the backend itself, a plot slot, or a block shared by reference count).
 * destroyPlot and dispose leave nothing behind; `stats` shows it. A scene's arrays stay with the
 * caller and are never freed or kept alive by the backend beyond the scene's life in a slot,
 * because a restore needs them again.
 *
 * Uploads: a camera move, a resize or a fade changes placements only, and draw uploads the
 * parameter rows that changed in one span per row texture; a pan changes the origin alone
 * (setOrigin). setScene uploads the marks; a block is uploaded once per array and reused while a
 * scene that names the same array is set.
 */
export interface Backend {
  /** The largest side of a drawing buffer, in device pixels, the backend can use (from the context's limits and its own). */
  readonly maxSize: number
  /**
   * Sets the drawing buffer (the canvas of the context) to width by height device pixels, rounded
   * to whole pixels and kept within maxSize. out[0], out[1] receive the size the context really
   * gave, which may be smaller. Clears the buffer when the size changes.
   */
  resize(width: number, height: number, out: Int32Array): void
  /** The font tables for glyph marks. Once, and again after a restore (the backend keeps the reference). */
  setFont(font: Font): void
  /** Reserves the parameters of one plot and returns its slot. */
  createPlot(): number
  /** Frees the slot, its scenes and the blocks no other scene uses. */
  destroyPlot(slot: number): void
  /** Replaces one layer of a plot; null empties it. */
  setScene(slot: number, layer: number, scene: Scene | null): void
  /** The plot's parameters. Called only when the placement changed. The backend keeps the reference. */
  setPlacement(slot: number, placement: PlotPlacement): void
  /** The plot's origin, when nothing else of its placement changed (a pan): writes x and y into the placement and its rows. */
  setOrigin(slot: number, x: number, y: number): void
  setImage(slot: number, image: number, source: ImageSource | null): void
  /**
   * Draws the first `count` slots of `order`, back to front, each plot's main layer then its
   * overlay (overlayPlacement in placement.ts says what an overlay shares). `clock` is the fade
   * clock in milliseconds; it restarts from 0 whenever no fade runs. `background` is r, g, b, a.
   */
  draw(order: Int32Array, count: number, clock: number, background: readonly [number, number, number, number]): void
  /**
   * True between contextLost and contextRestored, and when the context is found lost while the
   * backend builds (at creation or in contextRestored); every call but those two is then a no-op.
   */
  readonly lost: boolean
  /** Forgets every GPU object without deleting it (the context already did). */
  contextLost(): void
  /**
   * Builds programs and static tables again and reserves the same slots, empty; the surface then
   * sizes the buffer and sets scenes, placements and images again. Stays lost when the context is
   * lost again meanwhile.
   */
  contextRestored(): void
  /** Reads device pixels of the last drawn frame, RGBA, rows from the top (tests, measurements). */
  readPixels(x: number, y: number, width: number, height: number, out: Uint8Array): void
  stats(): BackendStats
  /** Deletes everything. The backend is spent afterwards. */
  dispose(): void
}

/** Takes a context made by openWebGLContext (antialias, depth and stencil off, premultiplied alpha, low power). */
export type CreateWebGLBackend = (gl: WebGL2RenderingContext) => Backend

/** Opens the WebGL2 context of a canvas with the attributes the backend needs; throws a plain error when WebGL2 is missing. */
export type OpenWebGLContext = (canvas: HTMLCanvasElement | OffscreenCanvas) => WebGL2RenderingContext
