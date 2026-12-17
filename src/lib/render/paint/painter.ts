// The software painter: a scene painted into a Float32 raster by the coverage formulas of
// coverage.ts, mark by mark, source over in premultiplied encoded sRGB. It is also the reference
// implementation of the fields (grid, image, span rows, bands), written plainly so the shader can
// be checked against it. Runs in Node and in a browser alike.
import { levelOffset, levelSize } from '../build/pyramid'
import {
  GRID_POOL_FROM, GRID_POOL_TO, GRID_TAPS, IMAGE_TAPS, SHADOW_REACH, SPAN_EXACT_SEGMENTS, SPAN_STACK_FROM, SPAN_STACK_TO,
  bandPiece, clipCoverage, cov1, discCoverage, glyphCoverage, glyphExtent, imageAdjust, lineCoverage, poolLevel,
  rectStrokeCoverage, ringCoverage, roundRectCoverage, shadowCoverage, smoothstep, softClipCoverage, triangleCoverage,
  turnVector,
} from '../coverage'
import type { Font } from '../font'
import {
  FADE_STRIDE, channelValue, markPoints, timedAlpha, timedProgress, windowTicks, type PlotPlacement,
} from '../placement'
import type { Paint, Raster, ToRgba8 } from '../render'
import {
  BANDS_LINES, BANDS_PALETTE_BASE, BANDS_POINTS, BANDS_XS, BANDS_YS, BOX_STRIDE, FIELD_BANDS, FIELD_FLAGS, FIELD_GRID,
  FIELD_KIND, FIELD_SPANS, FIELD_STRIDE, GRID_COLS, GRID_POOL, GRID_PYRAMID, GRID_RAMP, GRID_ROWS, GRID_SMOOTH,
  GRID_VALUES, HEAD, MARK, MARK_F_STRIDE, MARK_GROW, MARK_I_STRIDE, MARK_ROUND_CAPS, MARK_SOFT_CLIP, MARK_TIMED, NONE8,
  O1X, O1Y, P0, P1, P2, P3, PLACE_CHANNELS, U1X, U1Y, RAMP_ABOVE, RAMP_BELOW, RAMP_CLAMP, RAMP_COUNT, RAMP_FIRST, RAMP_FLAGS,
  RAMP_MISSING, RAMP_STEPPED, RAMP_STRIDE, SPAN_PART_STRIDE, SPAN_ROW_STRIDE, SPAN_VALUE_ENTRY, SPAN_WEIGHT_STEPS,
  SPANS_CUM, SPANS_CUM_STEP, SPANS_META, SPANS_PALETTE_BASE, SPANS_ROWS, SPANS_SLOT_LISTS, SPANS_STARTS,
  SPANS_STYLE_BITS, SPANS_STYLE_COUNT, SPANS_STYLES, SPANS_VALUES, STYLE, T0, T1, X0, X1, headBox, headClip, headFlags,
  headKind, styleFade, stylePalette, styleTurn, type Scene, type SceneBlock,
} from '../scene'

/** A channel's value; with no clock every fade stands at its target. */
export function channelAt(placement: PlotPlacement, channel: number, clock: number | undefined): number {
  if (channel === NONE8) return 1
  if (clock === undefined && channel >= PLACE_CHANNELS) return placement.fades[(channel - PLACE_CHANNELS) * FADE_STRIDE + 1]
  return channelValue(placement, channel, clock ?? 0)
}

/** Placement opacity times the mark's fade channel times its timed alpha; the palette alpha is not in it. */
export function markOpacity(scene: Scene, placement: PlotPlacement, m: number, clock: number | undefined): number {
  const i = m * MARK_I_STRIDE
  const head = scene.markI[i + HEAD]
  let alpha = placement.opacity * channelAt(placement, styleFade(scene.markI[i + STYLE]), clock)
  if (headFlags(head) & MARK_TIMED) alpha *= timedAlpha(scene.markI[i + T0], scene.markI[i + T1], placement.time, placement.trail)
  return alpha
}

/** Whether a mark draws through the palette entry it names (fields and images do not). */
export function usesPalette(kind: number): boolean {
  return kind !== MARK.FIELD && kind !== MARK.IMAGE
}

/**
 * A mark's turn as the cosine and sine of its angle (turnVector of coverage.ts) and its alignment
 * factor, into out[0..2]: 1, 0 and 1 without a turn channel.
 */
export function markTurn(scene: Scene, placement: PlotPlacement, m: number, clock: number | undefined, out: Float64Array): void {
  const turn = styleTurn(scene.markI[m * MARK_I_STRIDE + STYLE])
  turnVector(turn === NONE8 ? 0 : channelAt(placement, turn, clock), out, 0)
  out[2] = turn === NONE8 ? 1 : channelAt(placement, turn + 1, clock)
}

/** A ramp's colour for a value, premultiplied, into out[0..3]. */
export type RampColor = (value: number, out: Float64Array) => void

/**
 * A ramp ready to colour values: its stops, domain and ends are read once, then each value is
 * worked out by the same steps in the same order. The domain is the placement's, the stops are the
 * placement's palette (scene.ts, RAMP). Make one per field drawn, not one per value.
 */
export function rampFor(scene: Scene, placement: PlotPlacement, ramp: number): RampColor {
  const R = scene.ramps
  const r = ramp * RAMP_STRIDE
  const first = R[r + RAMP_FIRST]
  const count = R[r + RAMP_COUNT]
  const missing = R[r + RAMP_MISSING]
  const below = R[r + RAMP_BELOW] === RAMP_CLAMP ? first : R[r + RAMP_BELOW]
  const above = R[r + RAMP_ABOVE] === RAMP_CLAMP ? first + count - 1 : R[r + RAMP_ABOVE]
  const stepped = (R[r + RAMP_FLAGS] & RAMP_STEPPED) !== 0
  const lo = placement.ramps[ramp * 2]
  const hi = placement.ramps[ramp * 2 + 1]
  const P = placement.palette
  return (value, out) => {
    let index = -1
    let t = 0
    if (Number.isNaN(value)) {
      index = missing
      if (index === RAMP_CLAMP) {
        out[0] = out[1] = out[2] = out[3] = 0
        return
      }
    } else {
      t = hi === lo ? (value < lo ? -1 : value > hi ? 2 : 0) : (value - lo) / (hi - lo)
      if (t < 0) index = below
      else if (t > 1) index = above
      else if (stepped) index = first + Math.min(Math.floor(t * count), count - 1)
    }
    if (index >= 0) {
      const a = P[index * 4 + 3]
      out[0] = P[index * 4] * a
      out[1] = P[index * 4 + 1] * a
      out[2] = P[index * 4 + 2] * a
      out[3] = a
      return
    }
    const s = t * (count - 1)
    const k = Math.min(Math.floor(s), count - 2)
    const f = s - k
    const p = (first + k) * 4
    const q = p + 4
    const a = P[p + 3] + (P[q + 3] - P[p + 3]) * f
    out[0] = (P[p] + (P[q] - P[p]) * f) * a
    out[1] = (P[p + 1] + (P[q + 1] - P[p + 1]) * f) * a
    out[2] = (P[p + 2] + (P[q + 2] - P[p + 2]) * f) * a
    out[3] = a
  }
}

