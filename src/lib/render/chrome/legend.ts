// Legends: the categorical key (swatch and label per item, in groups with a title gutter) and the
// slim gradient bar with its two end values beside it.
//
// The categorical key wraps without a jump. Its items stand in rows of uniform columns, as many
// columns as the width at decide holds. Its box is as tall as the rows that show (frame.ts,
// legendHeightAt).
//
// Only whole items show. A key taller than its room shows the rows that fit whole and ends its
// flow with a count, "+8 more", in the cell after the last item shown (items give way until the
// count fits its row), so nothing is dropped unsaid and no row is ever cut. The room is the
// legend box at the stepped size, the least it is at any size of the decide step.
//
// Which items show is a decide choice by two numbers: the column count and the rows shown. Each
// changes by a fade in place. A layout (column count) is emitted with its two neighbours, each
// under its own channel (columns modulo LEGEND_LAYOUTS). Within a layout the rows every
// neighbouring row count shares stand under the layout's channel; the rest of each of the three
// row counts around the one chosen (its tail: last rows and count) under a channel of its own
// (rows modulo LEGEND_LAYOUTS), so a row that comes or goes fades and the rows above stay.
//
// Items carry their index as a hit region id (LEGEND_REGION + index) and their own palette entry
// for the swatch and the label (tokens.ts, emitChromeColors with the spec as `legend`), so a
// highlight is a tint of the palette (tint.ts, dimLegend). Rows keep their labels' whole line
// boxes, so the box's soft right edge never takes a descender of the last row or an ascender of
// the first.
import { bandIndex, type ColorRamp } from '$lib/color/scale'
import { withoutQualifiers } from '$lib/plots/shared/labels'
import type { Typesetter } from '../font'
import { BOX_STRIDE, GRID_SMOOTH, PLACE_CHANNELS, RAMP_CLAMP, ROLE, type SceneBuilder } from '../scene'
import {
  BOX, colorbarShift, COLORBAR_CAP, COLORBAR_TITLE_BELOW, COLORBAR_TITLE_LINE, COLORBAR_VALUE_GAP, FADE,
  type ColorbarBand, type LegendBand,
} from './frame'
import { FACE, INK, PAD_SIDE, TEXT_SIZE, ascent, capHeight, cssRgba, descent, formatNumber, rampStops } from './tokens'

/** Layouts emitted at once: the chosen column count and its two neighbours; the same for row counts. */
export const LEGEND_LAYOUTS = 3
/** Fade channels the key takes from its base: one per layout, then one per layout and row count. */
export const LEGEND_FADES = LEGEND_LAYOUTS * (1 + LEGEND_LAYOUTS)
/** Hit region id of legend item i: LEGEND_REGION + i. Ids below it are the chrome's and the kit's. */
export const LEGEND_REGION = 0x10000
/** Hit region id of the count of left-out items ("+12 more"): a press shows the plot closer. */
export const LEGEND_MORE = 0x20000

/** What a swatch looks like: a block, the thin line of a non-fixation, an event's strip under a bar. */
export const SWATCH = { BLOCK: 0, THIN: 1, STRIP: 2 } as const

// Content px. A square swatch a little under the labels' size reads as one unit with its label;
// a line item keeps a line of the same width. Rows every 17 px (the old path: 20, dense 15).
const SWATCH_SIZE = 10
const TEXT_PAD = 5
const ITEM_SPACING = 12
const ROW_PAD = 5
/** A row's height, and the step from one to the next. */
const ROW_HEIGHT = Math.max(SWATCH_SIZE, TEXT_SIZE)
const ROW_STEP = ROW_HEIGHT + ROW_PAD
/** Groups sit GROUP_GAP apart, the rows inside by ROW_PAD. */
const GROUP_GAP = 12
const GROUP_EXTRA = GROUP_GAP - ROW_PAD
const THIN_HEIGHT = 3
const SWATCH_RADIUS = 2
/** Float noise of the frame's arithmetic a whole row may pass its room by, content px. */
const ROOM_SLACK = 1e-6

