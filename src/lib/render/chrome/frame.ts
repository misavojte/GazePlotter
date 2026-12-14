// The frame: the named boxes of a plot and the one place function that puts them, shared by every
// kit. decide fills a FrameLayout (measured widths, which bands exist); place calls placeFrame.
//
//   PAD_TOP
//   TOP           header for column names turned upward, min(layout.top, COLUMNS_SHARE of the height)
//   LEFT | DATA   LEFT holds row names or tick labels and the turned title, layout.left, a gap
//                 before the data; DATA is what is left, fitted to an aspect or capped in height.
//                 X_AXIS and Y_AXIS share DATA's rectangle. LEFT and the labels reaching past
//                 DATA's sides take at most SIDE_SHARE of the width together.
//   BOTTOM        tick labels, column names and the title, under DATA and as wide; column names
//                 there take at most COLUMNS_SHARE of the height
//   COLORBAR      the slim gradient bar, centred under DATA with its two values beside it
//   LEGEND        the categorical key, as wide as the plot less its sides
//   PAD_BOTTOM
//   COLUMNS       where column names may stand: the top or bottom band from a gap left of DATA to
//                 the plot's right edge, so a turned name fades at the sheet's edge, never inside it
//
// Two steps, as everywhere in the engine. decide picks the frame that stands at its stepped size
// (fitFrame): a band of names or its index ladder, and which bands give way to DATA's least size,
// each band whole or dropped. place puts that frame at the exact size by + - * / min max, the group
// of DATA and its bands centred on the sheet. Where a new decision moves the boxes, the board
// morphs them over a moment, so at rest every plot shows the best frame for its size.

import { BOX_LIMIT, BOX_STRIDE, NONE8, ROLE, type SceneBuilder } from '../scene'
import { LEGEND_GAP, NAME_PITCH, PAD_BOTTOM, PAD_SIDE, PAD_TOP, TEXT_SIZE, TICK_LABEL_GAP } from './tokens'

/** Box indices of the frame. Boxes KIT_BOX to BOX_LIMIT - 1 are the kit's own. */
export const BOX = {
  PLOT: 0,
  DATA: 1,
  /** The row names' or value labels' band, NAME_EDGE taller than DATA above and below, a gap left of it. */
  LEFT: 2,
  BOTTOM: 3,
  TOP: 4,
  /** The gradient bar itself; its values and title are placed beside and above it. */
  COLORBAR: 5,
  LEGEND: 6,
  /**
   * DATA's rectangle with only its x scale, and with only its y scale: where an axis draws its
   * ticks, labels and grid, at a data value along it and a unit position across it.
   */
  X_AXIS: 7,
  Y_AXIS: 8,
  /** The clip of column names, top or bottom (layout.columns). */
  COLUMNS: 9,
  /** DATA's rectangle without scales: marks at unit positions across DATA, whatever the scales' windows. */
  UNIT: 10,
} as const
export const KIT_BOX = 11

/** Place channels of the frame. Channels KIT_CHANNEL to PLACE_CHANNELS - 1 are the kit's own. */
export const CHANNEL = {
  /**
   * -pi / 2: text turned to read upward (the left axis title). Channel TURN_UP + 1 is its alignment
   * multiplier: 1 centres the title on DATA, less moves its start up so that it stays above the
   * bands under the data, more (up to 2) moves it down so that its far end stays under the top
   * pad. A title longer than the room between them starts above the bands and fades at its far
   * end only.
   */
  TURN_UP: 0,
  /**
   * The turn of column names, radians: 0 upright, up to -pi / 2 on top (reading upward from the
   * column) and pi / 2 at the bottom (reading downward from it). Channel COLUMN_TURN + 1 is their
   * alignment multiplier: centred on the column while upright, starting at it once turned.
   */
  COLUMN_TURN: 2,
} as const
export const KIT_CHANNEL = 4

/**
 * The fade channels (0 to FADE_CHANNELS - 1, a Decision's `fades` index) the chrome helpers use by
 * default. Each axis slot holds a value axis (TICK_LEVELS) or a names axis (NAMES_CHANNELS).
 */
