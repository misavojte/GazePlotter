/**
 * A recording's range as spans: every occurrence of an event resolves to one
 * span per occurrence, overlapping ones joined, touching ones kept apart and
 * 0 ms ones dropped; an end at the start's own occurrence is taken from it,
 * any other end looked for after each span's start; a start before the
 * recording is kept from 0 ms; a lasting event whose markers do not pair
 * leaves the recording out as one without the event; the covered clock leaves
 * the gaps out; and ranges pack per participant.
 */
import { describe, expect, it, vi } from 'vitest'
import { addOccurrences, makeTestEngine } from './helpers/testEngine'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import {
  coveredLength,
  coveredTime,
  eventOccurrences,
  eventRangeText,
  resolveRange,
  resolveRanges,
  spansAt,
  wholeRecording,
  type TimeRange,
} from '../src/lib/data/engine/timeRange'
import { EventLibraryData } from '$lib/data/library/partLibraryData'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'

const STIM = 1
// P0 records 0 to 1000 ms; P1 0 to 500 ms.
const SEGMENTS = [[[0, 1000, 0]], [[0, 500, 0]]]

/** One stimulus whose channels carry these occurrences (onset, duration, ...) for P0 and P1. */
function engineWith(channels: Record<string, [number[], number[]]>): DataEngine {
  const names = Object.keys(channels)
  return makeTestEngine([[], SEGMENTS], {
    eventData: [[], names.map((n, i) => [n, n, `#00000${i}`])],
    events: [[], names.map(n => channels[n])],
  })
}
const spans = (e: DataEngine, range: TimeRange, participant = 0) => {
  const w = resolveRange(e, STIM, participant, range)
  return w.ok ? Array.from(w.spans) : w.reason
}
const during = (name: string, startOccurrence = 0): TimeRange => ({ startEvent: name, startOccurrence, endEvent: name, endPoint: 'end' })

describe('every occurrence', () => {
  it('is one span per occurrence, in order of onset', () => {
    const e = engineWith({ Task: [[600, 100, 100, 50], []] })
    expect(spans(e, during('Task'))).toEqual([100, 150, 600, 700])
    // One occurrence is one span, as before.
    expect(spans(e, during('Task', 2))).toEqual([600, 700])
    expect(eventRangeText(during('Task'))).toBe('t ∈ every Task')
  })

  it('joins overlapping occurrences, keeps touching ones apart and drops 0 ms ones', () => {
    expect(spans(engineWith({ Task: [[100, 100, 150, 100], []] }), during('Task'))).toEqual([100, 250])
    expect(spans(engineWith({ Task: [[100, 50, 150, 50], []] }), during('Task'))).toEqual([100, 150, 150, 200])
    expect(spans(engineWith({ Task: [[100, 0, 300, 50], []] }), during('Task'))).toEqual([300, 350])
    expect(spans(engineWith({ Task: [[100, 0, 300, 0], []] }), during('Task'))).toBe('Task lasts 0 ms')
  })

  it('orders the starts by offset when the range starts at each offset', () => {
    // Native durations overlap: 0 to 400 ends after 100 to 200.
    const e = engineWith({ Task: [[0, 400, 100, 100], []] })
    expect(spans(e, { startEvent: 'Task', startOccurrence: 0, startPoint: 'end', end: 900 })).toEqual([200, 900])
    const ends = engineWith({ Task: [[0, 400, 100, 100], []], Answer: [[300, 0, 600, 0], []] })
    expect(spans(ends, { startEvent: 'Task', startOccurrence: 0, startPoint: 'end', endEvent: 'Answer' })).toEqual([200, 300, 400, 600])
  })

  it('looks for the end after each start, and names the start that has none', () => {
    const e = engineWith({ Start: [[100, 0, 500, 0], []], Answer: [[50, 0, 300, 0, 700, 0], []] })
    expect(spans(e, { startEvent: 'Start', startOccurrence: 0, endEvent: 'Answer' })).toEqual([100, 300, 500, 700])
    const short = engineWith({ Start: [[100, 0, 500, 0], []], Answer: [[300, 0], []] })
    expect(spans(short, { startEvent: 'Start', startOccurrence: 0, endEvent: 'Answer' })).toBe('no Answer after the 2nd Start')
    // An open end runs to the recording end: the occurrences join into one span.
    expect(spans(e, { startEvent: 'Start', startOccurrence: 0 })).toEqual([100, 1000])
    // Without the event the trial is left out.
    expect(spans(e, during('Start'), 1)).toBe('no Start')
  })
})

