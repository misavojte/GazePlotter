// The coverage specification: how much of a mark lies in one pixel. Written once. The WebGL
// shader mirrors these formulas line for line and the software painter calls them, so the screen
// and the export agree and no edge depends on the pixel grid.
//
// A pixel is the unit square centred on (px, py) in device pixels of the target, origin top left,
// so the first pixel has its centre at (0.5, 0.5). Mark geometry comes from markPoints
// (placement.ts) with lengths multiplied by the placement's content scale. Coordinates are real
// numbers; nothing here or in a caller rounds one.
//
// Compositing, the same everywhere: colours are encoded sRGB, premultiplied by alpha, blended in
// that encoding with source over, in mark order, the overlay scene after the main one.
//
//   alpha = palette alpha * placement opacity * channel value * timed alpha * coverage * clip
//   out   = source + destination * (1 - source alpha)
//
// A PNG is quantised at the very end, per component: round(clamp(value / alpha, 0, 1) * 255) for
// colour, round(alpha * 255) for alpha.
//
// Only sqrt, the four operations, abs, min, max and floor are used: the shadow's erf and a turn's
// cosine and sine are fixed polynomials here, not Math.exp, Math.sin or Math.cos, whose results
// ECMAScript leaves to the engine. Each of these operations is exactly rounded, so the painter
// gives the same bytes on every JavaScript engine. The shader evaluates the same formulas in float32.
//
// No formula subtracts two coordinates that may both be far outside the view: a LINE measures
// along it from each end separately, a rounded RECT measures from its nearer edge. A mark with an
// end millions of pixels away (a deep axis zoom) is therefore exact at the ends that are in view,
// also in float32, where a difference of two large numbers would lose every fraction of a pixel.
//
// Contract file with the reference functions.
import { FONT_BANDS, type Font } from './font'

/** Length of the overlap of the interval [a, b] with the pixel centred on c. Exact. */
export function cov1(a: number, b: number, c: number): number {
  return Math.min(Math.max(Math.min(b, c + 0.5) - Math.max(a, c - 0.5), 0), 1)
}

function clamp01(v: number): number {
  return Math.min(Math.max(v, 0), 1)
}

/** RECT with radius 0: the exact area of the pixel inside the rectangle (a box filter). */
export function rectCoverage(x0: number, y0: number, x1: number, y1: number, px: number, py: number): number {
  return cov1(Math.min(x0, x1), Math.max(x0, x1), px) * cov1(Math.min(y0, y1), Math.max(y0, y1), py)
}

/**
 * RECT with a corner radius: one pixel of linear falloff across the edge of the rounded
 * rectangle's signed distance. The radius is capped at half the shorter side. Radius 0 is
 * rectCoverage.
 */
export function roundRectCoverage(x0: number, y0: number, x1: number, y1: number, radius: number, px: number, py: number): number {
  if (radius <= 0) return rectCoverage(x0, y0, x1, y1, px, py)
  const hx = 0.5 * Math.abs(x1 - x0)
  const hy = 0.5 * Math.abs(y1 - y0)
  const r = Math.min(radius, hx, hy)
  // |p - centre| - half size, written as minus the distance to the nearer edge.
  const qx = r - Math.min(px - Math.min(x0, x1), Math.max(x0, x1) - px)
  const qy = r - Math.min(py - Math.min(y0, y1), Math.max(y0, y1) - py)
  const ox = Math.max(qx, 0)
  const oy = Math.max(qy, 0)
  const d = Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - r
  return clamp01(0.5 - d)
}

/** RECT with a stroke: the shape minus the shape inset by the stroke width (radius reduced by it). */
export function rectStrokeCoverage(x0: number, y0: number, x1: number, y1: number, radius: number, stroke: number, px: number, py: number): number {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1)
  const outer = roundRectCoverage(ax, ay, bx, by, radius, px, py)
  if (bx - ax <= 2 * stroke || by - ay <= 2 * stroke) return outer
  return Math.max(outer - roundRectCoverage(ax + stroke, ay + stroke, bx - stroke, by - stroke, Math.max(radius - stroke, 0), px, py), 0)
}

