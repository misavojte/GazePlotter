/**
 * Unit tests for the kernel's event resolution rule (`mergeEvents`): the
 * single implementation that folds `EventContribution`s into the channels
 * and occurrences. Pins: name resolution, '*' wildcard expansion, one
 * study-wide part per channel name, drop-with-warning aggregation, and
 * what the import covers (every recording it read).
 */

import { describe, expect, test } from 'vitest'
import { mergeEvents } from '$lib/data/ingest/kernel/sink'
import type { EventContribution } from '$lib/data/ingest/kernel/sink'
import { blankDataset } from '$lib/data/ingest/kernel/sink'
import { rowLibrary } from '$lib/data/parts/library'
import { CHANNEL_IMPORTED } from '$lib/data/libraries'
import type { DataType } from '$lib/data/types'
import { nestedOccurrences } from './helpers/libraryTables'
import { emptySegmentTable } from '$lib/data/evidence/store'

/** A study of one recording per participant, showing every stimulus, with no rows. */
function makeData(stimuli: string[], participants: string[]): DataType {
  const blank = blankDataset()
  const recordings = participants.map((name, p) => ({
    id: p,
    participant: p,
    name,
    clock: 'device' as const,
    frame: 'screen' as const,
    originUs: 0,
    durationUs: 1000,
    sections: stimuli.map((_, s) => ({ stimulus: s, startUs: s * 100, endUs: s * 100 + 100 })),
  }))
  return {
    ...blank,
    stimuli: rowLibrary(stimuli),
    participants: rowLibrary(participants),
    evidence: { ...blank.evidence, recordings, segments: emptySegmentTable(recordings.length) },
  }
}

function ev(partial: Partial<EventContribution>): EventContribution {
  return {
    stimulus: 'S1',
    participant: 'P1',
    channel: 'Click',
    start: 100,
    duration: 0,
    ...partial,
  }
}

/** The occurrences as [stimulus][channel on it] → [part, buffers per participant]. */
const nested = (data: DataType) => nestedOccurrences(data.events, data.stimuli.partIds, data.participants.partIds)

describe('mergeEvents', () => {
  test('resolves names, makes a part and an item per channel name, covers every recording read', () => {
    const data = makeData(['S1', 'S2'], ['P1', 'P2'])
    const warnings = mergeEvents(data, [ev({ start: 100, duration: 50, channel: 'Task' })])

    expect(warnings).toEqual([])
    // P2 has no occurrence, and is covered: none of these events, not unknown.
    expect(data.events.entries.map(e => Array.from(e.covers))).toEqual([[0, 1]])
    const part = data.channels.partNamed(CHANNEL_IMPORTED, 'Task')
    expect(data.channels.itemName[data.channels.partItem[part]]).toBe('Task')
    expect(data.channels.itemColor[data.channels.partItem[part]]).toBe('#888888')
    expect(nested(data)[0]).toEqual([[part, [[100, 50], []]]])
    expect(nested(data)[1]).toEqual([])
  })

  test('preserves duration 0 as discrete and custom color', () => {
    const data = makeData(['S1'], ['P1'])
    mergeEvents(data, [ev({ duration: 0, color: '#ff0000' })])

    expect(data.channels.itemColor[data.channels.order[0]]).toBe('#ff0000')
    expect(nested(data)[0][0][1][0]).toEqual([100, 0])
  })

  test("wildcard '*' applies the occurrence to every participant", () => {
    const data = makeData(['S1'], ['P1', 'P2', 'P3'])
    const warnings = mergeEvents(data, [ev({ participant: '*', start: 10, duration: 5 })])

    expect(warnings).toEqual([])
    expect(nested(data)[0][0][1]).toEqual([[10, 5], [10, 5], [10, 5]])
  })

  test('one part per channel name across stimuli, occurrences per stimulus', () => {
    const data = makeData(['S1', 'S2'], ['P1'])
    mergeEvents(data, [ev({ start: 1 }), ev({ start: 2 }), ev({ stimulus: 'S2', start: 3 })])

    expect(data.channels.partIds).toBe(1)
    expect(data.channels.order).toHaveLength(1)
    expect(nested(data)[0]).toEqual([[0, [[1, 0, 2, 0]]]])
    expect(nested(data)[1]).toEqual([[0, [[3, 0]]]])
  })

  test('drops unknown names and says them in one warning', () => {
    const data = makeData(['S1'], ['P1'])
    const warnings = mergeEvents(data, [ev({ stimulus: 'Nope' }), ev({ stimulus: 'Nope' }), ev({ participant: 'Ghost' }), ev({ start: 7 })])

    expect(warnings).toEqual(['Skipped 3 event rows with no loaded stimulus "Nope" or participant "Ghost".'])
    // The resolvable one still landed.
    expect(nested(data)[0][0][1][0]).toEqual([7, 0])
    expect(data.events.entries).toHaveLength(1)
  })

  test('twins (one name up to case and spaces, kept apart) take the events of their exact name', () => {
    const data = makeData(['Shelf', 'shelf '], ['Anna', 'anna', 'Bob'])
    const warnings = mergeEvents(data, [
      ev({ stimulus: 'shelf', participant: 'anna', start: 1 }),
      ev({ stimulus: 'Shelf', participant: 'Anna', start: 2 }),
      ev({ stimulus: 'SHELF', participant: 'Bob', start: 3 }),
      ev({ stimulus: 'Shelf', participant: 'ANNA', start: 4 }),
      ev({ stimulus: 'Shelf', participant: 'bob ', start: 5 }),
    ])

    // A name that fits several twins and none exactly is reported, not given to the first twin.
    expect(warnings).toEqual(['Skipped 2 event rows with no loaded stimulus "SHELF" or participant "ANNA".'])
    expect(nested(data)[0]).toEqual([[0, [[2, 0], [], [5, 0]]]])
    expect(nested(data)[1]).toEqual([[0, [[], [1, 0], []]]])
  })

  test('no entry, so nothing covered, when every contribution is dropped', () => {
    const data = makeData(['S1'], ['P1'])
    const warnings = mergeEvents(data, [ev({ stimulus: 'Nope' })])

    expect(warnings).toHaveLength(1)
    expect(data.events.entries).toHaveLength(0)
    expect(data.channels.partIds).toBe(0)
    expect(nested(data)[0]).toEqual([])
  })
})
