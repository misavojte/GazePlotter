// The placement: everything about one plot that may change without a new scene. Where it is, how
// large, its boxes, its channels and fades, the window of every scale, the palette (highlight),
// the ramp domains (colour scale) and the playback time. A frame writes a placement; the backend,
// the painter, the SVG serializer and hit testing read it with the functions below, which are the
// one statement of where a mark is.
//
// Nothing here rounds a position. Lengths are real numbers in device pixels of the target.
//
// Contract file with its reference helpers; no other module re-implements them.
import {
  BOX_LIMIT, BOX_STRIDE, FADE_CHANNELS, HEAD, MARK, MARK_F_STRIDE, MARK_I_STRIDE, MARK_KEEP_INSIDE, MARK_NOW_X0, MARK_NOW_X1,
  NONE8, O0X, O0Y, O1X, O1Y, P2, P3, PLACE_CHANNELS, RAMP_FLAGS, RAMP_HI, RAMP_LO, RAMP_SHARED, RAMP_STRIDE, SCALE_BASE, SCALE_LENGTH,
  SCALE_ORIGIN, SCALE_STRIDE, SCALE_TICKS_PER_UNIT, TIME_TICKS_PER_MS, U0X, U0Y, U1X, U1Y, X0, X1, Y0, Y1, headBox,
  headClip, headFlags, headKind, type Scene,
} from './scene'
import { keepInside } from './coverage'

/** An opacity fade lasts this long. */
export const FADE_MS = 120
/**
 * A new decision's boxes and channels are reached over this long (the board's morph), from what
 * showed before: time changes opacities and this, nothing else.
 */
export const MORPH_MS = 180
/** Per fade channel: value at the start, target, clock time of the start. Settled when from equals to. */
export const FADE_STRIDE = 3
/** decide runs when the plot's size in content pixels crosses a multiple of this, and receives the multiple. */
export const DECIDE_STEP = 8

/** The size decide receives: content pixels stepped down to a multiple of DECIDE_STEP. Only decide sees a stepped number. */
export function steppedSize(contentPixels: number): number {
  return Math.floor(contentPixels / DECIDE_STEP) * DECIDE_STEP
}

const bits = new DataView(new ArrayBuffer(8))

/**
 * The largest of 2^k and 2^k * SQRT2 (k an integer) not above a positive finite number. Exact: found
 * from the bits, with no logarithm, so an exact power of two is its own rung.
 */
export function ladderRung(value: number): number {
  bits.setFloat64(0, value)
  let biased = (bits.getUint16(0) >> 4) & 0x7ff
  let shift = 0
  if (biased === 0) {
    // Subnormal: scale into the normal range first, exactly.
    bits.setFloat64(0, value * 18014398509481984)
    biased = (bits.getUint16(0) >> 4) & 0x7ff
    shift = 54
  }
  // The mantissa in [1, 2): the same bits with the exponent of 1.
  bits.setUint16(0, (bits.getUint16(0) & 0x800f) | 0x3ff0)
  const mantissa = bits.getFloat64(0)
  bits.setFloat64(0, 1)
  bits.setUint16(0, (bits.getUint16(0) & 0x800f) | (biased << 4))
  const power = bits.getFloat64(0)
  const rung = mantissa >= Math.SQRT2 ? power * Math.SQRT2 : power
  return shift === 0 ? rung : rung / 18014398509481984
}

