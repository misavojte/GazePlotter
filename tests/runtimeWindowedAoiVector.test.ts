/**
 * Runtime tests for the windowed × aoi-vector projection path.
 *
 * `runTimeWindowed()` synthesizes `aoi-vector-timeseries` results when the
 * inner leaf emits aoi-vector. These tests verify the wiring end-to-end:
 *   - `query()` returns shape: 'aoi-vector-timeseries' with vectors[][]
 *   - per-window AOI values match the recipe's per-window finalize output
 *   - timeline carries window-start times in ms
 *   - empty time range → empty result
 *
 * Boundary semantics: a fixation crossing window boundaries contributes only
 * its IN-WINDOW PORTION (clippedDuration) to duration recipes. This matches
 * fractional-occupancy semantics and is required for windowed dwell-time
 * sums to be scientifically meaningful (any-overlap full duration would
 * inflate totals across overlapping windows).
 */
import { windowRows } from './helpers/results'
import { describe, it, expect } from 'vitest'
import {
  makeSingleParticipantEngine,
  makeMultiParticipantEngine,
  makeScope,
  testInstance,
} from './helpers/testEngine'
import type { DataEngine } from '../src/lib/data/engine/dataEngine.svelte'
import {
  query,
  queryGroup,
  resolveReduction,
  soundReductions,
  getMetric,
  type GroupScope,
  type MetricInstance,
  type Scope,
} from '../src/lib/metrics'
import { wholeRecording } from '../src/lib/data/engine/timeRange'
import { span } from './helpers/testEngine'
import { sharedRanges } from '../src/lib/data/engine/timeRange'

const STIM = 1
const PID = 0

// Slot layout (2 AOIs): 0=AOI1, 1=AOI2, 2=noAoi, 3=outside, 4=anyFixation
function windowedAoiVectorInst(
  baseId: string,
  windowSize = 100,
  stepSize = 100,
  reduction?: MetricInstance['reduction'],
): MetricInstance {
  return testInstance(baseId, {
    kind: 'windowed',
    window: { windowSize, stepSize },
    inner: { kind: 'identity-aoi-vector' },
  }, reduction ? { reduction } : {})
}

const scope = (engine: DataEngine, spans: Float64Array): Scope =>
  makeScope(engine, { spans })

