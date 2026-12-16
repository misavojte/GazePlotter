// The frame: the named boxes of a plot and the one place function that puts them, shared by every
// kit. decide fills a FrameLayout (measured widths, which bands exist); place calls placeFrame.
//
//   PAD_TOP
//   TOP           header for column names, upright or turned 45 degrees, min(layout.top, NAMES_SHARE of the height)
//   LEFT | DATA   LEFT holds row names or tick labels and the turned title, layout.left, a gap
//                 before the data; DATA is what is left, fitted to an aspect or capped in height.
//                 X_AXIS and Y_AXIS share DATA's rectangle. LEFT and the labels reaching past
//                 DATA's sides take at most SIDE_SHARE of the width together.
//   BOTTOM        tick labels, column names and the title, under DATA and as wide; column names
//                 there take at most NAMES_SHARE of the height
//   COLORBAR      the slim gradient bar, centred under DATA with its two values beside it
//   LEGEND        the categorical key, as wide as the plot less its sides
//   PAD_BOTTOM
//   COLUMNS       where column names may stand: the top or bottom band from a gap left of DATA to
//                 the plot's right edge, so a turned name fades at the sheet's edge, never inside it
//
// Two steps, as everywhere in the engine. decide picks the frame that stands at its stepped size
// (fitFrame): which bands give way to DATA's least size, each band whole or dropped, and whether
// column names stand upright or turned. place puts that frame at the exact size by + - * / min max, the group
// of DATA and its bands centred on the sheet. Where a new decision moves the boxes, the board
// morphs them over a moment, so at rest every plot shows the best frame for its size.

import { BOX_LIMIT, BOX_STRIDE, NONE8, ROLE, type SceneBuilder } from '../scene'
import { AXIS_TITLE_GAP, COLUMN_PAD, LEGEND_GAP, NAME_LEAST, NAME_MAX, NAME_PITCH, PAD_BOTTOM, PAD_SIDE, PAD_TOP, TEXT_SIZE, TICK_LABEL_GAP, TITLE_LINE } from './tokens'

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
   * The turn of column names, radians: 0 upright, -pi / 4 turned on top (reading upward from the
   * column), pi / 4 turned at the bottom (reading downward from it). Channel COLUMN_TURN + 1 is
   * their alignment multiplier: 1 centred on the column upright, 0 starting at it turned.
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

/**
 * The forms of names (NamesBand.form): column names turned 45 degrees from their column, upright on
 * one line or on two, or steep (turned 90 degrees, along their column); row names on one line or two.
 */
export const COLUMN_FORM = { TURNED: 0, ONE: 1, TWO: 2, STEEP: 3 } as const

/** The header's depth of column names in a form, the widest name and stack given, the title's room left out. */
function headerDepth(form: number, name: number): number {
  if (form === COLUMN_FORM.TURNED) return TICK_LABEL_GAP + (name + TEXT_SIZE) * Math.SQRT1_2
  if (form === COLUMN_FORM.STEEP) return TICK_LABEL_GAP + name
  return TICK_LABEL_GAP + TEXT_SIZE + (form === COLUMN_FORM.TWO ? NAME_PITCH : 0)
}

/** The least pitch of rows at which each name in a form (one line or two) has its room. */
export function rowNeed(form: number): number {
  return form === COLUMN_FORM.TWO ? ROW_STACK : NAME_PITCH
}

/** The least pitch of rows whose names stand on two lines: the stack and half a line apart. */
const ROW_STACK = 2.5 * NAME_PITCH

/** The least pitch of columns at which each name in a form has its room, the widest name and stack given. */
export function columnNeed(form: number, name: number, stack: number): number {
  if (form === COLUMN_FORM.TURNED) return NAME_PITCH * Math.SQRT2
  if (form === COLUMN_FORM.STEEP) return NAME_PITCH
  return (form === COLUMN_FORM.ONE ? name : stack) + COLUMN_PAD
}

/**
 * A names band at a cut (content px; 0 for none, its title gone with its names) with its title in the corner or not, its
 * column names in `form` (COLUMN_FORM): the widest name and stack, the header's depth and the turned
 * names' reach past DATA's right at that cut. As wide as every name at the cut, whatever the stride,
 * so a change of stride moves nothing.
 */
export function namesAt(b: NamesBand, cut: number, stub: boolean, form = b.form): NamesBand {
  const named = cut > 0
  const drawn = named ? b.drawn(cut) : null
  const name = drawn === null ? 0 : Math.min(b.whole, cut, drawn.widest)
  const stack = drawn === null ? 0 : Math.min(b.wholeStack, cut, drawn.stackWidest)
  return {
    ...b,
    cut,
    stub,
    form,
    name,
    stack,
    depth: named ? headerDepth(form, name) : 0,
    spill: named && form === COLUMN_FORM.TURNED && b.side !== 'left' ? Math.max(name * Math.SQRT1_2 - NAME_PITCH / 2, 0) : 0,
  }
}

/** A names axis title's room: its gap and line, or nothing for none. */
const titleRoomOf = (b: NamesBand): number => (b.title > 0 ? AXIS_TITLE_GAP + TITLE_LINE : 0)

/** layout.left for row names: the names and the turned title beside them, or the names alone under a stub head as wide as both; none at a cut of 0. */
export function rowsRoom(b: NamesBand): number {
  if (b.cut === 0) return 0
  const name = b.form === COLUMN_FORM.TWO ? b.stack : b.name
  return b.stub ? Math.max(name, b.title) : name + titleRoomOf(b)
}

/** layout.top or layout.bottom for column names: the header and the title's line; none at a cut of 0. */
export function columnsRoom(b: NamesBand): number {
  return b.cut === 0 ? 0 : b.depth + titleRoomOf(b)
}

/** The most of the width the left band and the labels reaching past DATA's sides take together: past it they shrink by one factor. */
export const SIDE_SHARE = 0.45
/**
 * A share of its own side of the plot a names band never passes: a band of column names on top or at
 * the bottom of the height; over an aspect-held DATA, the row names of the width too (namesFit).
 */
