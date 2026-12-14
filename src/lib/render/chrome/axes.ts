// Value and time axes on a nested tick ladder, and axis titles. decide measures and picks which
// levels show; emit writes every level once under its own fade channel, so ticks come and go by
// opacity alone. Category axes (names, or indices where names cannot all show) are names.ts.
//
// The ladder is ..., 1, 5, 10, 50, 100, ...: each step divides the one before, so every tick of a
// coarser level is a tick of every finer one (nested). A level's fade channel is its rung on the
// ladder modulo TICK_LEVELS, so a step keeps its channel when a zoom of the scale shifts which
// steps are emitted, and a fade survives the new scene.
//
// Value and time ticks are drawn in X_AXIS and Y_AXIS, DATA's rectangle on one scale each. Titles
// are drawn in LEFT and BOTTOM, which are unscaled. Tick labels stand whole inside their band,
// BOTTOM as wide as DATA and LEFT about as tall (MARK_KEEP_INSIDE): an end label moves in over the
// data's extent and holds no room past it.
import type { Typesetter } from '../font'
import { ticksPerUnitFor } from '../kit'
import { NONE8, PLACE_CHANNELS, ROLE, TIME_TICKS_PER_MS, type SceneBuilder } from '../scene'
import { withoutQualifiers } from '$lib/plots/shared/labels'
import { BOX, CHANNEL, FADE, frameBoxes, titleRooms, type FrameLayout } from './frame'
import { AXIS_TITLE_GAP, FACE, INK, JOIN_TICK, TEXT_SIZE, TICK_LABEL_GAP, TICK_LENGTH, TITLE_LINE, ascent, capHeight, formatNumber } from './tokens'

/** Levels of the tick ladder emitted at most, and fade channels an axis takes. */
export const TICK_LEVELS = 4

/** A level with more ticks than this over the emitted range is not a candidate. */
const TICK_COUNT_LIMIT = 60
/** Room between two horizontal tick labels, and the least pitch of vertical ones. */
export const TICK_LABEL_ROOM = 12
export const VERTICAL_PITCH = TEXT_SIZE * 1.5

export type TickFormat = 'number' | 'seconds' | 'integer'

/** The step of rung k of the ladder: 10^(k/2) for even k, 5 * 10^((k-1)/2) for odd k. */
export function ladderStep(k: number): number {
  const half = Math.floor(k / 2)
  return k - half * 2 === 0 ? Math.pow(10, half) : 5 * Math.pow(10, half)
}

/** The coarsest rung that puts at least two ticks in a span. */
export function coarsestRung(span: number): number {
  let k = Math.floor(2 * Math.log10(span / 2)) + 1
  while (ladderStep(k) > span / 2 && k > -40) k--
  return k
}

/**
 * Ticks of rung `k` in [from, to]: every multiple of its step for the coarsest rung emitted
 * (`first`), else the multiples that are not on the next coarser rung, k + 1, which has them.
 */
export function rungTicks(from: number, to: number, k: number, first: boolean): Float64Array {
  const step = ladderStep(k)
  const ratio = first ? 0 : Math.round(ladderStep(k + 1) / step)
  const lo = Math.ceil(from / step - 1e-9)
  const hi = Math.floor(to / step + 1e-9)
  const out = new Float64Array(Math.max(hi - lo + 1, 0))
  let n = 0
  for (let j = lo; j <= hi; j++) {
    if (ratio > 0 && j % ratio === 0) continue
    out[n++] = j * step
  }
  return out.subarray(0, n)
}

/** A tick's text at its level's step: as many decimals as the step needs, digits grouped, a true minus. */
export function formatTick(value: number, step: number, format: TickFormat): string {
  if (format === 'seconds') return formatTick(value / 1000, step / 1000, 'number')
  const decimals = format === 'integer' ? 0 : Math.max(0, Math.ceil(-Math.log10(step) - 1e-9))
  return formatNumber(value, decimals)
}

