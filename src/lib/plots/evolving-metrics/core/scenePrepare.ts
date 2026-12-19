// The Metric Timeline's input as typed arrays, once per input, and the overlay's fields. The
// transformer hands over one object per window (EvolvingMetricsWindow); they are read here once
// into parallel Float64Arrays, and nothing downstream touches the objects again.
//
// The heatmap does not depend on the plot's size: it is a value span field (exact window edges,
// the time-weighted mean of a pixel through the scale). The overlay's line density, band and mean
// are laid out in data space on a lattice matched to the data area's size (overlayLattice), so a
// line is one content pixel wide and the mean is sampled once per pixel at every zoom.
import { resolveScale } from '$lib/color/scale'
import { percentileSorted } from '$lib/metrics/core/numeric'
import { packValueSpans } from '$lib/render/kit/spans'
import type { ValueSpanField } from '$lib/render/scene'
import { timeTicks } from '$lib/render/chrome/axes'
import { FACE } from '$lib/render/chrome/tokens'
import type { NamesSpec } from '$lib/render/chrome/names'
import { heatScale, type HeatScale } from '$lib/render/chrome/legend'
import type { EvolvingMetricsInput } from './view'
import { memoByRef, memoKeyed } from '$lib/shared/memo'

/**
 * The overlay's lattice bounds: time columns over the timeline and value rows over the value axis.
 * The lattice follows the data area (overlayLattice); these keep it sane when the area is tiny or
 * huge. Past the cap a cell grows above a pixel (lines thicken a little in a deep zoom); below
 * the floor the grid pools by the largest value past one cell per pixel, so no line vanishes.
 */
export const OVERLAY_MIN = 64
export const OVERLAY_MAX_COLS = 4096
export const OVERLAY_MAX_ROWS = 2048
export const OVERLAY_MAX_CELLS = 1 << 22
/** Lattice steps per doubling of the data area: a cell is 1 to 2^(-1/4) content px, so lines keep their weight. */
const LATTICE_STEPS_PER_OCTAVE = 4

export interface Lattice {
  readonly cols: number
  readonly rows: number
}

/** The lattice size at or just above `px` content pixels, on a ladder of quarter octaves. */
function latticeAxis(px: number, max: number): number {
  const size = Math.max(px, OVERLAY_MIN)
  const step = Math.ceil(Math.log2(size) * LATTICE_STEPS_PER_OCTAVE - 1e-9)
  return Math.min(max, Math.ceil(Math.pow(2, step / LATTICE_STEPS_PER_OCTAVE)))
}

/**
 * The overlay's lattice for a data area of `width` by `height` content pixels: about one cell per
 * pixel, so each participant's line is one pixel wide at any size or zoom (no thinning when
 * zoomed in, no pooled thickening when zoomed out), stepped so a zoom rebuilds it rarely.
 */
export function overlayLattice(width: number, height: number): Lattice {
  let cols = latticeAxis(width, OVERLAY_MAX_COLS)
  let rows = latticeAxis(height, OVERLAY_MAX_ROWS)
  if (cols * rows > OVERLAY_MAX_CELLS) {
    const shrink = Math.sqrt(OVERLAY_MAX_CELLS / (cols * rows))
    cols = Math.max(OVERLAY_MIN, Math.floor(cols * shrink))
    rows = Math.max(OVERLAY_MIN, Math.floor(rows * shrink))
  }
  return { cols, rows }
}

export interface Series {
  /** Rows: participants in the transformer's order. */
  readonly n: number
  readonly ids: Int32Array
  readonly labels: readonly string[]
  /** Per row + 1: the windows of row p are [rowStart[p], rowStart[p + 1]). */
  readonly rowStart: Uint32Array
  /** Paint span, value and the window the value summarises, per window. */
  readonly start: Float64Array
  readonly end: Float64Array
  readonly value: Float64Array
  readonly windowStart: Float64Array
  readonly windowEnd: Float64Array
  /** The time axis: the timeline and the span mapped across the width (at least 1 ms). */
  readonly tMin: number
  readonly tMax: number
  readonly duration: number
  /** The time scale: its base (at or below every time drawn) and resolution. */
  readonly tBase: number
  readonly tTicks: number
  /** The value range the transformer reports, for the colour scale. */
  readonly valueMin: number
  readonly valueMax: number
  /** The overlay's value axis: 0 to the data max, extended below 0 when a value is negative. */
  readonly vLo: number
  readonly vHi: number
  readonly vTicks: number
  /** The heatmap's rows, names or indices. */
  readonly names: NamesSpec
}