/**
 * DISC: one pixel of linear falloff across a circle, with the summed coverage equal to the disc's
 * area pi r^2 at every radius. A falloff centred on radius q sums to pi (q^2 + 1/12), so it is
 * centred on q = sqrt(r^2 - 1/12). That holds while q is at least half a pixel (r^2 >= 1/3);
 * below, the falloff of q = 0.5 (a cone one pixel wide, summing to pi / 3) is scaled by 3 r^2.
 * The two meet at r^2 = 1/3.
 */
export function discCoverage(cx: number, cy: number, radius: number, px: number, py: number): number {
  if (radius <= 0) return 0
  const dx = px - cx, dy = py - cy
  const d = Math.sqrt(dx * dx + dy * dy)
  const rr = radius * radius
  return rr < 1 / 3 ? clamp01(1 - d) * 3 * rr : clamp01(0.5 + Math.sqrt(rr - 1 / 12) - d)
}

/** DISC with a stroke: the disc minus the disc of the inner radius. */
export function ringCoverage(cx: number, cy: number, radius: number, stroke: number, px: number, py: number): number {
  return Math.max(discCoverage(cx, cy, radius, px, py) - discCoverage(cx, cy, radius - stroke, px, py), 0)
}

/** Length of the "on" part of a dash pattern (dash on, gap off, from 0) inside [a, b]. */
export function dashLength(a: number, b: number, dash: number, gap: number): number {
  const period = dash + gap
  const fa = Math.floor(a / period), fb = Math.floor(b / period)
  return fb * dash + Math.min(b - fb * period, dash) - fa * dash - Math.min(a - fa * period, dash)
}

/**
 * LINE: in the line's own frame, the overlap across the width times the overlap along the length
 * (exact for a horizontal or vertical line, a close estimate at other angles). With a dash, the
 * overlap along counts the dashes only; the pattern starts at the first point. Round caps add, past
 * each end, the same falloff by the distance from the end point.
 *
 * The position along is measured from each end on its own (alongA from the first point, alongB
 * from the second), and the overlap of [along - 0.5, along + 0.5] with [0, length] is
 * min(0.5, alongA) + min(0.5, alongB), which needs neither the length nor a far end exactly. The
 * distance across is taken from the nearer end. The dash phase is the start of the overlap reduced
 * by whole periods, so the dash sum never subtracts two large numbers either; in float32 its error
 * is one unit in the last place of the distance to the first point (8 px at 10^8 px), while the
 * solid coverage stays exact.
 */
export function lineCoverage(ax: number, ay: number, bx: number, by: number, width: number, dash: number, gap: number, roundCaps: boolean, px: number, py: number): number {
  const ex = bx - ax, ey = by - ay
  const length = Math.sqrt(ex * ex + ey * ey)
  const dirX = length > 0 ? ex / length : 1
  const dirY = length > 0 ? ey / length : 0
  const rx = px - ax, ry = py - ay
  const sx = bx - px, sy = by - py
  const alongA = rx * dirX + ry * dirY
  const alongB = sx * dirX + sy * dirY
  const across = alongA <= alongB ? ry * dirX - rx * dirY : sx * dirY - sy * dirX
  const half = 0.5 * width
  if (roundCaps && (alongA < 0 || alongB < 0)) {
    const cx = alongA < 0 ? rx : sx
    const cy = alongA < 0 ? ry : sy
    return cov1(-half, half, Math.sqrt(cx * cx + cy * cy))
  }
  const on = Math.min(0.5, alongA) + Math.min(0.5, alongB)
  if (on <= 0) return 0
  if (dash <= 0) return cov1(-half, half, across) * on
  const period = dash + gap
  const lo = Math.max(alongA - 0.5, 0)
  const phase = lo - Math.floor(lo / period) * period
  return cov1(-half, half, across) * dashLength(phase, phase + on, dash, gap)
}

/**
 * TRIANGLE: isosceles inside the rectangle, apex at the middle of the side it points to
 * (direction 0 right, 1 down, 2 left, 3 up), one pixel of linear falloff across its edges.
 */