describe('an end at the start\'s own occurrence', () => {
  // Responses 600 ms apart, an epoch from 200 ms before each to 800 ms after.
  const epoch: TimeRange = { startEvent: 'Response', startOccurrence: 0, start: -200, endEvent: 'Response', end: 800 }
  const e = () => engineWith({ Response: [[300, 0, 900, 0], [100, 0]] })

  it('ends each span at its own occurrence, never at the previous one', () => {
    // The 2nd alone: 700 to its own 900 + 800, not the 1st Response's 1100; cut at the recording's end, 1000.
    expect(spans(e(), { ...epoch, startOccurrence: 2 })).toEqual([700, 1000])
    expect(spans(e(), { ...epoch, startOccurrence: 1 })).toEqual([100, 1000])
    expect(spans(e(), { ...epoch, startOccurrence: 1, end: 400 })).toEqual([100, 700])
    // Every: the overlapping epochs join, their union counted once.
    expect(spans(e(), { ...epoch, end: 300 })).toEqual([100, 600, 700, 1000])
  })

  it('keeps Response to next Response', () => {
    expect(spans(e(), { startEvent: 'Response', endEvent: 'Response' })).toEqual([300, 900])
    expect(spans(e(), { startEvent: 'Response', startOccurrence: 0, endEvent: 'Response' })).toBe('no Response after the 2nd Response')
  })

  it('keeps a start before the recording from 0 ms', () => {
    // P1's Response at 100: 200 ms before it is before the recording, 800 after it past its end at 500.
    expect(resolveRange(e(), STIM, 1, epoch)).toEqual({ ok: true, spans: Float64Array.of(0, 500) })
    expect(resolveRanges(e(), STIM, [0, 1], epoch)).toMatchObject({ participantIds: [0, 1] })
  })

  it('gives no time for the 0 ms occurrences of a mixed event', () => {
    const mixed = engineWith({ Task: [[100, 0, 300, 50, 500, 0], [200, 100]] })
    expect(resolveRange(mixed, STIM, 0, during('Task'))).toEqual({ ok: true, spans: Float64Array.of(300, 350) })
    expect(resolveRanges(mixed, STIM, [0, 1], during('Task'))).toMatchObject({ participantIds: [0, 1] })
  })
})

describe('an interval whose markers do not pair', () => {
  function study() {
    const engine = makeTestEngine([[[[0, 1000, 0]], [[0, 1000, 0]]]], {
      eventData: [[['Video-0', 'Video-0', '#111111'], ['Video-1', 'Video-1', '#222222']]],
      // P0: starts 10 and 100, one end 20. P1: start 200, ends 50 and 210.
      events: [[[[10, 0, 100, 0], [200, 0]], [[20, 0], [50, 0, 210, 0]]]],
      stimuli: [['S0']],
      participants: [['P0'], ['P1']],
    })
    const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
    const library = new EventLibraryData(engine, bus)
    library.apply({ kind: 'create-intervals', drafts: [{ name: 'Video', startName: 'Video-0', endName: 'Video-1' }] })
    return engine
  }

  it('leaves the trial out with the reason, as an anchor and as a window', () => {
    const engine = study()
    expect(eventOccurrences(engine, 0, 0, 'Video')).toMatchObject({ unpaired: true })
    expect(resolveRange(engine, 0, 0, during('Video', 1))).toEqual({ ok: false, reason: 'no Video' })
    expect(resolveRanges(engine, 0, [0, 1], during('Video'))).toMatchObject({
      participantIds: [],
      leftOut: { count: 2, reason: 'no Video' },
    })
  })

  it('takes the trial back once the markers pair', () => {
    const engine = study()
    const meta = engine.metadata
    if (!meta) throw new Error('no dataset')
    // P0's second start gets its end at 150.
    addOccurrences(engine, 0, meta.channels.partsOf(meta.channels.itemNamed('Video-1'))[0], [[20, 0, 150, 0], [50, 0, 210, 0]])
    expect(eventOccurrences(engine, 0, 0, 'Video').unpaired).toBe(false)
    expect(resolveRange(engine, 0, 0, during('Video'))).toMatchObject({ ok: true, spans: Float64Array.of(10, 20, 100, 150) })
  })
})

describe('the covered clock', () => {
  const two = Float64Array.of(100, 200, 500, 600)

  it('leaves the gaps out of the time and the length', () => {
    expect(coveredTime(two, 50)).toBe(0)
    expect(coveredTime(two, 150)).toBe(50)
    expect(coveredTime(two, 300)).toBe(100)
    expect(coveredTime(two, 550)).toBe(150)
    expect(coveredLength(two, 1000)).toBe(200)
    // An open end closes at the recording end; time before 0 is not covered.
    expect(coveredLength(Float64Array.of(-50, 100, 500, Infinity), 800)).toBe(400)
    expect(coveredLength(wholeRecording(), 800)).toBe(800)
    // A set end past the recording's end stops there: what was not recorded is not covered.
    expect(coveredLength(two, 550)).toBe(150)
  })
})

describe('ranges pack per participant', () => {
  it('holds each participant their own number of spans', () => {
    const e = engineWith({ Task: [[100, 50, 600, 100], [200, 100]] })
    const windows = resolveRanges(e, STIM, [0, 1], during('Task'))
    expect(windows.participantIds).toEqual([0, 1])
    expect(Array.from(windows.offsets)).toEqual([0, 2, 3])
    expect(Array.from(spansAt(windows, 0))).toEqual([100, 150, 600, 700])
    expect(Array.from(spansAt(windows, 1))).toEqual([200, 300])
  })
})