export interface Heat extends HeatScale {
  /** One row per participant, every window with its value (NaN where the metric has none). */
  readonly field: ValueSpanField
}

/** The windows of every participant as parallel arrays; zero-copy over `data.packed` when present. */
export const seriesOf = (input: EvolvingMetricsInput): Series => seriesOfData(input.data)
const seriesOfData = memoByRef((data: EvolvingMetricsInput['data']): Series => {
  const tMin = data.timeline.minValue
  const tMax = data.timeline.maxValue
  const duration = Math.max(1, tMax - tMin)

  if (data.packed) {
    const p = data.packed
    const vLo = Math.min(0, p.value.length > 0 ? Math.min(0, data.valueMin) : 0)
    const top = Math.max(data.valueMax, 0)
    const vHi = top > vLo ? top : vLo + 1
    return {
      n: p.ids.length,
      ids: p.ids,
      labels: p.labels,
      rowStart: p.rowStart,
      start: p.start,
      end: p.end,
      value: p.value,
      windowStart: p.windowStart,
      windowEnd: p.windowEnd,
      tMin,
      tMax,
      duration,
      tBase: p.lowest,
      tTicks: timeTicks(p.highest - p.lowest),
      valueMin: data.valueMin,
      valueMax: data.valueMax,
      vLo,
      vHi,
      vTicks: Math.pow(2, Math.floor(Math.log2(2147483648 / (vHi - vLo)))),
      names: { side: 'left', labels: p.labels, centers: null, box: 0, title: 'Participant', face: FACE.REGULAR },
    }
  }

  const n = data.participants.length
  let total = 0
  for (const p of data.participants) total += p.windows.length
  const rowStart = new Uint32Array(n + 1)
  const start = new Float64Array(total)
  const end = new Float64Array(total)
  const value = new Float64Array(total)
  const windowStart = new Float64Array(total)
  const windowEnd = new Float64Array(total)
  const ids = new Int32Array(n)
  const labels: string[] = []
  let lowest = tMin
  let highest = tMin + duration
  let k = 0
  let vMin = Infinity
  let vMax = -Infinity
  for (let p = 0; p < n; p++) {
    const participant = data.participants[p]
    rowStart[p] = k
    ids[p] = participant.id
    labels.push(participant.label)
    for (const w of participant.windows) {
      start[k] = w.startMs
      end[k] = w.endMs
      value[k] = Number.isFinite(w.value) ? w.value : NaN
      windowStart[k] = w.windowStartMs
      windowEnd[k] = w.windowEndMs
      lowest = Math.min(lowest, w.startMs, w.windowStartMs)
      highest = Math.max(highest, w.endMs, w.windowEndMs)
      if (Number.isFinite(w.value)) {
        vMin = Math.min(vMin, w.value)
        vMax = Math.max(vMax, w.value)
      }
      k++
    }
  }
  rowStart[n] = k
  const vLo = Math.min(0, Number.isFinite(vMin) ? vMin : 0)
  const top = Math.max(data.valueMax, Number.isFinite(vMax) ? vMax : 0, 0)
  const vHi = top > vLo ? top : vLo + 1
  return {
    n, ids, labels, rowStart, start, end, value, windowStart, windowEnd,
    tMin, tMax, duration,
    tBase: lowest,
    tTicks: timeTicks(highest - lowest),
    valueMin: data.valueMin,
    valueMax: data.valueMax,
    vLo,
    vHi,
    vTicks: Math.pow(2, Math.floor(Math.log2(2147483648 / (vHi - vLo)))),
    names: { side: 'left', labels, centers: null, box: 0, title: 'Participant', face: FACE.REGULAR },
  }
})

/** The index of the window of row p that holds t (start inclusive, end exclusive), or -1. */
export function windowAt(s: Series, p: number, t: number): number {
  let lo = s.rowStart[p]
  let hi = s.rowStart[p + 1] - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (!(t >= s.start[mid])) hi = mid - 1
    else if (!(t < s.end[mid])) lo = mid + 1
    else return mid
  }
  return -1
}

