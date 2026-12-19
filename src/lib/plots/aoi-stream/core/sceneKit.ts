// The AOI Timeline on the plot engine: one AOI metric over time bins as a streamgraph, a stack
// from zero sorted per bin (distribution), offset ridgelines or a heatmap with a row per AOI.
// Highlights, the hovered bin and the plot cursor come in the state, never the input.
//
// Every form is drawn in the unit space of DATA (BOX.UNIT, its unscaled twin), where the canvas
// layout's geometry is the same at every size:
//   - the stream is one band field, a layer per AOI between its two boundaries, so neighbouring
//     bands share their edge exactly.
//   - the ridges and their reliefs are layers of one band field, each drawn by its own mark in
//     order, so a later ridge covers an earlier one.
//   - the distribution's flat blocks are rects, each bin's stack painted from its left edge to
//     the right edge of the data and overpainted by the next bin, so neighbours never abut and a
//     block edge blends with its neighbour, not with the sheet.
//   - the heatmap is one grid field of hard cells, a row per AOI and a column per bin.
// The axes, row names, legend, colour bar and placeholder are the shared chrome's.
import { binRow, formatCompact } from '$lib/plots/shared/labels'
import { AREA_DIVIDER } from '$lib/plots/shared/const'
import { ticksPerUnitFor, type DecideFrame, type Decision, type HitProbe } from '$lib/render/kit'
import { FADE_CHANNELS, NONE8, PLACE_CHANNELS, ROLE, type SceneBuilder } from '$lib/render/scene'
import { axisLeast, axisReserve, axisTitle, labelsReserve, decideAxis, declareTime, emitAxis, emitTitle, timeAxis, timeTicks, type AxisDecision, type AxisSpec } from '$lib/render/chrome/axes'
import { BARE_FRAME, BOX, boxValue, cannotFit, declareFrame, FADE, fitFrame, frameBoxes, type FrameLayout } from '$lib/render/chrome/frame'
import { hitChrome, overlayStrip, overlayTimeCursor, unitIn, type ChromeTarget, type PlotHit, type PlotState, type TooltipRow } from '$lib/render/chrome/hover'
import { decideColorbar, decideLegend, emitColorbar, emitHeatRamp, emitLegend, legendBand, type LegendDecision } from '$lib/render/chrome/legend'
import { decideNames, emitNames, namesBand, namesReserve, type NamesDecision } from '$lib/render/chrome/names'
import { defineSceneKit, fitGuard, refuse, timelineReason, type Refusal, type SceneDecision } from '$lib/render/chrome/placeholder'
import { dimExcept, dimLegend, drawnHighlights } from '$lib/render/chrome/tint'
import { chromeInks, cssRgba, emitChromeColors, FACE, INK, TICK_LABEL_GAP, capHeight } from '$lib/render/chrome/tokens'
import { prepare, type Prepared } from './scenePrepare'
import type { AoiStreamInput } from './view'

/** The bin under the pointer and its centre time, recording ms: what hovering it marks and publishes. */
export interface AoiStreamBin {
  readonly kind: 'bin'
  readonly binIndex: number
  readonly time: number
}

export type AoiStreamTarget = AoiStreamBin | ChromeTarget
export type AoiStreamHit = PlotHit<AoiStreamTarget>
export type AoiStreamState = PlotState<AoiStreamTarget>

export interface AoiStreamDecision extends SceneDecision {
  readonly x: AxisDecision | null
  /** The value axis: the stream's centred one, the distribution's from zero. */
  readonly y: AxisDecision | null
  /** The heatmap's row names. */
  readonly names: NamesDecision | null
  readonly legend: LegendDecision | null
}

/** Fade channel of the distribution's dividers: shown while a bin is 5 px wide or more. */
const DIVIDER_FADE = FADE.KIT
const DIVIDER_MIN_BIN = 5
/** The ridgeline scale bar: its distance from the data, its ticks, its labels' gap and size (AXIS_CONFIG.fontSize - 2). */
const BAR_OFFSET = 5
const BAR_TICK = 5
const BAR_LABEL_GAP = 3
const BAR_TEXT = 10
function timeSpec(input: AoiStreamInput): AxisSpec {
  const t = input.data.timeline
  return timeAxis(t.minValue, t.maxValue, input.data.timeAxisTitle, input.data.joins)
}

