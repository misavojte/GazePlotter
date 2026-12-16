// The matrix kit on the plot engine: Transition Matrix, Metric Matrix, Metric Correlation (heatmap
// and SPLOM) and the matrix form of Scanpath Similarity.
//
//   CELLS    one grid field over the cells. Its values are each cell's position on the colour
//            scale, computed in float64 by the app's own rule (getColorForValue), so the classes
//            below range, above range and undefined fall into the ramp's below, above and missing
//            entries. An undefined cell has no ink, so it never reads as a zero (the ramp's floor);
//            a masked diagonal is a hole the same way.
//   values   one label per cell, whole or absent: decide picks the larger of two sizes whose
//            widest value fits the cell at its stepped size, or none.
//   names    the chrome's names axes: rows at the left, columns on top standing on CELLS, each
//            with its axis title, every k-th name where they cannot all stand.
//   legend   the chrome's gradient bar under the grid; the SPLOM has its title alone.
//
// Highlights dim cell pairs (a cell whose row and column are both off the highlight), which no
// palette entry can say for one cell, so the overlay draws the dimmed cells and their muted values
// from the state; the main scene never changes for a highlight. The names dim by the tint.
import { getContrastTextColor } from '$lib/color/contrast'
import { UI_COLORS } from '$lib/color/palettes'
import { getColorForValue, type ColorRamp } from '$lib/color/scale'
import type { HighlightRef } from '$lib/data/highlightRef'
import { CORRELATION_NEGATIVE_TEXT_COLOR, CORRELATION_POSITIVE_TEXT_COLOR } from '$lib/plots/metric-correlation/const'
import { cannotFitPlaceholder, type PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { toFixedMinus } from '$lib/shared/format'
import type { Typesetter } from '$lib/render/font'
import type { DecideFrame, Decision, HitProbe } from '$lib/render/kit'
import { BOX_LIMIT, BOX_STRIDE, FADE_CHANNELS, NONE8, PLACE_CHANNELS, ROLE, type SceneBuilder } from '$lib/render/scene'
import { BARE_FRAME, BOX, boxValue, cannotFit, declareFrame, FADE, fitFrame, frameBoxes, KIT_BOX, placeFrame, STAGE_STEP, type FrameLayout } from '$lib/render/chrome/frame'
import { hitChrome, unitIn, type ChromeTarget, type PlotHit, type PlotState, type TooltipRow } from '$lib/render/chrome/hover'
import { decideColorbar, emitColorbar, emitHeatRamp, heatPosition, heatScale, type ColorbarSpec, type HeatScale } from '$lib/render/chrome/legend'
import { alignLeft, decideNames, emitNames, namesBand, namesReserve, type NamesDecision, type NamesSpec } from '$lib/render/chrome/names'
import { defineSceneKit, fitGuard, refuse, type Refusal, type SceneDecision } from '$lib/render/chrome/placeholder'
import { dimExcept, drawnHighlights } from '$lib/render/chrome/tint'
import { capHeight, chromeInks, cssRgba, emitChromeColors, FACE, INK } from '$lib/render/chrome/tokens'
import { splomRanges, type SplomCells } from './sceneSplom'

/**
 * Every square-matrix plot's input. Per-plot semantics arrive as data: the colour mapping is
 * declarative (scale, range, out-of-range colours) so a screen recipe can override
 * `colorValueRange`; only value formatting and tooltip rows are functions.
 */
export interface MatrixInput {
  /** Flat row-major values (rows by columns); non-finite marks an undefined cell. */
  readonly matrix: ArrayLike<number>
  /** Shorthand for a square matrix: both `rowLabels` and `colLabels`. */
  readonly labels?: readonly string[]
  readonly rowLabels?: readonly string[]
  readonly colLabels?: readonly string[]
  /**
   * Participant id per row or column, where that axis is participants. A matrix whose axes are
   * AOIs or metrics passes neither and takes no part in the PLOT CURSOR's participant channel.
   */
  readonly rowParticipantIds?: readonly number[]
  readonly colParticipantIds?: readonly number[]
  /**
   * A square matrix's highlight per label. Set, the names toggle highlights like legend items, and
   * cells whose row and column are both off the highlight turn a flat grey.
   */
  readonly labelIds?: readonly HighlightRef[]
  readonly xAxisTitle: string
  readonly yAxisTitle: string
  readonly colorRamp: ColorRamp
  /** [min, max]; max 0 = auto: the data's exact max, so the darkest colour is a cell's value. */
  readonly colorValueRange?: readonly [number, number]
  /**
   * The metric's upper bound (a [0, 1] score: 1). Auto then means this bound, not the data max, so
   * a colour means the same value in every stimulus and study; nothing can exceed it.
   */
  readonly boundedMax?: number
  /** Below-range cells take this colour instead of clamping to the scale. */
  readonly belowMinColor?: string
  /** Cells above an explicit range max take this colour instead of clamping. */
  readonly aboveMaxColor?: string
  readonly showBelowMinLabels?: boolean
  readonly showAboveMaxLabels?: boolean
  readonly formatCellValue?: (value: number) => string
  /** Leave exact zeros unlabelled: in a sparse count matrix the eye goes to the non-empty cells. */
  readonly hideZeroValues?: boolean
  /** Blank the main diagonal (self-pairs) and keep it out of the auto colour max. */
  readonly maskDiagonal?: boolean
  /** null hides the colour bar. */
  readonly legendTitle?: string | null
  /** The legend title alone, as a caption (the SPLOM, whose tint only echoes printed values). */
  readonly legendTitleOnly?: boolean
  /**
   * `square`: rows and columns are the same kind of thing, cells are square. `fit`: they differ
   * (participants by stimuli), a cell is as many times wider than high as there are more rows than
   * columns, up to FIT_ELONGATION, so a long thin matrix stands closer to a square.
   */
  readonly cells?: 'square' | 'fit'
  /** Data-level placeholder; null draws the matrix. */
  readonly placeholder?: PlotPlaceholderContent | null
  /** Fix-it steps of the too-small placeholder. */
  readonly fitSteps?: readonly string[]
  /**
   * The cell under which the cells cannot be read, content px: the plot then says so. Without it
   * the cells are a colour field, read as a pattern at any size; the frame gives way to the data
   * while cells are under MIN_LABELLED_CELL.
   */
  readonly minLegibleCellSize?: number
  readonly getCellTooltip: (row: number, col: number) => readonly TooltipRow[]
  /** The SPLOM's cells: discs below the diagonal, coefficients above it, units on it. */
  readonly splom?: SplomCells | null
}

/** The cell under which the SPLOM cannot be read: it needs room for a scatter and a coefficient. */
export const MIN_LEGIBLE_SPLOM_CELL = 12

/** A cell, or the chrome: a name (axis 0 rows, 1 columns), an out-of-range cap of the colour bar. */
export type MatrixTarget = { readonly kind: 'cell'; readonly row: number; readonly col: number } | ChromeTarget

/** The host's state: the hovered target, the highlights and the PLOT CURSOR. */
export type MatrixState = PlotState<MatrixTarget>

/** What place needs: the frame. CELLS is DATA, which the frame holds at the grid's aspect. */
type MatrixLayout = SceneDecision

export interface MatrixDecision extends MatrixLayout {
  /** Text size of the value labels at this size, content px; 0 for none. */
  readonly valueSize: number
  /** Width of the sheet's gaps between cells at this size, content px; 0 for none. */
  readonly gutter: number
  /** SPLOM: whether the coefficients stand, and per diagonal width class whether its units do (bits). */
  readonly coefficients: boolean
  readonly units: number
  readonly rowNames: NamesDecision
  readonly colNames: NamesDecision
}

/** The box of the cells. */
export const CELLS = KIT_BOX

/** Diagonal texts of the SPLOM fall in this many width classes, each shown or not on its own. */
const UNIT_CLASSES = 4
/**
 * How far a square matrix's cells part from square, a factor (frame's stretch): a wide plot widens
 * them, a tall one heightens them, so the matrix fills its room and a column's name has the width.
 */
const STRETCH = 2

/** The most a `fit` cell is wider than high. */
const FIT_ELONGATION = 4

/** Fade channels of the names axes: rows at the left, columns on top. */
export const FADE_ROWS = FADE.Y
export const FADE_COLS = FADE.X

/** The cell the frame's bands give way for, content px: names stand while each cell keeps this. */
const MIN_LABELLED_CELL = 5
/**
 * Value text: the sizes a cell's value may take, largest first, each with the room it keeps across
 * and along the cell. The largest is the names' size: a value never outranks the names.
 */
const VALUE_SIZES: readonly (readonly [size: number, pad: number])[] = [[12, 10], [10, 6]]
/**
 * The most a cell grows, as a share of the plot's width across and of its height along: a matrix of a
 * few cells stands as a block of readable cells with margins round it, never slabs of colour that
 * carry no more than their value. Wider than tall, as the names over its columns are.
 */
const CELL_WIDE = 0.3
const CELL_TALL = 0.25
/**
 * The sheet's gaps between cells, content px, by the least side of the cells the plot holds without
 * names (which only grows with the plot, so a gap never goes as names come): none under GUTTER_FROM,
 * one from it, two from GUTTER_WIDE. They part the cells, so a zero (the scale's floor) reads as a
 * cell and a missing value (no ink) as a hole.
 */
const GUTTER_FROM = 20
const GUTTER_WIDE = 64
/** SPLOM marks: dot radius and alpha, the cell's inner pad, text sizes. */
const DOT_R = 1.8
const DOT_ALPHA = 0.65
const SPLOM_PAD = 0.08
const R_SIZE = 12
const UNIT_SIZE = 11
const SPLOM_TEXT_PAD = 4
/** The mark of an undefined coefficient: a long dash. */
const NO_VALUE = String.fromCharCode(0x2014)

// ---------------------------------------------------------------------------------------------
// Input, once per input object
// ---------------------------------------------------------------------------------------------

interface SplomPrepared {
  readonly cells: SplomCells
  /** Per metric: low end and span. */
  readonly ranges: Float64Array
  readonly rTexts: readonly string[]
  /** Per cell: 0 secondary, 1 positive, 2 negative ink. */
  readonly rInk: Uint8Array
}

interface Prepared {
  readonly rowNames: NamesSpec
  readonly colNames: NamesSpec
  readonly placeholder: PlotPlaceholderContent | null
  /** The too-small placeholder, null for a colour field drawn at any size. */
  readonly fit: PlotPlaceholderContent | null
  readonly minCell: number
  /** Position of each cell on the ramp: 0 to 1, -1 below, 2 above, NaN undefined or masked. */
  readonly t: Float32Array
  readonly masked: boolean
  readonly heat: HeatScale
  /** Cells that print their value: flat index, text, value, and 1 for white ink on a dark cell. */
  readonly valueCells: Uint32Array
  readonly valueTexts: readonly string[]
  readonly valueValues: Float64Array
  readonly valueWhite: Uint8Array
  /** The colour bar, or its title alone (no stops) for the SPLOM. */
  readonly colorbar: ColorbarSpec | null
  readonly splom: SplomPrepared | null
}

const preparedCache = new WeakMap<object, Prepared>()

const defaultFormat = (v: number) => toFixedMinus(v, 2)



function prepare(input: MatrixInput): Prepared {
  const known = preparedCache.get(input)
  if (known) return known
  const rows = input.rowLabels ?? input.labels ?? []
  const cols = input.colLabels ?? input.labels ?? []
  const R = rows.length
  const C = cols.length
  const matrix = input.matrix
  const ramp = input.colorRamp
  const [min, rangeMax] = input.colorValueRange ?? [0, 0]
  const masked = input.maskDiagonal ?? false
  const isMasked = (r: number, c: number) => masked && r === c

  // The effective max: the range's, the metric's bound, or the data's exact max.
  let max = rangeMax
  if (max === 0 && input.boundedMax !== undefined) {
    max = input.boundedMax
  } else if (max === 0) {
    for (let i = 0; i < matrix.length; i++) {
      if (C > 0 && isMasked(Math.floor(i / C), i % C)) continue
      if (matrix[i] > max) max = matrix[i]
    }
  }

  const title = input.legendTitle ?? null
  const titleOnly = input.legendTitleOnly ?? false
  const heat = heatScale(ramp, title ?? '', min, rangeMax, max, input.belowMinColor, input.aboveMaxColor)
  const belowCss = heat.below === null ? undefined : input.belowMinColor
  const aboveCss = heat.above === null ? undefined : input.aboveMaxColor
  const showBelow = input.showBelowMinLabels ?? false
  const showAbove = input.showAboveMaxLabels ?? false
  const format = input.formatCellValue ?? defaultFormat
  const t = new Float32Array(R * C)
  const valueIndex: number[] = []
  const valueTexts: string[] = []
  const valueValues: number[] = []
  const valueWhite: number[] = []
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      const i = r * C + c
      const v = matrix[i] ?? 0
      if (isMasked(r, c) || !Number.isFinite(v)) {
        t[i] = NaN
        continue
      }
      const below = belowCss !== undefined && v < min
      const above = aboveCss !== undefined && v > max
      let color: string
      if (below && belowCss !== undefined) {
        t[i] = -1
        color = belowCss
      } else if (above && aboveCss !== undefined) {
        t[i] = 2
        color = aboveCss
      } else {
        // getColorForValue's position: a zero max takes the first colour, values clamp.
        t[i] = heatPosition(heat, max === 0 || max === min ? 0 : Math.min(1, Math.max(0, (v - min) / (max - min))))
        color = getColorForValue(v, min, max, ramp)
      }
      const show = !(v === 0 && input.hideZeroValues) && (below ? showBelow : above ? showAbove : true)
      // The SPLOM prints its coefficients and units instead of the values.
      if (!show || input.splom) continue
      valueIndex.push(i)
      valueTexts.push(format(v))
      valueValues.push(v)
      valueWhite.push(getContrastTextColor(color) === '#FFFFFF' ? 1 : 0)
    }
  }

  // The SPLOM's title stands alone: the bar's band holds its line only.
  const colorbar = title === null ? null : titleOnly ? { ...heat.colorbar, stops: new Float32Array(0) } : heat.colorbar

  let splom: SplomPrepared | null = null
  if (input.splom) {
    const rTexts: string[] = []
    const rInk = new Uint8Array(R * C)
    for (let i = 0; i < R * C; i++) {
      const r = matrix[i]
      rTexts.push(Number.isFinite(r) ? format(r) : NO_VALUE)
      rInk[i] = !Number.isFinite(r) || Math.abs(r) < 0.5 ? 0 : r > 0 ? 1 : 2
    }
    splom = { cells: input.splom, ranges: splomRanges(input.splom, R), rTexts, rInk }
  }

  const result: Prepared = {
    rowNames: { side: 'left', labels: rows, centers: null, box: CELLS, title: input.yAxisTitle, face: FACE.REGULAR },
    colNames: { side: 'top', labels: cols, centers: null, box: CELLS, title: input.xAxisTitle, face: FACE.REGULAR },
    placeholder: input.placeholder ? input.placeholder : null,
    fit: input.minLegibleCellSize === undefined ? null : cannotFitPlaceholder('size', [...(input.fitSteps ?? [])]),
    minCell: input.minLegibleCellSize ?? MIN_LABELLED_CELL,
    t,
    masked,
    heat,
    valueCells: Uint32Array.from(valueIndex),
    valueTexts,
    valueValues: Float64Array.from(valueValues),
    valueWhite: Uint8Array.from(valueWhite),
    colorbar,
    splom,
  }
  preparedCache.set(input, result)
  return result
}

