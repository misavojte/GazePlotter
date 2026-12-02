/**
 * A PLAYBACK FRAME of a fixation map: the parked map's fixations re-weighted
 * to a time window, on the parked grid and the parked normalisation basis
 * (each participant's whole-range total W_j and N). So the accumulate run
 * grows into the parked map, its last frame is the parked map, and no frame
 * value exceeds the parked value at that point: the colour scale holds.
 *
 * Frames are built incrementally. For a window start, a fixation SETTLES once
 * its weight can no longer change as the playhead moves on (by duration: its
 * end is passed; by count: its midpoint is). A frame is then a base map of the
 * settled fixations, stamped once each in settle order, plus the few still in
 * progress at the playhead (at most one per participant). Moving forward
 * stamps only what settled since; moving back restores the nearest snapshot
 * of the base and stamps forward from it. Nothing is ever subtracted, so a
 * frame depends only on its window, never on how the playhead got there.
 */
import { fillWindowFrame, type WindowFrame } from '$lib/metrics/core/dsl'
import { OUTSIDE_REACH, stampFixations, stampReach } from '$lib/metrics/core/fixationDensity'
import type {
  FixationHeatmapAccumulate,
  FixationHeatmapData,
  FixationHeatmapNormalization,
} from '../types'

/** Memory the base snapshots of one plot may hold, and at most how many. */
const SNAPSHOT_BUDGET_BYTES = 32 * 1024 * 1024
const MAX_SNAPSHOTS = 64

/** The parked fixations in the two orders playback walks them in, per weighting. */
interface Orders {
  /** By the time each settles, and those times, ascending. */
  settle: Uint32Array
  settleAt: Float64Array
  /** By start, and the starts, ascending. */
  byStart: Uint32Array
  startAt: Float64Array
  /** The longest fixation: candidates for a window start no earlier than its start minus this. */
  longest: number
}

interface Snapshot {
  settled: number
  inBase: number
  values: Float32Array
  reach: Float32Array
}

/** Buffers and state reused across the frames of one parked map. */
export interface FrameScratch {
  parent: FixationHeatmapData | null
  accumulate: FixationHeatmapAccumulate | null
  orders: Orders | null
  /** The window start and normalisation the base is built for. */
  windowStart: number
  normalization: FixationHeatmapNormalization | null
  /** Settle-order position the base is stamped up to, and how many of those weigh anything. */
  settled: number
  inBase: number
  base: { values: Float32Array; reach: Float32Array }
  /** Frames built on this base: snapshots are kept only once a window start holds. */
  frames: number
  snapshots: Snapshot[]
  snapshotEvery: number
  /** Two of each output grid, so consecutive frames never alias. */
  values: [Float32Array, Float32Array]
  reach: [Float32Array, Float32Array]
  turn: 0 | 1
  /** A batch of fixations to stamp: position, weight. */
  batch: { xs: Float32Array; ys: Float32Array; ws: Float32Array }
}

export const createFrameScratch = (): FrameScratch => ({
  parent: null,
  accumulate: null,
  orders: null,
  windowStart: NaN,
  normalization: null,
  settled: 0,
  inBase: 0,
  base: { values: new Float32Array(0), reach: new Float32Array(0) },
  frames: 0,
  snapshots: [],
  snapshotEvery: Infinity,
  values: [new Float32Array(0), new Float32Array(0)],
  reach: [new Float32Array(0), new Float32Array(0)],
  turn: 0,
  batch: { xs: new Float32Array(0), ys: new Float32Array(0), ws: new Float32Array(0) },
})

/** First index in ascending `sorted` whose value is at least `v`. */
function lowerBound(sorted: Float64Array, v: number): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid] < v) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** First index in ascending `sorted` whose value is above `v`. */
function upperBound(sorted: Float64Array, v: number): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid] <= v) lo = mid + 1
    else hi = mid
  }
  return lo
}

function ordersOf(parent: FixationHeatmapData, byDuration: boolean): Orders {
  const { starts, ends } = parent
  const n = starts.length
  const settleTime = new Float64Array(n)
  let longest = 0
  for (let k = 0; k < n; k++) {
    const start = starts[k]
    const end = ends[k]
    settleTime[k] = byDuration || end === start ? end : (start + end) / 2
    if (end - start > longest) longest = end - start
  }
  const settle = Uint32Array.from({ length: n }, (_, k) => k).sort((a, b) => settleTime[a] - settleTime[b] || a - b)
  const byStart = Uint32Array.from({ length: n }, (_, k) => k).sort((a, b) => starts[a] - starts[b] || a - b)
  return {
    settle,
    settleAt: Float64Array.from(settle, k => settleTime[k]),
    byStart,
    startAt: Float64Array.from(byStart, k => starts[k]),
    longest,
  }
}

/** The fixation's normalised weight in the window: its clipped duration, or 1
 *  when its midpoint is inside (the parked map's rules); 0 outside. */
