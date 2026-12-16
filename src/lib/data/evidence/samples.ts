import { verifyZipEntry } from '$lib/data/zip/blobZip'
import { BYTES_PER, LAYOUTS, assertLittleEndian } from './layouts'
import type { ColumnDescriptor, EntryDescriptor, Evidence, SampleDisplay, SampleEyes, SampleRecord } from './types'
import { medianSorted } from '$lib/metrics/core/numeric'

/**
 * Gaze samples as evidence: one entry of layout `samples` per recording,
 * held as a Blob and read a few columns at a time. Both eyes are kept
 * (eye selection is an I-VT parameter and stays re-runnable); a one-eye
 * source writes that eye only. The angle a sample's gaze makes is exact per
 * sample from its eye origin and the display plane where the tracker gives
 * both; what the user types about a screen never enters the samples
 * (`media/screens.ts`). 56 bytes a sample with both eyes, origins and pupils
 * before encoding, 32 with one; about 39 % of that encoded.
 *
 * Each column is its own stream in the entry, one after another with no
 * padding: every element's bit pattern as an integer in value order, minus
 * the one before (wrapping, 64 bits for `timeUs`, 32 for the f32 columns),
 * zigzagged, its bytes split into planes (byte 0 of every element, then
 * byte 1, and so on), then deflate-raw. One transform for every column, bit
 * exact for any value (NaN payloads, -0, subnormals). The descriptor gives
 * each stream's offset and `size`; a column decodes to `rows` elements of
 * its type. The format is public and frozen (docs/advanced/sample-format.md):
 * tests/evidenceSamplesGolden.test.ts holds a file of it that every later
 * decoder must read.
 */

/** The f32 columns of layout `samples`: gaze px, eye origin mm and pupil mm, per eye. */
export type SampleColumn = 'lx' | 'ly' | 'rx' | 'ry' | 'lox' | 'loy' | 'loz' | 'rox' | 'roy' | 'roz' | 'lp' | 'rp'

/** A record without its owner: what a format hands the sink for one recording. */
export type PackedSamples = Omit<SampleRecord, 'recording' | 'importRecord'>

const SIDES: Record<SampleEyes, readonly ('left' | 'right')[]> = { both: ['left', 'right'], left: ['left'], right: ['right'] }
const GAZE = { left: ['lx', 'ly'], right: ['rx', 'ry'] } as const
const ORIGIN = { left: ['lox', 'loy', 'loz'], right: ['rox', 'roy', 'roz'] } as const
const PUPIL = { left: ['lp'], right: ['rp'] } as const

/** The columns a record of these eyes always has: the gaze point of each eye. */
export const gazeColumns = (eyes: SampleEyes): SampleColumn[] => SIDES[eyes].flatMap(side => GAZE[side])

/** The eye origin columns of these eyes: present together or not at all. */
export const originColumns = (eyes: SampleEyes): SampleColumn[] => SIDES[eyes].flatMap(side => ORIGIN[side])

/** Whether the record holds the column. */
export const hasSampleColumn = (record: Pick<SampleRecord, 'columns'>, name: SampleColumn): boolean => record.columns.some(c => c.name === name)


/** Bound on the samples the eye distance sorts: a stride sample beyond it. */
const DISTANCE_SAMPLE_CAP = 100_000

/**
 * The typed columns a format fills for one recording at a time, reused for
 * the next: sized once from the sensor file (`begin`), written in place in
 * the format's read loop with no object per sample, then encoded into one
 * Blob for the main thread (`pack`). A column the recording does not hold
 * keeps its last size and is not packed.
 */
export class SampleBuffers {
  eyes: SampleEyes = 'both'
  origins = false
  pupil = false
  rows = 0
  timeUs = new Float64Array(0)
  lx = new Float32Array(0)
  ly = new Float32Array(0)
  rx = new Float32Array(0)
  ry = new Float32Array(0)
  lox = new Float32Array(0)
  loy = new Float32Array(0)
  loz = new Float32Array(0)
  rox = new Float32Array(0)
  roy = new Float32Array(0)
  roz = new Float32Array(0)
  lp = new Float32Array(0)
  rp = new Float32Array(0)

