import { Float64Builder, Uint32Builder } from './builders'
import { buildPartGrid, gridCandidates } from './grid'
import { PartEvaluator } from './track'
import {
  type FixationUnits,
  type FrameTable,
  type GazeUnits,
  type HitBlock,
  type HitInput,
  type MediumExtent,
  type SampleUnits,
} from './types'
import { validateHitInput } from './validate'
import { medianSorted } from '$lib/metrics/core/numeric'

/**
 * The AOI hit kernel: which outline parts each gaze unit hits, as time
 * intervals, on one medium of one recording. Pure and synchronous; it runs
 * in a worker (hits.worker.ts) or inline when headless.
 *
 * Nothing is allocated per unit: per-part state lives in typed arrays sized
 * once, output goes to doubling builders, and runs are emitted in row order
 * so no sort is needed.
 */

/** Up to this many parts, each is tested with a box reject first; above it, still parts go through a CSR grid. */
export const BRUTE_FORCE_MAX_PARTS = 64

/** Collects whole-unit runs and partial entries in output order. */
class BlockWriter {
  readonly runs = new Uint32Builder()
  readonly partialRow = new Uint32Builder()
  readonly partialItem = new Uint32Builder()
  readonly partialT0 = new Float64Builder()
  readonly partialT1 = new Float64Builder()
  /** Per item: start of its newest run triplet in `runs`, or -1. */
  private readonly runSlot: Int32Array

  constructor(partCount: number) {
    this.runSlot = new Int32Array(partCount).fill(-1)
  }

  /** Row `row` hits `item` for its whole interval. Rows arrive ascending. */
  whole(row: number, item: number): void {
    const slot = this.runSlot[item]
    if (slot >= 0 && this.runs.get(slot + 1) === row) {
      this.runs.set(slot + 1, row + 1)
      return
    }
    this.runSlot[item] = this.runs.length
    this.runs.push3(row, row + 1, item)
  }

  partial(row: number, item: number, t0: number, t1: number): void {
    this.partialRow.push(row)
    this.partialItem.push(item)
    this.partialT0.push(t0)
    this.partialT1.push(t1)
  }
}

/**
 * The hit intervals of one (unit, part) pair in the frame grid, merged as
 * frames arrive. One instance is reused for every pair. The first interval
 * is held back until the unit ends, since it may turn out to be the whole
 * unit.
 */
class UnitIntervals {
  private row = 0
  private item = 0
  private count = 0
  private open = false
  private openStart = 0
  private openEnd = 0
  private firstStart = 0
  private firstEnd = 0

  constructor(private readonly writer: BlockWriter) {}

  begin(row: number, item: number): void {
    this.row = row
    this.item = item
    this.count = 0
    this.open = false
  }

  hit(start: number, end: number): void {
    if (this.open && this.openEnd === start) {
      this.openEnd = end
      return
    }
    this.close()
    this.open = true
    this.openStart = start
    this.openEnd = end
  }

  miss(): void {
    this.close()
  }

  /** Ends the pair: one interval equal to [t0, t1) is a whole-unit hit. */
  finish(t0: number, t1: number): void {
    this.close()
    if (this.count !== 1) return
    if (this.firstStart === t0 && this.firstEnd === t1) {
      this.writer.whole(this.row, this.item)
    } else {
      this.writer.partial(this.row, this.item, this.firstStart, this.firstEnd)
    }
  }

  private close(): void {
    if (!this.open) return
    this.open = false
    this.count++
    if (this.count === 1) {
      this.firstStart = this.openStart
      this.firstEnd = this.openEnd
      return
    }
    if (this.count === 2) {
      this.writer.partial(this.row, this.item, this.firstStart, this.firstEnd)
    }
    this.writer.partial(this.row, this.item, this.openStart, this.openEnd)
  }
}