export const NAMES_SHARE = 0.36
/** Over an aspect-held DATA the colour bar's band (its gap included) stands only on a plot at least COLORBAR_FROM times its height. */
export const COLORBAR_FROM = 4
/** Over an aspect-held DATA the names come in on a plot at least NAMES_FROM times the colour bar's band and their titles. */
const NAMES_FROM = 3
/** The growth past the colour bar's coming before the names come in. */
export const STAGE_STEP = 1.1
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

/**
 * The strides a names axis names its items at: every item, then every 2nd, 4th, 8th and on. Each
 * nests in the next coarser one, so a finer stride keeps every name that stood and only adds.
 */
export const NAME_STRIDES: readonly number[] = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024]

/** The least stride at which items `pitch` content px apart give each name shown `need` px; the coarsest past them all. */
export function nameStride(pitch: number, need: number): number {
  for (const k of NAME_STRIDES) if (k * pitch >= need) return k
  return NAME_STRIDES[NAME_STRIDES.length - 1]
}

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
  /** Width of its title without qualifiers: in a plot of fixed aspect the band stands only where that fits. */
  readonly title: number
}

/** Names beside DATA, from names.ts (namesBand). Content px. */
export interface DrawnNames {
  readonly widths: Float64Array
  readonly widest: number
  readonly stackWidest: number
}

export interface NamesBand {
  readonly side: 'left' | 'top' | 'bottom'
  /** Each name's width at its whole run, in order. */
  readonly widths: Float64Array
  /** The shortest cut at which every name reads apart from the others (names.ts, cutAll). */
  readonly apart: number
  /** The finest stride the band names at (1 for any); the frame raises it for a lone band (fitBands). */
  readonly minStride: number
  /** Whether some name runs past the band's longest run (namesBand), so even the whole run cuts it. */
  readonly clipped: boolean
  /** The widest name at its whole run, on one line and on two (each name parted at the word that evens its lines). */
  readonly whole: number
  readonly wholeStack: number
  /**
   * The names as drawn at a cut: each one's width, the widest, and the widest line on two lines. A
   * cut ends on a whole word, so a name drawn may be well short of the cut, and the band takes the
   * room of what it draws.
   */
  readonly drawn: (cut: number) => DrawnNames
  /**
   * The run the names are cut to, content px; 0 for none, the axis's title gone with them. A kit's band starts at
   * NAME_MAX (the whole run); over an aspect-held DATA the frame picks it (namesFit).
   */
  readonly cut: number
  /**
   * Row names under a column header on top: their title stands upright in the corner the header
   * leaves, over the names, as a table's stub head; else turned at LEFT's outer edge. Column names
   * none of which stand beside that stub head: their title stands on its line, over DATA (headLine).
   */
  readonly stub: boolean
  /** The widest name shown, at the cut that stands (0 for none), on one line and on two. */
  readonly name: number
  readonly stack: number
  /** The narrowest spacing of two names as a share of DATA's length along them (1 / count when even). */
  readonly share: number
  /** Column names' form (COLUMN_FORM). A kit's band is turned; fitFrame sets the form that stands. */
  readonly form: number
  /** Depth of the header in its form, the title's room left out. */
  readonly depth: number
  /** How far turned names reach past DATA's right edge (part of layout.spillRight). */
  readonly spill: number
  /** Length of the axis's title. */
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
  /**
   * How far an aspect-held DATA may part from `aspect` to fill its room, a factor each way: it stands
   * between aspect / stretchTall and aspect * stretchWide, so a wide or tall plot spends its room on
   * DATA, never on margins. 1 holds the aspect.
   */
  readonly stretchWide: number
  readonly stretchTall: number
  /**
   * DATA's width and height stop growing at these shares of the plot's width and height, centred in
   * its room; 0 for no cap. A share, so the frame weighing other sizes (fitBands) reads the cap the
   * kit would set there.
   */
  readonly maxDataWidth: number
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
  left: 0, leftTitle: 0, top: 0, bottom: 0, spillLeft: 0, spillRight: 0, aspect: 0, stretchWide: 1, stretchTall: 1, maxDataWidth: 0, maxDataHeight: 0, minDataWidth: 0, minDataHeight: 0,
  rows: null, columns: null, colorbar: null, legend: null, titles: { bottom: '', left: '', colorbar: '' },
}

/**
 * The room of each title at a size, content px, from the frame's boxes there: the bottom axis's,
 * centred on DATA, as wide as twice its centre's distance to the nearer side pad; the colour bar's,
 * centred on the plot, its width within the side pads; the turned left title from the top pad down to the legend, or to
 * the bottom pad.
 */
export function titleRooms(f: FrameLayout, boxes: Float32Array, width: number, height: number): FrameRooms {
  const centred = (box: number): number => {
    const cx = boxes[box * BOX_STRIDE] + boxes[box * BOX_STRIDE + 2] / 2
    return 2 * Math.min(cx - PAD_SIDE, width - PAD_SIDE - cx)
  }
  const start = f.legend === null ? height - PAD_BOTTOM : boxes[BOX.LEGEND * BOX_STRIDE + 1]
  return { bottom: centred(BOX.BOTTOM), left: start - PAD_TOP, colorbar: width - 2 * PAD_SIDE }
}
export type FrameRooms = { readonly [K in keyof FrameTitles]: number }

/**
 * How far the bar's centre stands right of the plot's centre, content px: the group of its end
 * values (with their caps) and the bar is centred, so the bar shifts by half their difference. Its
 * title, centred on the plot, is drawn back by this. 0 for a title alone.
 */
export function colorbarShift(cb: ColorbarBand): number {
  if (!cb.bar) return 0
  const low = cb.low + COLORBAR_VALUE_GAP + (cb.below ? COLORBAR_CAP : 0)
  const high = cb.high + COLORBAR_VALUE_GAP + (cb.above ? COLORBAR_CAP : 0)
  return (low - high) / 2
}