export function triangleCoverage(x0: number, y0: number, x1: number, y1: number, direction: number, px: number, py: number): number {
  const ax = Math.min(x0, x1), bx = Math.max(x0, x1), ay = Math.min(y0, y1), by = Math.max(y0, y1)
  // Into the frame of a triangle pointing right: u runs from the base to the apex, v across.
  const horizontal = direction === 0 || direction === 2
  const depth = horizontal ? bx - ax : by - ay
  const halfBase = 0.5 * (horizontal ? by - ay : bx - ax)
  let u = horizontal ? px - ax : py - ay
  if (direction === 2 || direction === 3) u = depth - u
  const v = Math.abs((horizontal ? py - 0.5 * (ay + by) : px - 0.5 * (ax + bx)))
  const slant = Math.sqrt(depth * depth + halfBase * halfBase)
  if (slant <= 0) return 0
  // Distance outside the base, and outside the slanted edge from (0, halfBase) to (depth, 0).
  const d = Math.max(-u, (u * halfBase + (v - halfBase) * depth) / slant)
  return clamp01(0.5 - d)
}

/**
 * The error function to 3e-7 (Abramowitz and Stegun 7.1.28): 1 - 1 / p(|x|)^16 with a polynomial
 * p of degree 6. Only the four operations, so every engine gives the same bits. |x| is held at 6,
 * where erf is 1 to 2e-17, so the power stays finite in float32.
 */
export function erf(x: number): number {
  const a = Math.min(Math.abs(x), 6)
  const p = 1 + a * (0.0705230784 + a * (0.0422820123 + a * (0.0092705272 + a * (0.0001520143 + a * (0.0002765672 + a * 0.0000430638)))))
  const p2 = p * p
  const p4 = p2 * p2
  const p8 = p4 * p4
  const y = 1 - 1 / (p8 * p8)
  return x < 0 ? -y : y
}

/** SHADOW: the rectangle convolved with a Gaussian of the given sigma, at the pixel centre. */
export function shadowCoverage(x0: number, y0: number, x1: number, y1: number, sigma: number, px: number, py: number): number {
  const k = 1 / (Math.max(sigma, 0.01) * Math.SQRT2)
  const sx = erf((px - Math.min(x0, x1)) * k) - erf((px - Math.max(x0, x1)) * k)
  const sy = erf((py - Math.min(y0, y1)) * k) - erf((py - Math.max(y0, y1)) * k)
  return 0.25 * sx * sy
}

/** How far a shadow reaches past its rectangle, in sigmas: the quad a backend draws. */
export const SHADOW_REACH = 3

/** Clip to a box: the area of the pixel inside it, multiplied into the mark's coverage. */
export function clipCoverage(x0: number, y0: number, x1: number, y1: number, px: number, py: number): number {
  return cov1(x0, x1, px) * cov1(y0, y1, py)
}

/** A soft clip fades over at most this many content pixels inside the edge. */
export const SOFT_CLIP = 10

/**
 * One edge of a soft clip. `inside` is the pixel centre's distance inside the edge, `over` how far
 * the mark's extent reaches past it, `reach` SOFT_CLIP times the content scale. The ramp runs from
 * 0 at the edge to 1 at L = min(over, reach) inside it and is averaged over the pixel's footprint;
 * with nothing past the edge (L = 0) it is the area of the pixel inside the edge. Continuous in
 * `over`: a mark that fits is never faded, one that runs over fades out, never cut mid-glyph.
 */
export function softEdge(inside: number, over: number, reach: number): number {
  const L = Math.min(Math.max(over, 0), reach)
  return L < 1e-3 ? clamp01(inside + 0.5) : meanClamp((inside - 0.5) / L, (inside + 0.5) / L)
}

/**
 * Clip of a MARK_SOFT_CLIP mark to the box x0, y0, x1, y1: on each of the four edges softEdge,
 * with `over` measured from the mark's extent ex0, ey0, ex1, ey1 (device pixels). The extent of a
 * glyph is its whole run's line box (scene.ts, GLYPH), turned with the run and bounded on the
 * axes, so every glyph of a run fades by the same rule; of a disc its circle; of a line its two
 * points widened by half its width; of every other mark its rect.
 */
