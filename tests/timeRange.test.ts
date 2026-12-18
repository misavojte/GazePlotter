/**
 * Time ranges anchored on events: the first onset of a channel (by displayed
 * name) per recording, shifts, missing events, and the per-participant ranges
 * every plot and export resolves through `resolveRanges`.
 */
import { describe, expect, it } from 'vitest'
import { makeTestEngine } from './helpers/testEngine'
import {
  endIsSameOccurrence,
  eventOccurrences,
  eventRangeText,
  isDuring,
  occurrenceWord,
  offsetText,
  recordingMsText,
  resolveRange,
  resolveRanges,
  ENDED_BEFORE,
} from '../src/lib/data/engine/timeRange'
import { exportMetrics } from '../src/lib/data/export/mappers/metrics'
import { distributionParticipants } from '../src/lib/plots/shared/distribution'
import { buildBeeswarmInput } from '../src/lib/plots/shared/distribution/beeswarm/input'
import {
  endSourceOptions,
  boundSourceValue,
  sourceOf,
  sourceValue,
  noRangePlaceholder,
  occurrenceOptions,
  rangeSources,
  timeAxisQuantity,
  axisRangeQualifierOf,
} from '../src/lib/plots/shared/timeRange'

const STIM = 1
// P0 records 0–400 ms, P1 0–200 ms.
const SEGMENTS: number[][][] = [
  [
    [0, 100, 0, 1],
    [130, 200, 0, 2],
    [220, 400, 0],
  ],
  [[0, 200, 0]],
]
// P0: "Task start" at 120 and again at 300 (stored out of order); "Response" at
// 100 (before the task: a stray answer) and 350; "GIS visible" 50–150 and
// 250–300. P1 has none of them.
const engine = () =>
  makeTestEngine([[], SEGMENTS], {
    eventData: [
      [],
      [
        ['Task start', 'Task start', '#101010'],
        ['Response', 'Response', '#202020'],
        ['GIS visible', 'GIS visible', '#303030'],
      ],
    ],
    events: [
      [],
      [
        [[300, 0, 120, 0], []],
        [[100, 0, 350, 0], []],
        [[50, 100, 250, 50], []],
      ],
    ],
  })
const window = (range: Parameters<typeof resolveRange>[3], participant = 0) =>
  resolveRange(engine(), STIM, participant, range)

describe('recordingMsText', () => {
  it('rounds once and drops a bound that rounds to 0 ms', () => {
    expect(recordingMsText(undefined)).toBeNull()
    expect(recordingMsText(NaN)).toBeNull()
    expect(recordingMsText(Infinity)).toBeNull()
    expect(recordingMsText(0.4)).toBeNull()
    expect(recordingMsText(0.5)).toBe('1 ms')
    expect(recordingMsText(1200.4)).toBe('1200 ms')
    expect(recordingMsText(-2.5)).toBe('−3 ms')
  })
})

describe('offsetText', () => {
  it('prints the bare term for an absent, non-finite or zero-rounding offset', () => {
    for (const ms of [undefined, NaN, Infinity, -Infinity, 0.4]) expect(offsetText('Task start', ms)).toBe('Task start')
    expect(offsetText('Task start', 200)).toBe('Task start + 200 ms')
    expect(offsetText('Task start', -500)).toBe('Task start − 500 ms')
  })
})