export const FADE = {
  /** The bottom or top axis. */
  X: 0,
  /** The left axis. */
  Y: 5,
  /** Categorical legend: LEGEND_FADES (12) channels (legend.ts). */
  LEGEND: 10,
  /**
   * The placeholder over the whole sheet (placeholder.ts): its tint, on while the plot cannot be
   * read. What it says has three forms, one shown at a time: its text where the text fits the
   * sheet, else a warning sign, or a zoom-in sign where the plot fits its tile at zoom 1.
   */
  PLACEHOLDER: 22,
  PLACEHOLDER_TEXT: 23,
  PLACEHOLDER_SIGN: 24,
  PLACEHOLDER_ZOOM: 25,
  /**
   * The frame's titles (layout.titles), two channels each: the whole title, then the title without
   * its qualifiers, shown where the whole one does not fit (fitTitles, axes.ts).
   */
  TITLE_BOTTOM: 26,
  TITLE_LEFT: 28,
  TITLE_COLORBAR: 30,
  /** The colour bar, its caps and its two values. */
  COLORBAR: 32,
  /** A value axis's rule, its first label and its joins, on while its band stands: BOTTOM's, LEFT's. */
  AXIS_BOTTOM: 33,
  AXIS_LEFT: 34,
  /** The first channel free for the kit. */
  KIT: 35,
} as const

/** The most of the width the left band and the labels reaching past DATA's sides take together: past it they shrink by one factor. */
export const SIDE_SHARE = 0.45
/** A share of the plot's height a band of column names never passes, on top or at the bottom. */
export const COLUMNS_SHARE = 0.35
/** Over an aspect-held DATA the colour bar's band (its gap included) stands only on a plot at least COLORBAR_FROM times its height. */
export const COLORBAR_FROM = 3
/** The most of the plot's height the categorical legend takes. */
export const LEGEND_SHARE = 1 / 3
/** LEFT reaches this far above and below DATA, content px, so the first and last row's name keeps its ascenders. */
export const NAME_EDGE = NAME_PITCH / 2

/**
 * The gradient band: the line of the bar and its values, a gap, the title line under them, as an
 * axis's title stands under its values (content px). The bar meets the data; a title that does not
 * fit leaves its line empty at the band's outer edge.
 */
export const COLORBAR_TITLE_LINE = TEXT_SIZE * 1.25
export const COLORBAR_TITLE_GAP = 3
export const COLORBAR_BAR = 8
export const COLORBAR_BAND = COLORBAR_TITLE_LINE + COLORBAR_TITLE_GAP + TEXT_SIZE
/** The bar's length as a share of the data's width (BAR_SHARE, legendGradient.ts). */
export const COLORBAR_SHARE = 0.6
/** GRADIENT_LEGEND_CAP_WIDTH and GRADIENT_LEGEND_VALUE_GAP (legendGradient.ts). */
export const COLORBAR_CAP = 15
export const COLORBAR_VALUE_GAP = 6

/** The bar's top under its band's top: the bar centred on the values' line. */
export const COLORBAR_BAR_TOP = (TEXT_SIZE - COLORBAR_BAR) / 2
/** The title line's centre under the bar's top: the rest of the values' line, the gap, half the title line. */
export const COLORBAR_TITLE_BELOW = TEXT_SIZE - COLORBAR_BAR_TOP + COLORBAR_TITLE_GAP + COLORBAR_TITLE_LINE / 2

/** Column names turn once their column is narrower than a name and its pad, over this many content px of column width. */
export const COLUMN_PAD = 6
export const TURN_RAMP = 12

/** The categorical legend's height against its width, from legend.ts (decideLegend). Content px. */
export interface LegendBand {
  /** Height when every group is one column; in a fitted frame (fitFrame), the height that stands. */
  readonly height: number
  /** Widths where a column more lowers the row count, ascending, and the height from each on. */
  readonly dropAt: Float64Array
  readonly after: Float64Array
}

/** The gradient band, from legend.ts (decideColorbar). Content px. */
export interface ColorbarBand {
  readonly lowText: string
  readonly highText: string
  /** Widths of the two end values. */
  readonly low: number
  readonly high: number
  /** Whether the out-of-range caps stand beside the bar. */
  readonly below: boolean
  readonly above: boolean
  /** False for a title alone: the band is its line. */
  readonly bar: boolean
}