/** The fade channel of rung k for an axis at fade base fade0 (a mark's fade, PLACE_CHANNELS on). */
export function rungChannel(k: number, fade0: number): number {
  return PLACE_CHANNELS + fade0 + (((k % TICK_LEVELS) + TICK_LEVELS) % TICK_LEVELS)
}

// ---------------------------------------------------------------------------------------------
// Value and time axes
// ---------------------------------------------------------------------------------------------

export interface AxisSpec {
  readonly side: 'bottom' | 'left'
  readonly format: TickFormat
  /** The data's extent on the axis, data units; lo at or above the scale's base. */
  readonly lo: number
  readonly hi: number
  /** Index of the scale on this axis, as given to declareFrame. */
  readonly scale: number
  /** '' for none. Built by plots/shared/labels.ts: Quantity / unit (qualifiers). */
  readonly title: string
  /** Label lo always, whatever the ladder shows (an index axis's 1); ladder labels that would crowd it give way. Default false. */
  readonly first?: boolean
  /** The axis runs from -hi to hi with each tick drawn at -v and v under the same unsigned label (a stream's centred axis). lo is 0. Default false. */
  readonly mirror?: boolean
  /** Data values where a time axis laid over every occurrence leaves time out: a JOIN_TICK tick into the data at each one inside lo to hi. */
  readonly joins?: Float64Array
}

export interface AxisDecision {
  /** Rungs emitted, coarsest first; the last may be hidden, ready to fade in. */
  readonly rungs: Int32Array
  /** How many of the rungs show. */
  readonly shown: number
  /** The range ticks are emitted over: the extent. */
  readonly from: number
  readonly to: number
  /** With spec.first: ladder labels below this value give way to the first label. -Infinity for none. */
  readonly crowd: number
  /**
   * A tick labelled alone with the coarsest level shown, NaN for none: where that level holds no
   * tick but zero, the farthest tick of the next finer one, so a value axis never reads 0 alone.
   */
  readonly far: number
  readonly key: string
}

/** Widest label of every candidate level over the extent, content px. */
function widestLabel(spec: AxisSpec, text: Typesetter): number {
  const span = spec.hi - spec.lo
  let widest = 0
  if (!(span > 0)) return widest
  const top = coarsestRung(span) + 1
  for (let l = 0; l <= TICK_LEVELS; l++) {
    const k = top - l
    if (spec.format === 'integer' && ladderStep(k) < 1) break
    for (const v of rungTicks(spec.lo, spec.hi, k, true)) widest = Math.max(widest, text.measure(formatTick(v, ladderStep(k), spec.format), FACE.REGULAR) * TEXT_SIZE)
  }
  if (spec.first) widest = Math.max(widest, text.measure(formatTick(spec.lo, 1, spec.format), FACE.REGULAR) * TEXT_SIZE)
  return widest
}

/** The widest label of rung k's ticks (with `first`, of every tick of the rung), content px. */
function widestTick(spec: AxisSpec, k: number, first: boolean, text: Typesetter): number {
  let widest = 0
  for (const v of rungTicks(spec.lo, spec.hi, k, first)) widest = Math.max(widest, text.measure(formatTick(v, ladderStep(k), spec.format), FACE.REGULAR) * TEXT_SIZE)
  return widest
}

/**
 * Whether the labels of rung k and every coarser one keep their room at a data length (content
 * px): vertical ones a line's pitch apart; horizontal ones TICK_LABEL_ROOM apart where they stand,
 * an end label moved in to stand whole over the data (MARK_KEEP_INSIDE), so it is judged there.
 */
function levelFits(spec: AxisSpec, k: number, length: number, text: Typesetter): boolean {
  const span = spec.hi - spec.lo
  const step = ladderStep(k)
  if (spec.side !== 'bottom') return (step / span) * length >= VERTICAL_PITCH
  let before = -Infinity
  let beforeHalf = 0
  for (const v of rungTicks(spec.lo, spec.hi, k, true)) {
    const half = (text.measure(formatTick(v, step, spec.format), FACE.REGULAR) * TEXT_SIZE) / 2
    const centre = Math.min(Math.max(((v - spec.lo) / span) * length, half), length - half)
    if (centre - before < beforeHalf + half + TICK_LABEL_ROOM) return false
    before = centre
    beforeHalf = half
  }
  return true
}