interface Measured {
  readonly text: Typesetter
  readonly valueEm: number
  readonly rText: number
  readonly unitText: Float64Array
  /** Per diagonal cell: its width class. */
  readonly unitClass: Uint8Array
}

const measuredCache = new WeakMap<object, Measured>()

function widest(text: Typesetter, labels: readonly string[], face: number, size: number): number {
  let w = 0
  for (const label of labels) w = Math.max(w, text.measure(label, face) * size)
  return w
}

function measure(input: MatrixInput, prep: Prepared, text: Typesetter): Measured {
  const known = measuredCache.get(input)
  if (known && known.text === text) return known
  const unitText = new Float64Array(UNIT_CLASSES)
  const unitClass = new Uint8Array(prep.rowNames.labels.length)
  let rText = 0
  if (prep.splom) {
    rText = widest(text, prep.splom.rTexts, FACE.SEMIBOLD, R_SIZE)
    // Classes by width rank, so one long unit does not hide every short one.
    const units = prep.splom.cells.units
    const widths = units.map(u => text.measure(u, FACE.REGULAR) * UNIT_SIZE)
    const order = widths.map((_, i) => i).sort((a, b) => widths[a] - widths[b])
    order.forEach((i, rank) => {
      const k = Math.min(UNIT_CLASSES - 1, Math.floor((rank * UNIT_CLASSES) / order.length))
      if (i < unitClass.length) unitClass[i] = k
      unitText[k] = Math.max(unitText[k], widths[i])
    })
  }
  const result: Measured = { text, valueEm: widest(text, prep.valueTexts, FACE.REGULAR, 1), rText, unitText, unitClass }
  measuredCache.set(input, result)
  return result
}