/** The key's items as parallel arrays; groups are runs of items. */
export interface LegendSpec {
  readonly labels: readonly string[]
  /** RGBA per item. */
  readonly colors: Float32Array
  /** A HighlightRef (or any id the kit maps back) per item. */
  readonly refs: Int32Array
  /** SWATCH per item. */
  readonly shapes: Uint8Array
  /** First item of each group, ascending, starting at 0. */
  readonly groups: Uint32Array
  /** Title per group, '' for none. Titles stand in a gutter left of their group's first row. */
  readonly titles: readonly string[]
}

export interface LegendDecision {
  readonly band: LegendBand
  /** Columns of the layout shown. */
  readonly columns: number
  /** Rows of that layout shown whole: all of them when the key fits. */
  readonly rows: number
  /** The room the rows are cut by, content px (the legend box at the stepped size). */
  readonly room: number
  /** Items left out and counted by "+N more"; 0 when the key fits. */
  readonly hidden: number
  readonly key: string
}

/** The rows of one layout: where each starts in the items and in height. */
interface Flow {
  /** First item of each row, then the item count: one more entry than rows. */
  readonly first: Uint32Array
  /** Top of each row's swatches, content px from the legend box's top. */
  readonly top: Float64Array
}

interface Measured {
  band: LegendBand
  /** Width of the title gutter and of one column, content px. */
  gutter: number
  column: number
  /** Items in the largest group: more columns change nothing. */
  widest: number
  /** How far a label's line box reaches above and below its item's swatch row, content px. */
  over: number
  under: number
  /** Flows by column count, made when first asked. */
  flows: Map<number, Flow>
}

const measured = new WeakMap<LegendSpec, Measured>()

function groupCount(spec: LegendSpec): number {
  return spec.groups.length
}

function groupSize(spec: LegendSpec, g: number): number {
  const end = g + 1 < spec.groups.length ? spec.groups[g + 1] : spec.labels.length
  return end - spec.groups[g]
}

function rowsAt(spec: LegendSpec, columns: number): number {
  let rows = 0
  for (let g = 0; g < groupCount(spec); g++) rows += Math.ceil(groupSize(spec, g) / columns)
  return rows
}

/** Top of each row's swatches in a layout, content px, with the first's line box above. */
function rowTops(spec: LegendSpec, columns: number, over: number): Float64Array {
  const top = new Float64Array(rowsAt(spec, columns))
  let row = 0
  for (let g = 0; g < groupCount(spec); g++) {
    for (let i = 0; i < groupSize(spec, g); i += columns) top[row] = over + row++ * ROW_STEP + g * GROUP_EXTRA
  }
  return top
}

/** Measures the key once per spec: column width, gutter and the height against width. */
function measure(spec: LegendSpec, text: Typesetter): Measured {
  const known = measured.get(spec)
  if (known) return known
  let label = 0
  for (const name of spec.labels) label = Math.max(label, text.measure(name, FACE.REGULAR) * TEXT_SIZE)
  let title = 0
  for (const t of spec.titles) if (t !== '') title = Math.max(title, text.measure(t, FACE.SEMIBOLD) * TEXT_SIZE)
  const gutter = title > 0 ? title + ITEM_SPACING : 0
  const column = SWATCH_SIZE + TEXT_PAD + label + ITEM_SPACING
  let widest = 1
  for (let g = 0; g < groupCount(spec); g++) widest = Math.max(widest, groupSize(spec, g))
  // A label's baseline sits half a cap under its row's middle.
  const baseline = SWATCH_SIZE / 2 + (capHeight(text, FACE.REGULAR) * TEXT_SIZE) / 2
  const over = Math.max(ascent(text, FACE.REGULAR) * TEXT_SIZE - baseline, 0)
  const under = Math.max(baseline + descent(text, FACE.REGULAR) * TEXT_SIZE - SWATCH_SIZE, 0)
  const heights = (columns: number) => rowTops(spec, columns, over).map(top => top + ROW_HEIGHT + under)
  const at: number[] = []
  const layouts = [1]
  for (let k = 2; k <= widest; k++) {
    if (rowsAt(spec, k) < rowsAt(spec, k - 1)) {
      at.push(gutter + k * column - ITEM_SPACING)
      layouts.push(k)
    }
  }
  const flows = new Map<number, Flow>()
  const whole = layouts.map(heights)
  const sized = { band: { height: whole[0].at(-1) ?? 0, dropAt: Float64Array.from(at), rows: whole }, gutter, column, widest, over, under, flows }
  // A count of rows that holds the count of those left out alone shows nothing (decideLegend): it is no height to give the legend.
  const rows = whole.map((heights, j) => heights.filter((_, r) => shownAt(spec, sized, flowOf(spec, sized, layouts[j]), layouts[j], r + 1, text) > 0))
  const result = { ...sized, band: { ...sized.band, rows } }
  measured.set(spec, result)
  return result
}

