// Category axes: one name per row (left) or column (top or bottom). Where the names cannot all
// show, the axis turns into an index axis by a fade: the names leave, and the rows or columns are
// numbered from 1 on the nested tick ladder (axes.ts), the first always labelled, so every row and
// column can still be told apart and named in the tooltip. A name is never thinned away silently
// and never cut: one longer than its room fades at the room's edge.
//
//   left      names flush left in LEFT, after the turned title, fading at LEFT's right edge, a gap
//             before the data. LEFT reaches NAME_EDGE above and below DATA so the first and last row
//             keep their glyphs.
//   top       names stand on their column a gap above it and turn continuously with the column's
//             width (frame.ts, columnTurn): upright and centred while a name fits, up to vertical,
//             reading upward from the column. They fade at the top of the header and the sheet's
//             right edge (BOX.COLUMNS).
//   bottom    the same under the data, reading downward from the column.
//
// The band the names take gives way to the index ladder's own as DATA's length falls short of the
// names' (frame.ts, NamesBand): never a band of names' width around a ladder of digits.
//
// Each name has its own ink (tokens.ts, emitChromeColors with the spec in `names`), so a highlight
// dims the others alone (tint.ts, dimNames). Fades: NAMES_CHANNELS from the axis's base: the names,
// then the index ladder's TICK_LEVELS.
import { withQualifiers } from '$lib/plots/shared/labels'
import type { Typesetter } from '../font'
import { BOX_STRIDE, NONE8, PLACE_CHANNELS, ROLE, type SceneBuilder } from '../scene'
import type { PlotPlacement } from '../placement'
import { decideAxis, emitTitleText, formatTick, ladderStep, rungChannel, rungTicks, titleRun, TICK_LEVELS, type AxisDecision, type AxisSpec } from './axes'
import { BOX, CHANNEL, NAME_EDGE, type NamesBand } from './frame'
import { AXIS_TITLE_GAP, FACE, INK, NAME_MAX, NAME_PITCH, TEXT_SIZE, TICK_LABEL_GAP, TICK_LENGTH, TITLE_LINE, capHeight } from './tokens'

/** Fade channels a names axis takes: the names, then the index ladder. */
export const NAMES_CHANNELS = 1 + TICK_LEVELS

export interface NamesSpec {
  readonly side: 'left' | 'top' | 'bottom'
  readonly labels: readonly string[]
  /** Unit position of each name's centre along the axis; null spaces them evenly, (i + 0.5) / n. */
  readonly centers: Float64Array | null
  /**
   * The box whose columns the top or bottom names stand on: BOX.DATA, or a kit's box inside it (a
   * matrix's cells), unscaled along the names: a name stands at its unit centre. Left names always
   * stand along LEFT, DATA's height; a kit whose rows fill a box of its own aligns LEFT to it in
   * place (alignLeft).
   */
  readonly box: number
  /** '' for none. The index axis says the same with the qualifier "order indices". */
  readonly title: string
  /** Face of the names (tokens.ts, FACE). */
  readonly face: number
}

export interface NamesDecision {
  /** The names show; else the index axis does. */
  readonly names: boolean
  /** The index ladder, decided whether it shows or not, so a switch is a fade both ways. */
  readonly index: AxisDecision
  readonly key: string
}

interface Measured {
  widths: Float64Array
  widest: number
  /** The narrowest spacing of two centres, unit. */
  spacing: number
}

const measuredCache = new WeakMap<NamesSpec, Measured>()

function centre(spec: NamesSpec, i: number): number {
  return spec.centers === null ? (i + 0.5) / spec.labels.length : spec.centers[i]
}