/** Height of the categorical legend at a width, content px: the height of the column count that fits there. */
export function legendHeightAt(band: LegendBand, width: number): number {
  let h = band.height
  for (let i = 0; i < band.dropAt.length && band.dropAt[i] <= width; i++) h = band.after[i]
  return h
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
 * DATA takes what the bands leave, fitted to its aspect (within its stretch) or capped in height, and the group of DATA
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
  // The vertical bands: TOP and a BOTTOM of column names under NAMES_SHARE of the height, the
  // colour bar with its gap, the legend's rows under LEGEND_SHARE with its gap.
  const cols = f.columns
  const topH = Math.min(f.top * cs, SIDE_SHARE * height)
  const bottomH = cols !== null && cols.side === 'bottom' ? Math.min(f.bottom * cs, SIDE_SHARE * height) : f.bottom * cs
  const colorbarH = f.colorbar === null ? 0 : (f.colorbar.bar ? COLORBAR_BAND : COLORBAR_TITLE_LINE) * cs + gap
  const legendH = f.legend === null ? 0 : Math.min(f.legend.height * cs, LEGEND_SHARE * height)
  const belowH = bottomH + colorbarH + (f.legend === null ? 0 : legendH + gap)

  const freeW = Math.max(roomW - leftW - rightW, 0)
  const freeH = Math.max(roomH - topH - belowH, 0)
  let dw = f.maxDataWidth > 0 ? Math.min(freeW, f.maxDataWidth * width) : freeW
  let dh = f.maxDataHeight > 0 ? Math.min(freeH, f.maxDataHeight * height) : freeH
  if (f.aspect > 0) {
    dw = Math.min(dw, f.aspect * f.stretchWide * dh)
    dh = Math.min(dh, (dw * f.stretchTall) / f.aspect)
  }
  // Turned names reach past DATA from their column's centre: the reserve takes the narrowest column
  // (a line's pitch), so a wider one leaves half its extra width of the reserve blank, and the group
  // is centred on what the names reach.
  const colW = cols !== null && cols.widths.length > 0 ? dw / cols.widths.length : 0
  const rightInk = Math.max(rightW - Math.max(colW - NAME_PITCH * cs, 0) / 2, 0)
  // Names over an aspect-held DATA may stand short of the room held for them, or a little past it
  // (namesFit): the group is centred between the two, INK_SHARE of the way to what is drawn and
  // within OFF_MOST of the side, so a longer cut's coming slides it little and it stands close to
  // the centre before.
  const named = f.aspect > 0 && f.rows !== null && f.rows.cut > 0
  const inkW = named && f.rows !== null ? rowsRoom(f.rows) * cs + nameGap : leftW
  const inkT = f.aspect > 0 && cols !== null && cols.side === 'top' && cols.cut > 0 ? columnsRoom(cols) * cs : topH
  const dx = (width - dw + towardInk(leftW, inkW, width) - rightInk) / 2
  const dy = (height - dh + towardInk(topH, inkT, height) - belowH) / 2
  setBox(boxes, BOX.DATA, dx, dy, dw, dh)
  setBox(boxes, BOX.X_AXIS, dx, dy, dw, dh)
  setBox(boxes, BOX.Y_AXIS, dx, dy, dw, dh)
  setBox(boxes, BOX.UNIT, dx, dy, dw, dh)
  // LEFT: what holds DATA off its left, less the gap, NAME_EDGE beyond DATA above and below so
  // the first and last row's name keeps its ascenders. Without a left band, DATA's left edge.
  const edge = f.left > 0 ? NAME_EDGE * cs : 0
  const leftX = f.left === 0 ? dx : dx - inkW
  setBox(boxes, BOX.LEFT, leftX, dy - edge, Math.max(dx - leftGap * share - leftX, 0), dh + 2 * edge)
  const topY = dy - inkT
  setBox(boxes, BOX.TOP, dx, topY, dw, inkT)
  const below = dy + dh
  setBox(boxes, BOX.BOTTOM, dx, below, dw, bottomH)

  // Column names: their band from a gap left of the data to the plot's right edge.
  if (cols === null) {
    setBox(boxes, BOX.COLUMNS, dx, dy, 0, 0)
    channels[CHANNEL.COLUMN_TURN] = 0
    channels[CHANNEL.COLUMN_TURN + 1] = 1
  } else {
    const along = cols.form === COLUMN_FORM.TURNED || cols.form === COLUMN_FORM.STEEP
    const theta = cols.form === COLUMN_FORM.TURNED ? Math.PI / 4 : cols.form === COLUMN_FORM.STEEP ? Math.PI / 2 : 0
    channels[CHANNEL.COLUMN_TURN] = cols.side === 'top' ? -theta : theta
    channels[CHANNEL.COLUMN_TURN + 1] = along ? 0 : 1
    const depth = cols.side === 'top' ? inkT : Math.min(cols.depth * cs, bottomH)
    setBox(boxes, BOX.COLUMNS, dx - nameGap, cols.side === 'top' ? topY : below, Math.max(width - dx + nameGap, 0), depth)
  }

  const bandTop = below + bottomH + gap
  const cb = f.colorbar
  if (cb === null) {
    setBox(boxes, BOX.COLORBAR, dx, below + bottomH, 0, 0)
  } else if (!cb.bar) {
    // A title alone: centred on the plot (on the ink, which stands centred) on the band's one line,
    // the box placed so the title drawn COLORBAR_TITLE_BELOW under it stands on that line.
    setBox(boxes, BOX.COLORBAR, (width - dw) / 2, bandTop + (COLORBAR_TITLE_LINE / 2 - COLORBAR_TITLE_BELOW) * cs, dw, 0)
  } else {
    // The bar is always its share of DATA, the group of values and bar centred on the plot, so on
    // the ink as a whole: its title's room is the plot's width, whatever bands stand beside DATA.
    const bar = COLORBAR_SHARE * dw
    setBox(boxes, BOX.COLORBAR, (width - bar) / 2 + colorbarShift(cb) * cs, bandTop + COLORBAR_BAR_TOP * cs, bar, COLORBAR_BAR * cs)
  }
  const legendTop = below + bottomH + colorbarH + gap
  if (f.legend === null) {
    setBox(boxes, BOX.LEGEND, side, below + bottomH + colorbarH, 0, 0)
  } else {
    setBox(boxes, BOX.LEGEND, side, legendTop, roomW, legendH)
  }

  // The left title's start stays above the legend, or the bottom pad, and its far end under the top pad:
  // centred while it fits, it moves down or up; longer than that room, it starts above the bands.
  const run = Math.max(f.leftTitle, f.rows === null || f.rows.stub || f.rows.cut === 0 ? 0 : f.rows.title) * cs
  const start = f.legend === null ? floor : Math.min(legendTop, floor)
  const centre = dy + dh / 2
  const at = Math.min(Math.max(centre + run / 2, padTop + run), start)
  channels[CHANNEL.TURN_UP + 1] = run > 0 ? Math.max((at - centre) / (run / 2), 0) : 1
}

