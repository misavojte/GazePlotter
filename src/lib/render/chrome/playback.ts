// Playback: the clock a plot plays by, and the control that drives it. The control is a kit of its
// own on the board, in the strip under the sheet of a plot that plays (GRID_ITEM_FOOT_HEIGHT board
// px, the tile's footprint holds it), never on the sheet: the plot is only the plot, and an export
// of it has no control. The plot's driver registers both and owns the clock.
//
// The strip is the sheet's width: a play or pause glyph at its left edge, one thin rail, a note
// where the plot cannot play as asked, and the time at its right edge. Its line stands in the strip's middle. Zoomed out, the strip shrinks faster
// than the content scale; where it no longer holds the line, the control fades out by the title's
// rule (tile.ts): it never reaches a neighbour.
//
// The rail is the time the plot covers: one span, or every occurrence of an event laid end to end,
// with a tick at each join. Positions on the rail are covered time; the clock keeps recording time.
//
// What stays while time runs (the rail, the hit regions) is in the main scene. What follows the time
// (the glyph, the played part, the thumb, the time's text) is the overlay, from the driver's state.
import { formatPlaybackTime } from '$lib/shared/format'
import type { DecideFrame, Decision, HitProbe, PlotKit } from '../kit'
import { isParked, unitAt, type PlotPlacement } from '../placement'
import { BOX_STRIDE, FADE_CHANNELS, PLACE_CHANNELS, ROLE, type SceneBuilder } from '../scene'
import { regionAt, type PlotHit, type TooltipRow } from './hover'
import { FACE, INK, TEXT_SIZE, capHeight, emitChromeColors } from './tokens'

/** The driver's playback state. Times in recording ms. */
export interface PlaybackState {
  /** The clock's time; null when parked, which shows everything. */
  readonly time: number | null
  readonly playing: boolean
  /** How much of the past stays drawn, ms; 0 for all of it. */
  readonly trail: number
}

/** A plot that does not play: no moment, everything shown. */
export const PARKED_PLAYBACK: PlaybackState = { time: null, playing: false, trail: 0 }

/** Covered time from the rail's start to recording time t: the gaps between spans left out. */
export function railCovered(rail: ArrayLike<number>, t: number): number {
  let covered = 0
  for (let i = 0; i + 1 < rail.length; i += 2) {
    if (t <= rail[i]) break
    covered += Math.min(t, rail[i + 1]) - rail[i]
  }
  return covered
}

/** The recording time at covered time c: railCovered's inverse, a span's start on a join. */
export function railTime(rail: ArrayLike<number>, c: number): number {
  let left = Math.max(c, 0)
  for (let i = 0; i + 1 < rail.length; i += 2) {
    const length = rail[i + 1] - rail[i]
    if (left <= length || i + 2 >= rail.length) return rail[i] + Math.min(left, length)
    left -= length
  }
  return 0
}

/** The rail's first start and last end, recording ms. */
const railStart = (rail: ArrayLike<number>): number => (rail.length >= 2 ? rail[0] : 0)
const railEnd = (rail: ArrayLike<number>): number => (rail.length >= 2 ? rail[rail.length - 1] : 0)

/** The time drawn up to: the clock's time, the rail's end when parked (everything shows). */
export function clockTime(rail: ArrayLike<number>, state: PlaybackState): number {
  return state.time ?? railEnd(rail)
}

/** How much of the past a kit draws, ms: Infinity when parked or when the trail is all of it. The one reading of a PlaybackState every playing kit uses. */
export function clockTrail(state: PlaybackState): number {
  return state.time === null || !(state.trail > 0) ? Infinity : state.trail
}

/** Share of the rail a recording time stands at, 0 to 1. */
function share(rail: ArrayLike<number>, t: number): number {
  const total = railCovered(rail, Infinity)
  return total > 0 ? Math.min(Math.max(railCovered(rail, t) / total, 0), 1) : 0
}

// ---------------------------------------------------------------------------------------------
// The control
// ---------------------------------------------------------------------------------------------

export interface PlaybackInput {
  /** The recording-time spans the rail covers, ms: start, end pairs, ascending, not overlapping. */
  readonly rail: Float64Array
  /** The rail's event, for a join's tooltip ("2nd Task starts"); '' for none. */
  readonly event: string
  /** The clock can run: a medium that opens and a span to play. Off, the glyph is grey and a press does nothing. */
  readonly enabled: boolean
  /** Why the plot plays otherwise than asked (a medium that failed, playback off), said before the time; null for none. */
  readonly note: string | null
}