// ---------------------------------------------------------------------------------------------
// The kit
// ---------------------------------------------------------------------------------------------

/** Writes the frame and CELLS, which is DATA: the frame holds DATA at the grid's aspect, centred with its bands. */
function placeMatrix(d: MatrixLayout, width: number, height: number, cs: number, boxes: Float32Array, channels: Float32Array): void {
  placeFrame(d, width, height, cs, boxes, channels)
  const o = BOX.DATA * BOX_STRIDE
  const b = CELLS * BOX_STRIDE
  boxes[b] = boxes[o]
  boxes[b + 1] = boxes[o + 1]
  boxes[b + 2] = boxes[o + 2]
  boxes[b + 3] = boxes[o + 3]
  alignLeft(boxes, CELLS, cs)
}

/** Width over height of a cell: 1 for square cells, else as many times wider as there are more rows than columns, within FIT_ELONGATION. */
function cellAspect(square: boolean, R: number, C: number): number {
  return square ? 1 : Math.min(Math.max(R / C, 1), FIT_ELONGATION)
}

function decideMatrix(input: MatrixInput, frame: DecideFrame): MatrixDecision | Refusal {
  const prep = prepare(input)
  const R = prep.rowNames.labels.length
  const C = prep.colNames.labels.length
  if (prep.placeholder !== null) return refuse(prep.placeholder)
  if (R === 0 || C === 0) return refuse(null)
  const m = measure(input, prep, frame.text)
  const fades = new Float32Array(FADE_CHANNELS)
  const square = (input.cells ?? 'square') === 'square'
  const columns = namesBand(prep.colNames, frame.text, Infinity)
  const layout: FrameLayout = {
    ...BARE_FRAME,
    left: namesReserve(prep.rowNames, frame.text),
    rows: namesBand(prep.rowNames, frame.text, Infinity),
    top: namesReserve(prep.colNames, frame.text),
    spillRight: columns.spill,
    columns,
    aspect: (C * cellAspect(square, R, C)) / R,
    colorbar: prep.colorbar === null ? null : decideColorbar(prep.colorbar, frame.text),
    titles: { ...BARE_FRAME.titles, colorbar: prep.colorbar?.title ?? '' },
    minDataWidth: prep.minCell * C,
    minDataHeight: prep.minCell * R,
    maxDataWidth: CELL_WIDE * C,
    maxDataHeight: CELL_TALL * R,
    stretchWide: square ? STRETCH : 1,
    stretchTall: square ? STRETCH : 1,
  }

  // The cells at the frame that stands at this size.
  const fitted = fitFrame(layout, frame.width, frame.height)
  const boxes = frameBoxes(layout, frame.width, frame.height)
  const cw = boxValue(boxes, BOX.DATA, 2) / C
  const ch = boxValue(boxes, BOX.DATA, 3) / R
  // Each axis names every k-th item its own pitch holds: strides nest, so the finer one names every item the coarser does.
  const rowNames = decideNames(prep.rowNames, ch * R, frame.text, fades, FADE_ROWS, fitted.rows)
  const colNames = decideNames(prep.colNames, cw * C, frame.text, fades, FADE_COLS, fitted.columns)
  const fit = prep.fit
  if (fit !== null) fitGuard(fades, frame, fit, (w, h) => cannotFit(frameBoxes(layout, w, h), BOX.DATA, prep.minCell * C, prep.minCell * R))

  // Texts in the cells, whole or absent, only under names on both axes (a value means nothing
  // without its pair), and a stage after them (both stand at a plot STAGE_STEP smaller), so the
  // names and the values never make one morph: the exact cell of this decision is at least the stepped one.
  const size = VALUE_SIZES.find(([sz, pad]) => cw >= m.valueEm * sz + pad && ch >= 1.5 * sz)
  const before = fitFrame(layout, frame.width / STAGE_STEP, frame.height / STAGE_STEP)
  const named = rowNames.stride > 0 && colNames.stride > 0 && (before.rows?.cut ?? 0) > 0 && (before.columns?.cut ?? 0) > 0
  const valueSize = prep.valueCells.length === 0 || size === undefined || !named ? 0 : size[0]
  const cell = Math.min(cw, ch)
  const bare = frameBoxes({ ...layout, rows: null, columns: null, colorbar: null, left: 0, top: 0, bottom: 0, spillRight: 0 }, frame.width, frame.height)
  const sheet = Math.min(boxValue(bare, BOX.DATA, 2) / C, boxValue(bare, BOX.DATA, 3) / R)
  const gutter = sheet >= GUTTER_WIDE ? 2 : sheet >= GUTTER_FROM ? 1 : 0
  const coefficients = prep.splom !== null && cell >= m.rText + SPLOM_TEXT_PAD
  let units = 0
  if (prep.splom !== null) for (let k = 0; k < UNIT_CLASSES; k++) if (cell >= m.unitText[k] + SPLOM_TEXT_PAD) units |= 1 << k
  const emitKey = `${valueSize}|${gutter}|${coefficients ? 'r' : ''}${units}|${rowNames.key}|${colNames.key}`
  return { emitKey, fades, frame: layout, fit, valueSize, gutter, coefficients, units, rowNames, colNames }
}

