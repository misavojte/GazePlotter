// What a pointer finds and what hover draws, shared by every kit.
//
// A kit's hit returns a PlotHit: what the pointer is on (the kit's own target), the tooltip as rows
// of data, and where the tooltip points. Chrome under the pointer (a legend item, a name or index,
// a colour bar's cap) is answered once here, by hitChrome; a kit asks it first and answers the data
// itself after.
//
// The overlay helpers draw the hover marks in the cursor's ink (INK.CURSOR): a time cursor across
// the data with its readout on a halo of the sheet, the tint of a hovered row or column, the mark
// on a hovered point, and a ring around a mark whose size can follow the data's scale.
import type { HitProbe } from '../kit'
import { unitAt, type PlotPlacement } from '../placement'
import { BOX_STRIDE, HIT_BOX, HIT_F_STRIDE, HIT_I_STRIDE, HIT_ID, NONE8, type Scene, type SceneBuilder } from '../scene'
import type { AxisSpec } from './axes'
import type { PlaybackState } from './playback'
import { BOX, COLORBAR_CAP, insideBox, type ColorbarBand } from './frame'
import { LEGEND_MORE, colorbarCapAt, legendItemAt, type LegendSpec } from './legend'
import { nameAt, type NamesDecision, type NamesSpec } from './names'
import { CURSOR_DASH, CURSOR_GAP, CURSOR_STRIP_RADIUS, FACE, INK, TEXT_SIZE, capHeight } from './tokens'

/** One line of a tooltip: a key and its value; an empty key for a line that is all value. */
export interface TooltipRow {
  readonly key: string
  readonly value: string
}

/** The shared PLOT CURSOR as a kit reads it: the instants and the participants another plot points at. */
export interface CursorRead {
  readonly times: readonly number[]
  readonly participants: readonly number[]
}

const NOTHING: readonly number[] = []

/** No cursor: export, a plot without one, or nothing under the pointer elsewhere. */
export const NO_CURSOR: CursorRead = { times: NOTHING, participants: NOTHING }

/** What the plot host hands a kit's overlay and tint. */
export interface PlotState<T> {
  /** The kit's own last hit target, chrome targets included. */
  readonly hover: T | null
  /** The HighlightRefs of the plot's highlights setting; empty for a plot without one. */
  readonly highlights: readonly number[]
  /** The shared cursor as this plot reads it. */
  readonly cursor: CursorRead
  /** The plot's clock; PARKED_PLAYBACK for a plot that does not play. */
  readonly playback: PlaybackState
}

/** What a kit's hit returns: its target, the tooltip's rows (empty for none) and where the tooltip points, device px from the plot origin. */
export interface PlotHit<T> {
  readonly target: T
  readonly rows: readonly TooltipRow[]
  readonly x: number
  readonly y: number
  /** A press toggles this HighlightRef; the host puts the Highlight line over the rows. */
  readonly toggle?: { readonly ref: number; readonly name: string }
  /** What hovering here publishes on the shared cursor. */
  readonly cursor?: { readonly times?: readonly number[]; readonly participants?: readonly number[] }
}

/**
 * Chrome under the pointer. `item` indexes the legend spec or the names spec. `more` is a legend's
 * count of left-out items, `placeholder` a placeholder's sign.
 */
export type ChromeTarget =
  | { readonly kind: 'legend'; readonly item: number }
  | { readonly kind: 'name'; readonly axis: number; readonly item: number }
  | { readonly kind: 'cap'; readonly side: 'below' | 'above' }
  | { readonly kind: 'more' }
  | { readonly kind: 'placeholder' }

/** A names axis for hitChrome. With refs (HighlightRefs), a name toggles a highlight. */
export interface NamesHit {
  readonly spec: NamesSpec
  readonly decision: NamesDecision
  readonly refs?: ArrayLike<number>
}

export interface ChromeHitParts {
  readonly legend?: LegendSpec | null
  readonly names?: readonly (NamesHit | null)[]
  /** The colour bar, whose out-of-range caps say what they stand for. */
  readonly colorbar?: ColorbarBand | null
}

const scratch = new Float64Array(4)

/**
 * The id of the topmost hit region under a point (device px from the plot origin), 0 for none; its
 * rectangle into out as x0, y0, x1, y1. Regions are not clipped: test the point against the box
 * that shows them.
 */
