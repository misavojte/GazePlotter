/**
 * BeGaze events files on synthetic streams: every record kind, eyes by
 * channel, and the refusals of an unknown header, record or layout.
 */
import { describe, expect, it } from 'vitest'
import { readEvents } from '$lib/data/ingest/formats/begazeFolder/events'
import { eventFile, type EventSpec } from './begazeFolder.fixtures'

const EVENTS: EventSpec[] = [
  { type: 2, index: 1, start: 1_000_000, duration: 0, text: '# Message: Pxx-scrrec.mkv' },
  { type: 4, index: 1, start: 1_000_500, duration: 250_000, channel: 1, x: 512.25, y: -3.5 },
  { type: 4, index: 1, start: 1_000_600, duration: 240_000, channel: 2, x: 600, y: 400.125 },
  { type: 5, index: 1, start: 1_250_500, duration: 30_000, channel: 2 },
  { type: 3, index: 1, start: 2_000_000, duration: 120_000, channel: 1 },
  { type: 2, index: 2, start: 2_500_000, duration: 0, text: '# Message: UE-mouseclick left x=10 y=20 é' },
]

describe('readEvents', () => {
  it('reads every record kind with its eye', () => {
    expect([...readEvents(eventFile(EVENTS))]).toEqual([
      { kind: 'message', index: 1, startUs: 1_000_000, durationUs: 0, eye: null, button: null },
      { kind: 'fixation', index: 1, startUs: 1_000_500, durationUs: 250_000, eye: 'left', x: 512.25, y: -3.5 },
      { kind: 'fixation', index: 1, startUs: 1_000_600, durationUs: 240_000, eye: 'right', x: 600, y: 400.125 },
      { kind: 'saccade', index: 1, startUs: 1_250_500, durationUs: 30_000, eye: 'right' },
      { kind: 'blink', index: 1, startUs: 2_000_000, durationUs: 120_000, eye: 'left' },
      { kind: 'message', index: 2, startUs: 2_500_000, durationUs: 0, eye: null, button: 'left' },
    ])
  })

  it('reads a file without records', () => {
    expect([...readEvents(eventFile([]))]).toEqual([])
  })

  it('refuses another header class or assembly version, naming it', () => {
    expect(() => readEvents(eventFile(EVENTS, { library: 'DataStorage, Version=1.0.2.0, Culture=neutral, PublicKeyToken=null' }))).toThrow(
      /DataStorage, Version=1\.0\.2\.0.*only DataStorage, Version=1\.0\.1\.1 is read/
    )
    expect(() => readEvents(eventFile(EVENTS, { className: 'DataStorage.OtherHeader' }))).toThrow(/DataStorage\.OtherHeader, not DataStorage\.ArrayStreamHeader/)
    expect(() => readEvents(eventFile(EVENTS, { optional: 40 }))).toThrow(/optional data at byte 40/)
  })

  it('refuses unknown records and channels at the record', () => {
    const unknown = eventFile([{ type: 9, index: 1, start: 0, duration: 0, channel: 1, raw: [] }])
    expect(() => [...readEvents(unknown)]).toThrow(/record type 9/)
    expect(() => [...readEvents(eventFile([{ type: 4, index: 1, start: 0, duration: 1, channel: 3, x: 0, y: 0 }]))]).toThrow(/eye event on channel 3/)
    expect(() => [...readEvents(eventFile([{ type: 2, index: 1, start: 0, duration: 0, text: 'x', channel: 1 }]))]).toThrow(/message on channel 1/)
    // A blink carrying payload bytes it should not.
    expect(() => [...readEvents(eventFile([{ type: 3, index: 1, start: 0, duration: 0, channel: 1, raw: [1, 2] }]))]).toThrow(/record 0 \(type 3\) is 30 bytes, not 28/)
  })

  it('refuses an index out of order or off the first record', () => {
    expect(() => readEvents(eventFile(EVENTS, { offsets: o => [o[0], o[2], o[1], ...o.slice(3)] }))).toThrow(/record 2 does not follow record 1/)
    expect(() => readEvents(eventFile(EVENTS, { offsets: o => o.slice(1) }))).toThrow(/the first record is at byte/)
  })

  it('refuses times beyond 2^53', () => {
    expect(() => [...readEvents(eventFile([{ type: 3, index: 1, start: 2 ** 53 + 2, duration: 0, channel: 1 }]))]).toThrow(/start of record 0 .* beyond the range/)
  })
})
