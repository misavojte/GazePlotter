import { toFixedMinus } from '$lib/shared/format'
import { clamp } from '$lib/shared/math'
import { SYSTEM_SANS_SERIF_STACK } from '$lib/shared/textMeasure'
import { UI_COLORS, smoothRamp } from '$lib/color'
import { mixOklab } from '$lib/color/oklab'
import { markCrosshairNode } from '$lib/plots/shared/canvasUtils'
import type { MatrixLayout } from '$lib/plots/shared/matrixLayout'
import { cursorRows } from '$lib/plots/shared/cursorMarks'
import {
  CORRELATION_NEGATIVE_COLOR,
  CORRELATION_NEGATIVE_TEXT_COLOR,
  CORRELATION_POSITIVE_COLOR,
  CORRELATION_POSITIVE_TEXT_COLOR,
} from '../const'
import type { MetricCorrelationResult } from '../types'

function rangeOf(values: number[]): { min: number; max: number } {
  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (Number.isNaN(v)) continue
    if (v < min) min = v
    if (v > max) max = v
  }
  if (!isFinite(min) || !isFinite(max)) return { min: 0, max: 1 }
  if (min === max) {
    const pad = Math.abs(min) > 0 ? Math.abs(min) * 0.05 : 1
    return { min: min - pad, max: max + pad }
  }
  return { min, max }
}

/** Smallest in-cell text size still legible; below it the cell shows no text. */
const MIN_CELL_TEXT_SIZE = 7
/** Horizontal room (px) kept clear inside a cell around its text. */
const CELL_TEXT_INSET = 4

/** Sets the largest font ≤ `size` at which `text` fits `maxWidth`; false when even the minimum would not. */
function fitCellFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  maxWidth: number
): boolean {
  ctx.font = `${weight} ${size}px ${SYSTEM_SANS_SERIF_STACK}`
  const w = ctx.measureText(text).width
  const fitted = w > maxWidth ? Math.floor((size * maxWidth) / w) : size
  if (fitted < MIN_CELL_TEXT_SIZE) return false
  if (fitted !== size) ctx.font = `${weight} ${fitted}px ${SYSTEM_SANS_SERIF_STACK}`
  return true
}

/**
 * The SPLOM's cell fills as a colour scale over r in [-1, 1], for the shared
 * matrix field: a neutral surface at 0, tinted 12% towards blue (r = -1) or
 * red (r = 1). A faint tint, so the dots and r values on top stay the data.
 */
export const SPLOM_COLOR_RAMP = smoothRamp([
  mixOklab(UI_COLORS.SURFACE_SUBTLE, CORRELATION_NEGATIVE_COLOR, 0.12),
  UI_COLORS.SURFACE_SUBTLE,
  mixOklab(UI_COLORS.SURFACE_SUBTLE, CORRELATION_POSITIVE_COLOR, 0.12),
])

function rColor(r: number): string {
  if (Math.abs(r) < 0.5) return UI_COLORS.TEXT_SECONDARY
  return r > 0 ? CORRELATION_POSITIVE_TEXT_COLOR : CORRELATION_NEGATIVE_TEXT_COLOR
}

/**
 * Per-cell scatter projection — ONE geometry, shared by the dots (data pass) and
 * the PLOT CURSOR's ring (overlay pass), so the two can never disagree. Built per
 * cell, not per dot, so the point loop allocates nothing.
 */
function cellProjection(
  layout: MatrixLayout,
  ranges: { min: number; max: number }[],
  row: number,
  col: number
) {
  // The correlation matrix is square: its cells too (cellWidth = cellHeight).
  const { xOffset, yOffset, cellWidth: cellSize } = layout
  const pad = Math.max(3, cellSize * 0.08)
  const inner = cellSize - pad * 2
  const xR = ranges[col]
  const yR = ranges[row]
  const xDen = xR.max - xR.min || 1
  const yDen = yR.max - yR.min || 1
  const innerX = xOffset + col * cellSize + pad
  const innerY = yOffset + row * cellSize + pad
  const dotR = clamp(inner / 40, 1.2, 2.8)
  return {
    dotR,
    /** Cursor-ring radius: bounded by the cell so it cannot bleed past its edge. */
    ringR: clamp(inner / 2, dotR + 1, dotR + 3),
    px: (x: number) => innerX + ((x - xR.min) / xDen) * inner,
    py: (y: number) => innerY + inner - ((y - yR.min) / yDen) * inner,
  }
}