/** Stream: centred on zero, each tick mirrored with its unsigned value. Distribution: zero to the max. Null for the row forms. */
function valueSpec(input: AoiStreamInput, p: Prepared): AxisSpec | null {
  if (p.alignment !== 'stream' && p.alignment !== 'distribution') return null
  const mirror = p.alignment === 'stream'
  return { side: 'left', format: 'number', lo: 0, hi: p.axisMax, scale: 1, title: input.data.yAxisLabel, mirror }
}

/** LEFT for the ridgeline: the scale bar's widest label right of its ticks. */
function ridgeReserve(p: Prepared, frame: DecideFrame): number {
  if (p.ridge === null) return 0
  let widest = 0
  for (const t of p.ridge.reserveTexts) widest = Math.max(widest, frame.text.measure(t, FACE.REGULAR) * BAR_TEXT)
  return BAR_OFFSET + BAR_TICK + BAR_LABEL_GAP + widest - TICK_LABEL_GAP
}

/** The categorical legend: every form but the heatmap, whose rows are named. */
const legendOf = (p: Prepared) => (p.alignment !== 'heatmap' && p.n > 0 ? p.legend : null)

function decide(input: AoiStreamInput, frame: DecideFrame): AoiStreamDecision | Refusal {
  const reason = timelineReason(input.data.refusal, input.data.participants === 0, input.data.leftOut)
  if (reason !== null) return refuse(reason)
  if (input.data.binCount <= 0) return refuse(null)
  const fades = new Float32Array(FADE_CHANNELS)

  const p = prepare(input)
  const text = frame.text
  const x = timeSpec(input)
  const y = valueSpec(input, p)
  const legend = legendOf(p)
  const reserved: FrameLayout = {
    ...BARE_FRAME,
    left: y !== null ? axisReserve(y, text) : p.names !== null ? namesReserve(p.names, text) : ridgeReserve(p, frame),
    titles: { bottom: axisTitle(text, x.title), left: axisTitle(text, p.names === null ? input.data.yAxisLabel : '') },
    rows: p.names === null ? null : namesBand(p.names, text, Infinity),
    bottom: axisReserve(x, text),
    // The legend gives way before the value axis crowds; the fit guard stays the kit's own.
    minDataHeight: Math.max(p.minDataHeight, y === null ? 0 : axisLeast(y, text)),
    colorbar: p.heat !== null ? decideColorbar(p.heat.colorbar, text) : null,
    legend: legend === null ? null : legendBand(legend, text),
  }
  // The value axis is decided on DATA's height, which LEFT's width leaves alone; LEFT then holds the labels it shows.
  const reservedH = boxValue(frameBoxes(reserved, frame.width, frame.height), BOX.DATA, 3)
  const yd = y === null ? null : decideAxis(y, y.mirror ? reservedH / 2 : reservedH, text, fades, FADE.Y)
  const layout = y === null || yd === null ? reserved : { ...reserved, left: labelsReserve(y, yd, text) }
  const boxes = frameBoxes(layout, frame.width, frame.height)
  const dataW = boxValue(boxes, BOX.DATA, 2)
  const dataH = boxValue(boxes, BOX.DATA, 3)
  const ld = legend === null ? null : decideLegend(legend, frame.width, text, fades, FADE.LEGEND, boxValue(boxes, BOX.LEGEND, 3))
  const xd = decideAxis(x, dataW, text, fades, FADE.X)
  const nd = p.names === null ? null : decideNames(p.names, dataH, text, fades, FADE.Y, fitFrame(layout, frame.width, frame.height).rows)
  const fit = p.n > 0 ? p.fit : null
  if (fit !== null) fitGuard(fades, frame, fit, (w, h) => cannotFit(frameBoxes(layout, w, h), BOX.DATA, 0, p.minDataHeight))
  fades[DIVIDER_FADE] = dataW / p.bins >= DIVIDER_MIN_BIN ? 1 : 0
  return {
    emitKey: `${p.alignment} ${xd.key} ${yd?.key ?? ''} ${nd?.key ?? ''} ${ld?.key ?? ''}`,
    fades,
    frame: layout,
    x: xd,
    y: yd,
    names: nd,
    legend: ld,
    fit,
  }
}