function u32Block(scene: Scene, index: number): Uint32Array {
  const block: SceneBlock | undefined = scene.blocks[index]
  if (!(block instanceof Uint32Array)) throw new RangeError(`block ${index} is not a Uint32 block`)
  return block
}

function f32Block(scene: Scene, index: number): Float32Array {
  const block: SceneBlock | undefined = scene.blocks[index]
  if (!(block instanceof Float32Array)) throw new RangeError(`block ${index} is not a Float32 block`)
  return block
}

/**
 * A disc's radius, start radius and stroke after its size channel (scene.ts, DISC), and its
 * radius at the placement's time (MARK_GROW), into out[0..1] as radius and stroke, in content pixels.
 */
export function discSize(scene: Scene, placement: PlotPlacement, m: number, clock: number | undefined, out: Float64Array): void {
  const f = m * MARK_F_STRIDE
  const i = m * MARK_I_STRIDE
  const F = scene.markF
  const size = channelAt(placement, styleTurn(scene.markI[i + STYLE]), clock)
  let radius = F[f + P0]
  const flags = headFlags(scene.markI[i + HEAD])
  if ((flags & MARK_TIMED) && (flags & MARK_GROW)) {
    const start = F[f + P2]
    radius = start + (radius - start) * Math.sqrt(timedProgress(scene.markI[i + T0], scene.markI[i + T1], placement.time))
  }
  out[0] = radius * size
  out[1] = F[f + P1] * size
}

const extentScratch = new Float64Array(3)

/**
 * The extent a soft clip measures for mark `m` (coverage.ts, softClipCoverage), into out[0..3] as
 * x0, y0, x1, y1 in device pixels; `points` are the mark's points (markPoints).
 */
export function softExtent(scene: Scene, placement: PlotPlacement, m: number, clock: number | undefined, points: Float64Array, out: Float64Array): void {
  const f = m * MARK_F_STRIDE
  const F = scene.markF
  const cs = placement.contentScale
  const ax = points[0], ay = points[1], bx = points[2], by = points[3]
  let x0 = Math.min(ax, bx), y0 = Math.min(ay, by), x1 = Math.max(ax, bx), y1 = Math.max(ay, by)
  const kind = headKind(scene.markI[m * MARK_I_STRIDE + HEAD])
  if (kind === MARK.GLYPH) {
    markTurn(scene, placement, m, clock, extentScratch)
    const along = F[f + O1Y] * extentScratch[2]
    glyphExtent(ax, ay, extentScratch[0], extentScratch[1], F[f + P2] + along, F[f + P3] + along, F[f + U1X], F[f + U1Y], cs, out, 0)
    return
  }
  if (kind === MARK.DISC) {
    discSize(scene, placement, m, clock, extentScratch)
    const r = Math.max(extentScratch[0], 0) * cs
    x0 = ax - r; x1 = ax + r; y0 = ay - r; y1 = ay + r
  } else if (kind === MARK.LINE) {
    const half = 0.5 * F[f + P0] * cs
    x0 -= half; y0 -= half; x1 += half; y1 += half
  }
  out[0] = x0
  out[1] = y0
  out[2] = x1
  out[3] = y1
}

/** A clip box in device pixels, and for a soft clip the extent of the mark it clips. */
interface Clip {
  x0: number
  y0: number
  x1: number
  y1: number
  soft: boolean
  scale: number
  e: Float64Array
}

function clipAt(c: Clip, px: number, py: number): number {
  const e = c.e
  return c.soft ? softClipCoverage(c.x0, c.y0, c.x1, c.y1, e[0], e[1], e[2], e[3], c.scale, px, py) : clipCoverage(c.x0, c.y0, c.x1, c.y1, px, py)
}

/** The painter's working state for one call: scratch arrays reused across marks. */
class Painter {
  readonly points = new Float64Array(4)
  readonly turn = new Float64Array(3)
  readonly color = new Float64Array(4)
  readonly mix = new Float64Array(4)
  readonly window = new Float64Array(3)
  readonly box = new Int32Array(4)
  readonly cellsX = new Int32Array(GRID_TAPS + 4)
  readonly weightsX = new Float64Array(GRID_TAPS + 4)
  readonly cellsY = new Int32Array(GRID_TAPS + 4)
  readonly weightsY = new Float64Array(GRID_TAPS + 4)
  readonly size = new Float64Array(2)
  sums = new Float64Array(64)
  clip: Clip = { x0: 0, y0: 0, x1: 0, y1: 0, soft: false, scale: 1, e: new Float64Array(4) }
  hasClip = false

  constructor(
    readonly scene: Scene,
    readonly placement: PlotPlacement,
    readonly font: Font,
    readonly target: Raster,
    readonly clock: number | undefined,
  ) {}

  /** Pixel bounds [x0, x1) x [y0, y1) of an extent, cut to the raster and the clip box. Integers for loop bounds only. */
  bounds(ex0: number, ey0: number, ex1: number, ey1: number, out: Int32Array): boolean {
    let a0 = ex0, b0 = ey0, a1 = ex1, b1 = ey1
    if (this.hasClip) {
      a0 = Math.max(a0, this.clip.x0 - 1)
      b0 = Math.max(b0, this.clip.y0 - 1)
      a1 = Math.min(a1, this.clip.x1 + 1)
      b1 = Math.min(b1, this.clip.y1 + 1)
    }
    if (!(a1 > a0 && b1 > b0)) return false
    out[0] = Math.max(Math.floor(a0), 0)
    out[1] = Math.max(Math.floor(b0), 0)
    out[2] = Math.min(Math.ceil(a1), this.target.width)
    out[3] = Math.min(Math.ceil(b1), this.target.height)
    return out[2] > out[0] && out[3] > out[1]
  }

