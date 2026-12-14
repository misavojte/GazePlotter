import { Cursor } from './cursor'
import { refuse, safeNumber } from '../lib/refuse'
import { listItems, objectOf, readNrbf } from './nrbf'

/**
 * A BeGaze events file (a trial's `Events` GUID): an NRBF header
 * `DataStorage.ArrayStreamHeader` giving where the record index sits, the raw
 * records right after it, and at the index an NRBF `List<Int64>` of each
 * record's byte offset.
 *
 * A record is i32 type, i32 index, i64 start µs, i64 duration µs, i32
 * channel, then a payload by type: 2 message (channel 3, a .NET string), 3
 * blink (none), 4 fixation (f64 x, f64 y, four more f64, i32), 5 saccade (11
 * f64, two i32). Channel 1 is the left eye and 2 the right (checked on two
 * real projects against BeGaze's exports: every event equal). Only the fields
 * checked against an export are read; the other payload values are skipped.
 *
 * A message is read only as far as it says a mouse click
 * (`# Message: UE-mouseclick left x=.. y=..`): the button. Any other
 * message (keyboard text among them) is compared, never decoded.
 */

export type BeGazeEventKind = 'message' | 'blink' | 'fixation' | 'saccade'

export interface BeGazeEvent {
  kind: BeGazeEventKind
  /** BeGaze's number of the event within its kind and eye, as its exports show it. */
  index: number
  /** On the recording's clock, µs; a trial's own start is the Trials row's StartTime. */
  startUs: number
  durationUs: number
  /** Null for messages. */
  eye: 'left' | 'right' | null
  /** Fixation position in screen pixels. */
  x?: number
  y?: number
  /** For a mouse click message, the button as written (`left`, `right`); null for any other message. */
  button?: string | null
}

const HEADER_CLASS = 'DataStorage.ArrayStreamHeader'
const HEADER_LIBRARY = 'DataStorage, Version=1.0.1.1,'
const INDEX_CLASS = 'System.Collections.Generic.List`1[[System.Int64,'

/** Payload bytes after the fixed record head. */
const FIXATION_REST = 4 * 8 + 4
const SACCADE_PAYLOAD = 11 * 8 + 2 * 4

const CLICK = new TextEncoder().encode('# Message: UE-mouseclick ')
const ASCII = new TextDecoder('ascii')

/** The button of a mouse click message, or null for any other: only the bytes up to the button are looked at. */
function clickButton(text: Uint8Array): string | null {
  if (text.length <= CLICK.length) return null
  for (let i = 0; i < CLICK.length; i++) if (text[i] !== CLICK[i]) return null
  let end = CLICK.length
  while (end < text.length && text[end] > 0x20 && text[end] < 0x7f) end++
  return ASCII.decode(text.subarray(CLICK.length, end))
}

/** The byte offsets of every record, and where the last one ends. */
function recordBounds(bytes: Uint8Array): number[] {
  const head = readNrbf(bytes)
  const header = objectOf(head.root, '', 'the events header')
  if (header.className !== HEADER_CLASS) refuse(`the header is ${header.className}, not ${HEADER_CLASS}`)
  if (header.library === null || !header.library.startsWith(HEADER_LIBRARY)) {
    refuse(`the header comes from ${header.library ?? 'no library'}; only ${HEADER_LIBRARY.slice(0, -1)} is read`)
  }
  const dataStart = head.end
  const indexAt = header.integer('ObjectIndexLocation')
  const optional = header.integer('OptionalDataLocation')
  if (optional !== 0) refuse(`optional data at byte ${optional}, which is not read`)
  if (indexAt < dataStart || indexAt >= bytes.length) refuse(`the record index at byte ${indexAt} is outside the file`)
  const index = objectOf(readNrbf(bytes, indexAt).root, INDEX_CLASS, 'the record index')
  const bounds = listItems(index).map((offset, i) => {
    if (typeof offset !== 'bigint') return refuse(`record offset ${i} is not an integer`)
    return safeNumber(offset, `record offset ${i}`)
  })
  if (bounds.length > 0 && bounds[0] !== dataStart) refuse(`the first record is at byte ${bounds[0]}, not ${dataStart}`)
  for (let i = 1; i < bounds.length; i++) if (bounds[i] <= bounds[i - 1]) refuse(`record ${i} does not follow record ${i - 1}`)
  bounds.push(indexAt)
  return bounds
}

function eyeOf(channel: number, at: number): 'left' | 'right' {
  if (channel === 1) return 'left'
  if (channel === 2) return 'right'
  return refuse(`an eye event on channel ${channel} at byte ${at}`)
}

function* records(bytes: Uint8Array, bounds: number[]): Generator<BeGazeEvent> {
  const c = new Cursor(bytes)
  for (let r = 0; r + 1 < bounds.length; r++) {
    const at = bounds[r]
    c.pos = at
    const type = c.i32()
    const index = c.i32()
    const startUs = safeNumber(c.i64(), `the start of record ${r}`)
    const durationUs = safeNumber(c.i64(), `the duration of record ${r}`)
    const channel = c.i32()
    let event: BeGazeEvent
    if (type === 2) {
      if (channel !== 3) refuse(`a message on channel ${channel} at byte ${at}`)
      event = { kind: 'message', index, startUs, durationUs, eye: null, button: clickButton(c.stringBytes()) }
    } else if (type === 3) {
      event = { kind: 'blink', index, startUs, durationUs, eye: eyeOf(channel, at) }
    } else if (type === 4) {
      const x = c.f64()
      const y = c.f64()
      c.slice(FIXATION_REST)
      event = { kind: 'fixation', index, startUs, durationUs, eye: eyeOf(channel, at), x, y }
    } else if (type === 5) {
      c.slice(SACCADE_PAYLOAD)
      event = { kind: 'saccade', index, startUs, durationUs, eye: eyeOf(channel, at) }
    } else return refuse(`record type ${type} at byte ${at}`)
    if (c.pos !== bounds[r + 1]) refuse(`record ${r} (type ${type}) is ${bounds[r + 1] - at} bytes, not ${c.pos - at}`)
    yield event
  }
}

/**
 * The events of one events file, in file order. The header and the index are
 * checked at the call; each record is read as the result is iterated, so a
 * caller can write them into its own buffers without holding them all.
 */
export function readEvents(bytes: Uint8Array): Iterable<BeGazeEvent> {
  return records(bytes, recordBounds(bytes))
}
