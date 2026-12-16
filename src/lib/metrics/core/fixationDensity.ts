/**
 * The fixation-density measure, canvas-free: each fixation stamps a round
 * tapered Gaussian onto a grid in gaze units, at its exact position, reaching a
 * disc of its radius and nothing beyond. Peak-normalised, so a lone fixation of
 * weight w peaks at w and the map keeps the weight's unit.
 * Shared by the heat map and the heat map overlap metric, so both use one
 * kernel, one Auto radius and one map extent.
 */
import type { CellView } from '$lib/data/engine/cellView'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { shownMedium } from '$lib/data/engine/selectors/entitySelectors'
import { pictureRegion } from '$lib/data/media/table'
import type { Rect } from '$lib/data/media/mediaAlignment'
import { fillWindowFrame, segmentInRange, type WindowFrame } from './dsl'
import { spansAt, type Ranges } from '$lib/data/engine/timeRange'
import { medianSorted, percentileSorted } from './numeric'

/** The located fixations of some participants on one stimulus, each within their own time window. */
export interface ScopedFixations {
  xs: Float32Array
  ys: Float32Array
  /** Duration clipped to the range ('duration'), or 1 when the midpoint is in range ('count'). */
  weights: Float32Array
  starts: Float64Array
  ends: Float64Array
  /** Index into the windows' `participantIds`. */
  owner: Uint32Array
  /** These participants' fixations on the stimulus at any time. */
  total: number
  /** Fixations with a weight in range, located or not. */
  inRange: number
  withoutCoordinates: number
}

/**
 * The fixations a density map is built from, weighted by the metric library's
 * dwell and count conventions, so a map's mass reconciles with them. Pooled
 * over every span of each participant's window, in participant order: a
 * fixation overlapping two spans is a piece in each.
 */
export function scopedFixations(
  cells: CellView,
  stimulusId: number,
  windows: Ranges,
  weight: 'duration' | 'count'
): ScopedFixations {
  const { participantIds } = windows
  let capacity = 0
  for (const id of participantIds) {
    const { startIndex, endIndex } = cells.fixationRange(stimulusId, id)
    capacity += endIndex - startIndex
  }
  let xs = new Float32Array(capacity)
  let ys = new Float32Array(capacity)
  let weights = new Float32Array(capacity)
  let starts = new Float64Array(capacity)
  let ends = new Float64Array(capacity)
  let owner = new Uint32Array(capacity)
  const grow = (): void => {
    const size = Math.max(16, xs.length * 2)
    const more = <T extends Float32Array | Float64Array | Uint32Array>(a: T, b: T): T => {
      b.set(a)
      return b
    }
    xs = more(xs, new Float32Array(size))
    ys = more(ys, new Float32Array(size))
    weights = more(weights, new Float32Array(size))
    starts = more(starts, new Float64Array(size))
    ends = more(ends, new Float64Array(size))
    owner = more(owner, new Uint32Array(size))
  }
  const frame: WindowFrame = { windowStart: 0, windowEnd: 0, start: 0, end: 0, duration: 0, span: 0 }
  const fixIdx = cells.fixationIndex
  const startMs = cells.startMs
  const endMs = cells.endMs
  const gx = cells.x
  const gy = cells.y
  let count = 0
  let inRange = 0
  let withoutCoordinates = 0
  for (let p = 0; p < participantIds.length; p++) {
    const { startIndex, endIndex } = cells.fixationRange(stimulusId, participantIds[p])
    const rStart = cells.startTime(stimulusId, participantIds[p])
    const rEnd = cells.endTime(stimulusId, participantIds[p])
    const spans = spansAt(windows, p)
    let from = startIndex
    for (let w = 0; w < spans.length; w += 2) {
      const spanStart = spans[w]
      const spanEnd = spans[w + 1]
      while (from < endIndex && endMs[fixIdx[from]] < spanStart) from++
      for (let k = from; k < endIndex; k++) {
        const i = fixIdx[k]
        const start = startMs[i]
        const end = endMs[i]
        // KEEP IN SYNC with metrics/core/scanner.ts: its two skip lines + fillWindowFrame.
        if (start > spanEnd) break
        if (!segmentInRange(start, end, spanStart, spanEnd, rStart, rEnd)) continue
        const midInScope = fillWindowFrame(frame, start, end, spanStart, spanEnd, w / 2)
        const weightOf = weight === 'duration' ? frame.duration : midInScope ? 1 : 0
        if (!(weightOf > 0)) continue
        inRange++
        const x = gx ? gx[i] : Number.NaN
        const y = gy ? gy[i] : Number.NaN
        if (!Number.isFinite(x) || !Number.isFinite(y)) {
          withoutCoordinates++
          continue
        }
        // Pieces of one fixation in two spans ask for more room than its row.
        if (count === xs.length) grow()
        xs[count] = x
        ys[count] = y
        weights[count] = weightOf
        starts[count] = start
        ends[count] = end
        owner[count++] = p
      }
    }
  }
  return {
    xs: xs.subarray(0, count),
    ys: ys.subarray(0, count),
    weights: weights.subarray(0, count),
    starts: starts.subarray(0, count),
    ends: ends.subarray(0, count),
    owner: owner.subarray(0, count),
    total: capacity,
    inRange,
    withoutCoordinates,
  }
}

