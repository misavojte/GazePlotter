// The frame: the named boxes of a plot and the one place function that puts them, shared by every
// kit. decide fills a FrameLayout (measured widths, which bands exist); place calls placeFrame.
//
//   PAD_TOP
//   TOP           header for column names, upright or turned, at most SIDE_SHARE of the height
//   LEFT | DATA   LEFT holds row names or tick labels and the turned title, layout.left, a gap
//                 before the data; DATA is what is left, fitted to an aspect or capped in height.
//                 X_AXIS and Y_AXIS share DATA's rectangle. LEFT and the labels reaching past
//                 DATA's sides take at most SIDE_SHARE of the width together.
//   BOTTOM        tick labels, column names and the title, under DATA and as wide; column names
//                 there take at most SIDE_SHARE of the height
//   COLORBAR      the slim gradient bar, centred under DATA with its two values beside it
//   LEGEND        the categorical key, as wide as the plot less its sides
//   PAD_BOTTOM
//   COLUMNS       where column names may stand: the top or bottom band from a gap left of DATA to
//                 the plot's right edge, so a turned name fades at the sheet's edge, never inside it
//
// Two steps, as everywhere in the engine. decide picks the frame that stands at its stepped size
// (fitFrame): which bands give way to DATA's least size, each band whole or dropped, each axis
// title whole, without its qualifiers or absent with its room, and whether column names stand
// upright or turned. place puts that frame at the exact size by + - * / min max, the group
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
export function headerDepth(form: number, name: number): number {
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

/** The least pitch of columns at which each name in a form has its room: a line's along or across the column, read level its neighbours' clearance (`spacing`) and a pad. */
export function columnNeed(form: number, spacing: number): number {
  if (form === COLUMN_FORM.TURNED) return NAME_PITCH * Math.SQRT2
  if (form === COLUMN_FORM.STEEP) return NAME_PITCH
  return spacing + COLUMN_PAD
}

/**
 * A names band at a cut (content px; 0 for none), its title in the corner or not (`stub`) and gone
 * with its names unless it stands alone (`titled`), in `form` (COLUMN_FORM): the widest name, the
 * clearance level names need, the header's depth and the turned names' reach past DATA's right at that
 * cut. As wide as every name at the cut, whatever the stride, so a change of stride moves nothing.
 */
export function namesAt(b: NamesBand, cut: number, stub: boolean, form = b.form, titled = cut > 0): NamesBand {
  const named = cut > 0
  const drawn = named ? b.drawn(cut) : null
  const name = drawn === null ? 0 : Math.min(b.whole, cut, b.side === 'left' && form === COLUMN_FORM.TWO ? drawn.stackWidest : drawn.widest)
  return {
    ...b,
    cut,
    stub,
    titled,
    form,
    name,
    spacing: drawn === null ? 0 : form === COLUMN_FORM.ONE ? drawn.oneApart : drawn.twoApart,
    seat: name,
    depth: named ? headerDepth(form, name) : 0,
    spill: named && form === COLUMN_FORM.TURNED && b.side !== 'left' ? Math.max(name * Math.SQRT1_2 - NAME_PITCH / 2, 0) : 0,
  }
}

/** A names axis title's room: its gap and line, or nothing for none. */
const titleRoomOf = (b: NamesBand): number => (b.title > 0 ? AXIS_TITLE_GAP + TITLE_LINE : 0)

/** layout.left for row names: the names and the turned title beside them, or the names alone under a stub head as wide as both, or the turned title alone, its baseline as far from DATA as a name's; none without a title or names. */
export function rowsRoom(b: NamesBand): number {
  if (b.cut === 0) return b.titled ? TEXT_SIZE : 0
  return b.stub ? Math.max(b.name, b.title) : b.name + titleRoomOf(b)
}

/** layout.top or layout.bottom for column names: the header and the title's line; at a cut of 0 the line of a title that stands over DATA alone. */
export function columnsRoom(b: NamesBand): number {
  if (b.cut === 0 && b.titled && b.side === 'top') return STUB_LINE
  if (b.cut === 0 || b.title === 0) return b.depth
  if (b.side === 'bottom') return b.depth + titleRoomOf(b)
  return Math.max(b.depth, headerDepth(b.form, b.seat) + AXIS_TITLE_GAP + TEXT_SIZE)
}

/** The most of the width the left band and the labels reaching past DATA's sides take together: past it they shrink by one factor. */
export const SIDE_SHARE = 0.45
/** Over an aspect-held DATA the colour bar's band (its gap included) stands only on a plot at least COLORBAR_FROM times its height. */
export const COLORBAR_FROM = 4
/** The most of the plot's height the categorical legend takes. */
export const LEGEND_SHARE = 1 / 3
/** LEFT reaches this far above and below DATA, content px, so the first and last row's name keeps its ascenders. */
export const NAME_EDGE = NAME_PITCH / 2

/**
 * The gradient band: the line of the bar and its values, a gap, the title line under them, as an
 * axis's title stands under its values (content px). The bar meets the data; a band whose title does
 * not stand gives up the gap and the title line (keyBand), as an axis gives up its title's.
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

/**
 * The items named at a stride: every stride-th and always the last, so both ends of an axis read as
 * what they are. A name nearer the last than its need (content px, `pitch` apart) gives way to it.
 */
export function namedItems(count: number, stride: number, pitch: number, need: number): number[] {
  const items: number[] = []
  if (stride === 0 || count === 0) return items
  const last = count - 1
  for (let i = 0; i < last; i += stride) if (last - i >= stride || (last - i) * pitch >= need) items.push(i)
  items.push(last)
  return items
}

/** The categorical legend's height against its width, from legend.ts (decideLegend). Content px. */
export interface LegendBand {
  /** Height when every group is one column; in a fitted frame (fitFrame), the height that stands. */
  readonly height: number
  /** Widths where a column more lowers the row count, ascending. */
  readonly dropAt: Float64Array
  /** The height of each count of whole rows, ascending: of the one-column layout, then of the layout from each dropAt on. */
  readonly rows: readonly Float64Array[]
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
  /**
   * Width of its title without qualifiers: in a plot of fixed aspect the band stands only where that
   * fits. In a fitted frame (fitFrame), of the title that stands; 0 for none, the band then without its title line.
   */
  readonly title: number
  /** Width of its title whole. */
  readonly titleWhole: number
}

/** A band's names as drawn at a cut, content px. A cut ends on a whole word, so a name may be well short of it. */
export interface DrawnNames {
  readonly widths: Float64Array
  readonly widest: number
  /** The widest line of the names on two lines. */
  readonly stackWidest: number
  /** The spacing of centres at which level names on one line, and on two, keep clear of their neighbours and of the plot's edge. */
  readonly oneApart: number
  readonly twoApart: number
}

/** Names beside DATA, from names.ts (namesBand). Content px. */
export interface NamesBand {
  readonly side: 'left' | 'top' | 'bottom'
  /** Each name's width at its whole run, in order. */
  readonly widths: Float64Array
  /** The shortest cut at which every name reads apart from the others (names.ts, cutAll). */
  readonly apart: number
  /** Width of the ellipsis a cut name ends in or runs about: the part of the cut that tells nothing. */
  readonly ellipsis: number
  /** The widest name at its whole run. */
  readonly whole: number
  /** The names at a cut: the band takes the room of what it draws. */
  readonly drawn: (cut: number) => DrawnNames
  /**
   * The run the names are cut to, content px; 0 for none. A kit's band starts at
   * NAME_MAX (the whole run); over an aspect-held DATA the frame picks it (bestFrame).
   */
  readonly cut: number
  /**
   * Row names under a column header on top: their title stands upright in the corner the header
   * leaves, over the names, as a table's stub head; else turned at LEFT's outer edge. Column names
   * none of which stand beside that stub head: their title stands on its line, over DATA.
   */
  readonly stub: boolean
  /** Whether the axis's title stands: with its names, or alone, so the reader has both directions wherever one axis is named. */
  readonly titled: boolean
  /** The widest line of the names in their form, at the cut that stands (0 for none). */
  readonly name: number
  /** The spacing of centres at which level column names keep clear of their neighbours (DrawnNames). */
  readonly spacing: number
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
  /** The run of names a column header's title stands over: the longest of those under it, or the widest of all (titleSeat). */
  readonly seat: number
}

/**
 * The run of names the header's title stands over at a DATA width: the longest name shown within
 * the title's own width and an em beside it, so a long name elsewhere does not lift the title, and
 * at least the shorter of the nearest names on either side, so it never stands enclosed among them.
 * In steps of a line, so it moves seldom; a wider DATA spreads the names and only lowers it. Over
 * names read level, the widest.
 */
function titleSeat(b: NamesBand, dw: number): number {
  if (b.form !== COLUMN_FORM.STEEP || b.cut === 0 || b.title === 0) return b.name
  const n = b.widths.length
  const pitch = dw * b.share
  const need = needOf(b)
  const drawn = b.drawn(b.cut).widths
  const reach = b.title / 2 + TEXT_SIZE + NAME_PITCH / 2
  let most = 0
  let leftOf = 0
  let rightOf = 0
  for (const i of namedItems(n, nameStride(pitch, need), pitch, need)) {
    const off = ((i + 0.5) / n - 0.5) * dw
    if (Math.abs(off) < reach) most = Math.max(most, drawn[i])
    else if (off < 0) leftOf = drawn[i]
    else if (rightOf === 0) rightOf = drawn[i]
  }
  most = Math.max(most, Math.min(leftOf, rightOf))
  return Math.min(Math.ceil((most + TITLE_CLEAR) / NAME_PITCH) * NAME_PITCH, b.name)
}

/** The least clearance of the title over the names it stands over, beside its own gap: half a line. */
const TITLE_CLEAR = TEXT_SIZE / 2

/** What place needs to know, filled by decide from the input alone. Lengths in content px. */
export interface FrameLayout {
  /** Width of LEFT's labels, before the gap to the data; 0 for no left band. Row names bring their title's room (rowsRoom). */
  readonly left: number
  /**
   * Runs of the axis titles shown, content px, 0 for none: the turned one at LEFT's outer edge and
   * the one under BOTTOM's labels. Each holds its line beside its band only while it stands. Set by
   * fitFrame from `titles`, never by a kit.
   */
  readonly leftTitle: number
  readonly bottomTitle: number
  /** The runs of the bottom and the left axis title (axisTitle). The colour bar's title is its band's. */
  readonly titles: FrameTitles
  /** Depth of the header for turned names; 0 for none. */
  readonly top: number
  /** Height of BOTTOM's labels or names, without the title; 0 for none. */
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
  /** The least DATA at which the texts in the cells fit; 0 for none. */
  readonly textWidth: number
  readonly textHeight: number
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

/** An axis title's run whole and without its qualifiers, content px; 0 and 0 for none. */
export interface TitleRuns {
  readonly whole: number
  readonly bare: number
}

export interface FrameTitles {
  readonly bottom: TitleRuns
  readonly left: TitleRuns
}

const NO_TITLE: TitleRuns = { whole: 0, bare: 0 }
/** The line an axis title takes beside its band, with its gap to the labels. */
const TITLE_ROOM = AXIS_TITLE_GAP + TITLE_LINE
/** LEFT's width with the title shown, and BOTTOM's height, before the gap to the data, content px. */
const leftBand = (f: FrameLayout): number => f.left + (f.leftTitle > 0 ? TITLE_ROOM : 0)
const bottomBand = (f: FrameLayout): number => f.bottom + (f.bottomTitle > 0 ? TITLE_ROOM : 0)

/** A layout with nothing but the pads: the start of a kit's own. */
export const BARE_FRAME: FrameLayout = {
  left: 0, leftTitle: 0, bottomTitle: 0, top: 0, bottom: 0, spillLeft: 0, spillRight: 0, aspect: 0, stretchWide: 1, stretchTall: 1, textWidth: 0, textHeight: 0, maxDataWidth: 0, maxDataHeight: 0, minDataWidth: 0, minDataHeight: 0,
  rows: null, columns: null, colorbar: null, legend: null, titles: { bottom: NO_TITLE, left: NO_TITLE },
}

/**
 * `f` with each axis title in the form that fits its room at a size: whole, else without its
 * qualifiers, else none (a cut title would cut its unit). The turned left title's room runs from the
 * top pad down to the legend, or to the bottom pad, read with the bottom title held whole; the bottom
 * title's is centred on DATA, as wide as twice its centre's distance to the nearer side pad, read
 * beside the left title as it stands and the row names at their reserve. A title given up gives its
 * line to DATA, so the group stays centred on what is drawn.
 */
function fitTitles(f: FrameLayout, width: number, height: number): FrameLayout {
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  const channels = new Float32Array(KIT_CHANNEL)
  const placed = (l: FrameLayout): FrameLayout => {
    const fit = bandsAt(l, width, height)
    placeFrame({ frame: fit }, width, height, 1, boxes, channels)
    return fit
  }
  const shown = (t: TitleRuns, room: number): number => (t.whole <= room ? t.whole : t.bare <= room ? t.bare : 0)
  const held = placed({ ...f, leftTitle: f.titles.left.whole, bottomTitle: f.titles.bottom.whole })
  const start = held.legend === null ? height - PAD_BOTTOM : boxValue(boxes, BOX.LEGEND, 1)
  const leftTitle = shown(f.titles.left, start - PAD_TOP)
  // Beside row names at their reserve, not at the cut they stand at: names that give way never bring the title.
  const beside = placed({ ...f, leftTitle, bottomTitle: f.titles.bottom.whole })
  placeFrame({ frame: { ...beside, rows: f.rows, left: f.left } }, width, height, 1, boxes, channels)
  const cx = boxValue(boxes, BOX.BOTTOM, 0) + boxValue(boxes, BOX.BOTTOM, 2) / 2
  return { ...f, leftTitle, bottomTitle: shown(f.titles.bottom, 2 * Math.min(cx - PAD_SIDE, width - PAD_SIDE - cx)) }
}

/**
 * How far the bar's centre stands right of the plot's centre, content px: the group of its end
 * values (with their caps) and the bar is centred, so the bar shifts by half their difference. Its
 * title, centred on the plot, is drawn back by this.
 */
export function colorbarShift(cb: ColorbarBand): number {
  const low = cb.low + COLORBAR_VALUE_GAP + (cb.below ? COLORBAR_CAP : 0)
  const high = cb.high + COLORBAR_VALUE_GAP + (cb.above ? COLORBAR_CAP : 0)
  return (low - high) / 2
}

/** Height of the categorical legend at a width, content px: the rows of the column count that fits there, as many as stand whole in `room`. */
export function legendHeightAt(band: LegendBand, width: number, room: number): number {
  let h = 0
  for (const rows of legendRowsAt(band, width)) if (rows <= room) h = rows
  return h
}

/** The heights of each count of whole rows of the column count that fits a width, ascending. */
function legendRowsAt(band: LegendBand, width: number): Float64Array {
  let at = 0
  while (at < band.dropAt.length && band.dropAt[at] <= width) at++
  return band.rows[at]
}

/** `l` with a fitted legend of a height, none at 0. */
function withLegend(l: FrameLayout, height: number): FrameLayout {
  return { ...l, legend: height > 0 ? { height, dropAt: NO_DROPS, rows: [] } : null }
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
  const left = leftBand(f)
  const leftGap = left > 0 ? nameGap : 0
  const leftWhole = Math.max(left * cs + leftGap, f.spillLeft * cs)
  const sides = leftWhole + f.spillRight * cs
  const share = sides > SIDE_SHARE * width ? (SIDE_SHARE * width) / sides : 1
  const leftW = leftWhole * share
  const rightW = f.spillRight * cs * share
  // The vertical bands: TOP and a BOTTOM of column names under SIDE_SHARE of the height, the
  // colour bar with its gap, the legend's rows under LEGEND_SHARE with its gap.
  const cols = f.columns
  const topH = Math.min(f.top * cs, SIDE_SHARE * height)
  const bottomH = cols !== null && cols.side === 'bottom' ? Math.min(bottomBand(f) * cs, SIDE_SHARE * height) : bottomBand(f) * cs
  const colorbarH = f.colorbar === null ? 0 : keyBand(f.colorbar) * cs + gap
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
  // (bestFrame): the group is centred between the two, INK_SHARE of the way to what is drawn and
  // within OFF_MOST of the side, so a longer cut's coming slides it little and it stands close to
  // the centre before.
  const inkW = f.aspect > 0 && f.rows !== null && f.rows.titled ? rowsRoom(f.rows) * cs + nameGap : leftW
  const inkT = f.aspect > 0 && cols !== null && cols.side === 'top' && cols.cut > 0 ? columnsRoom(cols) * cs : topH
  const dx = (width - dw + towardInk(leftW, inkW, width) - rightInk) / 2
  const dy = (height - dh + towardInk(topH, inkT, height) - belowH) / 2
  setBox(boxes, BOX.DATA, dx, dy, dw, dh)
  setBox(boxes, BOX.X_AXIS, dx, dy, dw, dh)
  setBox(boxes, BOX.Y_AXIS, dx, dy, dw, dh)
  setBox(boxes, BOX.UNIT, dx, dy, dw, dh)
  // LEFT: what holds DATA off its left, less the gap, NAME_EDGE beyond DATA above and below so
  // the first and last row's name keeps its ascenders. Without a left band, DATA's left edge.
  const edge = left > 0 ? NAME_EDGE * cs : 0
  const leftX = left === 0 ? dx : dx - inkW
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
  } else {
    // The bar is always its share of DATA, the group of values and bar centred on the plot; under an
    // aspect-held DATA with names, centred under DATA. A title longer than DATA ends with it and runs
    // under the row names; longer than both, it is centred under them, and never leaves the plot.
    const named = f.aspect > 0 && (f.rows !== null || cols !== null)
    const title = cb.title * cs
    const bar = COLORBAR_SHARE * dw
    const under = !named ? width / 2 : title <= dw ? dx + dw / 2 : title <= dx + dw - leftX ? dx + dw - title / 2 : (leftX + dx + dw) / 2
    const mid = Math.max(Math.min(under, width - side - title / 2), side + title / 2)
    setBox(boxes, BOX.COLORBAR, mid - bar / 2 + colorbarShift(cb) * cs, bandTop + COLORBAR_BAR_TOP * cs, bar, COLORBAR_BAR * cs)
  }
  const legendTop = below + bottomH + colorbarH + gap
  if (f.legend === null) {
    setBox(boxes, BOX.LEGEND, side, below + bottomH + colorbarH, 0, 0)
  } else {
    setBox(boxes, BOX.LEGEND, side, legendTop, roomW, legendH)
  }

  // The left title's start stays above the legend, or the bottom pad, and its far end under the top pad:
  // centred while it fits, it moves down or up; longer than that room, it starts above the bands.
  const run = Math.max(f.leftTitle, f.rows === null || f.rows.stub || !f.rows.titled ? 0 : f.rows.title) * cs
  const start = f.legend === null ? floor : Math.min(legendTop, floor)
  const centre = dy + dh / 2
  const at = Math.min(Math.max(centre + run / 2, padTop + run), start)
  channels[CHANNEL.TURN_UP + 1] = run > 0 ? Math.max((at - centre) / (run / 2), 0) : 1
}

/**
 * The frame that stands at a size (content px, decide's stepped size): `f` with its axis titles in
 * the form that fits (fitTitles), the bands that do not fit dropped whole, a title with its band,
 * and column names in the form that stands (fitBands; over an aspect-held DATA the names and the key
 * of the best score, bestFrame). Between two sizes the board morphs the boxes.
 */
export function fitFrame(f: FrameLayout, width: number, height: number): FrameLayout {
  return bandsAt(fitTitles(f, width, height), width, height)
}

/** `f` with its bands and column names as they stand at a size, its titles as given. */
function bandsAt(f: FrameLayout, width: number, height: number): FrameLayout {
  const fit = fitBands(f, width, height)
  const cols = fit.columns
  if (f.aspect > 0 || cols === null || cols.name === 0 || (cols.side === 'top' ? fit.top : fit.bottom) === 0) return fit
  return columnForm(fit, cols, () => cols.cut, width, height)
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
    if (c === null || nameStride(across(l) * cols.share, needOf(c)) > 1 || squeezed(l, width, height)) continue
    if (form !== COLUMN_FORM.TURNED || across(l) >= TURNED_KEEP * steepShown) return l
  }
  return inForm(COLUMN_FORM.STEEP, Math.max(steepCut, 0))
}