describe('runTimeWindowed × identity-aoi-vector → aoi-vector-timeseries', () => {
  it('a zero window and step yields no windows instead of looping forever', () => {
    const engine = makeSingleParticipantEngine([[0, 100, 0, 1]])
    const result = query(windowedAoiVectorInst('absoluteTime', 0, 0), scope(engine, span(0, 300)))
    expect(result.shape).toBe('aoi-vector-timeseries')
    if (result.shape !== 'aoi-vector-timeseries') return
    expect(result.timeline).toEqual([])
    expect(windowRows(result)).toEqual([])
  })

  it('per-window aoi-vectors — fixations cleanly inside their windows', () => {
    // F1 [0,100] AOI1, F2 [100,200] AOI2, F3 [200,300] AOI1
    // windows: [0,100), [100,200), [200,300)
    // expected: AOI1 dur per window = [100, 0, 100]; AOI2 = [0, 100, 0]
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 2],
      [200, 300, 0, 1],
    ])
    const result = query(windowedAoiVectorInst('absoluteTime'), scope(engine, span(0, 300)))

    expect(result.shape).toBe('aoi-vector-timeseries')
    if (result.shape !== 'aoi-vector-timeseries') return
    expect(windowRows(result)).toHaveLength(3)
    expect(result.timeline).toEqual([0, 100, 200])
    // each vector is [AOI1, AOI2, noAoi, outside, anyFixation]
    expect(windowRows(result)[0][0]).toBe(100) // window 0: AOI1=100
    expect(windowRows(result)[0][1]).toBe(0)   // window 0: AOI2=0
    expect(windowRows(result)[1][0]).toBe(0)   // window 1: AOI1=0
    expect(windowRows(result)[1][1]).toBe(100) // window 1: AOI2=100
    expect(windowRows(result)[2][0]).toBe(100) // window 2: AOI1=100
    expect(windowRows(result)[2][1]).toBe(0)   // window 2: AOI2=0
  })

  it('the whole trial runs from time 0 to the recording end', () => {
    const engine = makeSingleParticipantEngine([[0, 100, 0, 1]])
    const result = query(windowedAoiVectorInst('absoluteTime'), scope(engine, wholeRecording()))

    expect(result.shape).toBe('aoi-vector-timeseries')
    if (result.shape !== 'aoi-vector-timeseries') return
    expect(result.timeline).toEqual([0])
    expect(windowRows(result)[0][0]).toBe(100)
  })

  it('a window shorter than one bin gives empty vectors and an empty timeline', () => {
    const engine = makeSingleParticipantEngine([[0, 100, 0, 1]])
    const result = query(windowedAoiVectorInst('absoluteTime'), scope(engine, span(0, 50)))

    expect(result.shape).toBe('aoi-vector-timeseries')
    if (result.shape !== 'aoi-vector-timeseries') return
    expect(windowRows(result)).toHaveLength(0)
    expect(result.timeline).toHaveLength(0)
  })

  it('slots field is populated from aoi-vector layout', () => {
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 2],
    ])
    const result = query(windowedAoiVectorInst('absoluteTime'), scope(engine, span(0, 200)))

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    // slot layout: 2 AOIs + noAoi + outside + anyFixation = 5 slots total
    expect(result.slots.totalSlots).toBe(5)
    expect(result.slots.noAoiSlot).toBe(2)
    expect(result.slots.anyFixationSlot).toBe(4)
  })

  it('cross-window fixation: clipped duration per window (fractional occupancy)', () => {
    // F1 [50, 250] AOI1 — spans windows [0,100), [100,200), [200,300)
    // absoluteTime uses clippedDuration = min(end, wEnd) - max(start, wStart):
    //   window [0,100):   min(250,100) - max(50,0)   = 50
    //   window [100,200): min(250,200) - max(50,100) = 100
    //   window [200,300): min(250,300) - max(50,200) = 50
    // Sum across windows = 200 = the fixation's actual duration (no double-counting).
    const engine = makeSingleParticipantEngine([[50, 250, 0, 1]])
    const result = query(windowedAoiVectorInst('absoluteTime'), scope(engine, span(0, 300)))

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result)).toHaveLength(3)
    expect(windowRows(result)[0][0]).toBe(50)
    expect(windowRows(result)[1][0]).toBe(100)
    expect(windowRows(result)[2][0]).toBe(50)
    // Sum across windows = original fixation duration
    const total = windowRows(result).reduce((s, v) => s + v[0], 0)
    expect(total).toBe(200)
  })

  it('fixationCount per AOI per window', () => {
    // F1 [0,50] AOI1, F2 [50,100] AOI2, F3 [100,150] AOI1
    // Window 100ms × 100ms step, range [0, 200]
    // window [0,100): F1+F2 → AOI1=1, AOI2=1
    // window [100,200): F3 → AOI1=1, AOI2=0
    const engine = makeSingleParticipantEngine([
      [0, 50, 0, 1],
      [50, 100, 0, 2],
      [100, 150, 0, 1],
    ])
    const result = query(windowedAoiVectorInst('fixationCount'), scope(engine, span(0, 200)))

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result)).toHaveLength(2)
    expect(windowRows(result)[0][0]).toBe(1) // window 0: AOI1 count=1
    expect(windowRows(result)[0][1]).toBe(1) // window 0: AOI2 count=1
    expect(windowRows(result)[1][0]).toBe(1) // window 1: AOI1 count=1
    expect(windowRows(result)[1][1]).toBe(0) // window 1: AOI2 count=0
  })

  it('provenance carries the windowed projection', () => {
    const engine = makeSingleParticipantEngine([[0, 100, 0, 1]])
    const inst = windowedAoiVectorInst('absoluteTime', 100, 100)
    const result = query(inst, scope(engine, span(0, 100)))

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(result.provenance.baseId).toBe('absoluteTime')
    expect(result.provenance.projection).toEqual(inst.projection)
  })

  it('windowed fixationCount: SW-RQA middle-fixation membership (per-window sums = unwindowed total)', () => {
    // F1 [50, 250] AOI1 — its midpoint is at t = 150, so it belongs to
    // window [100, 200) under the SW-RQA convention.
    //   window [0, 100):   midpoint 150 not in window → count = 0
    //   window [100, 200): midpoint 150 in window     → count = 1
    //   window [200, 300): midpoint 150 not in window → count = 0
    // Sum across windows = 1 = the unwindowed fixation count.
    //
    // (Status quo any-overlap would have given 1+1+1 = 3, treble-counting the
    // fixation. The SW-RQA correction makes per-window counts compose
    // cleanly to the unwindowed total — codified ET aggregation rule.)
    const engine = makeSingleParticipantEngine([[50, 250, 0, 1]])
    const result = query(
      windowedAoiVectorInst('fixationCount'),
      scope(engine, span(0, 300))
    )

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result)).toHaveLength(3)
    expect(windowRows(result)[0][0]).toBe(0) // [0,100): AOI1
    expect(windowRows(result)[1][0]).toBe(1) // [100,200): AOI1
    expect(windowRows(result)[2][0]).toBe(0) // [200,300): AOI1
    // anyFixation slot also obeys the rule.
    expect(windowRows(result)[0][4]).toBe(0)
    expect(windowRows(result)[1][4]).toBe(1)
    expect(windowRows(result)[2][4]).toBe(0)
    // Sum across windows = unwindowed count.
    const total = windowRows(result).reduce((s, v) => s + v[0], 0)
    expect(total).toBe(1)
  })

  it('windowed visitCount: SW-RQA middle-fixation membership applies to visit boundaries too', () => {
    // F1 [50, 250] AOI1 — single fixation, single visit. Its midpoint
    // (t=150) belongs to window [100, 200). Per-window visit counts:
    //   [0, 100):   0
    //   [100, 200): 1
    //   [200, 300): 0
    const engine = makeSingleParticipantEngine([[50, 250, 0, 1]])
    const result = query(
      windowedAoiVectorInst('visitCount'),
      scope(engine, span(0, 300))
    )

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result)).toHaveLength(3)
    expect(windowRows(result)[0][0]).toBe(0)
    expect(windowRows(result)[1][0]).toBe(1)
    expect(windowRows(result)[2][0]).toBe(0)
    const total = windowRows(result).reduce((s, v) => s + v[0], 0)
    expect(total).toBe(1)
  })

  it('windowed fixationDuration: ANY overlap counts the window, full duration for the value', () => {
    // F1 [50, 250] AOI1, duration 200 ms, spanning all three windows. Every
    // window the fixation covers reports it, at its FULL duration (200) — NOT
    // the clipped overlap. The mean describes "typical fixation length on this
    // AOI", not "typical overlap with the window".
    //
    // Midpoint membership (the rule for COUNTS, so they sum to the unwindowed
    // total) would leave [0,100) and [200,300) NaN — a HOLE in a window this
    // fixation plainly covers. A mean is intensive; it has no sum to protect.
    // Contrast the absoluteTime case below, which is additive and so clips.
    const engine = makeSingleParticipantEngine([[50, 250, 0, 1]])
    const result = query(
      windowedAoiVectorInst('fixationDuration'),
      scope(engine, span(0, 300))
    )

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result)).toHaveLength(3)
    expect(windowRows(result)[0][0]).toBe(200) // overlaps [0,100) — 50..100
    expect(windowRows(result)[1][0]).toBe(200) // covers [100,200) entirely
    expect(windowRows(result)[2][0]).toBe(200) // overlaps [200,300) — 200..250
  })

  it('windowed fixationDuration: a window with no fixation at all is still NaN', () => {
    // The refusal that matters is unchanged: no overlap means no measurement, so
    // the Metric Timeline leaves that span unpainted instead of holding a value.
    const engine = makeSingleParticipantEngine([[50, 150, 0, 1]])
    const result = query(
      windowedAoiVectorInst('fixationDuration'),
      scope(engine, span(0, 300))
    )

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result)[0][0]).toBe(100)                // overlaps [0,100)
    expect(windowRows(result)[1][0]).toBe(100)                // overlaps [100,200)
    expect(Number.isNaN(windowRows(result)[2][0])).toBe(true) // nothing in [200,300)
  })

  it('windowed fixated: an AOI covered for the whole window is fixated in it', () => {
    // Presence, so ANY overlap is a yes. Midpoint membership answered "not fixated"
    // for the outer two windows, i.e. 0% for an AOI under continuous gaze, which
    // deflates the noticed rate this metric exists to report.
    const engine = makeSingleParticipantEngine([[50, 250, 0, 1]])
    const result = query(windowedAoiVectorInst('fixated'), scope(engine, span(0, 300)))

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result).map(v => v[0])).toEqual([100, 100, 100])
  })

  it('windowed fixationCount stays midpoint-owned, so per-window counts still sum', () => {
    // The counterpart invariant: an indivisible event belongs to ONE window, so the
    // same fixture yields a single 1. This is what `windowMembership: 'own'` protects.
    const engine = makeSingleParticipantEngine([[50, 250, 0, 1]])
    const result = query(windowedAoiVectorInst('fixationCount'), scope(engine, span(0, 300)))

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    const counts = windowRows(result).map(v => v[0])
    expect(counts).toEqual([0, 1, 0])
    expect(counts.reduce((a, b) => a + b, 0)).toBe(1)
  })

  it('WindowFrame.duration matches legacy aoi-stream collector overlap math', () => {
    // Re-derives the load-bearing parity property from the recipe layer:
    // for the same fixture (F[50,250] AOI1, 100 ms windows), absoluteTime's
    // per-window contribution equals the in-window overlap exactly.
    // This is the *fractional sub-bin overlap* the legacy collector
    // computed via its diff/partial accumulators.
    const engine = makeSingleParticipantEngine([[50, 250, 0, 1]])
    const result = query(
      windowedAoiVectorInst('absoluteTime'),
      scope(engine, span(0, 300))
    )

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    // Window [0,100):   overlap = 100 - 50  = 50
    // Window [100,200): overlap = 200 - 100 = 100
    // Window [200,300): overlap = 250 - 200 = 50
    expect(windowRows(result)[0][0]).toBe(50)
    expect(windowRows(result)[1][0]).toBe(100)
    expect(windowRows(result)[2][0]).toBe(50)
  })
})

