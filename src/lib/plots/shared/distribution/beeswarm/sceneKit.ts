// The beeswarm on the plot engine: AOI, Event, Eye movement and Stimulus comparison. One row per
// category slot, every value its own disc at its value on the axis, the summary (mean with a CI
// or SD, or a boxplot) over it in ink, or a plain proportional bar for a rate metric.
//
// The dots' sideways offsets carry no data. Their cells are a ladder level of the value axis's
// length (scenePacking.ts): decide packs the level of the stepped size and the one either side,
// each as a line in the row thickness over the decide step (offsetsAt), so a dot follows a resize
// without a jump. A level change regroups cells: the dots of the three levels stand under three fade
// channels, the decided level's at 1, so the old grouping fades out in time and the new one in. At
// rest every value is one opaque disc.
//
// The category names are the legend: a name toggles its slot's highlight (hitChrome), and a
// highlight dims every other slot, its name included, through the palette.
import { formatCompact } from '$lib/plots/shared/labels'
import {
  NO_PARTICIPANTS_MESSAGE, cannotFitPlaceholder, type PlotPlaceholderContent,
} from '$lib/plots/shared/placeholderContent'
import { UI_COLORS } from '$lib/color/palettes'
import type { Typesetter } from '$lib/render/font'
import type { DecideFrame, Decision, HitProbe } from '$lib/render/kit'
import { DECIDE_STEP, dataAt, unitAt } from '$lib/render/placement'
import { BOX_STRIDE, FADE_CHANNELS, NONE8, PLACE_CHANNELS, ROLE, type SceneBuilder } from '$lib/render/scene'
import { axisReserve, axisTitle, labelsReserve, decideAxis, emitAxis, emitGrid, type AxisDecision, type AxisSpec } from '$lib/render/chrome/axes'
import {
  BARE_FRAME, BOX, cannotFit, FADE, KIT_BOX, declareFrame, fitFrame, frameBoxes, boxValue, placeFrame, type FrameLayout,
} from '$lib/render/chrome/frame'
import { hitChrome, overlayStrip, type ChromeTarget, type PlotHit, type PlotState, type TooltipRow } from '$lib/render/chrome/hover'
import { decideNames, emitNames, namesBand, namesReserve, namesSpill, type NamesDecision, type NamesSpec } from '$lib/render/chrome/names'
import { defineSceneKit, fitGuard, refuse, type Refusal, type SceneDecision } from '$lib/render/chrome/placeholder'
import { dimEntry, drawnHighlights } from '$lib/render/chrome/tint'
import { CURSOR_DASH, CURSOR_GAP, FACE, INK, chromeColor, chromeInks, cssRgba, emitChromeColors } from '$lib/render/chrome/tokens'
import type { CategoryDistribution, StatisticalOverlayType } from '../types'
import type { BeeswarmInput } from './input'
import { DOT_PITCH, DOT_RADIUS, cellLevel, offsetsAt, prepareSwarm, type Offsets, type PreparedSwarm } from './scenePacking'
import { memoByRef } from '$lib/shared/memo'

// ---------------------------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------------------------

/** A row must hold this many dot pitches, or the plot says it cannot fit. */
const MIN_ROW_DOT_WIDTHS = 4
/**
 * Half the summary's extent across a row: min(8, half the row), and a row that is shown is at
 * least MIN_ROW_DOT_WIDTHS * DOT_PITCH thick, so the min is always 8.
 */
const MARKER_HALF_EXTENT = 8
const MARKER_CAP_RATIO = 0.45
const MARKER_WIDTH_MEDIAN = 3
const MARKER_WIDTH_THIN = 1
/** A bar leaves this share of its slot free on each side, so bars read apart. */
const BAR_GAP = 0.15

/** DATA widened by a dot radius along the value axis: a dot on the axis's end draws whole. */
const BOX_DOTS = KIT_BOX