export function regionAt(scene: Scene, placement: PlotPlacement, x: number, y: number, out: Float64Array = scratch): number {
  const F = scene.hitF
  const cs = placement.contentScale
  for (let r = scene.hitI.length / HIT_I_STRIDE - 1; r >= 0; r--) {
    const f = r * HIT_F_STRIDE
    const b = scene.hitI[r * HIT_I_STRIDE + HIT_BOX] * BOX_STRIDE
    const bx = placement.boxes[b]
    const by = placement.boxes[b + 1]
    const bw = placement.boxes[b + 2]
    const bh = placement.boxes[b + 3]
    const ax = bx + F[f] * bw + F[f + 4] * cs
    const ay = by + F[f + 1] * bh + F[f + 5] * cs
    const cx = bx + F[f + 2] * bw + F[f + 6] * cs
    const cy = by + F[f + 3] * bh + F[f + 7] * cs
    out[0] = Math.min(ax, cx)
    out[1] = Math.min(ay, cy)
    out[2] = Math.max(ax, cx)
    out[3] = Math.max(ay, cy)
    if (x >= out[0] && x <= out[2] && y >= out[1] && y <= out[3]) return scene.hitI[r * HIT_I_STRIDE + HIT_ID]
  }
  return 0
}


/** The Highlight tooltip of anything that toggles a highlight: the plot host puts it over a toggle's rows. */
export function highlightRows(name: string, highlighted: boolean): TooltipRow[] {
  return [{ key: '', value: `${highlighted ? 'Dehighlight' : 'Highlight'} ${name}` }]
}

/**
 * The chrome under the pointer, or null: a legend item or its count of left-out items (inside the
 * legend's box), a name or index of each names axis, an out-of-range cap of the colour bar. Ask it in a kit's hit before
 * the data. A legend item toggles its ref (pass `legend` only when its refs are HighlightRefs), as
 * does a name of an axis with refs.
 */
export function hitChrome(probe: HitProbe, parts: ChromeHitParts): PlotHit<ChromeTarget> | null {
  const { scene, placement, x, y, text } = probe
  const region = regionAt(scene, placement, x, y)
  const legend = parts.legend
  if (legend && insideBox(placement.boxes, BOX.LEGEND, x, y)) {
    if (region === LEGEND_MORE) return { target: { kind: 'more' }, rows: [], x: (scratch[0] + scratch[2]) / 2, y: scratch[1] }
    const item = legendItemAt(region, legend)
    if (item >= 0) {
      return {
        target: { kind: 'legend', item },
        rows: [],
        x: (scratch[0] + scratch[2]) / 2,
        y: scratch[1],
        toggle: { ref: legend.refs[item], name: legend.labels[item] },
      }
    }
  }
  const names = parts.names ?? []
  for (let axis = 0; axis < names.length; axis++) {
    const n = names[axis]
    if (n === null) continue
    const item = nameAt(n.spec, n.decision, placement, text, x, y)
    if (item < 0) continue
    const label = n.spec.labels[item]
    if (n.refs) return { target: { kind: 'name', axis, item }, rows: [], x, y, toggle: { ref: n.refs[item], name: label } }
    return { target: { kind: 'name', axis, item }, rows: [{ key: n.decision.names ? '' : String(item + 1), value: label }], x, y }
  }
  const band = parts.colorbar
  const side = band ? colorbarCapAt(band, placement.boxes, placement.contentScale, x, y) : null
  if (band && side !== null) {
    // At the cap's outer bottom corner.
    const o = BOX.COLORBAR * BOX_STRIDE
    const b = placement.boxes
    const y = b[o + 1] + b[o + 3]
    if (side === 'below') return { target: { kind: 'cap', side }, rows: [{ key: 'Below min', value: `Values below ${band.lowText}` }], x: b[o], y }
    return { target: { kind: 'cap', side }, rows: [{ key: 'Above max', value: `Values above ${band.highText}` }], x: b[o] + b[o + 2] + COLORBAR_CAP * placement.contentScale, y }
  }
  return null
}

/**
 * The time cursor: a dashed line across DATA at each time on the bottom axis `spec` (X_AXIS, its
 * scale), times outside its extent or not finite left out, and the first one's readout beside its
 * top on a halo of the sheet. Into an overlay builder after its emitChromeColors.
 */
