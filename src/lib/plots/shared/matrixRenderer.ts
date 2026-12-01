import { getContrastTextColor } from '$lib/color'
import { SYSTEM_SANS_SERIF_SMALL_STACK } from '$lib/shared/textMeasure'
import { axisTitleLineHeight } from './axisUtils'
import { FONT_PRIMARY, SCALE_TEXT_COLOR } from './const'
import { markCrosshairStrips, type HighlightRect } from '$lib/plots/shared/canvasUtils'
import { UI_COLORS } from '$lib/color'
import {
  CORNER_ARROW_GAP,
  cornerArrowSize,
  matrixCornerRadius,
  truncatedAxisLabel,
  type MatrixCornerArrow,
  type MatrixLayout,
} from './matrixLayout'

export type MatrixRenderConfig = {
  layout: MatrixLayout
  /** Row (y-axis) labels, top-to-bottom. length === layout.rowCount. */
  rowLabels: string[]
  /** Column (x-axis) labels, left-to-right. length === layout.colCount. */
  colLabels: string[]
  /** Flat row-major values (rowCount × colCount). */
  matrix: ArrayLike<number>
  formatCellValue: (value: number) => string
  getCellColor: (value: number) => string
  showCellValue?: (value: number) => boolean
  /** Cells off the highlight (neither axis highlighted): a flat grey with muted values. Unset greys none. */
  dimCell?: (row: number, col: number) => boolean
  /** Cells carrying no information (a similarity matrix's self-pairs): not
   *  drawn, a rounded hole in the field. Unset masks none. */
  maskCell?: (row: number, col: number) => boolean
  hasLastRowSentinel?: boolean
  /**
   * Custom cell-content painter (e.g. the SPLOM's scatter/r-value cells).
   * Replaces the heat-cell field + per-cell value text and draws its own cell
   * shapes; axis/row/column labels render as usual.
   */
  drawCells?: (ctx: CanvasRenderingContext2D, layout: MatrixLayout) => void
}

function setUpFont(ctx: CanvasRenderingContext2D) {
  ctx.font = `${FONT_PRIMARY.SIZE}px ${FONT_PRIMARY.FAMILY}`
  ctx.fillStyle = FONT_PRIMARY.COLOR
}

// Reused scratch of per-cell fill colours. drawMatrixCells fills it and
// drawMatrixCellsText reads it (same render, cells always drawn first), so
// getCellColor — which builds an interpolated colour string — runs ONCE per cell
// instead of a second time for the text-contrast pass. Grown, never shrunk;
// indices ≥ rowCount·colCount are stale but never read (the fill pass rewrites
// [0, rowCount·colCount)).
let _cellColors: string[] = []

function drawMatrixCells(
  ctx: CanvasRenderingContext2D,
  config: MatrixRenderConfig
) {
  const { cellWidth, cellHeight, rowCount, colCount } = config.layout
  const cellCount = rowCount * colCount
  if (_cellColors.length < cellCount) _cellColors = new Array<string>(cellCount)
  const colors = _cellColors
  const edgeX = (col: number) => fieldEdgeX(config.layout, col)
  const edgeY = (row: number) => fieldEdgeY(config.layout, row)
  const R = matrixCornerRadius(cellWidth, cellHeight)

  ctx.save()
  const fillets = clipToField(ctx, config.layout, config.maskCell)

  for (let row = 0; row < rowCount; row++) {
    const rowOffset = row * colCount
    const y0 = edgeY(row)
    const y1 = edgeY(row + 1)
    for (let col = 0; col < colCount; col++) {
      if (config.maskCell?.(row, col)) continue // a hole, cut by the clip above
      const value = config.matrix[rowOffset + col] ?? 0
      // Not INACTIVE_COLOR: that is the out-of-range fill, a different meaning.
      const color = config.dimCell?.(row, col) ? UI_COLORS.SURFACE_SUBTLE : config.getCellColor(value)
      colors[rowOffset + col] = color
      ctx.fillStyle = color
      const x0 = edgeX(col)
      ctx.fillRect(x0, y0, edgeX(col + 1) - x0, y1 - y0)
    }
  }
  // Each fillet is split on its diagonal: each half takes the colour of the
  // cell whose edge it continues.
  for (const f of fillets) {
    const cx = f.px + R * f.ux
    const cy = f.py + R * f.uy
    ctx.fillStyle = colors[f.vertical]
    ctx.beginPath()
    ctx.moveTo(f.px, f.py)
    ctx.lineTo(cx, f.py)
    ctx.lineTo(cx, cy)
    ctx.fill()
    ctx.fillStyle = colors[f.horizontal]
    ctx.beginPath()
    ctx.moveTo(f.px, f.py)
    ctx.lineTo(f.px, cy)
    ctx.lineTo(cx, cy)
    ctx.fill()
  }
  ctx.restore()
}

