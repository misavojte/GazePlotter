import type { SampleBuffers } from '$lib/data/evidence/samples'
import type { RangeSource } from '$lib/media/demux/types'
import { refuse } from '../lib/refuse'
import { guidFromBytes } from './guid'

/**
 * A recording's sensor streams, `Data/Recordings/<name>/<Sensor>.data` with
 * `<Sensor>.index` beside it. A stream is fixed-size little-endian records,
 * each starting with a u32 record tag and an i64 time, µs on the recording's
 * clock. The index holds a 32-byte entry for every 1000th record (u32 1, i64
 * time, the same time again, i64 byte offset, u32 record number), so a time
 * is found by a binary search of the index and a scan of one block: the
 * data file is read by range, never whole.
 *
 * Layouts, checked on a real Pro Lab 26.18 project (13 recordings):
 * - Eyetracker, 124 bytes, tag 2: time, device time (µs on the tracker's
 *   clock), then per eye, left first: gaze point (3 f32, mm, the tracker's
 *   coordinates, on the display plane), gaze origin (3 f32, mm), pupil
 *   diameter (f32, mm), gaze point on the display area (2 f32, 0 to 1 from
 *   its top left), three u32 (0 in every record seen, not read); then a u32
 *   validity per eye (0 valid, 4 not found; values are NaN then). Record
 *   counts equal the .rec GazeSamples, and records with either eye valid
 *   equal ValidGazeSamples.
 * - ElementPresentation, 48 bytes, tag 1: time, u32 (0 shown, 1 hidden),
 *   the stimulus Key and the timeline context Id as .NET GUID bytes.
 * - Recorder, 16 bytes, tag 1: time, u32 event (0 started, 2 stopped).
 * - Composite, 189 bytes, tag 6: one pair of records per display frame the
 *   composite renderer draws (u32 1, then 0 when the frame is done), each
 *   with the ASCII text `$<stimulus Key>$<media Key>` (74 bytes), the frame
 *   number within the stimulus (u32 at 109) and the frame's presentation
 *   time (i64 at 129, µs on the recording's clock, on the display's frame
 *   grid). Other fields (colour, transform, render times) are not read.
 */

export interface StreamLayout {
  name: string
  recordSize: number
  tag: number
}

export const EYETRACKER: StreamLayout = { name: 'Eyetracker', recordSize: 124, tag: 2 }
export const ELEMENT_PRESENTATION: StreamLayout = { name: 'ElementPresentation', recordSize: 48, tag: 1 }
export const RECORDER: StreamLayout = { name: 'Recorder', recordSize: 16, tag: 1 }
export const COMPOSITE: StreamLayout = { name: 'Composite', recordSize: 189, tag: 6 }

const INDEX_ENTRY = 32
/** An i64 at `at` as a Number, refused beyond 2^53. */
function i64(view: DataView, at: number, what: string): number {
  const high = view.getInt32(at + 4, true)
  if (high >= 0x200000 || high < -0x200000) refuse(`${what} is beyond the range read exactly`)
  return high * 0x1_0000_0000 + view.getUint32(at, true)
}

/** A sensor stream: its records by number, and the index to find a time. */
export class SensorStream {
  private constructor(
    private readonly data: RangeSource,
    readonly layout: StreamLayout,
    readonly count: number,
    /** Times and record numbers of the indexed records, in order. */
    private readonly indexTimes: Float64Array,
    private readonly indexRecords: Float64Array
  ) {}

  /** Opens a stream: checks its size and reads its index whole (32 bytes per 1000 records). */
  static async open(layout: StreamLayout, data: RangeSource, index: RangeSource): Promise<SensorStream> {
    const { name, recordSize } = layout
    if (data.size % recordSize !== 0) refuse(`${name}.data is ${data.size} bytes, not whole ${recordSize}-byte records`)
    if (index.size % INDEX_ENTRY !== 0) refuse(`${name}.index is ${index.size} bytes, not whole ${INDEX_ENTRY}-byte entries`)
    const count = data.size / recordSize
    const bytes = await index.read(0, index.size)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const entries = index.size / INDEX_ENTRY
    const times = new Float64Array(entries)
    const records = new Float64Array(entries)
    for (let i = 0; i < entries; i++) {
      const at = i * INDEX_ENTRY
      const what = `${name}.index entry ${i}`
      if (view.getUint32(at, true) !== 1) refuse(`${what} is of kind ${view.getUint32(at, true)}`)
      const time = i64(view, at + 4, what)
      if (i64(view, at + 12, what) !== time) refuse(`${what} holds two different times`)
      const offset = i64(view, at + 20, what)
      const record = view.getUint32(at + 28, true)
      if (offset !== record * recordSize || record >= count) refuse(`${what} points to byte ${offset}, record ${record} of ${count}`)
      if (i > 0 && (record <= records[i - 1] || time < times[i - 1])) refuse(`${what} is out of order`)
      times[i] = time
      records[i] = record
    }
    if (count > 0 && (entries === 0 || records[0] !== 0)) refuse(`${name}.index does not start at the first record`)
    return new SensorStream(data, layout, count, times, records)
  }

