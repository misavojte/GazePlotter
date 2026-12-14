/**
 * Geometry for aligning reference media by hand: the media rectangle is
 * dragged and scaled under a FIXED cloud of fixations until the fixations sit
 * on the media's content. Pure (no DOM) so the drag math is testable.
 *
 * Two spaces: WORLD = gaze coordinates (what a mapping's rectangle stores),
 * VIEW = canvas CSS pixels, through the shared camera's `View`.
 */

import { toScreen, type View } from '$lib/shared/camera/core'

export type Rect = { x: number; y: number; width: number; height: number }
export type Corner = 'nw' | 'ne' | 'sw' | 'se'

/** The cell view surface fixation collection needs (structural, so tests can stub it). */
export interface FixationPointSource {
  readonly hasSpatialData: boolean
  readonly fixationIndex: Uint32Array
  fixationRange(
    stimulusId: number,
    participantId: number
  ): { startIndex: number; endIndex: number }
  point(row: number): { x: number; y: number } | null
}

/**
 * Fixation points of the given participants on one stimulus, flat
 * `[x0, y0, x1, y1, ...]`. Fixations without finite coordinates are skipped.
 */
export function collectFixationPoints(
  reader: FixationPointSource,
  stimulusId: number,
  participantIds: readonly number[]
): Float64Array {
  if (!reader.hasSpatialData) return new Float64Array(0)
  const out: number[] = []
  for (const participantId of participantIds) {
    const { startIndex, endIndex } = reader.fixationRange(stimulusId, participantId)
    for (let k = startIndex; k < endIndex; k++) {
      const p = reader.point(reader.fixationIndex[k])
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
      out.push(p.x, p.y)
    }
  }
  return Float64Array.from(out)
}

/**
 * Strips binary-fraction noise from sums of exact decimal inputs
 * (360.1 + 0.001 → 360.101, not 360.10100000000003). Twelve significant
 * digits are far beyond any gaze measurement, so nothing meaningful is lost.
 */
export function cleanFloat(value: number): number {
  return Number(value.toPrecision(12))
}

/**
 * Rounding step for world values: the power of ten at or below one canvas
 * pixel's worth of world units. Pixel-unit data snaps to whole numbers;
 * normalized (0 to 1) data keeps three or four decimals.
 */
export function snapStep(view: View): number {
  return 10 ** Math.floor(Math.log10(1 / view.zoom))
}

/** Decimal places that display a multiple of `step` exactly. */
export function stepDecimals(step: number): number {
  return Math.max(0, -Math.floor(Math.log10(step)))
}

/** Rounds to a multiple of `step` without binary-fraction noise (0.30000000000000004). */
export function snapValue(value: number, step: number): number {
  const decimals = stepDecimals(step)
  return Number((Math.round(value / step) * step).toFixed(decimals))
}

/**
 * Fixation counts per screen cell: `cell` × `cell` device pixels over a
 * `pixelWidth` × `pixelHeight` canvas, the view scaled by `dpr`, and each
 * point's cell (-1 off the canvas, where points are dropped). Pure
 * arithmetic, so it stays cheap for hundreds of thousands of fixations,
 * unlike one draw call per fixation.
 */
export function densityGrid(
  points: Float64Array,
  view: View,
  pixelWidth: number,
  pixelHeight: number,
  dpr: number,
  cell: number
): { counts: Uint32Array; cellOf: Int32Array; cols: number; rows: number; max: number } {
  const cols = Math.ceil(pixelWidth / cell)
  const rows = Math.ceil(pixelHeight / cell)
  const counts = new Uint32Array(cols * rows)
  const cellOf = new Int32Array(points.length / 2).fill(-1)
  const sx = view.zoom * dpr
  const ox = view.x * dpr
  const oy = view.y * dpr
  let max = 0
  for (let i = 0; i < points.length; i += 2) {
    const px = points[i] * sx + ox
    const py = points[i + 1] * sx + oy
    if (px < 0 || py < 0 || px >= pixelWidth || py >= pixelHeight) continue
    const k = Math.floor(py / cell) * cols + Math.floor(px / cell)
    cellOf[i / 2] = k
    const c = ++counts[k]
    if (c > max) max = c
  }
  return { counts, cellOf, cols, rows, max }
}

