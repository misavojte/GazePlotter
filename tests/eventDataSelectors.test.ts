/**
 * Event-channel reads: the channel items a stimulus shows (in the channel
 * library's order, narrowed by a name selection), and the study-wide
 * channel summary behind the Create-intervals step (names, stimuli, counts,
 * onsets, interval parts).
 */

import { describe, expect, test } from 'vitest'
import { getEventChannels, getSelectedEventChannels } from '$lib/data/engine/selectors/eventDataSelectors'
import { getEventChannelSummary } from '$lib/data/engine/eventIntervals'
import { makeTestEngine } from './helpers/testEngine'

// Occurrences go to the engine's binary reader, as in production.
const engineWith = ({ data, events }: { data: string[][][]; events: number[][][][] }) => makeTestEngine([], { eventData: data, events, eventsSelections: [{ id: 3, name: 'Clicks', members: ['Click'] }] })

const twoStimuli = () =>
  engineWith({
    data: [
      [
        ['Click', 'Click', '#888888'],
        ['Task', 'Task', '#888888'],
      ],
      [['Click', 'Click', '#888888']],
    ],
    events: [
      [
        // Click on S0: P0 has 2 occurrences, P1 has 1
        [
          [10, 0, 20, 0],
          [30, 0],
        ],
        // Task on S0: P0 has 1 occurrence
        [[100, 50], []],
      ],
      [
        // Click on S1: P1 has 1 occurrence
        [[], [5, 0]],
      ],
    ],
  })

describe('getEventChannels', () => {
  test('the channel items on a stimulus, in the library order, by item id', () => {
    const engine = twoStimuli()
    expect(getEventChannels(engine, 0)).toEqual([
      { id: 0, name: 'Click', color: '#888888' },
      { id: 1, name: 'Task', color: '#888888' },
    ])
    expect(getEventChannels(engine, 1)).toEqual([{ id: 0, name: 'Click', color: '#888888' }])
  })

  test('a selection narrows by name; an unknown selection does not narrow', () => {
    const engine = twoStimuli()
    expect(getSelectedEventChannels(engine, 0, 3).map(c => c.name)).toEqual(['Click'])
    expect(getSelectedEventChannels(engine, 0, 99).map(c => c.name)).toEqual(['Click', 'Task'])
  })
})

describe('getEventChannelSummary', () => {
  test('one entry per channel item across stimuli', () => {
    expect(getEventChannelSummary(twoStimuli())).toEqual([
      { name: 'Click', stimulusCount: 2, occurrenceCount: 4, firstOnset: 5, isInterval: false },
      { name: 'Task', stimulusCount: 1, occurrenceCount: 1, firstOnset: 100, isInterval: false },
    ])
  })

  test('two parts of one item count together', () => {
    const summary = getEventChannelSummary(
      engineWith({
        data: [[['click_a', 'Click', '#888888']], [['click_b', 'Click', '#888888']]],
        events: [[[[10, 0]]], [[[3, 0]]]],
      })
    )
    expect(summary).toEqual([{ name: 'Click', stimulusCount: 2, occurrenceCount: 2, firstOnset: 3, isInterval: false }])
  })

  test('a channel with no occurrences reports an Infinity first onset, on no stimulus', () => {
    // The event store keeps only cells that hold occurrences: a channel without any is on no stimulus.
    expect(getEventChannelSummary(engineWith({ data: [[['Empty', 'Empty', '#888888']]], events: [[[]]] }))).toEqual([
      { name: 'Empty', stimulusCount: 0, occurrenceCount: 0, firstOnset: Infinity, isInterval: false },
    ])
  })

  test('flags an item holding an interval part', () => {
    const summary = getEventChannelSummary(
      engineWith({
        data: [
          [
            ['task-0', 'task-0', '#888888'],
            ['task', 'task', '#888888', 'interval'],
          ],
        ],
        events: [[[[1, 0]], [[1, 5]]]],
      })
    )
    expect(summary.map(entry => [entry.name, entry.isInterval])).toEqual([
      ['task-0', false],
      ['task', true],
    ])
  })

  test('empty engine yields empty summary', () => {
    expect(getEventChannelSummary(engineWith({ data: [[], []], events: [[], []] }))).toEqual([])
  })
})
