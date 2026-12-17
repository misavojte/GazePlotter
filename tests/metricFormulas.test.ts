import { joinAois, setGroups } from './helpers/aoiTable'
/**
 * Formula-level verification for every registered metric. Each test uses a
 * small synthetic dataset and asserts the metric's output against a hand-
 * computed expected value — not against what the code happens to do today.
 *
 * Behaviour-level coverage lives in `aoiComparisonDataCollection.test.ts`.
 */
import { describe, it, expect } from 'vitest'
import {
  makeGroupedAoiEngine,
  makeTestEngine,
  makeSingleParticipantEngine,
  makeMultiParticipantEngine,
  makeScope,
  testInstance,
  aoiTable,
} from './helpers/testEngine'
import {
  query,
  queryGroup,
  queryIndividualsAllSlots,
  type MetricInstance,
  type GroupScope,
} from '../src/lib/metrics'
import { reduceNumeric } from '../src/lib/metrics/core/numeric'
import { sharedRanges } from '../src/lib/data/engine/timeRange'

const STIM = 1
const PID = 0

// The RQA sequence [1,1,2,1,1]: AOI1, AOI1, AOI2, AOI1, AOI1 (slots [0,0,1,0,0]).
const RQA_SEQUENCE = [
  [0, 100, 0, 1],
  [100, 200, 0, 1],
  [200, 300, 0, 2],
  [300, 400, 0, 1],
  [400, 500, 0, 1],
]

// AOI1, AOI2, AOI1, AOI2: 3 transitions (AOI1 to AOI2 twice, AOI2 to AOI1 once).
const ABAB_SEQUENCE = [
  [0, 100, 0, 1],
  [100, 200, 0, 2],
  [200, 300, 0, 1],
  [300, 400, 0, 2],
]

// Slot layout (2 AOIs): 0=AOI1, 1=AOI2, 2=noAoi, 3=outside, 4=anyFixation

/**
 * Engine factory for high-AOI-cardinality stress tests. Generates `n` AOIs
 * with distinct names (so no grouping collapses occur) and lays them out at
 * raw ids 1..n, matching the convention of `createEngine` above.
 */
function createWideEngine(n: number, segmentsForPid: number[][]) {
  const { data, order } = aoiTable(Array.from({ length: n }, (_, i) => `AOI ${i + 1}`))
  return makeTestEngine([[], [segmentsForPid]], {
    aoiData: [[], data],
    aoiOrderVector: [[], order],
  })
}

function inst(baseId: string, params: Record<string, unknown> = {}): MetricInstance {
  // Tests focus on raw formulas — use aoi-vector identity as a safe default;
  // absoluteTime/etc. are aoi-vector and transition metrics explicitly override.
  return testInstance(baseId, baseId.startsWith('transition')
    ? { kind: 'identity-aoi-pair-matrix' }
    : baseId.startsWith('rqa')
      ? { kind: 'identity-scalar' }
      : { kind: 'identity-aoi-vector' }, { params })
}

function values(result: ReturnType<typeof query>): readonly number[] {
  if (result.shape === 'aoi-vector') return result.values
  if (result.shape === 'scalar') return [result.value]
  if (result.shape === 'aoi-pair-matrix') return result.matrix
  if (result.shape === 'participant-pair-matrix') return result.matrix
  if (result.shape === 'aoi-vector-timeseries') return Array.from(result.vectors)
  return result.values
}

function scalar(result: ReturnType<typeof query>): number {
  if (result.shape === 'scalar') return result.value
  throw new Error(`expected scalar result, got ${result.shape}`)
}

// ─── absoluteTime ───────────────────────────────────────────────────────────

describe('absoluteTime — Σ of fixation durations on the AOI', () => {
  it('multi-AOI fixation contributes its duration to BOTH overlapping AOIs', () => {
    // 3 fixations of 100ms: AOI1, [AOI1, AOI2], AOI2
    //   AOI1: 100 + 100 = 200
    //   AOI2: 100 + 100 = 200
    //   noAoi: 0
    //   anyFixation: 100 + 100 + 100 = 300 (each fixation counted once)
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 1, 2],
      [200, 300, 0, 2],
    ])
    const result = values(query(inst('absoluteTime'), makeScope(engine)))
    expect(result[0]).toBe(200)
    expect(result[1]).toBe(200)
    expect(result[2]).toBe(0)
    expect(result[4]).toBe(300)
  })
})

// ─── relativeTime ───────────────────────────────────────────────────────────

describe('relativeTime — (absolute / total fixation time) × 100', () => {
  it('non-overlapping AOIs + noAoi sum to 100%; anyFixation = 100%', () => {
    // 3 fixations of 100ms: AOI1, AOI2, noAoi
    //   total fixation time (anyFixation) = 300
    //   expected: AOI1=33.33, AOI2=33.33, noAoi=33.33, anyFixation=100
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 2],
      [200, 300, 0],
    ])
    const result = values(query(inst('relativeTime'), makeScope(engine)))
    expect(result[0]).toBeCloseTo(100 / 3, 6)
    expect(result[1]).toBeCloseTo(100 / 3, 6)
    expect(result[2]).toBeCloseTo(100 / 3, 6)
    expect(result[4]).toBe(100)
    expect(result[0] + result[1] + result[2]).toBeCloseTo(100, 6)
  })

  it('overlapping AOIs can push AOI sum above 100% (expected)', () => {
    // 1 fixation of 100ms in [AOI1, AOI2]
    //   AOI1=100, AOI2=100, noAoi=0, anyFixation=100
    //   relativeTime: AOI1=100, AOI2=100, noAoi=0, anyFixation=100
    const engine = makeSingleParticipantEngine([[0, 100, 0, 1, 2]])
    const result = values(query(inst('relativeTime'), makeScope(engine)))
    expect(result[0]).toBe(100)
    expect(result[1]).toBe(100)
    expect(result[2]).toBe(0)
    expect(result[4]).toBe(100)
  })

  it('zero fixations → NaN (0/0 is undefined, not a real 0%)', () => {
    // No gaze to normalise against: every slot is undefined, so the participant
    // drops out of cross-participant/window reduction instead of deflating it.
    const engine = makeSingleParticipantEngine([])
    const result = values(query(inst('relativeTime'), makeScope(engine)))
    expect(result[0]).toBeNaN()
    expect(result[4]).toBeNaN()
  })
})

// ─── fixationCount ──────────────────────────────────────────────────────────

describe('fixationCount — count of fixations landing in AOI', () => {
  it('counts per slot with overlaps and noAoi', () => {
    // 4 fixations: AOI1, [AOI1,AOI2], noAoi, AOI2
    //   AOI1=2, AOI2=2, noAoi=1, anyFixation=4
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 1, 2],
      [200, 300, 0],
      [300, 400, 0, 2],
    ])
    const result = values(query(inst('fixationCount'), makeScope(engine)))
    expect(result[0]).toBe(2)
    expect(result[1]).toBe(2)
    expect(result[2]).toBe(1)
    expect(result[4]).toBe(4)
  })
})

// ─── fixationDuration ───────────────────────────────────────────────────────

describe('fixationDuration — mean of per-fixation durations on AOI', () => {
  it('averages durations per slot; NaN when no fixations touch the slot', () => {
    // Fixations:
    //   100ms on AOI1, 300ms on AOI1, 200ms on AOI2
    //   mean AOI1 = 200, mean AOI2 = 200, noAoi = NaN, mean anyFixation = 200
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 400, 0, 1],
      [400, 600, 0, 2],
    ])
    const result = values(query(inst('fixationDuration'), makeScope(engine)))
    expect(result[0]).toBe(200)
    expect(result[1]).toBe(200)
    expect(Number.isNaN(result[2])).toBe(true)
    expect(result[4]).toBe(200)
  })
})

// ─── fixationDuration / visitDuration — summary statistic on the SUMMARY leaf ─