/** The dots of cell levels L - 1, L and L + 1 take fade channel DOT_FADE + (level mod 3). */
const DOT_FADE = FADE.KIT

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

/** The cell level decided and the offsets of levels level - 1, level and level + 1. */
interface Swarm {
  readonly level: number
  readonly offsets: readonly [Offsets, Offsets, Offsets]
}

export interface BeeswarmDecision extends SceneDecision {
  readonly horizontal: boolean
  readonly axis: AxisDecision
  readonly names: NamesDecision
  /** null for bars. */
  readonly swarm: Swarm | null
}

/** A slot's row under the pointer and the pointer's value on the axis. */
export interface BeeswarmTarget {
  readonly kind: 'slot'
  readonly rowIndex: number
  readonly value: number
}

export type BeeswarmState = PlotState<BeeswarmTarget | ChromeTarget>

// ---------------------------------------------------------------------------------------------
// Input, once per input object
// ---------------------------------------------------------------------------------------------

interface Chrome {
  valueSpec: AxisSpec
  names: NamesSpec
  /** Per slot: the marker ink, one entry each so a slot dims alone. */
  markInk: Float32Array
}

/** The value axis, the names and the marker inks: the input's alone. */
const chromeOf = memoByRef((input: BeeswarmInput): Chrome => {
  const prep = prepareSwarm(input)
  const horizontal = input.orientation !== 'vertical'
  const valueSpec: AxisSpec = {
    side: horizontal ? 'bottom' : 'left', format: 'number', lo: prep.lo, hi: prep.hi, scale: 0, title: input.axisLabel,
  }
  const names: NamesSpec = { side: horizontal ? 'left' : 'bottom', labels: prep.labels, centers: null, box: BOX.UNIT, title: '', face: FACE.REGULAR }
  const markInk = new Float32Array(prep.rows * 4)
  for (let i = 0; i < prep.rows; i++) chromeColor(INK.MARK, markInk, i * 4)
  return { valueSpec, names, markInk }
})

/** The frame the chrome measures to. */
function layoutOf({ valueSpec, names }: Chrome, text: Typesetter): FrameLayout {
  const horizontal = names.side === 'left'
  const band = namesBand(names, text, horizontal ? Infinity : undefined)
  return {
    ...BARE_FRAME,
    left: horizontal ? namesReserve(names, text) : axisReserve(valueSpec, text),
    titles: { bottom: axisTitle(text, horizontal ? valueSpec.title : ''), left: axisTitle(text, horizontal ? '' : valueSpec.title) },
    bottom: horizontal ? axisReserve(valueSpec, text) : namesReserve(names, text),
    spillRight: horizontal ? 0 : namesSpill(names, text),
    rows: horizontal ? band : null,
    columns: horizontal ? null : band,
  }
}

/** Fade bases: each axis takes the fades of its side. */
const valueFade = (horizontal: boolean) => (horizontal ? FADE.X : FADE.Y)
const nameFade = (horizontal: boolean) => (horizontal ? FADE.Y : FADE.X)


/** Why the plot does not draw at all, the first reason that holds; null when it draws. */
function dataPlaceholder(input: BeeswarmInput): PlotPlaceholderContent | null {
  if (input.refusal) return input.refusal
  if (input.noParticipants) return input.noRange ?? NO_PARTICIPANTS_MESSAGE
  if (input.data.length === 0) return input.emptyPlaceholder ?? 'Nothing to compare on this stimulus'
  return null
}

// ---------------------------------------------------------------------------------------------
// decide and place
// ---------------------------------------------------------------------------------------------

const levelFade = (level: number) => DOT_FADE + (((level % 3) + 3) % 3)