function weightIn(
  parent: FixationHeatmapData,
  k: number,
  windowStart: number,
  windowEnd: number,
  byDuration: boolean,
  share: boolean,
  frame: WindowFrame
): number {
  const start = parent.starts[k]
  const end = parent.ends[k]
  if (end <= windowStart || start >= windowEnd) return 0
  const midInWindow = fillWindowFrame(frame, start, end, windowStart, windowEnd)
  const w = byDuration ? frame.duration : midInWindow ? 1 : 0
  if (!(w > 0)) return 0
  const p = parent.participants[parent.participantIndex[k]]
  const N = parent.participants.length
  return Math.fround(share ? (100 * w) / p.total / N : w / N)
}

function batchOf(scratch: FrameScratch, size: number) {
  if (scratch.batch.xs.length < size) {
    const capacity = Math.max(size, 2 * scratch.batch.xs.length)
    scratch.batch = { xs: new Float32Array(capacity), ys: new Float32Array(capacity), ws: new Float32Array(capacity) }
  }
  return scratch.batch
}

/** Stamp settle-order fixations [from, to) into the base. */
function settleInto(scratch: FrameScratch, from: number, to: number, byDuration: boolean, share: boolean, frame: WindowFrame): void {
  const parent = scratch.parent!
  const { settle } = scratch.orders!
  const batch = batchOf(scratch, to - from)
  let count = 0
  for (let o = from; o < to; o++) {
    const k = settle[o]
    const w = weightIn(parent, k, scratch.windowStart, Infinity, byDuration, share, frame)
    if (w === 0) continue
    batch.xs[count] = parent.xs[k]
    batch.ys[count] = parent.ys[k]
    batch.ws[count] = w
    count++
  }
  const { grid, radius } = parent
  stampFixations(batch.xs, batch.ys, batch.ws, count, grid, radius, scratch.base.values)
  stampReach(batch.xs, batch.ys, batch.ws, count, grid, radius, scratch.base.values, scratch.base.reach)
  scratch.inBase += count
  scratch.settled = to
}

/** Bring the base to settle-order position `target`: from the nearest snapshot
 *  at or before it when that is closer than where the base stands, then by stamping. */
function advanceBase(scratch: FrameScratch, target: number, byDuration: boolean, share: boolean, frame: WindowFrame): void {
  let from: Snapshot | null = null
  for (const s of scratch.snapshots) if (s.settled <= target && (!from || s.settled > from.settled)) from = s
  if (target < scratch.settled || (from && from.settled > scratch.settled)) {
    if (from) {
      scratch.base.values.set(from.values)
      scratch.base.reach.set(from.reach)
      scratch.settled = from.settled
      scratch.inBase = from.inBase
    } else {
      resetBase(scratch)
    }
  }
  const every = scratch.snapshotEvery
  while (scratch.settled < target) {
    // Stop at each snapshot mark, so a seek back restores near it.
    const mark = scratch.frames > 1 && every < Infinity ? (Math.floor(scratch.settled / every) + 1) * every : Infinity
    const to = Math.min(target, mark)
    settleInto(scratch, scratch.settled, to, byDuration, share, frame)
    if (to === mark && !scratch.snapshots.some(s => s.settled === mark)) {
      scratch.snapshots.push({
        settled: mark,
        inBase: scratch.inBase,
        values: scratch.base.values.slice(),
        reach: scratch.base.reach.slice(),
      })
    }
  }
}

/** An empty base at the first fixation that can weigh anything from the window start. */
function resetBase(scratch: FrameScratch): void {
  scratch.base.values.fill(0)
  scratch.base.reach.fill(OUTSIDE_REACH)
  // Settled before the window start (by end, or by midpoint): weight 0 for good.
  const orders = scratch.orders!
  scratch.settled = lowerBound(orders.settleAt, scratch.windowStart)
  scratch.inBase = 0
}

/** Ready the scratch for this parked map, weighting and window start. */
function prepare(
  scratch: FrameScratch,
  parent: FixationHeatmapData,
  accumulate: FixationHeatmapAccumulate,
  normalization: FixationHeatmapNormalization,
  windowStart: number
): void {
  const cells = parent.grid.cols * parent.grid.rows
  if (scratch.parent !== parent || scratch.accumulate !== accumulate) {
    scratch.parent = parent
    scratch.accumulate = accumulate
    scratch.orders = ordersOf(parent, accumulate === 'duration')
    scratch.normalization = null
  }
  if (scratch.base.values.length !== cells) {
    scratch.base = { values: new Float32Array(cells), reach: new Float32Array(cells) }
    scratch.values = [new Float32Array(cells), new Float32Array(cells)]
    scratch.reach = [new Float32Array(cells), new Float32Array(cells)]
    scratch.normalization = null
  }
  if (scratch.normalization !== normalization || scratch.windowStart !== windowStart) {
    scratch.normalization = normalization
    scratch.windowStart = windowStart
    scratch.frames = 0
    scratch.snapshots = []
    const fit = Math.floor(SNAPSHOT_BUDGET_BYTES / (8 * cells))
    const count = Math.min(MAX_SNAPSHOTS, fit)
    scratch.snapshotEvery = count > 0 ? Math.max(1, Math.ceil(parent.xs.length / count)) : Infinity
    resetBase(scratch)
  }
  scratch.frames++
}

