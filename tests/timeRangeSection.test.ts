/**
 * The plot pane's Time range section as pure functions: the Start menu (one
 * list of events, a lasting one with its typical duration, search past 12),
 * the patch a pick makes (End follows a lasting event, Every or 1st), the
 * follow row (a per-stimulus fact), the summaries and the subtitle facts.
 */
import { describe, expect, it } from 'vitest'
import { makeTestEngine } from './helpers/testEngine'
import {
  WHOLE_RECORDING,
  anchorRepeats,
  endFollowsStart,
  followRow,
  rangeSettingsOf,
  rangeSources,
  rangeSummary,
  sourcePatch,
  sourceValue,
  timeRangeOf,
} from '../src/lib/plots/shared/timeRange'
import { coveredTime, duringRange, intoSpans, recordingTimeAt, type TimeRange } from '../src/lib/data/engine/timeRange'
import { coveredPlay } from '../src/lib/plots/shared/stimulusSpace'
import { stimulusParticipantsGazeSubtitle } from '../src/lib/plots/shared/subtitles'
import { formatPlaybackTime } from '../src/lib/shared/format'

const STIM = 1
const MANY = 2
const NONE = 0

/**
 * Stimulus 1, three people: Response (an instant at 500 ms), Task 1 (lasts
 * 2 s), Probe (an instant, twice for P0 only), Task 3 (1 s, twice for P0) and
 * Mixed (P0: one of 500 ms and one of 0 ms), listed out of onset order.
 * Stimulus 2: 14 instants. Stimulus 0: no events.
 */
const engine = () => {
  const people = [0, 1, 2]
  const fixations = people.map(() => [[0, 30000, 0, 1]])
  const many = Array.from({ length: 14 }, (_, i) => `Mark ${i + 1}`)
  return makeTestEngine([fixations, fixations, fixations], {
    eventData: [
      [],
      ['Task 3', 'Probe', 'Task 1', 'Response', 'Mixed'].map(n => [n, n, '#336699']),
      many.map(n => [n, n, '#996633']),
    ],
    events: [
      [],
      [
        people.map(p => (p === 0 ? [4000, 1000, 6000, 1000] : [4000, 1000])),
        people.map(p => (p === 0 ? [3000, 0, 3500, 0] : [])),
        people.map(() => [1000, 2000]),
        people.map(() => [500, 0]),
        people.map(p => (p === 0 ? [7000, 500, 8000, 0] : [7000, 500])),
      ],
      many.map((_, i) => people.map(() => [i * 100, 0])),
    ],
  })
}

describe('Start menu', () => {
  it('lists Time, then every event in order of median first onset, a lasting one with its typical duration', () => {
    const { options } = rangeSources(engine(), [STIM])
    expect(options.map(o => o.label)).toEqual(['Time', 'Response', 'Task 1', 'Probe', 'Task 3', 'Mixed'])
    const aside = Object.fromEntries(options.map(o => [o.label, o.aside]))
    expect(aside['Task 1']).toBe(formatPlaybackTime(2000))
    expect(aside['Task 3']).toBe(formatPlaybackTime(1000))
    expect(aside.Response).toBeUndefined()
    expect(aside.Probe).toBeUndefined()
    // Details are warnings only.
    expect(options.slice(1).every(o => o.detail === undefined)).toBe(true)
  })

  it('warns on a source only some stimuli have', () => {
    const { options } = rangeSources(engine(), [STIM, NONE])
    expect(options.find(o => o.label === 'Task 1')?.detail).toBe('On 1 of 2 stimuli')
  })

  it('searches past 12 options', () => {
    expect(rangeSources(engine(), [MANY]).search).toBe('Search events')
    expect(rangeSources(engine(), [STIM]).search).toBeUndefined()
    expect(rangeSources(engine(), [NONE]).hasAnchors).toBe(false)
  })
})

describe('Picking at Start', () => {
  const pick = (name: string, opts: { lasts: boolean; every: boolean; follows: boolean }) =>
    sourcePatch('start', sourceValue(name, false), opts)

  it('sets End to the end of a lasting event while End follows, Every where offered', () => {
    expect(pick('Task 3', { lasts: true, every: true, follows: true })).toEqual({
      start: 0,
      startEvent: 'Task 3',
      startShown: undefined,
      startPoint: undefined,
      startOccurrence: 0,
      end: 0,
      endEvent: 'Task 3',
      endShown: undefined,
      endOccurrence: undefined,
      endPoint: 'end',
    })
    expect(pick('Task 3', { lasts: true, every: false, follows: true }).startOccurrence).toBe(1)
    // The patch is the During range the engine knows.
    const during = { ...WHOLE_RECORDING, ...pick('Task 3', { lasts: true, every: true, follows: true }) }
    expect(rangeSummary(during, { start: true, end: false })).toBe('During every Task 3')
  })

  it('leaves an End that does not follow alone', () => {
    const patch = pick('Task 3', { lasts: true, every: true, follows: false })
    expect('endEvent' in patch).toBe(false)
  })

  it('gives an instant its 1st occurrence and leaves End alone', () => {
    expect(pick('Response', { lasts: false, every: true, follows: true })).toEqual({
      start: 0,
      startEvent: 'Response',
      startShown: undefined,
      startPoint: undefined,
      startOccurrence: 1,
    })
  })

  it('opens a following End again on Time', () => {
    expect(sourcePatch('start', '', { lasts: false, every: true, follows: true })).toMatchObject({ startEvent: undefined, end: 0, endEvent: undefined })
  })

  it('lets End follow while it is open or the end of the Start, so arrow steps keep During', () => {
    expect(endFollowsStart(duringRange('Task 1', 0))).toBe(true)
    expect(endFollowsStart({})).toBe(true)
    expect(endFollowsStart({ endEvent: 'Response' })).toBe(false)
    expect(endFollowsStart({ end: 3000 })).toBe(false)
  })

  it('writes through the one key table, both ways', () => {
    const range: TimeRange = { ...duringRange('Task 3', 0), start: 0, end: 0 }
    expect(timeRangeOf(rangeSettingsOf(range))).toMatchObject(range)
    expect(rangeSettingsOf({ startEvent: 'Task 3', endPoint: 'end' })).toEqual({ timelineStartEvent: 'Task 3', timelineEndPoint: 'end' })
  })
})