function decide(input: BeeswarmInput, frame: DecideFrame): BeeswarmDecision | Refusal {
  const refused = dataPlaceholder(input)
  if (refused !== null) return refuse(refused)
  const fades = new Float32Array(FADE_CHANNELS)
  const horizontal = input.orientation !== 'vertical'
  const fit = cannotFitPlaceholder(horizontal ? 'height' : 'width', input.cannotFitHints ?? [])
  const prep = prepareSwarm(input)
  const chrome = chromeOf(input)
  // The rows' least thickness across them, content px: the frame gives way to it.
  const least = prep.rows * MIN_ROW_DOT_WIDTHS * DOT_PITCH
  const reserved: FrameLayout = { ...layoutOf(chrome, frame.text), minDataWidth: horizontal ? 0 : least, minDataHeight: horizontal ? least : 0 }
  // DATA's length along the value axis and across the rows, content px.
  const lengths = (boxes: Float32Array): [number, number] => {
    const dw = boxValue(boxes, BOX.DATA, 2)
    const dh = boxValue(boxes, BOX.DATA, 3)
    return horizontal ? [dw, dh] : [dh, dw]
  }
  // Upright, the value axis is decided on DATA's height, which LEFT's width leaves alone; LEFT then holds the labels it shows.
  const axis = decideAxis(chrome.valueSpec, lengths(frameBoxes(reserved, frame.width, frame.height))[0], frame.text, fades, valueFade(horizontal))
  const layout = horizontal ? reserved : { ...reserved, left: labelsReserve(chrome.valueSpec, axis, frame.text) }
  const [length, across] = lengths(frameBoxes(layout, frame.width, frame.height))
  const fitted = fitFrame(layout, frame.width, frame.height)
  const names = decideNames(chrome.names, across, frame.text, fades, nameFade(horizontal), horizontal ? fitted.rows : fitted.columns)
  fitGuard(fades, frame, fit, (w, h) => cannotFit(frameBoxes(layout, w, h), BOX.DATA, layout.minDataWidth, layout.minDataHeight))
  let swarm: Swarm | null = null
  if (!input.proportion) {
    const level = cellLevel(length)
    const t0 = across / prep.rows
    const t1 = lengths(frameBoxes(layout, frame.width + (horizontal ? 0 : DECIDE_STEP), frame.height + (horizontal ? DECIDE_STEP : 0)))[1] / prep.rows
    const at = (l: number) => offsetsAt(prep, l, t0, t1)
    swarm = { level, offsets: [at(level - 1), at(level), at(level + 1)] }
    fades[levelFade(level)] = 1
  }
  const sizeKey = swarm === null ? 'bars' : `${swarm.level}:${frame.width}x${frame.height}`
  return {
    emitKey: `${axis.key}|${names.key}|${sizeKey}`, fades, horizontal, frame: layout, fit, axis, names, swarm,
  }
}

function place(d: BeeswarmDecision, width: number, height: number, cs: number, boxes: Float32Array, channels: Float32Array): void {
  placeFrame(d, width, height, cs, boxes, channels)
  const data = BOX.DATA * BOX_STRIDE
  const x = boxes[data]
  const y = boxes[data + 1]
  const w = boxes[data + 2]
  const h = boxes[data + 3]
  const r = DOT_RADIUS * cs
  const dots = BOX_DOTS * BOX_STRIDE
  boxes[dots] = d.horizontal ? x - r : x
  boxes[dots + 1] = d.horizontal ? y : y - r
  boxes[dots + 2] = d.horizontal ? w + 2 * r : w
  boxes[dots + 3] = d.horizontal ? h : h + 2 * r
}

// ---------------------------------------------------------------------------------------------
// emit
// ---------------------------------------------------------------------------------------------

/** Declares the frame, the kit's boxes and the value scale: shared by emit and overlay. */
function declare(b: SceneBuilder, prep: PreparedSwarm, horizontal: boolean): void {
  declareFrame(b, horizontal ? 0 : NONE8, horizontal ? NONE8 : 0)
  b.box(BOX_DOTS, ROLE.DATA)
  if (horizontal) b.scale(0, prep.lo, prep.ticksPerUnit, prep.lo, prep.span)
  else b.scale(0, prep.lo, prep.ticksPerUnit, prep.lo + prep.span, -prep.span)
}

