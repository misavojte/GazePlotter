// The beeswarm's data as typed arrays, and its sideways packing at one size.
//
// prepare reads the input's per-slot object arrays (CategoryDistribution with number[] values)
// into flat typed arrays once per input object. pack places every value of every row at one data
// size: the value axis position is the value itself and never moves; the sideways offset carries
// no data. The rule is density per cell and a golden-ratio slot order: cells
// one to two dot pitches wide along the value axis (cellLevel), counts smoothed over a cell either side, one reference
// peak for the whole figure, and per cell the smaller of the pitch and the width its density earns.
//
// An offset is stored as a unit part (a share of DATA's length across the rows) and a part in
// content pixels. A cell whose spacing is the earned width scales with the row's thickness, so its
// unit part carries that and its position follows the thickness exactly between two packings; a
// cell at one pitch is pixels alone.
import { ladderRung } from '$lib/render/placement'
import { cssPalette } from '$lib/render/chrome/tokens'
import type { CategoryDistribution } from '../types'
import type { BeeswarmInput } from './input'

/**
 * Every dot is this radius, for every dataset and every row: the cells derive from it, so a
 * data-dependent radius would move the density resolution with the data and bin the same AOI
 * differently in two figures. 2 px is the largest uniform size the thinnest row survives.
 */
export const DOT_RADIUS = 2
/** The least centre-to-centre distance between two dots; the fit guard counts in it. */
export const DOT_PITCH = DOT_RADIUS * 2.2

/** Remembered packings per input: the four corners of a decision and the ones beside them. */
const PACK_MEMO = 12

export interface Packing {
  /** Per value in sorted order: the offset across the rows as a share of DATA's length that way. */
  readonly unit: Float32Array
  /** And the part in content pixels. */
  readonly px: Float32Array
}

export interface PreparedSwarm {
  readonly rows: number
  /** Per row + 1: the range of its values in the sorted arrays. */
  readonly rowStart: Uint32Array
  /** Values per row ascending, clamped to the axis: where each dot is drawn. */
  readonly drawn: Float64Array
  /** Ratio of each drawn value along the axis, 0 to 1 (0 throughout for an empty span). */
  readonly ratio: Float64Array
  /** RGBA per row. */
  readonly colors: Float32Array
  /** Highlight ref per row, and whether the row has one. */
  readonly ids: Int32Array
  readonly hasId: Uint8Array
  readonly labels: readonly string[]
  /** The axis: the input's domain; `span` is its length, 1 for an empty domain so the scale stays defined. */
  readonly lo: number
  readonly hi: number
  readonly span: number
  readonly ticksPerUnit: number
  readonly packs: Map<string, Packing>
}

const prepared = new WeakMap<BeeswarmInput, PreparedSwarm>()

function valuesOf(item: CategoryDistribution): readonly number[] {
  return item.individualValues ?? []
}

/** The largest power of two that keeps the axis within 2^30 ticks. */
function ticksFor(span: number): number {
  let t = 1
  while (span * t * 2 <= 1073741824 && t < 1073741824) t *= 2
  while (span * t > 1073741824) t /= 2
  return t
}

export function prepareSwarm(input: BeeswarmInput): PreparedSwarm {
  const known = prepared.get(input)
  if (known) return known
  const data = input.data
  const n = data.length
  const lo = input.timeline.minValue
  const hi = input.timeline.maxValue
  const real = hi - lo
  const span = real > 0 ? real : 1
  const rowStart = new Uint32Array(n + 1)
  for (let i = 0; i < n; i++) rowStart[i + 1] = rowStart[i] + valuesOf(data[i]).length
  const total = rowStart[n]
  const drawn = new Float64Array(total)
  const ratio = new Float64Array(total)
  const colors = cssPalette(data.map(d => d.color))
  const ids = new Int32Array(n)
  const hasId = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const item = data[i]
    const values = valuesOf(item)
    const from = rowStart[i]
    for (let k = 0; k < values.length; k++) drawn[from + k] = Math.min(Math.max(values[k], lo), hi)
    drawn.subarray(from, from + values.length).sort()
    for (let k = from; k < from + values.length; k++) ratio[k] = real > 0 ? (drawn[k] - lo) / real : 0
    if (item.id !== undefined) {
      ids[i] = item.id
      hasId[i] = 1
    }
  }
  const result: PreparedSwarm = {
    rows: n, rowStart, drawn, ratio, colors, ids, hasId, labels: data.map(d => d.label),
    lo, hi, span, ticksPerUnit: ticksFor(span), packs: new Map(),
  }
  prepared.set(input, result)
  return result
}

/**
 * The slot a value takes inside its cell: a stride near the golden
 * ratio, coprime with the count, so a cell is not a diagonal sweep.
 */
function slotStride(count: number): number {
  if (count < 3) return 1
  let stride = Math.max(1, Math.round(count * 0.618_033_988_7))
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
  while (gcd(stride, count) !== 1) stride++
  return stride % count || 1
}

/**
 * The cell level at a data length, content px: the length in dot pitches stepped down to the ladder
 * 2^k and 2^k * SQRT2, level 2k and 2k + 1. Cells of one pitch exactly would regroup every cell at
 * every pixel of a resize; on the ladder the grouping holds still over each rung and changes only
 * where the length crosses one.
 */