/** A value grid in gaze units; cell (i, j) is centred at (x0 + (i + 0.5) cell, y0 + (j + 0.5) cell). */
export interface GridGeometry {
  x0: number
  y0: number
  cell: number
  cols: number
  rows: number
}

/** sigma = R / 3: the kernel's 3-sigma support is the radius. */
export const SIGMA_PER_RADIUS = 1 / 3

/** Finest cell as a share of the radius: the worst sub-cell peak stays near 0.98 w. */
const CELLS_PER_RADIUS = 16
/** Coarsest cell before peaks read noticeably low (about 3 % at a sub-cell offset). */
const COARSE_CELLS_PER_RADIUS = 12
/** Cell budget of one grid (2048 x 2048), and its longest side. */
const MAX_GRID_CELLS = 2048 * 2048
const MAX_GRID_SIDE = 8192

/** Grid over `extent` padded by `radius` on every side, so kernels at the edge stay whole. */
export function gridFor(
  extent: Rect,
  radius: number,
  cellsPerRadius = CELLS_PER_RADIUS,
  maxCells = MAX_GRID_CELLS
): GridGeometry {
  const width = extent.width + 2 * radius
  const height = extent.height + 2 * radius
  const cell = Math.max(
    radius / cellsPerRadius,
    Math.sqrt((width * height) / maxCells),
    Math.max(width, height) / MAX_GRID_SIDE
  )
  return {
    x0: extent.x - radius,
    y0: extent.y - radius,
    cell,
    cols: Math.max(1, Math.ceil(width / cell)),
    rows: Math.max(1, Math.ceil(height / cell)),
  }
}

/**
 * e^x from + and × only, which every JS engine rounds the same way (Math.exp
 * is not correctly rounded and differs between engines), so a map and the
 * metric built on it are bit-identical in every browser. Halves x until it is
 * small, sums the Taylor series, squares back: within 1e-13 relative for
 * |x| ≤ 40, far past the kernel's range.
 */
export function exactExp(x: number): number {
  let r = x
  let halvings = 0
  while (r > 0.0625 || r < -0.0625) {
    r *= 0.5
    halvings++
  }
  let e = 1 + r * (1 + r * (1 / 2 + r * (1 / 6 + r * (1 / 24 + r * (1 / 120 + r * (1 / 720 + r * (1 / 5040 + r * (1 / 40320 + r / 362880))))))))
  for (let h = 0; h < halvings; h++) e *= e
  return e
}

/** The kernel's value at the radius before the taper: exp(−R² / 2σ²). */
const RIM = exactExp(-0.5 / (SIGMA_PER_RADIUS * SIGMA_PER_RADIUS))

/**
 * The kernel at distance d from a fixation of weight 1, by q = (d / R)²: a
 * Gaussian (sigma = R / 3) shifted and rescaled to be 1 at the centre and
 * exactly 0 at the radius, so a fixation reaches a disc of radius R with no
 * faint rim; 0 from the radius on.
 */
export function kernelProfile(q: number): number {
  if (!(q < 1)) return 0
  return (exactExp((-0.5 * Math.max(0, q)) / (SIGMA_PER_RADIUS * SIGMA_PER_RADIUS)) - RIM) / (1 - RIM)
}