export interface PlaybackDecision extends Decision {
  /** Width of the widest time the readout shows, and of the note, content px. */
  readonly time: number
  readonly note: number
}

/**
 * Box indices. KEY is the glyph's square at the strip's left edge, its whole height a target; TRACK
 * the rail from after the key to before the note, as tall as the strip (a wide target); NOTE the
 * note before the time, at most NOTE_SHARE of the strip.
 */
export const PLAYBACK_BOX = { STRIP: 0, KEY: 1, TRACK: 2, NOTE: 3 } as const
const NOTE_SHARE = 0.5

/**
 * Hit region ids. Join k (between occurrence k + 1 and k + 2 of the rail, from 0) is JOIN + k and
 * lies over the rail within JOIN_REACH of the join. The trail's start is found from the placement's
 * time and trail (onTrailEdge), as it moves with time.
 */
export const REGION = { PLAY: 1, SCRUB: 2, NOTE: 3, JOIN: 0x30000 } as const
/** Half the width of a join's hit region, content px. */
export const JOIN_REACH = 4

/** The key's side, the gap from it to the rail and from the rail to the time, content px. */
const KEY = 14
const GAP = 10
/** The rail's thickness, the thumb's radius, a join's tick. */
const RAIL = 2
const THUMB = 4.5
const TICK = 6
/** The play triangle's and the pause bars' size inside the key. */
const GLYPH_W = 9
const GLYPH_H = 10
const BAR_W = 2.5
/** The least strip that holds the line, and the least rail, content px: below, the control fades out. */
const LINE = 16
const LEAST_RAIL = 24
/** The fade channel of the whole control. */
const FADE_ALL = 0

/** The control under the pointer: the key, the rail and a moment on it, a join, the trail's start, the note. */
export type PlaybackTarget =
  | { readonly kind: 'play' }
  | { readonly kind: 'scrub'; readonly time: number }
  | { readonly kind: 'join'; readonly join: number; readonly time: number }
  | { readonly kind: 'trail' }
  | { readonly kind: 'note' }

function decidePlayback(input: PlaybackInput, frame: DecideFrame): PlaybackDecision {
  let digit = 0
  for (let d = 0; d <= 9; d++) digit = Math.max(digit, frame.text.measure(String(d), FACE.REGULAR))
  let em = 0
  for (const ch of formatPlaybackTime(railCovered(input.rail, Infinity))) em += ch >= '0' && ch <= '9' ? digit : frame.text.measure(ch, FACE.REGULAR)
  const time = em * TEXT_SIZE
  const note = input.note === null ? 0 : frame.text.measure(input.note, FACE.REGULAR) * TEXT_SIZE
  const fades = new Float32Array(FADE_CHANNELS)
  fades[FADE_ALL] = frame.height >= LINE && frame.width >= KEY + 2 * GAP + LEAST_RAIL + time ? 1 : 0
  return { emitKey: 'control', fades, time, note }
}

function placePlayback(d: PlaybackDecision, width: number, height: number, cs: number, boxes: Float32Array): void {
  boxes[0] = 0
  boxes[1] = 0
  boxes[2] = width
  boxes[3] = height
  const k = PLAYBACK_BOX.KEY * BOX_STRIDE
  boxes[k] = 0
  boxes[k + 1] = 0
  boxes[k + 2] = KEY * cs
  boxes[k + 3] = height
  const x0 = (KEY + GAP) * cs
  const x1 = width - (d.time + GAP) * cs
  const note = d.note > 0 ? Math.min((d.note + GAP) * cs, NOTE_SHARE * width) : 0
  const t = PLAYBACK_BOX.TRACK * BOX_STRIDE
  boxes[t] = x0
  boxes[t + 1] = 0
  boxes[t + 2] = Math.max(x1 - note - x0, 0)
  boxes[t + 3] = height
  const n = PLAYBACK_BOX.NOTE * BOX_STRIDE
  boxes[n] = x1 - note + GAP * cs
  boxes[n + 1] = 0
  boxes[n + 2] = Math.max(note - GAP * cs, 0)
  boxes[n + 3] = height
}

