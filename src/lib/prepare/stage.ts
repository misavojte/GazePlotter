import { densityAlpha, densityGrid } from '$lib/data/media/mediaAlignment'
import { toScreen, toWorld, type Insets, type View } from '$lib/shared/camera/core'
import { linearTicksFor } from '$lib/plots/shared/ticks'

/**
 * What the Prepare panes beside a list draw on: the stimulus where it was
 * shown and everyone's fixations over it. The AOIs tab draws outlines on
 * top; the Stimuli tab places the media.
 */

/** Above this many fixations, single dots give way to a density raster. */
const DENSE_THRESHOLD = 5000
/** Density cell size, in CSS px. */
const DENSITY_CELL_PX = 3
/** A fixation on the picture: ink (--c-black). */
export const ON_RGB = [0x1a, 0x1b, 0x22] as const
/** A fixation off the picture, counted as Outside the stimulus: --c-stimuli. */
export const OFF_RGB = [0xe8, 0x59, 0x0c] as const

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

/** A canvas the density raster reuses between frames. */
export interface DotScratch {
  canvas: HTMLCanvasElement | null
}

/** Opacity of a single dot at full strength. */
const DOT_ALPHA = 0.5

/**
 * Paints fixation points in one colour (`rgb`): one translucent dot each,
 * or above a few thousand a density raster (count per screen cell, painted
 * as one image), so a large study draws as fast as a small one.
 */
export function drawFixationDots(
  ctx: CanvasRenderingContext2D,
  points: Float64Array,
  view: View,
  dpr: number,
  scratch: DotScratch,
  rgb: readonly [number, number, number]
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
    const [r, g, b] = rgb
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
  ctx.fillStyle = `rgba(${rgb.join(', ')}, ${DOT_ALPHA})`
  ctx.fill()
}

/** The points inside a rectangle (edges included) and those outside it, each flat `[x0, y0, ...]`. */
export function splitInside(
  points: Float64Array,
  rect: { x: number; y: number; width: number; height: number }
): { inside: Float64Array; outside: Float64Array } {
  const x1 = rect.x + rect.width
  const y1 = rect.y + rect.height
  const inside = new Float64Array(points.length)
  const outside = new Float64Array(points.length)
  let i0 = 0
  let o0 = 0
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i]
    const y = points[i + 1]
    if (x >= rect.x && x <= x1 && y >= rect.y && y <= y1) {
      inside[i0++] = x
      inside[i0++] = y
    } else {
      outside[o0++] = x
      outside[o0++] = y
    }
  }
  return { inside: inside.subarray(0, i0), outside: outside.subarray(0, o0) }
}

// ── Where the picture sits ───────────────────────────────────────────────────

/** Room the gaze axes' labels take round the screen on the Stimuli stage, so the fitted screen stays clear of them. */
export const STAGE_INSETS: Insets = { top: 30, right: 12, bottom: 12, left: 52 }

/** One mark of a gaze axis: where it sits along the axis in px, its label, and whether it names an edge of the picture. */
export interface AxisMark {
  at: number
  label: string
  edge: boolean
}

/**
 * The marks of one gaze axis drawn `lengthPx` long for 0 to `max`: the
 * nice ticks as on every plot axis, ending on the exact `max`, and the
 * picture's edges (`edges`, gaze units) labelled with their values. A plain
 * label closer than `gapPx` to an edge's gives way, its tick stays.
 */
export function axisMarks(max: number, lengthPx: number, orientation: 'horizontal' | 'vertical', edges: readonly number[], gapPx: number): AxisMark[] {
  if (!(max > 0) || !(lengthPx > 0)) return []
  const ticks = linearTicksFor(0, max, lengthPx, orientation)
  const plain = ticks.positions.map((p, i) => ({ p, label: ticks.labels?.[i] ?? '' })).filter(t => t.p < 0.9)
  plain.push({ p: 1, label: String(Number(max.toPrecision(4))) })
  const edgePx = edges.map(e => (e / max) * lengthPx)
  const marks: AxisMark[] = plain.map(t => {
    const at = t.p * lengthPx
    return { at, label: edgePx.some(e => Math.abs(e - at) < gapPx) ? '' : t.label, edge: false }
  })
  edges.forEach((e, i) => marks.push({ at: edgePx[i], label: String(Number(e.toPrecision(6))), edge: true }))
  return marks
}

/** The most a stage zooms in: this many screen px per picture px. */
export const PIXEL_ZOOM = 8