/**
 * The frame that stands at a size (content px, decide's stepped size): `f` with the bands that do
 * not fit dropped whole and column names in the form that stands (fitBands; over an aspect-held
 * DATA the names cut to their room, namesFit). Between two sizes the board morphs the boxes.
 */
export function fitFrame(f: FrameLayout, width: number, height: number): FrameLayout {
  const fit = fitBands(f, width, height)
  const cols = fit.columns
  if (f.aspect > 0 || cols === null || cols.name === 0 || (cols.side === 'top' ? fit.top : fit.bottom) === 0) return headLine(fit)
  return columnForm(fit, cols, () => cols.cut, width, height)
}

/**
 * `l` with a nameless column header's title on the row title's line where that line stands (the
 * row names' stub head over DATA): the two titles read as the table's head, the columns' direction
 * named before their names come.
 */
function headLine(l: FrameLayout): FrameLayout {
  const r = l.rows
  const c = l.columns
  if (r === null || c === null || !r.stub || r.cut === 0 || c.cut > 0 || c.side !== 'top' || l.top === 0) return l
  return { ...l, columns: { ...c, stub: true } }
}

/** The column header's form ladder, from the most room to the least: upright on one line, on two, turned 45 degrees, steep at 90. */
const COLUMN_FORMS = [COLUMN_FORM.ONE, COLUMN_FORM.TWO, COLUMN_FORM.TURNED, COLUMN_FORM.STEEP] as const

/**
 * `f` with its column names in the first form of COLUMN_FORMS, at the cut `cutOf` gives it, in which
 * every column has its name's room (its run and a pad upright, a line's pitch turned) and no band is
 * squeezed; else steep and thinned, or none where the steep cut is none. Turned stands with every
 * name whole only, and where its reach past DATA's right keeps DATA TURNED_KEEP of the width the
 * steep header standing in its place leaves it (a wide plot's): a test that only eases as the plot
 * grows, so the header climbs the ladder once, and a turn costs the cells at most 1 - TURNED_KEEP
 * of the width they had.
 */
function columnForm(f: FrameLayout, cols: NamesBand, cutOf: (form: number) => number, width: number, height: number): FrameLayout {
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  const channels = new Float32Array(KIT_CHANNEL)
  const inForm = (form: number, cut: number): FrameLayout => {
    const c = namesAt(cols, cut, cols.stub, form)
    const room = columnsRoom(c) - columnsRoom(cols)
    return {
      ...f,
      columns: c,
      top: c.side === 'top' ? f.top + room : f.top,
      bottom: c.side === 'bottom' ? f.bottom + room : f.bottom,
      spillRight: Math.max(f.spillRight - cols.spill, 0) + c.spill,
    }
  }
  const across = (l: FrameLayout): number => {
    placeFrame({ frame: l }, width, height, 1, boxes, channels)
    return boxValue(boxes, BOX.DATA, 2)
  }
  const steepCut = cutOf(COLUMN_FORM.STEEP)
  const steepShown = across(inForm(COLUMN_FORM.STEEP, steepCut > 0 ? steepCut : cols.whole))
  for (const form of COLUMN_FORMS) {
    const cut = cutOf(form)
    if (cut <= 0 || form === COLUMN_FORM.STEEP) continue
    if (form === COLUMN_FORM.TURNED && cut < cols.whole) continue
    const l = inForm(form, cut)
    const c = l.columns
    if (c === null || nameStride(across(l) * cols.share, columnNeed(form, c.name, c.stack)) > 1 || squeezed(l, width, height)) continue
    if (form !== COLUMN_FORM.TURNED || across(l) >= TURNED_KEEP * steepShown) return l
  }
  return inForm(COLUMN_FORM.STEEP, Math.max(steepCut, 0))
}