function emitMatrix(input: MatrixInput, d: MatrixDecision, b: SceneBuilder): void {
  const prep = prepare(input)
  const inks = emitChromeColors(b, { names: [prep.rowNames, prep.colNames] })
  const R = prep.rowNames.labels.length
  const C = prep.colNames.labels.length
  // The kit's colours: the ramp's stops and its three special entries, value inks.
  const missing = b.color(0, 0, 0, 0)
  const black = b.color(0x26 / 255, 0x26 / 255, 0x26 / 255, 1)
  const white = b.color(1, 1, 1, 1)
  declareFrame(b)
  b.box(CELLS, ROLE.DATA)

  const ramp = emitHeatRamp(b, prep.heat, 0, 1, missing)
  b.begin(ROLE.DATA)
  b.gridMark(CELLS, 0, 0, 1, 1, 0, 0, 0, 0, b.grid(prep.t, C, R, ramp))
  if (d.gutter > 0) {
    for (let c = 1; c < C; c++) b.line(CELLS, c / C, 0, c / C, 1, 0, 0, 0, 0, d.gutter, INK.SHEET)
    for (let r = 1; r < R; r++) b.line(CELLS, 0, r / R, 1, r / R, 0, 0, 0, 0, d.gutter, INK.SHEET)
  }
  if (prep.splom) {
    emitSplom(b, prep.splom, measure(input, prep, b.text), d, R, C)
  } else if (d.valueSize > 0) {
    emitValues(b, prep, (_, k) => (prep.valueWhite[k] === 1 ? white : black), d.valueSize, true)
  }
  b.plain()
  b.end()

  emitNames(b, prep.rowNames, d.rowNames, inks.names[0], FADE_ROWS)
  emitNames(b, prep.colNames, d.colNames, inks.names[1], FADE_COLS)
  if (prep.colorbar !== null && d.frame.colorbar !== null) emitColorbar(b, prep.colorbar, d.frame.colorbar)
}