/** The frame's boxes and scales: time on 0 (DATA and X_AXIS), values on 1 (Y_AXIS) where the form has a value axis. */
function declareScales(b: SceneBuilder, input: AoiStreamInput, p: Prepared): void {
  const valued = p.alignment === 'stream' || p.alignment === 'distribution'
  declareFrame(b, 0, valued ? 1 : NONE8)
  const t = input.data.timeline
  declareTime(b, t.minValue, timeTicks(t.maxValue - t.minValue), t.minValue, t.maxValue)
  if (p.alignment === 'stream') b.scale(1, -p.axisMax, ticksPerUnitFor(2 * p.axisMax, 1 << 16), p.axisMax, -2 * p.axisMax)
  if (p.alignment === 'distribution') b.scale(1, 0, ticksPerUnitFor(p.axisMax, 1 << 16), p.axisMax, -p.axisMax)
}

/** The kit's palette after the chrome's: the divider, then the ridgeline's band layers. */
function kitInks(p: Prepared) {
  const next = chromeInks({ names: [p.names], legend: legendOf(p) }).next
  return { divider: next, band: next + 1 }
}

function emit(input: AoiStreamInput, d: AoiStreamDecision, b: SceneBuilder): void {
  const p = prepare(input)
  const inks = emitChromeColors(b, { names: [p.names], legend: legendOf(p) })
  const own = kitInks(p)
  b.colors(cssRgba(AREA_DIVIDER.COLOR))
  if (p.ridge !== null) b.colors(p.ridge.band.colors)
  declareScales(b, input, p)

  b.begin(ROLE.DATA)
  b.clip(BOX.UNIT)
  if (p.alignment === 'stream') emitStream(b, p, inks.legend, own.divider)
  else if (p.alignment === 'distribution') emitDistribution(b, p, inks.legend, own.divider)
  else if (p.alignment === 'ridgeline') emitRidgeline(b, p, own.band, own.divider)
  else emitHeatmap(b, p, own.divider)
  b.plain()
  b.end()

  const y = valueSpec(input, p)
  if (d.x !== null) emitAxis(b, timeSpec(input), d.x, FADE.X)
  if (y !== null && d.y !== null) emitAxis(b, y, d.y, FADE.Y)
  if (p.names !== null && d.names !== null) emitNames(b, p.names, d.names, inks.names[0], FADE.Y)
  if (p.alignment === 'ridgeline') emitScaleBar(b, input, p)
  if (p.heat !== null && d.frame.colorbar !== null) emitColorbar(b, p.heat.colorbar, d.frame.colorbar)
  const legend = legendOf(p)
  if (legend !== null && d.legend !== null) emitLegend(b, legend, d.legend, inks.legend, FADE.LEGEND)
}

// ---------------------------------------------------------------------------------------------
// The four forms
// ---------------------------------------------------------------------------------------------

/** The polyline's segments as round-capped strokes, so they join as a path (the canvas outline). */
function strokePolyline(b: SceneBuilder, xs: Float32Array, ys: Float32Array, at: number, color: number): void {
  for (let i = 0; i + 1 < xs.length; i++) {
    if (xs[i + 1] > xs[i]) b.line(BOX.UNIT, xs[i], ys[at + i], xs[i + 1], ys[at + i + 1], 0, 0, 0, 0, AREA_DIVIDER.WIDTH, color, 0, 0, true)
  }
}