/** The cell budget forced a cell too coarse for the radius: peaks read low. */
export const isCoarseGrid = (grid: GridGeometry, radius: number) =>
  grid.cell > radius / COARSE_CELLS_PER_RADIUS

/** Gaze-unit centre of a row-major cell index. */
export function cellCentreOf(grid: GridGeometry, cell: number): { x: number; y: number } {
  return {
    x: grid.x0 + ((cell % grid.cols) + 0.5) * grid.cell,
    y: grid.y0 + (Math.floor(cell / grid.cols) + 0.5) * grid.cell,
  }
}

/**
 * One axis of the Gaussian at offsets m = 0, 1, 2, … from a start offset d0
 * (cell units): exp(k(d0 + m)²) = exp(k d0²) · exp(2k d0)^m · exp(k m²). The
 * last factor is a table per kernel, the middle a running product, so an axis
 * costs two exponentials, not one per cell. Writes `count` factors into `out`.
 */
function gaussianAxis(k: number, d0: number, count: number, table: Float64Array, out: Float64Array): void {
  let g = exactExp(k * d0 * d0)
  const step = exactExp(2 * k * d0)
  for (let m = 0; m < count; m++) {
    out[m] = g * table[m]
    g *= step
  }
}

/** exp(k m²) for m = 0 … length − 1, for the last kernel used (playback reuses it every frame). */
let squaresKey = NaN
let squares = new Float64Array(0)
function squareTable(k: number, length: number): Float64Array {
  if (k !== squaresKey || squares.length < length) {
    squares = new Float64Array(Math.max(length, squares.length))
    for (let m = 0; m < squares.length; m++) squares[m] = exactExp(k * m * m)
    squaresKey = k
  }
  return squares
}

let columnFactors = new Float64Array(0)
let rowFactors = new Float64Array(0)

/**
 * Add each fixation's kernel (see kernelProfile) to `out`, at the distance
 * from its exact position to each cell centre, over the cells inside its
 * radius. Round by construction, so the map is exactly 0 wherever no fixation
 * is within the radius. Cells off the grid are skipped (the grid is padded by
 * the radius, so those never reach the extent). The untapered Gaussian is the
 * product of an x and a y factor, so each cell costs a multiply and a subtract.
 */
export function stampFixations(
  xs: Float32Array,
  ys: Float32Array,
  ws: Float32Array,
  count: number,
  grid: GridGeometry,
  radius: number,
  out: Float32Array
): void {
  const { x0, y0, cell, cols, rows } = grid
  const inv = 1 / cell
  const reach = radius * inv
  const reach2 = reach * reach
  if (!(reach2 > 0)) return
  const sigma = reach * SIGMA_PER_RADIUS
  const k2 = -0.5 / (sigma * sigma)
  const span = 2 * Math.ceil(reach) + 2
  const table = squareTable(k2, span)
  if (columnFactors.length < span) {
    columnFactors = new Float64Array(span)
    rowFactors = new Float64Array(span)
  }
  const gx = columnFactors
  const gyAt = rowFactors
  const taper = 1 / (1 - RIM)
  for (let k = 0; k < count; k++) {
    const w = ws[k]
    if (w === 0) continue
    // Cell coordinates: cell (i, j) is centred at (i, j).
    const cx = (xs[k] - x0) * inv - 0.5
    const cy = (ys[k] - y0) * inv - 0.5
    const iMin = Math.max(0, Math.ceil(cx - reach))
    const iMax = Math.min(cols - 1, Math.floor(cx + reach))
    const jLo = Math.max(0, Math.ceil(cy - reach))
    const jHi = Math.min(rows - 1, Math.floor(cy + reach))
    if (iMax < iMin || jHi < jLo) continue
    gaussianAxis(k2, iMin - cx, iMax - iMin + 1, table, gx)
    gaussianAxis(k2, jLo - cy, jHi - jLo + 1, table, gyAt)
    const scaled = w * taper
    const floor = scaled * RIM
    for (let j = jLo; j <= jHi; j++) {
      const dy = j - cy
      const half = Math.sqrt(Math.max(0, reach2 - dy * dy))
      const iLo = Math.max(iMin, Math.ceil(cx - half))
      const iHi = Math.min(iMax, Math.floor(cx + half))
      const gy = scaled * gyAt[j - jLo]
      const row = j * cols
      for (let i = iLo; i <= iHi; i++) {
        const v = gx[i - iMin] * gy - floor
        // Exactly on the rim rounding can dip below 0: the kernel is 0 there.
        if (v > 0) out[row + i] += v
      }
    }
  }
}