describe('time ranges from events', () => {
  it('anchors on the first onset of the channel, in each trial', () => {
    const e = engine()
    expect(eventOccurrences(e, STIM, 0, 'Task start').occurrences[0]?.onset).toBe(120)
    expect(eventOccurrences(e, STIM, 0, ' Task start ').occurrences[0]?.onset).toBe(120)
    expect(eventOccurrences(e, STIM, 1, 'Task start').occurrences).toEqual([])
    expect(resolveRange(e, STIM, 0, { startEvent: 'Task start', start: 30, endEvent: 'Response' })).toMatchObject({
      ok: true,
      spans: Float64Array.of(150, 350),
    })
    // A negative shift reaches before the event; never before time 0, and never past the recording's end.
    expect(resolveRange(e, STIM, 0, { startEvent: 'Task start', start: -500 })).toEqual({
      ok: true,
      spans: Float64Array.of(0, 400),
    })
    // Without the event there is no window, and the reason names it.
    expect(resolveRange(e, STIM, 1, { startEvent: 'Task start' })).toEqual({ ok: false, reason: 'no Task start' })
    // An end with nothing after the start leaves no window.
    expect(resolveRange(e, STIM, 0, { start: 360, endEvent: 'Response' })).toEqual({
      ok: false,
      reason: 'no Response after the start',
    })
    // Plain ms ranges are as before.
    expect(resolveRange(e, STIM, 1, { start: 50, end: 100 })).toMatchObject({ ok: true, spans: Float64Array.of(50, 100) })
    // A range past the recording's end stops there; one that starts after it has no range, never a 0.
    expect(resolveRange(e, STIM, 1, { start: 50, end: 1000 })).toMatchObject({ ok: true, spans: Float64Array.of(50, 200) })
    expect(resolveRange(e, STIM, 1, { start: 300 })).toEqual({ ok: false, reason: ENDED_BEFORE })
    expect(resolveRanges(e, STIM, [0, 1], { start: 300 })).toMatchObject({ participantIds: [0], leftOut: { count: 1, reason: ENDED_BEFORE } })
  })

  it('reads a non-finite bound as absent, as the labels do', () => {
    const e = engine()
    expect(resolveRange(e, STIM, 1, { start: NaN, end: NaN })).toMatchObject({ ok: true, spans: Float64Array.of(0, 200) })
    expect(resolveRange(e, STIM, 1, { start: 50, end: Infinity })).toMatchObject({ ok: true, spans: Float64Array.of(50, 200) })
    expect(resolveRange(e, STIM, 0, { startEvent: 'Task start', start: NaN })).toEqual(
      resolveRange(e, STIM, 0, { startEvent: 'Task start' })
    )
    expect(window({ startEvent: 'Task start', endEvent: 'Response', end: NaN })).toEqual(
      window({ startEvent: 'Task start', endEvent: 'Response' })
    )
    expect(window({ endEvent: 'Response', end: NaN })).toEqual(window({ endEvent: 'Response' }))
    expect(window({ start: Infinity, endEvent: 'Response' })).toEqual(window({ endEvent: 'Response' }))
  })

  it('resolves each kind of bound the way the design table says', () => {
    // Task start → Response: the first Response AFTER the start, not the stray one at 100.
    expect(window({ startEvent: 'Task start', endEvent: 'Response' })).toMatchObject({ ok: true, spans: Float64Array.of(120, 350) })
    // GIS visible (onset) → GIS visible (end): exactly while it was visible, one occurrence.
    expect(window({ startEvent: 'GIS visible', endEvent: 'GIS visible', endPoint: 'end' })).toMatchObject({ ok: true, spans: Float64Array.of(50, 150) })
    // Task start → Task start +2000: a fixed window from the same occurrence.
    expect(window({ startEvent: 'Task start', endEvent: 'Task start', end: 2000 })).toMatchObject({ ok: true, spans: Float64Array.of(120, 400) })
    // 2nd Task start → Response: the answer that followed the second task.
    expect(window({ startEvent: 'Task start', startOccurrence: 2, endEvent: 'Response' })).toMatchObject({ ok: true, spans: Float64Array.of(300, 350) })
    // Task start −50 → Task start: a 50 ms baseline before the event.
    expect(window({ startEvent: 'Task start', start: -50, endEvent: 'Task start' })).toMatchObject({ ok: true, spans: Float64Array.of(70, 120) })
    // The last occurrence, and the end of an interval as the start.
    expect(window({ startEvent: 'Task start', startOccurrence: -1 })).toMatchObject({ ok: true, spans: Float64Array.of(300, 400) })
    expect(window({ startEvent: 'GIS visible', startPoint: 'end', startOccurrence: 2 })).toMatchObject({ ok: true, spans: Float64Array.of(300, 400) })
    // The 2nd occurrence after the start: GIS visible ends at 150 and 300, both after 0.
    expect(window({ endEvent: 'GIS visible', endPoint: 'end', endOccurrence: 2 })).toMatchObject({ ok: true, spans: Float64Array.of(0, 300) })
    // What is missing is named.
    expect(window({ startEvent: 'Task start', startOccurrence: 3 })).toEqual({ ok: false, reason: 'no 3rd Task start' })
    expect(window({ startEvent: 'Task start', startOccurrence: 2, endEvent: 'GIS visible' })).toEqual({
      ok: false,
      reason: 'no GIS visible after the start',
    })
    expect(window({ startEvent: 'Task start' }, 1)).toEqual({ ok: false, reason: 'no Task start' })
  })

  it('keeps the participants with a window and counts the others', () => {
    const e = engine()
    expect(resolveRanges(e, STIM, [0, 1], { startEvent: 'Task start' })).toEqual({
      participantIds: [0],
      offsets: Uint32Array.of(0, 1),
      spans: Float64Array.of(120, 400),
      leftOut: { count: 1, reason: 'no Task start' },
    })
    const axis = distributionParticipants(e, { stimulusId: STIM, timelineStartEvent: 'Task start', timelineStart: 10 })
    expect(axis.scopes.map(s => [s.participantId, s.spans[0]])).toEqual([[0, 130]])
    expect(axis.leftOut).toEqual({ count: 1, reason: 'no Task start' })
  })

  it('says why a comparison plot is empty when nobody has a window, before its own empty text', () => {
    const input = buildBeeswarmInput(
      {
        data: [],
        timeline: { min: 0, max: 1, ticks: [] } as never,
        dataMax: 0,
        noParticipants: true,
        leftOut: { count: 13, reason: 'no 2nd GIS visible' },
      },
      null,
      { statisticalOverlay: 'none', orientation: 'horizontal', timelineStartEvent: 'GIS visible', timelineStartOccurrence: 2 },
      { emptyPlaceholder: 'No AOIs to show on this stimulus.' }
    )
    expect(input.noRange).toEqual(noRangePlaceholder('no 2nd GIS visible'))
    expect(input.axisLabel).not.toContain('without')
  })

  it('offers the occurrences the data has, warning only where trials lack one', () => {
    const e = engine()
    // P0 has Task start twice, P1 never: 2 recordings, each occurrence missing in one.
    expect(occurrenceOptions(e, [STIM], 'Task start', false, 'start').map(o => [o.label, o.detail])).toEqual([
      ['1st', 'Missing in 1 of 2 recordings'],
      ['2nd', 'Missing in 1 of 2 recordings'],
      ['Last', 'Missing in 1 of 2 recordings'],
    ])
    // The same words at the end, with no note: it counts after each trial's own start.
    expect(occurrenceOptions(e, [STIM], 'Task start', false, 'end').map(o => [o.label, o.detail])).toEqual([
      ['1st', undefined],
      ['2nd', undefined],
      ['Last', undefined],
    ])
    // A choice no trial has stays listed, so it can be seen and changed.
    expect(occurrenceOptions(e, [STIM], 'Task start', false, 'start', { current: 4 }).at(-2)).toEqual({ value: '4', label: '4th', detail: 'Missing in every recording' })
  })

  it('puts no note on an occurrence every trial has', () => {
    // As above, but P1 also has one Task start (at 500): the 1st and the Last
    // exist in both recordings, only the 2nd is missing in P1's.
    const e = makeTestEngine([[], SEGMENTS], {
      eventData: [[], [['Task start', 'Task start', '#101010']]],
      events: [[], [[[300, 0, 120, 0], [500, 0]]]],
    })
    expect(occurrenceOptions(e, [STIM], 'Task start', false, 'start').map(o => [o.label, o.detail])).toEqual([
      ['1st', undefined],
      ['2nd', 'Missing in 1 of 2 recordings'],
      ['Last', undefined],
    ])
  })

  it('words an event range once for plots and the codebook', () => {
    // Interval notation on recording time; the end counts after the start ("next").
    const text = (range: Parameters<typeof eventRangeText>[0]) => eventRangeText(range)
    expect(text({ startEvent: 'Task start' })).toBe('t ≥ Task start')
    expect(text({ startEvent: 'Task start', endEvent: 'Response' })).toBe('t ∈ [Task start, next Response]')
    expect(text({ startEvent: 'Task start', start: 200, endEvent: 'Response' })).toBe('t ∈ [Task start + 200 ms, next Response]')
    expect(text({ startEvent: 'Task start', endEvent: 'Task start', end: 2000 })).toBe('t ∈ [Task start, Task start + 2000 ms]')
    expect(text({ startEvent: 'Task start', start: -500, endEvent: 'Task start' })).toBe('t ∈ [Task start − 500 ms, Task start]')
    // Negative ties round away from zero (Math.round would give 500).
    expect(text({ startEvent: 'Task start', start: -500.5 })).toBe('t ≥ Task start − 501 ms')
    expect(text({ startEvent: 'Task start', endEvent: 'Response', end: -500.5 })).toBe('t ∈ [Task start, next Response − 501 ms]')
    // An offset that rounds to 0 ms prints no sign and no offset.
    expect(text({ startEvent: 'Task start', start: -0.3 })).toBe('t ≥ Task start')
    expect(text({ startEvent: 'Task start', endEvent: 'Response', end: 0.4 })).toBe('t ∈ [Task start, next Response]')
    // A recording-ms bound that rounds to 0 counts as absent.
    expect(text({ start: -0.3, endEvent: 'Response' })).toBe('t ≤ next Response')
    expect(text({ start: 0.4, endEvent: 'Response' })).toBe('t ≤ next Response')
    expect(text({ startEvent: 'Task start', end: -0.3 })).toBe('t ≥ Task start')
    expect(text({ startEvent: 'Task start', end: 0.4 })).toBe('t ≥ Task start')
    expect(text({ startEvent: 'Question', startOccurrence: 2, endEvent: 'Answer', endOccurrence: 2 })).toBe(
      't ∈ [2nd Question, 2nd following Answer]'
    )
    expect(text({ startEvent: 'Question', startOccurrence: -1, endEvent: 'GIS visible', endPoint: 'end', endOccurrence: -1 })).toBe(
      't ∈ [last Question, end of last GIS visible]'
    )
    expect(text({ start: 500, endEvent: 'Response' })).toBe('t ∈ [500 ms, next Response]')
    expect(text({ endEvent: 'Response' })).toBe('t ≤ next Response')
    expect(text({ startEvent: 'Task start', end: 5000 })).toBe('t ∈ [Task start, 5000 ms]')
    expect(text({ start: 100, end: 200 })).toBeNull()
    expect(occurrenceWord(11)).toBe('11th')
    expect(occurrenceWord(22)).toBe('22nd')
    expect(occurrenceWord(1)).toBe('')
  })

  it('words onset to the end of the same occurrence as "during" it, everywhere', () => {
    const during = { startEvent: 'GIS visible', endEvent: 'GIS visible', endPoint: 'end' as const }
    expect(isDuring(during)).toBe(true)
    expect(isDuring({ ...during, startPoint: 'onset', endOccurrence: 1, start: 0, end: 0 })).toBe(true)
    // A non-finite bound is absent, as in the engine.
    expect(isDuring({ ...during, start: Infinity, end: NaN })).toBe(true)
    expect(isDuring({ ...during, start: Infinity })).toBe(true)
    expect(isDuring({ ...during, start: 50, end: Infinity })).toBe(false)
    expect(endIsSameOccurrence({ startEvent: 'A', endEvent: 'A', start: 0, end: Infinity })).toBe(false)
    expect(endIsSameOccurrence({ startEvent: 'A', endEvent: 'A', start: Infinity, end: 5 })).toBe(true)
    // Any offset, another end occurrence, the start's end, or another event is a plain range.
    expect(isDuring({ ...during, end: 100 })).toBe(false)
    expect(isDuring({ ...during, start: -50 })).toBe(false)
    expect(isDuring({ ...during, endOccurrence: 2 })).toBe(false)
    expect(isDuring({ ...during, startPoint: 'end' })).toBe(false)
    expect(isDuring({ ...during, endPoint: 'onset' })).toBe(false)
    expect(isDuring({ ...during, endEvent: 'Response' })).toBe(false)
    // One occurrence, onset to offset, is the interval itself, its occurrence named
    // (as 'every' is another choice).
    expect(eventRangeText(during)).toBe('t ∈ 1st GIS visible')
    expect(eventRangeText({ ...during, startOccurrence: 0 })).toBe('t ∈ every GIS visible')
    expect(eventRangeText({ ...during, startOccurrence: 2 })).toBe('t ∈ 2nd GIS visible')
    expect(eventRangeText({ ...during, end: 100 })).toBe('t ∈ [GIS visible onset, end of GIS visible + 100 ms]')
    // The resolver is unchanged: the same window as before.
    expect(window(during)).toMatchObject({ ok: true, spans: Float64Array.of(50, 150) })
    // The locked axis names the onset; a plain range keeps the event's name.
    const settings = { timelineStartEvent: 'GIS visible', timelineEndEvent: 'GIS visible', timelineEndPoint: 'end' as const }
    expect(timeAxisQuantity(settings)).toBe('Time from GIS visible onset / ms')
    expect(timeAxisQuantity({ timelineStartEvent: 'Task start' })).toBe('Time from Task start / ms')
    // On a locked axis t is the time from the anchor, so the window is said in that t.
    expect(axisRangeQualifierOf(settings)).toBe('t ∈ [onset, end]')
    const locked = (over: object) => axisRangeQualifierOf({ timelineStartEvent: 'Task start', ...over })
    expect(locked({})).toBeNull()
    expect(locked({ timelineEndEvent: 'Response' })).toBe('t ∈ [0, next Response]')
    expect(locked({ timelineEndEvent: 'Task start', timelineEnd: 2000 })).toBe('t ∈ [0, 2000] ms')
    expect(locked({ timelineStart: -500, timelineEndEvent: 'Task start' })).toBe('t ∈ [−500, 0] ms')
    // A value that rounds to 0 prints no minus sign.
    expect(locked({ timelineStart: -0.3, timelineEnd: 0.3, timelineEndEvent: 'Task start' })).toBe('t ∈ [0, 0] ms')
    // A non-finite bound is absent: same output as leaving it out.
    expect(locked({ timelineStart: NaN, timelineEnd: 2000, timelineEndEvent: 'Task start' })).toBe(
      locked({ timelineEnd: 2000, timelineEndEvent: 'Task start' }),
    )
    expect(locked({ timelineEnd: 2000, timelineEndEvent: 'Task start' })).toBe('t ∈ [0, 2000] ms')
    expect(locked({ timelineEnd: Infinity, timelineEndEvent: 'Task start' })).toBe(locked({ timelineEndEvent: 'Task start' }))
    expect(locked({ timelineEnd: -Infinity, timelineEndEvent: 'Response' })).toBe(locked({ timelineEndEvent: 'Response' }))
    expect(locked({ timelineStart: Infinity })).toBeNull()
    expect(locked({ timelineStart: NaN, timelineEnd: NaN })).toBeNull()
    expect(locked({ timelineStart: -0.3, timelineEndEvent: 'Response' })).toBe('t ∈ [0, next Response]')
    // Negative ties round away from zero.
    expect(locked({ timelineStart: -500.5, timelineEndEvent: 'Task start' })).toBe('t ∈ [−501, 0] ms')
    expect(locked({ timelineEndEvent: 'Response', timelineEnd: -500.5 })).toBe('t ∈ [0, next Response − 501 ms]')
    // A recording-ms bound that rounds to 0 counts as absent.
    expect(locked({ timelineEnd: -0.3 })).toBeNull()
    expect(locked({ timelineEnd: 0.4 })).toBeNull()
    expect(locked({ timelineStart: 0.4 })).toBeNull()
    expect(locked({ timelineStart: 200 })).toBe('t ≥ 200 ms')
    expect(locked({ timelineStart: 200, timelineEndEvent: 'Response' })).toBe('t ∈ [200 ms, next Response]')
  })

  it('offers "End of" the start event in End at when that event lasts', () => {
    const e = engine()
    const sources = rangeSources(e, [STIM]).options
    // GIS visible lasts (50–150): "End of GIS visible" leads the events, the plain ones stay.
    const withEndOf = endSourceOptions(e, [STIM], sources, 'GIS visible', false)
    expect(withEndOf.map(o => o.label)).toEqual(['Time', 'End of GIS visible', ...sources.slice(1).map(o => o.label)])
    expect(withEndOf[1]).toEqual({ value: sourceValue('GIS visible', false, true), label: 'End of GIS visible' })
    expect(sourceOf(withEndOf[1].value)).toEqual({ name: 'GIS visible', shown: false, endOf: true })
    expect(sourceOf('GIS visible')).toEqual({ name: 'GIS visible', shown: false, endOf: false })
    // Task start is a moment: no shortcut; nor without a start event.
    expect(endSourceOptions(e, [STIM], sources, 'Task start', false)).toEqual(sources)
    expect(endSourceOptions(e, [STIM], sources, '', false)).toEqual(sources)
    // The menu shows the shortcut while the range is "during", else the event.
    expect(boundSourceValue({ startEvent: 'GIS visible', endEvent: 'GIS visible', endPoint: 'end' }, 'end')).toBe(sourceValue('GIS visible', false, true))
    expect(boundSourceValue({ startEvent: 'GIS visible', endEvent: 'GIS visible', endPoint: 'end', end: 5 }, 'end')).toBe('GIS visible')
    expect(boundSourceValue({}, 'end')).toBe('')
  })

  it('exports each trial in its own window and lists the trials without one', async () => {
    const e = engine()
    e.metadata!.metricInstances = [
      { id: 'dwell', baseId: 'absoluteTime', params: {}, label: 'Dwell', projection: { kind: 'pick-any-fixation' } },
    ]
    const result = await exportMetrics(e, {
      fileName: 'm',
      participantIds: [0, 1],
      stimulusIds: [STIM],
      metricInstanceIds: ['dwell'],
      format: 'long',
      ranges: [{ startEvent: 'Task start', endEvent: 'Response' }],
      includeCodebook: true,
    })
    // P0 from 120 to 350: fixations 130–200 and 220–350 → 70 + 130 ms.
    expect(result.dataContent).toMatch(/,Dwell,ms,200(\r?\n|$)/)
    expect(result.leftOut).toEqual([{ participant: expect.any(String), stimulus: expect.any(String), reason: 'no Task start' }])
    expect(result.codebookContent).toContain('t ∈ [Task start, next Response]')
  })
})