/** One band field, a layer per AOI in its legend colour, then the dividers over every boundary, as the canvas stroked each closed band. */
function emitStream(b: SceneBuilder, p: Prepared, first: number, divider: number): void {
  if (p.n === 0) return
  const field = b.bands(p.xs, p.lines, p.n + 1, first)
  b.bandMark(BOX.UNIT, 0, 0, 1, 1, 0, 0, 0, 0, field, 0, p.n)
  for (let k = 0; k <= p.n; k++) strokePolyline(b, p.xs, p.lines, k * p.knots, divider)
}

/**
 * Per bin, the sheet above the stack, then each block from the top rank down as the area below
 * its top: all from the bin's left edge to the middle of the next bin, which paints over the rest,
 * so neighbours never abut and only the last bin meets the data's right edge. The sheet reaches
 * one content px under the stack's top, so the top edge blends with the sheet and not with the
 * bin before.
 */
function emitDistribution(b: SceneBuilder, p: Prepared, first: number, divider: number): void {
  const { n, bins } = p
  const stack = p.stack
  if (stack === null) return
  const { order, heights } = stack
  for (let i = 0; i < bins; i++) {
    const x0 = i / bins
    const x1 = Math.min((i + 1.5) / bins, 1)
    const h = i * (n + 1)
    b.rect(BOX.UNIT, x0, 0, x1, heights[h + n], 0, 0, 0, 1, INK.SHEET)
    for (let r = n - 1; r >= 0; r--) {
      const top = heights[h + r + 1]
      if (!(top < heights[h + r])) continue
      const s = order[i * n + r]
      b.begin(ROLE.DATA, s + 1)
      b.rect(BOX.UNIT, x0, top, x1, 1, 0, 0, 0, 0, first + s)
      b.end()
    }
  }
  // The dividers: every block's top and bottom, and its sides where its rank's neighbour differs.
  b.fade(PLACE_CHANNELS + DIVIDER_FADE)
  for (let i = 0; i < bins; i++) {
    const x0 = i / bins
    const x1 = (i + 1) / bins
    const h = i * (n + 1)
    for (let r = 0; r < n; r++) {
      const lo = heights[h + r]
      const hi = heights[h + r + 1]
      if (!(hi < lo)) continue
      b.line(BOX.UNIT, x0, hi, x1, hi, 0, 0, 0, 0, AREA_DIVIDER.WIDTH, divider)
      b.line(BOX.UNIT, x0, lo, x1, lo, 0, 0, 0, 0, AREA_DIVIDER.WIDTH, divider)
    }
  }
  for (let i = 0; i <= bins; i++) {
    const x = i / bins
    for (let r = 0; r < n; r++) {
      const left = i > 0 ? (i - 1) * (n + 1) + r : -1
      const right = i < bins ? i * (n + 1) + r : -1
      const leftOn = left >= 0 && heights[left + 1] < heights[left]
      const rightOn = right >= 0 && heights[right + 1] < heights[right]
      const same = leftOn && rightOn && order[(i - 1) * n + r] === order[i * n + r]
      if (same) {
        // One run across the edge: only the steps of its top and bottom.
        sideLine(b, x, heights[left + 1], heights[right + 1], divider)
        sideLine(b, x, heights[left], heights[right], divider)
        continue
      }
      if (leftOn) sideLine(b, x, heights[left + 1], heights[left], divider)
      if (rightOn) sideLine(b, x, heights[right + 1], heights[right], divider)
    }
  }
  b.fade(NONE8)
}

function sideLine(b: SceneBuilder, x: number, a: number, z: number, color: number): void {
  if (a === z) return
  b.line(BOX.UNIT, x, Math.min(a, z), x, Math.max(a, z), 0, 0, 0, 0, AREA_DIVIDER.WIDTH, color)
}

/**
 * Ridges from the top strip down, each over the ones before: its layer, its outline and baseline.
 * Then the reliefs, pair by pair in order, so the last pair painted is on top.
 */
