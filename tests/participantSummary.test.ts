import { describe, expect, it } from 'vitest'
import { cellsOf } from './helpers/evidenceFixtures'
import { fixationSpans, participantRecordings, recordedBy, recordedOn } from '$lib/data/library/participantSummary'
import { median } from '$lib/metrics/core/numeric'

// The Participants tab's pane: what one participant recorded on each stimulus.
// Segments are [start, end, category, ...aoi ids]; category 0 is a fixation.

// Three stimuli, two participants:
// - stimulus 0: participant 0 records fixations, a saccade and a blink;
//   participant 1 records two fixations.
// - stimulus 1: only participant 1 records.
// - stimulus 2: only participant 0 records, starting late and with a gap.
function buffers() {
  return cellsOf([
    [
      [[0, 200, 0], [200, 240, 1], [240, 500, 0, 0], [500, 600, 2], [600, 900, 0]],
      [[100, 300, 0], [300, 400, 0]],
    ],
    [[], [[0, 1000, 0]]],
    [[[1500, 1700, 0], [2500, 2600, 0]], []],
  ])
}

describe('participantRecordings', () => {
  it('runs each recording from its first start to its last end', () => {
    const [a, b, c] = participantRecordings(buffers(), 0, [0, 1, 2])
    expect(a).toEqual({ start: 0, end: 900 })
    expect(b).toBeNull()
    // Late start and a gap: 1500 to 2600.
    expect(c).toEqual({ start: 1500, end: 2600 })
  })

  it('reads the open participant only, in the given stimulus order', () => {
    expect(participantRecordings(buffers(), 1, [1, 0, 2])).toEqual([{ start: 0, end: 1000 }, { start: 100, end: 400 }, null])
  })

  it('takes the span even when segments are out of order', () => {
    const b = cellsOf([[[[400, 500, 0], [0, 100, 0], [100, 400, 1]]]])
    expect(participantRecordings(b, 0, [0])).toEqual([{ start: 0, end: 500 }])
  })

  it('treats unknown stimuli and participants as not recorded', () => {
    expect(participantRecordings(buffers(), 0, [3, -1])).toEqual([null, null])
    expect(participantRecordings(buffers(), 2, [0])).toEqual([null])
    expect(participantRecordings(buffers(), -1, [0])).toEqual([null])
  })
})

describe('fixationSpans', () => {
  it('lists fixations only, never saccades or blinks', () => {
    expect([...fixationSpans(buffers(), 0, 0)]).toEqual([0, 200, 240, 500, 600, 900])
    expect(fixationSpans(cellsOf([[[[0, 100, 1], [100, 200, 2]]]]), 0, 0).length).toBe(0)
  })
})

describe('recordedOn', () => {
  it('holds the participants with a recording on a stimulus', () => {
    expect([...recordedOn(buffers(), 0)]).toEqual([0, 1])
    expect([...recordedOn(buffers(), 1)]).toEqual([1])
    expect(recordedOn(buffers(), 3).size).toBe(0)
    expect(recordedBy(buffers(), [0, 1, 2, -1])).toEqual([2, 1, 1, 0])
  })
})

describe('median', () => {
  it('has a median', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 2, 3])).toBe(2.5)
    expect(median([])).toBe(0)
  })
})