export function softClipCoverage(x0: number, y0: number, x1: number, y1: number, ex0: number, ey0: number, ex1: number, ey1: number, contentScale: number, px: number, py: number): number {
  const reach = SOFT_CLIP * contentScale
  return softEdge(px - x0, x0 - ex0, reach) * softEdge(x1 - px, ex1 - x1, reach) *
    softEdge(py - y0, y0 - ey0, reach) * softEdge(y1 - py, ey1 - y1, reach)
}

const HALF_PI = 1.5707963267948966

/**
 * The cosine and sine of a turn angle in radians, into out[at] and out[at + 1]. The angle is
 * reduced by whole quarter turns, q = floor(theta / (pi / 2) + 0.5), and the rest r, at most an
 * eighth of a turn, goes through the Taylor series to r^16, accurate to about one unit in the
 * last place of a double. Only the four operations and floor, so every engine gives the same bits, and
 * a whole number of quarter turns gives exactly 0 and 1. The shader uses the same steps.
 */
export function turnVector(theta: number, out: Float64Array, at: number): void {
  const q = Math.floor(theta / HALF_PI + 0.5)
  const r = theta - q * HALF_PI
  const r2 = r * r
  const s = r * (1 + r2 * (-1 / 6 + r2 * (1 / 120 + r2 * (-1 / 5040 + r2 * (1 / 362880 + r2 * (-1 / 39916800 + r2 * (1 / 6227020800 + r2 * (-1 / 1307674368000))))))))
  const c = 1 + r2 * (-1 / 2 + r2 * (1 / 24 + r2 * (-1 / 720 + r2 * (1 / 40320 + r2 * (-1 / 3628800 + r2 * (1 / 479001600 + r2 * (-1 / 87178291200 + r2 / 20922789888000)))))))
  const n = q - Math.floor(q / 4) * 4
  out[at] = n === 0 ? c : n === 1 ? -s : n === 2 ? -c : s
  out[at + 1] = n === 0 ? s : n === 1 ? c : n === 2 ? -s : -c
}

// ---------------------------------------------------------------------------------------------
// Glyphs: plain outline coverage. No darkening, no distance field, no hinting.
//
// Placement of a GLYPH mark. A is its first point (markPoints), s = P1 * contentScale the em size
// in device pixels, theta the value of its turn channel (0 without one), k the value of channel
// turn + 1 (1 without a turn channel). For a pixel centre p:
//
//   local = rotate(p - A, -theta)                     theta clockwise on screen, by turnVector
//   ex    = (local.x - (O1X + O1Y * k) * contentScale) / s
//   ey    = -local.y / s                              em space has y up
//   coverage = glyphCoverage(font, P0, ex, ey, 1 / s)
//
// The quad a backend draws is the glyph's box grown by one pixel (1 / s em) on every side.
//
// The run's line box, for a soft clip: in the same local frame (content pixels, y down), from
// P2 + O1Y * k to P3 + O1Y * k along the baseline and from U1X to U1Y across it. Its four
// corners, turned by theta and placed at A, bound the extent softClipCoverage measures
// (glyphExtent).
// ---------------------------------------------------------------------------------------------

/**
 * The extent of a glyph's run on the target, into out[at..at + 3] as x0, y0, x1, y1: the line box
 * from `start` to `end` along the baseline and `top` to `bottom` across it (content pixels), turned
 * by (cos, sin) about the anchor (ax, ay).
 */
export function glyphExtent(ax: number, ay: number, cos: number, sin: number, start: number, end: number, top: number, bottom: number, contentScale: number, out: Float64Array, at: number): void {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (let c = 0; c < 4; c++) {
    const lx = (c & 1 ? end : start) * contentScale
    const ly = (c & 2 ? bottom : top) * contentScale
    const x = ax + lx * cos - ly * sin
    const y = ay + lx * sin + ly * cos
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
  }
  out[at] = x0
  out[at + 1] = y0
  out[at + 2] = x1
  out[at + 3] = y1
}

/**
 * The move of a MARK_KEEP_INSIDE run's anchor along one axis (device px): the anchor `a`, the box
 * from b0 to b1, the line box from a + e0 to a + e1. Read at the anchor held inside the box, the
 * least move that keeps the line box inside it; a line box longer than the box is centred on it.
 * Continuous in a, constant once the anchor is past an edge.
 */