function emitRidgeline(b: SceneBuilder, p: Prepared, first: number, divider: number): void {
  const ridge = p.ridge
  if (ridge === null || p.n === 0) return
  const band = ridge.band
  const field = b.bands(band.xs, band.ys, band.lines, first)
  for (let s = 0; s < p.n; s++) {
    const base = ridge.baselines[s]
    b.begin(ROLE.DATA, s + 1)
    b.bandMark(BOX.UNIT, 0, 0, 1, 1, 0, 0, 0, 0, field, 2 * s, 1)
    strokePolyline(b, p.xs, p.lines, s * p.knots, divider)
    b.line(BOX.UNIT, 0, base, 1, base, 0, 0, 0, 0, AREA_DIVIDER.WIDTH, divider)
    b.line(BOX.UNIT, 0, base, 1, base, 0, 0, 0, 0, 1, INK.GRID)
    b.end()
  }
  for (let q = 0; q < ridge.pairs.length; q += 2) {
    b.begin(ROLE.DATA, ridge.pairs[q + 1] + 1)
    b.bandMark(BOX.UNIT, 0, 0, 1, 1, 0, 0, 0, 0, field, 2 * p.n + q, 1)
    b.end()
  }
}

/** The inactive colour under one grid field of hard cells, then the row dividers. */
function emitHeatmap(b: SceneBuilder, p: Prepared, divider: number): void {
  const heat = p.heat
  if (heat === null || p.n === 0) return
  const ramp = emitHeatRamp(b, heat, 0, 1)
  const field = b.grid(heat.cells, p.bins, p.n, ramp)
  b.rect(BOX.UNIT, 0, 0, 1, 1, 0, 0, 0, 0, INK.INACTIVE)
  b.gridMark(BOX.UNIT, 0, 0, 1, 1, 0, 0, 0, 0, field)
  for (let s = 1; s < p.n; s++) b.line(BOX.UNIT, 0, s / p.n, 1, s / p.n, 0, 0, 0, 0, AREA_DIVIDER.WIDTH, divider)
}

/**
 * A bar of the ridges' scale left of the data, centred on it: its value above the top tick, 0
 * below the bottom one, so the two never meet however short the bar.
 */
function emitScaleBar(b: SceneBuilder, input: AoiStreamInput, p: Prepared): void {
  const ridge = p.ridge
  if (ridge === null) return
  b.begin(ROLE.AXIS_Y)
  if (ridge.barValue > 0) {
    const h = ridge.barValue * ridge.unitPerValue
    const y0 = 0.5 - h / 2
    const y1 = 0.5 + h / 2
    const x = -BAR_OFFSET
    const cap = capHeight(b.text, FACE.REGULAR) * BAR_TEXT
    b.line(BOX.UNIT, 0, y0, 0, y1, x, 0, x, 0, 1, INK.RULE)
    b.line(BOX.UNIT, 0, y0, 0, y0, x - BAR_TICK, 0, x, 0, 1, INK.RULE)
    b.line(BOX.UNIT, 0, y1, 0, y1, x - BAR_TICK, 0, x, 0, 1, INK.RULE)
    const labelX = x - BAR_TICK - BAR_LABEL_GAP
    b.begin(ROLE.TICK_LABEL, 1, 0)
    b.label('0', FACE.REGULAR, BAR_TEXT, BOX.UNIT, 0, y1, labelX, cap, INK.SCALE, 1)
    b.end()
    b.begin(ROLE.TICK_LABEL, 2, ridge.barValue)
    b.label(ridge.barText, FACE.REGULAR, BAR_TEXT, BOX.UNIT, 0, y0, labelX, 0, INK.SCALE, 1)
    b.end()
  }
  emitTitle(b, 'left', input.data.yAxisLabel)
  b.end()
}


// ---------------------------------------------------------------------------------------------
// Overlay, tint, hit
// ---------------------------------------------------------------------------------------------

/**
 * The hovered bin: the window it stands for and the bin itself as tonal bands in bin-index space
 * (so the two stay concentric with sliding windows); then the plot cursor's instants and the
 * hovered bin's centre as the shared time cursor.
 */