export function cellLevel(length: number): number {
  return Math.round(2 * Math.log2(length >= DOT_PITCH ? ladderRung(length / DOT_PITCH) : 1))
}

/** Whole cells over the axis at a level: a cell is one to two pitches wide. */
export function cellsOfLevel(level: number): number {
  return Math.max(1, Math.floor(2 ** Math.floor(level / 2) * (level % 2 === 0 ? 1 : Math.SQRT2)))
}

/** Per value: the offset across the rows as a share of DATA's length that way, plus content px. */
export interface Offsets {
  readonly unit: Float64Array
  readonly px: Float64Array
}

/**
 * The offsets at a level for every row thickness from t0 to t1, content px: the packings at both
 * ends, and between them the line through the two. An offset that scales with the thickness is the
 * same unit and px at both ends; one whose cell turns from the earned spacing to the pitch in
 * between (a kink of min(earned, pitch)) takes the chord, so no dot jumps at the next decision.
 */
export function offsetsAt(prep: PreparedSwarm, level: number, t0: number, t1: number): Offsets {
  const cells = cellsOfLevel(level)
  const a = packSwarm(prep, cells, t0)
  const b = t1 === t0 ? a : packSwarm(prep, cells, t1)
  const n = prep.rows
  const unit = Float64Array.from(a.unit)
  const px = Float64Array.from(a.px)
  for (let k = 0; k < unit.length; k++) {
    if (a.unit[k] === b.unit[k] && a.px[k] === b.px[k]) continue
    const o0 = a.unit[k] * n * t0 + a.px[k]
    const slope = (b.unit[k] * n * t1 + b.px[k] - o0) / (t1 - t0)
    unit[k] = slope / n
    px[k] = o0 - slope * t0
  }
  return { unit, px }
}

/**
 * Every value placed with `cells` cells over the axis and a row thickness in content px.
 * Memoised per input, so the corners two neighbouring decisions share are packed once.
 */
export function packSwarm(prep: PreparedSwarm, cells: number, thickness: number): Packing {
  const key = `${cells}:${thickness}`
  const known = prep.packs.get(key)
  if (known) {
    // Most recent last, so the oldest goes first.
    prep.packs.delete(key)
    prep.packs.set(key, known)
    return known
  }
  const total = prep.drawn.length
  const n = prep.rows
  const cell = new Float64Array(total)
  const smooth = new Float64Array(total)
  // Cells of each value: values are sorted, so a cell is a run.
  for (let k = 0; k < total; k++) cell[k] = Math.min(Math.floor(prep.ratio[k] * cells), cells - 1)
  let peak = 0
  for (let i = 0; i < n; i++) {
    const end = prep.rowStart[i + 1]
    let runStart = prep.rowStart[i]
    let prevCell = Number.NaN
    let prevCount = 0
    while (runStart < end) {
      let runEnd = runStart + 1
      while (runEnd < end && cell[runEnd] === cell[runStart]) runEnd++
      let nextCount = 0
      if (runEnd < end && cell[runEnd] === cell[runStart] + 1) {
        let e = runEnd + 1
        while (e < end && cell[e] === cell[runEnd]) e++
        nextCount = e - runEnd
      }
      const count = runEnd - runStart
      const mean = (count + (prevCell === cell[runStart] - 1 ? prevCount : 0) + nextCount) / 3
      for (let k = runStart; k < runEnd; k++) smooth[k] = mean
      if (mean > peak) peak = mean
      prevCell = cell[runStart]
      prevCount = count
      runStart = runEnd
    }
  }
  const unit = new Float32Array(total)
  const px = new Float32Array(total)
  const spread = thickness / 2 - DOT_RADIUS
  const reference = peak || 1
  for (let i = 0; i < n && spread > 0; i++) {
    const end = prep.rowStart[i + 1]
    let runStart = prep.rowStart[i]
    while (runStart < end) {
      let runEnd = runStart + 1
      while (runEnd < end && cell[runEnd] === cell[runStart]) runEnd++
      const count = runEnd - runStart
      if (count > 1) {
        const share = Math.min(1, smooth[runStart] / reference)
        const earned = (2 * spread * share) / (count - 1)
        const stride = slotStride(count)
        const middle = (count - 1) / 2
        for (let k = 0; k < count; k++) {
          const d = ((k * stride) % count) - middle
          if (earned < DOT_PITCH) {
            // d * share * (thickness - 2r) / (count - 1), with thickness = DATA's length / n.
            unit[runStart + k] = (d * share) / ((count - 1) * n)
            px[runStart + k] = (-d * share * 2 * DOT_RADIUS) / (count - 1)
          } else {
            px[runStart + k] = d * DOT_PITCH
          }
        }
      }
      runStart = runEnd
    }
  }
  const packing = { unit, px }
  prep.packs.set(key, packing)
  if (prep.packs.size > PACK_MEMO) {
    const oldest = prep.packs.keys().next()
    if (!oldest.done) prep.packs.delete(oldest.value)
  }
  return packing
}