  blend(index: number, r: number, g: number, b: number, a: number): void {
    const d = this.target.data
    const k = 1 - a
    d[index] = r + d[index] * k
    d[index + 1] = g + d[index + 1] * k
    d[index + 2] = b + d[index + 2] * k
    d[index + 3] = a + d[index + 3] * k
  }

  /** Paints one colour (premultiplied, alpha included) through a coverage function over an extent. */
  fill(ex0: number, ey0: number, ex1: number, ey1: number, r: number, g: number, b: number, a: number, coverage: (px: number, py: number) => number): void {
    const box = this.box
    if (!this.bounds(ex0 - 1, ey0 - 1, ex1 + 1, ey1 + 1, box)) return
    const width = this.target.width
    for (let y = box[1]; y < box[3]; y++) {
      const py = y + 0.5
      for (let x = box[0]; x < box[2]; x++) {
        const px = x + 0.5
        let c = coverage(px, py)
        if (c <= 0) continue
        if (this.hasClip) c *= clipAt(this.clip, px, py)
        if (c <= 0) continue
        this.blend((y * width + x) * 4, r * c, g * c, b * c, a * c)
      }
    }
  }

  setClip(m: number, useClip: boolean): void {
    const head = this.scene.markI[m * MARK_I_STRIDE + HEAD]
    const c = headClip(head)
    this.hasClip = useClip && c !== NONE8
    if (!this.hasClip) return
    const B = this.placement.boxes
    const x = this.placement.x + B[c * BOX_STRIDE]
    const y = this.placement.y + B[c * BOX_STRIDE + 1]
    this.clip.x0 = x
    this.clip.y0 = y
    this.clip.x1 = x + B[c * BOX_STRIDE + 2]
    this.clip.y1 = y + B[c * BOX_STRIDE + 3]
    this.clip.soft = (headFlags(head) & MARK_SOFT_CLIP) !== 0
    this.clip.scale = this.placement.contentScale
  }