/** Names beside DATA, from names.ts (namesBand). Content px. */
export interface NamesBand {
  readonly side: 'left' | 'top' | 'bottom'
  /** The widest name, capped at NAME_MAX. */
  readonly name: number
  /** The narrowest spacing of two names as a share of DATA's length along them (1 / count when even). */
  readonly share: number
  /** Depth of column names in their band, the title's room left out. */
  readonly depth: number
  /** The band's reserve where the index ladder stands instead: its widest index and the title's room. */
  readonly index: number
  /** Length of the longer of the axis's two titles (the names' and the ladder's). */
  readonly title: number
}

/** What place needs to know, filled by decide from the input alone. Lengths in content px. */
export interface FrameLayout {
  /** Width of LEFT's labels and title, before the gap to the data; 0 for no left band. */
  readonly left: number
  /**
   * Length of the turned title shown at LEFT's outer edge; 0 for none. Set by fitTitles from
   * titles.left, never by a kit. Row names bring their own (rows.title).
   */
  readonly leftTitle: number
  /** The titles of the bottom axis, the left axis and the colour bar, whole; '' for none. */
  readonly titles: FrameTitles
  /** Depth of the header for turned names; 0 for none. */
  readonly top: number
  /** Height of BOTTOM; 0 for none. */
  readonly bottom: number
  /** How far labels reach past DATA's left and right edges (end tick labels, turned names). */
  readonly spillLeft: number
  readonly spillRight: number
  /** Width over height of DATA, centred in its room; 0 for free. */
  readonly aspect: number
  /** DATA's height stops growing here, at the top of its room; 0 for no cap. */
  readonly maxDataHeight: number
  /**
   * DATA's least readable size, the kit's fit guard: the legend, then the other bands give way
   * while DATA is narrower or lower (top of this file). 0 for none.
   */
  readonly minDataWidth: number
  readonly minDataHeight: number
  /** Row names in LEFT, whose band (layout.left) gives way to their index ladder. */
  readonly rows: NamesBand | null
  /** Column names in TOP or BOTTOM, whose band (layout.top or bottom) does the same. */
  readonly columns: NamesBand | null
  readonly colorbar: ColorbarBand | null
  readonly legend: LegendBand | null
}

export interface FrameTitles {
  readonly bottom: string
  readonly left: string
  readonly colorbar: string
}

/** A layout with nothing but the pads: the start of a kit's own. */
export const BARE_FRAME: FrameLayout = {
  left: 0, leftTitle: 0, top: 0, bottom: 0, spillLeft: 0, spillRight: 0, aspect: 0, maxDataHeight: 0, minDataWidth: 0, minDataHeight: 0,
  rows: null, columns: null, colorbar: null, legend: null, titles: { bottom: '', left: '', colorbar: '' },
}

/**
 * The room of each title at a size, content px, from the frame's boxes there: a title centred on
 * DATA (the bottom axis's, the colour bar's) as wide as twice its centre's distance to the nearer
 * side pad; the turned left title from the top pad down to the legend, or to the bottom pad.
 */
export function titleRooms(f: FrameLayout, boxes: Float32Array, width: number, height: number): FrameRooms {
  const centred = (box: number): number => {
    const cx = boxes[box * BOX_STRIDE] + boxes[box * BOX_STRIDE + 2] / 2
    return 2 * Math.min(cx - PAD_SIDE, width - PAD_SIDE - cx)
  }
  const start = f.legend === null ? height - PAD_BOTTOM : boxes[BOX.LEGEND * BOX_STRIDE + 1]
  return { bottom: centred(BOX.BOTTOM), left: start - PAD_TOP, colorbar: centred(BOX.COLORBAR) }
}
export type FrameRooms = { readonly [K in keyof FrameTitles]: number }

/** Height of the categorical legend at a width, content px: the height of the column count that fits there. */
export function legendHeightAt(band: LegendBand, width: number): number {
  let h = band.height
  for (let i = 0; i < band.dropAt.length && band.dropAt[i] <= width; i++) h = band.after[i]
  return h
}