/**
 * The map of `parent`'s fixations inside `[windowStart, windowEnd]`: clipped
 * duration, or 1 when the midpoint is inside (the parked map's rules). An
 * empty or reversed window gives an empty map. The frame's fixation arrays
 * (xs, ys, raw, …) are filled on first read: playback without hover or
 * fixation dots never builds them.
 */
export function heatmapFrame(
  parent: FixationHeatmapData,
  windowStart: number,
  windowEnd: number,
  accumulate: FixationHeatmapAccumulate,
  normalization: FixationHeatmapNormalization,
  scratch: FrameScratch = createFrameScratch()
): FixationHeatmapData {
  const byDuration = accumulate === 'duration'
  const share = normalization === 'share'
  const empty = !(windowEnd > windowStart && windowEnd > 0)
  prepare(scratch, parent, accumulate, normalization, windowStart)
  const orders = scratch.orders!
  const frame: WindowFrame = { windowStart: 0, windowEnd: 0, start: 0, end: 0, duration: 0 }

  scratch.turn = scratch.turn === 0 ? 1 : 0
  const values = scratch.values[scratch.turn]
  const reach = scratch.reach[scratch.turn]
  let count = 0
  if (empty) {
    values.fill(0)
    reach.fill(OUTSIDE_REACH)
  } else {
    // Settled by the playhead: by end (at or before it), or by midpoint (before it).
    const target = byDuration ? upperBound(orders.settleAt, windowEnd) : lowerBound(orders.settleAt, windowEnd)
    advanceBase(scratch, target, byDuration, share, frame)
    values.set(scratch.base.values)
    reach.set(scratch.base.reach)
    count = scratch.inBase
    // In progress at the playhead: started before it, not yet ended (by duration only;
    // by count a fixation weighs nothing until it settles).
    if (byDuration) {
      const from = lowerBound(orders.startAt, windowEnd - orders.longest)
      const to = lowerBound(orders.startAt, windowEnd)
      const batch = batchOf(scratch, to - from)
      let partial = 0
      for (let o = from; o < to; o++) {
        const k = orders.byStart[o]
        if (parent.ends[k] <= windowEnd) continue
        const w = weightIn(parent, k, windowStart, windowEnd, byDuration, share, frame)
        if (w === 0) continue
        batch.xs[partial] = parent.xs[k]
        batch.ys[partial] = parent.ys[k]
        batch.ws[partial] = w
        partial++
      }
      stampFixations(batch.xs, batch.ys, batch.ws, partial, parent.grid, parent.radius, values)
      stampReach(batch.xs, batch.ys, batch.ws, partial, parent.grid, parent.radius, values, reach)
      count += partial
    }
  }
  let max = 0
  for (let c = 0; c < values.length; c++) if (values[c] > max) max = values[c]
  return frameData(parent, windowStart, windowEnd, byDuration, values, reach, max, count, empty)
}

/** The frame as map data; its fixation arrays are built on first read. */
function frameData(
  parent: FixationHeatmapData,
  windowStart: number,
  windowEnd: number,
  byDuration: boolean,
  values: Float32Array,
  reach: Float32Array,
  max: number,
  count: number,
  empty: boolean
): FixationHeatmapData {
  let fixations: Pick<FixationHeatmapData, 'xs' | 'ys' | 'raw' | 'starts' | 'ends' | 'participantIndex'> | null = null
  const fixationsOf = () => {
    if (fixations) return fixations
    const n = empty ? 0 : count
    const xs = new Float32Array(n)
    const ys = new Float32Array(n)
    const raw = new Float32Array(n)
    const starts = new Float64Array(n)
    const ends = new Float64Array(n)
    const participantIndex = new Uint32Array(n)
    const frame: WindowFrame = { windowStart: 0, windowEnd: 0, start: 0, end: 0, duration: 0 }
    let at = 0
    for (let k = 0; k < parent.xs.length && at < n; k++) {
      const start = parent.starts[k]
      const end = parent.ends[k]
      if (end <= windowStart || start >= windowEnd) continue
      const midInWindow = fillWindowFrame(frame, start, end, windowStart, windowEnd)
      const w = byDuration ? frame.duration : midInWindow ? 1 : 0
      if (!(w > 0)) continue
      xs[at] = parent.xs[k]
      ys[at] = parent.ys[k]
      raw[at] = w
      starts[at] = start
      ends[at] = end
      participantIndex[at] = parent.participantIndex[k]
      at++
    }
    fixations = { xs, ys, raw, starts, ends, participantIndex }
    return fixations
  }
  const data = { ...parent, values, reach, max, summary: { ...parent.summary, fixations: empty ? 0 : count } }
  for (const key of ['xs', 'ys', 'raw', 'starts', 'ends', 'participantIndex'] as const) {
    Object.defineProperty(data, key, { get: () => fixationsOf()[key], enumerable: true })
  }
  return data
}
