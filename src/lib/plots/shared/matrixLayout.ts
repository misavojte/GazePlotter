import { clamp } from '$lib/shared/math'
import { getGradientLegendRequiredHeight } from './legendGradient'
import { axisTitleLineHeight, wrapAxisTitle } from './axisUtils'
import { indexStride } from './ticks'
import { FONT_PRIMARY, PLOT_AXIS_TITLE_GAP, PLOT_BORDER_PX, PLOT_TICK_LABEL_GAP } from './const'
import { estimateTextWidth, truncateTextToPixelWidth } from '$lib/shared/textMeasure'

const SIN_45 = Math.SQRT1_2

/**
 * Vertical gap between the bottom of the matrix grid and the top of the
 * gradient legend.  Exported so figure components can re-use the same
 * value when positioning the legend.
 */
export const MATRIX_LEGEND_GAP = 10

/**
 * Legibility floors for matrix cells. The layout keeps rendering down to
 * ~1px cells (ultra-compact mode), so these are NOT the layout's `minCellSize`
 * (that only switches label density). Below these the view stops being
 * interpretable and the figure paints a fit-guard placeholder instead:
 * - color grids (transition matrix, correlation heatmap, similarity matrix,
 *   metric matrix): individual cells can no longer be visually resolved nor
 *   mapped to a label.
 * - the correlation SPLOM needs extra room for a scatter + r-value per cell.
 */
export const MIN_LEGIBLE_CELL_SIZE = 8
export const MIN_LEGIBLE_SPLOM_CELL_SIZE = 12

export const MATRIX_LAYOUT = {
  minCellSize: 20,
  /** Px every name label may take at least; the layout grows it into free space. */
  minLabelBudget: 85,
  COMPACT_THRESHOLD: 26,
  LABEL_FONT_SIZE: 12,
  CELL_VALUE_FONT_SIZE: 9,
} as const

export type MatrixLayoutConfig = typeof MATRIX_LAYOUT

/** Px of air a horizontal column label keeps from its column's edges. */
const COLUMN_LABEL_PAD = 6

/**
 * How cells are shaped:
 * - `square`: rows and columns are the same kind of thing (transition,
 *   correlation, similarity), so a cell is square and the longer axis
 *   letterboxes.
 * - `fit`: rows and columns are different things (participants × stimuli), so
 *   a column is as wide as its name needs to read upright (one line, else two
 *   balanced lines), never narrower than square and never wider than the
 *   free width. The content sets the width, not a fixed aspect.
 */
export type MatrixCellShape = 'square' | 'fit'

/**
 * How the column names are set, the first that fits being used:
 * `horizontal` (one line), `wrapped` (two lines), `rotated` (45 degrees,
 * truncated to the label budget), `compact` (index numbers).
 */
export type MatrixColumnLabelMode = 'horizontal' | 'wrapped' | 'rotated' | 'compact'

/**
 * Input to {@link computeMatrixLayout}. `rowLabels`/`colLabels` are independent
 * axes: a square matrix (transition, correlation, similarity) passes the same
 * array for both; the metric matrix passes participants × stimuli.
 */
export type MatrixLayoutInput = {
  width: number
  height: number
  rowLabels: string[]
  colLabels: string[]
  /** Axis titles; the layout wraps them (≤2 lines) and reserves their height. */
  xAxisTitle: string
  yAxisTitle: string
  /** Formatted range ends; the widest decides whether values fit in a cell. */
  cellValueLabels: string[]
  layoutConfig: MatrixLayoutConfig
  margin?: number
  /** Default `square`. */
  cells?: MatrixCellShape
}