describe('Follow row', () => {
  it('shows where the event repeats in some recording of the stimuli, a per-stimulus fact', () => {
    const e = engine()
    expect(anchorRepeats(e, [STIM], 'Task 3', false)).toBe(true)
    expect(anchorRepeats(e, [STIM], 'Probe', false)).toBe(true)
    expect(anchorRepeats(e, [STIM], 'Task 1', false)).toBe(false)
    expect(anchorRepeats(e, [STIM], 'Response', false)).toBe(false)
    expect(anchorRepeats(e, [NONE, STIM], 'Task 3', false)).toBe(true)
  })

  it('hides the point select on a During range and under End of', () => {
    const during = duringRange('Task 3', 0)
    expect(followRow(during, 'start', { repeats: true, lasts: true })).toEqual({ occurrence: true, point: false })
    expect(followRow(during, 'end', { repeats: true, lasts: true })).toEqual({ occurrence: false, point: false })
    const fromEnd: TimeRange = { startEvent: 'Task 3', startPoint: 'end', startOccurrence: 1 }
    expect(followRow(fromEnd, 'start', { repeats: true, lasts: true })).toEqual({ occurrence: true, point: true })
    expect(followRow(fromEnd, 'start', { repeats: false, lasts: true })).toEqual({ occurrence: false, point: true })
    expect(followRow({ startEvent: 'Response' }, 'start', { repeats: false, lasts: false })).toEqual({ occurrence: false, point: false })
    expect(followRow({}, 'start', { repeats: true, lasts: true })).toEqual({ occurrence: false, point: false })
  })
})

describe('Summaries', () => {
  const once = { start: false, end: false }
  const twice = { start: true, end: true }

  it('says the range in the words of the pane', () => {
    expect(rangeSummary({}, once)).toBe('Whole recording')
    expect(rangeSummary({ start: 500 }, once)).toBe('From 500 ms')
    expect(rangeSummary({ start: 500, end: 2000 }, once)).toBe('500–2000 ms')
    expect(rangeSummary(duringRange('Task 1', 0), once)).toBe('During Task 1')
    expect(rangeSummary(duringRange('Task 3', 0), twice)).toBe('During every Task 3')
    expect(rangeSummary(duringRange('Task 3', 2), twice)).toBe('During 2nd Task 3')
    expect(
      rangeSummary({ startEvent: 'Response', start: -200, startOccurrence: 0, endEvent: 'Response', end: 800 }, twice)
    ).toBe('Response −200 ms → Response +800 ms, every')
    expect(rangeSummary({ startEvent: 'Task 3', startPoint: 'end', startOccurrence: 1 }, twice)).toBe('End of 1st Task 3 →')
    expect(rangeSummary({ startEvent: 'Task 3', startPoint: 'end' }, once)).toBe('End of Task 3 →')
  })

  it('never uses the old words', () => {
    const words = [rangeSummary({}, once), rangeSummary({ startEvent: 'Task 3', startPoint: 'end' }, once)].join(' ')
    expect(words).not.toMatch(/trial|interval|offset/i)
  })
})

describe('Subtitle facts', () => {
  const facts = (over: object) => {
    const item = { item: { settings: { stimulusId: STIM, ...over } }, engine: engine() }
    return Object.fromEntries((stimulusParticipantsGazeSubtitle(item) ?? []).map(p => [p.label, p.value]))
  }

  it('say nothing about the range: not the range, whom it left out, a start before the recording or a 0 ms occurrence', () => {
    const settings = [
      {},
      rangeSettingsOf(duringRange('Mixed', 0)),
      { timelineStartEvent: 'Probe' },
      { timelineStartEvent: 'Response', timelineStart: -600 },
      { ...rangeSettingsOf(duringRange('Mixed', 0)), timelineStart: 0, timelineEnd: 0 },
    ]
    for (const over of settings) expect(Object.keys(facts(over))).toEqual(['Active stimulus', 'Active participant selection'])
  })
})

describe('Play rail over every occurrence', () => {
  const spans = Float64Array.of(1000, 2000, 5000, 5500)

  it('maps covered time to recording time and back, the gap left out', () => {
    expect(coveredTime(spans, 1500)).toBe(500)
    expect(coveredTime(spans, 3000)).toBe(1000)
    expect(recordingTimeAt(spans, 500)).toBe(1500)
    expect(recordingTimeAt(spans, 1200)).toBe(5200)
    expect(recordingTimeAt(spans, 9999)).toBe(5500)
  })

  it('moves the clock across a gap to the next occurrence', () => {
    expect(intoSpans(spans, 1500)).toBe(1500)
    expect(intoSpans(spans, 3000)).toBe(5000)
    expect(intoSpans(spans, 9000)).toBe(5500)
  })

  it('runs over the spans only for every occurrence of an event, an open end closed', () => {
    expect(coveredPlay(Float64Array.of(-50, 100, 400, Infinity), true, 'Task 3', 900)).toEqual({ spans: Float64Array.of(0, 100, 400, 900), event: 'Task 3' })
    expect(coveredPlay(spans, false, 'Task 3', 900)).toBeNull()
    expect(coveredPlay(Float64Array.of(0, 100), true, 'Task 3', 900)).toBeNull()
  })
})
