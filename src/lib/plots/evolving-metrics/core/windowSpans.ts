/**
 * Where a windowed value may be PAINTED, for one participant's series. Pure,
 * no engine, so every gap and edge case is unit-testable: no value is painted
 * over time it was not measured on.
 *
 * Both branches answer one question: over which ms is this value a supportable
 * statement? Cells are sorted and DISJOINT within a participant, which
 * `windowAt`'s binary search and the overlay's pointer walk both require.
 */
import { coveredTime } from '$lib/data/engine/timeRange'
import type { EvolvingMetricsWindow } from '../types'

function growF64(arr: Float64Array, cap: number): Float64Array {
  const next = new Float64Array(cap)
  next.set(arr)
  return next
}

function growI32(arr: Int32Array, cap: number): Int32Array {
  const next = new Int32Array(cap)
  next.set(arr)
  return next
}

/** Flat columnar accumulator for windowed spans across one or many participants. */
export class SpanBuffer {
  start: Float64Array
  end: Float64Array
  center: Float64Array
  value: Float64Array
  windowStart: Float64Array
  windowEnd: Float64Array
  length = 0

  constructor(initialCapacity = 64) {
    const cap = Math.max(16, initialCapacity)
    this.start = new Float64Array(cap)
    this.end = new Float64Array(cap)
    this.center = new Float64Array(cap)
    this.value = new Float64Array(cap)
    this.windowStart = new Float64Array(cap)
    this.windowEnd = new Float64Array(cap)
  }

  reset(): void {
    this.length = 0
  }

  push(startMs: number, endMs: number, centerMs: number, val: number, winStartMs: number, winEndMs: number): void {
    const k = this.length
    if (k === this.start.length) {
      const cap = k * 2
      this.start = growF64(this.start, cap)
      this.end = growF64(this.end, cap)
      this.center = growF64(this.center, cap)
      this.value = growF64(this.value, cap)
      this.windowStart = growF64(this.windowStart, cap)
      this.windowEnd = growF64(this.windowEnd, cap)
    }
    this.start[k] = startMs
    this.end[k] = endMs
    this.center[k] = centerMs
    this.value[k] = val
    this.windowStart[k] = winStartMs
    this.windowEnd[k] = winEndMs
    this.length = k + 1
  }

  toWindows(from = 0, to = this.length): EvolvingMetricsWindow[] {
    const out = new Array<EvolvingMetricsWindow>(to - from)
    for (let i = from; i < to; i++) {
      out[i - from] = {
        startMs: this.start[i],
        endMs: this.end[i],
        centerMs: this.center[i],
        value: this.value[i],
        windowStartMs: this.windowStart[i],
        windowEndMs: this.windowEnd[i],
      }
    }
    return out
  }
}

// Reusable scratch buffers so per-participant span resolution allocates zero arrays/objects.
let scratchCap = 0
let centersScratch = new Float64Array(0)
let startsScratch = new Float64Array(0)
let endsScratch = new Float64Array(0)
let notAfterScratch = new Float64Array(0)
let validIdxScratch = new Int32Array(0)

function ensureTimeScratch(n: number): void {
  if (scratchCap >= n) return
  scratchCap = Math.max(64, n, scratchCap * 2)
  centersScratch = new Float64Array(scratchCap)
  startsScratch = new Float64Array(scratchCap)
  endsScratch = new Float64Array(scratchCap)
  notAfterScratch = new Float64Array(scratchCap)
  validIdxScratch = new Int32Array(scratchCap)
}

/**
 * Appends time-windowed spans directly into `buf` (shifted by `-shift` when non-zero).
 *
 * Paint never leaves the window, and is narrowed further by the nearest DROPPED
 * window on each side. Runs of consecutive surviving windows are resolved together
 * so crowded boundary runs share available room in sequence rather than dropping
 * later measurements.
 */
export function appendTimeWindowSpans(
  buf: SpanBuffer,
  timeline: ArrayLike<number>,
  values: ArrayLike<number>,
  windowSize: number,
  shift = 0,
): void {
  const N = values.length
  if (N === 0) return
  ensureTimeScratch(N)
  const half = windowSize / 2
  const centers = centersScratch
  const starts = startsScratch
  const ends = endsScratch
  const notAfter = notAfterScratch
  const validIdx = validIdxScratch

  let validCount = 0
  for (let i = 0; i < N; i++) {
    starts[i] = -Infinity
    ends[i] = Infinity
    if (Number.isFinite(values[i])) {
      centers[i] = timeline[i] + half
      validIdx[validCount++] = i
    } else {
      centers[i] = NaN
    }
  }

  for (let k = 0; k < validCount; k++) {
    const i = validIdx[k]
    const c = centers[i]
    const hasPrev = k > 0
    const hasNext = k < validCount - 1
    if (hasPrev && hasNext) {
      starts[i] = (centers[validIdx[k - 1]] + c) / 2
      ends[i] = (c + centers[validIdx[k + 1]]) / 2
    } else if (hasNext) {
      const h = (centers[validIdx[k + 1]] - c) / 2
      starts[i] = c - h
      ends[i] = c + h
    } else if (hasPrev) {
      const h = (c - centers[validIdx[k - 1]]) / 2
      starts[i] = c - h
      ends[i] = c + h
    }
  }

  let latest = Infinity
  for (let i = N - 1; i >= 0; i--) {
    if (!Number.isFinite(centers[i])) latest = timeline[i]
    notAfter[i] = latest
  }

  const push = (k: number, startMs: number, endMs: number) => {
    const c = centers[k]
    buf.push(startMs - shift, endMs - shift, c - shift, values[k], c - half - shift, c + half - shift)
  }

  let notBefore = -Infinity
  let i = 0
  while (i < N) {
    if (!Number.isFinite(centers[i])) {
      notBefore = timeline[i] + windowSize
      i++
      continue
    }
    let j = i
    while (j + 1 < N && Number.isFinite(centers[j + 1])) j++

    const roomStart = Math.max(timeline[i], notBefore)
    const roomEnd = Math.min(timeline[j] + windowSize, notAfter[j])

    let fits = roomEnd > roomStart
    for (let k = i; k <= j && fits; k++) {
      const a = Math.max(starts[k], centers[k] - half)
      const b = Math.min(ends[k], centers[k] + half)
      if (!(b > a) || a < roomStart || b > roomEnd) fits = false
    }

    if (fits) {
      for (let k = i; k <= j; k++) {
        push(k, Math.max(starts[k], centers[k] - half), Math.min(ends[k], centers[k] + half))
      }
    } else if (roomEnd > roomStart) {
      const width = (roomEnd - roomStart) / (j - i + 1)
      for (let k = i; k <= j; k++) {
        push(k, roomStart + (k - i) * width, roomStart + (k - i + 1) * width)
      }
    }
    i = j + 1
  }
}