/** A reach grid's value where no fixation's ring was stamped. */
export const OUTSIDE_REACH = -1

/** Cells counted as empty (map value 0), summed over every rectangle from the
 *  origin, reused between calls: one O(cells) pass makes "is any cell in this
 *  box empty?" an O(1) question. */
let emptySums = new Int32Array(0)

function sumEmpty(values: Float32Array, cols: number, rows: number): Int32Array {
  const stride = cols + 1
  const size = stride * (rows + 1)
  if (emptySums.length < size) emptySums = new Int32Array(size)
  const sums = emptySums
  sums.fill(0, 0, stride)
  for (let j = 0; j < rows; j++) {
    const row = j * cols
    const at = (j + 1) * stride
    sums[at] = 0
    let line = 0
    for (let i = 0; i < cols; i++) {
      if (values[row + i] === 0) line++
      sums[at + i + 1] = sums[at - stride + i + 1] + line
    }
  }
  return sums
}

/**
 * Where the edge of "at least one fixation within R" runs between cells: per
 * cell, 1 − (d / R)² to the nearest fixation of nonzero weight, positive
 * inside a radius and negative outside, smooth across the rim, where the map
 * itself just drops to 0. `values` is the map with these fixations stamped.
 *
 * Only read on squares between four cell centres that mix empty and covered
 * cells, and every corner of such a square lies within two cells of the rim
 * of the fixation that decides it. So only that ring is stamped, and only for
 * fixations with an empty cell within four cells of their radius (a fixation
 * deep inside covered ground has no edge to place). Elsewhere the grid is left
 * as it was (OUTSIDE_REACH where `reach` started). Painting needs no more.
 */
export function stampReach(
  xs: Float32Array,
  ys: Float32Array,
  ws: Float32Array,
  count: number,
  grid: GridGeometry,
  radius: number,
  values: Float32Array,
  reach: Float32Array
): void {
  const { x0, y0, cell, cols, rows } = grid
  const inv = 1 / cell
  const r = radius * inv
  if (!(r > 0)) return
  const toShare = 1 / (r * r)
  const outer2 = (r + 2) * (r + 2)
  const inner2 = r > 2 ? (r - 2) * (r - 2) : -1
  // Pruning costs one pass over the grid: worth it once the rings would cost more.
  const prune = count * 8 * Math.PI * r > cols * rows
  const sums = prune ? sumEmpty(values, cols, rows) : null
  const stride = cols + 1
  const box = r + 4
  for (let k = 0; k < count; k++) {
    if (ws[k] === 0) continue
    const cx = (xs[k] - x0) * inv - 0.5
    const cy = (ys[k] - y0) * inv - 0.5
    if (sums) {
      const a = Math.max(0, Math.ceil(cx - box))
      const b = Math.min(cols, Math.floor(cx + box) + 1)
      const c = Math.max(0, Math.ceil(cy - box))
      const d = Math.min(rows, Math.floor(cy + box) + 1)
      if (b > a && d > c) {
        const empty = sums[d * stride + b] - sums[c * stride + b] - sums[d * stride + a] + sums[c * stride + a]
        if (empty === 0) continue
      }
    }
    const jLo = Math.max(0, Math.ceil(cy - r - 2))
    const jHi = Math.min(rows - 1, Math.floor(cy + r + 2))
    for (let j = jLo; j <= jHi; j++) {
      const dy = j - cy
      const dy2 = dy * dy
      const row = j * cols
      const outer = Math.sqrt(Math.max(0, outer2 - dy2))
      const iLo = Math.max(0, Math.ceil(cx - outer))
      const iHi = Math.min(cols - 1, Math.floor(cx + outer))
      // The ring's inner gap on this row, [gapLo, gapHi], is not read.
      let gapLo = iHi + 1
      let gapHi = iHi
      if (inner2 > dy2) {
        const inner = Math.sqrt(inner2 - dy2)
        gapLo = Math.floor(cx - inner) + 1
        gapHi = Math.ceil(cx + inner) - 1
      }
      const leftEnd = Math.min(iHi, gapLo - 1)
      for (let i = iLo; i <= leftEnd; i++) {
        const dx = i - cx
        const inside = 1 - (dx * dx + dy2) * toShare
        if (inside > reach[row + i]) reach[row + i] = inside
      }
      for (let i = Math.max(iLo, gapHi + 1, leftEnd + 1); i <= iHi; i++) {
        const dx = i - cx
        const inside = 1 - (dx * dx + dy2) * toShare
        if (inside > reach[row + i]) reach[row + i] = inside
      }
    }
  }
}

