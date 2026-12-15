import { describe, expect, it } from 'vitest'
import { cellsOf } from './helpers/evidenceFixtures'
import {
  eyeMovementTotals,
  eyeMovementTotalsFor,
  percentText,
  shareOf,
  gapSpans,
  gapSpansOver,
  lengthsOf,
  segmentSpans,
  segmentSpansOver,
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
    expect([...t.recordedMs]).toEqual([500, 200, 0])
  })

  it('keeps types outside the table in the recorded time only', () => {
    const t = eyeMovementTotals(cellsOf([[[[0, 100, 0], [100, 400, 5]]]]), 2)
    expect([...t.count]).toEqual([1, 0])
    expect([...t.recordedMs]).toEqual([400])
  })

  it('counts a reversed or empty segment but adds no time for it', () => {
    const t = eyeMovementTotals(cellsOf([[[[100, 50, 0], [200, 200, 0], [200, 260, 0]]]]), 1)
    expect([...t.count]).toEqual([3])
    expect([...t.durationMs]).toEqual([60])
    // The section runs from 0 to the last end: the time before 200 is recorded, in no segment.
    expect([...t.recordedMs]).toEqual([260])
  })

  it('adds only the time inside the section of a segment reaching over its start', () => {
    const t = eyeMovementTotals(cellsOf([[[[-50, 100, 0], [100, 300, 1]]]]), 2)
    expect([...t.count]).toEqual([1, 1])
    expect([...t.durationMs]).toEqual([100, 200])
    expect([...t.recordedMs]).toEqual([300])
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
    expect(typeShare(t, [0], 0)).toEqual({ count: 2, durationMs: 400, recordedMs: 500 })
    expect(typeShare(t, [0], 1)).toEqual({ count: 0, durationMs: 0, recordedMs: 200 })
  })

  it('adds up the types of one displayed-name group', () => {
    expect(typeShare(t, [1, 2], 0)).toEqual({ count: 2, durationMs: 100, recordedMs: 500 })
  })

  it('gives nothing for a participant without recordings or out of range', () => {
    expect(typeShare(t, [0], 2)).toEqual({ count: 0, durationMs: 0, recordedMs: 0 })
    expect(typeShare(t, [0], 7)).toEqual({ count: 0, durationMs: 0, recordedMs: 0 })
    expect(typeShare(t, [9], 0)).toEqual({ count: 0, durationMs: 0, recordedMs: 500 })
  })

})

describe('one stimulus', () => {
  it('counts only that stimulus, every stimulus with null', () => {
    const first = eyeMovementTotals(buffers(), 3, 0)
    expect(typeShare(first, [2], 0)).toEqual({ count: 0, durationMs: 0, recordedMs: 450 })
    expect(typeShare(eyeMovementTotals(buffers(), 3, 1), [2], 0)).toEqual({ count: 1, durationMs: 50, recordedMs: 50 })
    expect(typeShare(eyeMovementTotals(buffers(), 3, null), [2], 0).recordedMs).toBe(500)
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

describe('gapSpans', () => {
  it('lists the recorded time no segment covers, from the section start to its end', () => {
    const b = cellsOf([[[[20, 100, 0], [100, 150, 1], [180, 300, 0]]]])
    expect([...gapSpans(b, 0, 0)]).toEqual([0, 20, 150, 180])
  })

  it('gives nothing without a recording', () => {
    expect(gapSpans(buffers(), 1, 1).length).toBe(0)
  })

  it('treats overlapping segments as one covered stretch', () => {
    const b = cellsOf([[[[0, 200, 0], [50, 100, 1], [250, 300, 0]]]])
    expect([...gapSpans(b, 0, 0)]).toEqual([200, 250])
  })
})

describe('lengthsOf', () => {
  const fixations = (b: ReturnType<typeof buffers>) => (p: number) => segmentSpansOver(b, [0, 1], p, [0])

  it("takes each person's median first, then the median over people", () => {
    // P0 fixations 100 and 300 (median 200); P1 none.
    const l = lengthsOf([0, 1, 2], fixations(buffers()))
    expect(l.median).toBe(200)
    expect([...l.all]).toEqual([100, 300])
    expect(l.people).toEqual([{ participant: 0, median: 200 }])
    // Saccades: P0 50, P1 200, the median of the two people.
    expect(lengthsOf([0, 1, 2], p => segmentSpansOver(buffers(), [0, 1], p, [1])).median).toBe(125)
    // Many short segments of one person do not outweigh another's.
    const b = cellsOf([[[[0, 10, 0], [10, 20, 0], [20, 30, 0], [30, 40, 0]], [[0, 500, 0]], [[0, 300, 0]]]])
    expect(lengthsOf([0, 1, 2], p => segmentSpansOver(b, [0], p, [0])).median).toBe(300)
    expect(lengthsOf([0, 1, 2], p => segmentSpansOver(buffers(), [0, 1], p, [5])).median).toBe(0)
  })

  it('measures the gaps the same way', () => {
    const b = cellsOf([[[[20, 100, 0], [180, 300, 0]], [[0, 50, 0]]]])
    const l = lengthsOf([0, 1], p => gapSpansOver(b, [0], p))
    expect([...l.all]).toEqual([20, 80])
    expect(l.people).toEqual([{ participant: 0, median: 50 }])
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