/**
 * An AOI-slot pick carrying a summary `statistic` — the ONE channel the
 * aoi-vector duration metrics offer, mirroring `movementDuration`'s
 * `pick-category`. The statistic collapses the slot's per-event sample inside
 * `finalize`, so it must be read off the SCALAR the pick produces; the raw
 * vector these recipes emit is the unmarked per-slot mean by construction.
 */
function pickAoiInst(
  baseId: string,
  slot: number,
  statistic?: 'mean' | 'median' | 'max' | 'min',
): MetricInstance {
  return testInstance(baseId, { kind: 'pick-aoi', aoiRef: { by: 'slot', slot }, ...(statistic ? { statistic } : {}) })
}

describe('fixationDuration — summary statistic on the pick (mean/median/max/min)', () => {
  // Three fixations on AOI1 with durations 100, 200, 600.
  //   mean = 300, median = 200, max = 600, min = 100.
  const engine = makeSingleParticipantEngine([
    [0, 100, 0, 1],
    [100, 300, 0, 1],
    [300, 900, 0, 1],
  ])
  it('defaults to mean (a pick with no statistic)', () => {
    expect(scalar(query(pickAoiInst('fixationDuration', 0), makeScope(engine)))).toBe(300)
  })
  it('median', () => {
    expect(scalar(query(pickAoiInst('fixationDuration', 0, 'median'), makeScope(engine)))).toBe(200)
  })
  it('max', () => {
    expect(scalar(query(pickAoiInst('fixationDuration', 0, 'max'), makeScope(engine)))).toBe(600)
  })
  it('min', () => {
    expect(scalar(query(pickAoiInst('fixationDuration', 0, 'min'), makeScope(engine)))).toBe(100)
  })
  it('the raw VECTOR is always the per-slot mean — it has no statistic to carry', () => {
    expect(values(query(inst('fixationDuration'), makeScope(engine)))[0]).toBe(300)
  })
  it('pick-any-fixation carries the statistic too (whole-stimulus summary)', () => {
    const anyPick = (statistic?: 'median' | 'max') =>
      testInstance('fixationDuration', { kind: 'pick-any-fixation', ...(statistic ? { statistic } : {}) })
    expect(scalar(query(anyPick(), makeScope(engine)))).toBe(300)
    expect(scalar(query(anyPick('median'), makeScope(engine)))).toBe(200)
    expect(scalar(query(anyPick('max'), makeScope(engine)))).toBe(600)
  })
})

describe('visitDuration — summary statistic on the pick', () => {
  // Three separate AOI1 visits (dwells 100, 200, 600), each broken by an AOI2 fixation.
  const engine = makeSingleParticipantEngine([
    [0, 100, 0, 1],
    [100, 200, 0, 2],
    [200, 400, 0, 1],
    [400, 500, 0, 2],
    [500, 1100, 0, 1],
  ])
  it('median of per-visit dwells', () => {
    expect(scalar(query(pickAoiInst('visitDuration', 0, 'median'), makeScope(engine)))).toBe(200)
  })
  it('mean by default', () => {
    expect(scalar(query(pickAoiInst('visitDuration', 0), makeScope(engine)))).toBe(300)
  })
})

// ─── visitCount ─────────────────────────────────────────────────────────────

describe('visitCount — distinct entries; consecutive-same = one visit', () => {
  it('consecutive fixations on same AOI collapse; re-entry counts again', () => {
    // Fixations: AOI1, AOI1, AOI2, AOI1
    //   AOI1 visits: {0-1}, {3} → 2 entries
    //   AOI2 visits: {2} → 1 entry
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 1],
      [200, 300, 0, 2],
      [300, 400, 0, 1],
    ])
    const result = values(query(inst('visitCount'), makeScope(engine)))
    expect(result[0]).toBe(2)
    expect(result[1]).toBe(1)
  })
})

// ─── visitDuration ──────────────────────────────────────────────────────────

describe('visitDuration — mean sum-of-durations per visit', () => {
  it('one visit sums all fixation durations; re-entries create new visits', () => {
    // Fixations: AOI1 (0-100), AOI1 (100-200), AOI2 (200-300), AOI1 (300-400)
    //   AOI1 visits: [200ms, 100ms] → mean 150
    //   AOI2 visits: [100ms] → mean 100
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 1],
      [200, 300, 0, 2],
      [300, 400, 0, 1],
    ])
    const result = values(query(inst('visitDuration'), makeScope(engine)))
    expect(result[0]).toBe(150)
    expect(result[1]).toBe(100)
    expect(queryIndividualsAllSlots(inst('visitDuration'), makeScope(engine))![0]).toEqual([200, 100])
  })

  it('defines the SAME visits as visitCount (cross-pin on the duplicated boundary logic)', () => {
    // visitCount and visitDuration each implement the visit-boundary state
    // machine (previousAois / setsMatch / no-AOI run collapsing) in their own
    // hot loop — sharing it via a per-fixation callback is forbidden (measured
    // ~15% slower and reverted), so the two definitions are pinned against
    // each other instead: a visit COUNT is by definition the number of closed
    // visits, so per slot it must equal visitDuration's individuals length.
    //
    // Unwindowed only: under windowing the two deliberately diverge
    // (visitCount midpoint-gates, visitDuration is any-overlap).
    const cases: Record<string, number[][]> = {
      're-entry': [
        [0, 100, 0, 1], [100, 200, 0, 1], [200, 300, 0, 2], [300, 400, 0, 1],
      ],
      'multi-AOI overlap': [
        [0, 100, 0, 1, 2], [100, 200, 0, 1], [200, 300, 0, 1, 2], [300, 400, 0, 2],
      ],
      'no-AOI runs collapse': [
        [0, 100, 0, 1], [100, 200, 0], [200, 300, 0], [300, 400, 0, 1], [400, 500, 0],
      ],
      'trailing open visit': [
        [0, 100, 0, 2], [100, 200, 0, 1], [200, 300, 0, 1],
      ],
      'zero-duration fixation': [[100, 100, 0, 1]],
    }
    // EVERY slot, anyFixation included: there a visit is a run of constant AOI
    // set, off-AOI runs counted like any other, so the two must agree there
    // too. (They did not until 2026-08-02: leaving an AOI for off-AOI
    // overwrote the open any-fixation visit instead of closing it, so the
    // whole-stimulus sample held only off-AOI runs.)
    for (const [name, segments] of Object.entries(cases)) {
      const engine = makeSingleParticipantEngine(segments)
      const counts = values(query(inst('visitCount'), makeScope(engine)))
      const samples = queryIndividualsAllSlots(inst('visitDuration'), makeScope(engine))!
      expect(
        samples.map(s => s.length),
        `visit definitions diverged on "${name}"`
      ).toEqual(counts.map(c => (Number.isFinite(c) ? c : 0)))
    }
  })

  it('any-fixation visits TILE the scan (durations sum to total fixation time)', () => {
    // The whole-stimulus visits partition the recording, so their durations
    // must sum to absoluteTime's any-fixation total. That is what makes
    // "Whole stimulus" a decomposition of the session rather than a filtered
    // subset, and it independently catches a dropped or double-counted visit.
    // Unbounded scope only: visitDuration accumulates raw fixation durations
    // while absoluteTime sums window-CLIPPED ones, so a bounded range differs
    // by construction.
    const cases: Record<string, number[][]> = {
      'AOI/off-AOI alternation': [
        [0, 100, 0, 1], [100, 200, 0], [200, 300, 0], [300, 400, 0, 1], [400, 500, 0],
      ],
      'multi-AOI overlap': [
        [0, 100, 0, 1, 2], [100, 200, 0, 1], [200, 250, 0], [250, 400, 0, 2],
      ],
      'no off-AOI at all': [
        [0, 100, 0, 2], [100, 200, 0, 1], [200, 300, 0, 1],
      ],
    }
    for (const [name, segments] of Object.entries(cases)) {
      const engine = makeSingleParticipantEngine(segments)
      const samples = queryIndividualsAllSlots(inst('visitDuration'), makeScope(engine))!
      const anyFixation = samples[samples.length - 1]
      const totalFixationTime = values(query(inst('absoluteTime'), makeScope(engine)))[4]
      expect(
        anyFixation.reduce((a, b) => a + b, 0),
        `any-fixation visits did not tile the scan on "${name}"`
      ).toBe(totalFixationTime)
    }
  })

  it('counts a trailing zero-duration visit (anyFixation = 0, not dropped to NaN)', () => {
    // A single zero-duration fixation on AOI1 is a real (degenerate) visit; it
    // must be flushed to the anyFixation aggregate as 0, not silently dropped,
    // so anyFixation summarises the same visits as the per-AOI slots.
    const engine = makeSingleParticipantEngine([[100, 100, 0, 1]])
    const result = values(query(inst('visitDuration'), makeScope(engine)))
    expect(result[0]).toBe(0) // AOI1 visit dwell = 0 (recorded)
    expect(result[4]).toBe(0) // anyFixation = 0 (counted), not NaN
  })
})