// Cell edges snapped to whole pixels and shared by neighbours: fractional edges
// would antialias into faint light seams, the very lines the field avoids.
const fieldEdgeX = (layout: MatrixLayout, col: number) => Math.round(layout.xOffset + col * layout.cellWidth)
const fieldEdgeY = (layout: MatrixLayout, row: number) => Math.round(layout.yOffset + row * layout.cellHeight)

/**
 * Clips to the matrix FIELD: the cells as one continuous shape (see
 * matrixCornerRadius), with no line between them. A masked cell carries no
 * value, so it is a hole, where the background reads as "nothing here" (a
 * grey fill would read as a value or as missing data). The outline follows
 * the holes at the same radius: every convex corner is rounded and every
 * concave corner gets a fillet, returned for the caller to paint in its
 * neighbours' colours. The caller saves and restores the context.
 */
function clipToField(
  ctx: CanvasRenderingContext2D,
  layout: MatrixLayout,
  mask: ((row: number, col: number) => boolean) | undefined
): Fillet[] {
  const { rowCount, colCount } = layout
  const R = matrixCornerRadius(layout.cellWidth, layout.cellHeight)
  const filled = (row: number, col: number) =>
    row >= 0 && row < rowCount && col >= 0 && col < colCount && !mask?.(row, col)
  const edgeX = (col: number) => fieldEdgeX(layout, col)
  const edgeY = (row: number) => fieldEdgeY(layout, row)

  // Each row's runs of filled cells, one subpath each (a nonzero union,
  // rasterised as one path, so shared edges leave no seam). A run end's corner
  // is convex exactly when the cell beyond it vertically is empty.
  ctx.beginPath()
  for (let row = 0; row < rowCount; row++) {
    const y0 = edgeY(row)
    const y1 = edgeY(row + 1)
    let col = 0
    while (col < colCount) {
      if (!filled(row, col)) { col++; continue }
      const c0 = col
      while (col + 1 < colCount && filled(row, col + 1)) col++
      const round = (r: number, c: number) => (filled(r, c) ? 0 : R)
      ctx.roundRect(edgeX(c0), y0, edgeX(col + 1) - edgeX(c0), y1 - y0, [
        round(row - 1, c0), round(row - 1, col), round(row + 1, col), round(row + 1, c0),
      ])
      col++
    }
  }
  // Concave corners: in a hole's corner whose three neighbours are all filled,
  // the field reaches in with a quarter-round fillet.
  const fillets: Fillet[] = []
  if (mask) {
    for (let row = 0; row < rowCount; row++) {
      for (let col = 0; col < colCount; col++) {
        if (!mask(row, col)) continue
        for (const sy of [-1, 1] as const) {
          for (const sx of [-1, 1] as const) {
            if (!filled(row, col + sx) || !filled(row + sy, col) || !filled(row + sy, col + sx)) continue
            const f: Fillet = {
              px: edgeX(col + (sx > 0 ? 1 : 0)), py: edgeY(row + (sy > 0 ? 1 : 0)),
              ux: -sx, uy: -sy, vertical: (row + sy) * colCount + col, horizontal: row * colCount + col + sx,
            }
            fillets.push(f)
            filletPath(ctx, f, R)
          }
        }
      }
    }
  }
  ctx.clip()
  return fillets
}