/** Writes a mark at a value along the axis and a unit position plus content px across the rows. */
interface Writer {
  horizontal: boolean
  b: SceneBuilder
}

function clampValue(prep: PreparedSwarm, v: number): number {
  return Math.min(Math.max(v, prep.lo), prep.hi)
}

function within(prep: PreparedSwarm, v: number): boolean {
  return v >= prep.lo && v <= prep.hi
}

/** A line across the row at one value: the mean, the median, a cap. Thick marks get round ends trimmed by their half width. */
function crossLine(w: Writer, value: number, center: number, half: number, width: number, ink: number): void {
  const round = width > 1
  const reach = half - (round ? width / 2 : 0)
  if (w.horizontal) w.b.line(BOX.DATA, value, center, value, center, 0, -reach, 0, reach, width, ink, 0, 0, round)
  else w.b.line(BOX.DATA, center, value, center, value, -reach, 0, reach, 0, width, ink, 0, 0, round)
}

/** A line along the value axis at the row's centre: a whisker or an error bar. */
function valueLine(w: Writer, from: number, to: number, center: number, ink: number): void {
  if (w.horizontal) w.b.line(BOX.DATA, from, center, to, center, 0, 0, 0, 0, MARKER_WIDTH_THIN, ink)
  else w.b.line(BOX.DATA, center, from, center, to, 0, 0, 0, 0, MARKER_WIDTH_THIN, ink)
}

/** The boxplot's box, an outline half a pixel outside the quartiles as the old stroke was, so an empty IQR still shows. */
function boxOutline(w: Writer, q1: number, q3: number, center: number, half: number, ink: number): void {
  if (w.horizontal) w.b.rect(BOX.DATA, q1, center, q3, center, -0.5, -half, 0.5, half, ink, 0, MARKER_WIDTH_THIN)
  // On a value axis that grows upward the larger value is the top edge.
  else w.b.rect(BOX.DATA, center, q3, center, q1, -half, -0.5, half, 0.5, ink, 0, MARKER_WIDTH_THIN)
}

function emitSummary(w: Writer, prep: PreparedSwarm, type: StatisticalOverlayType, item: CategoryDistribution, center: number, ink: number): void {
  const stats = item.stats
  if (type === 'none' || !stats || stats.count === 0) return
  const half = MARKER_HALF_EXTENT
  const capHalf = half * MARKER_CAP_RATIO
  const at = (v: number) => clampValue(prep, v)
  if (type === 'boxplot') {
    w.b.begin(ROLE.ANNOTATION, 0, stats.median)
    if (stats.count === 1) {
      crossLine(w, at(stats.median), center, half, MARKER_WIDTH_MEDIAN, ink)
      w.b.end()
      return
    }
    valueLine(w, at(stats.q1), at(stats.whiskerLow), center, ink)
    valueLine(w, at(stats.q3), at(stats.whiskerHigh), center, ink)
    if (within(prep, stats.whiskerLow)) crossLine(w, stats.whiskerLow, center, capHalf, MARKER_WIDTH_THIN, ink)
    if (within(prep, stats.whiskerHigh)) crossLine(w, stats.whiskerHigh, center, capHalf, MARKER_WIDTH_THIN, ink)
    boxOutline(w, at(stats.q1), at(stats.q3), center, half, ink)
    if (within(prep, stats.median)) crossLine(w, stats.median, center, half, MARKER_WIDTH_MEDIAN, ink)
    w.b.end()
    return
  }
  w.b.begin(ROLE.ANNOTATION, 0, stats.mean)
  // SD is undefined below two values; the CI below two participants.
  const spread = type === 'meanSd' ? stats.sd : stats.ci95
  if (Number.isFinite(spread)) {
    valueLine(w, at(stats.mean - spread), at(stats.mean + spread), center, ink)
    if (within(prep, stats.mean - spread)) crossLine(w, stats.mean - spread, center, capHalf, MARKER_WIDTH_THIN, ink)
    if (within(prep, stats.mean + spread)) crossLine(w, stats.mean + spread, center, capHalf, MARKER_WIDTH_THIN, ink)
  }
  if (within(prep, stats.mean)) crossLine(w, stats.mean, center, half, MARKER_WIDTH_MEDIAN, ink)
  w.b.end()
}