/**
 * `f` with the bands that do not fit at a size dropped whole, each judged with the bands of names at
 * their names' reserve. Under DATA's least height the legend goes first, then the colour bar, BOTTOM
 * and TOP, the outermost first; under its least width LEFT and the labels reaching past DATA's sides
 * go together. Over an aspect-held DATA the colour bar stands instead on a plot at least
 * COLORBAR_FROM times its band, and the names bands stand as namesFit places them, never without the
 * colour bar: the picture reads as one, its key first. The legend takes the height of the layout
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
  const keyed = keyHeight(cb)
  // In a plot of fixed aspect the key stands with its unit only: where its title fits, never bare.
  const keyFits = cb !== null && cb.title <= width - 2 * PAD_SIDE
  if (f.aspect > 0 && cb !== null && (height < COLORBAR_FROM * keyed || !keyFits)) fit = { ...fit, colorbar: null }
  const least = f.minDataHeight
  if (least > 0 && fit.legend !== null && data(fit, 3) < least) fit = { ...fit, legend: null }
  if (f.aspect === 0 && least > 0 && fit.colorbar !== null && data(fit, 3) < least) fit = { ...fit, colorbar: null }
  const bare = { ...fit, top: 0, bottom: 0, left: 0, leftTitle: 0, spillLeft: 0, spillRight: 0 }
  if (f.aspect > 0) {
    if (fit.rows !== null || fit.columns !== null) {
      // The key comes in first, then the names with their axes' titles: the colour bar and the titles
      // take at most 1 / NAMES_FROM of the plot together, or less where the cells keep TITLED_CELL
      // a row under them.
      const titles = AXIS_TITLE_GAP + TITLE_LINE
      const count = (fit.rows ?? fit.columns)?.widths.length ?? 1
      // Two to four names come in with the key or after it; more come in a step after it (it stands
      // at a plot STAGE_STEP smaller), so the two never make one morph.
      const few = count <= UPRIGHT_MOST
      const nameless = { ...bare, rows: noNames(fit.rows), columns: noNames(fit.columns), stretchWide: 1, stretchTall: 1 }
      const keyedOk = f.colorbar === null || (fit.colorbar !== null && (few || height >= STAGE_STEP * COLORBAR_FROM * keyed))
      const titled = keyedOk && width >= NAMES_FROM * titles && (height >= NAMES_FROM * (keyed + titles) || data(nameless, 3) - titles >= TITLED_CELL * count)
      return shownRows(namesFit(fit, width, height, titled, fit.colorbar === null ? keyed : 0), width, height)
    }
    if (f.colorbar !== null && fit.colorbar === null) return bare
    // Without names the axis bands stand whole, or go together under DATA's least size.
    return data(fit, 2) >= f.minDataWidth && data(fit, 3) >= least && !squeezed(fit, width, height) ? fit : bare
  }
  if (least > 0 && fit.bottom > 0 && data(fit, 3) < least) fit = { ...fit, bottom: 0 }
  if (least > 0 && fit.top > 0 && data(fit, 3) < least) fit = { ...fit, top: 0 }
  if (f.minDataWidth > 0 && horizontalBands(fit) && data(fit, 2) < f.minDataWidth) fit = { ...fit, left: bare.left, leftTitle: 0, spillLeft: 0, spillRight: 0 }
  return fit
}

const NO_DROPS = new Float64Array(0)
/** The least row pitch (content px) under the axis titles and the key at which the names come in, whatever the share they take. */
const TITLED_CELL = 24
/** The growth of a side over which DATA stretches its way from square, once that side's names stand whole. */
const STRETCH_SPAN = 1.5
/** The halvings that find the size from which a layout holds (firstFrom). */
const SIDE_HALVINGS = 10
/** The most of the height a steep header takes: less than the rows' NAMES_SHARE, which spell the same names out level. */
const HEADER_SHARE = 0.29
/** The most of their side the cells give up in the step a name lengthens; the rest they leave it ahead (runAhead). */
const CELLS_GIVE = 0.04
/** How far from the room held for the names to the names as drawn the group is centred (placeFrame), 0 to 1. */
const INK_SHARE = 0.6
/** The most the group stands off the centre of what is drawn, a share of the plot's side. */
const OFF_MOST = 0.009
/** The upright header forms, the best read first. */
const UPRIGHT_FORMS = [COLUMN_FORM.ONE, COLUMN_FORM.TWO]
/** How much wider for its row than DATA's stretch an upright header may leave a column, its height taken from the rows. */
const UPRIGHT_OVER = 1.125
/** The least share of the width a steep header leaves the cells that turned names keep them. */
const TURNED_KEEP = 0.9
/** The line over DATA the row title takes as a stub head where no column names stand (content px). */
const STUB_LINE = TICK_LABEL_GAP + TEXT_SIZE
/** The cell (content px) the names take their whole run beside, once the cells hold it: room past it goes to the names first. */
const ROOMY_CELL = 18
/** The most columns that take an upright header only: two to four names turned read as a header forced. */
const UPRIGHT_MOST = 4
/** The line (content px) two to four names stand at where they run longer still: shorter ones are never cut. */
const FEW_LINE = 80
/** The least share of their unnamed size the cells keep as two to four names come in. */
const FEW_KEEP = 0.9

/**
 * The names bands over an aspect-held DATA at a size: `f` with the bands that stand, or with none
 * where none do or may yet (`titled`). `keyAhead` is the height a key still to come will take: the
 * cells never stretch into it.
 *
 * The rules, in order of rank:
 * 1. A band reads its own side: row names the width, column names the height (upright ones their
 *    column's width too). It takes room from that side only.
 * 2. Growth only adds: a name, a longer cut or a finer stride that stood stays. The one exception is
 *    a 45 degree header, which a plot grown in height alone may turn steep.
 * 3. The plot's shape sets the cells' shape, before any name stands.
 * 4. One AOI, one string: two axes that cut the same names cut them alike, and every cut reads as
 *    its own AOI.
 */