/** The rows of the layout at a column count. */
function flowOf(spec: LegendSpec, m: Measured, columns: number): Flow {
  const known = m.flows.get(columns)
  if (known) return known
  const top = rowTops(spec, columns, m.over)
  const first = new Uint32Array(top.length + 1)
  let row = 0
  for (let g = 0; g < groupCount(spec); g++) {
    const size = groupSize(spec, g)
    for (let i = 0; i < size; i += columns) first[row++] = spec.groups[g] + i
  }
  first[top.length] = spec.labels.length
  const flow = { first, top }
  m.flows.set(columns, flow)
  return flow
}

/** Rows whose labels' line boxes end within `room`, content px. */
function rowsWithin(flow: Flow, m: Measured, room: number): number {
  let rows = 0
  while (rows < flow.top.length && flow.top[rows] + ROW_HEIGHT + m.under <= room + ROOM_SLACK) rows++
  return rows
}

/** The count's text for `hidden` items left out. */
function moreText(hidden: number): string {
  return `+${formatNumber(hidden, 0)} more`
}

/**
 * Items shown when `rows` rows of the layout stand: every item of a key that fits, else the items
 * of those rows less the last row's tail the count needs to fit in the row after them.
 */
function shownAt(spec: LegendSpec, m: Measured, flow: Flow, columns: number, rows: number, text: Typesetter): number {
  const n = spec.labels.length
  if (rows >= flow.top.length) return n
  if (rows === 0) return 0
  const start = flow.first[rows - 1]
  let shown = flow.first[rows]
  while (shown > start) {
    const col = shown - start
    const room = (columns - col) * m.column - ITEM_SPACING
    if (col < columns && text.measure(moreText(n - shown), FACE.REGULAR) * TEXT_SIZE <= room) break
    shown--
  }
  return shown
}

/** Columns that fit a legend width, content px. */
function columnsFor(m: Measured, width: number): number {
  return Math.min(Math.max(Math.floor((width - m.gutter + ITEM_SPACING) / m.column), 1), m.widest)
}

/** The key's height against width, for layout.legend, from the spec alone. */
export function legendBand(spec: LegendSpec, text: Typesetter): LegendBand {
  return measure(spec, text).band
}

/** Fade channel (from the key's base) of the tail of a layout at a row count. */
function tailChannel(columns: number, rows: number): number {
  return LEGEND_LAYOUTS + (columns % LEGEND_LAYOUTS) * LEGEND_LAYOUTS + (rows % LEGEND_LAYOUTS)
}

/**
 * The layout at a plot width (the stepped content width decide gets), the rows that fit whole in
 * `room`, and their fade targets in fades[fade0 .. fade0 + LEGEND_FADES - 1]. `room` is the legend
 * box's height at the stepped size, content px: boxValue(frameBoxes(layout, width, height),
 * BOX.LEGEND, 3). The box is at least that tall at every exact size of the step (frame.ts), so a
 * row shown is whole at each of them.
 */
export function decideLegend(spec: LegendSpec, plotWidth: number, text: Typesetter, fades: Float32Array, fade0: number, room = Infinity): LegendDecision {
  const m = measure(spec, text)
  const columns = columnsFor(m, plotWidth - 2 * PAD_SIDE)
  const flow = flowOf(spec, m, columns)
  // A key with room for its count alone shows nothing: a count of items none of which shows says nothing.
  const fit = rowsWithin(flow, m, room)
  const rows = shownAt(spec, m, flow, columns, fit, text) === 0 ? 0 : fit
  const hidden = spec.labels.length - shownAt(spec, m, flow, columns, rows, text)
  for (let c = 0; c < LEGEND_FADES; c++) fades[fade0 + c] = 0
  if (rows > 0 || hidden === 0) {
    fades[fade0 + (columns % LEGEND_LAYOUTS)] = 1
    fades[fade0 + tailChannel(columns, rows)] = 1
  }
  return { band: m.band, columns, rows, room, hidden, key: `legend ${columns} ${rows}` }
}

