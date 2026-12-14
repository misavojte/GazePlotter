/**
 * What counts of the event store, binary by stimulus row, channel part and
 * participant row: the layout `EventStore.current` builds, zero-allocation
 * subarray reads, out-of-range guards, the per-part summaries and the one
 * stimulus reconstruction.
 */

import { describe, expect, test } from 'vitest'
import { EventBufferReader } from '$lib/data/binary'
import { EventStore } from '$lib/data/events/store'
import { cellsFromNested, type OccurrencesJson } from './helpers/libraryTables'

// Two stimuli; stride-2 [start, duration, ...] per (channel part, participant).
// S0: part 0 Click (P0 two occurrences, P1 one), part 1 Task (P0 one). S1: part 0 Click (P1 one).
const sample = (): OccurrencesJson => [
  [
    [
      0,
      [
        [10, 0, 20, 0],
        [30, 0],
      ],
    ],
    [1, [[100, 50], []]],
  ],
  [[0, [[], [5, 0]]]],
]

const binary = (json: OccurrencesJson, stimuli = 0, participants = 0) => new EventStore([{ ...cellsFromNested(json), id: 0, covers: new Uint32Array(0) }]).current(stimuli, participants)

describe('EventStore.current', () => {
  test('packs occurrences contiguously with a correct index and the channel parts', () => {
    const buffers = binary(sample())
    expect(buffers.stimuliCount).toBe(2)
    expect(buffers.maxParticipants).toBe(2)
    expect(Array.from(buffers.channelOffsets)).toEqual([0, 2, 3])
    expect(Array.from(buffers.channelPart)).toEqual([0, 1, 0])
    expect(buffers.occurrenceBuffer.length).toBe(4 + 2 + 2 + 0 + 0 + 2)
  })

  test('the rows cover what is asked for', () => {
    const buffers = binary(sample(), 4, 5)
    expect(buffers.maxParticipants).toBe(5)
    expect(buffers.stimuliCount).toBe(4)
  })

  test('nothing stored yields a valid empty layout', () => {
    const buffers = EventStore.empty().current(0, 0)
    expect(buffers.stimuliCount).toBe(0)
    expect(buffers.maxParticipants).toBe(0)
    expect(buffers.occurrenceBuffer.length).toBe(0)
    expect(Array.from(buffers.channelOffsets)).toEqual([0])
  })
})

describe('EventBufferReader.occurrences', () => {
  const reader = new EventBufferReader(binary(sample()))

  test('returns the stride-2 buffer for a (stimulus, channel, participant)', () => {
    expect(Array.from(reader.occurrences(0, 0, 0))).toEqual([10, 0, 20, 0])
    expect(Array.from(reader.occurrences(0, 0, 1))).toEqual([30, 0])
    expect(Array.from(reader.occurrences(0, 1, 0))).toEqual([100, 50])
    expect(Array.from(reader.occurrences(1, 0, 1))).toEqual([5, 0])
  })

  test('is a zero-allocation view into the shared buffer', () => {
    const view = reader.occurrences(0, 0, 0)
    expect(view).toBeInstanceOf(Float32Array)
    expect(view.buffer).toBe(reader.occurrences(0, 0, 1).buffer)
  })

  test('empty cells and out-of-range indices return an empty view', () => {
    expect(reader.occurrences(0, 1, 1).length).toBe(0)
    expect(reader.occurrences(1, 0, 0).length).toBe(0)
    expect(reader.occurrences(5, 0, 0).length).toBe(0)
    expect(reader.occurrences(0, 9, 0).length).toBe(0)
    expect(reader.occurrences(0, 0, 9).length).toBe(0)
    expect(reader.occurrences(0, -1, 0).length).toBe(0)
  })

  test('channels name their parts; a part is found on a stimulus row', () => {
    expect(reader.channelCount(0)).toBe(2)
    expect(reader.channelCount(1)).toBe(1)
    expect(reader.channelPart(0, 1)).toBe(1)
    expect(reader.channelOf(0, 1)).toBe(1)
    expect(reader.channelOf(1, 1)).toBe(-1)
  })
})

describe('EventBufferReader summaries', () => {
  test('occurrences of a part over every stimulus and participant', () => {
    const reader = new EventBufferReader(binary(sample()))
    expect(reader.partOccurrenceCount(0)).toBe(4)
    expect(reader.partOccurrenceCount(1)).toBe(1)
    expect(reader.partOccurrenceCount(7)).toBe(0)
  })

  test('presence', () => {
    expect(new EventBufferReader(binary(sample())).hasAnyEvents()).toBe(true)
    expect(new EventBufferReader(binary([[[0, [[]]]], []])).hasAnyEvents()).toBe(false)
  })
})

describe('EventBufferReader reconstruction', () => {
  test('stimulusJson reconstructs one stimulus', () => {
    expect(new EventBufferReader(binary(sample())).stimulusJson(1)).toEqual([[0, [[], [5, 0]]]])
  })
})
