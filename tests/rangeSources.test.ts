/**
 * The sources of a time-range bound (plot pane and Metric Data export): `Time`
 * plus the event channels of the stimuli, and, without any, a note in place of
 * a menu row (information is text, never a disabled option).
 */

import { describe, expect, test } from 'vitest'
import { rangeSources } from '$lib/plots/shared/timeRange'
import { makeTestEngine } from './helpers/testEngine'

// Stimulus 0 has Task start and Response; stimulus 1 has Task start; stimulus 2 none.
const engine = () =>
  makeTestEngine([[[]], [[]], [[]]], {
    eventData: [
      [
        ['Task start', 'Task start'],
        ['Response', 'Response'],
      ],
      [['Task start', 'Task start']],
      [],
    ],
    events: [[[[100, 0]], [[900, 0]]], [[[50, 0]]], []],
  })

const labels = (r: ReturnType<typeof rangeSources>) => r.options.map(o => o.label)

describe('rangeSources', () => {
  test('lists Time, then the channels, with partial coverage named', () => {
    const r = rangeSources(engine(), [0, 1])
    expect(labels(r)).toEqual(['Time', 'Task start', 'Response'])
    expect(r.options[2].detail).toBe('Event on 1 of 2 stimuli')
    expect(r).toMatchObject({ hasEvents: true, note: null })
  })

  test('a stimulus without events: only Time, and a note naming it', () => {
    const e = engine()
    const r = rangeSources(e, [2])
    expect(labels(r)).toEqual(['Time'])
    expect(r.hasEvents).toBe(false)
    expect(r.note).toMatch(/^No events on .+\. Events can also start or end the range: a stimulus onset, a response, or a physiological moment such as galvanic skin response crossing a threshold or a change in HRV\.$/)
    expect(r.options.some(o => o.disabled)).toBe(false)
  })

  test('an event a bound names but the stimuli lack stays pickable, so it can be switched back', () => {
    const r = rangeSources(engine(), [2], ['Response', ''])
    expect(labels(r)).toEqual(['Time', 'Response'])
    expect(r.options[1].detail).toBe('Not on these stimuli')
  })

  test('no event data at all', () => {
    const r = rangeSources(makeTestEngine([[[]]]), [0])
    expect(r.note).toBe('No event data. Events can also start or end the range: a stimulus onset, a response, or a physiological moment such as galvanic skin response crossing a threshold or a change in HRV.')
  })
})
