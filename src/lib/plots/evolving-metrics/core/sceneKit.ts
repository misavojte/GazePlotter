// The Metric Timeline on the plot engine: one windowed metric per participant over time, as a
// heatmap (a value span row per participant, each window at its exact span, a pixel the
// time-weighted mean of its values through the scale) or an overlay (every participant's step line
// as a density field, under the cohort's interquartile band and mean line). Axes, names, colour
// bar, placeholder and cursor are the shared chrome. No highlights: the plot has none to toggle.
import { binRow, msText } from '$lib/plots/shared/labels'
import { AREA_DIVIDER, HEAT_ROW_LEAST } from '$lib/plots/shared/const'
import { cannotFitPlaceholder } from '$lib/plots/shared/placeholderContent'
import { toFixedMinus } from '$lib/shared/format'
import type { DecideFrame, Decision, HitProbe } from '$lib/render/kit'
import { dataAt } from '$lib/render/placement'
import { FADE_CHANNELS, GRID_POOL, NONE8, ROLE, type SceneBuilder } from '$lib/render/scene'
import { axisReserve, axisTitle, labelsReserve, decideAxis, declareTime, emitAxis, emitGrid, scaleWindow, timeAxis, type AxisDecision, type AxisSpec } from '$lib/render/chrome/axes'
import { BARE_FRAME, BOX, boxValue, cannotFit, declareFrame, FADE, fitFrame, frameBoxes, type FrameLayout } from '$lib/render/chrome/frame'
import { hitChrome, overlayTimeCursor, unitIn, type ChromeTarget, type PlotHit, type PlotState } from '$lib/render/chrome/hover'
import { decideColorbar, emitColorbar, emitHeatRamp } from '$lib/render/chrome/legend'
import { decideNames, emitNames, namesBand, namesReserve, type NamesDecision } from '$lib/render/chrome/names'
import { defineSceneKit, fitGuard, refuse, timelineReason, type Refusal, type SceneDecision } from '$lib/render/chrome/placeholder'
import { CURSOR_DASH, CURSOR_GAP, INK, cssRgba, emitChromeColors } from '$lib/render/chrome/tokens'
import { cohortOf, heatOf, overlayLattice, seriesOf, windowAt, type Lattice, type Series } from './scenePrepare'
import type { EvolvingMetricsInput } from './view'
import type { EvolvingMetricsResult } from '../types'

/** What the pointer is on: the instant, the participant and its window there. */
export interface EvolvingMetricsTarget {
  readonly kind: 'instant'
  readonly t: number
  /** Row in the transformer's participant order; null in the overlay where no line has a window. */
  readonly participantIdx: number | null
  /** Index into that participant's windows, or -1 where it has none at t. */
  readonly window: number
}

/** What the pointer can be on: an instant in the data, or a row name or a cap of the colour bar. */
export type EvolvingMetricsHover = EvolvingMetricsTarget | ChromeTarget

/** What overlay reads: the hovered instant (ms) and row or nearest line, and the shared plot cursor. */
export type EvolvingMetricsState = PlotState<EvolvingMetricsHover>

export interface EvolvingMetricsDecision extends SceneDecision {
  /** The heatmap of value spans, else the overlay of lines. */
  readonly heatmap: boolean
  readonly x: AxisDecision
  /** The overlay's value axis. */
  readonly y: AxisDecision | null
  /** The heatmap's rows: names, or indices where names cannot all stand. */
  readonly names: NamesDecision | null
  /** The overlay's lattice, about one cell per content pixel of the data area. */
  readonly lattice: Lattice | null
}