  /** Shapes the buffers for a recording of `rows` samples: each held column holds at least that many. */
  begin(rows: number, eyes: SampleEyes, origins: boolean, pupil: boolean): void {
    this.rows = rows
    this.eyes = eyes
    this.origins = origins
    this.pupil = pupil
    if (this.timeUs.length < rows) this.timeUs = new Float64Array(rows)
    for (const name of this.held()) if (this.column(name).length < rows) this.setColumn(name, new Float32Array(rows))
  }

  /** Grows the held columns to at least `rows`, keeping what they hold: for a format that learns a recording's length while reading it. */
  reserve(rows: number): void {
    if (this.timeUs.length < rows) {
      const times = new Float64Array(rows)
      times.set(this.timeUs)
      this.timeUs = times
    }
    for (const name of this.held()) {
      const old = this.column(name)
      if (old.length >= rows) continue
      const next = new Float32Array(rows)
      next.set(old)
      this.setColumn(name, next)
    }
  }

  /** The f32 columns this recording holds, in layout order. */
  held(): SampleColumn[] {
    return SIDES[this.eyes].flatMap(side => [
      ...GAZE[side],
      ...(this.origins ? ORIGIN[side] : []),
      ...(this.pupil ? PUPIL[side] : []),
    ])
  }

  column(name: SampleColumn): Float32Array {
    switch (name) {
      case 'lx': return this.lx
      case 'ly': return this.ly
      case 'rx': return this.rx
      case 'ry': return this.ry
      case 'lox': return this.lox
      case 'loy': return this.loy
      case 'loz': return this.loz
      case 'rox': return this.rox
      case 'roy': return this.roy
      case 'roz': return this.roz
      case 'lp': return this.lp
      case 'rp': return this.rp
    }
  }