/**
 * The heatmap: one value span row per participant, a segment per window at its exact paint span.
 * A pixel shows the time-weighted mean of the values under it through the scale, over the inactive
 * colour where no window is. Memoised by the input (the colour scale is a setting).
 */
const heatFieldOf = memoByRef((s: Series): ValueSpanField =>
  packValueSpans({ rowStart: s.rowStart, start: s.start, end: s.end, value: s.value, base: s.tBase, ticksPerUnit: s.tTicks })
)

/**
 * The heatmap: one value span row per participant, a segment per window at its exact paint span.
 * The packed span field is memoised on the underlying series so editing `colorScale` reuses it.
 */
export const heatOf = memoByRef((input: EvolvingMetricsInput): Heat => {
  const s = seriesOf(input)
  return { ...heatScale(resolveScale(input.settings.colorScale, 'ylorrd'), input.data.yAxisLabel, s.valueMin, 0, s.valueMax), field: heatFieldOf(s) }
})

// ---------------------------------------------------------------------------------------------
// The overlay, in data space: a cols x rows lattice over the timeline and the value axis
// ---------------------------------------------------------------------------------------------

export interface Overlay {
  readonly cols: number
  readonly rows: number
  /** Per cell, the opacity the participants' lines reach there: 1 - (1 - a)^n for n lines. */
  readonly density: Float32Array
  /** Lines that cross the most crowded cell. */
  readonly maxCount: number
  /** Samples of the mean, 25th and 75th percentile at the column centres. */
  readonly mean: Float32Array
  readonly p25: Float32Array
  readonly p75: Float32Array
  /** The interquartile band as a band field: points (x, 0 to 1) and its two lines (p75, then p25), 0 at the top. */
  readonly bandXs: Float32Array
  readonly bandYs: Float32Array
}

const OVERLAY_MEMO_SIZE = 4
const overlayCache = memoKeyed<Series, Overlay>(OVERLAY_MEMO_SIZE)
/** Scratch for countLines' per-cell line stamps, reused across lattices. */
let stampScratch = new Int32Array(0)

/**
 * The per-line opacity: 2.5 / sqrt(participants), within 0.06 to 0.5, so one line stays visible in
 * a large cohort while crowded places still build up to the full grey.
 */
export function lineAlpha(n: number): number {
  return Math.min(Math.max(2.5 / Math.sqrt(n), 0.06), 0.5)
}

/**
 * Counts the step lines crossing each cell, a line at most once per cell (a stroke covers a pixel
 * once however many of its segments cross it), over typed arrays.
 */
export function countLines(s: Series, cols: number, rows: number, counts: Int32Array): number {
  if (stampScratch.length < cols * rows) stampScratch = new Int32Array(cols * rows)
  const stamp = stampScratch.subarray(0, cols * rows)
  stamp.fill(0)
  counts.fill(0)
  const perMs = cols / s.duration
  const perValue = 1 / (s.vHi - s.vLo)
  let maxCount = 0
  const touch = (k: number, id: number) => {
    if (stamp[k] === id) return
    stamp[k] = id
    const c = ++counts[k]
    if (c > maxCount) maxCount = c
  }
  for (let p = 0; p < s.n; p++) {
    const id = p + 1
    let prevY = -1
    for (let k = s.rowStart[p]; k < s.rowStart[p + 1]; k++) {
      const gap = k > s.rowStart[p] && Math.abs(s.start[k] - s.end[k - 1]) > 0.5
      const x0 = (s.start[k] - s.tMin) * perMs
      const x1 = (s.end[k] - s.tMin) * perMs
      const yF = rows - (s.value[k] - s.vLo) * perValue * rows
      const xi0 = x0 <= 0 ? 0 : x0 >= cols ? cols - 1 : Math.floor(x0)
      const xi1 = x1 <= 0 ? 0 : x1 >= cols ? cols - 1 : Math.floor(x1)
      // A NaN value lands on row 0 as in the old raster (NaN comparisons fall through to the floor).
      const yi = yF <= 0 ? 0 : yF >= rows ? rows - 1 : Number.isNaN(yF) ? 0 : Math.floor(yF)
      if (k > s.rowStart[p] && !gap && prevY >= 0) {
        const a = Math.min(prevY, yi)
        const b = Math.max(prevY, yi)
        for (let y = a; y <= b; y++) touch(y * cols + xi0, id)
      }
      const xa = Math.min(xi0, xi1)
      const xb = Math.max(xi0, xi1)
      for (let x = xa; x <= xb; x++) touch(yi * cols + x, id)
      prevY = yi
    }
  }
  return maxCount
}