/** Items from `from` to `to` of a layout, with the titles of groups whose first item is among them. */
function emitItems(b: SceneBuilder, spec: LegendSpec, m: Measured, flow: Flow, columns: number, from: number, to: number, base: number, regions: boolean): void {
  const n = spec.labels.length
  const half = (capHeight(b.text, FACE.REGULAR) * TEXT_SIZE) / 2
  const x0 = -(m.gutter + columns * m.column - ITEM_SPACING) / 2
  let row = 0
  let g = 0
  for (let item = from; item < to; item++) {
    while (flow.first[row + 1] <= item) row++
    while (g + 1 < groupCount(spec) && spec.groups[g + 1] <= item) g++
    const ox = x0 + m.gutter + (item - flow.first[row]) * m.column
    const oy = flow.top[row]
    if (item === spec.groups[g] && spec.titles[g] !== '') {
      b.label(spec.titles[g], FACE.SEMIBOLD, TEXT_SIZE, BOX.LEGEND, 0.5, 0, x0, oy + SWATCH_SIZE / 2 + half, INK.SCALE)
    }
    if (regions) b.begin(ROLE.LEGEND_ENTRY, item + 1)
    const swatch = base + item
    const shape = spec.shapes[item]
    if (shape === SWATCH.THIN) {
      const y = oy + (SWATCH_SIZE - THIN_HEIGHT) / 2
      b.rect(BOX.LEGEND, 0.5, 0, 0.5, 0, ox, y, ox + SWATCH_SIZE, y + THIN_HEIGHT, swatch, THIN_HEIGHT / 2)
    } else if (shape === SWATCH.STRIP) {
      // The strip hangs under a hairline bar, as an event lane under its scarf row.
      const bar = SWATCH_SIZE - THIN_HEIGHT - 1
      b.rect(BOX.LEGEND, 0.5, 0, 0.5, 0, ox, oy, ox + SWATCH_SIZE, oy + bar, base + 2 * n + item, 0, 1)
      b.rect(BOX.LEGEND, 0.5, 0, 0.5, 0, ox, oy + bar + 1, ox + SWATCH_SIZE, oy + SWATCH_SIZE, swatch)
    } else {
      b.rect(BOX.LEGEND, 0.5, 0, 0.5, 0, ox, oy, ox + SWATCH_SIZE, oy + SWATCH_SIZE, swatch, SWATCH_RADIUS)
    }
    b.label(spec.labels[item], FACE.REGULAR, TEXT_SIZE, BOX.LEGEND, 0.5, 0, ox + SWATCH_SIZE + TEXT_PAD, oy + SWATCH_SIZE / 2 + half, base + n + item)
    if (regions) {
      b.end()
      b.region(ROLE.LEGEND_ENTRY, LEGEND_REGION + item, BOX.LEGEND, 0.5, 0, 0.5, 0, ox, oy - ROW_PAD / 2, ox + m.column - ITEM_SPACING, oy + SWATCH_SIZE + ROW_PAD / 2)
    }
  }
}

/** The count "+N more" in the cell after item `shown - 1`, in the last of `rows` rows. */
function emitMore(b: SceneBuilder, spec: LegendSpec, m: Measured, flow: Flow, columns: number, rows: number, shown: number, region: boolean): void {
  const hidden = spec.labels.length - shown
  const count = moreText(hidden)
  const w = b.text.measure(count, FACE.REGULAR) * TEXT_SIZE
  const half = (capHeight(b.text, FACE.REGULAR) * TEXT_SIZE) / 2
  const ox = -(m.gutter + columns * m.column - ITEM_SPACING) / 2 + m.gutter + (shown - flow.first[rows - 1]) * m.column
  const oy = flow.top[rows - 1]
  b.begin(ROLE.ANNOTATION, hidden)
  b.label(count, FACE.REGULAR, TEXT_SIZE, BOX.LEGEND, 0.5, 0, ox, oy + SWATCH_SIZE / 2 + half, INK.SCALE)
  b.end()
  if (region) b.region(ROLE.CONTROL, LEGEND_MORE, BOX.LEGEND, 0.5, 0, 0.5, 0, ox, oy - ROW_PAD / 2, ox + w, oy + SWATCH_SIZE + ROW_PAD / 2)
}

