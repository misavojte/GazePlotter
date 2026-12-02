/**
 * The heat image's colour encoding, canvas-free: one RGBA lookup table maps a
 * map value to colour + alpha (heat or mask), and the legend ramp samples the
 * SAME table, so the key can never disagree with the map.
 */
import { clamp } from '$lib/shared/math'
import { hexToRgb, rgbToHex, sampleRamp, type ColorRamp } from '$lib/color'
import { FIXATION_HEATMAP_LAYOUT as L } from '../const'

/** Alpha share at scale position t: a smoothstep fade-in over the bottom `fadeTop`. */
export function fadeIn(t: number): number {
  const x = clamp(t / L.fadeTop, 0, 1)
  return x * x * (3 - 2 * x)
}

/**
 * Packed little-endian RGBA (ImageData byte order) per scale position 0..1.
 * A continuous scale fades in over its low end. A stepped one is flat at full
 * opacity in every class, its first included: every place at least one
 * fixation reached (within the radius; the map is exactly 0 elsewhere) shows,
 * with a hard edge.
 */
export function heatLut(ramp: ColorRamp, opacity: number, size: number = L.lutSize): Uint32Array {
  const lut = new Uint32Array(size)
  for (let i = 0; i < size; i++) {
    const t = i / (size - 1)
    const { r, g, b } = hexToRgb(sampleRamp(ramp, t))
    const a = Math.round(255 * opacity * (ramp.stepped ? 1 : fadeIn(t)))
    lut[i] = ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
  }
  return lut
}

/** The opacity map's table: the mask colour at `opacity` for 0, clearing linearly to nothing at the top. */
export function maskLut(color: string, opacity: number, size: number = L.lutSize): Uint32Array {
  const lut = new Uint32Array(size)
  const { r, g, b } = hexToRgb(color)
  for (let i = 0; i < size; i++) {
    const a = Math.round(255 * opacity * (1 - i / (size - 1)))
    lut[i] = ((a << 24) | (b << 16) | (g << 8) | r) >>> 0
  }
  return lut
}

// ── Painting. Scratch is reused between paints: playback paints every frame.

/** Per texel along one axis of `n` cells at `factor` texels each: the lower of
 *  the two cell centres it sits between (`lo`) and the upper one's weight
 *  (`w`). Past the outer centres it holds the edge cell. */
function axisTaps(n: number, factor: number, lo: Int32Array, w: Float32Array): void {
  for (let t = 0; t < n * factor; t++) {
    const u = Math.min(n - 1, Math.max(0, (t + 0.5) / factor - 0.5))
    lo[t] = Math.max(0, Math.min(n - 2, Math.floor(u)))
    w[t] = n > 1 ? u - lo[t] : 0
  }
}

let tapsKey = ''
let xLo = new Int32Array(0)
let xW = new Float32Array(0)
let yLo = new Int32Array(0)
let yW = new Float32Array(0)
/** edge[c]: the first texel between cell centres c and c + 1 (span c); edge[spans] = width. */
let edge = new Int32Array(0)
/** A row pair's two grid rows interpolated across, where some square is mixed;
 *  and the reach grid's, where a square straddles the edge of anyone's reach (EDGE). */
let rowA = new Float32Array(0)
let rowB = new Float32Array(0)
let reachA = new Float32Array(0)
let reachB = new Float32Array(0)
/** A row pair's segments of spans: where each ends, and its key (a colour run, PLAIN, MIXED or EDGE). */
let segEnd = new Int32Array(0)
let segKey = new Int32Array(0)
/** The previous pair's mixed spans: where its lower row (this pair's upper) is already across. */
let heldStart = new Int32Array(0)
let heldEnd = new Int32Array(0)
let runLut: Uint32Array | null = null
/** runOf[i]: the first LUT index of the run of equal colours holding i. */
let runOf = new Int32Array(0)
/** Keys of squares whose corners span colours: PLAIN when every corner is in
 *  (0, top), MIXED when every corner is above 0, EDGE when some corner is 0
 *  (the edge of where anyone looked runs through it: placed by `reach`). */
const PLAIN = -2
const MIXED = -3
const EDGE = -4

