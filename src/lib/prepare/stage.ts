import { densityAlpha, densityGrid } from '$lib/data/media/mediaAlignment'
import { toScreen, toWorld, type Insets, type View } from '$lib/shared/camera/core'
import { linearTicksFor, type PlotAreaTicks } from '$lib/plots/shared/ticks'
import { FONT_PRIMARY } from '$lib/plots/shared/const'

/**
 * What the Prepare panes beside a list draw on: the stimulus where it was
 * shown and everyone's fixations over it. The AOIs tab draws outlines on
 * top; the Stimuli tab places the media.
 */

/** Above this many fixations, single dots give way to a density raster. */
const DENSE_THRESHOLD = 5000
/** Density cell size, in CSS px. */
const DENSITY_CELL_PX = 3
/** Slate: reads on light and busy media alike. */
export const DOT_RGB = [0x64, 0x74, 0x8b] as const

/** Resizes a canvas backing store to CSS size × DPR when needed, sets the DPR transform, and clears it. */
export function prepareCanvas(
  canvas: HTMLCanvasElement | null,
  width: number,
  height: number
): { ctx: CanvasRenderingContext2D; dpr: number } | null {
  if (!canvas || width <= 0 || height <= 0) return null
  const dpr = window.devicePixelRatio || 1
  const pw = Math.round(width * dpr)
  const ph = Math.round(height * dpr)
  if (canvas.width !== pw) canvas.width = pw
  if (canvas.height !== ph) canvas.height = ph
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  return { ctx, dpr }
}

/** Projects a world rectangle into screen px. */
export function screenRect(view: View, region: { x: number; y: number; width: number; height: number }) {
  const a = toScreen(view, region.x, region.y)
  return { x: a.x, y: a.y, w: region.width * view.zoom, h: region.height * view.zoom }
}

/** Paints the media into its region, or a placeholder while it loads, with optional hairline border and task wash. */
export function drawMedia(
  ctx: CanvasRenderingContext2D,
  view: View,
  region: { x: number; y: number; width: number; height: number },
  element: CanvasImageSource | null,
  opts?: { placeholder?: string; border?: string; wash?: string }
) {
  const { x, y, w, h } = screenRect(view, region)
  if (element) ctx.drawImage(element, x, y, w, h)
  else {
    ctx.fillStyle = opts?.placeholder ?? '#ffffff'
    ctx.fillRect(x, y, w, h)
  }
  if (opts?.border) {
    ctx.strokeStyle = opts.border
    ctx.lineWidth = 1
    ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1)
  }
  if (opts?.wash) {
    ctx.fillStyle = opts.wash
    ctx.fillRect(x, y, w, h)
  }
}

/** Pointer position relative to `el`'s top-left corner, in CSS px. */
export function pointerLocal(el: Element | null, e: { clientX: number; clientY: number }): { x: number; y: number } {
  const r = el?.getBoundingClientRect()
  return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 }
}

/** Pointer position projected into world coordinates. */
export function pointerWorld(el: Element | null, view: View, e: { clientX: number; clientY: number }): { x: number; y: number } {
  const p = pointerLocal(el, e)
  return toWorld(view, p.x, p.y)
}

/** Unit direction vectors for arrow-key nudging. */
export const ARROW_NUDGE: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

/** A canvas the density raster reuses between frames. */
export interface DotScratch {
  canvas: HTMLCanvasElement | null
}

/** Opacity of a single dot at full strength. */
const DOT_ALPHA = 0.5

/**
 * Paints fixation points in slate: one translucent dot each, or above a few
 * thousand a density raster (count per screen cell, painted as one image),
 * so a large study draws as fast as a small one.
 */
export function drawFixationDots(
  ctx: CanvasRenderingContext2D,
  points: Float64Array,
  view: View,
  dpr: number,
  scratch: DotScratch
) {
  const n = points.length / 2
  if (n === 0) return
  if (n > DENSE_THRESHOLD) {
    const cell = Math.max(1, Math.round(DENSITY_CELL_PX * dpr))
    const grid = densityGrid(points, view, ctx.canvas.width, ctx.canvas.height, dpr, cell)
    const small = (scratch.canvas ??= document.createElement('canvas'))
    small.width = grid.cols
    small.height = grid.rows
    const sctx = small.getContext('2d')
    if (!sctx) return
    const image = sctx.createImageData(grid.cols, grid.rows)
    const [r, g, b] = DOT_RGB
    for (let k = 0; k < grid.counts.length; k++) {
      const count = grid.counts[k]
      if (count === 0) continue
      const o = k * 4
      image.data[o] = r
      image.data[o + 1] = g
      image.data[o + 2] = b
      image.data[o + 3] = Math.round(densityAlpha(count, grid.max) * 255)
    }
    sctx.putImageData(image, 0, 0)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(small, 0, 0, grid.cols * cell, grid.rows * cell)
    ctx.restore()
    return
  }
  const radius = n > 2000 ? 2 : 3
  ctx.beginPath()
  for (let i = 0; i < n; i++) {
    const p = toScreen(view, points[i * 2], points[i * 2 + 1])
    ctx.moveTo(p.x + radius, p.y)
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
  }
  ctx.fillStyle = `rgba(${DOT_RGB.join(', ')}, ${DOT_ALPHA})`
  ctx.fill()
}