/**
 * Room the axis takes beside DATA, content px: the height of BOTTOM, or the width of LEFT's labels
 * and title. From the input alone (every candidate level over the extent), so a decision never
 * changes it.
 */
export function axisReserve(spec: AxisSpec, text: Typesetter): number {
  const title = spec.title === '' ? 0 : AXIS_TITLE_GAP + TITLE_LINE
  if (spec.side === 'bottom') return TICK_LABEL_GAP + TEXT_SIZE + title
  return widestLabel(spec, text) + title
}

/**
 * The least DATA length along an axis at which its coarsest labels keep their room, content px.
 * A left axis: the start and the largest step of the ladder within the span a labels' pitch apart,
 * a mirrored axis both halves. A bottom axis: two ticks of its coarsest level, each where it
 * stands (levelFits). A kit gives it as layout.minDataHeight or minDataWidth, so the bands give way
 * before the axis crowds.
 */
export function axisLeast(spec: AxisSpec, text: Typesetter): number {
  const span = spec.hi - spec.lo
  if (!(span > 0)) return 0
  let k = coarsestRung(span)
  if (spec.side === 'bottom') {
    let lo = 0
    let hi = 1
    while (!levelFits(spec, k, hi, text) && hi < 1e7) hi *= 2
    for (let r = 0; r < 40; r++) {
      const mid = (lo + hi) / 2
      if (levelFits(spec, k, mid, text)) hi = mid
      else lo = mid
    }
    return hi
  }
  while (ladderStep(k + 1) <= span) k++
  const half = (span / ladderStep(k)) * VERTICAL_PITCH
  return spec.mirror ? 2 * half : half
}

/**
 * Picks the levels shown at a data length (content px along the axis) and writes their fade
 * targets into fades[fade0 .. fade0 + TICK_LEVELS - 1]. The finest level whose labels keep their
 * room shows with every coarser one; the next finer level is emitted hidden. When even the
 * coarsest level with two ticks crowds, the next coarser one shows alone.
 */
export function decideAxis(spec: AxisSpec, length: number, text: Typesetter, fades: Float32Array, fade0: number): AxisDecision {
  for (let c = 0; c < TICK_LEVELS; c++) fades[fade0 + c] = 0
  const from = spec.lo
  const to = spec.hi
  const span = to - from
  if (!(span > 0)) return { rungs: new Int32Array(0), shown: 0, from, to, crowd: -Infinity, far: NaN, key: 'none' }
  const top = coarsestRung(span)
  const labelWidth = (k: number, first: boolean): number => widestTick(spec, k, first, text)
  const fits = (k: number, first: boolean): boolean => levelFits(spec, k, length, text)
  const candidates: number[] = []
  // The coarser rung stands first only when the coarsest with two ticks does not fit.
  const coarser = !fits(top, true) && rungTicks(from, to, top + 1, true).length > 0
  for (let l = 0; candidates.length < TICK_LEVELS; l++) {
    const k = top + (coarser ? 1 : 0) - l
    if (spec.format === 'integer' && ladderStep(k) < 1) break
    if ((to - from) / ladderStep(k) > TICK_COUNT_LIMIT * 3) break
    candidates.push(k)
  }
  let on = coarser ? 1 : 0
  for (let l = on; l < candidates.length; l++) {
    if (l > 0 && !fits(candidates[l], false)) break
    on = l + 1
  }
  on = Math.max(on, Math.min(1, candidates.length))
  const emitted = Math.min(on + 1, candidates.length)
  const rungs = Int32Array.from(candidates.slice(0, emitted))
  for (let l = 0; l < on; l++) fades[fade0 + (((rungs[l] % TICK_LEVELS) + TICK_LEVELS) % TICK_LEVELS)] = 1
  let crowd = -Infinity
  if (spec.first) {
    const pxPerUnit = length / span
    const own = text.measure(formatTick(spec.lo, 1, spec.format), FACE.REGULAR) * TEXT_SIZE
    const need = spec.side === 'bottom' ? own / 2 + labelWidth(rungs[Math.max(emitted - 1, 0)], false) / 2 + TICK_LABEL_ROOM : VERTICAL_PITCH
    crowd = spec.lo + need / pxPerUnit
  }
  const crowdKey = spec.first ? `:${crowd.toPrecision(6)}` : ''
  let far = NaN
  if (coarser && !spec.first) {
    let farthest = 0
    for (const v of rungTicks(from, to, rungs[0], true)) if (Math.abs(v) > Math.abs(farthest)) farthest = v
    if (farthest === 0) for (const v of rungTicks(from, to, top, true)) if (Math.abs(v) > Math.abs(farthest)) farthest = v
    if (farthest !== 0 && Math.abs(farthest) % ladderStep(rungs[0]) !== 0) far = farthest
  }
  return { rungs, shown: on, from, to, crowd, far, key: `${rungs.join(',')}/${on}:${from}:${to}${crowdKey}:${far}` }
}