function prepare(cols: number, rows: number, factor: number, lut: Uint32Array): void {
  const width = cols * factor
  const height = rows * factor
  const spans = Math.max(1, cols - 1)
  const key = `${cols} ${rows} ${factor}`
  if (key !== tapsKey) {
    if (xLo.length < width) {
      xLo = new Int32Array(width)
      xW = new Float32Array(width)
      rowA = new Float32Array(width)
      rowB = new Float32Array(width)
      reachA = new Float32Array(width)
      reachB = new Float32Array(width)
    }
    if (yLo.length < height) {
      yLo = new Int32Array(height)
      yW = new Float32Array(height)
    }
    if (edge.length < spans + 1) {
      edge = new Int32Array(spans + 1)
      segEnd = new Int32Array(spans + 1)
      segKey = new Int32Array(spans + 1)
      heldStart = new Int32Array(spans + 1)
      heldEnd = new Int32Array(spans + 1)
    }
    axisTaps(cols, factor, xLo, xW)
    axisTaps(rows, factor, yLo, yW)
    for (let c = 1, tx = 0; c < spans; c++) {
      while (xLo[tx] < c) tx++
      edge[c] = tx
    }
    edge[0] = 0
    edge[spans] = width
    tapsKey = key
  }
  if (lut !== runLut) {
    if (runOf.length < lut.length) runOf = new Int32Array(lut.length)
    for (let i = 0; i < lut.length; i++) runOf[i] = i > 0 && lut[i] === lut[i - 1] ? runOf[i - 1] : i
    runLut = lut
  }
}

/** Grid row `r` interpolated across into `dst` over texels [s, e). */
function across(values: Float32Array, cols: number, r: number, s: number, e: number, hiCol: number, dst: Float32Array): void {
  const row = r * cols
  for (let tx = s; tx < e; tx++) {
    const i = row + xLo[tx]
    dst[tx] = values[i] + (values[i + hiCol] - values[i]) * xW[tx]
  }
}

/**
 * Paint the grid's values into `out`, `factor` texels per cell on each axis
 * (`out` is cols·factor × rows·factor). Each texel interpolates the values
 * bilinearly between cell centres and only then takes its colour, so a
 * stepped scale's contours stay hard and every texel is a colour of the scale
 * (blending colours instead would put mixed colours along every contour).
 * Factor 1 is one texel per cell, its own value. Values at or above `top` take
 * the top colour, 0 takes `zero` (clear for the heat).
 *
 * Where the map drops to 0 it gives no position for the edge between cells,
 * so in squares with a corner at 0 the texel is painted when the interpolated
 * `reach` (see stampReach) is above 0: the edge of where anyone looked follows
 * the fixations' circles, not the cell centres. `reach` is read nowhere else.
 *
 * Fast path: inside a square between four cell centres the interpolated value
 * stays within its corners' [min, max] and the colour only rises with it, so
 * corners in one run of equal LUT colours paint the whole square that colour
 * (all 0: `zero`; one stepped band: that band). Neighbouring squares of one
 * colour merge into segments; only squares a contour crosses are interpolated
 * texel by texel, and their rows across only there, each grid row once.
 */