/**
 * `f` with the bands that do not fit at a size dropped whole, each judged with the bands of names at
 * their names' reserve, and DATA's least size never under LEAST_DATA. Under DATA's least height the
 * bottom title goes first, under its least width the left title; then the legend gives up rows, the
 * whole legend only where not one row leaves DATA its least height; then the colour bar, BOTTOM and
 * TOP, the outermost first; under its least width LEFT and the labels reaching past DATA's sides go
 * together. Over an aspect-held DATA with names the key and the names stand as bestFrame weighs them;
 * without names the colour bar stands on a plot at least COLORBAR_FROM times its band, the axis bands
 * never without it. The legend takes the height of the rows decideLegend shows at this width (within
 * LEGEND_SHARE of the height), so DATA has what the rows left out would take.
 */
function fitBands(f: FrameLayout, width: number, height: number): FrameLayout {
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  const channels = new Float32Array(KIT_CHANNEL)
  const data = (layout: FrameLayout, k: 2 | 3): number => {
    placeFrame({ frame: layout }, width, height, 1, boxes, channels)
    return boxValue(boxes, BOX.DATA, k)
  }
  const legendW = width - 2 * PAD_SIDE
  const legendRoom = LEGEND_SHARE * height
  const cb = f.colorbar
  // The key's title stands whole wherever the plot is wide enough for it, so growth never takes a word of it.
  const titled = cb !== null && cb.titleWhole <= width - 2 * PAD_SIDE ? { ...cb, title: cb.titleWhole } : cb
  let fit = withLegend({ ...f, colorbar: titled }, f.legend === null ? 0 : legendHeightAt(f.legend, legendW, legendRoom))
  // DATA's least size: the kit's, and never less than LEAST_DATA, so no band takes DATA's last pixel.
  const least = Math.max(f.minDataHeight, LEAST_DATA)
  const leastW = Math.max(f.minDataWidth, LEAST_DATA)
  const rows = f.legend === null ? NO_DROPS : legendRowsAt(f.legend, legendW).filter(h => h <= legendRoom)
  // The legend takes the most whole rows that leave DATA its least height, none where not one does:
  // a taller plot only adds rows, so the legend never comes and goes as the plot grows.
  const legendRows = (l: FrameLayout): FrameLayout => {
    let h = 0
    for (const at of rows) if (data(withLegend(l, at), 3) >= least) h = at
    return withLegend(l, h)
  }
  if (f.aspect > 0 && (f.rows !== null || f.columns !== null)) return shownRows(bestFrame(legendRows(fit), width, height), width, height)
  // In a plot of fixed aspect the key stands with its unit only: where its title fits, never bare.
  if (f.aspect > 0 && cb !== null && (height < COLORBAR_FROM * keyHeight(cb) || cb.title > width - 2 * PAD_SIDE)) fit = { ...fit, colorbar: null }
  // Elsewhere a key whose title does not fit even without its qualifiers stands without it.
  if (fit.colorbar !== null && fit.colorbar.title > width - 2 * PAD_SIDE) fit = { ...fit, colorbar: { ...fit.colorbar, title: 0 } }
  // The axis titles give way first, to the legend's first row: a title only names labels.
  if (fit.bottomTitle > 0 && data(withLegend(fit, rows.length > 0 ? rows[0] : 0), 3) < least) fit = { ...fit, bottomTitle: 0 }
  // Beside a free DATA a title stands where its line costs DATA at most 1 - TITLE_KEEP of its side: a
  // smaller plot gives it up first and never takes it back. Over an aspect-held DATA the titles come
  // and go with the axis bands, in one step (below).
  if (f.aspect === 0 && fit.bottomTitle > 0 && data(fit, 3) < TITLE_KEEP * data({ ...fit, bottomTitle: 0 }, 3)) fit = { ...fit, bottomTitle: 0 }
  if (f.aspect === 0 && fit.leftTitle > 0 && data(fit, 2) < TITLE_KEEP * data({ ...fit, leftTitle: 0 }, 2)) fit = { ...fit, leftTitle: 0 }
  if (fit.leftTitle > 0 && data(fit, 2) < leastW) fit = { ...fit, leftTitle: 0 }
  fit = legendRows(fit)
  if (f.aspect === 0 && fit.colorbar !== null && data(fit, 3) < least) fit = { ...fit, colorbar: null }
  const bare = { ...fit, top: 0, bottom: 0, left: 0, leftTitle: 0, bottomTitle: 0, spillLeft: 0, spillRight: 0 }
  if (f.aspect > 0) {
    if (cb !== null && fit.colorbar === null) return bare
    // Without names the axis bands stand whole, or go together under DATA's least size; their titles
    // stand together on them where both fit, so a title that comes never takes the axes away.
    const stands = (l: FrameLayout): boolean => data(l, 2) >= leastW && data(l, 3) >= least && !squeezed(l, width, height)
    const untitled = { ...fit, leftTitle: 0, bottomTitle: 0 }
    const whole = (f.titles.bottom.whole === 0 || fit.bottomTitle > 0) && (f.titles.left.whole === 0 || fit.leftTitle > 0)
    return whole && stands(fit) ? fit : stands(untitled) ? untitled : bare
  }
  if (fit.bottom > 0 && data(fit, 3) < least) fit = { ...fit, bottom: 0, bottomTitle: 0 }
  if (fit.top > 0 && data(fit, 3) < least) fit = { ...fit, top: 0 }
  if (horizontalBands(fit) && data(fit, 2) < leastW) fit = { ...fit, left: bare.left, leftTitle: 0, spillLeft: 0, spillRight: 0 }
  return fit.rows === null ? fit : shownRows(freeRows(fit, width, height, leastW), width, height)
}