/**
 * The same tick levels on two axes that must read as one scale (the two sides of a square
 * lattice): both show as many levels as the coarser of the two, and their fade targets are
 * rewritten to match. Returns the two decisions to emit with.
 */
export function alignAxes(a: AxisDecision, b: AxisDecision, fades: Float32Array, fadeA: number, fadeB: number): [AxisDecision, AxisDecision] {
  const shown = Math.min(a.shown, b.shown)
  const one = (d: AxisDecision, fade0: number): AxisDecision => {
    for (let c = 0; c < TICK_LEVELS; c++) fades[fade0 + c] = 0
    const rungs = d.rungs.slice(0, Math.min(shown + 1, d.rungs.length))
    for (let l = 0; l < shown; l++) fades[fade0 + (((rungs[l] % TICK_LEVELS) + TICK_LEVELS) % TICK_LEVELS)] = 1
    return { ...d, rungs, shown, key: `${rungs.join(',')}/${shown}:${d.from}:${d.to}:${d.crowd}:${d.far}` }
  }
  return [one(a, fadeA), one(b, fadeB)]
}

/** Writes the axis: its rule, every emitted level under its fade, the first label and the title. The rule, the first label and the joins fade with the band (FADE.AXIS_BOTTOM, AXIS_LEFT). */
export function emitAxis(b: SceneBuilder, spec: AxisSpec, d: AxisDecision, fade0: number): void {
  const half = (capHeight(b.text, FACE.REGULAR) * TEXT_SIZE) / 2
  const bottom = spec.side === 'bottom'
  const axis = bottom ? BOX.X_AXIS : BOX.Y_AXIS
  const lo = spec.mirror ? -spec.hi : spec.lo
  // The rule, the first label and the joins stand with the axis's band (giveWay).
  const stands = PLACE_CHANNELS + (bottom ? FADE.AXIS_BOTTOM : FADE.AXIS_LEFT)
  b.begin(bottom ? ROLE.AXIS_X : ROLE.AXIS_Y)
  // The rule along the data's edge, over the data's extent.
  b.clip(NONE8)
  b.fade(stands)
  if (bottom) b.line(axis, lo, 1, spec.hi, 1, 0, 0.5, 0, 0.5, 1, INK.RULE)
  else b.line(axis, 0, lo, 0, spec.hi, -0.5, 0, -0.5, 0, 1, INK.RULE)
  const tick = (v: number, label: string): void => {
    b.begin(ROLE.TICK, 0, v)
    b.clip(NONE8)
    if (bottom) b.line(axis, v, 1, v, 1, 0, 0, 0, TICK_LENGTH, 1, INK.RULE)
    else b.line(axis, 0, v, 0, v, -TICK_LENGTH, 0, 0, 0, 1, INK.RULE)
    if (label !== '') {
      // Whole inside its band while the tick is in it: an end label moves in over the data's extent.
      b.clip(bottom ? BOX.BOTTOM : BOX.LEFT, true, true)
      if (bottom) b.label(label, FACE.REGULAR, TEXT_SIZE, axis, v, 1, 0, TICK_LABEL_GAP + 2 * half, INK.SCALE, 0.5)
      else b.label(label, FACE.REGULAR, TEXT_SIZE, axis, 0, v, -TICK_LABEL_GAP, half, INK.SCALE, 1)
    }
    b.end()
  }
  for (let l = 0; l < d.rungs.length; l++) {
    const k = d.rungs[l]
    const step = ladderStep(k)
    b.fade(rungChannel(k, fade0))
    for (const v of rungTicks(d.from, d.to, k, l === 0)) {
      if (spec.first && v === spec.lo) continue
      const label = spec.first && v < d.crowd ? '' : formatTick(v, step, spec.format)
      tick(v, label)
      if (spec.mirror && v !== 0) tick(-v, label)
    }
  }
  if (!Number.isNaN(d.far)) {
    const label = formatTick(d.far, ladderStep(d.rungs[0] - 1), spec.format)
    b.fade(rungChannel(d.rungs[0], fade0))
    tick(d.far, label)
    if (spec.mirror) tick(-d.far, label)
  }
  b.fade(stands)
  if (spec.first) tick(spec.lo, formatTick(spec.lo, 1, spec.format))
  emitJoins(b, spec)
  b.plain()
  emitTitle(b, spec.side, spec.title)
  b.end()
}