  /**
   * The median distance of the eyes from the display over the first `rows`
   * samples, mm: each sample's eyes averaged, one without a finite position
   * passed over, a stride sample beyond DISTANCE_SAMPLE_CAP. The plane is the
   * display's, else the tracker frame's z = 0, where a typed screen lies. NaN
   * without eye positions.
   */
  private eyeDistance(display: SampleDisplay | null): number {
    if (!this.origins || this.rows === 0) return Number.NaN
    const c = display ? display.corners : [0, 0, 0, 1, 0, 0, 0, 1, 0]
    const u = [c[3] - c[0], c[4] - c[1], c[5] - c[2]]
    const v = [c[6] - c[0], c[7] - c[1], c[8] - c[2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const len = Math.hypot(n[0], n[1], n[2])
    if (!(len > 0)) return Number.NaN
    const sides = SIDES[this.eyes].map(side => ORIGIN[side].map(name => this.column(name)))
    const step = Math.max(1, Math.ceil(this.rows / DISTANCE_SAMPLE_CAP))
    const found = new Float64Array(Math.ceil(this.rows / step))
    let count = 0
    for (let i = 0; i < this.rows; i += step) {
      let sum = 0
      let eyes = 0
      for (const [ox, oy, oz] of sides) {
        const d = Math.abs((ox[i] - c[0]) * n[0] + (oy[i] - c[1]) * n[1] + (oz[i] - c[2]) * n[2]) / len
        if (Number.isFinite(d)) {
          sum += d
          eyes++
        }
      }
      if (eyes > 0) found[count++] = sum / eyes
    }
    return medianSorted(found.subarray(0, count).sort())
  }

  private setColumn(name: SampleColumn, values: Float32Array<ArrayBuffer>): void {
    switch (name) {
      case 'lx': this.lx = values; return
      case 'ly': this.ly = values; return
      case 'rx': this.rx = values; return
      case 'ry': this.ry = values; return
      case 'lox': this.lox = values; return
      case 'loy': this.loy = values; return
      case 'loz': this.loz = values; return
      case 'rox': this.rox = values; return
      case 'roy': this.roy = values; return
      case 'roz': this.roz = values; return
      case 'lp': this.lp = values; return
      case 'rp': this.rp = values; return
    }
  }

  /**
   * The first `rows` samples as one encoded entry. The byte planes are taken
   * before this returns, so the buffers serve the next recording at once;
   * the columns deflate after, side by side and alongside the next read.
   */
  pack(nominalHz: number, display: SampleDisplay | null): Promise<PackedSamples> {
    assertLittleEndian()
    const { rows, eyes } = this
    const specs = LAYOUTS.samples.columns
    const eyeDistanceMm = this.eyeDistance(display)
    // Eye positions blank throughout are none: the recording then takes a typed distance.
    if (Number.isNaN(eyeDistanceMm)) this.origins = false
    const held = this.held()
    const columns = [
      { name: 'timeUs', ...specs.timeUs, planes: toPlanes(this.timeUs.subarray(0, rows)) },
      ...held.map(name => ({ name, ...specs[name], planes: toPlanes(this.column(name).subarray(0, rows)) })),
    ]
    return Promise.all(columns.map(c => deflateRaw(c.planes))).then(streams => {
      let offset = 0
      const described = columns.map(({ name, type, unit }, i) => {
        const column = { name, type, unit, offset, size: streams[i].size }
        offset += column.size
        return column
      })
      return { nominalHz, eyes, display, eyeDistanceMm, rows, bytes: new Blob(streams), columns: described }
    })
  }
}

/**
 * A column's encoded bytes before deflate. Each element's bit pattern is
 * mapped to an integer in the order of the values (sign bit set: every bit
 * flipped; else the sign bit flipped), minus the element before as a
 * wrapping integer (32 bits for f32; 64 for f64, as two words with a
 * borrow), zigzagged so small steps of either sign are small, then split in
 * byte planes, little-endian. No allocation beyond the planes.
 */
function toPlanes(values: Float64Array | Float32Array): Uint8Array<ArrayBuffer> {
  const words = new Uint32Array(values.buffer, values.byteOffset, values.byteLength / 4)
  const n = values.length
  const planes = new Uint8Array(values.byteLength)
  if (values.BYTES_PER_ELEMENT === 4) {
    let previous = 0
    for (let i = 0; i < n; i++) {
      const word = words[i] | 0
      const ordered = word ^ ((word >> 31) | 0x80000000)
      const d = (ordered - previous) | 0
      putWord(planes, n, 0, i, (d << 1) ^ (d >> 31))
      previous = ordered
    }
    return planes
  }
  let previousLo = 0
  let previousHi = 0
  for (let i = 0; i < n; i++) {
    const hi = words[2 * i + 1] | 0
    const sign = hi >> 31
    const orderedHi = hi ^ (sign | 0x80000000)
    const orderedLo = (words[2 * i] ^ sign) >>> 0
    const lo = orderedLo - previousLo
    const dLo = lo >>> 0
    const dHi = (orderedHi - previousHi - (lo < 0 ? 1 : 0)) | 0
    const zag = dHi >> 31
    putWord(planes, n, 0, i, (dLo << 1) ^ zag)
    putWord(planes, n, 4, i, ((dHi << 1) | (dLo >>> 31)) ^ zag)
    previousLo = orderedLo
    previousHi = orderedHi
  }
  return planes
}

/** Bytes `plane` to `plane + 3` of element `i`: a word into its four planes of `n` bytes. */
function putWord(planes: Uint8Array, n: number, plane: number, i: number, word: number): void {
  const at = plane * n + i
  planes[at] = word
  planes[at + n] = word >>> 8
  planes[at + 2 * n] = word >>> 16
  planes[at + 3 * n] = word >>> 24
}

/** The word of element `i` from planes `plane` to `plane + 3` of `n` bytes each, as a signed 32-bit integer. */
const getWord = (planes: Uint8Array, n: number, plane: number, i: number): number => {
  const at = plane * n + i
  return planes[at] | (planes[at + n] << 8) | (planes[at + 2 * n] << 16) | (planes[at + 3 * n] << 24)
}

/** The column's bytes back from its planes (`width` bytes an element): `toPlanes` undone step by step. */
function fromPlanes(planes: Uint8Array, width: number): ArrayBuffer {
  const n = planes.length / width
  const words = new Uint32Array(n * (width / 4))
  if (width === 4) {
    let ordered = 0
    for (let i = 0; i < n; i++) {
      const z = getWord(planes, n, 0, i)
      ordered = (ordered + ((z >>> 1) ^ -(z & 1))) | 0
      words[i] = ordered ^ ((~ordered >> 31) | 0x80000000)
    }
    return words.buffer
  }
  let orderedLo = 0
  let orderedHi = 0
  for (let i = 0; i < n; i++) {
    const zLo = getWord(planes, n, 0, i)
    const zHi = getWord(planes, n, 4, i)
    const zag = -(zLo & 1)
    const dLo = (((zLo >>> 1) | (zHi << 31)) ^ zag) >>> 0
    const dHi = ((zHi >>> 1) ^ zag) | 0
    const lo = orderedLo + dLo
    orderedLo = lo >>> 0
    orderedHi = (orderedHi + dHi + (lo > 0xffffffff ? 1 : 0)) | 0
    const sign = ~orderedHi >> 31
    words[2 * i] = orderedLo ^ sign
    words[2 * i + 1] = orderedHi ^ (sign | 0x80000000)
  }
  return words.buffer
}

/** Deflate-raw through `CompressionStream`, the same in the browser, its workers and Node: the planes go in as one chunk, uncopied. */
function deflateRaw(planes: Uint8Array<ArrayBuffer>): Promise<Blob> {
  const source = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      controller.enqueue(planes)
      controller.close()
    },
  })
  return new Response(source.pipeThrough(new CompressionStream('deflate-raw'))).blob()
}