/**
 * Row names beside a free DATA at the longest of their cuts (cutsOf, the whole run the last) whose
 * band is not squeezed (SIDE_SHARE of the plot's width, as over a matrix), tells something at the rows' pitch and leaves
 * DATA its least width; else none, their title standing alone so the rows are still named. A
 * narrower plot only shortens them, so they never come back as it shrinks.
 */
function freeRows(f: FrameLayout, width: number, height: number, leastW: number): FrameLayout {
  const rows = f.rows
  if (rows === null) return f
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  const channels = new Float32Array(KIT_CHANNEL)
  const at = (r: NamesBand): FrameLayout => ({ ...f, rows: r, left: rowsRoom(r) })
  let best = at(namesAt(rows, 0, false, rows.form, rows.title > 0))
  for (const cut of cutsOf(rows)) {
    const l = at(namesAt(rows, cut, false))
    if (squeezed(l, width, height)) break
    placeFrame({ frame: l }, width, height, 1, boxes, channels)
    if (boxValue(boxes, BOX.DATA, 2) < leastW || toldOf(l.rows ?? rows, boxValue(boxes, BOX.DATA, 3) * rows.share) === 0) continue
    best = l
  }
  return best
}

const NO_DROPS = new Float64Array(0)
/** The least share of DATA's side an axis title leaves it (fitBands). */
const TITLE_KEEP = 0.85
/** The least side of DATA any band leaves it, content px, where the kit sets no larger least size. */
const LEAST_DATA = 1
/** How far from the room held for the names to the names as drawn the group is centred (placeFrame), 0 to 1. */
const INK_SHARE = 0.6
/** The most the group stands off the centre of what is drawn, a share of the plot's side. */
const OFF_MOST = 0.009
/** The least share of the width a steep header leaves the cells that turned names keep them. */
const TURNED_KEEP = 0.9
/** What an axis told in full is worth, in the logarithm of the cells' side: a share 1 - exp(-WORTH) of it. The unit of the weights below. */
const WORTH = 0.35
/** What the key is worth, what the names are without it, and what the values in the cells add to the names. */
const KEY_WORTH = 0.9
const UNKEYED_READ = 0.75
const VALUES_WORTH = 0.1
/** What both axis titles add to it, alone or with names: the reader knows which way the matrix reads. */
const TITLES_WORTH = 0.8
/** How a band's telling falls with the share of its names shown, and with the part of each that stands (powers). */
const SHOWN_POWER = 0.1
const CUT_POWER = 1.2
/** The run of a name that tells it from the others, content px: what is cut after it takes nothing from the score. */
const NAME_READ = 80
/** What names read along their column, and row names on two lines, tell of the same names on one level line. */
const STEEP_READ = 0.85
const FOLDED_READ = 0.95
/** The most of their size the cells lend for whole row names, and for longer names once every cell tells its value. */
const LEND = 0.09
const LEND_TOLD = 0.14
/** The least part of their bare area the cells of a small matrix keep as its labels come. */
const FEW_KEPT = 0.6
/** The most rows whose names may stand on two lines. */
const FOLDED_MOST = 4
/** How much longer than the next a name is to be cut alone (cutsOf). */
const OUTLIER = 1.15
/** How far short of the names' coming the cells start to draw in, in the score. */
const YIELD_FROM = 0.05
/** The line of titles over DATA where no column names stand (content px). */
const STUB_LINE = TICK_LABEL_GAP + TEXT_SIZE