/** The joins' ticks, from the axis's rule into the data. */
function emitJoins(b: SceneBuilder, spec: AxisSpec): void {
  const joins = spec.joins
  if (joins === undefined || joins.length === 0) return
  const axis = spec.side === 'bottom' ? BOX.X_AXIS : BOX.Y_AXIS
  b.begin(ROLE.ANNOTATION)
  b.clip(NONE8)
  for (let i = 0; i < joins.length; i++) {
    const v = joins[i]
    if (!(v > spec.lo && v < spec.hi)) continue
    if (spec.side === 'bottom') b.line(axis, v, 1, v, 1, 0, -JOIN_TICK, 0, 0, 1, INK.JOIN)
    else b.line(axis, 0, v, 0, v, 0, 0, JOIN_TICK, 0, 1, INK.JOIN)
  }
  b.plain()
  b.end()
}

/** Grid lines across DATA at every emitted tick, under the level's fade. Emit before the data: paint order is record order. */
export function emitGrid(b: SceneBuilder, spec: AxisSpec, d: AxisDecision, fade0: number): void {
  const bottom = spec.side === 'bottom'
  const axis = bottom ? BOX.X_AXIS : BOX.Y_AXIS
  b.clip(BOX.DATA)
  for (let l = 0; l < d.rungs.length; l++) {
    b.fade(rungChannel(d.rungs[l], fade0))
    for (const v of rungTicks(d.from, d.to, d.rungs[l], l === 0)) {
      for (const at of spec.mirror && v !== 0 ? [v, -v] : [v]) {
        if (bottom) b.line(axis, at, 0, at, 1, 0, 0, 0, 0, 1, INK.GRID)
        else b.line(axis, 0, at, 1, at, 0, 0, 0, 0, 1, INK.GRID)
      }
    }
  }
  b.plain()
}

/**
 * Picks the form of each of the frame's titles at the stepped size: whole where it fits its room
 * (titleRooms), else without its qualifiers where that fits, else none; writes the two fades of each (FADE.TITLE_*).
 * Returns the layout with leftTitle the run of the left title shown. defineSceneKit calls it after
 * the kit's decide; a kit of its own calls it in decide.
 */
export function fitTitles(f: FrameLayout, width: number, height: number, text: Typesetter, fades: Float32Array): FrameLayout {
  const rooms = titleRooms(f, frameBoxes(f, width, height), width, height)
  const pick = (title: string, room: number, fade0: number): string => {
    const bare = withoutQualifiers(title)
    const whole = titleRun(text, title) <= room
    // A cut title would cut its unit: shown whole, or bare, or not at all.
    const shown = whole ? title : titleRun(text, bare) <= room ? bare : ''
    fades[fade0] = whole ? 1 : 0
    fades[fade0 + 1] = !whole && shown !== '' ? 1 : 0
    return shown
  }
  pick(f.titles.bottom, rooms.bottom, FADE.TITLE_BOTTOM)
  pick(f.titles.colorbar, rooms.colorbar, FADE.TITLE_COLORBAR)
  return { ...f, leftTitle: titleRun(text, pick(f.titles.left, rooms.left, FADE.TITLE_LEFT)) }
}

