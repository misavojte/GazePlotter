/**
 * Metrics over a window of several spans (every occurrence of an event):
 * durations and counts are the sums over the spans, shares divide by the time
 * the spans cover, sequences (visits, transitions, recurrences) do not run on
 * from one span into the next, first-hit recipes read the first span only, a
 * recipe that compares one stretch of gaze has no value over several spans,
 * and the cache tells windows apart by their spans.
 */
import { describe, expect, it, vi } from 'vitest'
import { makeMultiParticipantEngine, makeTestEngine, span, testInstance } from './helpers/testEngine'
import { query, queryGroup, type MetricInstance, type Projection } from '../src/lib/metrics'
import { rqaScalarInBlocks } from '../src/lib/metrics/core/rqa'
import { refusesRange } from '../src/lib/metrics/core/dsl'
import { getMetric } from '../src/lib/metrics'
import { sharedRanges } from '../src/lib/data/engine/timeRange'
import type { DataEngine } from '../src/lib/data/engine/dataEngine.svelte'

const STIM = 1
const AOI1 = 0
const AOI2 = 1
const ANY = 4

// P0: AOI1 [0, 100], AOI2 [100, 200], AOI1 [200, 300], no AOI [340, 400]. Recording ends 400.
const SEGMENTS = [
  [0, 100, 0, 1],
  [100, 200, 0, 2],
  [200, 300, 0, 1],
  [340, 400, 0],
]
const engine = (): DataEngine => makeTestEngine([[], [SEGMENTS]])
function cellsOf(e: DataEngine) {
  if (!e.cells) throw new Error('no data')
  return e.cells
}

const vector = (baseId: string) => testInstance(baseId, { kind: 'identity-aoi-vector' }, { id: baseId })
function values(e: DataEngine, inst: MetricInstance, spans: Float64Array): readonly number[] {
  const r = query(inst, { engine: e, stimulusId: STIM, participantId: 0, spans })
  if (r.shape !== 'aoi-vector') throw new Error(`unexpected ${r.shape}`)
  return r.values
}
const two = Float64Array.of(0, 150, 250, 400)

describe('additive measures sum over the spans', () => {
  it('a count and a dwell over two spans equal the sums over each span alone', () => {
    for (const baseId of ['fixationCount', 'absoluteTime']) {
      const both = values(engine(), vector(baseId), two)
      const first = values(engine(), vector(baseId), span(0, 150))
      const second = values(engine(), vector(baseId), span(250, 400))
      expect(both, baseId).toEqual(both.map((_, i) => (Number.isNaN(first[i]) ? Number.NaN : first[i] + second[i])))
    }
    // Dwell clips to the spans: AOI1 100 + 50, AOI2 50; the gap [150, 250) left out.
    const dwell = values(engine(), vector('absoluteTime'), two)
    expect([dwell[AOI1], dwell[AOI2]]).toEqual([150, 50])
  })

  it('the time a window covers leaves the gaps out; a share of dwell reads the spans only', () => {
    const covered = (spans: Float64Array) => {
      const r = query(testInstance('trialDuration', { kind: 'identity-scalar' }), { engine: engine(), stimulusId: STIM, participantId: 0, spans })
      if (r.shape !== 'scalar') throw new Error(r.shape)
      return r.value
    }
    expect(covered(two)).toBe(300)
    // An open end closes at the recording end.
    expect(covered(Float64Array.of(0, 150, 250, Infinity))).toBe(300)
    // Dwell share: AOI1 150 of the 260 ms of fixation inside the spans.
    expect(values(engine(), vector('relativeTime'), two)[AOI1]).toBeCloseTo((150 / 260) * 100, 9)
  })
})