  mark(m: number, useClip: boolean): void {
    const { scene, placement } = this
    const i = m * MARK_I_STRIDE
    const f = m * MARK_F_STRIDE
    const head = scene.markI[i + HEAD]
    const kind = headKind(head)
    let alpha = markOpacity(scene, placement, m, this.clock)
    const pal = stylePalette(scene.markI[i + STYLE])
    const P = placement.palette
    if (usesPalette(kind)) alpha *= P[pal * 4 + 3]
    if (!(alpha > 0)) return
    const pts = this.points
    markPoints(scene, placement, m, pts)
    if (!(Number.isFinite(pts[0]) && Number.isFinite(pts[1]))) return
    if (kind !== MARK.GLYPH && kind !== MARK.DISC && !(Number.isFinite(pts[2]) && Number.isFinite(pts[3]))) return
    this.setClip(m, useClip)
    const F = scene.markF
    const cs = placement.contentScale
    const flags = headFlags(head)
    const r = P[pal * 4] * alpha, g = P[pal * 4 + 1] * alpha, b = P[pal * 4 + 2] * alpha
    const ax = pts[0], ay = pts[1], bx = pts[2], by = pts[3]
    const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by)
    if (this.hasClip && this.clip.soft) softExtent(scene, placement, m, this.clock, pts, this.clip.e)
    switch (kind) {
      case MARK.RECT: {
        const radius = F[f + P0] * cs
        const stroke = F[f + P1] * cs
        if (stroke > 0) this.fill(x0, y0, x1, y1, r, g, b, alpha, (px, py) => rectStrokeCoverage(x0, y0, x1, y1, radius, stroke, px, py))
        else this.fill(x0, y0, x1, y1, r, g, b, alpha, (px, py) => roundRectCoverage(x0, y0, x1, y1, radius, px, py))
        return
      }
      case MARK.DISC: {
        discSize(scene, placement, m, this.clock, this.size)
        const radius = this.size[0] * cs
        if (!(radius > 0)) return
        const stroke = this.size[1] * cs
        if (stroke > 0) this.fill(ax - radius, ay - radius, ax + radius, ay + radius, r, g, b, alpha, (px, py) => ringCoverage(ax, ay, radius, stroke, px, py))
        else this.fill(ax - radius, ay - radius, ax + radius, ay + radius, r, g, b, alpha, (px, py) => discCoverage(ax, ay, radius, px, py))
        return
      }
      case MARK.LINE: {
        const width = F[f + P0] * cs
        const dash = F[f + P1] * cs
        const gap = F[f + P2] * cs
        const round = (flags & MARK_ROUND_CAPS) !== 0
        const half = 0.5 * width
        this.fill(x0 - half, y0 - half, x1 + half, y1 + half, r, g, b, alpha, (px, py) => lineCoverage(ax, ay, bx, by, width, dash, gap, round, px, py))
        return
      }
      case MARK.TRIANGLE: {
        const direction = F[f + P0]
        this.fill(x0, y0, x1, y1, r, g, b, alpha, (px, py) => triangleCoverage(x0, y0, x1, y1, direction, px, py))
        return
      }
      case MARK.SHADOW: {
        const sigma = F[f + P0] * cs
        const reach = SHADOW_REACH * Math.max(sigma, 0.01)
        this.fill(x0 - reach, y0 - reach, x1 + reach, y1 + reach, r, g, b, alpha, (px, py) => shadowCoverage(x0, y0, x1, y1, sigma, px, py))
        return
      }
      case MARK.GLYPH:
        this.glyph(m, r, g, b, alpha)
        return
      case MARK.FIELD: {
        const field = F[f + P0]
        const kindOf = scene.fields[field * FIELD_STRIDE + FIELD_KIND]
        if (kindOf === FIELD_GRID) this.grid(field, x0, y0, x1, y1, alpha)
        else if (kindOf === FIELD_SPANS) this.spans(m, field, F[f + P1], alpha)
        else if (kindOf === FIELD_BANDS) this.bands(field, F[f + P1], F[f + P2], x0, y0, x1, y1, alpha)
        return
      }
      case MARK.IMAGE:
        this.image(F[f + P0], x0, y0, x1, y1, alpha, F[f + P1], F[f + P2], pal)
        return
    }
  }

  glyph(m: number, r: number, g: number, b: number, alpha: number): void {
    const { scene, placement, font } = this
    const f = m * MARK_F_STRIDE
    const F = scene.markF
    const glyph = F[f + P0]
    const cs = placement.contentScale
    const s = F[f + P1] * cs
    if (!(s > 0)) return
    const bb = glyph * 4
    const gx0 = font.bbox[bb], gy0 = font.bbox[bb + 1], gx1 = font.bbox[bb + 2], gy1 = font.bbox[bb + 3]
    if (!(gx1 > gx0 && gy1 > gy0)) return
    markTurn(scene, placement, m, this.clock, this.turn)
    const cos = this.turn[0], sin = this.turn[1]
    const shift = (F[f + O1X] + F[f + O1Y] * this.turn[2]) * cs
    const ax = this.points[0], ay = this.points[1]
    // The glyph box in local pixels (y down), turned onto the screen for the loop bounds.
    const lx0 = shift + gx0 * s, lx1 = shift + gx1 * s, ly0 = -gy1 * s, ly1 = -gy0 * s
    let ex0 = Infinity, ey0 = Infinity, ex1 = -Infinity, ey1 = -Infinity
    for (let c = 0; c < 4; c++) {
      const lx = c & 1 ? lx1 : lx0
      const ly = c & 2 ? ly1 : ly0
      const sx = ax + lx * cos - ly * sin
      const sy = ay + lx * sin + ly * cos
      ex0 = Math.min(ex0, sx); ex1 = Math.max(ex1, sx); ey0 = Math.min(ey0, sy); ey1 = Math.max(ey1, sy)
    }
    const h = 1 / s
    this.fill(ex0, ey0, ex1, ey1, r, g, b, alpha, (px, py) => {
      const dx = px - ax, dy = py - ay
      const localX = dx * cos + dy * sin
      const localY = -dx * sin + dy * cos
      return glyphCoverage(font, glyph, (localX - shift) / s, -localY / s, h)
    })
  }

  /** Cells under a pixel's footprint on one axis of a hard grid, with weights in cell units. Returns the count. */
  footprint(p: number, start: number, size: number, n: number, cells: Int32Array, weights: Float64Array): number {
    const a = Math.min(Math.max((p - 0.5 - start) / size, 0), n)
    const b = Math.min(Math.max((p + 0.5 - start) / size, 0), n)
    if (!(b > a)) return 0
    let count = 0
    if (b - a <= GRID_TAPS - 1) {
      const last = Math.min(Math.ceil(b), n)
      for (let c = Math.floor(a); c < last; c++) {
        const w = Math.min(b, c + 1) - Math.max(a, c)
        if (w <= 0) continue
        cells[count] = c
        weights[count] = w
        count++
      }
      return count
    }
    const step = (b - a) / GRID_TAPS
    for (let t = 0; t < GRID_TAPS; t++) {
      cells[t] = Math.min(Math.floor(a + (t + 0.5) * step), n - 1)
      weights[t] = step
    }
    return GRID_TAPS
  }

  grid(field: number, x0: number, y0: number, x1: number, y1: number, alpha: number): void {
    const { scene, placement } = this
    const w = field * FIELD_STRIDE
    const values = f32Block(scene, scene.fields[w + GRID_VALUES])
    const cols = scene.fields[w + GRID_COLS]
    const rows = scene.fields[w + GRID_ROWS]
    const ramp = scene.fields[w + GRID_RAMP]
    const flags = scene.fields[w + FIELD_FLAGS]
    const smooth = (flags & GRID_SMOOTH) !== 0
    const pool = flags === GRID_POOL
    const pyramid = pool && cols * rows > 1 ? f32Block(scene, scene.fields[w + GRID_PYRAMID]) : values
    const cw = (x1 - x0) / cols, ch = (y1 - y0) / rows
    if (!(cw > 0 && ch > 0)) return
    const box = this.box
    if (!this.bounds(x0 - 1, y0 - 1, x1 + 1, y1 + 1, box)) return
    const width = this.target.width
    const color = this.color
    const mix = this.mix
    // The ramp's colour of the last value read, kept: a smooth field repeats values (its empty
    // stretches most), and the same value gives the same colour.
    const rampColor = rampFor(scene, placement, ramp)
    let lastValue = Number.NaN
    let lastFilled = false
    const colorOf = (value: number): void => {
      if (lastFilled && value === lastValue) return
      rampColor(value, color)
      lastValue = value
      lastFilled = !Number.isNaN(value)
    }
    // A smooth field's taps by column and by row, as a bilinear read takes them: the cell, its neighbour
    // and the fraction. A tap's u is the column's alone and its v the row's, so each is worked out
    // once, not once per pixel; the sums below are the bilinear interpolation, term by term.
    const T = GRID_TAPS
    const span = box[2] - box[0]
    const tc0 = smooth ? new Int32Array(span * T) : null
    const tc1 = smooth ? new Int32Array(span * T) : null
    const tfu = smooth ? new Float64Array(span * T) : null
    const tr0 = new Int32Array(T), tr1 = new Int32Array(T), tfv = new Float64Array(T)
    if (tc0 && tc1 && tfu) {
      for (let x = box[0]; x < box[2]; x++) {
        const px = x + 0.5
        const fx0 = Math.max(px - 0.5, x0), fx1 = Math.min(px + 0.5, x1)
        for (let tx = 0; tx < T; tx++) {
          const u = (fx0 + (tx + 0.5) * (fx1 - fx0) / T - x0) / cw - 0.5
          const cu = Math.min(Math.max(u, 0), cols - 1)
          const c0 = Math.floor(cu)
          const at = (x - box[0]) * T + tx
          tc0[at] = c0
          tc1[at] = Math.min(c0 + 1, cols - 1)
          tfu[at] = cu - c0
        }
      }
    }
    for (let y = box[1]; y < box[3]; y++) {
      const py = y + 0.5
      const ny = smooth ? 0 : this.footprint(py, y0, ch, rows, this.cellsY, this.weightsY)
      if (smooth) {
        const fy0 = Math.max(py - 0.5, y0), fy1 = Math.min(py + 0.5, y1)
        for (let ty = 0; ty < T; ty++) {
          const v = (fy0 + (ty + 0.5) * (fy1 - fy0) / T - y0) / ch - 0.5
          const cv = Math.min(Math.max(v, 0), rows - 1)
          const r0 = Math.floor(cv)
          tr0[ty] = r0
          tr1[ty] = Math.min(r0 + 1, rows - 1)
          tfv[ty] = cv - r0
        }
      }
      const ay = Math.min(Math.max((py - 0.5 - y0) / ch, 0), rows)
      const by = Math.min(Math.max((py + 0.5 - y0) / ch, 0), rows)
      for (let x = box[0]; x < box[2]; x++) {
        const px = x + 0.5
        mix.fill(0)
        if (smooth) {
          const fx0 = Math.max(px - 0.5, x0), fx1 = Math.min(px + 0.5, x1)
          const fy0 = Math.max(py - 0.5, y0), fy1 = Math.min(py + 0.5, y1)
          if (!(fx1 > fx0 && fy1 > fy0)) continue
          const area = (fx1 - fx0) * (fy1 - fy0)
          const per = area / (GRID_TAPS * GRID_TAPS)
          const col = (x - box[0]) * T
          for (let ty = 0; ty < T; ty++) {
            const fv = tfv[ty]
            const row0 = tr0[ty] * cols, row1 = tr1[ty] * cols
            for (let tx = 0; tx < T; tx++) {
              const fu = tfu![col + tx], c0 = tc0![col + tx], c1 = tc1![col + tx]
              let sum = 0
              // A neighbour with no weight is left out, so a missing value one cell away does not spread.
              if ((1 - fu) * (1 - fv) > 0) sum += values[row0 + c0] * (1 - fu) * (1 - fv)
              if (fu * (1 - fv) > 0) sum += values[row0 + c1] * fu * (1 - fv)
              if ((1 - fu) * fv > 0) sum += values[row1 + c0] * (1 - fu) * fv
              if (fu * fv > 0) sum += values[row1 + c1] * fu * fv
              colorOf(sum)
              for (let k = 0; k < 4; k++) mix[k] += color[k] * per
            }
          }
        } else {
          const ax = Math.min(Math.max((px - 0.5 - x0) / cw, 0), cols)
          const bx = Math.min(Math.max((px + 0.5 - x0) / cw, 0), cols)
          if (!(bx > ax && by > ay)) continue
          const d = Math.max(bx - ax, by - ay)
          const pooled = pool ? smoothstep(GRID_POOL_FROM, GRID_POOL_TO, d) : 0
          if (pooled < 1) {
            const nx = this.footprint(px, x0, cw, cols, this.cellsX, this.weightsX)
            for (let iy = 0; iy < ny; iy++) {
              const wy = this.weightsY[iy] * ch * (1 - pooled)
              const rowAt = this.cellsY[iy] * cols
              for (let ix = 0; ix < nx; ix++) {
                const weight = this.weightsX[ix] * cw * wy
                rampColor(values[rowAt + this.cellsX[ix]], color)
                for (let k = 0; k < 4; k++) mix[k] += color[k] * weight
              }
            }
          }
          if (pooled > 0) {
            rampColor(poolMax(values, pyramid, cols, rows, ax, bx, ay, by, poolLevel(d)), color)
            const weight = (bx - ax) * cw * (by - ay) * ch * pooled
            for (let k = 0; k < 4; k++) mix[k] += color[k] * weight
          }
        }
        let c = alpha
        if (this.hasClip) c *= clipAt(this.clip, px, py)
        if (!(c > 0) || !(mix[3] > 0)) continue
        this.blend((y * width + x) * 4, mix[0] * c, mix[1] * c, mix[2] * c, mix[3] * c)
      }
    }
  }

  image(slot: number, x0: number, y0: number, x1: number, y1: number, alpha: number, desaturate: number, dim: number, dimColor: number): void {
    const pixels = this.placement.images[slot]
    if (!pixels) return
    const iw = pixels.width, ih = pixels.height
    const tw = (x1 - x0) / iw, th = (y1 - y0) / ih
    if (!(tw > 0 && th > 0)) return
    const box = this.box
    if (!this.bounds(x0 - 1, y0 - 1, x1 + 1, y1 + 1, box)) return
    const width = this.target.width
    const data = pixels.data
    const mix = this.mix
    const P = this.placement.palette
    const adjust = desaturate !== 0 || dim !== 0
    for (let y = box[1]; y < box[3]; y++) {
      const py = y + 0.5
      const fy0 = Math.max(py - 0.5, y0), fy1 = Math.min(py + 0.5, y1)
      if (!(fy1 > fy0)) continue
      for (let x = box[0]; x < box[2]; x++) {
        const px = x + 0.5
        const fx0 = Math.max(px - 0.5, x0), fx1 = Math.min(px + 0.5, x1)
        if (!(fx1 > fx0)) continue
        const per = (fx1 - fx0) * (fy1 - fy0) / (IMAGE_TAPS * IMAGE_TAPS)
        mix.fill(0)
        for (let ty = 0; ty < IMAGE_TAPS; ty++) {
          const v = Math.min(Math.max((fy0 + (ty + 0.5) * (fy1 - fy0) / IMAGE_TAPS - y0) / th - 0.5, 0), ih - 1)
          const r0 = Math.floor(v), r1 = Math.min(r0 + 1, ih - 1), fv = v - r0
          for (let tx = 0; tx < IMAGE_TAPS; tx++) {
            const u = Math.min(Math.max((fx0 + (tx + 0.5) * (fx1 - fx0) / IMAGE_TAPS - x0) / tw - 0.5, 0), iw - 1)
            const c0 = Math.floor(u), c1 = Math.min(c0 + 1, iw - 1), fu = u - c0
            const w00 = (1 - fu) * (1 - fv), w10 = fu * (1 - fv), w01 = (1 - fu) * fv, w11 = fu * fv
            const t00 = (r0 * iw + c0) * 4, t10 = (r0 * iw + c1) * 4, t01 = (r1 * iw + c0) * 4, t11 = (r1 * iw + c1) * 4
            const a00 = data[t00 + 3] / 255, a10 = data[t10 + 3] / 255, a01 = data[t01 + 3] / 255, a11 = data[t11 + 3] / 255
            for (let k = 0; k < 3; k++) {
              mix[k] += per / 255 * (data[t00 + k] * a00 * w00 + data[t10 + k] * a10 * w10 + data[t01 + k] * a01 * w01 + data[t11 + k] * a11 * w11)
            }
            mix[3] += per * (a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11)
          }
        }
        if (adjust) imageAdjust(mix, desaturate, dim, P[dimColor * 4], P[dimColor * 4 + 1], P[dimColor * 4 + 2])
        let c = alpha
        if (this.hasClip) c *= clipAt(this.clip, px, py)
        if (!(c > 0) || !(mix[3] > 0)) continue
        this.blend((y * width + x) * 4, mix[0] * c, mix[1] * c, mix[2] * c, mix[3] * c)
      }
    }
  }

  bands(field: number, firstLayer: number, layerCount: number, x0: number, y0: number, x1: number, y1: number, alpha: number): void {
    const { scene, placement } = this
    const w = field * FIELD_STRIDE
    const W = scene.fields
    const xs = f32Block(scene, W[w + BANDS_XS])
    const ys = f32Block(scene, W[w + BANDS_YS])
    const n = W[w + BANDS_POINTS]
    const base = W[w + BANDS_PALETTE_BASE]
    const last = Math.min(firstLayer + layerCount, W[w + BANDS_LINES] - 1)
    const RW = x1 - x0, H = y1 - y0
    if (!(RW > 0 && H > 0) || !(last > firstLayer)) return
    const box = this.box
    if (!this.bounds(x0 - 1, y0 - 1, x1 + 1, y1 + 1, box)) return
    const width = this.target.width
    const P = placement.palette
    for (let x = box[0]; x < box[2]; x++) {
      const px = x + 0.5
      const uA = (Math.max(px - 0.5, x0) - x0) / RW
      const uB = (Math.min(px + 0.5, x1) - x0) / RW
      if (!(uB > uA)) continue
      const i0 = bandSegment(xs, n, uA)
      for (let y = box[1]; y < box[3]; y++) {
        const py = y + 0.5
        let r = 0, g = 0, b = 0, a = 0
        for (let layer = firstLayer; layer < last; layer++) {
          let cover = 0
          for (let i = i0; i < n - 1 && xs[i] < uB; i++) {
            const xa = Math.max(xs[i], uA), xb = Math.min(xs[i + 1], uB)
            if (!(xb > xa)) continue
            const span = xs[i + 1] - xs[i]
            const ta = (xa - xs[i]) / span, tb = (xb - xs[i]) / span
            const la = layer * n + i, lb = (layer + 1) * n + i
            const a0 = y0 + (ys[la] + (ys[la + 1] - ys[la]) * ta) * H
            const a1 = y0 + (ys[la] + (ys[la + 1] - ys[la]) * tb) * H
            const b0 = y0 + (ys[lb] + (ys[lb + 1] - ys[lb]) * ta) * H
            const b1 = y0 + (ys[lb] + (ys[lb + 1] - ys[lb]) * tb) * H
            cover += bandPiece((xb - xa) * RW, a0, a1, b0, b1, py)
          }
          if (!(cover > 0)) continue
          const q = (base + layer) * 4
          const pa = P[q + 3] * cover
          r += P[q] * pa; g += P[q + 1] * pa; b += P[q + 2] * pa; a += pa
        }
        let c = alpha
        if (this.hasClip) c *= clipAt(this.clip, px, py)
        if (!(c > 0) || !(a > 0)) continue
        this.blend((y * width + x) * 4, r * c, g * c, b * c, a * c)
      }
    }
  }

  spans(m: number, field: number, row: number, alpha: number): void {
    const { scene, placement } = this
    const span = openSpans(scene, field)
    const reader = new SpanRow(span, row)
    if (reader.count === 0) return
    const i = m * MARK_I_STRIDE
    const tx0 = scene.markI[i + X0], tx1 = scene.markI[i + X1]
    const pts = this.points
    const ax = pts[0], bx = pts[2]
    const rx0 = Math.min(ax, bx), rx1 = Math.max(ax, bx)
    const ry0 = Math.min(pts[1], pts[3]), ry1 = Math.max(pts[1], pts[3])
    const H = ry1 - ry0
    if (!(rx1 > rx0 && H > 0 && tx1 > tx0)) return
    const time = spanTime(scene, placement, headBox(scene.markI[i + HEAD]), tx0, tx1, ax, bx, this.window)
    const box = this.box
    if (!this.bounds(rx0 - 1, ry0 - 1, rx1 + 1, ry1 + 1, box)) return
    const width = this.target.width
    const palette = placement.palette
    const base = span.base
    const slotCount = reader.slotCount
    if (this.sums.length < Math.max(slotCount, 3)) this.sums = new Float64Array(Math.max(slotCount, 3))
    const sums = this.sums
    const color = this.color
    const rampColor = span.values ? rampFor(scene, placement, base) : null
    for (let x = box[0]; x < box[2]; x++) {
      const px = x + 0.5
      const fx = cov1(rx0, rx1, px)
      if (!(fx > 0)) continue
      const ta = time(px - 0.5), tb = time(px + 0.5)
      const tA = Math.max(Math.min(ta, tb), tx0)
      const tB = Math.min(Math.max(ta, tb), tx1)
      const total = tB - tA
      if (!(total > 0)) continue
      const jB = reader.lastAtOrBefore(tB)
      if (jB < 0) continue
      const jA = Math.max(reader.lastAtOrBefore(tA), 0)
      if (span.values) {
        // A track: the time-weighted mean through the ramp, missing time in the missing colour.
        reader.dwell(jA, jB, tA, tB, sums)
        const V = sums[0], F = sums[1], M = sums[2] - sums[1]
        let r = 0, g = 0, b = 0, a = 0
        if (F > 0) {
          rampColor!(V / F, color)
          r += color[0] * F; g += color[1] * F; b += color[2] * F; a += color[3] * F
        }
        if (M > 0) {
          rampColor!(Number.NaN, color)
          r += color[0] * M; g += color[1] * M; b += color[2] * M; a += color[3] * M
        }
        for (let y = box[1]; y < box[3]; y++) {
          const py = y + 0.5
          let c = alpha * fx * cov1(ry0, ry1, py) / total
          if (this.hasClip) c *= clipAt(this.clip, px, py)
          if (!(c > 0) || !(a > 0)) continue
          this.blend((y * width + x) * 4, r * c, g * c, b * c, a * c)
        }
        continue
      }
      const n = reader.pos(tB) - reader.pos(tA)
      const mixW = smoothstep(SPAN_STACK_FROM, SPAN_STACK_TO, n)
      if (mixW > 0) reader.dwell(jA, jB, tA, tB, sums)
      for (let y = box[1]; y < box[3]; y++) {
        const py = y + 0.5
        let r = 0, g = 0, b = 0, a = 0
        if (mixW < 1) {
          const k = 1 - mixW
          for (let j = jA; j <= jB; j++) {
            const S = reader.start(j), D = reader.duration(j)
            const o = Math.max(Math.min(S + D, tB) - Math.max(S, tA), 0)
            if (!(o > 0)) continue
            const style = reader.style(j)
            const first = span.styles[style * 2], parts = span.styles[style * 2 + 1]
            const share = o / total * k
            for (let p = 0; p < parts; p++) {
              const at = span.partBase + (first + p) * SPAN_PART_STRIDE
              const c = cov1(ry0 + span.styles[at + 1] * H, ry0 + span.styles[at + 2] * H, py) * share
              if (!(c > 0)) continue
              const q = (base + span.styles[at]) * 4
              const pa = palette[q + 3]
              r += palette[q] * pa * c; g += palette[q + 1] * pa * c; b += palette[q + 2] * pa * c; a += pa * c
            }
          }
        }
        if (mixW > 0) {
          let stacked = 0
          for (let k = 0; k < slotCount; k++) {
            const share = sums[k] / SPAN_WEIGHT_STEPS / total
            if (!(share > 0)) continue
            const c = cov1(ry0 + stacked * H, ry0 + (stacked + share) * H, py) * mixW
            stacked += share
            if (!(c > 0)) continue
            const q = (base + reader.slot(k)) * 4
            const pa = palette[q + 3]
            r += palette[q] * pa * c; g += palette[q + 1] * pa * c; b += palette[q + 2] * pa * c; a += pa * c
          }
        }
        let c = alpha * fx
        if (this.hasClip) c *= clipAt(this.clip, px, py)
        if (!(c > 0) || !(a > 0)) continue
        this.blend((y * width + x) * 4, r * c, g * c, b * c, a * c)
      }
    }
  }
}