/**
 * Writes the key: the chosen layout with its regions and semantics and its two neighbours hidden,
 * each with the rows all three row counts around its own share under the layout's fade, and each
 * row count's tail under its own. Soft-clipped at the legend's edges. `base` is emitChromeColors'
 * `legend`.
 */
export function emitLegend(b: SceneBuilder, spec: LegendSpec, d: LegendDecision, base: number, fade0: number): void {
  const n = spec.labels.length
  if (n === 0) return
  const m = measure(spec, b.text)
  b.begin(ROLE.LEGEND)
  for (let columns = d.columns - 1; columns <= d.columns + 1; columns++) {
    if (columns < 1 || columns > m.widest) continue
    const chosen = columns === d.columns
    const flow = flowOf(spec, m, columns)
    const rows = chosen ? d.rows : rowsWithin(flow, m, d.room)
    const shared = flow.first[Math.max(rows - 2, 0)]
    b.fade(PLACE_CHANNELS + fade0 + (columns % LEGEND_LAYOUTS))
    b.clip(BOX.LEGEND, true)
    emitItems(b, spec, m, flow, columns, 0, shared, base, chosen)
    for (let v = Math.max(rows - 1, 1); v <= Math.min(rows + 1, flow.top.length); v++) {
      const shown = shownAt(spec, m, flow, columns, v, b.text)
      const own = chosen && v === rows
      b.fade(PLACE_CHANNELS + fade0 + tailChannel(columns, v))
      emitItems(b, spec, m, flow, columns, shared, shown, base, own)
      if (shown < n) emitMore(b, spec, m, flow, columns, v, shown, own)
    }
  }
  b.plain()
  b.end()
}

/** The item a hit region id names, or -1. */
export function legendItemAt(region: number, spec: LegendSpec): number {
  const i = region - LEGEND_REGION
  return i >= 0 && i < spec.labels.length ? i : -1
}


// ---------------------------------------------------------------------------------------------
// The gradient legend: a slim bar, its two end values beside it on its line, a title above.
// ---------------------------------------------------------------------------------------------

export interface ColorbarSpec {
  /** One line, faded at the plot's edge when longer than the room (never wrapped). */
  readonly title: string
  /** The title's palette entry: INK.SCALE, or a kit's own that a tint can clear. */
  readonly titleInk: number
  /** The values the bar's ends stand for. */
  readonly lo: number
  readonly hi: number
  /** RGBA per stop, evenly spaced from lo to hi; none for a title alone (a caption). */
  readonly stops: Float32Array
  /** The stops are classes: each a band with exact edges, a gap before each cap. */
  readonly stepped: boolean
  /** RGBA of the out-of-range caps, or null for none. */
  readonly below: Float32Array | null
  readonly above: Float32Array | null
}

/** A colour scale over data: the ramp its cells sit on (positions 0 to 1) and its colour bar. */
export interface HeatScale {
  /** The ramp's stops: a stepped scale's classes, else samples (rampStops). */
  readonly stops: Float32Array
  readonly stepped: boolean
  /** RGBA of the out-of-range fills, or null where a value past that end draws nothing. */
  readonly below: Float32Array | null
  readonly above: Float32Array | null
  readonly colorbar: ColorbarSpec
}

/**
 * The heat scale of `ramp` over the range [lo, end] (an end of 0 is automatic: `hi`, the data's).
 * A fill is a CSS colour or empty for none; above fills only under a set end. The bar shows a cap
 * only while a value can fall past it: below over a positive start, above under a set end
 * (computeGradientLegendGeometry).
 */
export function heatScale(ramp: ColorRamp, title: string, lo: number, end: number, hi: number, belowCss?: string | null, aboveCss?: string | null): HeatScale {
  const stepped = ramp.stepped && ramp.colors.length > 1
  const below = belowCss ? cssRgba(belowCss) : null
  const above = aboveCss && end !== 0 ? cssRgba(aboveCss) : null
  const stops = rampStops(ramp, stepped)
  return {
    stops,
    stepped,
    below,
    above,
    colorbar: { title, titleInk: INK.SCALE, lo, hi, stops, stepped, below: lo > 0 ? below : null, above },
  }
}