export type MatrixLayout = {
  fontSize: number
  xAxisLabelHeight: number
  yAxisLabelWidth: number
  axisTitleGap: number
  /** Pre-wrapped axis-title lines; the reservation covers exactly these, so the
   *  renderer draws them verbatim instead of re-wrapping. */
  xTitleLines: string[]
  yTitleLines: string[]
  /** The axis titles set in the top-left corner instead (both empty then):
   *  "x →" over "y ↓", or one title with a combined right-and-down arrow when
   *  both axes share it. Empty when the titles sit on their axes. */
  cornerTitles: MatrixCornerTitle[]
  xOffset: number
  yOffset: number
  cellWidth: number
  cellHeight: number
  gridWidth: number
  gridHeight: number
  matrixBottom: number
  rowCount: number
  colCount: number
  /** Px the row / column names may take before they truncate: at least
   *  `minLabelBudget`, grown into whatever room the cells do not need. */
  rowLabelBudget: number
  colLabelBudget: number
  /** Either axis shows indices instead of names. */
  isCompactMode: boolean
  /** Rows show indices (else full names). */
  rowsCompact: boolean
  /** Columns show upright indices (`colLabelMode` is `compact` or ultra-compact). */
  colsCompact: boolean
  colLabelMode: MatrixColumnLabelMode
  /** Horizontal / wrapped modes: each column name's lines, drawn verbatim. */
  colLabelLines: string[][]
  isUltraCompactMode: boolean
  /** Label-skip stride for the row (y) axis in compact / ultra-compact mode. */
  rowThinFactor: number
  /** Label-skip stride for the column (x) axis in compact / ultra-compact mode. */
  colThinFactor: number
  individualLabelMargin: number
  showCellValues: boolean
  showAxisLabels: boolean
  cellValueFontSize: number
}

/**
 * Cells as tiles: a white gutter and softly rounded corners instead of grid
 * lines. The gutter separates neighbours of similar colour without adding ink,
 * and the rounding keeps a dense matrix from reading as a spreadsheet. Both
 * shrink with the cell and vanish below a size where they would eat the data.
 */
export function matrixTileShape(cellWidth: number, cellHeight: number): { gap: number; radius: number } {
  const side = Math.min(cellWidth, cellHeight)
  if (side >= 14) return { gap: 2, radius: Math.min(3, side * 0.1) }
  if (side >= 8) return { gap: 1, radius: 1 }
  return { gap: 0, radius: 0 }
}

/** Width (px) of `text` in the matrix label font. */
const labelWidth = (text: string, fontSize: number) =>
  estimateTextWidth(text, fontSize, FONT_PRIMARY.FAMILY)

/** A full axis label truncated to its budget: the one rule both layout and renderer use. */
export function truncatedAxisLabel(label: string, fontSize: number, maxLabelLength: number): string {
  return truncateTextToPixelWidth(label, maxLabelLength, fontSize, FONT_PRIMARY.FAMILY, '...')
}

/** Widest label as drawn (truncated like the renderer truncates it). */
function estimateMaxLabelWidth(
  labels: string[],
  fontSize: number,
  maxLabelLength: number
): number {
  let max = 0
  for (const label of labels) {
    max = Math.max(max, labelWidth(truncatedAxisLabel(label, fontSize, maxLabelLength), fontSize))
  }
  return max
}


/**
 * `label` split into the two lines whose wider one is narrowest (a balanced
 * break at a space), with that width; a single word stays one line.
 */
function balancedTwoLines(label: string, fontSize: number): { lines: string[]; width: number } {
  const words = label.trim().split(/\s+/)
  let best = { lines: [words.join(' ')], width: labelWidth(words.join(' '), fontSize) }
  for (let k = 1; k < words.length; k++) {
    const lines = [words.slice(0, k).join(' '), words.slice(k).join(' ')]
    const w = Math.max(labelWidth(lines[0], fontSize), labelWidth(lines[1], fontSize))
    if (w < best.width) best = { lines, width: w }
  }
  return best
}

/** Which way a corner title's axis runs: right (columns), down (rows) or both (a shared title). */
export type MatrixCornerArrow = 'right' | 'down' | 'both'

/** One corner title line: the axis title and the arrow naming its direction. */
export interface MatrixCornerTitle {
  text: string
  arrow: MatrixCornerArrow
}