/** Fixations bucketed into radius-sized squares (CSR): bucket b holds `order[offsets[b] .. offsets[b + 1]]`. */
export interface FixationBuckets {
  x0: number
  y0: number
  size: number
  cols: number
  rows: number
  offsets: Uint32Array
  order: Uint32Array
}

function bucketOf(v: number, origin: number, size: number, n: number): number {
  const b = Math.floor((v - origin) / size)
  return b < 0 ? 0 : b >= n ? n - 1 : b
}

/** Most buckets of one index; a tiny radius gets larger buckets, never a huge table. */
const MAX_BUCKETS = 1 << 20

/**
 * Counting sort of fixations into square buckets over `grid`, at least `radius`
 * a side so a 3 x 3 scan covers the radius; off-grid points clamp to edge buckets.
 */
export function bucketFixations(
  xs: Float32Array,
  ys: Float32Array,
  count: number,
  grid: GridGeometry,
  radius: number
): FixationBuckets {
  const width = grid.cols * grid.cell
  const height = grid.rows * grid.cell
  const size = Math.max(radius, Math.sqrt((width * height) / MAX_BUCKETS))
  const cols = Math.max(1, Math.ceil(width / size))
  const rows = Math.max(1, Math.ceil(height / size))
  const offsets = new Uint32Array(cols * rows + 1)
  const keys = new Uint32Array(count)
  for (let k = 0; k < count; k++) {
    const b = bucketOf(ys[k], grid.y0, size, rows) * cols + bucketOf(xs[k], grid.x0, size, cols)
    keys[k] = b
    offsets[b + 1]++
  }
  for (let b = 0; b < cols * rows; b++) offsets[b + 1] += offsets[b]
  const cursor = offsets.slice(0, cols * rows)
  const order = new Uint32Array(count)
  for (let k = 0; k < count; k++) order[cursor[keys[k]]++] = k
  return { x0: grid.x0, y0: grid.y0, size, cols, rows, offsets, order }
}

/**
 * Indices of fixations within `radius` of (px, py), written into `out`;
 * returns how many. Scans the 3 x 3 buckets around the point, which covers the
 * radius when buckets are at least that size.
 */
export function fixationsWithin(
  buckets: FixationBuckets,
  xs: Float32Array,
  ys: Float32Array,
  px: number,
  py: number,
  radius: number,
  out: Uint32Array
): number {
  const { x0, y0, size, cols, rows, offsets, order } = buckets
  const bi = bucketOf(px, x0, size, cols)
  const bj = bucketOf(py, y0, size, rows)
  const r2 = radius * radius
  let n = 0
  for (let j = Math.max(0, bj - 1); j <= Math.min(rows - 1, bj + 1); j++) {
    for (let i = Math.max(0, bi - 1); i <= Math.min(cols - 1, bi + 1); i++) {
      const b = j * cols + i
      for (let o = offsets[b]; o < offsets[b + 1]; o++) {
        const k = order[o]
        const dx = xs[k] - px
        const dy = ys[k] - py
        if (dx * dx + dy * dy <= r2) out[n++] = k
      }
    }
  }
  return n
}

/** Bound on the points a robust extent sorts: a deterministic stride sample beyond it. */
const EXTENT_SAMPLE_CAP = 200_000
/** Auto radius as a share of the longer side of the robust fixation extent, where the study's gaze has no visual angle. */
const AUTO_RADIUS_SHARE = 0.05
/**
 * Auto radius in degrees of visual angle where the study's gaze has them:
 * R = 3 sigma with sigma 1°, a common choice that covers foveal vision and
 * typical tracker accuracy.
 */
export const AUTO_RADIUS_DEG = 3
/** Robust extent bounds: 1st and 99th percentile per axis. */
const ROBUST_QUANTILE = 0.01
/** Without media the extent clamps outliers beyond this share of the robust
    extent past each of its edges. */
const OUTLIER_MARGIN = 0.5