/**
 * The PLOT CURSOR's participants, each ringed in every lower-triangle cell where
 * they have a complete pair. Reads the VECTORS, not `cell.points`: the points are
 * NaN-filtered, so a point index is not a participant row.
 */
export function createSplomCursorRing(result: MetricCorrelationResult) {
  const ranges = result.vectors.map(v => rangeOf(v.values))
  const n = result.metrics.length

  return (
    ctx: CanvasRenderingContext2D,
    layout: MatrixLayout,
    participants: readonly number[]
  ) => {
    const rows = cursorRows(result.participantIds, participants)
    if (rows.length === 0) return
    for (let row = 1; row < n; row++) {
      for (let col = 0; col < row; col++) {
        const proj = cellProjection(layout, ranges, row, col)
        for (const p of rows) {
          const x = result.vectors[col].values[p]
          const y = result.vectors[row].values[p]
          if (Number.isNaN(x) || Number.isNaN(y)) continue
          // Standoff, not a hug: `dotR` sits at its 1.2 floor until cells are
          // ~57px, so a fixed +1.5 would read as a slightly bigger dot.
          markCrosshairNode(ctx, proj.px(x), proj.py(y), proj.ringR)
        }
      }
    }
  }
}

/**
 * SPLOM cell content for the matrix kit's `drawCells`, on top of the shared
 * field (filled from SPLOM_COLOR_RAMP, the diagonal a hole): the diagonal
 * shows the metric unit, the upper triangle the r value, the lower triangle a
 * scatter of the per-participant value pairs. Per-metric value ranges place
 * the scatter points inside each cell.
 */
export function createSplomCellRenderer(result: MetricCorrelationResult) {
  const ranges = result.vectors.map(v => rangeOf(v.values))
  const n = result.metrics.length

  return (ctx: CanvasRenderingContext2D, layout: MatrixLayout) => {
    // The correlation matrix is square: its cells too (cellWidth = cellHeight).
    const { xOffset, yOffset, cellWidth: cellSize } = layout

    const scatterFontSize = clamp(cellSize / 5, 9, 14)
    const rFontSize = clamp(cellSize / 3.2, 11, 20)

    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        const cell = result.cells[row * n + col]
        const x = xOffset + col * cellSize
        const y = yOffset + row * cellSize

        if (row === col) {
          // A hole in the field: a metric is not paired with itself, the same
          // blank as the heatmap view's diagonal. Only its unit, the scale the
          // cells in its row and column share, sits in it.
          const text = result.metrics[row].unit || result.metrics[row].label
          if (!fitCellFont(ctx, text, 500, scatterFontSize, cellSize - CELL_TEXT_INSET)) continue
          ctx.fillStyle = UI_COLORS.TEXT_PRIMARY
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(text, x + cellSize / 2, y + cellSize / 2)
          continue
        }

        if (row < col) {
          // Upper triangle: r value
          const label = cell.r === null ? '—' : toFixedMinus(cell.r, 2)
          if (!fitCellFont(ctx, label, 600, rFontSize, cellSize - CELL_TEXT_INSET)) continue
          ctx.fillStyle = cell.r === null ? UI_COLORS.TEXT_SECONDARY : rColor(cell.r)
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(label, x + cellSize / 2, y + cellSize / 2)
        } else {
          // Lower triangle: scatter
          if (!cell.points || cell.points.length === 0) continue
          const proj = cellProjection(layout, ranges, row, col)

          ctx.fillStyle = UI_COLORS.INK
          ctx.globalAlpha = 0.65
          for (const point of cell.points) {
            ctx.beginPath()
            ctx.arc(proj.px(point.x), proj.py(point.y), proj.dotR, 0, Math.PI * 2)
            ctx.fill()
          }
          ctx.globalAlpha = 1
        }
      }
    }
  }
}