/** A concave corner of the field: corner point (px, py) of a hole, the unit
 *  directions (ux, uy) into the hole, and the flat indices of the filled cells
 *  across its horizontal edge (`vertical`) and its vertical edge (`horizontal`). */
type Fillet = { px: number; py: number; ux: number; uy: number; vertical: number; horizontal: number }

/** The fillet's area as a subpath: the r×r corner square minus the quarter disc
 *  centred on its far corner. */
function filletPath(ctx: CanvasRenderingContext2D, f: Fillet, r: number): void {
  const cx = f.px + r * f.ux
  const cy = f.py + r * f.uy
  const a0 = Math.atan2(-f.uy, 0) // towards (cx, py)
  const a1 = Math.atan2(0, -f.ux) // towards (px, cy)
  let diff = a1 - a0
  if (diff > Math.PI) diff -= 2 * Math.PI
  if (diff <= -Math.PI) diff += 2 * Math.PI
  ctx.moveTo(f.px, f.py)
  ctx.lineTo(cx, f.py)
  ctx.arc(cx, cy, r, a0, a1, diff < 0)
  ctx.closePath()
}

function drawMatrixCellsText(
  ctx: CanvasRenderingContext2D,
  config: MatrixRenderConfig
) {
  const { layout } = config
  if (!layout.showCellValues) return

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const { xOffset, yOffset, cellWidth, cellHeight, cellValueFontSize, rowCount, colCount } = layout
  ctx.font = `${cellValueFontSize}px ${SYSTEM_SANS_SERIF_SMALL_STACK}`
  const showCellValue = config.showCellValue ?? (() => true)
  // Reuse the fill colours computed in drawMatrixCells (run just before this).
  const colors = _cellColors

  for (let row = 0; row < rowCount; row++) {
    const rowOffset = row * colCount
    for (let col = 0; col < colCount; col++) {
      const value = config.matrix[rowOffset + col] ?? 0
      if (!showCellValue(value) || config.maskCell?.(row, col)) continue

      const displayValue = config.formatCellValue(value)
      ctx.fillStyle = config.dimCell?.(row, col)
        ? UI_COLORS.MUTED_MARK
        : getContrastTextColor(colors[rowOffset + col] ?? config.getCellColor(value))
      const x = xOffset + col * cellWidth
      const y = yOffset + row * cellHeight
      ctx.fillText(displayValue, x + cellWidth * 0.5, y + cellHeight * 0.5 + 1)
    }
  }
}

/**
 * A corner arrow in the `size` square at (x, y), stroked in the title ink:
 * a shaft with a small open head pointing right or down, or, for a title both
 * axes share, one combined arrow from the square's top-left corner, a shaft
 * right and a shaft down, each with its head. A hairline at reduced ink, so it
 * reads as a quiet hint beside the text, never as a mark of its own.
 */
function drawCornerArrow(
  ctx: CanvasRenderingContext2D,
  kind: MatrixCornerArrow,
  x: number,
  y: number,
  size: number
): void {
  const head = size * 0.28
  const inset = size * 0.1
  ctx.save()
  ctx.strokeStyle = ctx.fillStyle
  ctx.globalAlpha = 0.75
  ctx.lineWidth = 1
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  const toRight = (y0: number, x0: number, x1: number) => {
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y0)
    ctx.moveTo(x1 - head, y0 - head)
    ctx.lineTo(x1, y0)
    ctx.lineTo(x1 - head, y0 + head)
  }
  const toBottom = (x0: number, y0: number, y1: number) => {
    ctx.moveTo(x0, y0)
    ctx.lineTo(x0, y1)
    ctx.moveTo(x0 - head, y1 - head)
    ctx.lineTo(x0, y1)
    ctx.lineTo(x0 + head, y1 - head)
  }
  if (kind === 'right') toRight(y + size / 2, x + inset, x + size - inset)
  else if (kind === 'down') toBottom(x + size / 2, y + inset, y + size - inset)
  else {
    // One corner, two shafts: the arrow names both axes at once.
    toRight(y + inset, x + inset, x + size - inset)
    toBottom(x + inset, y + inset, y + size - inset)
  }
  ctx.stroke()
  ctx.restore()
}