/** The least pitch at which each of a band's names has its room. */
function needOf(b: NamesBand): number {
  return b.side === 'left' ? rowNeed(b.form) : columnNeed(b.form, b.spacing)
}

/**
 * How much of a band's names a reader is told at a pitch, 0 to 1: the share of them shown, times the
 * geometric mean of the part of each that stands (of its first NAME_READ), so one name cut to nothing
 * weighs on them all. 0 where they have no room: level names over columns, and names on two lines,
 * stand all or not at all.
 */
function toldOf(b: NamesBand, pitch: number): number {
  const steep = b.side !== 'left' && b.form === COLUMN_FORM.STEEP
  const thins = steep || (b.side === 'left' && b.form === COLUMN_FORM.ONE)
  const need = needOf(b)
  const stride = nameStride(pitch, need)
  if (stride * pitch < need || (stride > 1 && !thins)) return 0
  const n = b.widths.length
  const drawn = b.drawn(b.cut).widths
  let log = 0
  for (let i = 0; i < n; i++) {
    if (b.cut >= b.whole || drawn[i] >= b.widths[i] - 0.01) continue
    log += Math.max(CUT_POWER * Math.log(Math.min(Math.max(drawn[i] - b.ellipsis, 0) / Math.min(b.widths[i], NAME_READ), 1)), LEAST_PART)
  }
  const read = steep ? STEEP_READ : thins || b.side !== 'left' ? 1 : FOLDED_READ
  return Math.pow(namedItems(n, stride, pitch, need).length / n, SHOWN_POWER) * Math.exp(log / n) * read
}
/** The logarithm of the least part a cut name counts for. */
const LEAST_PART = Math.log(1e-3)