function namesFit(f: FrameLayout, width: number, height: number, titled = true, keyAhead = 0): FrameLayout {
  const rows = f.rows
  const cols = f.columns
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  const channels = new Float32Array(KIT_CHANNEL)
  const data = (l: FrameLayout, k: 2 | 3): number => {
    placeFrame({ frame: l }, width, height, 1, boxes, channels)
    return boxValue(boxes, BOX.DATA, k)
  }
  const spillRight = Math.max(f.spillRight - (cols?.spill ?? 0), 0)
  const bare: FrameLayout = {
    ...f,
    rows: noNames(rows),
    columns: noNames(cols),
    left: rows === null ? f.left : 0,
    top: cols !== null && cols.side === 'top' ? 0 : f.top,
    bottom: cols !== null && cols.side === 'bottom' ? 0 : f.bottom,
    spillRight,
    stretchWide: 1,
    stretchTall: 1,
  }
  const open = { ...bare, aspect: 0, maxDataWidth: 0, maxDataHeight: 0 }
  const freeW = data(open, 2)
  const freeH = data(open, 3)
  const rowCount = (rows ?? cols)?.widths.length ?? 0
  const colCount = (cols ?? rows)?.widths.length ?? 0
  const few = rowCount <= UPRIGHT_MOST
  const stub = rows !== null && cols !== null && cols.side === 'top' && rows.title > 0
  // Five names and more under a header on top: each band comes in where its least cut takes at most
  // BAND_FROM of its side (rowsFrom, headerFrom).
  const staged = rows !== null && cols !== null && cols.side === 'top' && !few

  // The row names' room.
  const rowTitle = rows === null || stub ? 0 : titleRoomOf(rows)
  const rowsFreeAt = (w: number) => Math.min(Math.max(Math.min(NAMES_SHARE * w, freeW + w - width - f.minDataWidth), freeW + w - width - ROOMY_CELL * colCount), SIDE_SHARE * w - TICK_LABEL_GAP) - rowTitle
  const rowsFree = rowsFreeAt(width)
  // The column names' room along a steep header.
  const colTitle = cols === null ? 0 : titleRoomOf(cols) + TICK_LABEL_GAP
  const colsFreeAt = (h: number) => Math.min(Math.max(Math.min(HEADER_SHARE * h, freeH + h - height - f.minDataHeight), freeH + h - height - ROOMY_CELL * rowCount), SIDE_SHARE * h) - colTitle
  const colsFree = colsFreeAt(height)
  const rowsIn = staged ? rowsFrom(rows) : 0
  const colsIn = staged ? headerFrom(cols, f.colorbar) : 0
  // The longest run of row names: from their coming they lengthen by no more than the width grows and the cells give.
  const rowsHeld = (w: number) => (rows !== null && staged ? Math.min(rowsFreeAt(w), leastCut(rows) + Math.max(w - rowsIn, 0) + CELLS_GIVE * w) : rowsFreeAt(w))

  const layout = (rb: NamesBand | null, left: number, cb: NamesBand | null, deep: number, wide: number, tall: number): FrameLayout => ({
    ...bare,
    rows: rb,
    columns: cb,
    left: rb === null ? bare.left : left,
    top: cb !== null && cb.side === 'top' ? deep : bare.top,
    bottom: cb !== null && cb.side === 'bottom' ? deep : bare.bottom,
    spillRight: spillRight + (cb?.spill ?? 0),
    stretchWide: wide,
    stretchTall: tall,
  })
  const none = (wide: number, tall: number): FrameLayout => ({ ...bare, stretchWide: wide, stretchTall: tall })

  if (few) {
    // Two to four names stand on both axes or on neither, upright: on one line where both axes hold
    // them whole, else on two. Only a line longer than FEW_LINE is ever cut.
    const fit = (form: number, wide: number, tall: number): FrameLayout => {
      const cb = cols === null ? null : namesAt(cols, Math.ceil(cols.whole), cols.stub, form)
      const rb = rows === null ? null : namesAt(rows, lineCut(rows, rowsFree, form), stub, form)
      return layout(rb, rb === null ? 0 : rowsRoom(rb), cb, cb === null ? 0 : columnsRoom(cb), wide, tall)
    }
    const pitch = (l: FrameLayout) => (cols === null ? Infinity : data(l, 2) * cols.share - COLUMN_PAD)
    const flat = fit(COLUMN_FORM.TWO, 1, 1)
    // Each way from the side at which that way's names went whole on two lines.
    const cap = (share: number, side: number, free: number) => (share > 0 ? Math.min(share * side, free) : free)
    const wide = stretchAt(f.stretchWide, grownPast(width, w => (rows === null || rowsFreeAt(w) >= rows.wholeStack)
      && (cols === null || cap(f.maxDataWidth, w, freeW + w - width - flat.left - TICK_LABEL_GAP) * cols.share >= columnNeed(COLUMN_FORM.TWO, cols.whole, cols.wholeStack))))
    const tall = stretchAt(f.stretchTall, grownPast(height, h => rows === null || cap(f.maxDataHeight, h, freeH + h - height - flat.top - flat.bottom) * rows.share >= ROW_STACK))
    const holds = (b: NamesBand | null, line: number) => b === null || line >= Math.min(b.wholeStack, FEW_LINE)
    const unnamed = none(wide, tall)
    const two = fit(COLUMN_FORM.TWO, wide, tall)
    const line1 = fit(COLUMN_FORM.ONE, wide, tall)
    const level = (rows === null || rowsFree >= rows.whole) && (cols === null || pitch(line1) >= cols.whole)
    // They come once every line stands and the cells keep FEW_KEEP of their size beside them.
    const stands = titled && holds(rows, rowsFree) && holds(cols, pitch(two)) && ([2, 3] as const).every(k => data(level ? line1 : two, k) >= FEW_KEEP * data(unnamed, k))
    if (!stands) return unnamed
    if (level) return line1
    return two.columns === null ? two : { ...two, columns: namesAt(two.columns, lineCut(two.columns, pitch(two), COLUMN_FORM.TWO), two.columns.stub, COLUMN_FORM.TWO) }
  }

  // A plot drawn wider gets wider cells, as its width grows past the one the row names stand whole in,
  // whether they stand yet or not; one drawn taller gets taller cells at once.
  const wide = stretchAt(f.stretchWide, rows === null ? STRETCH_SPAN : grownPast(width, w => rowsFreeAt(w) >= rows.whole))
  // They stretch only into what their bands' names, whole, would leave them (`deep`: the header's
  // height), so a band that comes or goes whole takes nothing back.
  const wholeLeft = rows === null ? 0 : rowsRoom(namesAt(rows, Math.ceil(rows.whole), stub, COLUMN_FORM.ONE)) + TICK_LABEL_GAP
  const wholeDeep = cols === null ? 0 : columnsRoom(namesAt(cols, Math.ceil(cols.whole), cols.stub, COLUMN_FORM.STEEP))
  const spread = (l: FrameLayout, deep = wholeDeep, across = Infinity): FrameLayout => ({
    ...l,
    stretchWide: Math.min(wide, Math.max(Math.min(freeW - wholeLeft, across) / data(l, 2), 1)),
    stretchTall: Math.min(f.stretchTall, Math.max((freeH - deep - keyAhead) / data(l, 3), 1)),
  })
  if (!titled) return spread(bare)

  const rowsOn = rows !== null && rowsFree >= leastCut(rows) && width >= rowsIn
  const colsOn = cols !== null && colsFree >= leastCut(cols) && height >= colsIn
  // A band as it stands in a form, at the longest cut its side holds (longestCut), and the size the
  // cells leave it: they make way for the next cut ahead of it (runAhead). Every test of a band reads
  // its own side alone and only eases as that side grows: a plot that grows either way never takes a
  // name back, and one zoomed at a fixed shape never flickers as its sides step in turn. One AOI, one
  // string: bands that cut the same names take the shorter cut of the two.
  const one = staged && sameNames(rows, cols)
  const stand = (b: NamesBand, form: number): { band: NamesBand; size: number } => {
    const across = b.side === 'left'
    const [side, held, peer] = across ? [width, rowsHeld, colsFree] : [height, colsFreeAt, rowsHeld(width)]
    const at = (cut: number) => namesAt(b, cut, across ? stub : b.stub, form)
    const own = longestCut(b, held(side))
    const band = at(one && own < b.whole ? Math.min(own, longestCut(b, peer)) : own)
    return { band, size: (across ? rowsRoom : columnsRoom)(at(own)) + runAhead(b, own, side, held) }
  }

  // Upright names, the best read, wherever each column holds its name whole, under the same test of
  // the header's share at the height they take themselves: a wide plot names its columns long before
  // it is tall enough for a steep header.
  if (cols !== null && (rows === null || rowsOn)) {
    for (const form of UPRIGHT_FORMS) {
      const c = namesAt(cols, Math.ceil(cols.whole), cols.stub, form)
      const deep = columnsRoom(c)
      if (c.depth > colsFree + TICK_LABEL_GAP || (staged && deep > BAND_FROM * (height - headerPads(f.colorbar)))) continue
      const r = rows === null ? null : stand(rows, COLUMN_FORM.ONE)
      const fit = spread(layout(r?.band ?? null, r?.size ?? 0, c, deep, 1, 1), deep)
      // The header takes its height from the rows alone: the columns keep the width they had without it.
      const before = data(spread(layout(r?.band ?? null, r?.size ?? 0, noNames(cols), 0, 1, 1)), 2)
      const l = { ...fit, stretchWide: fit.stretchWide * Math.min(Math.max(before / data(fit, 2), 1), UPRIGHT_OVER) }
      if (data(l, 2) * cols.share >= columnNeed(form, c.name, c.stack) && !squeezed(l, width, height)) return l
    }
  }

  if (!rowsOn && !colsOn) return spread(bare)
  if (rows !== null && cols !== null && !(rowsOn && colsOn)) {
    // A band alone stands as it will when the other comes in, so that coming thins
    // nothing: at the stride it has where the plot, grown on both sides, brings the other.
    const grow = 1.001 + Math.max(rowsIn / width - 1, colsIn / height - 1, 0)
    const over = rowsOn
      ? (b: NamesBand, left: number): FrameLayout => ({ ...layout(b, left, bare.columns, 0, 1, 1), top: stub ? STUB_LINE : bare.top })
      : (b: NamesBand, deep: number): FrameLayout => layout(bare.rows, 0, b, deep, 1, 1)
    const s = rowsOn
      ? stand(rows, COLUMN_FORM.ONE)
      : stand(cols, COLUMN_FORM.STEEP)
    const l = spread(over(s.band, s.size))
    const [sr, sc] = grow > 1.001 ? strides(namesFit(f, width * grow, height * grow), width * grow, height * grow) : strides(l, width, height)
    return spread(over({ ...s.band, minStride: Math.max(rowsOn ? sr : sc, 1) }, s.size))
  }

  if (cols === null) {
    if (rows === null) return spread(bare)
    const over = (b: NamesBand, left: number) => layout(b, left, null, 0, 1, 1)
    const r = stand(rows, COLUMN_FORM.ONE)
    return spread(over(r.band, r.size))
  }
  const r = rows === null ? null : stand(rows, COLUMN_FORM.ONE)
  const rb = r?.band ?? null
  const left = r?.size ?? 0
  const c = stand(cols, COLUMN_FORM.STEEP)
  const square = layout(rb, left, c.band, c.size, 1, 1)
  // Turned 45 degrees where every name has its line and the overhang leaves the cells TURNED_KEEP of
  // their width; under a steep header they stretch across only as far as that turn would keep it.
  const across = data(square, 2)
  const turned = namesAt(cols, Math.ceil(cols.whole), cols.stub, COLUMN_FORM.TURNED)
  if (turned.depth <= colsFree + TICK_LABEL_GAP) {
    const turn = layout(rb, left, turned, columnsRoom(turned), 1, 1)
    const l = spread(turn, columnsRoom(turned))
    if (data(l, 2) * cols.share >= columnNeed(COLUMN_FORM.TURNED, turned.name, turned.stack) && !squeezed(l, width, height)
      && data(turn, 2) >= TURNED_KEEP * across) return l
  }
  return spread(square, wholeDeep, (freeW - left - TICK_LABEL_GAP - turned.spill) / TURNED_KEEP)
}