function drawMatrixAxisLabels(
  ctx: CanvasRenderingContext2D,
  config: MatrixRenderConfig
) {
  setUpFont(ctx)
  // Axis titles read the scale; the row and column labels below name the data.
  ctx.fillStyle = SCALE_TEXT_COLOR
  // Titles in the corner: standing on the column names' baseline, the last
  // line lowest, their arrows centred in one column at the row names' edge and
  // the titles right-aligned just left of it.
  if (config.layout.cornerTitles.length > 0) {
    const { cornerTitles, xOffset, yOffset, individualLabelMargin, fontSize } = config.layout
    const lh = axisTitleLineHeight(fontSize)
    const right = xOffset - individualLabelMargin
    const size = cornerArrowSize(fontSize)
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    for (let i = 0; i < cornerTitles.length; i++) {
      // The line's middle: its box stands on the baseline, one line high.
      const cy = yOffset - individualLabelMargin - (cornerTitles.length - 1 - i) * lh - lh / 2
      drawCornerArrow(ctx, cornerTitles[i].arrow, right - size, cy - size / 2, size)
      ctx.fillText(cornerTitles[i].text, right - size - CORNER_ARROW_GAP, cy)
    }
    return
  }
  const { layout } = config
  const {
    xOffset,
    yOffset,
    gridWidth,
    gridHeight,
    xAxisLabelHeight,
    yAxisLabelWidth,
    axisTitleGap,
    individualLabelMargin,
    xTitleLines,
    yTitleLines,
  } = layout
  // Titles arrive pre-wrapped from the layout, which reserved exactly their
  // height; the anchor line sits nearest the labels, extra lines stack outward.
  const lineHeight = axisTitleLineHeight(layout.fontSize)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  const xTitleY = yOffset - individualLabelMargin - xAxisLabelHeight - axisTitleGap
  for (let i = 0; i < xTitleLines.length; i++) {
    ctx.fillText(
      xTitleLines[i],
      xOffset + gridWidth * 0.5,
      xTitleY - (xTitleLines.length - 1 - i) * lineHeight
    )
  }

  ctx.save()
  const yTitleX = xOffset - individualLabelMargin - yAxisLabelWidth - axisTitleGap
  const yTitleY = yOffset + gridHeight * 0.5
  ctx.translate(yTitleX, yTitleY)
  ctx.rotate(-Math.PI / 2)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'bottom'
  // After the −90° rotation, local −y points away from the grid, so each extra
  // wrapped line sits further into the reserved gutter.
  for (let i = 0; i < yTitleLines.length; i++) {
    ctx.fillText(yTitleLines[i], 0, -i * lineHeight)
  }
  ctx.restore()
}

function shouldSkipLabel(
  index: number,
  thinFactor: number,
  layout: MatrixLayout,
  compact: boolean
): boolean {
  if (layout.isUltraCompactMode) return index % thinFactor !== 0
  if (compact) return (index + 1) % thinFactor !== 0
  return false
}

/** Compact axis: the index (Ø for the sentinel last entry); else the label truncated to its budget. */
function axisLabelText(
  config: MatrixRenderConfig,
  labels: readonly string[],
  i: number,
  compact: boolean,
  budget: number
): string {
  const { layout } = config
  if (!compact) {
    return truncatedAxisLabel(labels[i], layout.fontSize, budget)
  }
  if (config.hasLastRowSentinel && i === labels.length - 1) return 'Ø'
  return layout.isUltraCompactMode ? i.toString() : (i + 1).toString()
}

/** Names keep the primary ink; compact index numbers read like tick values. */
const axisLabelColor = (compact: boolean) => (compact ? SCALE_TEXT_COLOR : FONT_PRIMARY.COLOR)