let fixCap = 0
let sampleMidFix = new Int32Array(0)
let sampleCenter = new Float64Array(0)
let sampleValue = new Float64Array(0)
let sampleWinStart = new Float64Array(0)
let sampleWinEnd = new Float64Array(0)

function ensureFixScratch(n: number): void {
  if (fixCap >= n) return
  fixCap = Math.max(64, n, fixCap * 2)
  sampleMidFix = new Int32Array(fixCap)
  sampleCenter = new Float64Array(fixCap)
  sampleValue = new Float64Array(fixCap)
  sampleWinStart = new Float64Array(fixCap)
  sampleWinEnd = new Float64Array(fixCap)
}

/**
 * Appends fixation-windowed spans directly into `buf`: sample-and-hold from the
 * middle fixation's onset, optionally mapped onto `coveredSpans` or shifted by `-shift`.
 */
export function appendFixationWindowSpans(
  buf: SpanBuffer,
  timeline: ArrayLike<number>,
  values: ArrayLike<number>,
  timestamps: ArrayLike<number>,
  endTimestamps: ArrayLike<number>,
  windowSize: number,
  stepFix: number,
  midOffset: number,
  shift = 0,
  coveredSpans?: Float64Array,
): void {
  const N = values.length
  const totalFix = timestamps.length
  if (N === 0 || totalFix === 0) return
  ensureFixScratch(N)

  let m = 0
  for (let i = 0; i < N; i++) {
    const v = values[i]
    if (!Number.isFinite(v)) continue
    const midFix = timeline[i] + midOffset
    if (midFix >= totalFix) continue
    const a = timestamps[midFix]
    const b = endTimestamps[midFix]
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue
    sampleMidFix[m] = midFix
    sampleCenter[m] = (a + b) / 2
    sampleValue[m] = v
    sampleWinStart[m] = timestamps[timeline[i]]
    sampleWinEnd[m] = endTimestamps[Math.min(totalFix - 1, timeline[i] + windowSize - 1)]
    m++
  }

  for (let k = 0; k < m; k++) {
    const midFix = sampleMidFix[k]
    const startMs = timestamps[midFix]
    const nextMid = midFix + stepFix
    const endMs = Math.min(
      k + 1 < m && sampleMidFix[k + 1] - midFix <= stepFix
        ? timestamps[sampleMidFix[k + 1]]
        : nextMid < totalFix
          ? timestamps[nextMid]
          : endTimestamps[midFix],
      sampleWinEnd[k],
    )
    if (!Number.isFinite(endMs) || endMs <= startMs) continue
    if (coveredSpans) {
      buf.push(
        coveredTime(coveredSpans, startMs),
        coveredTime(coveredSpans, endMs),
        coveredTime(coveredSpans, sampleCenter[k]),
        sampleValue[k],
        coveredTime(coveredSpans, sampleWinStart[k]),
        coveredTime(coveredSpans, sampleWinEnd[k]),
      )
    } else {
      buf.push(
        startMs - shift,
        endMs - shift,
        sampleCenter[k] - shift,
        sampleValue[k],
        sampleWinStart[k] - shift,
        sampleWinEnd[k] - shift,
      )
    }
  }
}

const unitBuf = new SpanBuffer(64)

export function timeWindowSpans(
  timeline: ArrayLike<number>,
  values: ArrayLike<number>,
  windowSize: number,
): EvolvingMetricsWindow[] {
  unitBuf.reset()
  appendTimeWindowSpans(unitBuf, timeline, values, windowSize)
  return unitBuf.toWindows()
}

export function fixationWindowSpans(
  timeline: ArrayLike<number>,
  values: ArrayLike<number>,
  timestamps: ArrayLike<number>,
  endTimestamps: ArrayLike<number>,
  windowSize: number,
  stepFix: number,
  midOffset: number,
): EvolvingMetricsWindow[] {
  unitBuf.reset()
  appendFixationWindowSpans(unitBuf, timeline, values, timestamps, endTimestamps, windowSize, stepFix, midOffset)
  return unitBuf.toWindows()
}