/** The largest value of the level-k cells over the footprint [ax, bx] x [ay, by] (cell units of level 0); NaN only when all are (coverage.ts, GRID_POOL). */
export function poolMax(values: Float32Array, pyramid: Float32Array, cols: number, rows: number, ax: number, bx: number, ay: number, by: number, k: number): number {
  const scale = 2 ** k
  const c = k === 0 ? cols : levelSize(cols, k)
  const r = k === 0 ? rows : levelSize(rows, k)
  const data = k === 0 ? values : pyramid
  const at = k === 0 ? 0 : levelOffset(cols, rows, k)
  const i0 = Math.min(Math.floor(ax / scale), c - 1), i1 = Math.min(Math.ceil(bx / scale), c)
  const j0 = Math.min(Math.floor(ay / scale), r - 1), j1 = Math.min(Math.ceil(by / scale), r)
  let best = Number.NaN
  for (let j = j0; j < j1; j++) {
    for (let i = i0; i < i1; i++) {
      const v = data[at + j * c + i]
      if (v > best || best !== best) best = v
    }
  }
  return best
}

/** Index of the band segment [xs[i], xs[i + 1]] that holds u, or the first one past it: the last point at or before u, at least 0. */
export function bandSegment(xs: Float32Array, n: number, u: number): number {
  let lo = 0, hi = n - 1, found = 0
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    if (xs[mid] <= u) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return found
}