export function paintHeat(
  values: Float32Array,
  reach: Float32Array,
  cols: number,
  rows: number,
  factor: number,
  top: number,
  lut: Uint32Array,
  out: Uint32Array,
  zero: number = 0
): void {
  const last = lut.length - 1
  const scale = top > 0 ? last / top : 0
  if (factor === 1) {
    for (let k = 0, n = cols * rows; k < n; k++) {
      const v = values[k]
      out[k] = v > 0 ? lut[v >= top ? last : (v * scale) | 0] : zero
    }
    return
  }
  const width = cols * factor
  const height = rows * factor
  const hiCol = Math.min(1, cols - 1)
  const spans = Math.max(1, cols - 1)
  prepare(cols, rows, factor, lut)
  const runs = runOf
  // A value's colour run; `zero` joins lut[0]'s run when it is that colour.
  const zeroKey = zero === lut[0] ? 0 : -1
  let A = rowA
  let B = rowB
  let held = 0
  let heldRow = -1
  for (let ty = 0, k = 0; ty < height; ) {
    const r0 = yLo[ty]
    const r1 = rows > 1 ? r0 + 1 : r0
    let tyEnd = ty + 1
    while (tyEnd < height && yLo[tyEnd] === r0) tyEnd++
    const a = r0 * cols
    const b = r1 * cols
    // Classify the pair's squares into segments of one key.
    let n = 0
    let cur = 0x7fffffff
    let p0 = values[a]
    let q0 = values[b]
    for (let c = 0; c < spans; c++) {
      const p1 = values[a + c + hiCol]
      const q1 = values[b + c + hiCol]
      let key = zeroKey
      if (p0 !== 0 || q0 !== 0 || p1 !== 0 || q1 !== 0) {
        const lo = Math.min(Math.min(p0, p1), Math.min(q0, q1))
        const hi = Math.max(Math.max(p0, p1), Math.max(q0, q1))
        const kLo = lo > 0 ? runs[lo >= top ? last : (lo * scale) | 0] : zeroKey
        const kHi = hi > 0 ? runs[hi >= top ? last : (hi * scale) | 0] : zeroKey
        key = kLo === kHi ? kLo : lo > 0 ? (hi < top ? PLAIN : MIXED) : EDGE
      }
      if (key !== cur) {
        if (n > 0) segEnd[n - 1] = c
        segKey[n++] = key
        cur = key
      }
      p0 = p1
      q0 = q1
    }
    segEnd[n - 1] = spans
    // The previous pair's lower row is this one's upper: interpolate it only
    // where that pair did not, and the lower row wherever a square is mixed.
    const swap = A
    A = B
    B = swap
    if (heldRow !== r0) held = 0
    for (let i = 0, s = 0, h = 0; i < n; s = segEnd[i++]) {
      if (segKey[i] > PLAIN) continue
      const e = segEnd[i]
      let cursor = s
      while (h < held && heldEnd[h] <= cursor) h++
      while (cursor < e) {
        if (h < held && heldStart[h] <= cursor) {
          cursor = Math.min(e, heldEnd[h])
          if (heldEnd[h] <= cursor) h++
        } else {
          const gap = h < held ? Math.min(e, heldStart[h]) : e
          across(values, cols, r0, edge[cursor], edge[gap], hiCol, A)
          cursor = gap
        }
      }
      if (r1 !== r0) across(values, cols, r1, edge[s], edge[e], hiCol, B)
      if (segKey[i] === EDGE) {
        across(reach, cols, r0, edge[s], edge[e], hiCol, reachA)
        across(reach, cols, r1, edge[s], edge[e], hiCol, reachB)
      }
    }
    held = 0
    for (let i = 0, s = 0; i < n; s = segEnd[i++]) {
      if (segKey[i] <= PLAIN) {
        heldStart[held] = s
        heldEnd[held++] = segEnd[i]
      }
    }
    heldRow = r1
    const lower = r1 !== r0 ? B : A
    if (n === 1 && segKey[0] >= -1) {
      // One colour across the whole pair (typically rows nobody looked at).
      const end = k + (tyEnd - ty) * width
      out.fill(segKey[0] < 0 ? zero : lut[segKey[0]], k, end)
      k = end
      ty = tyEnd
      continue
    }
    for (; ty < tyEnd; ty++, k += width) {
      const wy = yW[ty]
      for (let i = 0, cs = 0; i < n; cs = segEnd[i++]) {
        const s = edge[cs]
        const e = edge[segEnd[i]]
        const key = segKey[i]
        if (key >= -1) {
          const colour = key < 0 ? zero : lut[key]
          if (e - s > 32) out.fill(colour, k + s, k + e)
          else for (let tx = s; tx < e; tx++) out[k + tx] = colour
        } else if (key === PLAIN) {
          // Every corner in (0, top), so every texel is.
          for (let tx = s; tx < e; tx++) {
            const av = A[tx]
            out[k + tx] = lut[((av + (lower[tx] - av) * wy) * scale) | 0]
          }
        } else if (key === MIXED) {
          // Every corner above 0, so every texel is.
          for (let tx = s; tx < e; tx++) {
            const av = A[tx]
            const v = av + (lower[tx] - av) * wy
            out[k + tx] = lut[v >= top ? last : (v * scale) | 0]
          }
        } else {
          for (let tx = s; tx < e; tx++) {
            const ra = reachA[tx]
            if (!(ra + (reachB[tx] - ra) * wy > 0)) {
              out[k + tx] = zero
              continue
            }
            const av = A[tx]
            const v = av + (lower[tx] - av) * wy
            out[k + tx] = lut[v >= top ? last : v > 0 ? (v * scale) | 0 : 0]
          }
        }
      }
    }
  }
}

/**
 * The legend bar as the map shows it on paper: LUT colours composited over
 * white. For a stepped `source` one colour per band, read at the band's
 * middle, so the bar keeps the map's hard edges; otherwise evenly spaced
 * samples (the mask's table has no source).
 */
export function legendRamp(lut: Uint32Array, source?: ColorRamp): ColorRamp {
  const stepped = source?.stepped ?? false
  const count = stepped ? source!.colors.length : L.legendStops
  const colors: string[] = []
  const last = lut.length - 1
  for (let i = 0; i < count; i++) {
    const t = stepped ? (i + 0.5) / count : i / (count - 1)
    const c = lut[Math.round(t * last)]
    const a = (c >>> 24) / 255
    const over = (channel: number) => 255 + (channel - 255) * a
    colors.push(rgbToHex(over(c & 0xff), over((c >>> 8) & 0xff), over((c >>> 16) & 0xff)))
  }
  return { colors, stepped }
}
