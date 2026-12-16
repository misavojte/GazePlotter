/**
 * Geometry shared by the stages that draw a picture over fixations: the
 * rectangle type, number cleaning for typed values, and the density of
 * fixations drawn over a canvas. Pure (no DOM).
 *
 * Two spaces: WORLD = gaze coordinates (what a mapping's rectangle stores),
 * VIEW = canvas CSS pixels, through the shared camera's `View`.
 */

import type { View } from '$lib/shared/camera/core'

export type Rect = { x: number; y: number; width: number; height: number }

/**
 * Strips binary-fraction noise from sums of exact decimal inputs
 * (360.1 + 0.001 → 360.101, not 360.10100000000003). Twelve significant
 * digits are far beyond any gaze measurement, so nothing meaningful is lost.
 */
export function cleanFloat(value: number): number {
  return Number(value.toPrecision(12))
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