/** The turn of column names (radians, 0 to pi / 2) at a column width and a name width, content px. */
export function columnTurn(column: number, name: number): number {
  const c1 = Math.sqrt(name * name + NAME_PITCH * NAME_PITCH) + COLUMN_PAD
  // Below c1 a name stands steeper where neighbours at 45 degrees would come closer than a line
  // (sin theta times the column is their distance), vertical below a line's height.
  const steep = Math.max(Math.PI / 4, Math.asin(NAME_PITCH / Math.max(column, NAME_PITCH)))
  if (column >= c1 + TURN_RAMP) return 0
  return column >= c1 ? (steep * (c1 + TURN_RAMP - column)) / TURN_RAMP : steep
}

function setBox(boxes: Float32Array, b: number, x: number, y: number, w: number, h: number): void {
  const o = b * BOX_STRIDE
  boxes[o] = x
  boxes[o + 1] = y
  boxes[o + 2] = w
  boxes[o + 3] = h
}

/**
 * Writes boxes 0 to KIT_BOX - 1 and channels 0 to KIT_CHANNEL - 1 from a decision's frame, the
 * one fitFrame chose (every band in it stands whole). Arithmetic only: a kit's place, or the start
 * of one that then places its own boxes from DATA.
 *
 * DATA takes what the bands leave, fitted to its aspect or capped in height, and the group of DATA
 * and its bands is centred on the sheet: DATA stands off the centre by half the difference of what
 * stands on either side.
 */