/** One row's dots: one mark where the three levels agree, else one per level under its level's fade. */
function emitDots(w: Writer, prep: PreparedSwarm, swarm: Swarm, row: number, center: number, color: number): void {
  const [below, at, above] = swarm.offsets
  const same = (p: Offsets, k: number) => p.unit[k] === at.unit[k] && p.px[k] === at.px[k]
  const dot = (p: Offsets, k: number) => {
    const across = center + p.unit[k]
    if (w.horizontal) w.b.disc(BOX.DATA, prep.drawn[k], across, 0, p.px[k], DOT_RADIUS, color)
    else w.b.disc(BOX.DATA, across, prep.drawn[k], p.px[k], 0, DOT_RADIUS, color)
  }
  for (let k = prep.rowStart[row]; k < prep.rowStart[row + 1]; k++) {
    if (same(below, k) && same(above, k)) {
      w.b.fade(NONE8)
      dot(at, k)
      continue
    }
    for (let j = 0; j < 3; j++) {
      w.b.fade(PLACE_CHANNELS + levelFade(swarm.level - 1 + j))
      dot(swarm.offsets[j], k)
    }
  }
  w.b.fade(NONE8)
}

function emit(input: BeeswarmInput, d: BeeswarmDecision, b: SceneBuilder): void {
  const prep = prepareSwarm(input)
  const chrome = chromeOf(input)
  const n = prep.rows
  const horizontal = d.horizontal
  // In this order after the chrome: the name inks, the data colours, the marker inks (tint reads them).
  const inks = emitChromeColors(b, { names: [chrome.names] })
  const dotBase = b.colors(prep.colors)
  const markBase = b.colors(chrome.markInk)
  const delimiter = b.colors(cssRgba(UI_COLORS.BORDER_DEFAULT))
  const w: Writer = { horizontal, b }
  declare(b, prep, horizontal)

  emitGrid(b, chrome.valueSpec, d.axis, valueFade(horizontal))
  // The delimiters between slots, under the data.
  b.clip(BOX.DATA)
  for (let i = 1; i < n; i++) {
    const u = i / n
    if (horizontal) b.line(BOX.UNIT, 0, u, 1, u, 0, 0, 0, 0, 1, delimiter)
    else b.line(BOX.UNIT, u, 0, u, 1, 0, 0, 0, 0, 1, delimiter)
  }
  b.plain()

  if (input.proportion) {
    // A rate is a bar from the baseline, never a swarm of 0s and 1s, and never an error band.
    b.clip(BOX.DATA)
    const zero = clampValue(prep, 0)
    for (let i = 0; i < n; i++) {
      const v = clampValue(prep, input.data[i].value)
      const lo = Math.min(v, zero)
      const hi = Math.max(v, zero)
      const a = (i + BAR_GAP) / n
      const z = (i + 1 - BAR_GAP) / n
      b.begin(ROLE.DATA, i + 1, input.data[i].value)
      if (horizontal) b.rect(BOX.DATA, lo, a, hi, z, 0, 0, 0, 0, dotBase + i)
      else b.rect(BOX.DATA, a, hi, z, lo, 0, 0, 0, 0, dotBase + i)
      b.end()
    }
    b.plain()
  }

  emitAxis(b, chrome.valueSpec, d.axis, valueFade(horizontal))
  emitNames(b, chrome.names, d.names, inks.names[0], nameFade(horizontal))

  // The dots and the summary come after the axis, so its rule never slices a dot at the axis's end.
  if (d.swarm !== null) {
    b.clip(BOX_DOTS)
    for (let i = 0; i < n; i++) {
      b.begin(ROLE.DATA, i + 1, input.data[i].value)
      b.id(i + 1)
      emitDots(w, prep, d.swarm, i, (i + 0.5) / n, dotBase + i)
      b.id(0)
      b.end()
    }
    b.plain()
    // The summary keeps the tight clip: a whisker past the axis is cut at its edge.
    b.clip(BOX.DATA)
    const type = input.statisticalOverlay ?? 'none'
    for (let i = 0; i < n; i++) emitSummary(w, prep, type, input.data[i], (i + 0.5) / n, markBase + i)
    b.plain()
  }
}

