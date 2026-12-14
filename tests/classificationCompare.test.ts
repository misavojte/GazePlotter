import { describe, expect, it } from 'vitest'
import {
  COUNT_FIELDS,
  kappaOf,
  recordingMeasures,
  sectionCounts,
  sumCounts,
  summarizeComparison,
  type FixationSpans,
  type RecordingComparison,
} from '$lib/data/eyeMovements/compare'
import type { Section } from '$lib/data/evidence/types'

// Hand-built pairs: times in µs, 10 samples a section 1000 µs apart.

const spans = (pairs: [number, number][]): FixationSpans => ({
  count: pairs.length,
  startUs: Float64Array.from(pairs, p => p[0]),
  endUs: Float64Array.from(pairs, p => p[1]),
})

const samples = (from: number, to: number, lost: number[] = []) => {
  const timeUs = new Float64Array((to - from) / 1000).map((_, i) => from + i * 1000)
  return { timeUs, lost: Uint8Array.from(timeUs, t => (lost.includes(t) ? 1 : 0)) }
}

const SECTIONS: Section[] = [
  { stimulus: 0, startUs: 0, endUs: 10_000 },
  { stimulus: 1, startUs: 10_000, endUs: 20_000 },
]

const comparison = (counts: Float64Array, current = true, compared = true, table = true, recording = 0): RecordingComparison => ({
  recording,
  stimuli: SECTIONS.map(s => s.stimulus),
  current,
  compared,
  table,
  counts,
})

describe('compare', () => {
  it('counts fixations, durations, recorded time and the sample table per section', () => {
    // Current: one fixation 0-6 ms; compared: 0-4 and 5-8 ms. Samples at 0..9 ms.
    const counts = sectionCounts([SECTIONS[0]], spans([[0, 6000]]), spans([[0, 4000], [5000, 8000]]), samples(0, 10_000))
    expect(Array.from(counts)).toEqual([
      1, 2, // fixations
      6000, 7000, // µs in fixations
      10_000, // recorded
      5, 1, 2, 2, // both (0-3, 5), current only (4), compared only (6, 7), neither (8, 9)
      0, 0, 0, // lost
    ])
    const m = recordingMeasures({ ...comparison(counts), stimuli: [0] })
    expect(m.current).toEqual({ fixations: 1, meanDurationMs: 6, timeInFixations: 0.6, lostAsFixation: null })
    expect(m.compared).toEqual({ fixations: 2, meanDurationMs: 3.5, timeInFixations: 0.7, lostAsFixation: null })
    // po = 0.7, pe = (0.6 * 0.7) + (0.4 * 0.3) = 0.54
    expect(m.kappa).toBeCloseTo((0.7 - 0.54) / (1 - 0.54), 12)
  })

  it('says kappa is not defined when expected agreement is 1, and absent without a sample table', () => {
    const all = sectionCounts([SECTIONS[0]], spans([[0, 10_000]]), spans([[0, 10_000]]), samples(0, 10_000))
    expect(kappaOf(all)).toBeNull()
    expect(recordingMeasures({ ...comparison(all), stimuli: [0] }).kappa).toBeNull()
    const none = sectionCounts([SECTIONS[0]], spans([[0, 10_000]]), spans([[0, 5000]]), null)
    expect('kappa' in recordingMeasures({ ...comparison(none, true, true, false), stimuli: [0] })).toBe(false)
    // Perfect agreement with both classes present is 1.
    expect(kappaOf(sectionCounts([SECTIONS[0]], spans([[0, 5000]]), spans([[0, 5000]]), samples(0, 10_000)))).toBe(1)
  })

  it('cuts at sections so stimuli add up to the whole', () => {
    // A fixation across the cut counts once in each section, its time split.
    const counts = sectionCounts(SECTIONS, spans([[8000, 12_000], [15_000, 18_000]]), spans([[2000, 9000]]), samples(0, 20_000))
    const one = comparison(counts)
    const first = sumCounts(one, s => s === 0)
    const second = sumCounts(one, s => s === 1)
    const whole = sumCounts(one)
    for (let k = 0; k < COUNT_FIELDS; k++) expect(first[k] + second[k]).toBe(whole[k])
    expect(Array.from(first.subarray(0, 5))).toEqual([1, 1, 2000, 7000, 10_000])
    expect(Array.from(second.subarray(0, 5))).toEqual([2, 0, 5000, 0, 10_000])
    expect(whole[5] + whole[6] + whole[7] + whole[8]).toBe(20)
  })

  it("counts each side's lost samples labelled fixation", () => {
    // Samples 3 and 4 ms lost: current bridges them (interpolation), compared does not.
    const counts = sectionCounts([SECTIONS[0]], spans([[0, 8000]]), spans([[0, 3000], [5000, 8000]]), samples(0, 10_000, [3000, 4000]))
    const m = recordingMeasures({ ...comparison(counts), stimuli: [0] })
    expect(m.current?.lostAsFixation).toBe(1)
    expect(m.compared?.lostAsFixation).toBe(0)
  })

  it('gives medians over shared recordings and pools the rest', () => {
    const a = comparison(sectionCounts(SECTIONS, spans([[0, 4000], [10_000, 14_000]]), spans([[0, 2000]]), samples(0, 20_000)), true, true, true, 0)
    const b = comparison(sectionCounts(SECTIONS, spans([[0, 10_000]]), spans([[0, 10_000], [10_000, 20_000]]), samples(0, 20_000)), true, true, true, 1)
    const c = comparison(sectionCounts(SECTIONS, spans([[0, 1000], [2000, 3000], [4000, 5000]]), null, null), true, false, false, 2)
    const d = comparison(sectionCounts(SECTIONS, null, null, null), false, false, false, 3)
    const summary = summarizeComparison([a, b, c, d])
    // Only recordings either side classified are listed; c has no compared side.
    expect(summary.recordings.map(r => r.recording)).toEqual([0, 1, 2])
    expect(summary.recordings[2].measures.compared).toBeNull()
    expect('kappa' in summary.recordings[2].measures).toBe(false)
    // Median over a and b: current 2 and 1 fixations, compared 1 and 2.
    expect(summary.median.current?.fixations).toBe(1.5)
    expect(summary.median.compared?.fixations).toBe(1.5)
    // Pooled over a and b: 3 fixations, 18 ms in them, of 40 ms recorded.
    expect(summary.all.current).toEqual({ fixations: 3, meanDurationMs: 6, timeInFixations: 18_000 / 40_000, lostAsFixation: null })
    expect(summary.all.compared).toEqual({ fixations: 3, meanDurationMs: 22 / 3, timeInFixations: 22_000 / 40_000, lostAsFixation: null })
    const pooled = new Float64Array(COUNT_FIELDS)
    sumCounts(a, undefined, pooled)
    sumCounts(b, undefined, pooled)
    expect(summary.all.kappa).toBe(kappaOf(pooled))
    // Per stimulus, a stimulus scope adds up from the same counts.
    expect(summarizeComparison([a, b], s => s === 0).all.current?.fixations).toBe(2)
  })
})
