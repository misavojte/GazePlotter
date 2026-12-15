/**
 * The Events pane's summary of one channel on one stimulus: which participants
 * get a row, their recording span, their occurrences as [start, end] pairs,
 * the counts for the header and the time axis extent.
 */

import { describe, expect, test } from 'vitest'
import { EventBufferReader } from '$lib/data/binary'
import { EventView } from '$lib/data/engine/eventView'
import { cellsOf } from './helpers/evidenceFixtures'
import { channelsOfRows, tableOfNames, tableOfRows } from './helpers/libraryTables'
import { laneBin, presenceCount, stimulusEvents, summarizeEventChannel, summarizeIntervalDraft, type DraftSource } from '$lib/prepare/eventSummary'
import { coincidences } from '$lib/data/library/partLibraryData'

/** What an interval draft pairs from: channel rows per stimulus and nested occurrences, over two stimuli and four participants. */
function sourceOf(rows: string[][][], events: number[][][][], participants = tableOfNames(['P0', 'P1', 'P2', 'P3'])): DraftSource {
  const { channels, events: store } = channelsOfRows(rows, events)
  return { reader: new EventBufferReader(store.current(2, 4)), channels, stimuli: tableOfNames(['S0', 'S1']), participants }
}

/** The event view of channel rows per stimulus and nested occurrences, over two stimuli and four participants. */
function viewOf(rows: string[][][], events: number[][][][]): EventView {
  const { reader, channels, stimuli, participants } = sourceOf(rows, events)
  return new EventView(reader, stimuli, participants, channels)
}

// Segments [stimulus][participant] → rows [start, end, category]. Stimulus 1:
// P0 records 0..4000, P1 records 500..9000, P2 has no recording, P3 records 0..2000.
const segments = cellsOf([
  [],
  [
    [
      [0, 1000, 0],
      [1000, 4000, 0],
    ],
    [[500, 9000, 0]],
    [],
    [[0, 2000, 0]],
  ],
])

// Events [stimulus][channel][participant] → stride-2 [start, duration, ...].
// Stimulus 1, channel 0: P0 an instant and an interval, P1 one interval
// running past every recording, P2 an instant without a recording, P3 nothing.
// Channel 1 holds other occurrences that must not leak into channel 0.
const EVENTS = [
  [],
  [
    [[100, 0, 2000, 500], [8000, 2500], [300, 0], []],
    [[50, 0], [], [], [60, 0]],
  ],
]
const events = viewOf([[], [['A'], ['B']]], EVENTS)
const source = sourceOf([[], [['A'], ['B']]], EVENTS)

describe('summarizeEventChannel', () => {
  test('rows follow the given order and keep everyone recorded or with an occurrence', () => {
    const summary = summarizeEventChannel(events, segments, 1, 0, [3, 2, 1, 0])
    expect(summary.rows.map(r => r.participant)).toEqual([3, 2, 1, 0])
  })

  test('the facts count the rows: occurrences without a recording count in both', () => {
    const summary = summarizeEventChannel(events, segments, 1, 0, [0, 1, 2, 3])
    const perRow = summary.rows.map(r => r.spans.length / 2)
    expect(perRow.reduce((a, b) => a + b, 0)).toBe(summary.occurrences)
    expect(summary.rows.find(r => r.participant === 2)).toMatchObject({ recording: null })
    expect(perRow.filter(n => n > 0).length).toBe(summary.participantsWithOccurrences)
  })

  test('a participant with neither a recording nor an occurrence has no row', () => {
    const summary = summarizeEventChannel(events, segments, 1, 1, [0, 1, 2, 3])
    // P2 has no recording and no channel-1 occurrence.
    expect(summary.rows.map(r => r.participant)).toEqual([0, 1, 3])
  })

  test('occurrences become [start, end] pairs; an instant ends where it starts', () => {
    const summary = summarizeEventChannel(events, segments, 1, 0, [0, 1, 2, 3])
    const byParticipant = new Map(summary.rows.map(r => [r.participant, Array.from(r.spans)]))
    expect(byParticipant.get(0)).toEqual([100, 100, 2000, 2500])
    expect(byParticipant.get(1)).toEqual([8000, 10500])
    expect(byParticipant.get(2)).toEqual([300, 300])
    expect(byParticipant.get(3)).toEqual([])
    for (const row of summary.rows) expect(row.spans).toBeInstanceOf(Float64Array)
  })

  test('recording spans come from the segments; none without a recording', () => {
    const summary = summarizeEventChannel(events, segments, 1, 0, [0, 1, 2, 3])
    const byParticipant = new Map(summary.rows.map(r => [r.participant, r.recording]))
    expect(byParticipant.get(0)).toEqual({ start: 0, end: 4000 })
    expect(byParticipant.get(1)).toEqual({ start: 500, end: 9000 })
    expect(byParticipant.get(2)).toBeNull()
    expect(byParticipant.get(3)).toEqual({ start: 0, end: 2000 })
  })

  test('counts occurrences and the participants that have any', () => {
    const summary = summarizeEventChannel(events, segments, 1, 0, [0, 1, 2, 3])
    expect(summary.occurrences).toBe(4)
    expect(summary.participantsWithOccurrences).toBe(3)
  })

  test('the extent is the latest occurrence end when it passes every recording', () => {
    expect(summarizeEventChannel(events, segments, 1, 0, [0, 1, 2, 3]).extent).toBe(10500)
  })

  test('the extent is the longest recording when every occurrence ends earlier', () => {
    expect(summarizeEventChannel(events, segments, 1, 1, [0, 1, 2, 3]).extent).toBe(9000)
  })

  test('event-only data: rows only for participants with occurrences, extent from them', () => {
    const summary = summarizeEventChannel(events, null, 1, 0, [0, 1, 2, 3])
    expect(summary.rows.map(r => r.participant)).toEqual([0, 1, 2])
    expect(summary.rows.every(r => r.recording === null)).toBe(true)
    expect(summary.extent).toBe(10500)
  })

  test('a channel or stimulus out of range reads as no occurrences', () => {
    const summary = summarizeEventChannel(events, segments, 1, 5, [0, 1, 2, 3])
    expect(summary.occurrences).toBe(0)
    expect(summary.participantsWithOccurrences).toBe(0)
    expect(summary.rows.map(r => r.participant)).toEqual([0, 1, 3])
    expect(summarizeEventChannel(events, segments, 7, 0, [0, 1]).rows).toEqual([])
  })

  test('a negative stored duration is read as an instant', () => {
    const odd = viewOf([[['A']]], [[[[400, -20]]]])
    const summary = summarizeEventChannel(odd, null, 0, 0, [0])
    expect(Array.from(summary.rows[0].spans)).toEqual([400, 400])
  })
})