// ─── timeToFirstFixation ────────────────────────────────────────────────────

describe('timeToFirstFixation — segment start of first fixation on AOI', () => {
  it('returns the start time of the first matching fixation; NaN if never', () => {
    // Fixations: noAoi (0-50), AOI1 (50-150)
    //   ttff[AOI1] = 50, ttff[AOI2] = NaN, ttff[noAoi] = 0, ttff[anyFixation] = 0
    const engine = makeSingleParticipantEngine([
      [0, 50, 0],
      [50, 150, 0, 1],
    ])
    const result = values(query(inst('timeToFirstFixation'), makeScope(engine)))
    expect(result[0]).toBe(50)
    expect(Number.isNaN(result[1])).toBe(true)
    expect(result[2]).toBe(0)
    expect(result[4]).toBe(0)
  })
})

// ─── firstFixationDuration ──────────────────────────────────────────────────

describe('firstFixationDuration — duration of the first fixation on AOI', () => {
  it('captures the FIRST fixation duration only, not subsequent ones', () => {
    // Fixations: AOI1 (0-100, dur=100), AOI1 (200-500, dur=300)
    //   firstFixDur[AOI1] = 100 (not 200 = mean)
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [200, 500, 0, 1],
    ])
    const result = values(query(inst('firstFixationDuration'), makeScope(engine)))
    expect(result[0]).toBe(100)
    expect(Number.isNaN(result[1])).toBe(true)
  })
})

// ─── rqaRec ─────────────────────────────────────────────────────────────────

describe('rqaRec — REC% = 100 × 2R / (N(N−1))', () => {
  it('computes recurrence rate for sequence [1,1,2,1,1]', () => {
    // Single-AOI fixations: AOI1, AOI1, AOI2, AOI1, AOI1 → seq=[0,0,1,0,0] (slot indices)
    // Upper-triangle recurrent pairs (i<j, seq[i]==seq[j]):
    //   (0,1), (0,3), (0,4), (1,3), (1,4), (3,4) → R = 6, N = 5
    //   REC = 100 × 12 / 20 = 60%
    const engine = makeSingleParticipantEngine(RQA_SEQUENCE)
    expect(scalar(query(inst('rqaRec'), makeScope(engine)))).toBeCloseTo(60, 6)
  })

  it('returns 0% when no recurrences exist (all distinct AOIs)', () => {
    // Sequence [AOI1, AOI2] — no recurrent pairs
    //   REC should be 0, not NaN (REC=0 is a real fact, not missing data)
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 2],
    ])
    expect(scalar(query(inst('rqaRec'), makeScope(engine)))).toBe(0)
  })
})

// ─── rqaDet ─────────────────────────────────────────────────────────────────

describe('rqaDet — DET% = 100 × (points on diagonals ≥ L) / R', () => {
  it('computes determinism for sequence [1,1,2,1,1] with L_min=2', () => {
    // Same as rqaRec: R = 6.
    // Diagonal lines of length ≥ 2 in upper triangle (offset k = j - i):
    //   k=1: matrix values [1,0,0,1] → runs {1},{1}. None ≥ 2.
    //   k=2: [0,1,0] → runs {1}. None ≥ 2.
    //   k=3: [1,1] → run of length 2. DL += 2.
    //   k=4: [1] → length 1.
    // DL = 2
    // DET = 100 × 2 / 6 = 33.333…
    const engine = makeSingleParticipantEngine(RQA_SEQUENCE)
    expect(scalar(query(inst('rqaDet'), makeScope(engine)))).toBeCloseTo(100 / 3, 6)
  })
})

// ─── rqaLam ─────────────────────────────────────────────────────────────────

describe('rqaLam — LAM% = 100 × (HL + VL) / (2R); for symmetric matrix equals VL/R', () => {
  it('computes laminarity for sequence [1,1,2,1,1] with v_min=2', () => {
    // Same matrix as above. Horizontal runs of ≥ 2 in upper triangle:
    //   row 0 (cols 1,2,3,4): matrix [1,0,1,1] → run {cols 3,4} length 2. HL += 2.
    //   row 1 (cols 2,3,4): [0,1,1] → run length 2. HL += 2.
    //   rows 2,3: no runs ≥ 2.
    //   HL = 4
    // Vertical runs of ≥ 2:
    //   col 3 (rows 0,1,2): [1,1,0] → length 2. VL += 2.
    //   col 4 (rows 0,1,2,3): [1,1,0,1] → length 2 then 1. VL += 2.
    //   VL = 4
    // LAM = 100 × (4 + 4) / (2 × 6) = 66.666…
    // Equivalently VL/R = 4/6 = 66.67% — confirms the symmetric identity.
    const engine = makeSingleParticipantEngine(RQA_SEQUENCE)
    expect(scalar(query(inst('rqaLam'), makeScope(engine)))).toBeCloseTo(200 / 3, 6)
  })
})

// ─── transitionCount ────────────────────────────────────────────────────────

describe('transitionCount — count of AOI transitions (fixation pairs or visit changes)', () => {
  it('fixation mode: every consecutive pair counts', () => {
    // Fixations: AOI1, AOI1, AOI2. 2 consecutive pairs: AOI1→AOI1, AOI1→AOI2.
    // Matrix size = 4 (2 AOIs, No AOI, Outside): index = slot. Row-major [from × size + to].
    //   AOI1→AOI1 (0→0): matrix[0*4+0] = 1
    //   AOI1→AOI2 (0→1): matrix[0*4+1] = 1
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 1],
      [200, 300, 0, 2],
    ])
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    expect(result[0 * 4 + 0]).toBe(1) // AOI1 → AOI1 (consecutive same)
    expect(result[0 * 4 + 1]).toBe(1) // AOI1 → AOI2
    expect(result[1 * 4 + 0]).toBe(0) // AOI2 → AOI1 (didn't happen)
  })

  it('visit mode: AOI-stable consecutive pairs are skipped', () => {
    // Same fixations. Consecutive-same (AOI1→AOI1) is a continuation, not a transition.
    //   Only AOI1→AOI2 counts.
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 1],
      [200, 300, 0, 2],
    ])
    const result = values(query(inst('transitionCount', { mode: 'visit' }), makeScope(engine)))
    expect(result[0 * 4 + 0]).toBe(0) // no self-transition in visit mode
    expect(result[0 * 4 + 1]).toBe(1) // AOI1 → AOI2 (the real transition)
  })

  it('reduction sum (the extensive default for counts) — queryGroup adds per-participant counts', () => {
    // Two participants, each with 1 AOI1→AOI2 transition.
    //   per-participant matrix[0, 1] = 1
    //   Sum across participants → matrix[0, 1] = 2
    //   (Default 'mean' would give 1, which is WRONG for counts.)
    const engine = makeMultiParticipantEngine([
      [[0, 100, 0, 1], [100, 200, 0, 2]],
      [[0, 100, 0, 1], [100, 200, 0, 2]],
    ])
    const groupScope: GroupScope = {
      engine: engine,
      stimulusId: STIM,
      ranges: sharedRanges([0, 1]), range: {},
    }
    const result = queryGroup(inst('transitionCount', { mode: 'fixation' }), groupScope)
    expect(result.shape).toBe('aoi-pair-matrix')
    if (result.shape !== 'aoi-pair-matrix') throw new Error('expected pair matrix')
    expect(result.matrix[0 * 4 + 1]).toBe(2)
  })
})