/** `b` with none of its names, its title gone with them. */
function noNames(b: NamesBand | null): NamesBand | null {
  return b === null ? null : namesAt(b, 0, false)
}

/** A band's size as the centring takes it: the names as drawn, and toward the room held for them. */
function towardInk(room: number, ink: number, side: number): number {
  const lag = (1 - INK_SHARE) * (room - ink)
  return ink + Math.max(Math.min(lag, 2 * OFF_MOST * side), -2 * OFF_MOST * side)
}

/** The cut after `cut`: double it, or whole where that is less than double again. Few cuts, each worth its step. */
function nextCut(b: NamesBand, cut: number): number {
  return 4 * cut <= b.whole ? 2 * cut : Math.ceil(b.whole)
}

/** The longest cut of a band's names in `room`, from its least cut on. */
function longestCut(b: NamesBand, room: number): number {
  if (room >= b.whole) return Math.ceil(b.whole)
  let cut = Math.floor(leastCut(b))
  while (nextCut(b, cut) <= Math.min(room, b.whole)) cut = nextCut(b, cut)
  return cut
}

/**
 * The run the cells leave a band past its `cut`, on the way to the next one, but for what they give
 * in that step (CELLS_GIVE): all its side grows by, as late as that is enough. The cells stand still
 * and the longer names come into their place.
 */