/**
 * The title of the frame's bottom or left axis (layout.titles), whole and without its qualifiers,
 * each under its fade (fitTitles), so the form that fits shows.
 */
export function emitTitle(b: SceneBuilder, side: 'bottom' | 'left', title: string): void {
  if (title === '') return
  const fade0 = PLACE_CHANNELS + (side === 'bottom' ? FADE.TITLE_BOTTOM : FADE.TITLE_LEFT)
  const bare = withoutQualifiers(title)
  b.fade(fade0)
  emitTitleText(b, side, title)
  if (bare === title) return
  b.fade(fade0 + 1)
  emitTitleText(b, side, bare)
}

/**
 * An axis title under the fade set before it: centred under BOTTOM's labels, or turned to read
 * upward at LEFT's outer edge, centred on the data while it fits above the bands under it
 * (CHANNEL.TURN_UP + 1, from layout.leftTitle). Longer than its room it fades at the plot's edge:
 * a turned title at its far end only, so it always reads from its start. Leaves the builder plain.
 */
export function emitTitleText(b: SceneBuilder, side: 'bottom' | 'left', title: string): void {
  if (title === '') return
  b.begin(ROLE.AXIS_TITLE)
  b.clip(BOX.PLOT, true)
  if (side === 'bottom') {
    const cap = capHeight(b.text, FACE.REGULAR) * TEXT_SIZE
    b.label(title, FACE.REGULAR, TEXT_SIZE, BOX.BOTTOM, 0.5, 1, 0, -TITLE_LINE + cap, INK.SCALE, 0.5)
  } else {
    // Turned by -pi / 2 the glyphs stand to the left of the baseline: an ascent in, the run's whole
    // line box lies inside LEFT.
    b.label(title, FACE.REGULAR, TEXT_SIZE, BOX.LEFT, 0, 0.5, ascent(b.text, FACE.REGULAR) * TEXT_SIZE, 0, INK.SCALE, 0.5, CHANNEL.TURN_UP)
  }
  b.plain()
  b.end()
}

/** Length of an axis title, content px: layout.leftTitle for a turned one. */
export function titleRun(text: Typesetter, title: string): number {
  return title === '' ? 0 : text.measure(title, FACE.REGULAR) * TEXT_SIZE
}

// ---------------------------------------------------------------------------------------------
// Time: one scale and one resolution for every timeline
// ---------------------------------------------------------------------------------------------

/** The scale of time on a timeline: DATA's and X_AXIS's x. */
export const TIME_SCALE = 0

/** Ticks per ms of a time scale whose marks reach `extent` ms past its base. */
export function timeTicks(extent: number): number {
  return ticksPerUnitFor(extent, TIME_TICKS_PER_MS)
}

/** Declares the time scale from `base` at `ticksPerUnit` (timeTicks), showing lo to hi. */
export function declareTime(b: SceneBuilder, base: number, ticksPerUnit: number, lo: number, hi: number): void {
  b.scale(TIME_SCALE, base, ticksPerUnit, lo, hi - lo || 1)
}

/** The bottom time axis over lo to hi; `joins` tick a covered axis where time is left out. */
export function timeAxis(lo: number, hi: number, title: string, joins?: Float64Array, format: TickFormat = 'number'): AxisSpec {
  return { side: 'bottom', format, lo, hi, scale: TIME_SCALE, title, joins }
}

/** The default window of a value scale: the extent, growing upward on a left axis. Pass to b.scale. */
export function scaleWindow(spec: AxisSpec): { origin: number; length: number } {
  const lo = spec.mirror ? -spec.hi : spec.lo
  return spec.side === 'left' ? { origin: spec.hi, length: lo - spec.hi } : { origin: lo, length: spec.hi - lo }
}