  /** The bytes of records `first` to `first + n`, each checked for the stream's tag. */
  async read(first: number, n: number): Promise<DataView> {
    const { name, recordSize, tag } = this.layout
    if (!Number.isInteger(first) || !Number.isInteger(n) || first < 0 || n < 0 || first + n > this.count) refuse(`records ${first} to ${first + n} of ${name}, which holds ${this.count}`)
    const bytes = await this.data.read(first * recordSize, n * recordSize)
    if (bytes.length !== n * recordSize) refuse(`${name}.data is cut short`)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    for (let r = 0; r < n; r++) {
      const t = view.getUint32(r * recordSize, true)
      if (t !== tag) refuse(`record ${first + r} of ${name} has tag ${t}, not ${tag}`)
    }
    return view
  }

  /** The time of the record at byte `at` of a view `read` returned. */
  time(view: DataView, at: number): number {
    return i64(view, at + 4, `the time of a ${this.layout.name} record`)
  }

  /** The number of the first record at or after `timeUs` (`count` when none is). Reads one block of at most 1000 records. */
  async seek(timeUs: number): Promise<number> {
    const times = this.indexTimes
    if (times.length === 0) return 0
    let lo = 0
    let hi = times.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (times[mid] < timeUs) lo = mid + 1
      else hi = mid
    }
    // Entry lo is the first indexed record at or after the time; the answer lies after the entry before it.
    const from = lo === 0 ? 0 : this.indexRecords[lo - 1]
    const to = lo < times.length ? this.indexRecords[lo] : this.count
    if (to === from) return to
    const view = await this.read(from, to - from)
    for (let r = 0; r < to - from; r++) if (this.time(view, r * this.layout.recordSize) >= timeUs) return from + r
    return to
  }
}

// ── Eyetracker ──

/** Records read at once: 2 MB of a stream in memory, whatever its length. */
const GAZE_CHUNK = 16_384

/**
 * Every gaze sample of an Eyetracker stream into `buffers`, sized by the
 * caller (`buffers.begin(stream.count, 'both', true, true)`): time, and per
 * eye the gaze point in screen px (the display-area point times the
 * recording's size), the gaze origin in mm and the pupil in mm, NaN where
 * the eye is not valid. Read a chunk at a time, no object per sample.
 */
export async function readGaze(stream: SensorStream, buffers: SampleBuffers, widthPx: number, heightPx: number): Promise<void> {
  if (stream.layout !== EYETRACKER) refuse(`${stream.layout.name} is not an Eyetracker stream`)
  if (buffers.rows !== stream.count || buffers.eyes !== 'both' || !buffers.origins || !buffers.pupil) refuse('the sample buffers are not shaped for this stream')
  const { timeUs, lx, ly, rx, ry, lox, loy, loz, rox, roy, roz, lp, rp } = buffers
  const eyes = [
    { x: lx, y: ly, ox: lox, oy: loy, oz: loz, p: lp },
    { x: rx, y: ry, ox: rox, oy: roy, oz: roz, p: rp },
  ]
  for (let first = 0; first < stream.count; first += GAZE_CHUNK) {
    const n = Math.min(GAZE_CHUNK, stream.count - first)
    const view = await stream.read(first, n)
    for (let r = 0; r < n; r++) {
      const at = r * 124
      const row = first + r
      timeUs[row] = i64(view, at + 4, 'a gaze sample time')
      for (let e = 0; e < 2; e++) {
        const eye = eyes[e]
        const base = at + 20 + e * 48
        const validity = view.getUint32(at + 116 + 4 * e, true)
        if (validity !== 0 && validity !== 4) refuse(`gaze sample ${row} has validity ${validity}, not 0 or 4`)
        const valid = validity === 0
        eye.x[row] = valid ? view.getFloat32(base + 28, true) * widthPx : Number.NaN
        eye.y[row] = valid ? view.getFloat32(base + 32, true) * heightPx : Number.NaN
        eye.ox[row] = valid ? view.getFloat32(base + 12, true) : Number.NaN
        eye.oy[row] = valid ? view.getFloat32(base + 16, true) : Number.NaN
        eye.oz[row] = valid ? view.getFloat32(base + 20, true) : Number.NaN
        eye.p[row] = valid ? view.getFloat32(base + 24, true) : Number.NaN
      }
    }
  }
}