/** The cohort's mean and quartiles at `samples` instants, the centres of equal time columns. */
export function aggregates(s: Series, samples: number): { mean: Float32Array; p25: Float32Array; p75: Float32Array } {
  const mean = new Float32Array(samples).fill(NaN)
  const p25 = new Float32Array(samples).fill(NaN)
  const p75 = new Float32Array(samples).fill(NaN)
  const pointers = new Uint32Array(s.n)
  for (let p = 0; p < s.n; p++) pointers[p] = s.rowStart[p]
  const temp = new Float64Array(s.n)
  for (let i = 0; i < samples; i++) {
    const t = s.tMin + ((i + 0.5) / samples) * s.duration
    let m = 0
    for (let p = 0; p < s.n; p++) {
      let k = pointers[p]
      const last = s.rowStart[p + 1]
      while (k < last && s.end[k] <= t) k++
      pointers[p] = k
      if (k < last && s.start[k] <= t) temp[m++] = s.value[k]
    }
    if (m === 0) continue
    let sum = 0
    for (let j = 0; j < m; j++) sum += temp[j]
    mean[i] = sum / m
    // One contributor draws no band: a zero-height band reads as perfect agreement.
    if (m < 2) continue
    const sorted = temp.subarray(0, m).sort()
    p25[i] = percentileSorted(sorted, 0.25)
    p75[i] = percentileSorted(sorted, 0.75)
  }
  return { mean, p25, p75 }
}

/**
 * The band's polygon as two lines over shared points: each run of samples with both quartiles is
 * closed by a point of zero height at its first and last sample, so the band ends there as the old
 * polygon did, and nothing spans a gap.
 */
function bandLines(s: Series, p25: Float32Array, p75: Float32Array): { xs: Float32Array; ys: Float32Array } {
  const samples = p25.length
  const xs = new Float32Array(samples * 3)
  const top = new Float32Array(samples * 3)
  const bottom = new Float32Array(samples * 3)
  let n = 0
  const point = (i: number, hi: number, lo: number) => {
    xs[n] = (i + 0.5) / samples
    top[n] = (s.vHi - hi) / (s.vHi - s.vLo)
    bottom[n] = (s.vHi - lo) / (s.vHi - s.vLo)
    n++
  }
  const valid = (i: number) => i >= 0 && i < samples && !Number.isNaN(p25[i]) && !Number.isNaN(p75[i])
  for (let i = 0; i < samples; i++) {
    if (!valid(i)) continue
    const mid = (p25[i] + p75[i]) / 2
    if (!valid(i - 1)) point(i, mid, mid)
    point(i, p75[i], p25[i])
    if (!valid(i + 1)) point(i, mid, mid)
  }
  const ys = new Float32Array(n * 2)
  ys.set(top.subarray(0, n), 0)
  ys.set(bottom.subarray(0, n), n)
  return { xs: xs.slice(0, n), ys }
}

/** The overlay's density, band and mean on a lattice (overlayLattice); memoised per series and lattice. */
export function cohortOf(input: EvolvingMetricsInput, { cols, rows }: Lattice): Overlay {
  const s = seriesOf(input)
  return overlayCache(s, Float64Array.of(cols, rows), () => {
    const counts = new Int32Array(cols * rows)
    const maxCount = countLines(s, cols, rows, counts)
    const density = new Float32Array(counts.length)
    const alpha = lineAlpha(s.n)
    const byCount = new Float32Array(maxCount + 1)
    for (let c = 1; c <= maxCount; c++) byCount[c] = 1 - Math.pow(1 - alpha, c)
    for (let k = 0; k < counts.length; k++) density[k] = byCount[counts[k]]
    const { mean, p25, p75 } = aggregates(s, cols)
    const band = bandLines(s, p25, p75)
    return { cols, rows, density, maxCount, mean, p25, p75, bandXs: band.xs, bandYs: band.ys }
  })
}