export function placeFrame(d: { readonly frame: FrameLayout }, width: number, height: number, cs: number, boxes: Float32Array, channels: Float32Array): void {
  const f = d.frame
  setBox(boxes, BOX.PLOT, 0, 0, width, height)
  channels[CHANNEL.TURN_UP] = -Math.PI / 2

  const side = PAD_SIDE * cs
  const padTop = PAD_TOP * cs
  // What stands lowest ends PAD_BOTTOM over the sheet's bottom edge.
  const floor = height - PAD_BOTTOM * cs
  const roomW = Math.max(width - 2 * side, 0)
  const roomH = Math.max(floor - padTop, 0)
  const gap = LEGEND_GAP * cs
  const nameGap = TICK_LABEL_GAP * cs

  // The horizontal bands: LEFT with its gap, or the labels reaching past DATA's left, whichever is
  // wider, and those reaching past its right; at most SIDE_SHARE of the width together.
  const leftGap = f.left > 0 ? nameGap : 0
  const leftWhole = Math.max(f.left * cs + leftGap, f.spillLeft * cs)
  const sides = leftWhole + f.spillRight * cs
  const share = sides > SIDE_SHARE * width ? (SIDE_SHARE * width) / sides : 1
  const leftW = leftWhole * share
  const rightW = f.spillRight * cs * share
  // The vertical bands: TOP and a BOTTOM of column names under COLUMNS_SHARE of the height, the
  // colour bar with its gap, the legend's rows under LEGEND_SHARE with its gap.
  const cols = f.columns
  const topH = Math.min(f.top * cs, COLUMNS_SHARE * height)
  const bottomH = cols !== null && cols.side === 'bottom' ? Math.min(f.bottom * cs, COLUMNS_SHARE * height) : f.bottom * cs
  const colorbarH = f.colorbar === null ? 0 : (f.colorbar.bar ? COLORBAR_BAND : COLORBAR_TITLE_LINE) * cs + gap
  const legendH = f.legend === null ? 0 : Math.min(f.legend.height * cs, LEGEND_SHARE * height)
  const belowH = bottomH + colorbarH + (f.legend === null ? 0 : legendH + gap)

  const freeW = Math.max(roomW - leftW - rightW, 0)
  const freeH = Math.max(roomH - topH - belowH, 0)
  let dw = freeW
  let dh = f.maxDataHeight > 0 ? Math.min(freeH, f.maxDataHeight * cs) : freeH
  if (f.aspect > 0) {
    dw = Math.min(freeW, f.aspect * dh)
    dh = dw / f.aspect
  }
  const dx = (width - dw + leftW - rightW) / 2
  const dy = (height - dh + topH - belowH) / 2
  setBox(boxes, BOX.DATA, dx, dy, dw, dh)
  setBox(boxes, BOX.X_AXIS, dx, dy, dw, dh)
  setBox(boxes, BOX.Y_AXIS, dx, dy, dw, dh)
  setBox(boxes, BOX.UNIT, dx, dy, dw, dh)
  // LEFT: what holds DATA off its left, less the gap, NAME_EDGE beyond DATA above and below so
  // the first and last row's name keeps its ascenders. Without a left band, DATA's left edge.
  const edge = f.left > 0 ? NAME_EDGE * cs : 0
  const leftX = f.left === 0 ? dx : dx - leftW
  setBox(boxes, BOX.LEFT, leftX, dy - edge, Math.max(dx - leftGap * share - leftX, 0), dh + 2 * edge)
  const topY = dy - topH
  setBox(boxes, BOX.TOP, dx, topY, dw, topH)
  const below = dy + dh
  setBox(boxes, BOX.BOTTOM, dx, below, dw, bottomH)

  // Column names: their band from a gap left of the data to the plot's right edge.
  if (cols === null) {
    setBox(boxes, BOX.COLUMNS, dx, dy, 0, 0)
    channels[CHANNEL.COLUMN_TURN] = 0
    channels[CHANNEL.COLUMN_TURN + 1] = 1
  } else {
    const theta = columnTurn((cols.share * dw) / cs, cols.name)
    channels[CHANNEL.COLUMN_TURN] = cols.side === 'top' ? -theta : theta
    // Centred while upright, starting at the column once turned: the shift is gone before the
    // name's end could dip into the gap beside the data.
    channels[CHANNEL.COLUMN_TURN + 1] = Math.min(Math.max(1 - (cols.name * Math.sin(theta)) / TICK_LABEL_GAP, 0), 1)
    const depth = cols.side === 'top' ? topH : Math.min(cols.depth * cs, bottomH)
    setBox(boxes, BOX.COLUMNS, dx - nameGap, cols.side === 'top' ? topY : below, Math.max(width - dx + nameGap, 0), depth)
  }

  const bandTop = below + bottomH + gap
  const cb = f.colorbar
  if (cb === null) {
    setBox(boxes, BOX.COLORBAR, dx, below + bottomH, 0, 0)
  } else if (!cb.bar) {
    // A title alone: centred over DATA's width on the band's one line, the box placed so the title
    // drawn COLORBAR_TITLE_BELOW under it stands on that line.
    setBox(boxes, BOX.COLORBAR, dx, bandTop + (COLORBAR_TITLE_LINE / 2 - COLORBAR_TITLE_BELOW) * cs, dw, 0)
  } else {
    const low = (cb.low + COLORBAR_VALUE_GAP + (cb.below ? COLORBAR_CAP : 0)) * cs
    const high = (cb.high + COLORBAR_VALUE_GAP + (cb.above ? COLORBAR_CAP : 0)) * cs
    // The bar is always its share of DATA, the group of values and bar centred on DATA. On a DATA
    // narrower than the values need, they reach past its sides.
    const bar = COLORBAR_SHARE * dw
    setBox(boxes, BOX.COLORBAR, dx + (dw - bar + low - high) / 2, bandTop + COLORBAR_BAR_TOP * cs, bar, COLORBAR_BAR * cs)
  }
  const legendTop = below + bottomH + colorbarH + gap
  if (f.legend === null) {
    setBox(boxes, BOX.LEGEND, side, below + bottomH + colorbarH, 0, 0)
  } else {
    setBox(boxes, BOX.LEGEND, side, legendTop, roomW, legendH)
  }

  // The left title's start stays above the legend, or the bottom pad, and its far end under the top pad:
  // centred while it fits, it moves down or up; longer than that room, it starts above the bands.
  const run = Math.max(f.leftTitle, f.rows === null ? 0 : f.rows.title) * cs
  const start = f.legend === null ? floor : Math.min(legendTop, floor)
  const centre = dy + dh / 2
  const at = Math.min(Math.max(centre + run / 2, padTop + run), start)
  channels[CHANNEL.TURN_UP + 1] = run > 0 ? Math.max((at - centre) / (run / 2), 0) : 1
}

/**
 * The frame that stands at a size (content px, decide's stepped size): `f` with the bands that do
 * not fit dropped whole (fitBands), then each band of names at its index ladder's reserve where
 * DATA does not give every name its pitch. A band either stands whole or not at all; between two
 * sizes the board morphs the boxes.
 */