function overlay(input: AoiStreamInput, d: AoiStreamDecision, state: AoiStreamState, b: SceneBuilder): void {
  emitChromeColors(b)
  const p = prepare(input)
  declareScales(b, input, p)
  const hover = state.hover?.kind === 'bin' ? state.hover : null
  if (hover !== null && p.bins > 0) {
    const i = Math.min(Math.max(hover.binIndex, 0), p.bins - 1)
    const data = input.data
    const windowBins = data.stepSize > 0 ? data.windowSize / data.stepSize : 1
    const centre = (i + 0.5) / p.bins
    const w0 = Math.max(0, centre - windowBins / (2 * p.bins))
    const w1 = Math.min(1, centre + windowBins / (2 * p.bins))
    if (w1 > w0) overlayStrip(b, BOX.UNIT, false, w0, w1, INK.CURSOR_WINDOW)
    overlayStrip(b, BOX.UNIT, false, i / p.bins, (i + 1) / p.bins)
  }
  overlayTimeCursor(b, timeSpec(input), hover === null ? state.cursor.times : [...state.cursor.times, hover.time])
}

/** The highlights of AOIs drawn here: only they dim anything. */
function lit(p: Prepared, highlights: readonly number[]): number[] {
  return drawnHighlights(highlights, h => p.refs.includes(h))
}

/** Highlights dim every other AOI toward white, in the legend, the areas and the relief; the heatmap stays as it is. */
function tint(input: AoiStreamInput, d: AoiStreamDecision, state: AoiStreamState, palette: Float32Array): void {
  const p = prepare(input)
  const legend = legendOf(p)
  if (legend === null) return
  const shown = lit(p, state.highlights)
  if (shown.length === 0) return
  dimLegend(palette, legend, chromeInks({ legend }).legend, shown)
  if (p.ridge !== null) dimExcept(palette, kitInks(p).band, p.ridge.band.refs, shown)
}

/**
 * The chrome under the pointer (a legend item, which toggles its AOI's highlight, or a row name),
 * else the bin under it with every AOI's value in it, publishing the bin's centre time.
 */
function hit(input: AoiStreamInput, d: AoiStreamDecision, probe: HitProbe): AoiStreamHit | null {
  const data = input.data
  const p = prepare(input)
  const names = p.names === null || d.names === null ? null : { spec: p.names, decision: d.names }
  const chrome = hitChrome(probe, { legend: legendOf(p), names: [names], colorbar: d.frame.colorbar })
  if (chrome !== null) return chrome
  const unit = unitIn(probe, BOX.DATA)
  if (unit === null) return null
  const binIndex = Math.min(Math.max(Math.floor(unit.x * data.binCount), 0), data.binCount - 1)
  const start = data.timeline.minValue + binIndex * data.stepSize
  const end = start + data.windowSize
  const rows: TooltipRow[] = [{ key: 'Bin', value: `${binRow(start, end).value} (${binIndex + 1} of ${data.binCount})` }]
  const shown: { label: string; value: number }[] = []
  for (let s = 0; s < p.n; s++) {
    const v = p.values[s * p.bins + binIndex]
    if (Number.isFinite(v) && v > 0) shown.push({ label: p.labels[s], value: v })
  }
  shown.sort((a, b) => b.value - a.value)
  for (const aoi of shown.slice(0, 4)) rows.push({ key: aoi.label, value: formatCompact(aoi.value, data.unit) })
  if (shown.length > 4) {
    const rest = shown.slice(4)
    rows.push({ key: `Other ${rest.length} AOIs`, value: formatCompact(rest.reduce((sum, a) => sum + a.value, 0), data.unit) })
  }
  // On the time axis, where the bin's strip is centred (the axis spans the bins evenly).
  const t = data.timeline
  const time = t.minValue + ((binIndex + 0.5) / data.binCount) * (t.maxValue - t.minValue)
  return { target: { kind: 'bin', binIndex, time }, rows, x: probe.x, y: probe.y, cursor: { times: [time] } }
}

export const aoiStreamSceneKit = defineSceneKit<AoiStreamInput, AoiStreamDecision, AoiStreamHit, AoiStreamState>({
  name: 'aoi-stream',
  decide,
  emit,
  overlay,
  tint,
  hit,
})
