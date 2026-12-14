/**
 * Tobii event extraction: every non-denylisted Event-column row imports as
 * a DISCRETE event (duration 0) of its recording, placed in the stimulus
 * shown then, the interval markers included (the import pairs them into
 * interval channels, never the parser). Pins the denylist, times from the
 * stimulus start, and the drop policy for events outside any stimulus.
 */
import { describe, it, expect } from 'vitest'
import { tobiiConfig, type TobiiParsingConfig } from '$lib/data/ingest/formats/lib/rows/tobiiParsingConfig'
import {
  TOBII_HEADER,
  tobiiRow,
  runTobiiParser,
  type TobiiRowOpts,
} from './helpers/ingestAdapterHarness'

const MEDIA = 'Presented Stimulus name'
const HEADER = [...TOBII_HEADER, MEDIA, 'Fixation point X', 'Fixation point Y']

const row = (opts: TobiiRowOpts): string => tobiiRow(opts, HEADER)
/** A gaze row while `Pic` is shown. */
const gaze = (ts: number, catIdx = 1, recording = 'R1'): string => row({ ts, gaze: true, catIdx, recording, cells: { [MEDIA]: 'Pic' } })

/** What the Tobii format runs with when the answer is media. */
const MEDIA_CONFIG = tobiiConfig(null)

const run = (rows: string[], config: TobiiParsingConfig, header: string[] = HEADER) =>
  runTobiiParser(rows, config, header)

describe('TobiiRowParser: discrete event extraction', () => {
  it('imports every event as discrete, interval markers included, timed from the stimulus start', () => {
    const { events, warnings, data } = run(
      [
        gaze(1000),
        row({ ts: 1500, event: 'Task IntervalStart' }),
        gaze(2000),
        row({ ts: 3000, event: 'Click' }),
        gaze(6000, 2),
        row({ ts: 8000, event: 'Task IntervalEnd' }),
        gaze(9000, 2),
      ],
      MEDIA_CONFIG
    )

    expect(warnings).toEqual([])
    // Pic is shown from its first row at 1000 µs.
    expect(events).toEqual([
      { stimulus: 'Pic', participant: 'P1', channel: 'Task IntervalStart', start: 0.5, duration: 0 },
      { stimulus: 'Pic', participant: 'P1', channel: 'Click', start: 2, duration: 0 },
      { stimulus: 'Pic', participant: 'P1', channel: 'Task IntervalEnd', start: 7, duration: 0 },
    ])
    // The markers stay one stimulus: no stimulus is made of them.
    expect(data.stimuli.partName).toEqual(['Pic'])
  })

  it('never leaks denylisted system events', () => {
    const { events } = run(
      [
        row({ ts: 500, event: 'RecordingStart' }),
        gaze(1000),
        row({ ts: 3000, event: 'SyncPortOutHigh' }),
        row({ ts: 3500, event: 'URLStart' }),
        gaze(9000),
      ],
      MEDIA_CONFIG
    )
    expect(events).toEqual([])
  })

  it("keeps recordings separate: a participant's second recording is a row of its own", () => {
    const { events, warnings } = run(
      [
        gaze(1000),
        row({ ts: 3000, event: 'Click' }),
        gaze(9000),
        // Second recording restarts the clock: Tobii timestamps are per recording.
        gaze(1000, 2, 'R2'),
        row({ ts: 4000, event: 'Click', recording: 'R2' }),
        gaze(9000, 2, 'R2'),
      ],
      MEDIA_CONFIG
    )

    expect(warnings).toEqual([])
    expect(events).toEqual([
      expect.objectContaining({ participant: 'P1', start: 2, duration: 0 }),
      expect.objectContaining({ participant: 'P1', start: 3, duration: 0 }),
    ])
  })

  it('drops events outside any stimulus with a warning', () => {
    const { events, warnings } = run([row({ ts: 500, event: 'Stray' }), gaze(1000), gaze(2000)], MEDIA_CONFIG)
    expect(events).toEqual([])
    expect(warnings).toEqual(['1 event(s) occurred outside any stimulus and were dropped'])
  })

  it('media mode: events attach to the current media stimulus', () => {
    const mediaHeader = [
      ...TOBII_HEADER.slice(0, 4),
      'Recording media name',
      ...TOBII_HEADER.slice(4),
      'Fixation point X',
      'Fixation point Y',
    ]
    const mediaRow = ({
      media,
      ...rest
    }: TobiiRowOpts & { media?: string }): string =>
      tobiiRow(
        media
          ? { ...rest, cells: { 'Recording media name': media } }
          : rest,
        mediaHeader
      )

    const { events, warnings } = run(
      [
        mediaRow({ ts: 1000, media: 'img.png', gaze: true }),
        mediaRow({ ts: 1500, event: 'Click' }),
        mediaRow({ ts: 2000, media: 'img.png', gaze: true, catIdx: 2 }),
      ],
      {},
      mediaHeader
    )

    expect(warnings).toEqual([])
    expect(events).toEqual([
      {
        stimulus: 'img.png',
        participant: 'P1',
        channel: 'Click',
        start: 0.5,
        duration: 0,
      },
    ])
  })

  it("the plain 'tobii' variant (no Event column) extracts nothing", () => {
    const noEventHeader = [...HEADER.filter(name => name !== 'Event'), 'Recording media name']
    const noEventRow = (ts: number): string =>
      tobiiRow({ ts, gaze: true, cells: { 'Recording media name': 'img.png' } }, noEventHeader)
    const { events, warnings } = run(
      [noEventRow(1000), noEventRow(2000)],
      {},
      noEventHeader
    )
    expect(events).toEqual([])
    expect(warnings).toEqual([])
  })
})