/** The position on the scale's ramp of t in 0 to 1: on a stepped scale its class's centre, so the class is the app's (bandIndex) exactly. */
export function heatPosition(scale: HeatScale, t: number): number {
  if (!scale.stepped) return t
  const classes = scale.stops.length / 4
  return (bandIndex(t, classes) + 0.5) / classes
}

/** The scale's ramp in the scene from lo to hi: out-of-range fills past the ends, `missing` for no value. */
export function emitHeatRamp(b: SceneBuilder, scale: HeatScale, lo: number, hi: number, missing = RAMP_CLAMP): number {
  const first = b.colors(scale.stops)
  const below = scale.below === null ? RAMP_CLAMP : b.colors(scale.below)
  const above = scale.above === null ? RAMP_CLAMP : b.colors(scale.above)
  return b.ramp(first, scale.stops.length / 4, lo, hi, below, above, missing, scale.stepped)
}

/** Cells of a smooth bar's field: the ramp is evaluated between cell centres, so the ends hold 1 / (2 * cells) of the bar. */
const BAR_CELLS = 256
const BAR_VALUES: Float32Array = (() => {
  const v = new Float32Array(BAR_CELLS)
  for (let i = 0; i < BAR_CELLS; i++) v[i] = (i + 0.5) / BAR_CELLS
  return v
})()
/** Sheet between a stepped bar and its caps, content px: a cap never reads as one more class. */
const CAP_GAP = 2

/** Decimals that resolve the span to about three significant digits (legendDecimals, legendGradient.ts). */
function legendDecimals(span: number): number {
  if (!(span > 0) || !Number.isFinite(span)) return 0
  return Math.min(Math.max(2 - Math.floor(Math.log10(span)), 0), 3)
}

/** An end value with up to `decimals` places, trailing zeros dropped. */
function formatEnd(value: number, decimals: number): string {
  let d = decimals
  while (d > 0 && Number(value.toFixed(d - 1)) === Number(value.toFixed(d))) d--
  return formatNumber(value, d)
}

/** Measures the end values: the band the frame reserves. */
export function decideColorbar(spec: ColorbarSpec, text: Typesetter): ColorbarBand {
  const decimals = legendDecimals(spec.hi - spec.lo)
  const lowText = formatEnd(spec.lo, decimals)
  const highText = formatEnd(spec.hi, decimals)
  return {
    lowText,
    highText,
    low: text.measure(lowText, FACE.REGULAR) * TEXT_SIZE,
    high: text.measure(highText, FACE.REGULAR) * TEXT_SIZE,
    below: spec.below !== null,
    above: spec.above !== null,
    title: spec.title === '' ? 0 : text.measure(withoutQualifiers(spec.title), FACE.REGULAR) * TEXT_SIZE,
    titleWhole: spec.title === '' ? 0 : text.measure(spec.title, FACE.REGULAR) * TEXT_SIZE,
  }
}

/**
 * Writes the bar as a field over its own ramp (smooth, or a stepped scale's classes with exact
 * edges), the caps, the two values and the title.
 * With a `region` id the title is a hit region. Returns the title's width, content px.
 */
