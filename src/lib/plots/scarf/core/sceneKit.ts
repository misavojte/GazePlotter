// The Scarf Plot on the plot engine: one row per participant, the gaze sequence as a span field
// (dwell shares exact at every density), the event and visibility strips in their own lanes under
// the bar, highlights as a tint, the hover and shared cursor as an overlay, and the fit guard. The
// names, the time axis, the legend and the placeholder are the shared chrome's.
//
// Two ways a row meets the axis. When every row shows one piece, the axis's own window (absolute
// and ordinal timelines without an event range), the rows are drawn on the axis's scale, the
// window the settings give it. Otherwise (relative
// timeline, rows cut to their own event windows, covered time) each row is laid out in unit space
// exactly as the transformer projected it, piece by piece, with a join tick between pieces.
//
// The input is the app's ScarfInput. Highlights, the hover and the PLOT CURSOR come in the state.
// A drag on the rows is the board's: time is explored by the tile's size and the pane's Start and End.
import type { HighlightRef } from '$lib/data/highlightRef'
import { getScarfXAxisLabel, SCARF_LAYOUT } from '../const'
import type { ScarfGazeSource } from '../types'
import { highlightRings } from './sceneRings'
import { prepareScarf, type ScarfPrepared } from './scenePrepare'
import { isCompactAt, maxPitch, minPitch, namedPitch, rowGeometry, rowPx, type RowGeometry } from './sceneRows'
import { buildScarfEventTooltipContent } from './tooltip'
import type { ScarfInput } from './view'
import { cannotFitPlaceholder, type PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { FIXATION_CATEGORY_ID } from '$lib/data/binary/schema'
import type { DecideFrame, HitProbe } from '$lib/render/kit'
import { dataAt } from '$lib/render/placement'
import { BOX_STRIDE, FADE_CHANNELS, PLACE_CHANNELS, ROLE, type SceneBuilder } from '$lib/render/scene'
import { axisReserve, decideAxis, declareTime, emitAxis, timeAxis, TIME_SCALE, type AxisDecision, type AxisSpec } from '$lib/render/chrome/axes'
import { BARE_FRAME, BOX, boxValue, cannotFit, declareFrame, FADE, frameBoxes, type FrameLayout } from '$lib/render/chrome/frame'
import { hitChrome, overlayStrip, overlayTimeCursor, unitIn, type ChromeTarget, type PlotHit, type PlotState, type TooltipRow } from '$lib/render/chrome/hover'
import { decideLegend, emitLegend, legendBand, type LegendDecision } from '$lib/render/chrome/legend'
import { decideNames, emitNames, namesBand, namesReserve, type NamesDecision } from '$lib/render/chrome/names'
import { defineSceneKit, fitGuard, refuse, timelineReason, type Refusal, type SceneDecision } from '$lib/render/chrome/placeholder'
import { dimExcept, dimLegend, drawnHighlights } from '$lib/render/chrome/tint'
import { CURSOR_STRIP_RADIUS, emitChromeColors, INK } from '$lib/render/chrome/tokens'

/** The one scale: time in ms, the order index, or percent. */
export const SCALE = TIME_SCALE
/** Fade channels of the two row layouts, cross-faded at the app's compact threshold. */
export const FADE_SPACIOUS = FADE.KIT
export const FADE_COMPACT = FADE.KIT + 1

const RING_WIDTH = SCARF_LAYOUT.HIGHLIGHT_MARKER_RING_WIDTH

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

interface OnRow {
  readonly row: number
  readonly participantId: number
  /** The axis value under the pointer: what the PLOT CURSOR publishes. */
  readonly value: number
}
/** What the pointer is on in the rows. A track hit has no tooltip. */
export type ScarfTarget =
  | (OnRow & { readonly kind: 'segment'; readonly orderId: number; readonly styleIdx: number })
  | (OnRow & { readonly kind: 'event'; readonly styleIdx: number; readonly start: number; readonly end: number; readonly isPoint: boolean })
  | (OnRow & { readonly kind: 'track' })
export type ScarfSceneHit = PlotHit<ScarfTarget | ChromeTarget>
/** The host's state: highlights (only those the legend lists dim anything), the hover and the PLOT CURSOR. */
export type ScarfSceneState = PlotState<ScarfTarget | ChromeTarget>

/** The row and the axis value under the pointer, when it is on the rows. */
function onRow(hover: ScarfTarget | ChromeTarget | null): OnRow | null {
  return hover !== null && (hover.kind === 'segment' || hover.kind === 'event' || hover.kind === 'track') ? hover : null
}

export interface ScarfDecision extends SceneDecision {
  readonly axis: AxisDecision
  readonly names: NamesDecision | null
  readonly legend: LegendDecision | null
  /** The compact row layout is the one shown. */
  readonly compact: boolean
  /** DATA's width and the row pitch at the stepped size, content px: the highlight rings' ruler. */
  readonly dataWidth: number
  readonly pitch: number
}

// ---------------------------------------------------------------------------------------------
// What the settings add to the data, once per input
// ---------------------------------------------------------------------------------------------

interface Specs {
  readonly axis: AxisSpec
  /** The fit guard's message. */
  readonly fit: PlotPlaceholderContent
}

const specsOf = new WeakMap<ScarfInput, Specs>()

function specs(input: ScarfInput, prep: ScarfPrepared): Specs {
  const known = specsOf.get(input)
  if (known) return known
  const { data, settings } = input
  const { minValue, maxValue } = data.timeline
  const axis = timeAxis(
    minValue,
    maxValue,
    getScarfXAxisLabel(settings, { used: data.participants.length, leftOut: data.leftOut?.count ?? 0 }),
    undefined,
    settings.timeline === 'ordinal' ? 'integer' : 'number',
  )
  const hasEvents = data.isOverlay || data.visualEventBuckets.some(b => b.length > 0) || (data.eventZoneConcurrency ?? 0) > 0
  const steps: string[] = []
  if (hasEvents) steps.push('Pick "No events" in Plot Settings > Events')
  if (data.stylingAndLegend.category.length > 0) steps.push('Pick a narrower selection in Plot Settings > Eye movements')
  const result: Specs = { axis, fit: cannotFitPlaceholder('height', steps) }
  specsOf.set(input, result)
  return result
}

// ---------------------------------------------------------------------------------------------
// decide, place
// ---------------------------------------------------------------------------------------------

function decideScarf(input: ScarfInput, frame: DecideFrame): ScarfDecision | Refusal {
  // Nobody has a window over the event range: said instead of empty rows.
  const reason = timelineReason(null, input.data.participants.length === 0, input.data.leftOut)
  if (reason !== null) return refuse(reason)
  const prep = prepareScarf(input.data)
  const s = specs(input, prep)
  const text = frame.text
  const fades = new Float32Array(FADE_CHANNELS)
  const n = prep.n
  // The rows stop growing at MAX_BAR_SCALE. The fit guard (calculateOverlayMinRowPitch,
  // MIN_PLOT_HEIGHT_COMPACT) is met once they stand at their cap. The legend gives way while the
  // rows are below the guard or the pitch that keeps spacious rows and their names.
  const rowsCap = n * maxPitch(prep.overlay, prep.lanes)
  const least = Math.min(Math.max(n * minPitch(prep.overlay, prep.lanes), SCARF_LAYOUT.MIN_PLOT_HEIGHT_COMPACT), rowsCap)
  const layout: FrameLayout = {
    ...BARE_FRAME,
    left: n > 0 ? namesReserve(prep.names, text) : 0,
    rows: n > 0 ? namesBand(prep.names, text) : null,
    bottom: axisReserve(s.axis, text),
    maxDataHeight: rowsCap / frame.height,
    minDataHeight: Math.min(Math.max(n * namedPitch(prep.overlay, prep.lanes), least), rowsCap),
    legend: prep.legend.labels.length > 0 ? legendBand(prep.legend, text) : null,
    titles: { ...BARE_FRAME.titles, bottom: s.axis.title },
  }
  const boxes = frameBoxes(layout, frame.width, frame.height)
  const dataWidth = boxValue(boxes, BOX.DATA, 2)
  const dataHeight = boxValue(boxes, BOX.DATA, 3)
  const legend = layout.legend === null ? null : decideLegend(prep.legend, frame.width, text, fades, FADE.LEGEND, boxValue(boxes, BOX.LEGEND, 3))
  const axis = decideAxis(s.axis, dataWidth, text, fades, FADE.X)
  const names = n > 0 ? decideNames(prep.names, dataHeight, text, fades, FADE.Y) : null
  const pitch = n > 0 ? dataHeight / n : 0
  const compact = n > 0 && isCompactAt(prep.overlay, prep.lanes, pitch)
  fades[FADE_SPACIOUS] = compact ? 0 : 1
  fades[FADE_COMPACT] = compact ? 1 : 0
  if (n > 0) fitGuard(fades, frame, s.fit, (w, h) => cannotFit(frameBoxes(layout, w, h), BOX.DATA, 0, least))
  const emitKey = `${axis.key}|${names === null ? '' : names.key}|${legend === null ? '' : legend.key}`
  return { emitKey, fades, frame: layout, fit: n > 0 ? s.fit : null, axis, names, legend, compact, dataWidth, pitch }
}

/** The rows' box: DATA on the time scale when the rows share it, else its unit space (BOX.UNIT). */
function rowsBox(prep: ScarfPrepared): number {
  return prep.shared ? BOX.DATA : BOX.UNIT
}

// ---------------------------------------------------------------------------------------------
// emit
// ---------------------------------------------------------------------------------------------

/** The scale and the frame's boxes: the same in the scene and in the overlay. */
function declare(b: SceneBuilder, input: ScarfInput, prep: ScarfPrepared): void {
  declareFrame(b, SCALE)
  declareTime(b, prep.base, prep.ticksPerUnit, input.data.timeline.minValue, input.data.timeline.maxValue)
}

/** A row-relative position (share a, offset b) as unit and offset in the rows' box for row p of n. */
function unitOf(p: number, n: number, a: number): number {
  return (p + a) / n
}
function offsetOf(g: RowGeometry, a: number, b: number): number {
  return b - a * g.fixed
}

function emitRows(b: SceneBuilder, input: ScarfInput, prep: ScarfPrepared, field: number, compact: boolean, eventsAt: number): void {
  const gs = input.data.gazeSource
  const n = prep.n
  const { minValue, maxValue } = input.data.timeline
  const span = maxValue - minValue
  const g = rowGeometry(prep.overlay, prep.lanes, compact)
  const fade = PLACE_CHANNELS + (compact ? FADE_COMPACT : FADE_SPACIOUS)
  const rows = rowsBox(prep)
  b.fade(fade)
  b.clip(BOX.DATA)
  // Dividers between participant rows (none above the first, none under the last), under the data.
  if (!compact) for (let p = 0; p + 1 < n; p++) b.line(BOX.UNIT, 0, (p + 1) / n, 1, (p + 1) / n, 0, 0, 0, 0, 1, INK.GRID)

  b.begin(ROLE.DATA)
  for (let p = 0; p < n; p++) {
    const y0 = unitOf(p, n, g.barTop)
    const y1 = unitOf(p, n, g.barBottom)
    const oy0 = offsetOf(g, g.barTop, 0)
    const oy1 = offsetOf(g, g.barBottom, 0)
    b.id(p + 1)
    if (field >= 0) {
      if (prep.shared) {
        b.spanRow(rows, 0, y0, 0, y1, 0, oy0, 0, oy1, field, p, prep.lo, prep.hi)
      } else {
        const scale = gs.projScale[p]
        for (let k = gs.projOffsets[p] * 3; k < gs.projOffsets[p + 1] * 3; k += 3) {
          const clipMin = gs.projPieces[k]
          const clipMax = gs.projPieces[k + 1]
          const x0 = gs.projPieces[k + 2]
          if (!(clipMax > clipMin)) continue
          b.spanRow(rows, x0, y0, x0 + (clipMax - clipMin) * scale, y1, 0, oy0, 0, oy1, field, p, clipMin, clipMax, SCALE)
        }
      }
    }
    // A tick across the bar where a row laid on covered time leaves the time between two out.
    for (let k = gs.projOffsets[p] + 1; k < gs.projOffsets[p + 1]; k++) {
      const x = gs.projPieces[k * 3 + 2]
      b.line(rows, x, y0, x, y1, 0, oy0 - 2, 0, oy1 + 2, 1, INK.JOIN)
    }
  }
  b.id(0)

  // Event and visibility strips, each in its own lane under the seam: never stacked into one.
  const half = SCARF_LAYOUT.MIN_POINT_PX / 2
  const gap = compact ? 0 : SCARF_LAYOUT.EVENT_LANE_GAP
  for (let k = 0; k < prep.eventStyles.length; k++) {
    const buffer = input.data.visualEventBuckets[prep.eventStyles[k]]
    const color = eventsAt + k
    for (let i = 0; i + 4 < buffer.length; i += 5) {
      const xn = buffer[i]
      const p = buffer[i + 1]
      const wn = buffer[i + 2]
      const lane = buffer[i + 3]
      const point = buffer[i + 4] === 1
      const aTop = g.laneTop + lane * g.laneShare
      const aBottom = aTop + g.laneShare
      const bTop = g.laneOffset + lane * g.laneFixed
      const ty = unitOf(p, n, aTop)
      const by = unitOf(p, n, aBottom)
      const toy = offsetOf(g, aTop, bTop) + gap
      const boy = offsetOf(g, aBottom, bTop + g.laneFixed)
      const x0 = prep.shared ? minValue + xn * span : xn
      const x1 = prep.shared ? x0 + wn * span : xn + wn
      if (point) {
        // A diamond: distinct from a thin interval even at the floor.
        const cy = (ty + by) / 2
        const coy = (toy + boy) / 2
        b.triangle(rows, x0, ty, x0, cy, -half, toy, half, coy, 3, color)
        b.triangle(rows, x0, cy, x0, by, -half, coy, half, boy, 1, color)
      } else {
        b.rect(rows, x0, ty, x1, by, 0, toy, 0, boy, color)
        // MIN_INTERVAL_PX: an interval narrower than a pixel stays a pixel wide from its start.
        b.line(rows, x0, ty, x0, by, SCARF_LAYOUT.MIN_INTERVAL_PX / 2, toy, SCARF_LAYOUT.MIN_INTERVAL_PX / 2, boy, SCARF_LAYOUT.MIN_INTERVAL_PX, color)
      }
    }
  }
  b.end()
  b.plain()
}

function emitScarf(input: ScarfInput, d: ScarfDecision, b: SceneBuilder): void {
  const prep = prepareScarf(input.data)
  const s = specs(input, prep)
  const inks = emitChromeColors(b, { names: [prep.names], legend: prep.legend })
  // Slots then events, at prep.paletteSlots and prep.paletteEvents, where the tint dims them.
  const slotsAt = prep.field === null ? -1 : b.colors(prep.slotColors)
  const eventsAt = prep.eventColors.length > 0 ? b.colors(prep.eventColors) : -1
  declare(b, input, prep)

  if (prep.n > 0) {
    const field = prep.field === null ? -1 : b.spans(prep.field, slotsAt)
    emitRows(b, input, prep, field, false, eventsAt)
    emitRows(b, input, prep, field, true, eventsAt)
  }
  emitAxis(b, s.axis, d.axis, FADE.X)
  if (d.names !== null) emitNames(b, prep.names, d.names, inks.names[0], FADE.Y)
  if (d.legend !== null) emitLegend(b, prep.legend, d.legend, inks.legend, FADE.LEGEND)
}

// ---------------------------------------------------------------------------------------------
// Highlights: the tint and the rings
// ---------------------------------------------------------------------------------------------

/** The highlights the legend lists and a style draws; none dims nothing (listedHighlights, calculateHighlightMask). */
function activeHighlights(input: ScarfInput, prep: ScarfPrepared, highlights: readonly number[]): number[] {
  return drawnHighlights(highlights, h => input.data.listed.has(h as HighlightRef) && prep.stylesOfRef.has(h))
}

function tintScarf(input: ScarfInput, _d: ScarfDecision, state: ScarfSceneState, palette: Float32Array): void {
  const prep = prepareScarf(input.data)
  const active = activeHighlights(input, prep, state.highlights)
  if (active.length === 0) return
  dimLegend(palette, prep.legend, prep.inks.legend, active)
  if (prep.field !== null) dimExcept(palette, prep.paletteSlots, prep.slotRefs, active)
  dimExcept(palette, prep.paletteEvents, prep.eventRefs, active)
}

// ---------------------------------------------------------------------------------------------
// overlay
// ---------------------------------------------------------------------------------------------

function overlayScarf(input: ScarfInput, d: ScarfDecision, state: ScarfSceneState, b: SceneBuilder): void {
  const prep = prepareScarf(input.data)
  emitChromeColors(b)
  // Nothing over the placeholder: it asks for room, the rows under it are not there to point at.
  if (prep.n === 0 || d.fades[FADE.PLACEHOLDER] === 1) {
    declareFrame(b)
    return
  }
  declare(b, input, prep)
  const n = prep.n
  const { minValue, maxValue } = input.data.timeline
  const span = maxValue - minValue

  // Rings on highlighted segments too brief to show their colour,
  // judged at the width the stepped view gives the whole timeline.
  const active = activeHighlights(input, prep, state.highlights)
  if (active.length > 0 && d.dataWidth > 0) {
    const mask = new Uint8Array(prep.styleItems.length)
    for (const h of active) for (const s of prep.stylesOfRef.get(h) ?? []) mask[s] = 1
    const g = rowGeometry(prep.overlay, prep.lanes, d.compact)
    const centre = (g.barTop + g.barBottom) / 2
    const cy = rowPx(g, centre, 0, d.pitch)
    const r = Math.min(SCARF_LAYOUT.HIGHLIGHT_MARKER_RADIUS, Math.floor(Math.min(cy, d.pitch - cy)))
    if (r >= SCARF_LAYOUT.HIGHLIGHT_MARKER_MIN_RADIUS) {
      const colorsAt = b.colors(prep.styleColors)
      const reach = r + RING_WIDTH / 2
      const width = d.dataWidth
      const y = (row: number): number => unitOf(row, n, centre)
      const oy = offsetOf(g, centre, 0)
      b.clip(BOX.DATA)
      highlightRings(input.data.gazeSource, mask, prep.eventBase, width, r, (style, row, from, to) => {
        const a = prep.shared ? minValue + (from / width) * span : from / width
        const z = prep.shared ? minValue + (to / width) * span : to / width
        b.rect(rowsBox(prep), a, y(row), z, y(row), -reach, oy - reach, reach, oy + reach, colorsAt + style, reach, RING_WIDTH)
      })
      b.plain()
    }
  }

  // The marked rows and the hovered one, then the PLOT CURSOR's instants and the hover guide.
  const ids = input.data.gazeSource.participantIds
  const radius = Math.min(CURSOR_STRIP_RADIUS, d.pitch / 2)
  const hover = onRow(state.hover)
  const hovered = hover === null ? -1 : hover.row
  for (let p = 0; p < n; p++) {
    if (p === hovered || state.cursor.participants.includes(ids[p])) overlayStrip(b, BOX.UNIT, true, p / n, (p + 1) / n, INK.CURSOR_STRIP, radius)
  }
  overlayTimeCursor(b, specs(input, prep).axis, hover === null ? state.cursor.times : [...state.cursor.times, hover.value])
}

// ---------------------------------------------------------------------------------------------
// hit
// ---------------------------------------------------------------------------------------------

/**
 * The drawn segment of a row at data value t (ms, or order index): the latest that covers t, as
 * the field paints overlapping segments (paintedPieces), and the later at a shared edge. One that
 * ends before t may hide an earlier, longer one under it, so the search goes on past it.
 */
function segmentAt(gs: ScarfGazeSource, row: number, t: number): { orderId: number; styleIdx: number; end: number } | null {
  const { startIndex, endIndex } = gs.reader.range(gs.stimulusId, gs.participantIds[row])
  const startOf = (i: number) => (gs.isOrdinal ? i - startIndex : gs.reader.startMs[i])
  const endOf = (i: number) => (gs.isOrdinal ? i - startIndex + 1 : gs.reader.endMs[i])
  let a = startIndex
  let z = endIndex
  while (a < z) {
    const mid = (a + z) >>> 1
    if (startOf(mid) <= t) a = mid + 1
    else z = mid
  }
  for (let i = a - 1; i >= startIndex; i--) {
    if (endOf(i) < t) continue
    const local = i - startIndex
    const category = gs.reader.category[i]
    let style = -1
    if (category !== FIXATION_CATEGORY_ID) {
      style = category < gs.categoryStyleIdxMap.length ? gs.categoryStyleIdxMap[category] : -1
    } else {
      const slot = gs.resolvedSlotBase[row] + local
      const s0 = gs.resolvedSliceStart[slot]
      const s1 = gs.resolvedSliceStart[slot + 1]
      // The last slice, as the app's hover names it.
      if (s1 > s0) style = gs.resolvedSliceStyles[s1 - 1]
    }
    if (style >= 0) return { orderId: local, styleIdx: style, end: endOf(i) }
  }
  return null
}

/** The raw value of a row at a unit x on an unshared row: through the piece holding it, the later one at a join. */
function rowValueAt(gs: ScarfGazeSource, row: number, ux: number): number {
  const scale = gs.projScale[row]
  let t = NaN
  for (let k = gs.projOffsets[row] * 3; k < gs.projOffsets[row + 1] * 3; k += 3) {
    const x0 = gs.projPieces[k + 2]
    const x1 = x0 + (gs.projPieces[k + 1] - gs.projPieces[k]) * scale
    if (ux >= x0 && ux <= x1) t = gs.projPieces[k] + (ux - x0) / scale
  }
  return t
}

/** The raw time at a row's normalized x, through the last piece starting at or before it (findEventStripAt). */
function stripTimeAt(gs: ScarfGazeSource, row: number, xn: number): number {
  let piece = gs.projOffsets[row] * 3
  for (let k = piece + 3; k < gs.projOffsets[row + 1] * 3 && gs.projPieces[k + 2] <= xn; k += 3) piece = k
  return gs.projPieces[piece] + (xn - gs.projPieces[piece + 2]) * (1 / (gs.projScale[row] || 1))
}

function hitScarf(input: ScarfInput, d: ScarfDecision, probe: HitProbe): ScarfSceneHit | null {
  const prep = prepareScarf(input.data)
  const n = prep.n
  if (n === 0) return null
  // Legend refs are HighlightRefs, so a legend item toggles; names have none.
  const chrome = hitChrome(probe, { legend: prep.legend, names: [d.names === null ? null : { spec: prep.names, decision: d.names }] })
  if (chrome !== null) return chrome
  const { placement, scene, x, y } = probe
  const unit = unitIn(probe, BOX.DATA)
  if (unit === null) return null
  const ux = unit.x
  const uy = unit.y
  const row = Math.min(Math.floor(uy * n), n - 1)
  const gs = input.data.gazeSource
  const participantId = gs.participantIds[row]
  const value = dataAt(scene, placement, BOX.DATA, 0, x)
  const o = BOX.DATA * BOX_STRIDE
  const bx = placement.boxes[o]
  const by = placement.boxes[o + 1]
  const bw = placement.boxes[o + 2]
  const pitch = placement.boxes[o + 3] / n
  const cs = placement.contentScale
  const { minValue, maxValue } = input.data.timeline
  const span = maxValue - minValue
  // A row's normalized x in device px: on the time scale through its window, else in unit space.
  const view = placement.view
  const xOf = (xn: number): number => (prep.shared ? bx + ((minValue + xn * span - view[SCALE * 2]) / view[SCALE * 2 + 1]) * bw : bx + xn * bw)
  const rowBottom = by + (row + 1) * pitch
  const at = { row, participantId, value }
  // What hovering anywhere on the rows publishes: the axis value and the row's participant.
  const cursor = { times: [value], participants: [participantId] }

  // The event band hangs under the seam: a pointer in it asks about the strip there.
  if (prep.lanes > 0) {
    const g = rowGeometry(prep.overlay, prep.lanes, d.compact)
    const flexible = pitch - g.fixed * cs
    const yIn = y - (by + row * pitch)
    const bandTop = g.laneTop * flexible + g.laneOffset * cs
    const lane = g.laneShare * flexible + g.laneFixed * cs
    if (lane > 0 && yIn >= bandTop && yIn < bandTop + prep.lanes * lane) {
      const want = Math.floor((yIn - bandTop) / lane)
      const right = bx + bw
      const hw = (SCARF_LAYOUT.MIN_POINT_PX / 2) * cs
      for (let k = 0; k < prep.eventStyles.length; k++) {
        const style = prep.eventStyles[k]
        const buffer = input.data.visualEventBuckets[style]
        for (let i = 0; i + 4 < buffer.length; i += 5) {
          if (buffer[i + 1] !== row || buffer[i + 3] !== want) continue
          const xn = buffer[i]
          const wn = buffer[i + 2]
          const isPoint = buffer[i + 4] === 1
          const sx = xOf(xn)
          let anchorX: number
          if (isPoint) {
            // The diamond as drawn: centred on its time, cut by the rows' edges.
            if (x < sx - hw || x > sx + hw) continue
            anchorX = Math.min(sx + hw, right)
          } else {
            let w = xOf(xn + wn) - sx
            if (w < SCARF_LAYOUT.MIN_INTERVAL_PX * cs) w = SCARF_LAYOUT.MIN_INTERVAL_PX * cs
            if (sx + w > right) w = right - sx
            if (w <= 0 || x < sx || x > sx + w) continue
            anchorX = sx + w
          }
          const start = stripTimeAt(gs, row, xn)
          const end = start + wn * (1 / (gs.projScale[row] || 1))
          const name = prep.styleItems[style]?.name ?? ''
          const rows = buildScarfEventTooltipContent(input.data.participants[row]?.label ?? '', name, start, end, isPoint)
          return { target: { ...at, kind: 'event', styleIdx: style, start, end, isPoint }, rows, x: anchorX, y: rowBottom, cursor }
        }
      }
    }
  }

  const t = prep.shared ? value : rowValueAt(gs, row, ux)
  const seg = Number.isNaN(t) ? null : segmentAt(gs, row, t)
  if (seg === null) return { target: { ...at, kind: 'track' }, rows: [], x, y, cursor }
  let anchorX: number
  if (prep.shared) {
    anchorX = Math.min(xOf((Math.min(seg.end, maxValue) - minValue) / span), bx + bw)
  } else {
    // The end of the segment inside the piece the pointer is in.
    let end = bx + ux * bw
    const scale = gs.projScale[row]
    for (let k = gs.projOffsets[row] * 3; k < gs.projOffsets[row + 1] * 3; k += 3) {
      const x0 = gs.projPieces[k + 2]
      const x1 = x0 + (gs.projPieces[k + 1] - gs.projPieces[k]) * scale
      if (ux >= x0 && ux <= x1) end = bx + (x0 + (Math.min(seg.end, gs.projPieces[k + 1]) - gs.projPieces[k]) * scale) * bw
    }
    anchorX = end
  }
  const rows: TooltipRow[] = input.getTooltipContent(participantId, seg.orderId, input.data.stylingAndLegend.aoi[seg.styleIdx]?.name ?? '')
  return { target: { ...at, kind: 'segment', orderId: seg.orderId, styleIdx: seg.styleIdx }, rows, x: anchorX, y: rowBottom, cursor }
}

export const scarfSceneKit = defineSceneKit<ScarfInput, ScarfDecision, ScarfSceneHit, ScarfSceneState>({
  name: 'scarf',
  decide: decideScarf,
  emit: emitScarf,
  overlay: overlayScarf,
  tint: tintScarf,
  hit: hitScarf,
})