/** The arrays of a span field, read from the scene's blocks. */
export interface OpenSpans {
  /** A value field (SPANS_VALUES): `cum` is valueCum, the ramp is `base`. */
  values: boolean
  starts: Uint32Array
  meta: Uint32Array
  cum: Uint32Array
  valueCum: Float32Array
  rows: Uint32Array
  slotLists: Uint32Array
  /** The looks of a slot field, the values of a value field. */
  styles: Float32Array
  /** Index in `styles` where the parts begin (after look count x 2 floats). */
  partBase: number
  styleBits: number
  cumStep: number
  /** Palette base of a slot field, ramp of a value field. */
  base: number
}

const EMPTY_U32 = new Uint32Array(0)
const EMPTY_F32 = new Float32Array(0)

export function openSpans(scene: Scene, field: number): OpenSpans {
  const w = field * FIELD_STRIDE
  const W = scene.fields
  const values = (W[w + FIELD_FLAGS] & SPANS_VALUES) !== 0
  return {
    values,
    starts: u32Block(scene, W[w + SPANS_STARTS]),
    meta: u32Block(scene, W[w + SPANS_META]),
    cum: values ? EMPTY_U32 : u32Block(scene, W[w + SPANS_CUM]),
    valueCum: values ? f32Block(scene, W[w + SPANS_CUM]) : EMPTY_F32,
    rows: u32Block(scene, W[w + SPANS_ROWS]),
    slotLists: values ? EMPTY_U32 : u32Block(scene, W[w + SPANS_SLOT_LISTS]),
    styles: f32Block(scene, W[w + SPANS_STYLES]),
    partBase: values ? 0 : W[w + SPANS_STYLE_COUNT] * 2,
    styleBits: values ? 0 : W[w + SPANS_STYLE_BITS],
    cumStep: W[w + SPANS_CUM_STEP],
    base: W[w + SPANS_PALETTE_BASE],
  }
}