const FIT = cannotFitPlaceholder('height', ['Switch to Overlay mode in Plot Settings > Visualization'])
/** The mean and its band (OVERLAY_SUMMARY_RGB), the faint individual lines (OVERLAY_INDIVIDUAL_RGB). */
const SUMMARY = [205 / 255, 20 / 255, 4 / 255] as const
const BAND_ALPHA = 0.12
const MEAN_WIDTH = 1.5
const INDIVIDUAL = 150 / 255
/** Heatmap hover outlines: rows sharing the hovered instant's span, the row under the pointer, cursor rows. */
const OUTLINE = 1
const OUTLINE_HOVERED = 2
const OUTLINE_MARKED = 1.5

function timeSpec(s: Series, data: EvolvingMetricsResult): AxisSpec {
  return timeAxis(s.tMin, s.tMax, data.xAxisLabel, data.joins)
}

function valueSpec(s: Series, data: EvolvingMetricsResult): AxisSpec {
  return { side: 'left', format: 'number', lo: s.vLo, hi: s.vHi, scale: 1, title: data.yAxisLabel }
}

function decide(input: EvolvingMetricsInput, frame: DecideFrame): EvolvingMetricsDecision | Refusal {
  const data = input.data
  const reason = timelineReason(data.refusal, data.participants.length === 0, data.leftOut)
  if (reason !== null) return refuse(reason)
  if (data.participants.length === 0) return refuse(null)
  const fades = new Float32Array(FADE_CHANNELS)

  const s = seriesOf(input)
  const heatmap = (input.settings.presentation ?? 'heatmap') === 'heatmap'
  const x = timeSpec(s, data)
  const reserved: FrameLayout = {
    ...BARE_FRAME,
    left: heatmap ? namesReserve(s.names, frame.text) : axisReserve(valueSpec(s, data), frame.text),
    titles: { bottom: axisTitle(frame.text, x.title), left: axisTitle(frame.text, heatmap ? '' : valueSpec(s, data).title) },
    rows: heatmap ? namesBand(s.names, frame.text, Infinity) : null,
    bottom: axisReserve(x, frame.text),
    colorbar: heatmap ? decideColorbar(heatOf(input).colorbar, frame.text) : null,
    minDataHeight: heatmap ? s.n * HEAT_ROW_LEAST : 0,
  }
  // The value axis is decided on DATA's height, which LEFT's width leaves alone; LEFT then holds the labels it shows.
  const yd = heatmap ? null : decideAxis(valueSpec(s, data), boxValue(frameBoxes(reserved, frame.width, frame.height), BOX.DATA, 3), frame.text, fades, FADE.Y)
  const layout = yd === null ? reserved : { ...reserved, left: labelsReserve(valueSpec(s, data), yd, frame.text) }
  const boxes = frameBoxes(layout, frame.width, frame.height)
  const dataH = boxValue(boxes, BOX.DATA, 3)
  const xd = decideAxis(x, boxValue(boxes, BOX.DATA, 2), frame.text, fades, FADE.X)
  if (yd === null) {
    const nd = decideNames(s.names, dataH, frame.text, fades, FADE.Y, fitFrame(layout, frame.width, frame.height).rows)
    fitGuard(fades, frame, FIT, (w, h) => cannotFit(frameBoxes(layout, w, h), BOX.DATA, 0, layout.minDataHeight))
    return { emitKey: `heatmap ${xd.key} ${nd.key}`, fades, heatmap: true, frame: layout, fit: FIT, x: xd, y: null, names: nd, lattice: null }
  }
  const lattice = overlayLattice(boxValue(boxes, BOX.DATA, 2), dataH)
  const emitKey = `overlay ${xd.key} ${yd.key} ${lattice.cols}x${lattice.rows}`
  return { emitKey, fades, heatmap: false, frame: layout, fit: null, x: xd, y: yd, names: null, lattice }
}

/** The scales both the scene and the overlay declare: time on 0, values on 1 (overlay only). */
function declareScales(b: SceneBuilder, s: Series, data: EvolvingMetricsResult, overlay: boolean): void {
  declareFrame(b, 0, overlay ? 1 : NONE8)
  declareTime(b, s.tBase, s.tTicks, s.tMin, s.tMin + s.duration)
  if (!overlay) return
  const w = scaleWindow(valueSpec(s, data))
  b.scale(1, s.vLo, s.vTicks, w.origin, w.length)
}