// ---------------------------------------------------------------------------------------------
// overlay, tint, hit
// ---------------------------------------------------------------------------------------------

/** The hovered row's strip and a dashed guide at the pointer's value, in the cursor's inks. */
function overlay(input: BeeswarmInput, d: BeeswarmDecision, state: BeeswarmState, b: SceneBuilder): void {
  emitChromeColors(b)
  const hover = state.hover
  if (hover === null || hover.kind !== 'slot' || hover.rowIndex < 0 || hover.rowIndex >= input.data.length) {
    declareFrame(b)
    return
  }
  const prep = prepareSwarm(input)
  declare(b, prep, d.horizontal)
  const n = prep.rows
  const i = hover.rowIndex
  const v = clampValue(prep, hover.value)
  overlayStrip(b, BOX.UNIT, d.horizontal, i / n, (i + 1) / n)
  b.clip(BOX.DATA)
  if (d.horizontal) b.line(BOX.DATA, v, 0, v, 1, 0, 0, 0, 0, 1, INK.CURSOR, CURSOR_DASH, CURSOR_GAP)
  else b.line(BOX.DATA, 0, v, 1, v, 0, 0, 0, 0, 1, INK.CURSOR, CURSOR_DASH, CURSOR_GAP)
  b.plain()
}

/** The highlights of slots this plot draws: only they dim anything. */
function drawn(prep: PreparedSwarm, highlights: readonly number[]): number[] {
  return drawnHighlights(highlights, h => prep.ids.some((id, i) => prep.hasId[i] === 1 && id === h))
}

/** Dims the data colour, marker ink and name ink of every slot off the highlight; a highlight this plot does not draw dims nothing. */
function tint(input: BeeswarmInput, d: BeeswarmDecision, state: BeeswarmState, palette: Float32Array): void {
  const prep = prepareSwarm(input)
  const n = prep.rows
  const shown = drawn(prep, state.highlights)
  if (shown.length === 0) return
  const lit = (i: number) => prep.hasId[i] === 1 && shown.includes(prep.ids[i])
  const names = chromeInks({ names: [chromeOf(input).names] }).names[0]
  for (let i = 0; i < n; i++) {
    if (lit(i)) continue
    dimEntry(palette, names + i)
    dimEntry(palette, names + n + i)
    dimEntry(palette, names + 2 * n + i)
  }
}

function pushStats(content: TooltipRow[], stats: CategoryDistribution['stats'], unit: string): void {
  if (!stats || stats.count <= 0) return
  content.push(
    // Several values per participant: the CI's n is the participants.
    { key: 'Stats', value: stats.participants < stats.count ? `n = ${stats.count} (${stats.participants} participants)` : `n = ${stats.count}` },
    { key: '', value: `Mean = ${formatCompact(stats.mean, unit)}` },
    { key: '', value: `Median = ${formatCompact(stats.median, unit)}` },
  )
  // Below two values SD and the interval are undefined; 0 would read as perfect agreement.
  if (Number.isFinite(stats.sd)) content.push({ key: '', value: `SD = ${formatCompact(stats.sd, unit)}` })
  if (Number.isFinite(stats.ci95)) content.push({ key: '', value: `95% CI = ±${formatCompact(stats.ci95, unit)}` })
}