export function keepInside(a: number, b0: number, b1: number, e0: number, e1: number): number {
  const at = Math.min(Math.max(a, b0), b1)
  return Math.max(b0 - (at + e0), 0) + Math.min(b1 - (at + e1), 0)
}

/** Integral of clamp(s, 0, 1) from 0 to t. */
function rampIntegral(t: number): number {
  const c = clamp01(t)
  return 0.5 * c * c + Math.max(t - 1, 0)
}

/** Mean of clamp(s, 0, 1) for s between a and b. */
function meanClamp(a: number, b: number): number {
  // Wholly past either end first, as the shader must: far from the ramp the difference cancels.
  if (Math.min(a, b) >= 1) return 1
  if (Math.max(a, b) <= 0) return 0
  const d = b - a
  return Math.abs(d) < 1e-5 ? clamp01(0.5 * (a + b)) : (rampIntegral(b) - rampIntegral(a)) / d
}

/**
 * Exact area of a glyph's flattened outline inside the square of side `h` em centred on (ex, ey)
 * in em space, as a fraction of the square. For every segment of the bands the square touches:
 * the integral, over the part of the segment's height inside the square, of the width of the
 * square to the left of the segment. Summed over closed contours this is the covered area; the
 * sign of the sum depends on the winding, so its magnitude is taken.
 */
export function glyphCoverage(font: Font, glyph: number, ex: number, ey: number, h: number): number {
  const y0 = font.bbox[glyph * 4 + 1]
  const bandH = (font.bbox[glyph * 4 + 3] - y0) / FONT_BANDS
  if (bandH <= 0) return 0
  const xl = ex - 0.5 * h
  const yb = ey - 0.5 * h
  const yt = ey + 0.5 * h
  const b0 = Math.min(Math.max(Math.floor((yb - y0) / bandH), 0), FONT_BANDS - 1)
  const b1 = Math.min(Math.max(Math.floor((yt - y0) / bandH), 0), FONT_BANDS - 1)
  const seg = font.segments
  let acc = 0
  for (let b = b0; b <= b1; b++) {
    const lo = Math.max(yb, y0 + b * bandH)
    const hi = Math.min(yt, y0 + (b + 1) * bandH)
    if (hi <= lo) continue
    const at = (glyph * FONT_BANDS + b) * 2
    const first = font.bands[at]
    const end = first + font.bands[at + 1]
    for (let s = first; s < end; s++) {
      const xa = seg[s * 4], ya = seg[s * 4 + 1], xb = seg[s * 4 + 2], yc = seg[s * 4 + 3]
      const ca = Math.min(Math.max(ya, lo), hi)
      const cb = Math.min(Math.max(yc, lo), hi)
      if (ca === cb) continue
      const slope = (xb - xa) / (yc - ya)
      const x1 = xa + (ca - ya) * slope
      const x2 = xa + (cb - ya) * slope
      acc += (cb - ca) / h * meanClamp((x1 - xl) / h, (x2 - xl) / h)
    }
  }
  return Math.min(Math.abs(acc), 1)
}