export function fitFrame(f: FrameLayout, width: number, height: number): FrameLayout {
  const fit = fitBands(f, width, height)
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  placeFrame({ frame: fit }, width, height, 1, boxes, new Float32Array(KIT_CHANNEL))
  // The lengths decideNames reads (frameBoxes), so names stand exactly where it lets them.
  const rows = fit.rows
  const cols = fit.columns
  const rowNames = rows === null || boxValue(boxes, BOX.DATA, 3) * rows.share >= NAME_PITCH
  const colNames = cols === null || boxValue(boxes, BOX.DATA, 2) * cols.share >= NAME_PITCH
  if (rowNames && colNames) return fit
  return {
    ...fit,
    left: rowNames ? fit.left : Math.min(fit.left, rows === null ? 0 : rows.index),
    top: colNames || cols === null || cols.side !== 'top' ? fit.top : Math.min(fit.top, cols.index),
    bottom: colNames || cols === null || cols.side !== 'bottom' ? fit.bottom : Math.min(fit.bottom, cols.index),
  }
}

/**
 * `f` with the bands that do not fit at a size dropped whole, each judged with the bands of names at
 * their names' reserve. Under DATA's least height the legend goes first, then the colour bar, BOTTOM
 * and TOP, the outermost first; under its least width LEFT and the labels reaching past DATA's sides
 * go together. Over an aspect-held DATA the colour bar stands instead on a plot at least
 * COLORBAR_FROM times its band, and the axis bands (TOP, BOTTOM, LEFT and the spills) stand or go
 * together, under its least width or height: the picture reads as one, and an axis's least is
 * a length along it, whichever band it stands in. The legend takes the height of the layout
 * decideLegend chooses at this width.
 */
function fitBands(f: FrameLayout, width: number, height: number): FrameLayout {
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  const channels = new Float32Array(KIT_CHANNEL)
  const data = (layout: FrameLayout, k: 2 | 3): number => {
    placeFrame({ frame: layout }, width, height, 1, boxes, channels)
    return boxValue(boxes, BOX.DATA, k)
  }
  let fit = f.legend === null ? f : { ...f, legend: { height: legendHeightAt(f.legend, width - 2 * PAD_SIDE), dropAt: NO_DROPS, after: NO_DROPS } }
  const cb = f.colorbar
  if (f.aspect > 0 && cb !== null && height < COLORBAR_FROM * ((cb.bar ? COLORBAR_BAND : COLORBAR_TITLE_LINE) + LEGEND_GAP)) fit = { ...fit, colorbar: null }
  const least = f.minDataHeight
  if (least > 0 && fit.legend !== null && data(fit, 3) < least) fit = { ...fit, legend: null }
  if (f.aspect === 0 && least > 0 && fit.colorbar !== null && data(fit, 3) < least) fit = { ...fit, colorbar: null }
  const bare = { ...fit, top: 0, bottom: 0, left: 0, leftTitle: 0, spillLeft: 0, spillRight: 0 }
  if (f.aspect > 0) {
    const short = data(fit, 2) < f.minDataWidth || data(fit, 3) < least
    return short ? bare : fit
  }
  if (least > 0 && fit.bottom > 0 && data(fit, 3) < least) fit = { ...fit, bottom: 0 }
  if (least > 0 && fit.top > 0 && data(fit, 3) < least) fit = { ...fit, top: 0 }
  if (f.minDataWidth > 0 && horizontalBands(fit) && data(fit, 2) < f.minDataWidth) fit = { ...fit, left: bare.left, leftTitle: 0, spillLeft: 0, spillRight: 0 }
  return fit
}

const NO_DROPS = new Float64Array(0)

/**
 * The frame's boxes at a size in content pixels and content scale 1, with the bands that stand
 * there (fitBands) and the names at their reserve, for decide (the data's length along an axis,
 * the legend's room). Allocates; never call it from place.
 */
export function frameBoxes(f: FrameLayout, width: number, height: number, channels = new Float32Array(KIT_CHANNEL)): Float32Array {
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  placeFrame({ frame: fitBands(f, width, height) }, width, height, 1, boxes, channels)
  return boxes
}