export function emitColorbar(b: SceneBuilder, spec: ColorbarSpec, band: ColorbarBand, region = 0): number {
  const stopCount = spec.stops.length / 4
  const half = (capHeight(b.text, FACE.REGULAR) * TEXT_SIZE) / 2
  const first = b.colors(spec.stops)
  const ramp = b.ramp(first, stopCount, 0, 1, RAMP_CLAMP, RAMP_CLAMP, RAMP_CLAMP, spec.stepped)
  const field = spec.stepped
    ? b.grid(Float32Array.from({ length: stopCount }, (_, i) => (i + 0.5) / stopCount), stopCount, 1, ramp)
    : b.grid(BAR_VALUES, BAR_CELLS, 1, ramp, GRID_SMOOTH)
  b.begin(ROLE.LEGEND)
  b.fade(PLACE_CHANNELS + FADE.COLORBAR)
  b.gridMark(BOX.COLORBAR, 0, 0, 1, 1, 0, 0, 0, 0, field)
  let lowAt = -COLORBAR_VALUE_GAP
  let highAt = COLORBAR_VALUE_GAP
  const gap = spec.stepped ? CAP_GAP : 0
  if (spec.below !== null) {
    const c = b.color(spec.below[0], spec.below[1], spec.below[2], spec.below[3])
    b.rect(BOX.COLORBAR, 0, 0, 0, 1, -COLORBAR_CAP, 0, -gap, 0, c)
    lowAt -= COLORBAR_CAP
  }
  if (spec.above !== null) {
    const c = b.color(spec.above[0], spec.above[1], spec.above[2], spec.above[3])
    b.rect(BOX.COLORBAR, 1, 0, 1, 1, gap, 0, COLORBAR_CAP, 0, c)
    highAt += COLORBAR_CAP
  }
  b.begin(ROLE.TICK_LABEL, 1, spec.lo)
  b.label(band.lowText, FACE.REGULAR, TEXT_SIZE, BOX.COLORBAR, 0, 0.5, lowAt, half, INK.SCALE, 1)
  b.end()
  b.begin(ROLE.TICK_LABEL, 2, spec.hi)
  b.label(band.highText, FACE.REGULAR, TEXT_SIZE, BOX.COLORBAR, 1, 0.5, highAt, half, INK.SCALE, 0)
  b.end()
  b.end()
  return emitColorbarTitle(b, spec.title, spec.titleInk, band, region)
}

/**
 * The colour bar's title (layout.titles.colorbar), centred on the plot (the bar drawn back by its
 * shift, colorbarShift of `band`) on its line under the bar, in `ink`:
 * whole and without its qualifiers, each under its fade (fitTitles), so the form that fits shows.
 * With a `region` id the title shown is a hit region too. Returns its width, content px.
 */
export function emitColorbarTitle(b: SceneBuilder, title: string, ink: number, band: ColorbarBand, region = 0): number {
  if (title === '') return 0
  const bare = withoutQualifiers(title)
  const dx = -colorbarShift(band)
  const whole = colorbarTitleText(b, title, ink, dx, PLACE_CHANNELS + FADE.TITLE_COLORBAR)
  const short = bare === title ? whole : colorbarTitleText(b, bare, ink, dx, PLACE_CHANNELS + FADE.TITLE_COLORBAR + 1)
  if (region > 0) {
    // A region has no fade: it is as wide as the whole title, the wider form.
    b.region(ROLE.ANNOTATION, region, BOX.COLORBAR, 0.5, 0, 0.5, 0, dx - whole / 2, COLORBAR_TITLE_BELOW - COLORBAR_TITLE_LINE / 2, dx + whole / 2, COLORBAR_TITLE_BELOW + COLORBAR_TITLE_LINE / 2)
  }
  return Math.max(whole, short)
}

/** One form of the colour bar's title, `dx` content px off the bar's centre, under the fade channel `fade`. Returns its width, content px. */
function colorbarTitleText(b: SceneBuilder, title: string, ink: number, dx: number, fade: number): number {
  const half = (capHeight(b.text, FACE.REGULAR) * TEXT_SIZE) / 2
  // The title line's centre under the bar's top, then half a cap down to the baseline.
  b.begin(ROLE.TITLE)
  b.fade(fade)
  b.clip(BOX.PLOT, true)
  const width = b.label(title, FACE.REGULAR, TEXT_SIZE, BOX.COLORBAR, 0.5, 0, dx, COLORBAR_TITLE_BELOW + half, ink, 0.5)
  b.plain()
  b.end()
  return width
}

/**
 * The out-of-range cap of the bar under a point (device px from the plot origin): 'below',
 * 'above' or null. Reads the placement, so it answers for the exact size shown.
 */
export function colorbarCapAt(band: ColorbarBand, boxes: Float32Array, cs: number, x: number, y: number): 'below' | 'above' | null {
  const o = BOX.COLORBAR * BOX_STRIDE
  const bx = boxes[o]
  const by = boxes[o + 1]
  const bw = boxes[o + 2]
  const bh = boxes[o + 3]
  if (!(y >= by && y <= by + bh)) return null
  const cap = COLORBAR_CAP * cs
  if (band.below && x >= bx - cap && x < bx) return 'below'
  if (band.above && x > bx + bw && x <= bx + bw + cap) return 'above'
  return null
}