function drawMatrixRowLabels(ctx: CanvasRenderingContext2D, config: MatrixRenderConfig) {
  const { layout, rowLabels } = config
  if (!layout.showAxisLabels) return
  ctx.fillStyle = axisLabelColor(layout.rowsCompact)

  ctx.textAlign = 'end'
  ctx.textBaseline = 'middle'

  for (let row = 0; row < rowLabels.length; row++) {
    if (shouldSkipLabel(row, layout.rowThinFactor, layout, layout.rowsCompact)) continue

    const x = layout.xOffset - layout.individualLabelMargin
    const y = layout.yOffset + row * layout.cellHeight + layout.cellHeight * 0.5 + 1

    if (layout.isUltraCompactMode) {
      ctx.beginPath()
      ctx.moveTo(layout.xOffset, y - 1)
      ctx.lineTo(layout.xOffset - 4, y - 1)
      ctx.strokeStyle = UI_COLORS.TEXT_SECONDARY
      ctx.stroke()
    }

    ctx.fillText(axisLabelText(config, rowLabels, row, layout.rowsCompact, layout.rowLabelBudget), x, y)
  }
}

function drawMatrixColumnLabels(ctx: CanvasRenderingContext2D, config: MatrixRenderConfig) {
  const { layout, colLabels } = config
  if (!layout.showAxisLabels) return
  ctx.fillStyle = axisLabelColor(layout.colsCompact)

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  // Upright names (horizontal, wrapped): the layout's lines verbatim, centred
  // on the column and stacked up from the label margin.
  if (layout.colLabelMode === 'horizontal' || layout.colLabelMode === 'wrapped') {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'bottom'
    const lineHeight = axisTitleLineHeight(layout.fontSize)
    const baseY = layout.yOffset - layout.individualLabelMargin
    for (let col = 0; col < colLabels.length; col++) {
      const lines = layout.colLabelLines[col] ?? []
      const x = layout.xOffset + col * layout.cellWidth + layout.cellWidth * 0.5
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], x, baseY - (lines.length - 1 - i) * lineHeight)
      }
    }
    return
  }

  for (let col = 0; col < colLabels.length; col++) {
    if (shouldSkipLabel(col, layout.colThinFactor, layout, layout.colsCompact)) continue

    const x = layout.xOffset + col * layout.cellWidth + layout.cellWidth * 0.5
    const y = layout.yOffset - layout.individualLabelMargin

    if (layout.isUltraCompactMode) {
      ctx.beginPath()
      ctx.moveTo(x, layout.yOffset)
      ctx.lineTo(x, layout.yOffset - 4)
      ctx.strokeStyle = UI_COLORS.TEXT_SECONDARY
      ctx.stroke()
    }

    ctx.save()
    ctx.translate(x, y)
    if (!layout.colsCompact) {
      ctx.rotate(-Math.PI / 4)
    } else {
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'
    }

    ctx.fillText(axisLabelText(config, colLabels, col, layout.colsCompact, layout.colLabelBudget), 0, 0)
    ctx.restore()
  }
}

/**
 * Renders the core matrix drawing (grid, cells, labels, cell text).
 * Legend and tooltip handling remain in the component.
 */
export function renderMatrixContent(
  ctx: CanvasRenderingContext2D,
  config: MatrixRenderConfig
) {
  if (config.drawCells) {
    // Custom cells (the SPLOM's panels) draw their own shapes.
    config.drawCells(ctx, config.layout)
  } else {
    drawMatrixCells(ctx, config)
  }
  setUpFont(ctx)
  drawMatrixAxisLabels(ctx, config)
  ctx.font = `${config.layout.fontSize}px ${SYSTEM_SANS_SERIF_SMALL_STACK}`
  drawMatrixRowLabels(ctx, config)
  drawMatrixColumnLabels(ctx, config)
  if (!config.drawCells) drawMatrixCellsText(ctx, config)
}

/**
 * Everyone a hovered cell designates: its row participant, its column participant,
 * or both — deduped and sorted, so a similarity matrix's diagonal (A, A) is one
 * person, mirrored cells are one value, and an axis that is not participants (a
 * stimulus, an AOI, a metric) contributes nothing.
 */
export function matrixCellParticipants(
  rowIds: readonly number[] | undefined,
  colIds: readonly number[] | undefined,
  cell: { row: number; col: number }
): number[] {
  const ids: number[] = []
  const row = rowIds?.[cell.row]
  const col = colIds?.[cell.col]
  if (row !== undefined) ids.push(row)
  if (col !== undefined && col !== row) ids.push(col)
  return ids.sort((a, b) => a - b)
}