describe('where a channel happens', () => {
  test('presence counts the stimulus participants who have the channel', () => {
    // Stimulus 1, channel 0: P0, P1 and P2 have it; P3 is recorded without it.
    expect(presenceCount(events, segments, 1, [0], [0, 1, 2, 3])).toEqual({ with: 3, of: 4 })
    // Several channels: anyone with either counts once.
    expect(presenceCount(events, segments, 1, [0, 1], [0, 1, 2, 3])).toEqual({ with: 4, of: 4 })
  })
})

describe('stimulusEvents', () => {
  const lanes = stimulusEvents(events, segments, 1, [{ id: 0, name: 'A', ids: [0] }, { id: 1, name: 'B', ids: [1] }, { id: 2, name: 'C', ids: [2] }], [0, 1, 2, 3])

  test('a lane per event occurring there, in the order people usually first meet it', () => {
    // A: first onsets 100, 8000, 300 (median 300); B: 50, 60 (median 55). C never occurs.
    expect(lanes.lanes.map(l => [l.name, l.first])).toEqual([
      ['B', 55],
      ['A', 300],
    ])
  })

  test('each lane counts its people, out of everyone recorded and anyone with it unrecorded', () => {
    const a = lanes.lanes.find(l => l.name === 'A')
    expect(a).toMatchObject({ people: 3, of: 4, times: 4 })
    expect(lanes.lanes.find(l => l.name === 'B')).toMatchObject({ people: 2, of: 3, times: 2 })
  })

  test('onsets fall in half-second bins on one scale', () => {
    expect(lanes.bin).toBe(500)
    const a = lanes.lanes.find(l => l.name === 'A')
    expect(a?.bins.length).toBe(21)
    expect([a?.bins[0], a?.bins[4], a?.bins[16]]).toEqual([2, 1, 1])
    expect(lanes.tallest).toBe(2)
  })

  test('still recording steps at every start and end', () => {
    expect(lanes.recorded).toBe(3)
    expect(lanes.longest).toBe(9000)
    expect(lanes.extent).toBe(10500)
    expect(lanes.stillRecording).toEqual([
      { at: 0, people: 2 },
      { at: 500, people: 3 },
      { at: 2000, people: 2 },
      { at: 4000, people: 1 },
      { at: 9000, people: 0 },
    ])
  })

  test('a long stimulus takes a longer bin, at most 80 to a lane', () => {
    expect(laneBin(40000)).toBe(500)
    expect(laneBin(40001)).toBe(1000)
    expect(laneBin(600000)).toBe(10000)
  })
})

describe('summarizeIntervalDraft', () => {
  test('pairs starts of one channel with ends of another and marks each error where it happens', () => {
    // Channel 0 starts, channel 1 ends, on stimulus 1.
    const { errors, intervals } = summarizeIntervalDraft(source, segments, 1, 0, 1, [0, 1, 2, 3])
    expect(intervals).toBe(0)
    // P1 starts at 8000 and never ends: the band runs to their recording end.
    expect(errors).toContainEqual({ participant: 1, time: 8000, kind: 'unclosed-start', until: 9000 })
    // P3 ends at 60 with no start.
    expect(errors).toContainEqual(expect.objectContaining({ time: 60, kind: 'orphan-end' }))
  })

  test('pairs each recording row on its own, as the channel is derived: a joined participant does not pair across rows', () => {
    // P1 counts for P0. Row 0 starts at 100 and never ends; row 1 ends at 200 with no start.
    const joined = sourceOf([[], [['Go'], ['Stop']]], [[], [[[100, 0], [], [], []], [[], [200, 0], [], []]]], tableOfRows([['P0'], ['P1', 'P0'], ['P2'], ['P3']]))
    const { intervals, errors } = summarizeIntervalDraft(joined, null, 1, 0, 1, [0])
    expect(intervals).toBe(0)
    expect(errors.map(e => e.kind).sort()).toEqual(['orphan-end', 'unclosed-start'])
  })
})

describe('coincidences', () => {
  test('marks the moments two channels about to join fire within 20 ms of each other', () => {
    // Stimulus 1: P0 has A at 100 and B at 110 (together) and B at 500 alone; P1 has A at 100 and B at 200 (apart).
    const view = viewOf(
      [[], [['A'], ['B']]],
      [[], [[[100, 0], [100, 0], [], []], [[110, 0, 500, 0], [200, 0], [], []]]]
    )
    const found = coincidences(view, [0, 1], [1], [0, 1, 2, 3])
    expect(found.total).toBe(1)
    expect(found.recordings).toBe(1)
    expect(Array.from(found.at.get('1:0') ?? [])).toEqual([110])
  })
})