function declareBoxes(b: SceneBuilder): void {
  b.box(PLAYBACK_BOX.STRIP, ROLE.CONTROL)
  b.box(PLAYBACK_BOX.KEY, ROLE.CONTROL)
  b.box(PLAYBACK_BOX.TRACK, ROLE.CONTROL)
  b.box(PLAYBACK_BOX.NOTE, ROLE.ANNOTATION)
}

function emitPlayback(input: PlaybackInput, _d: PlaybackDecision, b: SceneBuilder): void {
  emitChromeColors(b)
  declareBoxes(b)
  b.fade(PLACE_CHANNELS + FADE_ALL)
  if (input.note !== null) {
    const half = (capHeight(b.text, FACE.REGULAR) * TEXT_SIZE) / 2
    b.begin(ROLE.ANNOTATION, REGION.NOTE)
    b.clip(PLAYBACK_BOX.NOTE, true)
    b.label(input.note, FACE.REGULAR, TEXT_SIZE, PLAYBACK_BOX.NOTE, 0, 0.5, 0, half, INK.WARNING_TEXT, 0)
    b.end()
    b.region(ROLE.ANNOTATION, REGION.NOTE, PLAYBACK_BOX.NOTE, 0, 0, 1, 1, 0, 0, 0, 0)
    b.plain()
    b.fade(PLACE_CHANNELS + FADE_ALL)
  }
  const T = PLAYBACK_BOX.TRACK
  b.begin(ROLE.CONTROL, REGION.SCRUB)
  b.rect(T, 0, 0.5, 1, 0.5, 0, -RAIL / 2, 0, RAIL / 2, INK.TRACK, RAIL / 2)
  for (let k = 0; 2 * k + 3 < input.rail.length; k++) {
    const at = share(input.rail, input.rail[2 * k + 2])
    b.rect(T, at, 0.5, at, 0.5, -0.5, -TICK / 2, 0.5, TICK / 2, INK.JOIN)
  }
  b.end()
  b.region(ROLE.CONTROL, REGION.PLAY, PLAYBACK_BOX.KEY, 0, 0, 1, 1, 0, 0, 0, 0)
  b.region(ROLE.CONTROL, REGION.SCRUB, T, 0, 0, 1, 1, 0, 0, 0, 0)
  for (let k = 0; 2 * k + 3 < input.rail.length; k++) {
    const at = share(input.rail, input.rail[2 * k + 2])
    b.region(ROLE.CONTROL, REGION.JOIN + k, T, at, 0, at, 1, -JOIN_REACH, 0, JOIN_REACH, 0)
  }
  b.plain()
}

/**
 * The live part: the glyph (play, or pause while playing), the played part of the rail in the accent
 * and the thumb while a moment shows, the time at the strip's right edge. Parked, the rail is plain
 * and the time reads the rail's length.
 */
function overlayPlayback(input: PlaybackInput, _d: PlaybackDecision, state: PlaybackState, b: SceneBuilder): void {
  emitChromeColors(b)
  declareBoxes(b)
  b.fade(PLACE_CHANNELS + FADE_ALL)
  const K = PLAYBACK_BOX.KEY
  const T = PLAYBACK_BOX.TRACK
  const glyph = input.enabled ? INK.NAME : INK.TRACK
  if (state.playing) {
    b.rect(K, 0, 0.5, 0, 0.5, KEY / 2 - BAR_W * 1.6, -GLYPH_H / 2, KEY / 2 - BAR_W * 0.6, GLYPH_H / 2, glyph, 0.5)
    b.rect(K, 0, 0.5, 0, 0.5, KEY / 2 + BAR_W * 0.6, -GLYPH_H / 2, KEY / 2 + BAR_W * 1.6, GLYPH_H / 2, glyph, 0.5)
  } else {
    // The triangle's weight sits left of its box: one pixel puts it in the middle.
    b.triangle(K, 0, 0.5, 0, 0.5, KEY / 2 - GLYPH_W / 2 + 1, -GLYPH_H / 2, KEY / 2 + GLYPH_W / 2 + 1, GLYPH_H / 2, 0, glyph)
  }
  const shown = clockTime(input.rail, state)
  if (state.time !== null) {
    const now = share(input.rail, shown)
    const trail = clockTrail(state)
    const from = trail < Infinity ? share(input.rail, Math.max(railStart(input.rail), shown - trail)) : 0
    b.rect(T, from, 0.5, now, 0.5, 0, -RAIL / 2, 0, RAIL / 2, INK.ACCENT, RAIL / 2)
    b.disc(T, now, 0.5, 0, 0, THUMB, INK.ACCENT)
  }
  const half = (capHeight(b.text, FACE.REGULAR) * TEXT_SIZE) / 2
  b.label(formatPlaybackTime(railCovered(input.rail, shown)), FACE.REGULAR, TEXT_SIZE, PLAYBACK_BOX.STRIP, 1, 0.5, 0, half, INK.SCALE, 1)
  b.plain()
}