function emit(input: EvolvingMetricsInput, d: EvolvingMetricsDecision, b: SceneBuilder): void {
  const s = seriesOf(input)
  const data = input.data
  if (d.heatmap) emitHeatmap(input, d, s, b)
  else emitOverlay(input, d, s, b)
  emitAxis(b, timeSpec(s, data), d.x, FADE.X)
}

function emitHeatmap(input: EvolvingMetricsInput, d: EvolvingMetricsDecision, s: Series, b: SceneBuilder): void {
  const inks = emitChromeColors(b, { names: [s.names] })
  const heat = heatOf(input)
  const divider = b.colors(cssRgba(AREA_DIVIDER.COLOR))
  // Missing values draw nothing: the inactive background shows, as where no window is.
  const ramp = emitHeatRamp(b, heat, s.valueMin, s.valueMax)
  declareScales(b, s, input.data, false)
  const field = b.valueSpans(heat.field, ramp)
  const t0 = s.tMin
  const t1 = s.tMin + s.duration
  const n = s.n
  b.begin(ROLE.DATA)
  b.rect(BOX.DATA, t0, 0, t1, 1, 0, 0, 0, 0, INK.INACTIVE)
  for (let p = 0; p < n; p++) {
    b.id(p + 1)
    b.begin(ROLE.DATA, p + 1)
    b.spanRow(BOX.DATA, t0, p / n, t1, (p + 1) / n, 0, 0, 0, 0, field, p, t0, t1)
    b.end()
  }
  b.plain()
  for (let p = 1; p < n; p++) b.line(BOX.DATA, t0, p / n, t1, p / n, 0, 0, 0, 0, AREA_DIVIDER.WIDTH, divider)
  b.end()
  if (d.names !== null) emitNames(b, s.names, d.names, inks.names[0], FADE.Y)
  if (d.frame.colorbar !== null) emitColorbar(b, heat.colorbar, d.frame.colorbar)
}

function emitOverlay(input: EvolvingMetricsInput, d: EvolvingMetricsDecision, s: Series, b: SceneBuilder): void {
  emitChromeColors(b)
  const o = cohortOf(input, d.lattice ?? overlayLattice(0, 0))
  const densityFirst = b.colors(Float32Array.of(INDIVIDUAL, INDIVIDUAL, INDIVIDUAL, 0, INDIVIDUAL, INDIVIDUAL, INDIVIDUAL, 1))
  const band = b.color(SUMMARY[0], SUMMARY[1], SUMMARY[2], BAND_ALPHA)
  const mean = b.color(SUMMARY[0], SUMMARY[1], SUMMARY[2], 1)
  declareScales(b, s, input.data, true)
  const ySpec = valueSpec(s, input.data)
  if (d.y !== null) emitGrid(b, ySpec, d.y, FADE.Y)
  const t0 = s.tMin
  const t1 = s.tMin + s.duration
  b.begin(ROLE.DATA)
  b.clip(BOX.DATA)
  // Every participant's line, as the opacity its strokes would reach (one field, any count).
  b.gridMark(BOX.DATA, t0, s.vHi, t1, s.vLo, 0, 0, 0, 0, b.grid(o.density, o.cols, o.rows, b.ramp(densityFirst, 2, 0, 1), GRID_POOL))
  if (o.bandXs.length >= 2) b.bandMark(BOX.DATA, t0, s.vHi, t1, s.vLo, 0, 0, 0, 0, b.bands(o.bandXs, o.bandYs, 2, band), 0, 1)
  const at = (i: number) => t0 + ((i + 0.5) / o.cols) * s.duration
  for (let i = 0; i + 1 < o.cols; i++) {
    const a = o.mean[i]
    const c = o.mean[i + 1]
    if (Number.isNaN(a) || Number.isNaN(c)) continue
    b.line(BOX.DATA, at(i), a, at(i + 1), c, 0, 0, 0, 0, MEAN_WIDTH, mean, 0, 0, true)
  }
  b.plain()
  b.end()
  if (d.y !== null) emitAxis(b, ySpec, d.y, FADE.Y)
}