/**
 * The cuts a band's names may stand at, ascending: from the shortest, doubling, to the whole run; for
 * row names also each that leaves all whole but the few far longer than the rest.
 */
function cutsOf(b: NamesBand): number[] {
  const cuts = [Math.floor(leastCut(b))]
  // Whole where that is at most half as much again as the next: few cuts, each worth its step.
  for (let at = cuts[0]; at < b.whole; cuts.push(at)) at = 2.5 * at <= b.whole ? 2 * at : Math.ceil(b.whole)
  if (b.side === 'left') {
    const sorted = Float64Array.from(b.widths).sort()
    for (let i = sorted.length - 1; i > 0.6 * sorted.length; i--) {
      const at = Math.ceil(sorted[i - 1])
      if (sorted[i] > OUTLIER * sorted[i - 1] && at > cuts[0]) cuts.push(at)
    }
  }
  return cuts.sort((a, b) => a - b)
}

/**
 * The frame of an aspect-held DATA with names at a size: of every set of labels that can stand there
 * (the key or none; each axis unnamed, or named at each cut and form), the one of the highest score
 *
 *   ln(w / W) + ln(h / H)  +  key  +  WORTH * read * (rows + columns + VALUES_WORTH * values)
 *
 * w and h are what the names leave of the sides W and H; rows and columns how much each axis tells
 * (toldOf); values both of them where the cells hold their texts; read 1 beside the key. Cells and
 * labels are weighed as ratios, so the same choice stands at every scale, and the score is one
 * function of the size: what stands follows from the size alone, with no memory.
 *
 * What a band tells is read beside the other axis's names at one fixed length (the columns' least, the
 * rows' whole), so names that come on one axis take none from the other. Room the cells cannot use
 * then goes to longer names, and shortly before names come the cells draw in halfway to the size they
 * will leave.
 *
 * Kept outside the score: two axes of the same names cut them alike; level column names stand beside
 * whole row names only; a matrix of so few cells that they stop growing (maxDataWidth and
 * maxDataHeight) names both axes at once, whole, in the margin its cells leave.
 */