/** Computes the hit block for one medium of one recording. Throws on input that breaks the contract. */
export function computeHits(input: HitInput): HitBlock {
  validateHitInput(input)
  const evaluator = new PartEvaluator(input.parts)
  const writer = new BlockWriter(input.parts.length)
  switch (input.mode) {
    case 'static':
      staticHits(input.units, input.extent, evaluator, writer)
      break
    case 'frameGrid':
      frameGridHits(input.units, input.frames, input.extent, evaluator, writer)
      break
    case 'samples':
      sampleHits(input.units, input.frames, input.extent, evaluator, writer)
      break
  }
  return {
    runs: writer.runs.finish(),
    partialRow: writer.partialRow.finish(),
    partialItem: writer.partialItem.finish(),
    partialT0: writer.partialT0.finish(),
    partialT1: writer.partialT1.finish(),
  }
}

/** Pictures: the whole unit counts when its point is inside. */
function staticHits(
  units: GazeUnits,
  extent: MediumExtent,
  evaluator: PartEvaluator,
  writer: BlockWriter
): void {
  const xs = units.x
  const ys = units.y
  const n = xs.length
  const liveBuilder = new Uint32Builder()
  for (let p = 0; p < evaluator.count; p++) {
    if (evaluator.locateStill(p)) liveBuilder.push(p)
  }
  const live = liveBuilder.finish()
  const m = live.length
  const boxes = new Float64Array(m * 4)
  for (let i = 0; i < m; i++) evaluator.writeCullBox(live[i], boxes, i * 4)

  if (m > BRUTE_FORCE_MAX_PARTS) {
    const grid = buildPartGrid(live, boxes)
    const candidates = new Uint32Array(m)
    for (let row = 0; row < n; row++) {
      const x = xs[row]
      const y = ys[row]
      if (!onMedium(x, y, extent)) continue
      const c = gridCandidates(grid, x, y, candidates)
      for (let k = 0; k < c; k++) {
        const p = candidates[k]
        if (evaluator.cullContains(p, x, y) && evaluator.contains(p, x, y)) {
          writer.whole(row, p)
        }
      }
    }
    return
  }

  for (let row = 0; row < n; row++) {
    const x = xs[row]
    const y = ys[row]
    if (!onMedium(x, y, extent)) continue
    for (let i = 0; i < m; i++) {
      const b = i * 4
      if (
        x >= boxes[b] &&
        x <= boxes[b + 2] &&
        y >= boxes[b + 1] &&
        y <= boxes[b + 3] &&
        evaluator.contains(live[i], x, y)
      ) {
        writer.whole(row, live[i])
      }
    }
  }
}

/**
 * Screen video, fixations: each frame the fixation overlaps is tested with
 * the part as it is at the frame's start. The fixation's overlap with the
 * part is the union of the hit frames, clipped to [t0, t1). A fixation of
 * zero length is tested on the frame shown at t0 and counts whole or not
 * at all.
 */
function frameGridHits(
  units: FixationUnits,
  frames: FrameTable,
  extent: MediumExtent,
  evaluator: PartEvaluator,
  writer: BlockWriter
): void {
  const starts = frames.startUs
  const frameCount = starts.length
  const mediaEnd = frames.mediaEndUs
  if (frameCount === 0) return
  const { t0: t0s, t1: t1s, x: xs, y: ys } = units
  const n = xs.length
  const parts = evaluator.count
  const intervals = new UnitIntervals(writer)
  let cursor = 0

  for (let row = 0; row < n; row++) {
    const t0 = t0s[row]
    const t1 = t1s[row]
    const x = xs[row]
    const y = ys[row]
    // Units are sorted by t0, so the frame cursor only moves forward.
    while (cursor + 1 < frameCount && starts[cursor + 1] <= t0) cursor++
    if (!onMedium(x, y, extent)) continue

    if (t1 === t0) {
      if (t0 < starts[0] || t0 >= mediaEnd) continue
      const frameStart = starts[cursor]
      for (let p = 0; p < parts; p++) {
        if (
          evaluator.locate(p, frameStart) &&
          evaluator.cullContains(p, x, y) &&
          evaluator.contains(p, x, y)
        ) {
          writer.whole(row, p)
        }
      }
      continue
    }

    const limit = t1 < mediaEnd ? t1 : mediaEnd
    const first = cursor
    let end = first
    while (end < frameCount && starts[end] < limit) end++
    if (end === first) continue
    const firstStart = starts[first]
    const lastStart = starts[end - 1]

    for (let p = 0; p < parts; p++) {
      if (!evaluator.mayContainDuring(p, firstStart, lastStart, x, y)) continue
      intervals.begin(row, p)
      for (let j = first; j < end; j++) {
        const frameStart = starts[j]
        const frameEnd = j + 1 < frameCount ? starts[j + 1] : mediaEnd
        const s = frameStart > t0 ? frameStart : t0
        const e = frameEnd < limit ? frameEnd : limit
        if (e <= s) continue
        if (
          evaluator.locate(p, frameStart) &&
          evaluator.cullContains(p, x, y) &&
          evaluator.contains(p, x, y)
        ) {
          intervals.hit(s, e)
        } else {
          intervals.miss()
        }
      }
      intervals.finish(t0, t1)
    }
  }
}