/**
 * Time in ticks at device x for a span row: through the window on a scaled x axis (the origin's
 * whole ticks and fraction kept apart until here), else linear over the mark's own rect.
 */
export function spanTime(scene: Scene, placement: PlotPlacement, box: number, tx0: number, tx1: number, ax: number, bx: number, window: Float64Array): (x: number) => number {
  const s = scene.boxes[box * BOX_STRIDE]
  if (s !== NONE8) {
    windowTicks(scene, placement, s, window)
    const whole = window[0], frac = window[1], length = window[2]
    const left = placement.x + placement.boxes[box * BOX_STRIDE]
    const boxWidth = placement.boxes[box * BOX_STRIDE + 2]
    return (x) => whole + (frac + (x - left) / boxWidth * length)
  }
  const span = tx1 - tx0
  return (x) => tx0 + (x - ax) / (bx - ax) * span
}

const U32_RANGE = 4294967296

/**
 * One row of a span field: segment lookup and the exact sums. For a slot field the sums are per
 * local slot of the row (duration times weight); for a value field they are value times duration
 * over finite segments, finite duration and whole duration.
 */
export class SpanRow {
  readonly first: number
  readonly count: number
  readonly cumFirst: number
  readonly listFirst: number
  readonly slotCount: number
  /** Global slot to local slot, for the slots of this row. */
  readonly local = new Map<number, number>()