/** An image for the painter and the serializer: RGBA bytes with straight alpha, rows from the top. */
export interface ImagePixels {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

export interface PlotPlacement {
  /** Plot origin on the target in device pixels. The surface computes it in float64 from the camera. */
  x: number
  y: number
  /** Plot size in device pixels. */
  width: number
  height: number
  /** Device pixels per content pixel: content scale times pixel ratio (times the export scale). */
  contentScale: number
  /** Multiplies every mark's alpha. */
  opacity: number
  /** BOX_LIMIT boxes: x, y, width, height in device pixels relative to the plot origin. Written by place. */
  boxes: Float32Array
  /** PLACE_CHANNELS values. Written by place. */
  channels: Float32Array
  /** FADE_CHANNELS x FADE_STRIDE. Written by the surface from the decision's targets. */
  fades: Float32Array
  /** Per scale: origin, length of the window shown, in data units. */
  view: Float64Array
  /** The scene's palette, or the kit's tint of it. */
  palette: Float32Array
  /** Per ramp: lo, hi. */
  ramps: Float32Array
  /** Playback time in milliseconds, or PARKED (NaN): no moment, every timed mark shown whole, no MARK_NOW mark drawn. */
  time: number
  /** How long a timed mark stays after its end, in milliseconds. 0 hides it at once, Infinity keeps it. */
  trail: number
  /** Per image slot of the scene. */
  images: (ImagePixels | null)[]
}

/** Steps of the zoom per doubling of a plot's content size: each is about 1% of the plot. */
const ZOOM_RUNGS = 64

/**
 * The size decide receives on the board for a plot of a size at zoom 1: that size stepped, times the
 * zoom's step. Both sides follow one step, so a zoom never changes the plot's shape under a decision,
 * and a resize steps the side that is drawn alone. Never above the size shown.
 */
export function decideSize(width: number, height: number, zoom: number): { width: number; height: number } {
  const scale = Math.pow(2, Math.floor(Math.log2(zoom / contentScaleAt(zoom)) * ZOOM_RUNGS + 1e-9) / ZOOM_RUNGS)
  return { width: steppedSize(width) * scale, height: steppedSize(height) * scale }
}

/** Content scale of the board at a zoom: content shrinks slower than the tile below zoom 1 and stops at 0.5. */
export function contentScaleAt(zoom: number): number {
  return Math.pow(Math.min(Math.max(zoom, 0.5), 1), 0.26)
}

/** The playback time of a plot that is not playing: NaN, so it is never mistaken for a moment. Test with isParked. */
export const PARKED = Number.NaN

export function isParked(timeMs: number): boolean {
  return Number.isNaN(timeMs)
}

/** A placement for a scene with the scene's own windows, palette and domains, every channel at 1, fades settled at 1, parked. */
export function createPlacement(scene: Scene): PlotPlacement {
  const placement: PlotPlacement = {
    x: 0, y: 0, width: 0, height: 0, contentScale: 1, opacity: 1,
    boxes: new Float32Array(BOX_LIMIT * BOX_STRIDE),
    channels: new Float32Array(PLACE_CHANNELS).fill(1),
    fades: new Float32Array(FADE_CHANNELS * FADE_STRIDE),
    view: new Float64Array(0),
    palette: new Float32Array(0),
    ramps: new Float32Array(0),
    time: PARKED,
    trail: Infinity,
    images: [],
  }
  for (let c = 0; c < FADE_CHANNELS; c++) {
    placement.fades[c * FADE_STRIDE] = 1
    placement.fades[c * FADE_STRIDE + 1] = 1
  }
  adoptScene(placement, scene)
  return placement
}

/** Takes the windows, palette, domains and image slots of a new scene; boxes, channels, fades and time stay. */
export function adoptScene(placement: PlotPlacement, scene: Scene): void {
  const scaleCount = scene.scales.length / SCALE_STRIDE
  const view = new Float64Array(scaleCount * 2)
  for (let s = 0; s < scaleCount; s++) {
    view[s * 2] = scene.scales[s * SCALE_STRIDE + SCALE_ORIGIN]
    view[s * 2 + 1] = scene.scales[s * SCALE_STRIDE + SCALE_LENGTH]
  }
  placement.view = view
  placement.palette = scene.palette.slice()
  const rampCount = scene.ramps.length / RAMP_STRIDE
  const ramps = new Float32Array(rampCount * 2)
  for (let r = 0; r < rampCount; r++) {
    ramps[r * 2] = scene.ramps[r * RAMP_STRIDE + RAMP_LO]
    ramps[r * 2 + 1] = scene.ramps[r * RAMP_STRIDE + RAMP_HI]
  }
  placement.ramps = ramps
  const slots = scene.images.length / 2
  while (placement.images.length < slots) placement.images.push(null)
  placement.images.length = slots
}

/**
 * The placement an overlay scene is drawn with: the plot's frame, boxes, channels, fades, windows,
 * time and images, and the overlay's own palette and ramp domains. The kit's tint belongs to the
 * main scene; a RAMP_SHARED ramp of the overlay takes the live domain of the main scene's ramp with
 * its index (the driver's colour scale), every other keeps its own.
 */
export function overlayPlacement(placement: PlotPlacement, overlay: Scene): PlotPlacement {
  const rampCount = overlay.ramps.length / RAMP_STRIDE
  const ramps = new Float32Array(rampCount * 2)
  for (let r = 0; r < rampCount; r++) {
    const shared = (overlay.ramps[r * RAMP_STRIDE + RAMP_FLAGS] & RAMP_SHARED) !== 0 && r * 2 + 1 < placement.ramps.length
    ramps[r * 2] = shared ? placement.ramps[r * 2] : overlay.ramps[r * RAMP_STRIDE + RAMP_LO]
    ramps[r * 2 + 1] = shared ? placement.ramps[r * 2 + 1] : overlay.ramps[r * RAMP_STRIDE + RAMP_HI]
  }
  return { ...placement, palette: overlay.palette, ramps }
}

// ---------------------------------------------------------------------------------------------
// Fades: a value is a function of (from, to, start, clock). Nothing is advanced per frame, so a
// fade needs no frame after its end and the clock sleeps then.
// ---------------------------------------------------------------------------------------------

/** Value of fade channel `c` (0 to FADE_CHANNELS - 1) at a clock time in milliseconds. */
export function fadeValue(fades: Float32Array, c: number, clock: number): number {
  const from = fades[c * FADE_STRIDE]
  const to = fades[c * FADE_STRIDE + 1]
  if (from === to) return to
  const t = Math.min(Math.max((clock - fades[c * FADE_STRIDE + 2]) / FADE_MS, 0), 1)
  return from + (to - from) * t
}

/** Points a fade at a new target from wherever it is now. Returns whether anything changed. */
export function setFadeTarget(fades: Float32Array, c: number, target: number, clock: number): boolean {
  if (fades[c * FADE_STRIDE + 1] === target) return false
  fades[c * FADE_STRIDE] = fadeValue(fades, c, clock)
  fades[c * FADE_STRIDE + 1] = target
  fades[c * FADE_STRIDE + 2] = clock
  return true
}

/** Ends every fade at its target (a still, a first frame, reduced motion). */
export function settleFades(fades: Float32Array): void {
  for (let c = 0; c < FADE_CHANNELS; c++) fades[c * FADE_STRIDE] = fades[c * FADE_STRIDE + 1]
}

/** Marks as settled the fades that have ended by `clock`, and returns whether one is still running. */
export function fadesRunning(fades: Float32Array, clock: number): boolean {
  let running = false
  for (let c = 0; c < FADE_CHANNELS; c++) {
    if (fades[c * FADE_STRIDE] === fades[c * FADE_STRIDE + 1]) continue
    if (clock - fades[c * FADE_STRIDE + 2] >= FADE_MS) fades[c * FADE_STRIDE] = fades[c * FADE_STRIDE + 1]
    else running = true
  }
  return running
}

/** Value of a mark's channel (0 to CHANNEL_COUNT - 1, or NONE8 which reads 1). */
export function channelValue(placement: PlotPlacement, channel: number, clock: number): number {
  if (channel === NONE8) return 1
  return channel < PLACE_CHANNELS ? placement.channels[channel] : fadeValue(placement.fades, channel - PLACE_CHANNELS, clock)
}

// ---------------------------------------------------------------------------------------------
// Playback: a timed mark's opacity and growth are functions of the placement's time.
// ---------------------------------------------------------------------------------------------

/**
 * Opacity of a timed mark: 0 before its start, 1 until its end, then falling to 0 over the trail;
 * 1 while parked. `t0` and `t1` are the mark's ticks; time and trail are the placement's
 * milliseconds. The mark's start is subtracted as integers before the difference becomes a float.
 */
export function timedAlpha(t0: number, t1: number, timeMs: number, trailMs: number): number {
  if (isParked(timeMs)) return 1
  const now = timeMs * TIME_TICKS_PER_MS
  const whole = Math.floor(now)
  const sinceStart = ((whole - t0) | 0) + (now - whole)
  if (sinceStart < 0) return 0
  const sinceEnd = ((whole - t1) | 0) + (now - whole)
  if (sinceEnd <= 0) return 1
  if (trailMs <= 0) return 0
  return 1 - Math.min(sinceEnd / (trailMs * TIME_TICKS_PER_MS), 1)
}

/** Progress of a timed mark from its start to its end, 0 to 1; 1 while parked. A MARK_GROW disc has radius P2 + (P0 - P2) * sqrt(progress). */
export function timedProgress(t0: number, t1: number, timeMs: number): number {
  if (isParked(timeMs)) return 1
  const now = timeMs * TIME_TICKS_PER_MS
  const whole = Math.floor(now)
  const sinceStart = ((whole - t0) | 0) + (now - whole)
  const span = (t1 - t0) | 0
  return span > 0 ? Math.min(Math.max(sinceStart / span, 0), 1) : sinceStart >= 0 ? 1 : 0
}

// ---------------------------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------------------------

/**
 * The window of scale `s` in ticks, split so a shader can subtract in integers: out[0] the whole
 * ticks of the origin (may be negative or past 2^32; take it modulo 2^32 for a u32), out[1] the
 * remaining fraction in 0 to 1, out[2] the length in ticks.
 */
export function windowTicks(scene: Scene, placement: PlotPlacement, s: number, out: Float64Array): void {
  const ticksPerUnit = scene.scales[s * SCALE_STRIDE + SCALE_TICKS_PER_UNIT]
  const origin = (placement.view[s * 2] - scene.scales[s * SCALE_STRIDE + SCALE_BASE]) * ticksPerUnit
  const whole = Math.floor(origin)
  out[0] = whole
  out[1] = origin - whole
  out[2] = placement.view[s * 2 + 1] * ticksPerUnit
}

/** The tick of a data value on scale `s`: what the builder stores. */
export function tickOf(scene: Scene, s: number, value: number): number {
  return Math.round((value - scene.scales[s * SCALE_STRIDE + SCALE_BASE]) * scene.scales[s * SCALE_STRIDE + SCALE_TICKS_PER_UNIT]) >>> 0
}

/**
 * Unit position of a mark coordinate on an axis (0 x, 1 y) of a box: the stored unit value on an
 * unscaled axis; on a scaled one, the tick minus the window origin as integers, then the fraction,
 * over the window length. A backend does the same subtraction in 32-bit integers.
 */
export function axisUnit(scene: Scene, placement: PlotPlacement, box: number, axis: 0 | 1, unit: number, tick: number): number {
  const s = scene.boxes[box * BOX_STRIDE + axis]
  if (s === NONE8) return unit
  const ticksPerUnit = scene.scales[s * SCALE_STRIDE + SCALE_TICKS_PER_UNIT]
  const origin = (placement.view[s * 2] - scene.scales[s * SCALE_STRIDE + SCALE_BASE]) * ticksPerUnit
  const whole = Math.floor(origin)
  const delta = (tick - whole) | 0
  return (delta - (origin - whole)) / (placement.view[s * 2 + 1] * ticksPerUnit)
}

/**
 * Unit position on the x axis of `box` of the playback time plus `offset` ticks (a stored tick read
 * as a signed 32-bit number): a MARK_NOW point. The time becomes ticks of the box's x scale and
 * the window origin is subtracted in float64 before anything is rounded. NaN while parked or
 * without an x scale.
 */
export function nowUnit(scene: Scene, placement: PlotPlacement, box: number, offset: number): number {
  const s = scene.boxes[box * BOX_STRIDE]
  if (s === NONE8 || isParked(placement.time)) return Number.NaN
  const ticksPerUnit = scene.scales[s * SCALE_STRIDE + SCALE_TICKS_PER_UNIT]
  const relative = (placement.time - placement.view[s * 2]) * ticksPerUnit
  return (relative + (offset | 0)) / (placement.view[s * 2 + 1] * ticksPerUnit)
}

/**
 * The two points of mark `m` on the target in device pixels: out[0], out[1] the first point,
 * out[2], out[3] the second.
 *
 *   point = plot origin + box origin + unit * box size + offset * content scale
 *
 * where a MARK_NOW point's x unit is nowUnit. For a GLYPH the first point is the anchor of its
 * run, moved by keepInside on each axis under MARK_KEEP_INSIDE; O1X and O1Y are not a point
 * (scene.ts).
 */
export function markPoints(scene: Scene, placement: PlotPlacement, m: number, out: Float64Array): void {
  const f = m * MARK_F_STRIDE
  const i = m * MARK_I_STRIDE
  const box = headBox(scene.markI[i + HEAD])
  const b = box * BOX_STRIDE
  const bx = placement.x + placement.boxes[b]
  const by = placement.y + placement.boxes[b + 1]
  const bw = placement.boxes[b + 2]
  const bh = placement.boxes[b + 3]
  const cs = placement.contentScale
  const F = scene.markF
  const I = scene.markI
  const flags = headFlags(I[i + HEAD])
  const u0 = flags & MARK_NOW_X0 ? nowUnit(scene, placement, box, I[i + X0]) : axisUnit(scene, placement, box, 0, F[f + U0X], I[i + X0])
  const u1 = flags & MARK_NOW_X1 ? nowUnit(scene, placement, box, I[i + X1]) : axisUnit(scene, placement, box, 0, F[f + U1X], I[i + X1])
  out[0] = bx + u0 * bw + F[f + O0X] * cs
  out[1] = by + axisUnit(scene, placement, box, 1, F[f + U0Y], I[i + Y0]) * bh + F[f + O0Y] * cs
  out[2] = bx + u1 * bw + F[f + O1X] * cs
  out[3] = by + axisUnit(scene, placement, box, 1, F[f + U1Y], I[i + Y1]) * bh + F[f + O1Y] * cs
  const clip = headClip(I[i + HEAD])
  if (flags & MARK_KEEP_INSIDE && headKind(I[i + HEAD]) === MARK.GLYPH && clip !== NONE8) {
    // The run's line box about its anchor (scene.ts, GLYPH; no turn channel, so k is 1).
    const c = clip * BOX_STRIDE
    const cx = placement.x + placement.boxes[c]
    const cy = placement.y + placement.boxes[c + 1]
    out[0] += keepInside(out[0], cx, cx + placement.boxes[c + 2], (F[f + P2] + F[f + O1Y]) * cs, (F[f + P3] + F[f + O1Y]) * cs)
    out[1] += keepInside(out[1], cy, cy + placement.boxes[c + 3], F[f + U1X] * cs, F[f + U1Y] * cs)
  }
}

/** Unit position inside a box of a point given in device pixels relative to the plot origin (hit testing). */
export function unitAt(placement: PlotPlacement, box: number, axis: 0 | 1, position: number): number {
  const b = box * BOX_STRIDE
  return (position - placement.boxes[b + axis]) / placement.boxes[b + 2 + axis]
}

/** The data value under a point on a scaled axis of a box; the unit position on an unscaled one. */
export function dataAt(scene: Scene, placement: PlotPlacement, box: number, axis: 0 | 1, position: number): number {
  const unit = unitAt(placement, box, axis, position)
  const s = scene.boxes[box * BOX_STRIDE + axis]
  return s === NONE8 ? unit : placement.view[s * 2] + unit * placement.view[s * 2 + 1]
}