describe('queryGroup: windowed × aoi-vector cross-participant aggregation', () => {
  function groupScope(
    engine: any,
    participantIds: number[],
    start: number,
    end: number,
  ): GroupScope {
    return { engine, stimulusId: STIM, ranges: sharedRanges(participantIds, start, end), range: {} }
  }

  it('aggregates per-participant aoi-vector-timeseries via the recipe groupAggregation (default mean)', () => {
    // 3 full-length participants, each recording across the whole [0,200]
    // range (two 100 ms windows), so the per-participant data-end clamp is a
    // no-op — this isolates the mean-aggregation mechanism. fixationCount per
    // AOI per window is averaged across participants:
    //   P0, P1: AOI1 in both windows → AOI1 [1,1], AOI2 [0,0]
    //   P2:     AOI2 in both windows → AOI1 [0,0], AOI2 [1,1]
    // mean AOI1 = (1+1+0)/3 = 2/3 per window; mean AOI2 = 1/3 per window.
    const engine = makeMultiParticipantEngine([
      [[10, 90, 0, 1], [110, 200, 0, 1]], // P0: AOI1 in w0 (mid 50) & w1 (mid 155)
      [[10, 90, 0, 1], [110, 200, 0, 1]], // P1: AOI1 in both windows
      [[10, 90, 0, 2], [110, 200, 0, 2]], // P2: AOI2 in both windows
    ])
    const result = queryGroup(
      windowedAoiVectorInst('fixationCount'),
      groupScope(engine, [0, 1, 2], 0, 200),
    )

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result)).toHaveLength(2)
    for (let w = 0; w < 2; w++) {
      expect(windowRows(result)[w][0]).toBeCloseTo(2 / 3, 6) // AOI1
      expect(windowRows(result)[w][1]).toBeCloseTo(1 / 3, 6) // AOI2
    }
  })

  it('respects per-recipe groupAggregation: absoluteTime defaults to mean', () => {
    // Same full-length fixture, absoluteTime (dwell ms). Each fixation is
    // fully inside its window, so its clipped duration equals its full length
    // (80 ms in w0, 90 ms in w1). AOI1 dwell is averaged over the 3
    // participants (P2 contributes 0 ms to AOI1).
    const engine = makeMultiParticipantEngine([
      [[10, 90, 0, 1], [110, 200, 0, 1]], // P0: AOI1 80 ms + 90 ms
      [[10, 90, 0, 1], [110, 200, 0, 1]], // P1: AOI1 80 ms + 90 ms
      [[10, 90, 0, 2], [110, 200, 0, 2]], // P2: AOI2 (AOI1 = 0)
    ])
    const result = queryGroup(
      windowedAoiVectorInst('absoluteTime'),
      groupScope(engine, [0, 1, 2], 0, 200),
    )

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result)).toHaveLength(2)
    expect(windowRows(result)[0][0]).toBeCloseTo(160 / 3, 6) // AOI1 w0: (80+80+0)/3
    expect(windowRows(result)[1][0]).toBeCloseTo(180 / 3, 6) // AOI1 w1: (90+90+0)/3
  })

  it('threads result.slots so consumers never reconstruct slot layout', () => {
    const engine = makeMultiParticipantEngine([
      [[10, 80, 0, 1]],
      [[110, 180, 0, 1]],
    ])
    const result = queryGroup(
      windowedAoiVectorInst('fixationCount'),
      groupScope(engine, [0, 1], 0, 300),
    )
    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    // 2 AOIs + noAoi + outside + anyFixation = 5 slots. noAoiSlot = 2.
    expect(result.slots.totalSlots).toBe(5)
    expect(result.slots.noAoiSlot).toBe(2)
    expect(result.slots.anyFixationSlot).toBe(4)
  })

  it('falls back to participant max-end when group.timeEnd is unset', () => {
    const engine = makeMultiParticipantEngine([
      [[10, 80, 0, 1]],
      [[210, 280, 0, 1]],
    ])
    // No explicit timeEnd → runWindowedGroup falls back to max participant
    // end (~280) and computes 2 windows for 100 ms binning ([0,100) and
    // [100,200) — third window [200,300) needs end ≥ 300 to include).
    const result = queryGroup(
      windowedAoiVectorInst('fixationCount'),
      { engine, stimulusId: STIM, ranges: sharedRanges([0, 1]), range: {} },
    )
    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result).length).toBeGreaterThanOrEqual(2)
  })

  it('ragged-length recordings: a short participant does not dilute later windows toward zero', () => {
    // Two participants, 100 ms windows, requested range [0, 200] → 2 windows
    // ([0,100), [100,200)). AOI1 = slot 0, noAoi = slot 2, anyFixation = 4.
    //
    //   P0 (full-length): F[10,90] AOI1 (mid 50 → w0) + F[110,200] AOI1
    //                     (mid 155 → w1). Recording ends at 200 → fully
    //                     covers BOTH windows. AOI1 count = [1, 1].
    //   P1 (short):       F[10,100] AOI1 (mid 55 → w0) only. Recording ends
    //                     at 100 → fully covers w0, has NO data in w1.
    //                     AOI1 count = [1] (w1 absent).
    //
    // Window [0,100): both participants present → mean(1, 1) = 1.
    // Window [100,200): only P0 has data. The fix clamps P1's scan to its
    // own data-end (100), so P1 contributes NOTHING to w1 → mean(1) = 1.
    // WITHOUT the clamp, P1's empty w1 would finalize to a real 0 and the
    // mean would be (1 + 0) / 2 = 0.5 — silently-wrong dilution toward zero.
    const engine = makeMultiParticipantEngine([
      [[10, 90, 0, 1], [110, 200, 0, 1]], // P0: ends at 200
      [[10, 100, 0, 1]],                   // P1: ends at 100
    ])
    const result = queryGroup(
      windowedAoiVectorInst('fixationCount'),
      groupScope(engine, [0, 1], 0, 200),
    )

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result)).toHaveLength(2)
    // w0: both participants contribute 1.
    expect(windowRows(result)[0][0]).toBeCloseTo(1, 6) // AOI1
    expect(windowRows(result)[0][4]).toBeCloseTo(1, 6) // anyFixation
    // w1: P1's recording ended at 100, so only P0 (count 1) is averaged.
    // The mean is 1 — NOT 0.5 (which is what counting P1's empty window
    // as a real 0 would give).
    expect(windowRows(result)[1][0]).toBeCloseTo(1, 6) // AOI1 — undiluted
    expect(windowRows(result)[1][4]).toBeCloseTo(1, 6) // anyFixation — undiluted
  })

  it('per-instance reduction `sum` overrides the metric default and tapers the tail as the cohort drops out', () => {
    // The AOI Timeline starter pins `sum` on absoluteTime precisely so a window
    // reflects the COHORT TOTAL, which falls as participants stop recording —
    // unlike the recipe-default mean, which averages only the participants still
    // present and so never tapers (a late window with one straggler reads as
    // full height). Ragged fixture: P0 ends at 200, P1 ends at 100. AOI1 dwell:
    //   w0: P0 80 ms + P1 90 ms       sum = 170 ; mean = 85
    //   w1: P0 90 ms (P1 clamped out) sum =  90 ; mean = 90
    // → sum tapers 170 → 90; mean RISES 85 → 90, hiding the drop-off.
    const engine = makeMultiParticipantEngine([
      [[10, 90, 0, 1], [110, 200, 0, 1]], // P0: ends at 200
      [[10, 100, 0, 1]],                   // P1: ends at 100
    ])

    const summed = queryGroup(
      windowedAoiVectorInst('absoluteTime', 100, 100, 'sum'),
      groupScope(engine, [0, 1], 0, 200),
    )
    if (summed.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(summed)[0][0]).toBeCloseTo(170, 6) // w0 AOI1: 80 + 90
    expect(windowRows(summed)[1][0]).toBeCloseTo(90, 6)  // w1 AOI1: P0 only → tapers
    expect(windowRows(summed)[1][0]).toBeLessThan(windowRows(summed)[0][0])

    // Default (mean) on the SAME data does not taper — the contrast the fix targets.
    const meaned = queryGroup(
      windowedAoiVectorInst('absoluteTime'),
      groupScope(engine, [0, 1], 0, 200),
    )
    if (meaned.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(meaned)[0][0]).toBeCloseTo(85, 6)
    expect(windowRows(meaned)[1][0]).toBeCloseTo(90, 6)
    expect(windowRows(meaned)[1][0]).toBeGreaterThanOrEqual(windowRows(meaned)[0][0])
  })

  it('a per-instance `sum` override that is unsound for the metric falls back to its default reduction', () => {
    // relativeTime is `intensive`, so `sum` is not in its sound set (summing
    // per-participant shares is incoherent). A stale instance carrying `sum`
    // must not produce nonsense — `resolveReduction` clamps to the default
    // (mean), matching the un-overridden result. Request === result for sound
    // values; an unsound value resolves to the default, never silently between
    // two sound values.
    const engine = makeMultiParticipantEngine([
      [[10, 90, 0, 1], [110, 200, 0, 1]],
      [[10, 100, 0, 1]],
    ])
    const forced = queryGroup(
      windowedAoiVectorInst('relativeTime', 100, 100, 'sum'),
      groupScope(engine, [0, 1], 0, 200),
    )
    if (forced.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    // Falls back to mean: w1 is P0 only, 100% on AOI1 (not a summed 100+).
    expect(windowRows(forced)[1][0]).toBeCloseTo(100, 6)
  })

  it('ragged-length recordings: relativeTime tail is not diluted by absent participants', () => {
    // Same ragged fixture as above, but with relativeTime (%). An empty
    // window finalizes to all-zeros (total fixation time = 0 → share = 0),
    // so without the clamp the short participant's absent tail would drag
    // the percentage mean down too. With the clamp, w1 reflects only P0,
    // whose entire windowed dwell is on AOI1 → 100%.
    const engine = makeMultiParticipantEngine([
      [[10, 90, 0, 1], [110, 200, 0, 1]], // P0: ends at 200, all on AOI1
      [[10, 100, 0, 1]],                   // P1: ends at 100
    ])
    const result = queryGroup(
      windowedAoiVectorInst('relativeTime'),
      groupScope(engine, [0, 1], 0, 200),
    )

    if (result.shape !== 'aoi-vector-timeseries') throw new Error('wrong shape')
    expect(windowRows(result)).toHaveLength(2)
    // w1: only P0 present, 100% of its dwell on AOI1. A spurious 0 from P1
    // would have made this mean(100, 0) = 50.
    expect(windowRows(result)[1][0]).toBeCloseTo(100, 6)
  })

  it('relativeTime is intensive: `sum` is not sound and resolves to mean (shape-independent)', () => {
    // Cross-participant `sum` of percentages is incoherent (yields `≈ N · share`,
    // no physical meaning) regardless of windowing — each participant's value is
    // already a per-participant share. Soundness is a pure function of the
    // metric's class, with no shape dependence and no per-recipe callback.
    expect(soundReductions(getMetric('relativeTime')!.meta.measurementClass)).toEqual(['mean'])

    const windowed = {
      kind: 'windowed' as const,
      window: { windowSize: 100, stepSize: 100 },
      inner: { kind: 'identity-aoi-vector' as const },
    }
    const identity = { kind: 'identity-aoi-vector' as const }
    for (const projection of [windowed, identity]) {
      const inst = testInstance('relativeTime', projection, { id: 'x', reduction: 'sum' })
      expect(resolveReduction(inst)).toBe('mean')
    }
    // A sound override (absoluteTime is extensive) is honoured verbatim.
    expect(resolveReduction(
      testInstance('absoluteTime', { kind: 'identity-aoi-vector' }, { id: 'y', reduction: 'sum' })
    )).toBe('sum')
  })
})
