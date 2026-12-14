import { describe, expect, it } from 'vitest'
import { cellsOf } from './helpers/evidenceFixtures'
import {
  eyeMovementTotals,
  eyeMovementTotalsFor,
  percentText,
  shareOf,
  medianLength,
  segmentSpans,
  typeShare,
} from '$lib/data/library/eyeMovementSummary'

// The Eye movements pane: how much of each type every participant has.

// Two stimuli, three participants. Segments are [start, end, type, ...aois].
// Types: 0 fixation, 1 saccade, 2 blink.
// P0: fixations 100 + 300 ms, a saccade of 50 ms on the first stimulus; a blink of 50 ms on the second.
// P1: one saccade of 200 ms, nothing else.
// P2: no recordings at all.
function buffers() {
  return cellsOf([
    [
      [
        [0, 100, 0, 0],
        [100, 150, 1],
        [150, 450, 0],
      ],
      [[0, 200, 1]],
      [],
    ],
    [[[0, 50, 2]], [], []],
  ])
}

describe('eyeMovementTotals', () => {
  it('counts and times every type per participant across all stimuli', () => {
    const t = eyeMovementTotals(buffers(), 3)
    expect(t.types).toBe(3)
    expect(t.participants).toBe(3)
    expect([...t.count]).toEqual([2, 1, 1, 0, 1, 0, 0, 0, 0])
    expect([...t.durationMs]).toEqual([400, 50, 50, 0, 200, 0, 0, 0, 0])
    expect([...t.totalMs]).toEqual([500, 200, 0])
  })

  it('keeps types outside the table in the total time only', () => {
    const t = eyeMovementTotals(cellsOf([[[[0, 100, 0], [100, 400, 5]]]]), 2)
    expect([...t.count]).toEqual([1, 0])
    expect([...t.totalMs]).toEqual([400])
  })

  it('counts a reversed or empty segment but adds no time for it', () => {
    const t = eyeMovementTotals(cellsOf([[[[100, 50, 0], [200, 200, 0], [200, 260, 0]]]]), 1)
    expect([...t.count]).toEqual([3])
    expect([...t.durationMs]).toEqual([60])
    expect([...t.totalMs]).toEqual([60])
  })

  it('handles a dataset with no stimuli', () => {
    const t = eyeMovementTotals(cellsOf([]), 3)
    expect(t.participants).toBe(0)
    expect(t.count.length).toBe(0)
  })

  it('is computed once per segment buffers', () => {
    const b = buffers()
    expect(eyeMovementTotalsFor(b, 3)).toBe(eyeMovementTotalsFor(b, 3))
    expect(eyeMovementTotalsFor(b, 4).types).toBe(4)
    expect(eyeMovementTotalsFor(buffers(), 3)).not.toBe(eyeMovementTotalsFor(b, 3))
  })
})

describe('typeShare', () => {
  const t = eyeMovementTotals(buffers(), 3)

  it('reads one participant against all their recorded time', () => {
    expect(typeShare(t, [0], 0)).toEqual({ count: 2, durationMs: 400, totalMs: 500 })
    expect(typeShare(t, [0], 1)).toEqual({ count: 0, durationMs: 0, totalMs: 200 })
  })

  it('adds up the types of one displayed-name group', () => {
    expect(typeShare(t, [1, 2], 0)).toEqual({ count: 2, durationMs: 100, totalMs: 500 })
  })

  it('gives nothing for a participant without recordings or out of range', () => {
    expect(typeShare(t, [0], 2)).toEqual({ count: 0, durationMs: 0, totalMs: 0 })
    expect(typeShare(t, [0], 7)).toEqual({ count: 0, durationMs: 0, totalMs: 0 })
    expect(typeShare(t, [9], 0)).toEqual({ count: 0, durationMs: 0, totalMs: 500 })
  })

})

describe('one stimulus', () => {
  it('counts only that stimulus, every stimulus with null', () => {
    const first = eyeMovementTotals(buffers(), 3, 0)
    expect(typeShare(first, [2], 0)).toEqual({ count: 0, durationMs: 0, totalMs: 450 })
    expect(typeShare(eyeMovementTotals(buffers(), 3, 1), [2], 0)).toEqual({ count: 1, durationMs: 50, totalMs: 50 })
    expect(typeShare(eyeMovementTotals(buffers(), 3, null), [2], 0).totalMs).toBe(500)
  })

  it('caches each stimulus apart', () => {
    const b = buffers()
    expect(eyeMovementTotalsFor(b, 3, 0)).toBe(eyeMovementTotalsFor(b, 3, 0))
    expect(eyeMovementTotalsFor(b, 3, 0)).not.toBe(eyeMovementTotalsFor(b, 3, 1))
  })
})

describe('segmentSpans', () => {
  it('lists the type and its joined parts on one recording', () => {
    expect([...segmentSpans(buffers(), 0, 0, [0])]).toEqual([0, 100, 150, 450])
    expect([...segmentSpans(buffers(), 0, 0, [1, 2])]).toEqual([100, 150])
    expect(segmentSpans(buffers(), 1, 1, [0]).length).toBe(0)
  })
})

describe('medianLength', () => {
  it('takes each person\'s median first, then the median over people', () => {
    // P0 fixations 100 and 300 (median 200); P1 none.
    expect(medianLength(buffers(), [0], [0, 1], [0, 1, 2])).toBe(200)
    // Saccades: P0 50, P1 200, the median of the two people.
    expect(medianLength(buffers(), [1], [0, 1], [0, 1, 2])).toBe(125)
    // Many short segments of one person do not outweigh another's.
    const b = cellsOf([[[[0, 10, 0], [10, 20, 0], [20, 30, 0], [30, 40, 0]], [[0, 500, 0]], [[0, 300, 0]]]])
    expect(medianLength(b, [0], [0], [0, 1, 2])).toBe(300)
    expect(medianLength(buffers(), [5], [0, 1], [0, 1, 2])).toBe(0)
  })
})

describe('shares as text', () => {
  it('has no share without a whole', () => {
    expect(shareOf(5, 0)).toBe(0)
    expect(shareOf(3, 4)).toBe(0.75)
  })

  it('never rounds a little into nothing or nearly all into all', () => {
    expect(percentText(0)).toBe('0%')
    expect(percentText(0.004)).toBe('<1%')
    expect(percentText(0.38)).toBe('38%')
    expect(percentText(0.996)).toBe('>99%')
    expect(percentText(1)).toBe('100%')
  })
})