// ---------------------------------------------------------------------------------------------
// Fields. The reference implementation is the painter's (paint/painter.ts); the shader follows
// the same steps with the same constants. Colours are premultiplied before they are averaged.
//
// GRID, hard cells. The mark's rect is cut into cols x rows equal cells. Per axis, the pixel's
// footprint in cell units is [a, b] = clamp((p -+ 0.5 - rectStart) / cellSize, 0, n). When
// b - a <= GRID_TAPS - 1 the cells under the footprint are weighted by their exact overlap with
// it. Past that (many cells in one pixel) the footprint is cut into GRID_TAPS equal parts and each
// part takes the cell under its centre. The two axes are independent; the result is
//   sum over cells of ramp(value) * weightX * weightY * cellWidth * cellHeight   (in pixel area).
//
// GRID, GRID_POOL. d = max(bx - ax, by - ay), the larger footprint in cells.
//   hard   = as hard cells above (exact while d <= GRID_TAPS - 1)
//   k      = poolLevel(d): the smallest k >= 0 with d <= GRID_POOL_SPAN * 2^k
//   v      = the largest value among the level-k pyramid cells that overlap the footprint, per
//            axis the cells i with i * 2^k < b and (i + 1) * 2^k > a (NaN is the smallest; v is
//            NaN only when every cell is). Level 0 is the values themselves.
//   pooled = ramp(v) * (the area of the pixel inside the rect)
//   result = mix(hard, pooled, smoothstep(GRID_POOL_FROM, GRID_POOL_TO, d))
// Every cell lies in the footprint of the pixels over it, so a pixel over a marked cell shows a
// colour at least as large as the cell's at every density: nothing vanishes. A level-k cell may
// reach 2^k - 1 cells past the footprint, which is under half a pixel on the denser axis
// (2^k < 2 d / GRID_POOL_SPAN), so a pooled mark is at most half a pixel wider than its cells.
// At most GRID_POOL_SPAN + 1 pyramid cells per axis are read.
//
// GRID, GRID_SMOOTH. The footprint (clipped to the rect) is cut into GRID_TAPS x GRID_TAPS equal
// parts; at each part's centre the value is interpolated bilinearly between cell centres (held at
// the border), turned into a colour by the ramp, and the colours are averaged; times the area of
// the pixel inside the rect.
//
// IMAGE. As GRID_SMOOTH on the image's premultiplied texels with IMAGE_TAPS parts per axis: a box
// filter over the pixel's footprint, exact up to 2 * IMAGE_TAPS texels per pixel. Then the
// desaturation and dim of the mark (scene.ts, IMAGE), which are linear and so commute with the
// filter: imageAdjust.
//
// BANDS. For a layer between lines A and B, over the pixel's column [px - 0.5, px + 0.5] cut to
// the rect and at the points of xs, each piece [xa, xb] where both lines are straight adds
//   integral over x of |F(A(x)) - F(B(x))|,   F(y) = clamp(y - (py - 0.5), 0, 1)
// (F(hi) - F(lo) is the overlap of [lo, hi] with the pixel's rows), split where A and B cross;
// bandPiece integrates one piece exactly. The colours of the mark's layers are summed by their
// coverage before the mark is composited, so two layers on one line add up to the full pixel.
//
// SPANS, slot fields (a scarf row). T(x) is the time in ticks at device x: on a scaled x axis
// window origin + (x - boxX) / boxWidth * window length, with the origin subtracted as integers
// (windowTicks); on an unscaled axis X0 + (x - rectX0) / rectWidth * (X1 - X0). The pixel's time
// span [tA, tB] is T of its two sides clipped to the mark's interval [X0, X1]; nothing is drawn
// when it is empty. For the row's segments j (start S, duration D, look):
//
//   o_j     = max(min(S + D, tB) - max(S, tA), 0)                     time of j in the pixel
//   share_k = sum over j and over the parts of j's look with slot k of
//             o_j * weight / SPAN_WEIGHT_STEPS, over (tB - tA)        dwell share of slot k
//   n       = pos(tB) - pos(tA), where pos(t) is the index of the last segment that starts at or
//             before t plus the fraction of the way from its start to the next segment's start
//             (to its own end for the last segment); 0 before the first segment
//                                                                     segments in the pixel
//   sparse  = sum over j of o_j / (tB - tA) * sum over the parts of j's look of
//             colour(slot) * cov1(y0 + part.y0 * H, y0 + part.y1 * H, py)
//   dense   = sum over the row's slots k in ascending order of
//             colour(k) * cov1(y0 + c_k * H, y0 + (c_k + share_k) * H, py),
//             c_k the sum of the shares before k                      shares stacked down the row
//   w       = smoothstep(SPAN_STACK_FROM, SPAN_STACK_TO, n)
//   result  = mix(sparse, dense, w) * (width of the pixel inside the rect)
//
// with y0 the rect's top, H its height and colour(k) = palette[palette base + k]. A pixel fully
// covered by segments stacks to the full height: thin time counts whole. sparse is only
// evaluated when w < 1. The sums are exact at every density: when the span holds at most
// SPAN_EXACT_SEGMENTS segments they are added one by one, otherwise the segments up to the next
// cumulative entry and after the last one are added one by one and the blocks between come from
// the difference of two entries of the cumulative table (64-bit integers). The cumulative step is
// at most SPAN_CUM_STEP, well under SPAN_EXACT_SEGMENTS, so a span that takes the table path holds
// more than SPAN_STACK_TO segments and sparse is never needed there. The shader keeps
// SPAN_SLOT_PASS shares at a time and makes one pass per SPAN_SLOT_PASS slots of the row, so a
// row may use any number of slots.
//
// SPANS, value fields (a timeline heatmap row). With the same span [tA, tB] and o_j:
//
//   V = sum over finite j of o_j * value_j    F = sum over finite j of o_j    M = sum over j of o_j - F
//   result = (ramp(V / F) * F + ramp(NaN) * M) / (tB - tA) * cov1(y0, y0 + H, py) * (width inside)
//
// the time-weighted mean through the ramp (its missing entry for missing time), never stacked:
// a value row reads as values at every density. ramp(V / F) is left out when F is 0.
// ---------------------------------------------------------------------------------------------