/**
 * A name (a click toggles its slot's highlight when the slot has a ref), else the row under the pointer
 * and what it says: the slot, the value at the pointer, and the participants whose dots lie within
 * a dot radius along the axis, else the row's statistics.
 */
function hit(input: BeeswarmInput, d: BeeswarmDecision, probe: HitProbe): PlotHit<BeeswarmTarget | ChromeTarget> | null {
  const prep = prepareSwarm(input)
  const chrome = chromeOf(input)
  const named = hitChrome(probe, { names: [{ spec: chrome.names, decision: d.names, refs: prep.ids }] })
  if (named !== null && named.target.kind === 'name') {
    const i = named.target.item
    // A slot without a ref toggles nothing: its name alone.
    return prep.hasId[i] === 1 ? named : { target: named.target, rows: [{ key: '', value: prep.labels[i] }], x: named.x, y: named.y }
  }
  const p = probe.placement
  const horizontal = d.horizontal
  const across = unitAt(p, BOX.DATA, horizontal ? 1 : 0, horizontal ? probe.y : probe.x)
  if (!(across >= 0 && across <= 1)) return null
  const along = horizontal ? probe.x : probe.y
  const axis = horizontal ? 0 : 1
  const lengthPx = p.boxes[BOX.DATA * BOX_STRIDE + 2 + axis]
  const unit = unitAt(p, BOX.DATA, axis, along)
  const reach = (DOT_RADIUS * p.contentScale) / lengthPx
  if (!(unit >= -reach && unit <= 1 + reach)) return null
  const rowIndex = Math.min(Math.floor(across * prep.rows), prep.rows - 1)
  const item = input.data[rowIndex]
  const unitName = input.unit ?? ''
  const real = prep.hi - prep.lo
  const value = real > 0 ? dataAt(probe.scene, p, BOX.DATA, axis, along) : prep.lo
  const rows: TooltipRow[] = [
    { key: input.itemTooltipKey ?? 'Category', value: item.label },
    // The axis value under the pointer, not a data point.
    { key: 'At pointer', value: formatCompact(value, unitName) },
  ]
  // On a dot means within its radius along the axis; a bar has no dots to be on.
  const tolerance = input.proportion ? 0 : DOT_RADIUS * p.contentScale
  const values = item.individualValues
  const owners = item.individualOwners
  // Who is near the pointer, by owner: a name is looked up only for those listed.
  const nearby = new Map<number, number>()
  if (values && owners) {
    for (let k = 0; k < values.length; k++) {
      if (!item.ownerNames[owners[k]]) continue
      const ratio = real > 0 ? (clampValue(prep, values[k]) - prep.lo) / real : 0
      const at = horizontal ? ratio : 1 - ratio
      if (Math.abs(at - unit) * lengthPx <= tolerance) nearby.set(owners[k], (nearby.get(owners[k]) ?? 0) + 1)
    }
  }
  if (nearby.size > 0 && owners) {
    // A participant with several values in the slot is listed once, with a count.
    const isMultiValue = owners.length > new Set(owners).size
    const listed = [...nearby].sort((a, b) => b[1] - a[1])
    const maxShow = 4
    listed.slice(0, maxShow).forEach(([owner, count], i) => {
      const name = item.ownerNames[owner] ?? ''
      rows.push({ key: i === 0 ? 'Nearby' : '', value: isMultiValue ? `${name} × ${count}` : name })
    })
    if (listed.length > maxShow) rows.push({ key: '', value: `+${listed.length - maxShow} others` })
  } else {
    pushStats(rows, item.stats, unitName)
  }
  return { target: { kind: 'slot', rowIndex, value }, rows, x: probe.x, y: probe.y }
}

export const beeswarmSceneKit = defineSceneKit<BeeswarmInput, BeeswarmDecision, PlotHit<BeeswarmTarget | ChromeTarget>, BeeswarmState>({
  name: 'beeswarm',
  decide,
  place,
  emit,
  overlay,
  tint,
  hit,
})