/**
 * Opacity of a density cell. A lone fixation gets a fixed, clearly visible
 * floor so outliers still read as single points; denser cells rise on a log
 * scale to a cap below 1, so the media always shows through the cores.
 */
export function densityAlpha(count: number, max: number): number {
  if (count <= 0) return 0
  const FLOOR = 0.35
  const CAP = 0.8
  if (max <= 1) return FLOOR
  return FLOOR + (CAP - FLOOR) * (Math.log(count) / Math.log(max))
}

/** Corner positions of a world rect. */
export function cornerPoint(rect: Rect, corner: Corner): { x: number; y: number } {
  return {
    x: corner === 'nw' || corner === 'sw' ? rect.x : rect.x + rect.width,
    y: corner === 'nw' || corner === 'ne' ? rect.y : rect.y + rect.height,
  }
}

const CORNERS: readonly Corner[] = ['nw', 'ne', 'sw', 'se']
const OPPOSITE: Record<Corner, Corner> = { nw: 'se', ne: 'sw', sw: 'ne', se: 'nw' }

/**
 * What a pointer at VIEW position (px, py) grabs: a corner handle (within
 * `handleRadius` px), the rect body, or nothing.
 */
export function hitTest(
  view: View,
  rect: Rect,
  px: number,
  py: number,
  handleRadius: number
): { kind: 'corner'; corner: Corner } | { kind: 'body' } | null {
  for (const corner of CORNERS) {
    const c = cornerPoint(rect, corner)
    const v = toScreen(view, c.x, c.y)
    if (Math.abs(px - v.x) <= handleRadius && Math.abs(py - v.y) <= handleRadius) {
      return { kind: 'corner', corner }
    }
  }
  const a = toScreen(view, rect.x, rect.y)
  const b = toScreen(view, rect.x + rect.width, rect.y + rect.height)
  if (px >= a.x && px <= b.x && py >= a.y && py <= b.y) return { kind: 'body' }
  return null
}

/**
 * Moves by an exact delta. Values the user typed keep their precision: only
 * the DELTA is ever rounded (by the caller, to the drag step), never the
 * position itself, so 360.25 moved by 10 is 370.25.
 */
export function moveRect(rect: Rect, dx: number, dy: number): Rect {
  return { ...rect, x: cleanFloat(rect.x + dx), y: cleanFloat(rect.y + dy) }
}

/**
 * Resizes `start` by dragging `corner` to world point (wx, wy). The opposite
 * corner stays exactly where it was.
 *
 * `step` > 0 rounds the dragged size to that step. With `keepAspect`, only
 * the width is rounded and the height follows from the start rect's exact
 * ratio, so the media is never distorted by rounding; the larger of the two
 * pointer-implied scales wins, so the corner tracks the pointer along
 * whichever axis moved more. Never smaller than `minSize`.
 */
export function resizeRect(
  start: Rect,
  corner: Corner,
  wx: number,
  wy: number,
  keepAspect: boolean,
  minSize: number,
  step = 0
): Rect {
  const anchor = cornerPoint(start, OPPOSITE[corner])
  const signX = corner === 'ne' || corner === 'se' ? 1 : -1
  const signY = corner === 'sw' || corner === 'se' ? 1 : -1
  const round = (v: number) => (step > 0 ? snapValue(v, step) : v)
  let width = Math.max(minSize, (wx - anchor.x) * signX)
  let height = Math.max(minSize, (wy - anchor.y) * signY)
  if (keepAspect && start.width > 0 && start.height > 0) {
    const s = Math.max(width / start.width, height / start.height)
    width = Math.max(minSize, round(start.width * s))
    // Not cleaned: the exact ratio matters more than a tidy height.
    height = width * (start.height / start.width)
  } else {
    width = Math.max(minSize, round(width))
    height = Math.max(minSize, round(height))
  }
  return {
    x: signX > 0 ? anchor.x : anchor.x - width,
    y: signY > 0 ? anchor.y : anchor.y - height,
    width,
    height,
  }
}