/**
 * The value labels at one size, each value's ink from `ink` (cell, value index), skipping cells
 * for which it gives -1. With `semantic` each value is a semantic entry.
 */
function emitValues(b: SceneBuilder, prep: Prepared, ink: (cell: number, k: number) => number, size: number, semantic: boolean): void {
  const R = prep.rowNames.labels.length
  const C = prep.colNames.labels.length
  const half = (capHeight(b.text, FACE.REGULAR) * size) / 2
  for (let k = 0; k < prep.valueCells.length; k++) {
    const i = prep.valueCells[k]
    const color = ink(i, k)
    if (color < 0) continue
    const r = Math.floor(i / C)
    const c = i - r * C
    if (semantic) b.begin(ROLE.ANNOTATION, i + 1, prep.valueValues[k])
    b.label(prep.valueTexts[k], FACE.REGULAR, size, CELLS, (c + 0.5) / C, (r + 0.5) / R, 0, half, color, 0.5)
    if (semantic) b.end()
  }
}

/** Where participant p's pair sits in a lower-triangle cell: unit position and offset, so the disc stays inside the cell's inner square. */
function splomPoint(s: SplomPrepared, r: number, c: number, p: number, R: number, C: number, out: Float64Array): boolean {
  const P = s.cells.participantCount
  const x = s.cells.values[c * P + p]
  const y = s.cells.values[r * P + p]
  if (Number.isNaN(x) || Number.isNaN(y)) return false
  const fx = (x - s.ranges[c * 2]) / s.ranges[c * 2 + 1]
  const fy = (y - s.ranges[r * 2]) / s.ranges[r * 2 + 1]
  const inner = 1 - 2 * SPLOM_PAD
  out[0] = (c + SPLOM_PAD + inner * fx) / C
  out[1] = (r + SPLOM_PAD + inner * (1 - fy)) / R
  out[2] = DOT_R * (1 - 2 * fx)
  out[3] = DOT_R * (2 * fy - 1)
  return true
}