function runAhead(b: NamesBand, cut: number, side: number, held: (side: number) => number): number {
  const next = nextCut(b, cut)
  const last = side + next - cut - CELLS_GIVE * side
  const holds = (v: number) => held(v) >= Math.min(next, b.whole)
  return cut >= b.whole || last <= side || !holds(last) ? 0 : last - firstFrom(side, last, holds)
}

/** The cut of two to four names in a form on a line: whole where it holds them, else the line. */
function lineCut(b: NamesBand, line: number, form: number): number {
  return line >= (form === COLUMN_FORM.TWO ? b.wholeStack : b.whole) ? Math.ceil(b.whole) : Math.floor(line)
}

/** How many times the least side at which `whole` holds a side is, from 0 (not here) to STRETCH_SPAN; `whole` holds from some side on. */
function grownPast(side: number, whole: (side: number) => boolean): number {
  if (!whole(side)) return 0
  if (whole(side / STRETCH_SPAN)) return STRETCH_SPAN
  return side / firstFrom(side / STRETCH_SPAN, side, whole)
}

/** The least value between `lo`, where `holds` is not met, and `hi`, where it is and stays met. */
function firstFrom(lo: number, hi: number, holds: (v: number) => boolean): number {
  for (let i = 0; i < SIDE_HALVINGS; i++) {
    const m = (lo + hi) / 2
    if (holds(m)) hi = m
    else lo = m
  }
  return hi
}

/** DATA's stretch one way where that side is `past` times the side its names went whole at: 1 there, `most` from STRETCH_SPAN on. */
function stretchAt(most: number, past: number): number {
  return 1 + (most - 1) * Math.min(Math.max((past - 1) / (STRETCH_SPAN - 1), 0), 1)
}

/** The stride of the row names and of the column names in a layout at a size (0 for a band without names). */
function strides(l: FrameLayout, width: number, height: number): [number, number] {
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  placeFrame({ frame: l }, width, height, 1, boxes, new Float32Array(KIT_CHANNEL))
  const r = l.rows
  const c = l.columns
  return [
    r === null || r.cut === 0 ? 0 : Math.max(nameStride(boxValue(boxes, BOX.DATA, 3) * r.share, rowNeed(r.form)), r.minStride),
    c === null || c.cut === 0 ? 0 : Math.max(nameStride(boxValue(boxes, BOX.DATA, 2) * c.share, columnNeed(c.form, c.name, c.stack)), c.minStride),
  ]
}

/**
 * `l` with its row names as wide as the names its stride shows: the group is centred on what is
 * drawn, and DATA keeps the size its bands' rooms leave it.
 */
function shownRows(l: FrameLayout, width: number, height: number): FrameLayout {
  const r = l.rows
  if (r === null || r.cut === 0 || r.form === COLUMN_FORM.TWO) return l
  const k = Math.max(strides(l, width, height)[0], 1)
  const drawn = r.drawn(r.cut).widths
  let widest = 0
  for (let i = 0; i < drawn.length; i += k) widest = Math.max(widest, drawn[i])
  return { ...l, rows: { ...r, name: Math.min(widest, r.name) } }
}

/** The width from which row names stand: their least cut, on one line under their title, takes BAND_FROM of it within the side pads. */
function rowsFrom(r: NamesBand): number {
  return (rowsRoom(namesAt(r, leastCut(r), true, COLUMN_FORM.ONE)) + TICK_LABEL_GAP) / BAND_FROM + 2 * PAD_SIDE
}

/** The height the gradient band takes with its gap to the data, 0 without one. */
function keyHeight(cb: ColorbarBand | null): number {
  return cb === null ? 0 : (cb.bar ? COLORBAR_BAND : COLORBAR_TITLE_LINE) + LEGEND_GAP
}

/** The height from which a steep column header stands: its least cut takes BAND_FROM of what the cells and it may have. */
function headerFrom(c: NamesBand, cb: ColorbarBand | null): number {
  return columnsRoom(namesAt(c, leastCut(c), false, COLUMN_FORM.STEEP)) / BAND_FROM + headerPads(cb)
}

/** The height the cells and their header never have: the top and bottom pads and the key. */
function headerPads(cb: ColorbarBand | null): number {
  return PAD_TOP + PAD_BOTTOM + keyHeight(cb)
}

/** The most of its side a names band takes where it comes in. */
const BAND_FROM = 0.25

/** Whether two bands name the same items, in order (a square matrix's rows and columns). */
function sameNames(a: NamesBand | null, b: NamesBand | null): boolean {
  return a !== null && b !== null && a.widths.length === b.widths.length && a.widths.every((w, i) => w === b.widths[i])
}

/** The shortest cut a band's names stand at: NAME_LEAST or its typical name, the shorter, and never where they no longer read apart. */
function leastCut(b: NamesBand): number {
  return Math.max(Math.min(NAME_LEAST, typicalName(b)), b.apart)
}

/** The name TYPICAL_SHARE of a band's names fit in. */
function typicalName(b: NamesBand): number {
  if (b.widths.length === 0) return b.whole
  const sorted = Float64Array.from(b.widths).sort()
  return sorted[Math.floor(TYPICAL_SHARE * (sorted.length - 1))]
}
const TYPICAL_SHARE = 0.8

/**
 * The frame's boxes at a size in content pixels and content scale 1, with the bands that stand
 * there and the form of column names (fitFrame), for decide (the data's length along an axis,
 * the legend's room). Allocates; never call it from place.
 */
export function frameBoxes(f: FrameLayout, width: number, height: number, channels = new Float32Array(KIT_CHANNEL)): Float32Array {
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  placeFrame({ frame: fitFrame(f, width, height) }, width, height, 1, boxes, channels)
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

/** Whether placeFrame would shrink a band at this size: the sides past SIDE_SHARE of the width, column names past NAMES_SHARE of the height. */
function squeezed(f: FrameLayout, width: number, height: number): boolean {
  const left = Math.max(f.left > 0 ? f.left + TICK_LABEL_GAP : 0, f.spillLeft)
  const cols = f.columns
  return left + f.spillRight > SIDE_SHARE * width || f.top > SIDE_SHARE * height || (cols !== null && cols.side === 'bottom' && f.bottom > SIDE_SHARE * height)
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