function measure(spec: NamesSpec, text: Typesetter): Measured {
  const known = measuredCache.get(spec)
  if (known) return known
  const n = spec.labels.length
  const widths = new Float64Array(n)
  let widest = 0
  for (let i = 0; i < n; i++) {
    widths[i] = text.measure(spec.labels[i], spec.face) * TEXT_SIZE
    widest = Math.max(widest, widths[i])
  }
  let spacing = n > 0 ? 1 / n : 1
  if (spec.centers !== null) for (let i = 1; i < n; i++) spacing = Math.min(spacing, Math.abs(spec.centers[i] - spec.centers[i - 1]))
  const result = { widths, widest, spacing }
  measuredCache.set(spec, result)
  return result
}

/** The index axis behind the names: 1 to n, the first always labelled. */
function indexSpec(spec: NamesSpec): AxisSpec {
  return {
    side: spec.side === 'left' ? 'left' : 'bottom',
    format: 'integer',
    lo: 1,
    hi: Math.max(spec.labels.length, 1),
    scale: 0,
    title: spec.title === '' ? '' : withQualifiers(spec.title, 'order indices'),
    first: true,
  }
}

const titleRoom = (spec: NamesSpec): number => (spec.title === '' ? 0 : AXIS_TITLE_GAP + TITLE_LINE)

/** The names' length along their run, capped: a longer name fades at the cap. Content px. */
function nameRun(spec: NamesSpec, text: Typesetter): number {
  return Math.min(measure(spec, text).widest, NAME_MAX)
}

/** The index ladder's room beside DATA, content px: its widest index at the left, a line on top or at the bottom. */
function indexReserve(spec: NamesSpec, text: Typesetter): number {
  if (spec.side !== 'left') return TICK_LABEL_GAP + TEXT_SIZE + titleRoom(spec)
  return text.measure(formatTick(spec.labels.length, 1, 'integer'), FACE.REGULAR) * TEXT_SIZE + titleRoom(spec)
}

/**
 * Room the names take beside DATA, content px, from the input alone: layout.left for left names,
 * layout.top or layout.bottom for column names (deep enough for them turned upright to vertical).
 * The band gives way from it to the ladder's room by length (namesBand).
 */
export function namesReserve(spec: NamesSpec, text: Typesetter): number {
  if (spec.side === 'left') return Math.max(nameRun(spec, text) + titleRoom(spec), indexReserve(spec, text))
  return TICK_LABEL_GAP + Math.max(nameRun(spec, text), TEXT_SIZE) + titleRoom(spec)
}

/** layout.rows for left names, layout.columns for top or bottom names. */
export function namesBand(spec: NamesSpec, text: Typesetter): NamesBand {
  return {
    side: spec.side,
    name: nameRun(spec, text),
    share: measure(spec, text).spacing,
    depth: TICK_LABEL_GAP + Math.max(nameRun(spec, text), TEXT_SIZE),
    index: indexReserve(spec, text),
    title: Math.max(titleRun(text, spec.title), titleRun(text, indexSpec(spec).title)),
  }
}

/**
 * How far turned column names reach past DATA's right edge, content px (layout.spillRight): the
 * last name at 45 degrees. Steeper names reach less; what passes the sheet fades at its edge.
 */
export function namesSpill(spec: NamesSpec, text: Typesetter): number {
  return spec.side === 'left' ? 0 : Math.max(nameRun(spec, text) * Math.SQRT1_2 - NAME_PITCH / 2, 0)
}

/**
 * Names or indices at a data length (content px along the axis): names while each has a line's
 * pitch (column names turn to keep it), else the index ladder. Writes
 * fades[fade0 .. fade0 + NAMES_CHANNELS - 1].
 */
export function decideNames(spec: NamesSpec, length: number, text: Typesetter, fades: Float32Array, fade0: number): NamesDecision {
  const n = spec.labels.length
  const m = measure(spec, text)
  const names = n > 0 && length * m.spacing >= NAME_PITCH
  fades[fade0] = names ? 1 : 0
  // The ladder spans the centres of the first and last item.
  const index = decideAxis(indexSpec(spec), length * Math.max(1 - m.spacing, 0), text, fades, fade0 + 1)
  if (names) for (let c = 1; c < NAMES_CHANNELS; c++) fades[fade0 + c] = 0
  return { names, index, key: `names ${index.key}` }
}