describe('queryGroup — aggregate-aoi reduces each participant\'s own extreme', () => {
  // Participant A: AOI1 ×3, AOI2 ×1. Participant B: the reverse.
  //   per-participant max across AOIs = 3 and 3 (the winning AOI differs)
  //   mean of those = 3; the mean vector [2, 2] would wrongly give 2
  //   sum of those = 6; the summed vector [4, 4] would wrongly give 4
  const engine = makeMultiParticipantEngine([
    [[0, 100, 0, 1], [100, 200, 0, 1], [200, 300, 0, 1], [300, 400, 0, 2]],
    [[0, 100, 0, 2], [100, 200, 0, 2], [200, 300, 0, 2], [300, 400, 0, 1]],
  ])
  const groupScope: GroupScope = { engine, stimulusId: STIM, ranges: sharedRanges([0, 1]), range: {} }
  const mostFixated = (over: Partial<MetricInstance> = {}) =>
    testInstance('fixationCount', { kind: 'aggregate-aoi', reducer: 'max' }, over)

  it('mean: the mean of per-participant maxima, not the maximum of the mean vector', () => {
    const perParticipant = [0, 1].map(pid =>
      scalar(query(mostFixated(), makeScope(engine, { participantId: pid }))))
    expect(perParticipant).toEqual([3, 3])
    expect(scalar(queryGroup(mostFixated(), groupScope))).toBe(3)
  })

  it('sum: the cohort total of per-participant maxima', () => {
    expect(scalar(queryGroup(mostFixated({ reduction: 'sum' }), groupScope))).toBe(6)
  })
})

// ─── transitionCount: high-AOI-cardinality stress ─────────────────────────