// ---------------------------------------------------------------------------------------------
// Overlay: the plot cursor's guides and rows, the hover's window, crossline and step line
// ---------------------------------------------------------------------------------------------

/** One participant's step line: a run per window, a riser to the next unless the two are apart. */
function stepLine(b: SceneBuilder, s: Series, p: number, dashed: boolean): void {
  const dash = dashed ? CURSOR_DASH : 0
  const gap = dashed ? CURSOR_GAP : 0
  for (let k = s.rowStart[p]; k < s.rowStart[p + 1]; k++) {
    if (k > s.rowStart[p] && !(Math.abs(s.start[k] - s.end[k - 1]) > 0.5)) {
      b.line(BOX.DATA, s.start[k], s.value[k - 1], s.start[k], s.value[k], 0, 0, 0, 0, 1, INK.CURSOR, dash, gap)
    }
    b.line(BOX.DATA, s.start[k], s.value[k], s.end[k], s.value[k], 0, 0, 0, 0, 1, INK.CURSOR, dash, gap)
  }
}

/**
 * A rect over rows [from, to) of the heatmap, or the whole height (from < 0), between two times:
 * filled, or with `stroke` an outline inside its edge, so a value cell keeps its colour.
 */
function strip(b: SceneBuilder, s: Series, a: number, z: number, from: number, to: number, color: number, stroke = 0): void {
  const x0 = Math.max(a, s.tMin)
  const x1 = Math.min(z, s.tMin + s.duration)
  if (!(x1 > x0)) return
  b.rect(BOX.X_AXIS, x0, from < 0 ? 0 : from / s.n, x1, from < 0 ? 1 : to / s.n, 0, 0, 0, 0, color, 0, stroke)
}

function overlay(input: EvolvingMetricsInput, d: EvolvingMetricsDecision, state: EvolvingMetricsState, b: SceneBuilder): void {
  emitChromeColors(b)
  const s = seriesOf(input)
  const heatmap = d.heatmap
  declareScales(b, s, input.data, !heatmap)
  const tEnd = s.tMin + s.duration
  const hover = state.hover !== null && state.hover.kind === 'instant' ? state.hover : null
  // The plot cursor's instants and the hovered one, across the data.
  overlayTimeCursor(b, timeSpec(s, input.data), hover === null ? state.cursor.times : [...state.cursor.times, hover.t])

  b.clip(BOX.DATA)
  // The plot cursor's participants: their rows outlined, or their lines dashed.
  const marked = new Uint8Array(s.n)
  for (const id of state.cursor.participants) for (let p = 0; p < s.n; p++) if (s.ids[p] === id) marked[p] = 1
  for (let p = 0; p < s.n; p++) {
    if (marked[p] === 0) continue
    if (!heatmap) {
      stepLine(b, s, p, true)
      continue
    }
    let q = p
    while (q < s.n && marked[q] === 1) q++
    strip(b, s, s.tMin, tEnd, p, q, INK.CURSOR, OUTLINE_MARKED)
    p = q - 1
  }
  if (hover !== null) {
    const idx = hover.participantIdx !== null && hover.participantIdx < s.n ? hover.participantIdx : null
    const t = hover.t
    if (heatmap) {
      // Each row's own cell at t, outlined; rows whose cells share a span are one outline.
      let run = 0
      let runK = windowAt(s, 0, t)
      for (let p = 1; p <= s.n; p++) {
        const k = p < s.n ? windowAt(s, p, t) : -1
        if (p < s.n && k >= 0 && runK >= 0 && s.start[k] === s.start[runK] && s.end[k] === s.end[runK]) continue
        if (runK >= 0) strip(b, s, s.start[runK], s.end[runK], run, p, INK.CURSOR, OUTLINE)
        run = p
        runK = k
      }
      // The row under the pointer: the window its value summarises, and its cell drawn heavier.
      const k = idx === null ? -1 : windowAt(s, idx, t)
      if (idx !== null && k >= 0) {
        strip(b, s, s.windowStart[k], s.windowEnd[k], idx, idx + 1, INK.CURSOR, OUTLINE)
        strip(b, s, s.start[k], s.end[k], idx, idx + 1, INK.CURSOR, OUTLINE_HOVERED)
      }
    } else if (idx !== null) {
      const k = windowAt(s, idx, t)
      if (k >= 0) {
        strip(b, s, s.windowStart[k], s.windowEnd[k], -1, -1, INK.CURSOR_WINDOW)
        strip(b, s, s.start[k], s.end[k], -1, -1, INK.CURSOR_STRIP)
      }
      stepLine(b, s, idx, false)
    }
  }
  b.plain()
}