/**
 * Writes the names under fade fade0 and the index axis under the ladder's fades, with their
 * titles. `ink` is the first of the spec's inks (emitChromeColors' `names`).
 */
export function emitNames(b: SceneBuilder, spec: NamesSpec, d: NamesDecision, ink: number, fade0: number): void {
  const n = spec.labels.length
  if (n === 0) return
  const half = (capHeight(b.text, spec.face) * TEXT_SIZE) / 2
  const left = spec.side === 'left'
  const top = spec.side === 'top'
  b.begin(left ? ROLE.AXIS_Y : ROLE.AXIS_X)

  // The names.
  b.fade(PLACE_CHANNELS + fade0)
  b.clip(left ? BOX.LEFT : BOX.COLUMNS, true)
  const room = titleRoom(spec)
  for (let i = 0; i < n; i++) {
    const c = centre(spec, i)
    b.begin(ROLE.TICK_LABEL, i + 1)
    if (left) b.label(spec.labels[i], spec.face, TEXT_SIZE, BOX.LEFT, 0, c, room, half + (1 - 2 * c) * NAME_EDGE, ink + i)
    else if (top) b.label(spec.labels[i], spec.face, TEXT_SIZE, spec.box, c, 0, 0, -TICK_LABEL_GAP, ink + i, 0.5, CHANNEL.COLUMN_TURN)
    else b.label(spec.labels[i], spec.face, TEXT_SIZE, spec.box, c, 1, 0, TICK_LABEL_GAP + 2 * half, ink + i, 0.5, CHANNEL.COLUMN_TURN)
    b.end()
  }
  emitSideTitle(b, spec.side, spec.title)

  // The index axis: ticks on the item centres, labels beside them, the first always.
  const idx = d.index
  const title = indexSpec(spec).title
  const coarse = idx.rungs.length > 0 ? rungChannel(idx.rungs[0], fade0 + 1) : PLACE_CHANNELS + fade0 + 1
  const tick = (v: number, label: string): void => {
    const c = centre(spec, v - 1)
    b.begin(ROLE.TICK, 0, v)
    if (left) {
      // The tick crosses the gap from the data's edge; the label ends at LEFT's right edge.
      const oy = (1 - 2 * c) * NAME_EDGE
      b.clip(NONE8)
      b.line(BOX.LEFT, 1, c, 1, c, TICK_LABEL_GAP - TICK_LENGTH, oy, TICK_LABEL_GAP, oy, 1, INK.RULE)
      b.clip(BOX.LEFT, true, true)
      if (label !== '') b.label(label, FACE.REGULAR, TEXT_SIZE, BOX.LEFT, 1, c, 0, oy + half, INK.SCALE, 1)
    } else {
      b.clip(BOX.COLUMNS, true, true)
      const y = top ? 0 : 1
      const s = top ? -1 : 1
      b.line(spec.box, c, y, c, y, 0, 0, 0, s * TICK_LENGTH, 1, INK.RULE)
      if (label !== '') b.label(label, FACE.REGULAR, TEXT_SIZE, spec.box, c, y, 0, top ? -TICK_LABEL_GAP : TICK_LABEL_GAP + 2 * half, INK.SCALE, 0.5)
    }
    b.end()
  }
  for (let l = 0; l < idx.rungs.length; l++) {
    const k = idx.rungs[l]
    b.fade(rungChannel(k, fade0 + 1))
    for (const v of rungTicks(idx.from, idx.to, k, l === 0)) {
      if (v <= 1 || v > n) continue
      tick(v, v < idx.crowd ? '' : formatTick(v, ladderStep(k), 'integer'))
    }
  }
  b.fade(coarse)
  tick(1, formatTick(1, 1, 'integer'))
  emitSideTitle(b, spec.side, title)
  b.plain()
  b.end()
}