const inflateRaw = async (bytes: Blob): Promise<Uint8Array> => new Uint8Array(await new Response(bytes.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())

/** Blobs whose time column was found in order: checked on a record's first read only. */
const ordered = new WeakSet<Blob>()

/** One column decoded from its own stream: only its bytes are sliced and inflated. */
async function readColumn(record: SampleRecord, name: string): Promise<ArrayBuffer> {
  const column = record.columns.find(c => c.name === name)
  if (!column) throw new Error(`The gaze samples of recording ${record.recording} have no ${name} column`)
  const damaged = `Invalid workspace file: the ${name} column of the gaze samples of recording ${record.recording} is damaged`
  const end = column.offset + column.size
  if (end > record.bytes.size) throw new Error(`Invalid workspace file: the gaze samples of recording ${record.recording} are truncated`)
  const width = BYTES_PER[column.type]
  let planes: Uint8Array
  try {
    planes = await inflateRaw(record.bytes.slice(column.offset, end))
  } catch {
    throw new Error(damaged)
  }
  if (planes.length !== record.rows * width) throw new Error(damaged)
  return fromPlanes(planes, width)
}

/**
 * The time column and the asked f32 columns of a record, in the order
 * asked: each one slice of the entry, inflated and decoded for one use (an
 * I-VT run, one drawn recording), never kept. On the record's first read the
 * whole entry is checked against its zip CRC-32 (deflate has none, so a
 * flipped bit would decode to wrong values) and the times to be in order.
 */
export async function readSamples(record: SampleRecord, names: readonly SampleColumn[]): Promise<{ timeUs: Float64Array; columns: Float32Array[] }> {
  if (!(await verifyZipEntry(record.bytes))) {
    throw new Error(`Invalid workspace file: the gaze samples of recording ${record.recording} are damaged (their checksum does not match)`)
  }
  const timeUs = new Float64Array(await readColumn(record, 'timeUs'))
  if (!ordered.has(record.bytes)) {
    for (let i = 0; i < timeUs.length; i++) {
      if (!(timeUs[i] >= (i > 0 ? timeUs[i - 1] : -Infinity))) {
        throw new Error(`Invalid workspace file: the gaze samples of recording ${record.recording} are not in time order`)
      }
    }
    ordered.add(record.bytes)
  }
  const columns: Float32Array[] = []
  for (const name of names) columns.push(new Float32Array(await readColumn(record, name)))
  return { timeUs, columns }
}

/** The record fields a samples entry keeps in its descriptor's header. */
export function sampleHeader(record: SampleRecord): NonNullable<EntryDescriptor['header']> {
  const { display } = record
  return {
    importRecord: record.importRecord,
    nominalHz: record.nominalHz,
    eyes: record.eyes,
    corners: display ? display.corners : null,
    widthPx: display ? display.widthPx : null,
    heightPx: display ? display.heightPx : null,
    eyeDistanceMm: Number.isFinite(record.eyeDistanceMm) ? record.eyeDistanceMm : null,
  }
}

const SAMPLE_EYES: readonly string[] = ['both', 'left', 'right'] satisfies SampleEyes[]
const isSampleEyes = (value: unknown): value is SampleEyes => typeof value === 'string' && SAMPLE_EYES.includes(value)

/** A record from its entry: the descriptor and the entry's bytes, unread. `samplesProblem` checks it. */
export function sampleRecordOf(descriptor: EntryDescriptor, bytes: Blob): SampleRecord {
  const header = descriptor.header ?? {}
  const { corners, widthPx, heightPx, nominalHz, importRecord, eyes, eyeDistanceMm } = header
  return {
    recording: descriptor.owner.recording,
    importRecord: typeof importRecord === 'number' ? importRecord : null,
    nominalHz: typeof nominalHz === 'number' ? nominalHz : Number.NaN,
    // Checked by `sampleRecordProblem`: an unknown value refuses the file.
    eyes: isSampleEyes(eyes) ? eyes : 'both',
    display: Array.isArray(corners) && typeof widthPx === 'number' && typeof heightPx === 'number' ? { corners, widthPx, heightPx } : null,
    eyeDistanceMm: typeof eyeDistanceMm === 'number' ? eyeDistanceMm : Number.NaN,
    rows: descriptor.rows,
    bytes,
    // A stream without a size is refused by `sampleRecordProblem`.
    columns: descriptor.columns.map(c => ({ ...c, size: typeof c.size === 'number' ? c.size : Number.NaN })),
  }
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** What is wrong with one record against its evidence, or null: each column's stream within the bytes, the eyes' columns there, a display plane. */
function sampleRecordProblem(record: SampleRecord, recordings: number): string | null {
  if (!Number.isInteger(record.recording) || record.recording < 0 || record.recording >= recordings) return 'gaze samples name no recording'
  if (!isSampleEyes(record.eyes)) return 'gaze samples name no eyes'
  if (!finite(record.nominalHz) || record.nominalHz <= 0) return 'gaze samples have no sampling rate'
  if (!Number.isInteger(record.rows) || record.rows < 0) return 'gaze samples have no row count'
  const { display } = record
  if (display && !(display.corners.length === 9 && display.corners.every(finite) && display.widthPx > 0 && display.heightPx > 0)) {
    return 'the display plane of gaze samples is not three corners and a size'
  }
  const specs: Record<string, { type: ColumnDescriptor['type'] }> = LAYOUTS.samples.columns
  for (const column of record.columns) {
    const spec = specs[column.name]
    if (spec && spec.type !== column.type) return `the ${column.name} column of gaze samples is not ${spec.type}`
    if (!Number.isInteger(column.offset) || column.offset < 0 || !(column.type in BYTES_PER)) return 'a column of gaze samples has no offset'
    if (!Number.isInteger(column.size) || column.size < 0) return 'a column of gaze samples has no size'
    if (column.offset + column.size > record.bytes.size) return 'a column of gaze samples runs past its entry'
  }
  const streams = record.columns.map(c => [c.offset, c.offset + (c.size ?? 0)]).sort((a, b) => a[0] - b[0])
  if (streams.some((s, i) => i > 0 && s[0] < streams[i - 1][1])) return 'two columns of gaze samples share bytes'
  const needed: string[] = ['timeUs', ...gazeColumns(record.eyes)]
  if (!needed.every(name => record.columns.some(c => c.name === name))) return `gaze samples lack a column of the ${record.eyes === 'both' ? 'two eyes' : `${record.eyes} eye`}`
  const origins = originColumns(record.eyes).filter(name => hasSampleColumn(record, name)).length
  if (origins !== 0 && origins !== originColumns(record.eyes).length) return 'gaze samples have part of the eye origin columns'
  return null
}

/** What is wrong with the evidence's gaze samples, or null: each record valid, one record a recording at most. */
export function samplesProblem(evidence: Evidence): string | null {
  const seen = new Set<number>()
  for (const record of evidence.samples) {
    const problem = sampleRecordProblem(record, evidence.recordings.length)
    if (problem) return problem
    if (seen.has(record.recording)) return 'one recording has two records of gaze samples'
    seen.add(record.recording)
  }
  return null
}