/** Unit on the diagonal, coefficient above it, one disc per complete pair below it. */
function emitSplom(b: SceneBuilder, s: SplomPrepared, m: Measured, d: MatrixDecision, R: number, C: number): void {
  const dot = b.colors(cssRgba(UI_COLORS.INK, DOT_ALPHA))
  const positive = b.colors(cssRgba(CORRELATION_POSITIVE_TEXT_COLOR))
  const negative = b.colors(cssRgba(CORRELATION_NEGATIVE_TEXT_COLOR))
  const rCap = (capHeight(b.text, FACE.SEMIBOLD) * R_SIZE) / 2
  const unitCap = (capHeight(b.text, FACE.REGULAR) * UNIT_SIZE) / 2
  const at = new Float64Array(4)
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      const cx = (c + 0.5) / C
      const cy = (r + 0.5) / R
      if (r === c) {
        if (d.units & (1 << m.unitClass[r])) b.label(s.cells.units[r] ?? '', FACE.REGULAR, UNIT_SIZE, CELLS, cx, cy, 0, unitCap, INK.NAME, 0.5)
      } else if (r < c) {
        const ink = s.rInk[r * C + c]
        if (d.coefficients) b.label(s.rTexts[r * C + c], FACE.SEMIBOLD, R_SIZE, CELLS, cx, cy, 0, rCap, ink === 1 ? positive : ink === 2 ? negative : INK.SCALE, 0.5)
      } else {
        for (let p = 0; p < s.cells.participantCount; p++) {
          if (splomPoint(s, r, c, p, R, C, at)) b.disc(CELLS, at[0], at[1], at[2], at[3], DOT_R, dot)
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Tint, overlay, hit
// ---------------------------------------------------------------------------------------------

/** The highlights of labels this matrix draws: only they dim anything. */
function drawn(input: MatrixInput, highlights: readonly number[]): number[] {
  const ids: readonly number[] | undefined = input.labelIds
  return ids ? drawnHighlights(highlights, h => ids.includes(h)) : []
}

/** Per label, whether it is highlighted; empty when nothing this matrix draws is (then nothing dims). */
function litOf(input: MatrixInput, highlights: readonly number[]): Uint8Array {
  const shown = drawn(input, highlights)
  const ids = input.labelIds
  return ids && shown.length > 0 ? Uint8Array.from(ids, id => (shown.includes(id) ? 1 : 0)) : new Uint8Array(0)
}

/** The names off the highlight dim, as every legend's items do. */
function tintMatrix(input: MatrixInput, d: MatrixDecision, state: MatrixState, palette: Float32Array): void {
  const ids = input.labelIds
  const shown = drawn(input, state.highlights)
  if (!ids || shown.length === 0) return
  const prep = prepare(input)
  const inks = chromeInks({ names: [prep.rowNames, prep.colNames] })
  dimExcept(palette, inks.names[0], ids, shown)
  dimExcept(palette, inks.names[1], ids, shown)
}

/** The dimmed cells of the last highlight, kept by reference so a hover reuses the block. */
let dimCache: { input: MatrixInput; key: string; values: Float32Array } | null = null

function dimValues(input: MatrixInput, prep: Prepared, lit: Uint8Array): Float32Array {
  const key = lit.join('')
  if (dimCache && dimCache.input === input && dimCache.key === key) return dimCache.values
  const R = prep.rowNames.labels.length
  const C = prep.colNames.labels.length
  const values = new Float32Array(R * C)
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) values[r * C + c] = prep.masked && r === c ? NaN : !lit[r] && !lit[c] ? 1 : 0
  }
  dimCache = { input, key, values }
  return values
}

/** 1 at the positions whose participant the cursor holds. */
function cursorPositions(ids: readonly number[] | undefined, participants: readonly number[], count: number): Uint8Array {
  const out = new Uint8Array(count)
  if (!ids) return out
  for (let i = 0; i < ids.length && i < count; i++) if (participants.includes(ids[i])) out[i] = 1
  return out
}

function overlayMatrix(input: MatrixInput, d: MatrixDecision, state: MatrixState, b: SceneBuilder): void {
  emitChromeColors(b)
  declareFrame(b)
  b.box(CELLS, ROLE.DATA)
  const prep = prepare(input)
  const R = prep.rowNames.labels.length
  const C = prep.colNames.labels.length

  // Highlights: cells off every highlighted row and column turn a flat grey, their values muted.
  const lit = litOf(input, state.highlights)
  if (lit.length > 0) {
    const clear = b.colors(cssRgba(UI_COLORS.SURFACE_SUBTLE, 0))
    b.colors(cssRgba(UI_COLORS.SURFACE_SUBTLE))
    const ramp = b.ramp(clear, 2, 0, 1)
    b.gridMark(CELLS, 0, 0, 1, 1, 0, 0, 0, 0, b.grid(dimValues(input, prep, lit), C, R, ramp))
    if (d.valueSize > 0) {
      const muted = (i: number) => {
        const r = Math.floor(i / C)
        return lit[r] || lit[i - r * C] ? -1 : INK.MUTED_MARK
      }
      emitValues(b, prep, muted, d.valueSize, false)
    }
  }

  // The hovered cell's row and column and the cursor's participants, as one tint without
  // overlaps: rows whole, columns cut where a marked row crosses them.
  const participants = state.cursor.participants
  const rows = cursorPositions(input.rowParticipantIds, participants, R)
  const cols = cursorPositions(input.colParticipantIds, participants, C)
  const hover = state.hover
  if (hover !== null && hover.kind === 'cell' && hover.row >= 0 && hover.row < R && hover.col >= 0 && hover.col < C) {
    rows[hover.row] = 1
    cols[hover.col] = 1
  }
  for (let r = 0; r < R; r++) if (rows[r]) b.rect(CELLS, 0, r / R, 1, (r + 1) / R, 0, 0, 0, 0, INK.CURSOR_STRIP)
  for (let c = 0; c < C; c++) {
    if (!cols[c]) continue
    let from = 0
    for (let r = 0; r <= R; r++) {
      if (r < R && !rows[r]) continue
      if (r > from) b.rect(CELLS, c / C, from / R, (c + 1) / C, r / R, 0, 0, 0, 0, INK.CURSOR_STRIP)
      from = r + 1
    }
  }

  // The SPLOM rings the cursor's participants in every lower-triangle cell with a complete pair.
  const s = prep.splom
  if (s && participants.length > 0) {
    const marked = cursorPositions(s.cells.participantIds, participants, s.cells.participantCount)
    const at = new Float64Array(4)
    for (let r = 1; r < R; r++) {
      for (let c = 0; c < r; c++) {
        for (let p = 0; p < s.cells.participantCount; p++) {
          if (!marked[p] || !splomPoint(s, r, c, p, R, C, at)) continue
          b.disc(CELLS, at[0], at[1], at[2], at[3], DOT_R + 2, INK.CURSOR_STRIP)
          b.disc(CELLS, at[0], at[1], at[2], at[3], DOT_R + 2, INK.CURSOR, 1)
        }
      }
    }
  }
}

/** Everyone a cell designates: its row participant, its column participant or both, deduped and sorted. */
export function matrixCellParticipants(input: MatrixInput, row: number, col: number): number[] {
  const ids: number[] = []
  const r = input.rowParticipantIds?.[row]
  const c = input.colParticipantIds?.[col]
  if (r !== undefined) ids.push(r)
  if (c !== undefined && c !== r) ids.push(c)
  return ids.sort((a, b) => a - b)
}

/**
 * A name (with labelIds a click toggles its highlight), an out-of-range cap of the colour bar, or
 * a cell with the definition's tooltip, pointing at the cell's lower right corner. A cell whose
 * row or column is a participant puts them on the PLOT CURSOR.
 */
function hitMatrix(input: MatrixInput, d: MatrixDecision, probe: HitProbe): PlotHit<MatrixTarget> | null {
  const prep = prepare(input)
  const R = prep.rowNames.labels.length
  const C = prep.colNames.labels.length
  const ids = input.labelIds
  const chrome = hitChrome(probe, {
    names: [
      { spec: prep.rowNames, decision: d.rowNames, refs: ids },
      { spec: prep.colNames, decision: d.colNames, refs: ids },
    ],
    colorbar: d.frame.colorbar,
  })
  if (chrome !== null) return chrome

  const unit = unitIn(probe, CELLS)
  if (unit === null || unit.x === 1 || unit.y === 1) return null
  const row = Math.min(Math.floor(unit.y * R), R - 1)
  const col = Math.min(Math.floor(unit.x * C), C - 1)
  const o = CELLS * BOX_STRIDE
  const boxes = probe.placement.boxes
  const participants = matrixCellParticipants(input, row, col)
  return {
    target: { kind: 'cell', row, col },
    rows: input.getCellTooltip(row, col),
    x: boxes[o] + ((col + 1) / C) * boxes[o + 2],
    y: boxes[o + 1] + ((row + 1) / R) * boxes[o + 3],
    ...(participants.length > 0 ? { cursor: { participants } } : {}),
  }
}

export const matrixSceneKit = defineSceneKit<MatrixInput, MatrixDecision, PlotHit<MatrixTarget>, MatrixState>({
  name: 'matrix',
  decide: decideMatrix,
  place: placeMatrix,
  emit: emitMatrix,
  overlay: overlayMatrix,
  tint: tintMatrix,
  hit: hitMatrix,
})