function bestFrame(f: FrameLayout, width: number, height: number): FrameLayout {
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  const channels = new Float32Array(KIT_CHANNEL)
  const place = (l: FrameLayout): [number, number] => {
    placeFrame({ frame: l }, width, height, 1, boxes, channels)
    return [boxValue(boxes, BOX.DATA, 2), boxValue(boxes, BOX.DATA, 3)]
  }
  const { rows, columns: cols } = f
  const top = cols !== null && cols.side === 'top'
  const stub = rows !== null && top && rows.title > 0
  const few = f.maxDataWidth > 0 && f.maxDataWidth < 1 && f.maxDataHeight > 0 && f.maxDataHeight < 1

  const namesIn = (b: NamesBand, form: number, head: boolean): NamesBand[] => (few ? [Math.ceil(b.whole)] : cutsOf(b)).map(cut => namesAt(b, cut, head, form))
  const lined = rows === null ? [] : namesIn(rows, COLUMN_FORM.ONE, stub)
  const folds = rows !== null && rows.widths.length <= FOLDED_MOST && rows.drawn(Math.ceil(rows.whole)).stackWidest < rows.whole
  // An axis without names keeps its title: the columns' over DATA, the rows' turned beside it.
  const titleOf = (b: NamesBand, head: boolean): NamesBand => namesAt(b, 0, head, b.form, true)
  const titles = rows !== null && cols !== null && stub && cols.title > 0 ? { rows: titleOf(rows, false), columns: titleOf(cols, true) } : null
  const rowOptions = folds ? [...lined, namesAt(rows, Math.ceil(rows.whole), stub, COLUMN_FORM.TWO)] : lined
  const steep = cols === null || few ? [] : namesIn(cols, COLUMN_FORM.STEEP, cols.stub)
  const colOptions = cols === null ? [] : [...steep, ...[COLUMN_FORM.ONE, COLUMN_FORM.TWO].map(form => namesAt(cols, Math.ceil(cols.whole), cols.stub, form))]
  const same = sameNames(rows, cols)
  const alike = (r: NamesBand | null, c: NamesBand | null): boolean => !same || r === null || c === null || r.cut === c.cut || r.cut >= r.whole || c.cut >= c.whole

  const layoutOf = (colorbar: ColorbarBand | null, r: NamesBand | null, c: NamesBand | null): FrameLayout => {
    // Beside the names of one axis the other's title stands, so both directions are named.
    const left = r ?? (c !== null && titles !== null ? titles.rows : noNames(rows))
    const head = c ?? (r !== null && titles !== null ? titles.columns : noNames(cols))
    const header = head === null ? 0 : columnsRoom(head)
    return {
      ...f, colorbar, rows: left, columns: head,
      left: left === null ? f.left : rowsRoom(left),
      top: top ? header : f.top,
      bottom: cols !== null && !top ? header : f.bottom,
      spillRight: Math.max(f.spillRight - (cols?.spill ?? 0), 0),
    }
  }

  const key = f.colorbar !== null && f.colorbar.title <= width - 2 * PAD_SIDE ? f.colorbar : null

  // Each side with no band on it, and what the names leave of both. Cells at their largest leave a
  // margin: what stands in it costs them nothing.
  const cost = (l: FrameLayout): [number, number] => place(few ? { ...l, aspect: 0 } : { ...l, aspect: 0, maxDataWidth: 0, maxDataHeight: 0 })
  const [sideW, sideH] = cost(layoutOf(null, null, null))
  const keyScore = WORTH * KEY_WORTH + Math.log(Math.max(cost(layoutOf(key, null, null))[1] / sideH, 1e-6))
  const [bareW, bareH] = place(layoutOf(key, null, null))

  const rowsTold = new Map(rowOptions.map(r => [r, toldOf(r, place(layoutOf(key, r, steep[0] ?? null))[1] * r.share)]))
  const besideRows = rowOptions.length === 0 ? sideW : cost(layoutOf(null, rowOptions[rowOptions.length - 1], null))[0]
  const colsTold = new Map(colOptions.map(c => [c, toldOf(c, Math.min(besideRows, sideH * f.stretchWide * f.aspect) * c.share)]))

  const best: Scored = { score: -Infinity, layout: f }
  const withRows: Scored = { ...best }
  const withColumns: Scored = { ...best }
  const pairs = [null, ...rowOptions].flatMap(r => [null, ...colOptions].map((c): [NamesBand | null, NamesBand | null] => [r, c]))
  if (titles !== null) pairs.push([titles.rows, titles.columns])
  for (const [r, option] of pairs) {
    const named = r !== null || option !== null
    if (!alike(r, option)) continue
    if (r !== null && option !== null && option.cut > 0 && option.form !== COLUMN_FORM.STEEP && r.cut < r.whole) continue
    if (few && rows !== null && cols !== null && (r === null) !== (option === null)) continue
    const tellR = r === null ? 0 : rowsTold.get(r) ?? 0
    const tellC = option === null ? 0 : colsTold.get(option) ?? 0
    if ((r !== null && r.cut > 0 && tellR === 0) || (option !== null && option.cut > 0 && tellC === 0)) continue
    const c = option === null ? null : { ...option, seat: titleSeat(option, place(layoutOf(key, r, option))[0]) }
    const shown = layoutOf(key, r, c)
    if (named && squeezed(shown, width, height)) continue
    const [dw, dh] = place(shown)
    if (!levelFits(c, dw) || (few && named && dw * dh < FEW_KEPT * bareW * bareH)) continue
    const bands = layoutOf(null, r, c)
    const [w, h] = cost({ ...bands, top: top && c === null ? 0 : bands.top, left: rows !== null && r === null ? 0 : bands.left })
    if (w <= 0 || h <= 0) continue
    const told = tellR + tellC + (holdsTexts(f, dw, dh) ? VALUES_WORTH * tellR * tellC : 0) + (named && titles !== null ? TITLES_WORTH : 0)
    for (const keyed of key === null ? [false] : [false, true]) {
      const score = Math.log(w / sideW) + Math.log(h / sideH) + (keyed ? keyScore : 0) + WORTH * (keyed || f.colorbar === null ? 1 : UNKEYED_READ) * told
      for (const kept of [best, ...(tellR > 0 ? [withRows] : []), ...(tellC > 0 ? [withColumns] : [])]) {
        if (score <= kept.score) continue
        kept.score = score
        kept.layout = layoutOf(keyed ? key : null, r, c)
      }
    }
  }

  // The longest of `options` that costs the cells of `from` no more than it may.
  const longest = (from: FrameLayout, options: readonly FrameLayout[], lend: (l: FrameLayout, w: number, h: number) => number): FrameLayout => {
    const [dw, dh] = place(from)
    let out = from
    for (const l of options) {
      const [w, h] = place(l)
      const kept = 1 - lend(l, w, h)
      if (w >= dw * kept - 0.5 && h >= dh * kept - 0.5 && levelFits(l.columns, w) && !squeezed(l, width, height)) out = l
    }
    return out
  }
  let l = best.layout
  const r = l.rows
  if (r !== null && r.cut > 0) {
    const longer = lined.filter(o => (r.form === COLUMN_FORM.ONE ? o.cut > r.cut : o.cut >= o.whole) && alike(o, l.columns?.cut === 0 ? null : l.columns))
    l = longest(l, longer.map(o => ({ ...l, rows: o, left: rowsRoom(o) })), (at, w, h) => {
      if (r.form !== COLUMN_FORM.ONE || at.rows === null || at.rows.cut < at.rows.whole) return 0
      return at.columns !== null && at.columns.cut > 0 && holdsTexts(f, w, h) ? LEND_TOLD : LEND
    })
  }
  const c = l.columns
  if (c !== null && c.cut > 0 && c.form === COLUMN_FORM.STEEP) {
    const [dw, dh] = place(l)
    const beside = l.rows !== null && l.rows.cut > 0 ? l.rows : null
    const told = beside !== null && beside.cut >= beside.whole && holdsTexts(f, dw, dh)
    const longer = steep.filter(o => o.cut > c.cut && alike(beside, o)).map(o => ({ ...o, seat: titleSeat(o, dw) }))
    l = longest(l, longer.map(o => ({ ...l, columns: o, top: top ? columnsRoom(o) : l.top, bottom: top ? l.bottom : columnsRoom(o) })), () => (told ? LEND_TOLD : 0))
  }

  if (few) return l
  // A side of DATA drawn in, up to halfway, to the same side beside the names about to come; 0 where none are.
  const drawnIn = (side: 0 | 1, rival: Scored): number => {
    const near = 1 - (best.score - rival.score) / YIELD_FROM
    const from = place(l)[side]
    const to = place(rival.layout)[side]
    return near > 0 && to < from ? from - ((from - to) * near) / 2 : 0
  }
  const dw = l.rows !== null && l.rows.cut === 0 ? drawnIn(0, withRows) : 0
  if (dw > 0) l = { ...l, maxDataWidth: dw / width }
  const dh = l.columns !== null && l.columns.cut === 0 ? drawnIn(1, withColumns) : 0
  if (dh > 0) l = { ...l, maxDataHeight: dh / height }
  return l
}