describe('transitionCount — 130-AOI cascade (high cardinality stress)', () => {
  it('fixation mode: cascading A→B→C…→AOI130 produces 129 unique-pair transitions, each count 1', () => {
    // 130 unique AOIs, 130 fixations: fixation i lands in raw AOI (i+1).
    // raw id i+1 → slot i (aoiLookup), so transitions: 0→1, 1→2, …, 128→129.
    // Matrix size = 132 (130 AOIs, No AOI, Outside): index = slot.
    const N = 130
    const segs: number[][] = []
    for (let i = 0; i < N; i++) segs.push([i * 100, (i + 1) * 100, 0, i + 1])
    const engine = createWideEngine(N, segs)
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    const size = N + 2
    for (let i = 0; i < N - 1; i++) {
      expect(result[i * size + (i + 1)]).toBe(1)
    }
    // No self-transitions, no reverse transitions.
    let total = 0
    for (let i = 0; i < size * size; i++) if (Number.isFinite(result[i])) total += result[i]
    expect(total).toBe(N - 1)
  })

  it('fixation mode: outside→outside self-transitions accumulate across consecutive No-AOI fixations', () => {
    // 5 consecutive No-AOI fixations sandwiched between two real-AOI fixations.
    // Expected transitions:
    //   AOI1 → outside (1)
    //   outside → outside (4)   ← the cell we suspect drops to zero on AdVolution
    //   outside → AOI2 (1)
    const N = 130
    const segs: number[][] = []
    segs.push([0, 100, 0, 1])
    for (let i = 0; i < 5; i++) segs.push([(i + 1) * 100, (i + 2) * 100, 0]) // no AOI
    segs.push([600, 700, 0, 2])
    const engine = createWideEngine(N, segs)
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    const size = N + 2
    const outside = N // outsideSlot index
    expect(result[0 * size + outside]).toBe(1)            // AOI1 → outside
    expect(result[outside * size + outside]).toBe(4)      // outside → outside  (CRITICAL)
    expect(result[outside * size + 1]).toBe(1)            // outside → AOI2
  })

  it('fixation mode: cascade interleaved with 2 No-AOI fixations between each real AOI', () => {
    // Sequence: A1, _, _, A2, _, _, A3, …, A130
    // For each AOI block i (i in 1..N-1):
    //   AOI_i → outside (1)
    //   outside → outside (1)
    //   outside → AOI_{i+1} (1)
    // Per AOI, single fixation → exactly 1 in-edge (from outside) and 1 out-edge (to outside),
    // except AOI 1 has only an out-edge and AOI N only an in-edge.
    // outside self-transitions: N-1.
    const N = 130
    const segs: number[][] = []
    let t = 0
    for (let i = 1; i <= N; i++) {
      segs.push([t, t + 100, 0, i]); t += 100
      if (i < N) {
        segs.push([t, t + 100, 0]); t += 100
        segs.push([t, t + 100, 0]); t += 100
      }
    }
    const engine = createWideEngine(N, segs)
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    const size = N + 2
    const outside = N

    // (outside, outside) self-transitions = N - 1
    expect(result[outside * size + outside]).toBe(N - 1)

    // Each AOI 1..N-1 has exactly one out-edge to outside
    for (let i = 0; i < N - 1; i++) {
      expect(result[i * size + outside]).toBe(1)
    }
    // Each AOI 2..N has exactly one in-edge from outside
    for (let i = 1; i < N; i++) {
      expect(result[outside * size + i]).toBe(1)
    }
    // AOI N has no out-edge; AOI 1 has no in-edge
    expect(result[(N - 1) * size + outside]).toBe(0)
    expect(result[outside * size + 0]).toBe(0)

    // No direct AOI→AOI transitions at all
    for (let from = 0; from < N; from++) {
      for (let to = 0; to < N; to++) {
        expect(result[from * size + to]).toBe(0)
      }
    }

    // Total transitions: (N-1) AOI→outside + (N-1) outside→outside + (N-1) outside→AOI = 3(N-1)
    let total = 0
    for (let i = 0; i < size * size; i++) if (Number.isFinite(result[i])) total += result[i]
    expect(total).toBe(3 * (N - 1))
  })

  it('fixation mode: AOI grouping by shared display name — 130 raw AOIs grouped into 65 reps', () => {
    // 130 raw AOIs, paired so raw (2k-1) and raw (2k) point at one AOI → both map to its slot k-1.
    // 65 AOIs total. We fire ONE fixation per raw AOI (all 130), alternating
    // pair members (raw 1, then raw 2, then raw 3, raw 4, …). Both members of a pair
    // resolve to the same slot (k-1), so consecutive same-slot fixation pairs produce
    // a slot self-transition (k-1 → k-1). Pair transitions then jump to the next rep.
    //
    // Sequence (slots): 0, 0, 1, 1, 2, 2, …, 64, 64
    // Fixation-mode transitions:
    //   - 65 self-transitions on diagonal (0→0, 1→1, …, 64→64)
    //   - 64 jumps between consecutive reps (0→1, 1→2, …, 63→64)
    // Total: 65 + 64 = 129 transitions.
    const numGroups = 65
    const groupSize = 2
    const totalRaw = numGroups * groupSize // 130
    // Raw id i (1-based) is in group floor((i - 1) / groupSize), 0..64.
    const { data: aoiData, order } = aoiTable(
      Array.from({ length: totalRaw }, (_, j) => `Group ${Math.floor(j / groupSize) + 1}`)
    )
    const segs: number[][] = []
    for (let i = 1; i <= totalRaw; i++) {
      segs.push([(i - 1) * 100, i * 100, 0, i])
    }
    // The fixture maps each raw id to the slot of the AOI its row points at:
    // raw 1,2 → 0 ;  raw 3,4 → 1 ;  …  raw (2k-1), 2k → k-1.
    const engine = makeTestEngine([[], [segs]], {
      aoiData: [[], aoiData],
      aoiOrderVector: [[], order],
    })
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    const size = numGroups + 2 // 67

    // Self-transitions on the diagonal: every adjacent pair-member fires one
    for (let k = 0; k < numGroups; k++) {
      expect(result[k * size + k]).toBe(1)
    }
    // Forward jumps between consecutive reps
    for (let k = 0; k < numGroups - 1; k++) {
      expect(result[k * size + (k + 1)]).toBe(1)
    }
    let total = 0
    for (let i = 0; i < size * size; i++) if (Number.isFinite(result[i])) total += result[i]
    expect(total).toBe(numGroups + (numGroups - 1)) // 65 + 64 = 129
  })

  it('REAL READER: 130 unique AOIs cascade — full AoiGroupReader.updateMap path', () => {
    const N = 130
    const names = Array.from({ length: N }, (_, i) => `AOI ${i + 1}`)
    const segs: number[][] = []
    for (let i = 0; i < N; i++) segs.push([i * 100, (i + 1) * 100, 0, i + 1])
    const engine = makeGroupedAoiEngine(names, segs)
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    const size = N + 2
    for (let i = 0; i < N - 1; i++) {
      expect(result[i * size + (i + 1)]).toBe(1)
    }
    let total = 0
    for (let i = 0; i < size * size; i++) if (Number.isFinite(result[i])) total += result[i]
    expect(total).toBe(N - 1)
  })

  it('REAL READER: 40 AOIs, AdVolution-like interleaved cascade A1, _, _, A2, _, _, …', () => {
    // Matches the user's reported symptom shape exactly: single fixation per
    // real AOI, separated by runs of consecutive No-AOI fixations.
    const N = 40
    const names = Array.from({ length: N }, (_, i) => `AOI ${i + 1}`)
    const segs: number[][] = []
    let t = 0
    for (let i = 1; i <= N; i++) {
      segs.push([t, t + 100, 0, i]); t += 100
      if (i < N) {
        segs.push([t, t + 100, 0]); t += 100
        segs.push([t, t + 100, 0]); t += 100
      }
    }
    const engine = makeGroupedAoiEngine(names, segs)
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    const size = N + 2
    const outside = N

    // CRITICAL: the cell the user reports as zero in AdVolution
    expect(result[outside * size + outside]).toBe(N - 1)

    for (let i = 0; i < N - 1; i++) {
      expect(result[i * size + outside]).toBe(1)        // AOI_i → outside
    }
    for (let i = 1; i < N; i++) {
      expect(result[outside * size + i]).toBe(1)        // outside → AOI_{i+1}
    }
  })

  it('REAL READER: grouping by shared display name — 130 raw AOIs in 65 named pairs', () => {
    // Each pair shares a display name → AoiGroupReader.updateMap collapses follower
    // to representative via sharedMap. Fixation sequence visits ALL 130 raw ids
    // in order: raw1, raw2, raw3, …, raw130.
    // Slot sequence (after grouping): 0, 0, 1, 1, 2, 2, …, 64, 64.
    // → 65 self-transitions + 64 forward jumps = 129 total.
    const numGroups = 65
    const groupSize = 2
    const totalRaw = numGroups * groupSize
    const names: string[] = []
    for (let i = 0; i < totalRaw; i++) {
      const groupIdx = Math.floor(i / groupSize)
      names.push(`Group ${groupIdx + 1}`)
    }
    const segs: number[][] = []
    for (let i = 1; i <= totalRaw; i++) segs.push([(i - 1) * 100, i * 100, 0, i])

    const engine = makeGroupedAoiEngine(names, segs)
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    const size = numGroups + 2

    for (let k = 0; k < numGroups; k++) {
      expect(result[k * size + k]).toBe(1)              // diagonal: pair self-transition
    }
    for (let k = 0; k < numGroups - 1; k++) {
      expect(result[k * size + (k + 1)]).toBe(1)        // forward jump to next rep
    }
    let total = 0
    for (let i = 0; i < size * size; i++) if (Number.isFinite(result[i])) total += result[i]
    expect(total).toBe(numGroups + (numGroups - 1))
  })

  it('REAL READER: out-of-selection AOIs become outside fixations in the transition matrix', () => {
    // 40 unique AOIs; a per-plot SELECTION keeps every name except raws 10..20.
    // Sequence: AOI 5, AOI 12, AOI 15, AOI 18, AOI 25 — the 3 out-of-selection
    // fixations collapse to outside (slot index = selected-aoi-count). Expected
    // fixation-mode transitions: AOI5 → outside, outside → outside (×2),
    // outside → AOI25.
    const N = 40
    const names = Array.from({ length: N }, (_, i) => `AOI ${i + 1}`)
    // Raw id r carries the name `AOI r`; drop raws 10..20 from the selection.
    const keptNames = names.filter((_, i) => i + 1 < 10 || i + 1 > 20)
    const segs: number[][] = [
      [0, 100, 0, 5],
      [100, 200, 0, 12],
      [200, 300, 0, 15],
      [300, 400, 0, 18],
      [400, 500, 0, 25],
    ]
    const engine = makeGroupedAoiEngine(names, segs)
    setGroups(engine, [{ id: 7, name: 'Keep', members: keptNames }])
    const result = values(
      query(inst('transitionCount', { mode: 'fixation' }), {
        ...makeScope(engine),
        aoiSelectionId: 7,
      })
    )

    // Selected AOI count = 40 - 11 (dropped) = 29; outside = 29.
    const selectedCount = keptNames.length
    const size = selectedCount + 2
    const outside = selectedCount

    // Slots follow the narrowed order (raws 1..9, 21..40):
    // raw 5 = slot 4; raw 25 = slot 9 + (25-21) = 13.
    const slot5 = 4
    const slot25 = 13

    expect(result[slot5 * size + outside]).toBe(1)
    expect(result[outside * size + outside]).toBe(2)
    expect(result[outside * size + slot25]).toBe(1)

    // No direct AOI5 → AOI25 leak
    expect(result[slot5 * size + slot25]).toBe(0)

    let total = 0
    for (let i = 0; i < size * size; i++) if (Number.isFinite(result[i])) total += result[i]
    expect(total).toBe(4) // 1 + 2 + 1
  })

  it('REAL READER: 50,000 fixation sequence with No-AOI runs (long-recording stress)', () => {
    // Simulates a 1h+ recording: ~50k fixations, mix of real AOIs and No-AOI.
    // Pattern: every 7th fixation lands in an AOI; the rest are No-AOI.
    // This exercises the long-sequence path without timing flakiness.
    const N = 40
    const names = Array.from({ length: N }, (_, i) => `AOI ${i + 1}`)
    const totalFix = 50_000
    const segs: number[][] = []
    let prevAoiSlot = -1
    let expectedOutsideSelf = 0
    let expectedAoiToOutside = 0
    let expectedOutsideToAoi = 0
    let wasOutside = false
    for (let i = 0; i < totalFix; i++) {
      const isAoi = (i % 7 === 0)
      if (isAoi) {
        const rawId = (i / 7 % N) + 1
        segs.push([i * 100, (i + 1) * 100, 0, rawId])
        if (wasOutside) expectedOutsideToAoi++
        prevAoiSlot = rawId - 1
        wasOutside = false
      } else {
        segs.push([i * 100, (i + 1) * 100, 0])
        if (wasOutside) expectedOutsideSelf++
        else if (prevAoiSlot >= 0) expectedAoiToOutside++
        wasOutside = true
      }
    }
    const engine = makeGroupedAoiEngine(names, segs)
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    const size = N + 2
    const outside = N
    expect(result[outside * size + outside]).toBe(expectedOutsideSelf)
    let aoiToOutSum = 0
    let outToAoiSum = 0
    for (let i = 0; i < N; i++) {
      aoiToOutSum += result[i * size + outside]
      outToAoiSum += result[outside * size + i]
    }
    expect(aoiToOutSum).toBe(expectedAoiToOutside)
    expect(outToAoiSum).toBe(expectedOutsideToAoi)
  })

  it('REAL READER: non-zero category segments are skipped (saccades between fixations)', () => {
    // Sequence: AOI1 (fix), saccade (cat=1, with AOI 99), AOI1 (fix), saccade, NoAoi (fix), saccade, NoAoi (fix)
    // Saccades MUST be skipped (getSegmentCategory !== FIXATION_CATEGORY_ID continue).
    // Expected fixation-mode transitions from the surviving fixations [AOI1, AOI1, _, _]:
    //   AOI1 → AOI1 (1)
    //   AOI1 → outside (1)
    //   outside → outside (1)
    const N = 40
    const names = Array.from({ length: N }, (_, i) => `AOI ${i + 1}`)
    const segs: number[][] = [
      [0, 100, 0, 1],      // fixation AOI1
      [100, 150, 1, 99],   // saccade  cat=1 (should be skipped). raw 99 doesn't exist, but category check fires first.
      [150, 250, 0, 1],    // fixation AOI1
      [250, 300, 1],       // saccade
      [300, 400, 0],       // fixation no-AOI
      [400, 450, 1],       // saccade
      [450, 550, 0],       // fixation no-AOI
    ]
    // Need to fix the raw 99 issue: AoiGroupReader.getAoiMapping throws for out-of-range raw ids.
    // For saccades, getRawAois IS called but only if the segment passes the category filter.
    // So this should be safe. But to be defensive, use a valid raw id (1) for the saccade.
    segs[1][3] = 1
    const engine = makeGroupedAoiEngine(names, segs)
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    const size = N + 2
    const outside = N
    expect(result[0 * size + 0]).toBe(1)            // AOI1 → AOI1
    expect(result[0 * size + outside]).toBe(1)      // AOI1 → outside
    expect(result[outside * size + outside]).toBe(1) // outside → outside
    let total = 0
    for (let i = 0; i < size * size; i++) if (Number.isFinite(result[i])) total += result[i]
    expect(total).toBe(3)
  })

  it('STALE-CACHE: structural AOI rename (in-place updateMap) invalidates cached metric', () => {
    // Different invalidation path: the user keeps the dataset loaded but
    // renames an AOI into an existing group. The modal commit re-runs
    // AoiGroupReader.updateMap() with the new metadata — same reader, but
    // the groupPool is rewritten so the AOI→slot resolution changes. The
    // metric result must reflect that, not return the cached pre-edit vector.
    //
    // Mechanism: updateMap() bumps AoiGroupReader.version, which is folded
    // into the metric cache key, so the next lookup misses → fresh compute.

    const engine = makeGroupedAoiEngine(
      ['AOI 1', 'AOI 2', 'AOI 3'],
      [
        [0, 100, 0, 1],
        [100, 200, 0, 2],
        [200, 300, 0, 3],
        [300, 400, 0, 1],
      ],
    )
    const fixCount = inst('fixationCount')

    // Phase 1: three distinct AOIs.
    const before = values(query(fixCount, makeScope(engine)))
    // slots 0..2 = AOIs, 3 = noAoi, 4 = outside, 5 = anyFixation. Counts: [2, 1, 1, 0, 0, 4].
    expect(before[0]).toBe(2)
    expect(before[1]).toBe(1)
    expect(before[2]).toBe(1)
    expect(before[3]).toBe(0)

    // Phase 2: join 'AOI 2' into 'AOI 1' through the engine's AOI edit, as
    // the join command does: raw 2 labels AOI 1, and AOI 2 leaves the catalog.
    joinAois(engine, ['AOI 2'], 'AOI 1')

    const after = values(query(fixCount, makeScope(engine)))
    // AOI 2's fixation now counts into the merged 'AOI 1' group; the
    // (now-2-AOI) layout is slots 0..1 = AOI 1, AOI 3; slot 2 = noAoi;
    // slot 3 = outside; slot 4 = anyFixation. Counts: [3, 1, 0, 0, 4]. Length 5 (was 6).
    expect(after.length).toBe(5)
    expect(after[0]).toBe(3)            // AOI 1 absorbs AOI 2's fixation
    expect(after[1]).toBe(1)            // AOI 3 (moved from slot 2 to slot 1)
    expect(after[2]).toBe(0)            // noAoi
    expect(after[4]).toBe(4)            // anyFixation
  })

  it('STALE-CACHE REPRO: demo-loaded-first → AdVolution serves stale demo matrix', () => {
    // Reproduces production: app boots with demo data, user views the
    // transition matrix in fixation mode (the default) → result cached against
    // the DataEngine instance. User then loads AdVolution → loadDataset
    // mutates the engine in place (same JS object, new reader/metadata).
    // Re-querying the SAME scope hits the WeakMap cache and returns the DEMO
    // matrix — wrong shape and wrong values for AdVolution.
    //
    // Visit mode escapes because in production the user typically views it
    // for the first time AFTER loading AdVolution → no pre-existing cache
    // entry under that params key.

    // --- Phase 1: "demo" — 2 AOIs, view fixation transitions (NOT visit) ---
    const engine = makeGroupedAoiEngine(
      ['AOI 1', 'AOI 2'],
      [
        [0, 100, 0, 1],
        [100, 200, 0, 2],
      ],
    )
    const fixInst = inst('transitionCount', { mode: 'fixation' })
    const visInst = inst('transitionCount', { mode: 'visit' })

    const demoFix = values(query(fixInst, makeScope(engine)))
    expect(demoFix.length).toBe(16) // 2 AOIs → 4×4 (AOIs, No AOI, Outside)

    // --- Phase 2: "AdVolution" — mutate the SAME engine object ---
    const advNames = Array.from({ length: 40 }, (_, i) => `AOI ${i + 1}`)
    const advSegs: number[][] = []
    let t = 0
    for (let i = 1; i <= 40; i++) {
      advSegs.push([t, t + 100, 0, i]); t += 100
      if (i < 40) {
        advSegs.push([t, t + 100, 0]); t += 100
        advSegs.push([t, t + 100, 0]); t += 100
      }
    }
    const advReplacement = makeGroupedAoiEngine(advNames, advSegs)
    const advData = advReplacement.toDataType()
    if (!advData) throw new Error('the replacement engine holds no data')
    engine.loadDataset(advData)

    // Visit mode: NOT cached during phase 1 → fresh compute on AdVolution → correct.
    const advVis = values(query(visInst, makeScope(engine)))
    expect(advVis.length, 'visit matrix is fresh').toBe(1764)

    // Fixation mode: CACHED during phase 1 → returns stale demo matrix.
    const advFix = values(query(fixInst, makeScope(engine)))
    expect(advFix.length, 'fixation matrix is stale (demo cached)').toBe(1764)
  })

  it('fixation mode: pure No-AOI run produces N-1 outside self-transitions', () => {
    // Pure no-AOI sequence of 10 fixations → 9 (outside, outside) self-transitions.
    const N = 130
    const segs: number[][] = []
    for (let i = 0; i < 10; i++) segs.push([i * 100, (i + 1) * 100, 0])
    const engine = createWideEngine(N, segs)
    const result = values(query(inst('transitionCount', { mode: 'fixation' }), makeScope(engine)))
    const size = N + 2
    const outside = N
    expect(result[outside * size + outside]).toBe(9)
    let total = 0
    for (let i = 0; i < size * size; i++) if (Number.isFinite(result[i])) total += result[i]
    expect(total).toBe(9)
  })
})