// ---------------------------------------------------------------------------------------------
// Hit
// ---------------------------------------------------------------------------------------------

/**
 * The chrome under the pointer (a row name or index, a cap of the colour bar), else the instant and
 * the participant there. Hovering the data publishes the instant, and the participant of the row or
 * line under the pointer.
 */
function hit(input: EvolvingMetricsInput, d: EvolvingMetricsDecision, probe: HitProbe): PlotHit<EvolvingMetricsHover> | null {
  const s = seriesOf(input)
  if (s.n === 0) return null
  const chrome = hitChrome(probe, { names: [d.names === null ? null : { spec: s.names, decision: d.names }], colorbar: d.frame.colorbar })
  if (chrome !== null) return chrome
  const { placement, x, y } = probe
  const unit = unitIn(probe, BOX.DATA)
  if (unit === null) return null
  const t = dataAt(probe.scene, placement, BOX.DATA, 0, x)
  let participantIdx: number | null = null
  if (d.heatmap) {
    participantIdx = Math.min(Math.floor(unit.y * s.n), s.n - 1)
  } else {
    // The line nearest the pointer in device px, among those with a window at t.
    const top = boxValue(placement.boxes, BOX.DATA, 1)
    const height = boxValue(placement.boxes, BOX.DATA, 3)
    let nearest = Infinity
    for (let p = 0; p < s.n; p++) {
      const k = windowAt(s, p, t)
      if (k < 0) continue
      const distance = Math.abs(y - (top + ((s.vHi - s.value[k]) / (s.vHi - s.vLo)) * height))
      if (distance < nearest) {
        nearest = distance
        participantIdx = p
      }
    }
  }
  if (participantIdx === null) return { target: { kind: 'instant', t, participantIdx: null, window: -1 }, rows: [], x, y, cursor: { times: [t] } }
  const k = windowAt(s, participantIdx, t)
  return {
    target: { kind: 'instant', t, participantIdx, window: k < 0 ? -1 : k - s.rowStart[participantIdx] },
    rows: [
      { key: 'Participant', value: s.labels[participantIdx] },
      // The window, so the number matches the outline drawn behind the pointer.
      k >= 0 ? binRow(s.windowStart[k], s.windowEnd[k]) : { key: 'Time', value: msText(t) },
      { key: input.data.yAxisLabel, value: k >= 0 ? toFixedMinus(s.value[k], 2) : 'No data' },
    ],
    x,
    y,
    cursor: { times: [t], participants: [s.ids[participantIdx]] },
  }
}

export const evolvingMetricsSceneKit = defineSceneKit<EvolvingMetricsInput, EvolvingMetricsDecision, PlotHit<EvolvingMetricsHover>, EvolvingMetricsState>({
  name: 'evolving-metrics',
  decide,
  emit,
  overlay,
  hit,
})