export function overlayTimeCursor(b: SceneBuilder, spec: AxisSpec, times: ArrayLike<number>, readout = ''): void {
  const xs: number[] = []
  for (let i = 0; i < times.length; i++) if (times[i] >= spec.lo && times[i] <= spec.hi) xs.push(times[i])
  const box = BOX.X_AXIS
  b.clip(BOX.DATA)
  for (const x of xs) b.line(box, x, 0, x, 1, 0, 0, 0, 0, 1, INK.CURSOR, CURSOR_DASH, CURSOR_GAP)
  b.plain()
  if (readout === '' || xs.length === 0) return
  const cap = capHeight(b.text, FACE.REGULAR) * TEXT_SIZE
  const w = b.text.measure(readout, FACE.REGULAR) * TEXT_SIZE
  b.clip(BOX.PLOT, true)
  b.rect(box, xs[0], 0, xs[0], 0, READOUT_GAP - HALO_PAD, READOUT_GAP - HALO_PAD, READOUT_GAP + w + HALO_PAD, READOUT_GAP + cap + HALO_PAD, INK.HALO, HALO_PAD)
  b.label(readout, FACE.REGULAR, TEXT_SIZE, box, xs[0], 0, READOUT_GAP, READOUT_GAP + cap, INK.CURSOR)
  b.plain()
}

/**
 * The cursor's tint over a strip of `box`, clipped to DATA: rows `from` to `to` (unit positions
 * down the box) when `rows`, else columns across it, with soft corners of `radius` content px.
 */
export function overlayStrip(b: SceneBuilder, box: number, rows: boolean, from: number, to: number, ink: number = INK.CURSOR_STRIP, radius = CURSOR_STRIP_RADIUS): void {
  b.clip(BOX.DATA)
  if (rows) b.rect(box, 0, from, 1, to, 0, 0, 0, 0, ink, radius)
  else b.rect(box, from, 0, to, 1, 0, 0, 0, 0, ink, radius)
  b.plain()
}

/**
 * The cursor's mark on a point (markCrosshairNode): a disc of `fill` (the cursor's translucent
 * tint, or a kit's opaque halo) inside a 1 px ring in the cursor's ink, at `radius` content px
 * about (x, y) in `box`. A radius that place computes comes as two size channels, `sizes` the
 * ring's outer edge (radius + 0.5) and `sizes` + 1 its inner one (radius - 0.5), with radius 1:
 * the ring is then the cursor's disc under the fill, which must be opaque.
 */
export function overlayPoint(b: SceneBuilder, box: number, x: number, y: number, radius: number, fill: number, sizes = NONE8): void {
  if (sizes === NONE8) {
    b.disc(box, x, y, 0, 0, radius, fill)
    b.disc(box, x, y, 0, 0, radius + 0.5, INK.CURSOR, 1)
    return
  }
  b.disc(box, x, y, 0, 0, radius, INK.CURSOR, 0, 0, sizes)
  b.disc(box, x, y, 0, 0, radius, fill, 0, 0, sizes + 1)
}

/** The pointer's unit position in a box (0 to 1 across each side, edges included), or null outside it. */
export function unitIn(probe: HitProbe, box: number): { readonly x: number; readonly y: number } | null {
  const x = unitAt(probe.placement, box, 0, probe.x)
  const y = unitAt(probe.placement, box, 1, probe.y)
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null
}

/** The readout's distance from the cursor and the data's top, and its halo's margin, content px. */
const READOUT_GAP = 4
const HALO_PAD = 2

/**
 * A ring of `segments` line pieces about (x, y) in `box`: radius rx, ry in the box's units (data
 * values on a scaled axis, so the ring follows a zoom of the data) plus r content px (a fixed
 * margin). Dashed draws every other piece. Returns nothing; marks go to the builder's state.
 */
export function emitRing(b: SceneBuilder, box: number, x: number, y: number, rx: number, ry: number, r: number, width: number, color: number, dashed = false, segments = 48): void {
  for (let i = 0; i < segments; i += dashed ? 2 : 1) {
    const a0 = (i / segments) * 2 * Math.PI
    const a1 = ((i + 1) / segments) * 2 * Math.PI
    const c0 = Math.cos(a0)
    const s0 = Math.sin(a0)
    const c1 = Math.cos(a1)
    const s1 = Math.sin(a1)
    b.line(box, x + rx * c0, y + ry * s0, x + rx * c1, y + ry * s1, r * c0, r * s0, r * c1, r * s1, width, color, 0, 0, true)
  }
}