/** Whether a cell's gaze lies on a screen, in its pixels: not mapped onto a picture, not in units nobody described. */
const countsInScreenPixels = (cells: CellView, stimulus: number, participant: number): boolean =>
  cells.surface(stimulus, participant)?.kind === 'screen' && cells.unframedOn(stimulus, participant) === null

interface PointExtent {
  /** Exact bounding box of every located fixation. */
  bbox: Rect
  /** 1st to 99th percentile per axis. */
  robust: Rect
}

/** Every participant's located fixations on `stimuli`, all times: one bbox + one robust extent; `inScreenPixels` leaves out gaze that does not count in a screen's pixels. */
function fixationExtent(cells: CellView, stimuli: number[], inScreenPixels: boolean): PointExtent | null {
  const xs = cells.x
  const ys = cells.y
  if (!xs || !ys) return null
  const fixIdx = cells.fixationIndex
  let n = 0
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  /** Visits every located fixation once per participant item. */
  const eachPoint = (visit: (x: number, y: number) => void) => {
    for (const s of stimuli) {
      for (const p of cells.participantItems) {
        if (inScreenPixels && !countsInScreenPixels(cells, s, p)) continue
        const { startIndex, endIndex } = cells.fixationRange(s, p)
        for (let k = startIndex; k < endIndex; k++) {
          const i = fixIdx[k]
          const x = xs[i]
          const y = ys[i]
          if (!Number.isFinite(x) || !Number.isFinite(y)) continue
          visit(x, y)
        }
      }
    }
  }
  eachPoint((x, y) => {
    n++
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  })
  if (n === 0) return null
  // A deterministic stride sample bounds the sort on very large datasets.
  const stride = Math.ceil(n / EXTENT_SAMPLE_CAP)
  const sx = new Float64Array(Math.ceil(n / stride))
  const sy = new Float64Array(sx.length)
  let seen = 0
  let m = 0
  eachPoint((x, y) => {
    if (seen++ % stride === 0 && m < sx.length) {
      sx[m] = x
      sy[m++] = y
    }
  })
  const xsSorted = sx.subarray(0, m).sort()
  const ysSorted = sy.subarray(0, m).sort()
  const lo = (a: Float64Array) => percentileSorted(a, ROBUST_QUANTILE)
  const hi = (a: Float64Array) => percentileSorted(a, 1 - ROBUST_QUANTILE)
  return {
    bbox: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
    robust: {
      x: lo(xsSorted),
      y: lo(ysSorted),
      width: hi(xsSorted) - lo(xsSorted),
      height: hi(ysSorted) - lo(ysSorted),
    },
  }
}

/** Per cell view extents: the rows under a cell view never change (a join builds a new one). */
const extentCache = new WeakMap<
  CellView,
  { dataset?: PointExtent | null; stimuli: Map<number, PointExtent | null> }
>()

function cacheOf(cells: CellView) {
  let cache = extentCache.get(cells)
  if (!cache) extentCache.set(cells, (cache = { stimuli: new Map() }))
  return cache
}

function datasetExtent(cells: CellView): PointExtent | null {
  const cache = cacheOf(cells)
  if (cache.dataset === undefined) {
    const stimuli = Array.from({ length: cells.stimuliCount }, (_, s) => s).filter(s => cells.stimulusOf(s) === s)
    cache.dataset = fixationExtent(cells, stimuli, true)
  }
  return cache.dataset
}

function stimulusExtent(cells: CellView, row: number): PointExtent | null {
  const cache = cacheOf(cells)
  const stimulusId = cells.stimulusOf(row)
  if (!cache.stimuli.has(stimulusId)) {
    cache.stimuli.set(stimulusId, fixationExtent(cells, [stimulusId], false))
  }
  return cache.stimuli.get(stimulusId) ?? null
}

/**
 * A stimulus's gaze pixels per degree of visual angle at the centre of what
 * it was shown on (`pxPerDegree`): the median over everyone with fixations
 * on it, so no selection moves the kernel. Null when any of them has no
 * visual angle, so a map never mixes two rules. Read anew each time: a
 * mapped picture's surface changes with its file, in place.
 */