// ─── fixationCount: high-AOI-cardinality stress ─────────────────────────────

describe('fixationCount — 130-AOI cascade (high cardinality stress)', () => {
  it('counts one fixation per AOI when each AOI is visited exactly once', () => {
    const N = 130
    const segs: number[][] = []
    for (let i = 0; i < N; i++) segs.push([i * 100, (i + 1) * 100, 0, i + 1])
    const engine = createWideEngine(N, segs)
    const result = values(query(inst('fixationCount'), makeScope(engine)))
    // slots: 0..129 = AOIs, 130 = noAoi, 131 = outside, 132 = anyFixation
    for (let i = 0; i < N; i++) {
      expect(result[i]).toBe(1)
    }
    expect(result[N]).toBe(0)         // noAoi
    expect(result[N + 2]).toBe(N)     // anyFixation
  })

  it('counts N fixations into one AOI at slot index ≥ 32 (boundary for any 32-bit-shift assumption)', () => {
    // Hit slot 40 (raw id 41) repeatedly. If anything bitmask-encodes AOI ids
    // into a 32-bit int, slot 40 would either collide with slot 8 or vanish.
    const N = 130
    const segs: number[][] = []
    const TARGET_RAW = 41 // slot 40
    for (let i = 0; i < 20; i++) segs.push([i * 100, (i + 1) * 100, 0, TARGET_RAW])
    const engine = createWideEngine(N, segs)
    const result = values(query(inst('fixationCount'), makeScope(engine)))
    expect(result[40]).toBe(20)
    expect(result[8]).toBe(0) // would be non-zero if (1 << 40) collapsed to (1 << 8)
    expect(result[N + 2]).toBe(20)
  })
})