/**
 * Widest corner title block (px, arrow included) the corner takes even where
 * it must widen the row-name column for it: the corner is the preferred home
 * for the axis titles, and only a really long title (about 20 characters)
 * stays on its axis.
 */
const CORNER_MAX_WIDTH = 140

/** Px between a corner title and its arrow. */
export const CORNER_ARROW_GAP = 4

/**
 * Side (px) of the square every corner arrow is drawn in. One size for all
 * three, so the titles right-align on one edge.
 */
export const cornerArrowSize = (fontSize: number) => Math.round(fontSize * 0.75)

/** What one label mode occupies: row-label width, column-label height, and the last column label's reach right of its centre. */
interface AxisLabelExtent {
  rowWidth: number
  colHeight: number
  rightReach: number
}

export function computeMatrixLayout(input: MatrixLayoutInput): MatrixLayout {
  const {
    width,
    height,
    rowLabels,
    colLabels,
    xAxisTitle,
    yAxisTitle,
    cellValueLabels,
    layoutConfig: cfg,
  } = input
  const margin = input.margin ?? 0

  const cells = input.cells ?? 'square'
  const rowCount = rowLabels.length
  const colCount = colLabels.length
  const safeRowCount = Math.max(1, rowCount)
  const safeColCount = Math.max(1, colCount)
  const fontSize = cfg.LABEL_FONT_SIZE
  const lineHeight = axisTitleLineHeight(fontSize)

  // Rotated names: rows right-aligned, columns at −45° from their centre (the
  // band is the rotated extent; the last one leans past the grid's right edge).
  const lastColLabel = colCount ? colLabels[colCount - 1] : ''
  const rowNamesWidth = (budget: number) => estimateMaxLabelWidth(rowLabels, fontSize, budget)
  const rotatedCols = (budget: number) => ({
    colHeight: (estimateMaxLabelWidth(colLabels, fontSize, budget) + fontSize) * SIN_45,
    rightReach: (labelWidth(truncatedAxisLabel(lastColLabel, fontSize, budget), fontSize) + fontSize / 2) * SIN_45,
  })
  // Compact: index labels (the widest is the count; Ø marks a sentinel row),
  // columns upright and centred.
  const compactRowWidth = Math.max(labelWidth(String(rowCount), fontSize), labelWidth('Ø', fontSize))
  const compactCols = { colHeight: fontSize, rightReach: labelWidth(String(colCount), fontSize) / 2 }
  // Upright names (horizontal, wrapped) centre on their column, so the last
  // one reaches half its widest line past the column's centre.
  const uprightCols = (lines: string[][]) => {
    const last = lines[lines.length - 1] ?? []
    return {
      colHeight: Math.max(1, ...lines.map(l => l.length)) * lineHeight,
      rightReach: Math.max(0, ...last.map(l => labelWidth(l, fontSize))) / 2,
    }
  }

  const legendSpace = MATRIX_LEGEND_GAP + getGradientLegendRequiredHeight() + margin

  // Axis space = outer margin + title + title gap + labels + label gap. Title
  // space defaults to one line; the second pass below re-reserves the real
  // (≤2-line) height once the grid extent to wrap to is known.
  const ySpaceFor = (labelW: number, titleW = lineHeight) =>
    margin + titleW + PLOT_AXIS_TITLE_GAP + labelW + PLOT_TICK_LABEL_GAP
  const xSpaceFor = (labelH: number, titleH = lineHeight) =>
    margin + titleH + PLOT_AXIS_TITLE_GAP + labelH + PLOT_TICK_LABEL_GAP

  // One fit rule for every pass: the cell in what the axes, right reach and
  // legend leave. A square cell is the smaller share; a `fit` column keeps that
  // height and widens to `colWidth` (what its name needs), within the free
  // width. Half a cell absorbs the reach, so reserve it whole, then refine by
  // the resulting cell.
  const fit = (labels: AxisLabelExtent, ySpace: number, xSpace: number, colWidth = 0) => {
    const cellFor = (right: number) => {
      const shareW = Math.max(0, (width - ySpace - margin - right) / safeColCount)
      const shareH = Math.max(0, (height - xSpace - legendSpace) / safeRowCount)
      const side = Math.min(shareW, shareH)
      return { w: cells === 'fit' ? clamp(colWidth, side, shareW) : side, h: side }
    }
    const coarse = cellFor(Math.max(PLOT_BORDER_PX, labels.rightReach))
    const right = Math.max(PLOT_BORDER_PX, labels.rightReach - coarse.w / 2)
    return { ...cellFor(right), right }
  }
  const fitWith = (labels: AxisLabelExtent, colWidth = 0) =>
    fit(labels, ySpaceFor(labels.rowWidth), xSpaceFor(labels.colHeight), colWidth)

  // Choose how each axis is labelled: the first option that fits, names before
  // indices, and for columns the ladder horizontal -> wrapped -> rotated ->
  // indices. Row names cost width, column names height, so names are dropped
  // one axis at a time. Upright names must fit their column untruncated;
  // rotated names and row names need the cell to stay at least
  // COMPACT_THRESHOLD.
  // The upright options, each with the column width its names need: one line
  // as written, or two balanced lines.
  const upright = {
    horizontal: {
      lines: colLabels.map(l => [l]),
      need: Math.max(0, ...colLabels.map(l => labelWidth(l, fontSize))) + COLUMN_LABEL_PAD,
    },
    wrapped: (() => {
      const split = colLabels.map(l => balancedTwoLines(l, fontSize))
      return { lines: split.map(b => b.lines), need: Math.max(0, ...split.map(b => b.width)) + COLUMN_LABEL_PAD }
    })(),
  }
  type Choice = {
    rowsCompact: boolean
    colLabelMode: MatrixColumnLabelMode
    colLabelLines: string[][]
    labels: AxisLabelExtent
    /** Column width the names need (`fit` cells widen to it); 0 when none. */
    colWidth: number
  }
  const choose = (): Choice => {
    const base = cfg.minLabelBudget
    for (const rowsCompact of [false, true]) {
      const rowWidth = rowsCompact ? compactRowWidth : rowNamesWidth(base)
      const rowsOk = (c: { h: number }) => rowsCompact || c.h >= cfg.COMPACT_THRESHOLD
      for (const mode of ['horizontal', 'wrapped'] as const) {
        if (colCount === 0) break
        const { lines, need } = upright[mode]
        const labels = { rowWidth, ...uprightCols(lines) }
        const cell = fitWith(labels, need)
        // The names fit when their column can be as wide as they need.
        if (cell.w >= need && rowsOk(cell)) {
          return { rowsCompact, colLabelMode: mode, colLabelLines: lines, labels, colWidth: need }
        }
      }
      const rotated = { rowWidth, ...rotatedCols(base) }
      const cell = fitWith(rotated)
      if (rowsOk(cell) && Math.min(cell.w, cell.h) >= cfg.COMPACT_THRESHOLD) {
        return { rowsCompact, colLabelMode: 'rotated', colLabelLines: [], labels: rotated, colWidth: 0 }
      }
      const compact = { rowWidth, ...compactCols }
      if (rowsCompact || rowsOk(fitWith(compact))) {
        return { rowsCompact, colLabelMode: 'compact', colLabelLines: [], labels: compact, colWidth: 0 }
      }
    }
    return {
      rowsCompact: true,
      colLabelMode: 'compact',
      colLabelLines: [],
      labels: { rowWidth: compactRowWidth, ...compactCols },
      colWidth: 0,
    }
  }
  const choice = choose()
  const { rowsCompact, colLabelMode, colLabelLines, colWidth } = choice
  const colsCompactMode = colLabelMode === 'compact'
  const isCompactMode = rowsCompact || colsCompactMode
  const extentFor = (rowBudget: number, colBudget: number): AxisLabelExtent => ({
    rowWidth: rowsCompact ? compactRowWidth : rowNamesWidth(rowBudget),
    ...(colLabelMode === 'rotated'
      ? rotatedCols(colBudget)
      : { colHeight: choice.labels.colHeight, rightReach: choice.labels.rightReach }),
  })

  // Names truncate only where the room is really needed: each axis's budget
  // grows from the floor toward its widest name for as long as the cells keep
  // their size, so space the cells cannot use goes to the names instead of
  // sitting empty beside truncated ones. Rows first (they cost width), then
  // rotated columns (they cost height). Upright columns never truncate.
  const cellArea = (c: { w: number; h: number }) => c.w * c.h
  const baseCell = cellArea(fitWith(extentFor(cfg.minLabelBudget, cfg.minLabelBudget), colWidth))
  const growBudget = (labelsOf: string[], cellAt: (budget: number) => number): number => {
    let lo: number = cfg.minLabelBudget
    let hi = Math.max(lo, ...labelsOf.map(l => Math.ceil(labelWidth(l, fontSize))))
    if (cellAt(hi) >= baseCell) return hi
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (cellAt(mid) >= baseCell) lo = mid
      else hi = mid
    }
    return lo
  }
  const rowLabelBudget = rowsCompact
    ? cfg.minLabelBudget
    : growBudget(rowLabels, b => cellArea(fitWith(extentFor(b, cfg.minLabelBudget), colWidth)))
  const colLabelBudget = colLabelMode !== 'rotated'
    ? cfg.minLabelBudget
    : growBudget(colLabels, b => cellArea(fitWith(extentFor(rowLabelBudget, b))))
  const labels = extentFor(rowLabelBudget, colLabelBudget)
  const pass1 = fitWith(labels, colWidth)
  const isUltraCompactMode = Math.min(pass1.w, pass1.h) < cfg.minCellSize

  // Axis titles in the corner: the empty top-left corner between the row and
  // the column names reads like a crosstab header ("To AOI →" over "From AOI ↓",
  // or one title when both axes share it), and frees the title band above the
  // grid and the title column left of it, so the cells grow. Preferred
  // whenever both axes show names: the corner widens the row-name column (or
  // deepens the column-name band) for the titles if it must, and only a title
  // block wider than CORNER_MAX_WIDTH, or taller than the room the titles free,
  // stays on its axes.
  const titleBand = lineHeight + PLOT_AXIS_TITLE_GAP
  const corner: MatrixCornerTitle[] =
    xAxisTitle === yAxisTitle
      ? [{ text: xAxisTitle, arrow: 'both' }]
      : [
          { text: xAxisTitle, arrow: 'right' },
          { text: yAxisTitle, arrow: 'down' },
        ]
  const cornerWidth =
    Math.max(0, ...corner.map(t => labelWidth(t.text, fontSize))) + CORNER_ARROW_GAP + cornerArrowSize(fontSize)
  const cornerHeight = corner.length * lineHeight
  const cornerYSpace = margin + Math.max(labels.rowWidth, cornerWidth) + PLOT_TICK_LABEL_GAP
  const cornerXSpace = margin + Math.max(labels.colHeight, cornerHeight) + PLOT_TICK_LABEL_GAP
  const inCorner =
    !rowsCompact &&
    colLabelMode !== 'compact' &&
    !isUltraCompactMode &&
    cornerWidth <= Math.max(labels.rowWidth + titleBand, CORNER_MAX_WIDTH) &&
    cornerHeight <= labels.colHeight + titleBand &&
    // A widened row-name column must leave the upright column names their width.
    fit(labels, cornerYSpace, cornerXSpace, colWidth).w >= colWidth
  const cornerTitles = inCorner ? corner : []

  // Two-pass title reservation (resolveFrameLayout does the same): pass 1 sizes
  // the grid with single-line titles, the titles wrap to that extent, and pass 2
  // reserves their real (≤2-line) height. The wrapped lines are returned for
  // drawMatrixAxisLabels to draw verbatim, so reservation and draw can never
  // disagree on the line count.
  const xTitleLines = inCorner ? [] : wrapAxisTitle(xAxisTitle, Math.max(0, pass1.w * safeColCount), fontSize)
  const yTitleLines = inCorner ? [] : wrapAxisTitle(yAxisTitle, Math.max(0, pass1.h * safeRowCount), fontSize)

  const yAxisSpace = inCorner ? cornerYSpace : ySpaceFor(labels.rowWidth, yTitleLines.length * lineHeight)
  const xAxisSpace = inCorner ? cornerXSpace : xSpaceFor(labels.colHeight, xTitleLines.length * lineHeight)
  const final = fit(labels, yAxisSpace, xAxisSpace, colWidth)

  const availableWidth = width - yAxisSpace - margin - final.right

  // The axis that does not fill letterboxes: the grid centres in the width.
  const floorCell = (v: number) =>
    rowCount === 0 || colCount === 0
      ? cfg.minCellSize
      : Math.floor(isUltraCompactMode ? Math.max(1, v) : Math.max(cfg.minCellSize, v))
  const cellHeight = floorCell(final.h)
  const cellWidth = floorCell(final.w)

  const gridWidth = cellWidth * colCount
  const gridHeight = cellHeight * rowCount
  const xOffset = Math.floor(yAxisSpace + ((availableWidth - gridWidth) >> 1))
  const yOffset = Math.floor(xAxisSpace)

  let rowThinFactor = 1
  let colThinFactor = 1
  let showAxisLabels = true

  // Index labels thin by the axis rule (Extended Wilkinson for the axis length).
  if (isUltraCompactMode || rowsCompact) rowThinFactor = indexStride(rowCount, gridHeight)
  if (isUltraCompactMode || colsCompactMode) colThinFactor = indexStride(colCount, gridWidth, 'horizontal')
  if (isCompactMode && !isUltraCompactMode && Math.min(cellWidth, cellHeight) < 5) showAxisLabels = false

  // Cell values show at the largest size whose widest formatted value fits the
  // cell with `pad` to spare; never in ultra-compact.
  // Measured against the TILE, not the cell: the gutter is no room for text.
  const { gap } = matrixTileShape(cellWidth, cellHeight)
  const tileW = cellWidth - gap
  const tileH = cellHeight - gap
  const valueFits = (size: number, pad: number) => {
    let widest = 0
    for (const v of cellValueLabels) widest = Math.max(widest, labelWidth(v, size))
    return tileW >= widest + pad && tileH >= size + pad - 2
  }
  const defaultCellFontSize = cfg.CELL_VALUE_FONT_SIZE
  const reducedCellFontSize = defaultCellFontSize - 2
  let activeCellValueFontSize: number = defaultCellFontSize
  let showCellValues = false
  if (!isUltraCompactMode) {
    if (valueFits(defaultCellFontSize, 6)) {
      showCellValues = true
    } else if (valueFits(reducedCellFontSize, 4)) {
      showCellValues = true
      activeCellValueFontSize = reducedCellFontSize
    }
  }

  return {
    fontSize,
    xAxisLabelHeight: labels.colHeight,
    yAxisLabelWidth: labels.rowWidth,
    axisTitleGap: PLOT_AXIS_TITLE_GAP,
    xTitleLines,
    yTitleLines,
    cornerTitles,
    xOffset,
    yOffset,
    cellWidth,
    cellHeight,
    gridWidth,
    gridHeight,
    matrixBottom: yOffset + gridHeight,
    rowCount,
    colCount,
    rowLabelBudget,
    colLabelBudget,
    isCompactMode,
    rowsCompact: rowsCompact || isUltraCompactMode,
    colsCompact: colsCompactMode || isUltraCompactMode,
    colLabelMode: isUltraCompactMode ? 'compact' : colLabelMode,
    colLabelLines: isUltraCompactMode ? [] : colLabelLines,
    isUltraCompactMode,
    rowThinFactor,
    colThinFactor,
    individualLabelMargin: PLOT_TICK_LABEL_GAP,
    showCellValues,
    showAxisLabels,
    cellValueFontSize: activeCellValueFontSize,
  }
}