function stimulusPxPerDegree(cells: CellView, row: number): number | null {
  const stimulus = cells.stimulusOf(row)
  const values: (number | null)[] = []
  for (const p of cells.participantItems) {
    const { startIndex, endIndex } = cells.fixationRange(stimulus, p)
    if (endIndex > startIndex) values.push(cells.pxPerDegree(stimulus, p))
  }
  const all = values.filter(v => v !== null).sort((a, b) => a - b)
  return all.length === 0 || all.length < values.length ? null : medianSorted(all)
}

/**
 * Auto kernel radius, one for every selection on a stimulus (it
 * describes the eye and tracker, not the picture): AUTO_RADIUS_DEG where the
 * stimulus's gaze has visual angle (`stimulusPxPerDegree`), so stimuli shown
 * at other sizes or distances keep one angle; else a share of the
 * robust extent of all the study's fixations on a screen, or of the
 * stimulus's own where its gaze counts in other units: a picture's pixels,
 * or units nobody described. Falls back to the media
 * size, then to 1, when the fixations have no extent.
 */
export function autoRadius(cells: CellView, stimulus: number, picture: Rect | null): number {
  const degree = stimulusPxPerDegree(cells, stimulus)
  if (degree !== null) return AUTO_RADIUS_DEG * degree
  const s = cells.stimulusOf(stimulus)
  const held = Array.from(cells.participantItems).filter(p => cells.recording(s, p) >= 0)
  const own = held.length > 0 && held.every(p => !countsInScreenPixels(cells, s, p))
  const robust = (own ? stimulusExtent(cells, stimulus) : datasetExtent(cells))?.robust
  const side = robust ? Math.max(robust.width, robust.height) : 0
  if (side > 0) return side * AUTO_RADIUS_SHARE
  if (picture) return Math.max(picture.width, picture.height) * AUTO_RADIUS_SHARE
  return 1
}

/**
 * A radius in degrees of visual angle where these participants saw a
 * stimulus, the least and the most; null where any of them
 * has no visual angle.
 */
export function radiusDegrees(cells: CellView, stimulus: number, participants: readonly number[], radius: number): readonly [number, number] | null {
  let least = Infinity
  let most = -Infinity
  for (const p of participants) {
    if (cells.recording(stimulus, p) < 0) continue
    const degree = cells.pxPerDegree(stimulus, p)
    if (degree === null) return null
    least = Math.min(least, radius / degree)
    most = Math.max(most, radius / degree)
  }
  return most >= least ? [least, most] : null
}

/** The auto radius for a stimulus and the rule that gave it, for an export; null without spatial data. */
export function autoRadiusText(engine: DataEngine, stimulusId: number): string | null {
  const radius = autoRadiusFor(engine, stimulusId)
  const cells = engine.cells
  if (radius === null || !cells) return null
  const degree = stimulusPxPerDegree(cells, stimulusId)
  const rule = degree === null ? `${AUTO_RADIUS_SHARE * 100} % of the fixations' extent, as this stimulus has no visual angle for everyone` : `${AUTO_RADIUS_DEG}° at the stimulus's median of ${degree.toFixed(2)} px per degree`
  return `${Number(radius.toPrecision(7))} (${rule})`
}

/** The resolved auto radius for a stimulus, for the pane label; null without spatial data. */
export function autoRadiusFor(engine: DataEngine, stimulusId: number): number | null {
  const cells = engine.cells
  if (!cells?.hasSpatialData) return null
  return autoRadius(cells, stimulusId, pictureRegion(shownMedium(engine, stimulusId)))
}

/**
 * The area a stimulus's map covers: the picture's region (`pictureRegion`), or without a picture the
 * fixations' bbox, clamped so far outliers cannot shrink the map to a stamp.
 * Null without media and without located fixations.
 */
export function densityExtent(
  cells: CellView,
  stimulusId: number,
  picture: Rect | null
): Rect | null {
  if (picture) return picture
  const extent = stimulusExtent(cells, stimulusId)
  return extent && clampOutliers(extent)
}

function clampOutliers({ bbox, robust }: PointExtent): Rect {
  const mx = robust.width * OUTLIER_MARGIN
  const my = robust.height * OUTLIER_MARGIN
  const x0 = Math.max(bbox.x, robust.x - mx)
  const y0 = Math.max(bbox.y, robust.y - my)
  const x1 = Math.min(bbox.x + bbox.width, robust.x + robust.width + mx)
  const y1 = Math.min(bbox.y + bbox.height, robust.y + robust.height + my)
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}