// ─── transitionDwellSum ─────────────────────────────────────────────────────

describe('transitionDwellSum — Σ of pre-transition durations per AOI pair', () => {
  it('fixation mode: sums the "from" fixation duration across all transitions', () => {
    // 3 fixations: AOI1(0-100, dur 100), AOI1(100-300, dur 200), AOI2(300-600, dur 300).
    //   Transition 1 (fix 0 → fix 1): from=AOI1, dur=100 → matrix[0, 0] += 100
    //   Transition 2 (fix 1 → fix 2): from=AOI1, dur=200 → matrix[0, 1] += 200
    //   Expected: matrix[0, 0] = 100, matrix[0, 1] = 200, rest = 0
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 300, 0, 1],
      [300, 600, 0, 2],
    ])
    const result = values(query(inst('transitionDwellSum', { mode: 'fixation' }), makeScope(engine)))
    expect(result[0 * 4 + 0]).toBe(100) // AOI1 → AOI1 (dur of first fixation)
    expect(result[0 * 4 + 1]).toBe(200) // AOI1 → AOI2 (dur of second fixation)
    expect(result[1 * 4 + 0]).toBe(0)
    expect(result[1 * 4 + 1]).toBe(0)
  })

  it('visit mode: sums the whole preceding visit duration (merged consecutive same-AOI)', () => {
    // Fixations: AOI1(0-100), AOI1(100-300), AOI2(300-600).
    //   Visit 1: AOI1 over 0..300 → total duration 300
    //   Visit 2: AOI2 over 300..600 → total duration 300
    //   Only transition: visit1(AOI1, 300ms) → visit2(AOI2)
    //   matrix[0, 1] = 300
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 300, 0, 1],
      [300, 600, 0, 2],
    ])
    const result = values(query(inst('transitionDwellSum', { mode: 'visit' }), makeScope(engine)))
    expect(result[0 * 4 + 1]).toBe(300)
    expect(result[0 * 4 + 0]).toBe(0) // no AOI1→AOI1 visit-transition
  })
})

// ─── transitionRelativeFrequency ────────────────────────────────────────────

describe('transitionRelativeFrequency — per-cell share of participant total, in %', () => {
  it('distributes counts as percentages of the total transition count', () => {
    // 4 fixations: AOI1, AOI2, AOI1, AOI2 → 3 transitions
    //   AOI1→AOI2 twice, AOI2→AOI1 once. total = 3.
    //   matrix[0,1] = 2/3 × 100 = 66.67
    //   matrix[1,0] = 1/3 × 100 = 33.33
    const engine = makeSingleParticipantEngine(ABAB_SEQUENCE)
    const result = values(query(inst('transitionRelativeFrequency', { mode: 'fixation' }), makeScope(engine)))
    expect(result[0 * 4 + 1]).toBeCloseTo(66.6666, 3)
    expect(result[1 * 4 + 0]).toBeCloseTo(33.3333, 3)
    expect(result[0 * 4 + 0]).toBe(0)
    expect(result[1 * 4 + 1]).toBe(0)
    // All cells that hold a value together sum to 100% (Outside has none without a picture).
    const sum = result.filter(Number.isFinite).reduce((a, b) => a + b, 0)
    expect(sum).toBeCloseTo(100, 3)
  })

  it('emits NaN when the participant has no transitions at all', () => {
    // Single fixation → 0 transitions → all-NaN so group reduce excludes this participant.
    const engine = makeSingleParticipantEngine([[0, 100, 0, 1]])
    const result = values(query(inst('transitionRelativeFrequency', { mode: 'fixation' }), makeScope(engine)))
    expect(result.every(v => Number.isNaN(v))).toBe(true)
  })
})

// ─── transitionProbability ──────────────────────────────────────────────────

describe('transitionProbability — row-normalised Markov transition matrix, in %', () => {
  it('step=1: row-normalises counts per "from" AOI', () => {
    // Same sequence: AOI1, AOI2, AOI1, AOI2 → 3 transitions.
    //   Row 0 (from AOI1, 2 out-transitions, both to AOI2): matrix[0,1] = 100%.
    //   Row 1 (from AOI2, 1 out-transition, to AOI1):        matrix[1,0] = 100%.
    const engine = makeSingleParticipantEngine(ABAB_SEQUENCE)
    const result = values(query(inst('transitionProbability', { mode: 'fixation', step: 1 }), makeScope(engine)))
    expect(result[0 * 4 + 1]).toBe(100)
    expect(result[1 * 4 + 0]).toBe(100)
    expect(result[0 * 4 + 0]).toBe(0)
  })

  it('step=2: returns P² (arrive at column after 2 transitions)', () => {
    // P = [[0, 1, 0, 0], [1, 0, 0, 0], …] (the rest has no out-transition).
    // P² = [[1, 0, 0, 0], [0, 1, 0, 0], …].  (×100 for percent output)
    //   From AOI1 after 2 transitions → back at AOI1 with 100%.
    //   From AOI2 after 2 transitions → back at AOI2 with 100%.
    const engine = makeSingleParticipantEngine(ABAB_SEQUENCE)
    const result = values(query(inst('transitionProbability', { mode: 'fixation', step: 2 }), makeScope(engine)))
    expect(result[0 * 4 + 0]).toBe(100)
    expect(result[1 * 4 + 1]).toBe(100)
    expect(result[0 * 4 + 1]).toBe(0)
  })

  it('emits NaN when no transitions exist at all', () => {
    const engine = makeSingleParticipantEngine([[0, 100, 0, 1]])
    const result = values(query(inst('transitionProbability', { mode: 'fixation', step: 1 }), makeScope(engine)))
    expect(result.every(v => Number.isNaN(v))).toBe(true)
  })

  it('emits NaN (not 0%) for a "from" AOI with no out-transitions', () => {
    // AOI1 → AOI2, then the scan ends: AOI2 is never left, so its row is an
    // undefined distribution. It must be NaN so it drops from cross-participant
    // reduction (keeping group rows summing to 100%), not a row of real 0%.
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 200, 0, 2],
    ])
    const result = values(query(inst('transitionProbability', { mode: 'fixation', step: 1 }), makeScope(engine)))
    expect(result[0 * 4 + 1]).toBe(100) // from AOI1 → AOI2 (real)
    expect(result[1 * 4 + 0]).toBeNaN() // from AOI2: no out-transition
    expect(result[1 * 4 + 1]).toBeNaN()
    expect(result[1 * 4 + 2]).toBeNaN()
  })
})