/** A frame and its score (bestFrame). */
interface Scored {
  score: number
  layout: FrameLayout
}

/** Whether a DATA of this size holds the texts of a kit's cells. */
function holdsTexts(f: FrameLayout, dw: number, dh: number): boolean {
  return f.textWidth > 0 && dw >= f.textWidth && dh >= f.textHeight
}

/** Whether column names read level have their room over a DATA this wide; others thin out instead. */
function levelFits(c: NamesBand | null, dw: number): boolean {
  return c === null || c.cut === 0 || c.form === COLUMN_FORM.STEEP || dw * c.share >= columnNeed(c.form, c.spacing)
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

/**
 * `l` with its row names as wide as the names its stride shows: the group is centred on what is
 * drawn, and DATA keeps the size its bands' rooms leave it.
 */
function shownRows(l: FrameLayout, width: number, height: number): FrameLayout {
  const r = l.rows
  if (r === null || r.cut === 0 || r.form === COLUMN_FORM.TWO) return l
  const boxes = new Float32Array(BOX_LIMIT * BOX_STRIDE)
  placeFrame({ frame: l }, width, height, 1, boxes, new Float32Array(KIT_CHANNEL))
  const down = boxValue(boxes, BOX.DATA, 3) * r.share
  const need = needOf(r)
  const drawn = r.drawn(r.cut).widths
  let widest = 0
  for (const i of namedItems(drawn.length, nameStride(down, need), down, need)) widest = Math.max(widest, drawn[i])
  return { ...l, rows: { ...r, name: Math.min(widest, r.name) } }
}

/** The height the gradient band takes with its gap to the data, 0 without one. */
function keyHeight(cb: ColorbarBand | null): number {
  return cb === null ? 0 : keyBand(cb) + LEGEND_GAP
}

/** The gradient band's height without its gap: the bar's line, and the title's under it where one stands. */
function keyBand(cb: ColorbarBand): number {
  return cb.title > 0 ? COLORBAR_BAND : TEXT_SIZE
}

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
 * The colour bar and the value axes' rules shown where their bands stand, the bands fitFrame
 * dropped from `whole` faded out (the legend; BOTTOM's axis or names; TOP's names; the left axis or
 * names with the horizontal bands), and the two fades of each title, whole or without its
 * qualifiers, as `fit` shows it; the colour bar's as its band's title fits the plot's `width`. The
 * axis slots hold names or values alike (FADE.X for TOP or BOTTOM, FADE.Y for LEFT).
 */
export function giveWay(whole: FrameLayout, fit: FrameLayout, fades: Float32Array, width: number): void {
  const off = (from: number, count: number) => fades.fill(0, from, from + count)
  if (fit.legend === null) off(FADE.LEGEND, FADE.PLACEHOLDER - FADE.LEGEND)
  fades[FADE.COLORBAR] = fit.colorbar === null ? 0 : 1
  fades[FADE.AXIS_BOTTOM] = fit.bottom > 0 ? 1 : 0
  fades[FADE.AXIS_LEFT] = fit.left > 0 ? 1 : 0
  const xOnTop = whole.columns !== null && whole.columns.side === 'top'
  if (xOnTop ? whole.top > 0 && fit.top === 0 : whole.bottom > 0 && fit.bottom === 0) off(FADE.X, FADE.Y - FADE.X)
  if (horizontalBands(whole) && !horizontalBands(fit)) off(FADE.Y, FADE.LEGEND - FADE.Y)
  const title = (fade0: number, isWhole: boolean, isBare: boolean) => {
    fades[fade0] = isWhole ? 1 : 0
    fades[fade0 + 1] = isBare ? 1 : 0
  }
  title(FADE.TITLE_BOTTOM, fit.bottomTitle > 0 && fit.bottomTitle === whole.titles.bottom.whole, fit.bottomTitle > 0 && fit.bottomTitle !== whole.titles.bottom.whole)
  title(FADE.TITLE_LEFT, fit.leftTitle > 0 && fit.leftTitle === whole.titles.left.whole, fit.leftTitle > 0 && fit.leftTitle !== whole.titles.left.whole)
  const cb = whole.colorbar
  const room = width - 2 * PAD_SIDE
  const cbWhole = cb !== null && fit.colorbar !== null && cb.titleWhole <= room
  title(FADE.TITLE_COLORBAR, cbWhole, cb !== null && fit.colorbar !== null && !cbWhole && cb.title <= room)
}

/** Whether placeFrame would shrink a band at this size: the sides past SIDE_SHARE of the width, column names past it of the height. */
function squeezed(f: FrameLayout, width: number, height: number): boolean {
  const left = Math.max(leftBand(f) > 0 ? leftBand(f) + TICK_LABEL_GAP : 0, f.spillLeft)
  const cols = f.columns
  return left + f.spillRight > SIDE_SHARE * width || f.top > SIDE_SHARE * height || (cols !== null && cols.side === 'bottom' && f.bottom > SIDE_SHARE * height)
}

function horizontalBands(f: FrameLayout): boolean {
  return leftBand(f) > 0 || f.spillLeft > 0 || f.spillRight > 0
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