/**
 * The colour bar and the value axes' rules shown where their bands stand, and the bands fitFrame
 * dropped from `whole` faded out:
 * the legend; the colour bar's title;
 * BOTTOM's axis or names and the bottom title; TOP's names; the left axis or names and the left
 * title with the horizontal bands. The axis slots hold names or values alike (FADE.X for TOP or
 * BOTTOM, FADE.Y for LEFT).
 */
export function giveWay(whole: FrameLayout, fit: FrameLayout, fades: Float32Array): void {
  const off = (from: number, count: number) => fades.fill(0, from, from + count)
  if (fit.legend === null) off(FADE.LEGEND, FADE.PLACEHOLDER - FADE.LEGEND)
  fades[FADE.COLORBAR] = fit.colorbar === null ? 0 : 1
  fades[FADE.AXIS_BOTTOM] = fit.bottom > 0 ? 1 : 0
  fades[FADE.AXIS_LEFT] = fit.left > 0 ? 1 : 0
  if (fit.colorbar === null) off(FADE.TITLE_COLORBAR, 2)
  const xOnTop = whole.columns !== null && whole.columns.side === 'top'
  if (whole.bottom > 0 && fit.bottom === 0) off(FADE.TITLE_BOTTOM, 2)
  if (xOnTop ? whole.top > 0 && fit.top === 0 : whole.bottom > 0 && fit.bottom === 0) off(FADE.X, FADE.Y - FADE.X)
  if (horizontalBands(whole) && !horizontalBands(fit)) {
    off(FADE.Y, FADE.LEGEND - FADE.Y)
    off(FADE.TITLE_LEFT, 2)
  }
}

function horizontalBands(f: FrameLayout): boolean {
  return f.left > 0 || f.spillLeft > 0 || f.spillRight > 0
}

/** The fit guard: DATA (or a kit's box inside it) narrower than minWidth or lower than minHeight, content px. */
export function cannotFit(boxes: Float32Array, box: number, minWidth: number, minHeight: number): boolean {
  return boxes[box * BOX_STRIDE + 2] < minWidth || boxes[box * BOX_STRIDE + 3] < minHeight
}

/**
 * Whether a point (device px from the plot origin) lies in a box of a placement. Hit regions are
 * not clipped: test a point against the box of what it hits before taking it (hover.ts, hitChrome,
 * tests BOX.LEGEND).
 */
export function insideBox(boxes: Float32Array, box: number, x: number, y: number): boolean {
  const o = box * BOX_STRIDE
  return x >= boxes[o] && x < boxes[o] + boxes[o + 2] && y >= boxes[o + 1] && y < boxes[o + 1] + boxes[o + 3]
}

/** One value of a box: 0 x, 1 y, 2 width, 3 height. */
export function boxValue(boxes: Float32Array, box: number, k: 0 | 1 | 2 | 3): number {
  return boxes[box * BOX_STRIDE + k]
}

/**
 * Declares the frame's boxes. DATA carries the kit's scales (NONE8 for none), X_AXIS its x scale
 * alone and Y_AXIS its y scale alone; an axis's ticks, labels and grid are drawn there, so they
 * follow a pan or zoom of the scale without a new scene. Every other frame box is unscaled.
 */
export function declareFrame(b: SceneBuilder, xScale: number = NONE8, yScale: number = NONE8): void {
  b.box(BOX.PLOT, ROLE.PLOT)
  b.box(BOX.DATA, ROLE.DATA, xScale, yScale)
  b.box(BOX.LEFT, ROLE.AXIS_Y)
  b.box(BOX.BOTTOM, ROLE.AXIS_X)
  b.box(BOX.TOP, ROLE.AXIS_X)
  b.box(BOX.COLORBAR, ROLE.LEGEND)
  b.box(BOX.LEGEND, ROLE.LEGEND)
  b.box(BOX.X_AXIS, ROLE.AXIS_X, xScale)
  b.box(BOX.Y_AXIS, ROLE.AXIS_Y, NONE8, yScale)
  b.box(BOX.COLUMNS, ROLE.AXIS_X)
  b.box(BOX.UNIT, ROLE.DATA)
}