// ─── transitionDwellMean ────────────────────────────────────────────────────

describe('transitionDwellMean — per-cell mean of pre-transition dwell times', () => {
  it('fixation mode: cell-wise dwellSum / count', () => {
    // Fixations with durations:
    //   AOI1 (dur 100), AOI2 (dur 300), AOI1 (dur 200).
    //   Transitions:
    //     fix0 (AOI1, 100) → fix1 (AOI2): cell[0,1] dwellSum += 100, count++
    //     fix1 (AOI2, 300) → fix2 (AOI1): cell[1,0] dwellSum += 300, count++
    //   Means:
    //     cell[0,1] = 100/1 = 100
    //     cell[1,0] = 300/1 = 300
    //   Cells with count=0: NaN (not 0 — "no transition to average" ≠ "average is zero").
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 400, 0, 2],
      [400, 600, 0, 1],
    ])
    const result = values(query(inst('transitionDwellMean', { mode: 'fixation' }), makeScope(engine)))
    expect(result[0 * 4 + 1]).toBe(100)
    expect(result[1 * 4 + 0]).toBe(300)
    expect(Number.isNaN(result[0 * 4 + 0])).toBe(true)
    expect(Number.isNaN(result[1 * 4 + 1])).toBe(true)
  })

  it('averages across multiple transitions into the same cell', () => {
    // Fixations AOI1(dur 100), AOI2(dur 0), AOI1(dur 200), AOI2(dur 0).
    //   Transitions into [0,1] (AOI1→AOI2): twice, dwellSums = [100, 200]; count=2.
    //   Mean = 300 / 2 = 150.
    const engine = makeSingleParticipantEngine([
      [0, 100, 0, 1],
      [100, 100, 0, 2],
      [100, 300, 0, 1],
      [300, 300, 0, 2],
    ])
    const result = values(query(inst('transitionDwellMean', { mode: 'fixation' }), makeScope(engine)))
    expect(result[0 * 4 + 1]).toBe(150)
  })
})

// ─── the sample-summary contract (derived finalize) ──────────────────────────

/**
 * For every `sampleSummary` recipe the vector IS its own sample collapsed per
 * slot — `defineMetric` derives `finalize` from `individuals` precisely so the
 * two cannot drift. This pins the equivalence behaviourally, across all four
 * statistics and both slot axes, so a recipe that ever hand-writes `finalize`
 * again has to keep agreeing with the dots it publishes.
 */
describe('sampleSummary: the vector equals its own individuals, collapsed', () => {
  // Uneven durations and multi-visit AOIs, so mean/median/max/min all differ.
  const aoiEngine = makeSingleParticipantEngine([
    [0, 100, 0, 1],
    [100, 400, 0, 1],
    [400, 500, 0, 2],
    [500, 1100, 0, 1],
    [1100, 1200, 0],
  ])

  // The two independent anchors that keep the equivalence loops below from
  // being circular: the reducer is pinned on hand-computed numbers, and the
  // dots are pinned as literals derived from the segments above by hand.
  it('reduceNumeric agrees with hand-computed statistics', () => {
    const sample = [100, 300, 100, 600, 100]
    expect(reduceNumeric(sample, 'mean')).toBeCloseTo(240, 10) // 1200 / 5
    expect(reduceNumeric(sample, 'median')).toBe(100) // sorted mid of 5
    expect(reduceNumeric(sample, 'max')).toBe(600)
    expect(reduceNumeric(sample, 'min')).toBe(100)
    expect(reduceNumeric([100, 300], 'median')).toBe(200) // even count: midpoint
  })

  it('the dots are the hand-derived per-slot samples', () => {
    // fixationDuration: one dot per fixation. visitDuration: one dot per
    // visit; abutting same-AOI fixations merge (0-400), and the any-fixation
    // slot's visits break at AOI-composition changes, tiling the whole scan
    // (400 + 100 + 600 + 100 = 1200). Outside holds nothing: no medium.
    expect(queryIndividualsAllSlots(inst('fixationDuration'), makeScope(aoiEngine))).toEqual([
      [100, 300, 600],
      [100],
      [100],
      [],
      [100, 300, 100, 600, 100],
    ])
    expect(queryIndividualsAllSlots(inst('visitDuration'), makeScope(aoiEngine))).toEqual([
      [400, 600],
      [100],
      [100],
      [],
      [400, 100, 600, 100],
    ])
  })

  const STATS = ['mean', 'median', 'max', 'min'] as const
  // Slot layout is [AOI1, AOI2, noAoi, outside, anyFixation]; `pick-aoi` addresses only
  // the real AOIs, and the whole-stimulus slot has its own leaf (below).
  const AOI_SLOTS = 2
  const ANY_FIXATION_SLOT = 4

  const anyPick = (baseId: string, statistic: typeof STATS[number]) =>
    testInstance(baseId, { kind: 'pick-any-fixation', statistic })

  const expectSame = (actual: number, expected: number, why: string) => {
    if (Number.isNaN(expected)) expect(Number.isNaN(actual), why).toBe(true)
    else expect(actual, why).toBeCloseTo(expected, 10)
  }

  for (const baseId of ['fixationDuration', 'visitDuration']) {
    it(`${baseId} — every pick equals its slot's dots, collapsed`, () => {
      const samples = queryIndividualsAllSlots(inst(baseId), makeScope(aoiEngine))!
      expect(samples.length).toBeGreaterThan(AOI_SLOTS)
      for (const statistic of STATS) {
        for (let slot = 0; slot < AOI_SLOTS; slot++) {
          expectSame(
            scalar(query(pickAoiInst(baseId, slot, statistic), makeScope(aoiEngine))),
            reduceNumeric(samples[slot], statistic),
            `${baseId} · ${statistic} · slot ${slot}`
          )
        }
        expectSame(
          scalar(query(anyPick(baseId, statistic), makeScope(aoiEngine))),
          reduceNumeric(samples[ANY_FIXATION_SLOT], statistic),
          `${baseId} · ${statistic} · any fixation`
        )
      }
    })
  }

  it('the identity vector is the same sample collapsed by the mean', () => {
    // The vector carries no statistic, so it must equal the mean of the dots.
    for (const baseId of ['fixationDuration', 'visitDuration']) {
      const samples = queryIndividualsAllSlots(inst(baseId), makeScope(aoiEngine))!
      const vector = values(query(inst(baseId), makeScope(aoiEngine)))
      expect(vector.length, baseId).toBe(samples.length)
      for (let slot = 0; slot < samples.length; slot++) {
        const expected = reduceNumeric(samples[slot], 'mean')
        if (Number.isNaN(expected)) expect(Number.isNaN(vector[slot])).toBe(true)
        else expect(vector[slot], `${baseId} slot ${slot}`).toBeCloseTo(expected, 10)
      }
    }
  })

  it('flush is idempotent — reading the dots never double-counts a trailing visit', () => {
    // visitDuration's last visit is still open when the scan ends. Both the
    // summary and the dots complete it before reading; if `flush` were not
    // idempotent the second reader would push it twice.
    const before = queryIndividualsAllSlots(inst('visitDuration'), makeScope(aoiEngine))!
    const after = queryIndividualsAllSlots(inst('visitDuration'), makeScope(aoiEngine))!
    expect(after).toEqual(before)
    // AOI 1's three visits (100+300 merged, then 600) survive exactly once.
    expect(before[0]).toEqual([400, 600])
  })
})