// ── Presentation, recorder, composite ──

export interface TobiiPresentation {
  timeUs: number
  /** True when the stimulus is shown, false when hidden. */
  shown: boolean
  stimulusKey: string
  contextId: string
}

/** Every record of an ElementPresentation stream. */
export async function readPresentations(stream: SensorStream): Promise<TobiiPresentation[]> {
  if (stream.layout !== ELEMENT_PRESENTATION) refuse(`${stream.layout.name} is not an ElementPresentation stream`)
  const view = await stream.read(0, stream.count)
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
  const out: TobiiPresentation[] = []
  for (let r = 0; r < stream.count; r++) {
    const at = r * 48
    const phase = view.getUint32(at + 12, true)
    if (phase > 1) refuse(`presentation record ${r} is of kind ${phase}, not 0 or 1`)
    out.push({ timeUs: i64(view, at + 4, 'a presentation time'), shown: phase === 0, stimulusKey: guidFromBytes(bytes, at + 16), contextId: guidFromBytes(bytes, at + 32) })
  }
  return out
}

export interface TobiiRecorderEvent {
  timeUs: number
  event: 'started' | 'stopped'
}

/** Every record of a Recorder stream. */
export async function readRecorderEvents(stream: SensorStream): Promise<TobiiRecorderEvent[]> {
  if (stream.layout !== RECORDER) refuse(`${stream.layout.name} is not a Recorder stream`)
  const view = await stream.read(0, stream.count)
  const out: TobiiRecorderEvent[] = []
  for (let r = 0; r < stream.count; r++) {
    const code = view.getUint32(r * 16 + 12, true)
    if (code !== 0 && code !== 2) refuse(`recorder event ${r} is of kind ${code}, not 0 (started) or 2 (stopped)`)
    out.push({ timeUs: i64(view, r * 16 + 4, 'a recorder event time'), event: code === 0 ? 'started' : 'stopped' })
  }
  return out
}

export interface TobiiCompositeFrame {
  stimulusKey: string
  mediaKey: string
  /** Frame number within the stimulus, from 0. */
  frame: number
  /** When the renderer began and finished the frame, µs on the recording's clock. */
  beginUs: number
  endUs: number
  /** The display frame it was presented on, µs on the recording's clock (before the presentation latency). */
  presentationUs: number
}

const ASCII = new TextDecoder('ascii')
const KEYS = /^\$([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\$([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

/** The frames of a Composite stream: its records paired, begin then end. */
export async function readCompositeFrames(stream: SensorStream): Promise<TobiiCompositeFrame[]> {
  if (stream.layout !== COMPOSITE) refuse(`${stream.layout.name} is not a Composite stream`)
  if (stream.count % 2 !== 0) refuse(`the Composite stream holds ${stream.count} records, not whole pairs`)
  const view = await stream.read(0, stream.count)
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
  const record = (r: number) => {
    const at = r * 189
    const phase = view.getUint32(at + 12, true)
    const keys = KEYS.exec(ASCII.decode(bytes.subarray(at + 16, at + 90))) ?? refuse(`Composite record ${r} names no stimulus and media`)
    return {
      phase,
      timeUs: i64(view, at + 4, 'a Composite time'),
      stimulusKey: keys[1],
      mediaKey: keys[2],
      frame: view.getUint32(at + 109, true),
      presentationUs: i64(view, at + 129, 'a Composite presentation time'),
    }
  }
  const out: TobiiCompositeFrame[] = []
  for (let r = 0; r < stream.count; r += 2) {
    const begin = record(r)
    const end = record(r + 1)
    if (begin.phase !== 1 || end.phase !== 0) refuse(`Composite records ${r} and ${r + 1} are of kinds ${begin.phase} and ${end.phase}, not 1 then 0`)
    if (begin.stimulusKey !== end.stimulusKey || begin.frame !== end.frame || begin.presentationUs !== end.presentationUs) refuse(`Composite records ${r} and ${r + 1} describe different frames`)
    out.push({ stimulusKey: begin.stimulusKey, mediaKey: begin.mediaKey, frame: begin.frame, beginUs: begin.timeUs, endUs: end.timeUs, presentationUs: begin.presentationUs })
  }
  return out
}