type MatrixGeom = Pick<
  MatrixLayout,
  'xOffset' | 'yOffset' | 'cellWidth' | 'cellHeight' | 'gridWidth' | 'gridHeight'
>

const MATRIX_STRIP_ALPHA = 0.18

function matrixRowRect(geom: MatrixGeom, row: number): HighlightRect {
  const { xOffset, yOffset, cellHeight, gridWidth } = geom
  return {
    x: xOffset,
    y: yOffset + row * cellHeight,
    width: gridWidth,
    height: cellHeight,
    alpha: MATRIX_STRIP_ALPHA,
  }
}

function matrixColRect(geom: MatrixGeom, col: number): HighlightRect {
  const { xOffset, yOffset, cellWidth, gridHeight } = geom
  return {
    x: xOffset + col * cellWidth,
    y: yOffset,
    width: cellWidth,
    height: gridHeight,
    alpha: MATRIX_STRIP_ALPHA,
  }
}

/**
 * The PLOT CURSOR's participants: the SAME strip mark the local crosshair below
 * uses, for whichever strips this matrix shows them in.
 */
export function drawMatrixParticipantStrips(
  ctx: CanvasRenderingContext2D,
  geom: MatrixGeom,
  at: { rows: readonly number[]; cols: readonly number[] }
): void {
  if (at.rows.length === 0 && at.cols.length === 0) return
  const rects: HighlightRect[] = []
  for (const row of at.rows) rects.push(matrixRowRect(geom, row))
  for (const col of at.cols) rects.push(matrixColRect(geom, col))
  markCrosshairStrips(ctx, rects)
}

/**
 * Hover crosshair over a matrix: the hovered cell's row AND column strips, both
 * marked together with outer dashed lines and no inner lines at the crossing.
 */
export function drawMatrixCrosshair(
  ctx: CanvasRenderingContext2D,
  geom: MatrixGeom,
  cell: { row: number; col: number }
): void {
  markCrosshairStrips(ctx, [
    matrixColRect(geom, cell.col),
    matrixRowRect(geom, cell.row),
  ])
}

/** Map canvas coords to a matrix cell (display space), or null outside. */
export function matrixCellAt(
  geom: Pick<MatrixLayout, 'xOffset' | 'yOffset' | 'cellWidth' | 'cellHeight'>,
  mx: number,
  my: number,
  rowCount: number,
  colCount: number
): { row: number; col: number } | null {
  const col = Math.floor((mx - geom.xOffset) / geom.cellWidth)
  const row = Math.floor((my - geom.yOffset) / geom.cellHeight)
  if (row < 0 || row >= rowCount || col < 0 || col >= colCount) return null
  return { row, col }
}

/** The axis label under the pointer, as its row or column index; null off the labels. */
export function matrixLabelAt(
  layout: MatrixLayout,
  mx: number,
  my: number,
  rowCount: number,
  colCount: number
): { axis: 'row' | 'col'; index: number } | null {
  if (!layout.showAxisLabels) return null
  const { xOffset, yOffset, individualLabelMargin } = layout
  const pick = (axis: 'row' | 'col', at: number, count: number, thin: number) => {
    const index = Math.floor(at / (axis === 'row' ? layout.cellHeight : layout.cellWidth))
    const compact = axis === 'row' ? layout.rowsCompact : layout.colsCompact
    return index < 0 || index >= count || shouldSkipLabel(index, thin, layout, compact) ? null : { axis, index }
  }
  if (mx < xOffset && mx >= xOffset - individualLabelMargin - layout.yAxisLabelWidth) {
    return pick('row', my - yOffset, rowCount, layout.rowThinFactor)
  }
  const base = yOffset - individualLabelMargin
  if (my < yOffset && my >= base - layout.xAxisLabelHeight) {
    // Rotated names rise at 45 degrees from their column; the others stand upright.
    const lift = layout.colLabelMode === 'rotated' ? Math.max(0, base - my) : 0
    return pick('col', mx - lift - xOffset, colCount, layout.colThinFactor)
  }
  return null
}