/**
 * Scene video, samples: each sample is tested with the part as it is at
 * the start of the frame shown at the sample's time. A hit covers the
 * sample's whole interval; consecutive hit samples form one run.
 */
function sampleHits(
  units: SampleUnits,
  frames: FrameTable,
  extent: MediumExtent,
  evaluator: PartEvaluator,
  writer: BlockWriter
): void {
  const starts = frames.startUs
  const frameCount = starts.length
  const mediaEnd = frames.mediaEndUs
  if (frameCount === 0) return
  const { timeUs, x: xs, y: ys } = units
  const n = xs.length
  const parts = evaluator.count
  // Each part's cull box on the shown frame; empty while it is absent.
  const boxes = new Float64Array(parts * 4)
  let shown = -1
  let cursor = 0

  for (let row = 0; row < n; row++) {
    const t = timeUs[row]
    const x = xs[row]
    const y = ys[row]
    if (!onMedium(x, y, extent)) continue
    if (t < starts[0] || t >= mediaEnd) continue
    while (cursor + 1 < frameCount && starts[cursor + 1] <= t) cursor++
    if (cursor !== shown) {
      shown = cursor
      for (let p = 0; p < parts; p++) {
        if (evaluator.locate(p, starts[cursor])) {
          evaluator.writeCullBox(p, boxes, p * 4)
        } else {
          boxes[p * 4] = Infinity
          boxes[p * 4 + 1] = Infinity
          boxes[p * 4 + 2] = -Infinity
          boxes[p * 4 + 3] = -Infinity
        }
      }
    }
    for (let p = 0; p < parts; p++) {
      const b = p * 4
      if (
        x >= boxes[b] &&
        x <= boxes[b + 2] &&
        y >= boxes[b + 1] &&
        y <= boxes[b + 3] &&
        evaluator.contains(p, x, y)
      ) {
        writer.whole(row, p)
      }
    }
  }
}

/**
 * Whether a point is on the medium: [0, width) x [0, height). False for a
 * missing point. Only units on the medium are tested against parts, so a
 * unit is an AOI hit, No AOI or Outside, never two of them: Outside wins
 * over an outline that extends past the edge.
 */
function onMedium(x: number, y: number, extent: MediumExtent): boolean {
  return x >= 0 && x < extent.width && y >= 0 && y < extent.height
}

/**
 * The end of each sample's interval: the next sample's time, at most
 * `maxGapUs` later; the last sample gets the median sample interval, capped
 * the same way. A lone sample gets a zero-length interval.
 */
export function sampleEnds(
  timeUs: Float64Array,
  maxGapUs: number
): Float64Array<ArrayBuffer> {
  const n = timeUs.length
  const ends = new Float64Array(n)
  if (n === 0) return ends
  for (let i = 0; i + 1 < n; i++) {
    const gap = timeUs[i + 1] - timeUs[i]
    ends[i] = timeUs[i] + (gap < maxGapUs ? gap : maxGapUs)
  }
  const median = medianStep(timeUs)
  ends[n - 1] = timeUs[n - 1] + (median < maxGapUs ? median : maxGapUs)
  return ends
}

/** The median of the steps between consecutive times; 0 below two times. */
function medianStep(timeUs: Float64Array): number {
  const steps = timeUs.length - 1
  if (steps < 1) return 0
  const sorted = new Float64Array(steps)
  for (let i = 0; i < steps; i++) sorted[i] = timeUs[i + 1] - timeUs[i]
  return medianSorted(sorted.sort())
}