export const GRID_TAPS = 4
export const IMAGE_TAPS = 4
export const GRID_POOL_SPAN = 4
export const GRID_POOL_FROM = 1
export const GRID_POOL_TO = 2
export const SPAN_EXACT_SEGMENTS = 20
export const SPAN_STACK_FROM = 1.5
export const SPAN_STACK_TO = 5
export const SPAN_SLOT_PASS = 32

export function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp01((v - lo) / (hi - lo))
  return t * t * (3 - 2 * t)
}

/** The pyramid level a pooled grid reads at a footprint of d cells: the smallest k >= 0 with d <= GRID_POOL_SPAN * 2^k. */
export function poolLevel(d: number): number {
  let k = 0
  let span = GRID_POOL_SPAN
  while (d > span && k < 30) {
    span *= 2
    k++
  }
  return k
}

/**
 * One piece of a band layer: over a width `w` of the pixel's column, line A runs from a0 to a1 and
 * line B from b0 to b1 (device y), both straight. Returns the area of the layer inside the pixel
 * whose centre row is `py`: the integral of |F(A) - F(B)|, split where the lines cross.
 */
export function bandPiece(w: number, a0: number, a1: number, b0: number, b1: number, py: number): number {
  if (!(w > 0)) return 0
  const lo = py - 0.5
  const d0 = a0 - b0, d1 = a1 - b1
  if (d0 * d1 >= 0) return Math.abs(meanClamp(a0 - lo, a1 - lo) - meanClamp(b0 - lo, b1 - lo)) * w
  const t = d0 / (d0 - d1)
  const am = a0 + (a1 - a0) * t, bm = b0 + (b1 - b0) * t
  return Math.abs(meanClamp(a0 - lo, am - lo) - meanClamp(b0 - lo, bm - lo)) * w * t +
    Math.abs(meanClamp(am - lo, a1 - lo) - meanClamp(bm - lo, b1 - lo)) * w * (1 - t)
}

/** Grey of a premultiplied colour for IMAGE's desaturation: Rec. 709 weights on encoded sRGB. */
export const GREY_R = 0.2126
export const GREY_G = 0.7152
export const GREY_B = 0.0722

/**
 * The desaturation and dim of an IMAGE mark on a premultiplied colour in `c` (r, g, b, a), in
 * place: grey by `desaturate`, then toward the dim colour (straight r, g, b) by `dim`.
 */
export function imageAdjust(c: Float64Array, desaturate: number, dim: number, dr: number, dg: number, db: number): void {
  const grey = GREY_R * c[0] + GREY_G * c[1] + GREY_B * c[2]
  const a = c[3]
  c[0] += (grey - c[0]) * desaturate
  c[1] += (grey - c[1]) * desaturate
  c[2] += (grey - c[2]) * desaturate
  c[0] += (dr * a - c[0]) * dim
  c[1] += (dg * a - c[1]) * dim
  c[2] += (db * a - c[2]) * dim
}

/** A float64 as the float32 pair hi, lo of a value span field's cumulative entries. */
export function splitFloat(x: number, out: Float32Array, at: number): void {
  const hi = Math.fround(x)
  out[at] = hi
  out[at + 1] = Math.fround(x - hi)
}
