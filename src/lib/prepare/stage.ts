import { densityAlpha, densityGrid } from '$lib/data/media/mediaAlignment'
import { toScreen, type Insets, type View } from '$lib/shared/camera/core'
import { linearTicksFor } from '$lib/plots/shared/ticks'
import { FONT_PRIMARY } from '$lib/plots/shared/const'
import type { PlotAreaTicks } from '$lib/plots/shared/plotArea'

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

/** Paints the media into its region, or white while it loads. */
export function drawMedia(
  ctx: CanvasRenderingContext2D,
  view: View,
  region: { x: number; y: number; width: number; height: number },
  element: CanvasImageSource | null
) {
  const a = toScreen(view, region.x, region.y)
  const w = region.width * view.zoom
  const h = region.height * view.zoom
  if (element) ctx.drawImage(element, a.x, a.y, w, h)
  else {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(a.x, a.y, w, h)
  }
}

/** A canvas the density raster reuses between frames. */
export interface DotScratch {
  canvas: HTMLCanvasElement | null
}

/**
 * What colour each dot is painted: per point a slot, and per slot an RGBA
 * colour whose alpha (0 to 255) scales the dot's own opacity, so a slot can
 * recede.
 */
export interface DotColours {
  slots: Uint16Array
  palette: Uint8ClampedArray
}

/** Opacity of a single dot at full strength. */
const DOT_ALPHA = 0.5
const PLAIN_PALETTE = Uint8ClampedArray.from([...DOT_RGB, 255])

/**
 * Paints fixation points: one translucent dot each, or above a few thousand
 * a density raster (count per screen cell, painted as one image, its colour
 * the mix of the dots in it), so a large study draws as fast as a small one.
 * Without colours every dot is slate.
 */
export function drawFixationDots(
  ctx: CanvasRenderingContext2D,
  points: Float64Array,
  view: View,
  dpr: number,
  scratch: DotScratch,
  colours: DotColours | null = null
) {
  const n = points.length / 2
  if (n === 0) return
  const palette = colours?.palette ?? PLAIN_PALETTE
  const slotOf = (i: number) => (colours ? colours.slots[i] : 0)
  if (n > DENSE_THRESHOLD) {
    const pw = ctx.canvas.width
    const ph = ctx.canvas.height
    const cell = Math.max(1, Math.round(DENSITY_CELL_PX * dpr))
    const grid = densityGrid(points, view, pw, ph, dpr, cell)
    // Per cell: strength-weighted red, green and blue, and the strength.
    const mix = new Float32Array(grid.counts.length * 4)
    for (let i = 0; i < n; i++) {
      const k = grid.cellOf[i]
      if (k < 0) continue
      const o = slotOf(i) * 4
      const a = palette[o + 3]
      mix[k * 4] += palette[o] * a
      mix[k * 4 + 1] += palette[o + 1] * a
      mix[k * 4 + 2] += palette[o + 2] * a
      mix[k * 4 + 3] += a
    }
    const small = scratch.canvas ?? document.createElement('canvas')
    scratch.canvas = small
    small.width = grid.cols
    small.height = grid.rows
    const sctx = small.getContext('2d')
    if (!sctx) return
    const image = sctx.createImageData(grid.cols, grid.rows)
    for (let k = 0; k < grid.counts.length; k++) {
      const count = grid.counts[k]
      const strength = mix[k * 4 + 3]
      if (count === 0 || strength === 0) continue
      const o = k * 4
      image.data[o] = mix[o] / strength
      image.data[o + 1] = mix[o + 1] / strength
      image.data[o + 2] = mix[o + 2] / strength
      image.data[o + 3] = Math.round(densityAlpha(count, grid.max) * (strength / count))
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
  // Points grouped by slot, painted faintest slot first so strong dots stay on top.
  const slotCount = palette.length / 4
  const starts = new Uint32Array(slotCount + 1)
  for (let i = 0; i < n; i++) starts[slotOf(i) + 1]++
  for (let s = 0; s < slotCount; s++) starts[s + 1] += starts[s]
  const filled = starts.slice(0, slotCount)
  const order = new Uint32Array(n)
  for (let i = 0; i < n; i++) order[filled[slotOf(i)]++] = i
  const bySlot = Array.from({ length: slotCount }, (_, s) => s).sort((a, b) => palette[a * 4 + 3] - palette[b * 4 + 3])
  for (const s of bySlot) {
    const alpha = palette[s * 4 + 3]
    if (alpha === 0 || starts[s] === starts[s + 1]) continue
    ctx.beginPath()
    for (let j = starts[s]; j < starts[s + 1]; j++) {
      const i = order[j]
      const p = toScreen(view, points[i * 2], points[i * 2 + 1])
      ctx.moveTo(p.x + radius, p.y)
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
    }
    ctx.fillStyle = `rgba(${palette[s * 4]}, ${palette[s * 4 + 1]}, ${palette[s * 4 + 2]}, ${(DOT_ALPHA * alpha) / 255})`
    ctx.fill()
  }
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