  constructor(readonly span: OpenSpans, row: number) {
    const at = row * SPAN_ROW_STRIDE
    this.first = span.rows[at]
    this.count = span.rows[at + 1]
    this.cumFirst = span.rows[at + 2]
    this.listFirst = span.values ? 0 : span.rows[at + 3]
    this.slotCount = span.values ? 3 : span.rows[at + 4]
    if (!span.values) for (let k = 0; k < this.slotCount; k++) this.local.set(span.slotLists[this.listFirst + k], k)
  }

  /** The global slot of local slot k. */
  slot(k: number): number {
    return this.span.slotLists[this.listFirst + k]
  }
  start(j: number): number {
    return this.span.starts[this.first + j]
  }
  duration(j: number): number {
    return Math.floor(this.span.meta[this.first + j] / 2 ** this.span.styleBits)
  }
  style(j: number): number {
    return this.span.meta[this.first + j] & (2 ** this.span.styleBits - 1)
  }

  /** Index of the last segment that starts at or before t, -1 when none does. */
  lastAtOrBefore(t: number): number {
    let lo = 0, hi = this.count - 1, found = -1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      if (this.start(mid) <= t) {
        found = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    return found
  }

  /** Segments before t, fractional: the index of the last start at or before t plus the way to the next start. */
  pos(t: number): number {
    const j = this.lastAtOrBefore(t)
    if (j < 0) return 0
    const S = this.start(j)
    const next = j + 1 < this.count ? this.start(j + 1) : S + this.duration(j)
    const frac = next > S ? Math.min(Math.max((t - S) / (next - S), 0), 1) : 1
    return j + frac
  }

  /** Adds o ticks of segment j to the sums. */
  add(j: number, o: number, sums: Float64Array): void {
    const span = this.span
    if (span.values) {
      const v = span.styles[this.first + j]
      if (v === v) {
        sums[0] += v * o
        sums[1] += o
      }
      sums[2] += o
      return
    }
    const styles = span.styles
    const style = this.style(j)
    const first = styles[style * 2], parts = styles[style * 2 + 1]
    for (let p = 0; p < parts; p++) {
      const at = span.partBase + (first + p) * SPAN_PART_STRIDE
      sums[this.local.get(styles[at]) ?? 0] += o * styles[at + 3]
    }
  }

  /** Overlap of segment j with [tA, tB], added to the sums. */
  addClipped(j: number, tA: number, tB: number, sums: Float64Array): void {
    const S = this.start(j), D = this.duration(j)
    const o = Math.max(Math.min(S + D, tB) - Math.max(S, tA), 0)
    if (o > 0) this.add(j, o, sums)
  }

  /** Adds the difference of cumulative entries ea and eb (ea < eb) to the sums. */
  addEntries(ea: number, eb: number, sums: Float64Array): void {
    const span = this.span
    if (span.values) {
      const C = span.valueCum
      const lo = this.cumFirst + ea * SPAN_VALUE_ENTRY, hi = this.cumFirst + eb * SPAN_VALUE_ENTRY
      for (let k = 0; k < 3; k++) sums[k] += (C[hi + 2 * k] - C[lo + 2 * k]) + (C[hi + 2 * k + 1] - C[lo + 2 * k + 1])
      return
    }
    const cum = span.cum
    const n = this.slotCount
    const lo = this.cumFirst + ea * n * 2, hi = this.cumFirst + eb * n * 2
    for (let k = 0; k < n; k++) {
      sums[k] += (cum[hi + 2 * k + 1] - cum[lo + 2 * k + 1]) * U32_RANGE + (cum[hi + 2 * k] - cum[lo + 2 * k])
    }
  }

  /**
   * The sums over time in [tA, tB] of segments jA to jB: one by one up to SPAN_EXACT_SEGMENTS,
   * else the two edge segments one by one, the whole segments between up to a cumulative entry
   * one by one and whole blocks from two entries.
   */
  dwell(jA: number, jB: number, tA: number, tB: number, sums: Float64Array): void {
    sums.fill(0, 0, this.slotCount)
    if (jB - jA + 1 <= SPAN_EXACT_SEGMENTS) {
      for (let j = jA; j <= jB; j++) this.addClipped(j, tA, tB, sums)
      return
    }
    this.addClipped(jA, tA, tB, sums)
    this.addClipped(jB, tA, tB, sums)
    // Segments strictly between the edges lie wholly inside [tA, tB].
    const a = jA + 1, b = jB
    const step = this.span.cumStep
    const ea = Math.ceil(a / step), eb = Math.floor(b / step)
    if (ea >= eb) {
      for (let j = a; j < b; j++) this.add(j, this.duration(j), sums)
      return
    }
    for (let j = a; j < ea * step; j++) this.add(j, this.duration(j), sums)
    this.addEntries(ea, eb, sums)
    for (let j = eb * step; j < b; j++) this.add(j, this.duration(j), sums)
  }
}

/** Paints marks [first, end) of a scene; `useClip` false leaves clip boxes to the caller (the SVG serializer). */
export function paintRange(scene: Scene, placement: PlotPlacement, font: Font, target: Raster, clock: number | undefined, first: number, end: number, useClip: boolean): void {
  const painter = new Painter(scene, placement, font, target, clock)
  for (let m = first; m < end; m++) painter.mark(m, useClip)
}

export const paint: Paint = (scene, placement, font, target, clock) => {
  paintRange(scene, placement, font, target, clock, 0, scene.markCount, true)
}

export const toRgba8: ToRgba8 = (raster) => {
  const src = raster.data
  const out = new Uint8Array(raster.width * raster.height * 4)
  for (let i = 0; i < out.length; i += 4) {
    const a = src[i + 3]
    if (!(a > 0)) continue
    out[i] = Math.round(Math.min(Math.max(src[i] / a, 0), 1) * 255)
    out[i + 1] = Math.round(Math.min(Math.max(src[i + 1] / a, 0), 1) * 255)
    out[i + 2] = Math.round(Math.min(Math.max(src[i + 2] / a, 0), 1) * 255)
    out[i + 3] = Math.round(Math.min(a, 1) * 255)
  }
  return out
}