const regionRect = new Float64Array(4)

function hitPlayback(input: PlaybackInput, d: PlaybackDecision, probe: HitProbe): PlotHit<PlaybackTarget> | null {
  if (d.fades[FADE_ALL] === 0) return null
  const { placement, x, y } = probe
  const region = regionAt(probe.scene, placement, x, y, regionRect)
  // Tooltips stand under the strip.
  const under = placement.boxes[3]
  if (region === REGION.NOTE && input.note !== null) return { target: { kind: 'note' }, rows: [{ key: '', value: input.note }], x, y: under }
  if (region === REGION.PLAY) return { target: { kind: 'play' }, rows: [], x, y: under }
  if (onTrailEdge(placement, input.rail, x, y)) {
    return { target: { kind: 'trail' }, rows: [{ key: '', value: 'Drag to set how much of the past stays drawn' }], x, y: under }
  }
  if (region >= REGION.JOIN && region < REGION.JOIN + input.rail.length / 2 - 1) {
    const join = region - REGION.JOIN
    const rows: TooltipRow[] = input.event === '' ? [] : [{ key: '', value: `${ordinal(join + 2)} ${input.event} starts` }]
    return { target: { kind: 'join', join, time: input.rail[2 * join + 2] }, rows, x: (regionRect[0] + regionRect[2]) / 2, y: under }
  }
  if (region === REGION.SCRUB) {
    const time = playbackTimeAt(placement, input.rail, x)
    return { target: { kind: 'scrub', time }, rows: [{ key: '', value: formatPlaybackTime(railCovered(input.rail, time)) }], x, y: under, cursor: { times: [time] } }
  }
  return null
}

/** 2nd, 3rd, 4th, 11th, 21st: an occurrence's ordinal. */
function ordinal(n: number): string {
  const tens = n % 100
  const ones = n % 10
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ones === 1 ? 'st' : ones === 2 ? 'nd' : ones === 3 ? 'rd' : 'th'
  return `${n}${suffix}`
}

export const playbackKit: PlotKit<PlaybackInput, PlaybackDecision, PlotHit<PlaybackTarget>, PlaybackState> = {
  name: 'playback',
  decide: decidePlayback,
  place: placePlayback,
  emit: emitPlayback,
  overlay: overlayPlayback,
  hit: hitPlayback,
}

/** The recording time under a pointer on the rail (device px from the strip's origin), clamped to the rail: what a scrub seeks. */
export function playbackTimeAt(placement: PlotPlacement, rail: ArrayLike<number>, x: number): number {
  const s = Math.min(Math.max(unitAt(placement, PLAYBACK_BOX.TRACK, 0, x), 0), 1)
  return railTime(rail, s * railCovered(rail, Infinity))
}

/**
 * The pointer is on the trail's start (within JOIN_REACH, over the rail): a drag there sets the
 * trail. Only while a moment shows and the trail is not all of the past.
 */
export function onTrailEdge(placement: PlotPlacement, rail: ArrayLike<number>, x: number, y: number): boolean {
  if (isParked(placement.time) || !(placement.trail > 0 && placement.trail < Infinity)) return false
  const from = Math.max(railStart(rail), placement.time - placement.trail)
  if (from <= railStart(rail)) return false
  const o = PLAYBACK_BOX.TRACK * BOX_STRIDE
  const b = placement.boxes
  const at = b[o] + share(rail, from) * b[o + 2]
  return Math.abs(x - at) <= JOIN_REACH * placement.contentScale && y >= b[o + 1] && y <= b[o + 1] + b[o + 3]
}