/**
 * A names axis's title at the band's outer edge: turned at LEFT, under BOTTOM, over TOP, under the
 * fade set before it. Leaves the builder plain.
 */
function emitSideTitle(b: SceneBuilder, side: NamesSpec['side'], title: string): void {
  if (title === '') return b.plain()
  if (side !== 'top') return emitTitleText(b, side, title)
  const cap = capHeight(b.text, FACE.REGULAR) * TEXT_SIZE
  b.begin(ROLE.AXIS_TITLE)
  b.clip(BOX.PLOT, true)
  b.label(title, FACE.REGULAR, TEXT_SIZE, BOX.TOP, 0.5, 0, 0, cap, INK.SCALE, 0.5)
  b.plain()
  b.end()
}

/**
 * Sets LEFT's height to a kit box's (plus NAME_EDGE above and below) after placeFrame, for a kit
 * whose rows fill a box of its own inside DATA. Arithmetic only: call it from place.
 */
export function alignLeft(boxes: Float32Array, box: number, cs: number): void {
  const l = BOX.LEFT * BOX_STRIDE
  const o = box * BOX_STRIDE
  boxes[l + 1] = boxes[o + 1] - NAME_EDGE * cs
  boxes[l + 3] = boxes[o + 3] + 2 * NAME_EDGE * cs
}

/**
 * The item whose name or index lies under a point (device px from the plot origin), or -1: a row
 * in LEFT's height, a column name along its turned run. Reads the placement, so it answers for the
 * exact size and turn shown.
 */
export function nameAt(spec: NamesSpec, d: NamesDecision, placement: PlotPlacement, text: Typesetter, x: number, y: number): number {
  const n = spec.labels.length
  if (n === 0) return -1
  const boxes = placement.boxes
  const cs = placement.contentScale
  const m = measure(spec, text)
  if (spec.side === 'left') {
    const l = BOX.LEFT * BOX_STRIDE
    if (x < boxes[l] || x > boxes[l] + boxes[l + 2]) return -1
    const edge = NAME_EDGE * cs
    const h = boxes[l + 3] - 2 * edge
    if (!(h > 0)) return -1
    const u = (y - boxes[l + 1] - edge) / h
    let best = -1
    let gap = Infinity
    for (let i = 0; i < n; i++) {
      const g = Math.abs(centre(spec, i) - u)
      if (g < gap) {
        gap = g
        best = i
      }
    }
    return gap * h <= Math.max((m.spacing * h) / 2, (NAME_PITCH * cs) / 2) ? best : -1
  }
  // Column names: along each name's run from its anchor, turned by the channel's angle.
  const o = spec.box * BOX_STRIDE
  const theta = placement.channels[CHANNEL.COLUMN_TURN]
  const align = placement.channels[CHANNEL.COLUMN_TURN + 1]
  const ux = Math.cos(theta)
  const uy = Math.sin(theta)
  const top = spec.side === 'top'
  const cap = capHeight(text, spec.face) * TEXT_SIZE * cs
  for (let i = 0; i < n; i++) {
    const ax = boxes[o] + centre(spec, i) * boxes[o + 2]
    const ay = top ? boxes[o + 1] - TICK_LABEL_GAP * cs : boxes[o + 1] + boxes[o + 3] + (TICK_LABEL_GAP * cs + cap)
    const w = (d.names ? Math.min(m.widths[i], NAME_MAX) : text.measure(String(i + 1), FACE.REGULAR) * TEXT_SIZE) * cs
    const along = (x - ax) * ux + (y - ay) * uy + (d.names ? w * 0.5 * align : w / 2)
    // The glyphs stand on the baseline: their middle is half a cap toward their tops.
    const across = -(x - ax) * uy + (y - ay) * ux + cap / 2
    if (along >= 0 && along <= w && Math.abs(across) <= (TEXT_SIZE * cs) / 2) return i
  }
  return -1
}