describe('sequences start again in each span', () => {
  // AOI1 [0, 100] then AOI1 [100, 200]: one visit over the trial, two over spans that part them.
  const repeat = () =>
    makeTestEngine([[], [[[0, 100, 0, 1], [100, 200, 0, 1], [200, 300, 0, 2]]]])
  const parted = Float64Array.of(0, 100, 100, 400)

  it('a visit does not continue from one span into the next', () => {
    expect(values(repeat(), vector('visitCount'), span(0))[AOI1]).toBe(1)
    expect(values(repeat(), vector('visitCount'), parted)[AOI1]).toBe(2)
  })

  it('a transition does not cross a span boundary', () => {
    const transitions = (spans: Float64Array) => {
      const r = query(testInstance('transitionCount', { kind: 'identity-aoi-pair-matrix' } as Projection), {
        engine: engine(), stimulusId: STIM, participantId: 0, spans,
      })
      if (r.shape !== 'aoi-pair-matrix') throw new Error(r.shape)
      return Array.from(r.matrix).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0)
    }
    // Over the trial AOI1 -> AOI2 -> AOI1 (and on to no AOI).
    const whole = transitions(span(0))
    // Spans [0, 150) and [250, 400): AOI1 -> AOI2 in the first, AOI1 -> no AOI in the second, none across.
    const parted = transitions(Float64Array.of(0, 150, 200, 400))
    expect(parted).toBeLessThan(whole)
  })

  it('a recurrence pairs fixations of one span only', () => {
    // A B A B: 4 of the 12 ordered pairs recur in one block (A with A, B with B).
    expect(rqaScalarInBlocks([0, 1, 0, 1], [0], 0, 4, 2, 'REC', -1)).toBeCloseTo(100 / 3, 9)
    // Spans A B | A B: no pair within a span recurs.
    expect(rqaScalarInBlocks([0, 1, 0, 1], [0, 2], 0, 4, 2, 'REC', -1)).toBe(-1)
    // A | A: no span holds a pair at all.
    expect(rqaScalarInBlocks([0, 0], [0, 1], 0, 2, 2, 'REC', -1)).toBeNaN()
  })
})

describe('first-hit measures read the first span only', () => {
  it('an AOI fixated in a later span only has no first fixation', () => {
    const ttff = values(engine(), vector('timeToFirstFixation'), Float64Array.of(100, 200, 250, 400))
    // AOI2 is fixated at the first span's start; AOI1 only in the second span.
    expect(ttff[AOI2]).toBe(0)
    expect(Number.isNaN(ttff[AOI1])).toBe(true)
    expect(getMetric('timeToFirstFixation')?.meta.firstSpanOnly).toBe(true)
  })
})

describe('a stretch of gaze per participant', () => {
  const pair = () => makeMultiParticipantEngine([
    [[0, 100, 0, 1], [100, 200, 0, 2], [300, 400, 0, 1]],
    [[0, 100, 0, 1], [100, 200, 0, 2], [300, 400, 0, 2]],
  ])
  const similarity = testInstance('scanpathLevenshteinSimilarity', { kind: 'identity-participant-pair-matrix' })

  it('is refused by a range over every occurrence, whatever the data holds', () => {
    const meta = getMetric('scanpathLevenshteinSimilarity')?.meta
    if (!meta) throw new Error('no metric')
    const every = { startEvent: 'Task', startOccurrence: 0 }
    const first = { startEvent: 'Task', startOccurrence: 1 }
    expect(refusesRange(meta, every)).toMatch(/one stretch of gaze/)
    expect(refusesRange(meta, first)).toBeNull()
    // One occurrence per participant: the same windows under both ranges.
    const windows = sharedRanges([0, 1], 0, 400)
    const e = pair()
    const refused = queryGroup(similarity, { engine: e, stimulusId: STIM, ranges: windows, range: every })
    if (refused.shape !== 'participant-pair-matrix') throw new Error(refused.shape)
    expect(Array.from(refused.matrix).every(Number.isNaN)).toBe(true)
    // Refusal never enters the cache: the same windows under the 1st occurrence have a value.
    const one = queryGroup(similarity, { engine: e, stimulusId: STIM, ranges: windows, range: first })
    if (one.shape !== 'participant-pair-matrix') throw new Error(one.shape)
    expect(one.matrix[1]).toBeGreaterThan(0)
  })
})

describe('the cache keys a result by its spans', () => {
  it('answers the same spans from the cache and computes other spans anew', () => {
    const e = engine()
    const first = values(e, vector('absoluteTime'), two)
    const spy = vi.spyOn(cellsOf(e), 'fixationRange')
    expect(values(e, vector('absoluteTime'), Float64Array.from(two))).toEqual(first)
    expect(spy).not.toHaveBeenCalled()
    const other = values(e, vector('absoluteTime'), Float64Array.of(0, 150, 260, 400))
    expect(spy).toHaveBeenCalled()
    expect(other[AOI1]).toBe(140)
    expect(other[ANY]).toBe(first[ANY] - 10)
  })
})