/** Share of the points inside a rectangle, 0 to 1; null without points. */
export function shareInside(
  points: Float64Array,
  rect: { x: number; y: number; width: number; height: number }
): number | null {
  const n = points.length / 2
  if (n === 0) return null
  const x1 = rect.x + rect.width
  const y1 = rect.y + rect.height
  let inside = 0
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]
    const y = points[i + 1]
    if (x >= rect.x && x <= x1 && y >= rect.y && y <= y1) inside++
  }
  return inside / n
}

// ── Where the picture sits ───────────────────────────────────────────────────

/** Narrow: the Stimuli tab's placement bar stacks into rows below the picture. */
export function isNarrowStage(width: number, video: boolean): boolean {
  return width < (video ? 720 : 600)
}

/** Room the Stimuli tab's floating panels and the gaze axes' labels take, so the fitted picture stays clear of them. */
export function stageInsets(width: number, video: boolean): Insets {
  return isNarrowStage(width, video)
    ? { top: 52, right: 12, bottom: video ? 150 : 116, left: 44 }
    : { top: 56, right: 20, bottom: 76, left: 52 }
}

/** The largest fixation coordinate on each axis, or null without positive ones. */
export function gazeMax(points: Float64Array): { x: number; y: number } | null {
  let x = 0
  let y = 0
  for (let i = 0; i < points.length; i += 2) {
    if (points[i] > x) x = points[i]
    if (points[i + 1] > y) y = points[i + 1]
  }
  return x > 0 && y > 0 ? { x, y } : null
}

const AXIS_COLOUR = '#64748b'
const TICK = 4

/**
 * The gaze coordinate axes along the picture's top and left, as the
 * screen's coordinates run: x from 0 to its largest fixation value along
 * y = 0, y from 0 down to its largest along x = 0. Ticks as on every plot
 * axis; the end of each axis carries its exact largest value.
 */
export function drawGazeAxes(ctx: CanvasRenderingContext2D, view: View, max: { x: number; y: number }) {
  const o = toScreen(view, 0, 0)
  const lx = max.x * view.zoom
  const ly = max.y * view.zoom
  ctx.save()
  ctx.strokeStyle = AXIS_COLOUR
  ctx.fillStyle = AXIS_COLOUR
  ctx.lineWidth = 1
  ctx.font = `${FONT_PRIMARY.SIZE}px ${FONT_PRIMARY.FAMILY}`
  const px = (v: number) => Math.round(v) + 0.5
  ctx.beginPath()
  ctx.moveTo(px(o.x), px(o.y))
  ctx.lineTo(px(o.x + lx), px(o.y))
  ctx.moveTo(px(o.x), px(o.y))
  ctx.lineTo(px(o.x), px(o.y + ly))
  const xt = withEnd(linearTicksFor(0, max.x, lx, 'horizontal'), max.x)
  const yt = withEnd(linearTicksFor(0, max.y, ly, 'vertical'), max.y)
  for (const p of xt.positions) {
    ctx.moveTo(px(o.x + p * lx), px(o.y))
    ctx.lineTo(px(o.x + p * lx), px(o.y) - TICK)
  }
  for (const p of yt.positions) {
    ctx.moveTo(px(o.x), px(o.y + p * ly))
    ctx.lineTo(px(o.x) - TICK, px(o.y + p * ly))
  }
  ctx.stroke()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  xt.labels.forEach((label, i) => ctx.fillText(label, o.x + xt.positions[i] * lx, o.y - TICK - 2))
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  yt.labels.forEach((label, i) => ctx.fillText(label, o.x - TICK - 3, o.y + yt.positions[i] * ly))
  ctx.restore()
}

/** The ticks, ending on the exact largest value (a nice tick too close to it gives way). */
function withEnd(ticks: PlotAreaTicks, max: number): { positions: number[]; labels: string[] } {
  const keep = ticks.positions.map((p, i) => [p, ticks.labels?.[i] ?? ''] as const).filter(([p]) => p < 0.9)
  return { positions: [...keep.map(([p]) => p), 1], labels: [...keep.map(([, l]) => l), String(Number(max.toPrecision(4)))] }
}

/** The most a stage zooms in: this many screen px per picture px. */
export const PIXEL_ZOOM = 8
