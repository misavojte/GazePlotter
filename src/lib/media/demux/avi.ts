// AVI (RIFF): the first video stream and the table of its frames, read by
// ranges from the index: the OpenDML super index (`indx`, which also covers
// the AVIX parts past 1 GB) when the stream has one, else `idx1`. A file
// with neither (a recording cut off before its index was written) is refused.
// Layout: Microsoft's AVI RIFF reference and the OpenDML AVI File Format
// Extensions 1.02.
import {
  DemuxError,
  FRAME_KEY,
  FRAME_REPEAT,
  FrameTableBuilder,
  VFW_CODEC_ID,
  fourccAt,
  readBitmapInfoHeader,
  type DemuxedVideo,
  type RangeSource,
  type VideoTrack,
} from './types'

/** idx1 flag of a keyframe. */
const AVIIF_KEYFRAME = 0x10
/** Standard index: the size's top bit marks a frame that is not a keyframe. */
const NOT_KEYFRAME_BIT = 0x80000000
const AVI_INDEX_OF_INDEXES = 0
const AVI_INDEX_OF_CHUNKS = 1
/** hdrl is read whole; a larger one is not a file this reader can trust. */
const MAX_HEADER_LIST = 16 * 1024 * 1024

interface Chunk {
  id: string
  /** Offset of the chunk's data, after the 8-byte id and size. */
  at: number
  size: number
}

/** The chunks of `b[start, end)`; a LIST's data starts with its type. */
function chunks(b: Uint8Array, start: number, end: number): Chunk[] {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const out: Chunk[] = []
  let p = start
  while (p + 8 <= end) {
    const size = view.getUint32(p + 4, true)
    out.push({
      id: fourccAt(b, p),
      at: p + 8,
      size: Math.min(size, end - p - 8),
    })
    p += 8 + size + (size & 1)
  }
  return out
}

interface VideoStream {
  /** Stream number, the first two characters of its chunk ids ("00dc"). */
  number: number
  scale: number
  rate: number
  start: number
  length: number
  bmi: Uint8Array
  superIndex: Uint8Array | null
}

function readStreams(hdrl: Uint8Array): {
  video: VideoStream
  usPerFrame: number
} {
  const view = new DataView(hdrl.buffer, hdrl.byteOffset, hdrl.byteLength)
  let usPerFrame = 0
  let number = 0
  for (const c of chunks(hdrl, 4, hdrl.length)) {
    if (c.id === 'avih' && c.size >= 4) usPerFrame = view.getUint32(c.at, true)
    if (c.id !== 'LIST' || fourccAt(hdrl, c.at) !== 'strl') continue
    let strh: Chunk | null = null
    let strf: Chunk | null = null
    let indx: Chunk | null = null
    for (const s of chunks(hdrl, c.at + 4, c.at + c.size)) {
      if (s.id === 'strh') strh = s
      else if (s.id === 'strf') strf = s
      else if (s.id === 'indx') indx = s
    }
    if (strh && strh.size >= 36 && fourccAt(hdrl, strh.at) === 'vids') {
      if (!strf)
        throw new DemuxError(`AVI video stream ${number} has no format (strf)`)
      return {
        usPerFrame,
        video: {
          number,
          scale: view.getUint32(strh.at + 20, true),
          rate: view.getUint32(strh.at + 24, true),
          start: view.getUint32(strh.at + 28, true),
          length: view.getUint32(strh.at + 32, true),
          bmi: hdrl.slice(strf.at, strf.at + strf.size),
          superIndex: indx ? hdrl.slice(indx.at, indx.at + indx.size) : null,
        },
      }
    }
    number++
  }
  throw new DemuxError('AVI file has no video stream')
}

/** Reads the first video stream of an AVI file and the table of its frames. */
export async function readAvi(source: RangeSource): Promise<DemuxedVideo> {
  const head = await source.read(0, 12)
  if (
    head.length < 12 ||
    fourccAt(head, 0) !== 'RIFF' ||
    fourccAt(head, 8) !== 'AVI '
  )
    throw new DemuxError('Not an AVI file')
  const riffEnd = Math.min(
    source.size,
    8 + new DataView(head.buffer, head.byteOffset).getUint32(4, true)
  )

  let hdrl: Uint8Array | null = null
  let moviTag = -1
  let idx1: Chunk | null = null
  for (let p = 12; p + 12 <= riffEnd; ) {
    const h = await source.read(p, 12)
    if (h.length < 8) break
    const size = new DataView(h.buffer, h.byteOffset).getUint32(4, true)
    const id = fourccAt(h, 0)
    const type = h.length >= 12 ? fourccAt(h, 8) : ''
    if (id === 'LIST' && type === 'hdrl') {
      if (size > MAX_HEADER_LIST)
        throw new DemuxError('AVI header list is too large')
      hdrl = await source.read(p + 8, size)
    } else if (id === 'LIST' && type === 'movi' && moviTag < 0) {
      moviTag = p + 8
    } else if (id === 'idx1') {
      idx1 = { id, at: p + 8, size: Math.min(size, source.size - p - 8) }
    }
    p += 8 + size + (size & 1)
  }
  if (!hdrl) throw new DemuxError('AVI file has no header list (hdrl)')
  const { video, usPerFrame } = readStreams(hdrl)
  const bmi = readBitmapInfoHeader(video.bmi)

  const frameDurationUs =
    video.rate > 0 && video.scale > 0
      ? (video.scale * 1e6) / video.rate
      : usPerFrame > 0
        ? usPerFrame
        : null
  if (frameDurationUs === null)
    throw new DemuxError('AVI video stream has no frame rate')
  const startUs = video.start * frameDurationUs

  const frames = new FrameTableBuilder()
  if (video.superIndex)
    await readSuperIndex(
      source,
      video.superIndex,
      startUs,
      frameDurationUs,
      frames
    )
  else if (idx1 && moviTag >= 0)
    await readIdx1(
      source,
      idx1,
      moviTag,
      video.number,
      startUs,
      frameDurationUs,
      frames
    )
  else
    throw new DemuxError(
      'AVI file has no index (idx1 or indx); the recording may have been cut off'
    )

  const track: VideoTrack = {
    codecId: VFW_CODEC_ID,
    fourcc: bmi.fourcc,
    bitCount: bmi.bitCount,
    extradata: bmi.extradata,
    webCodecs: null,
    width: bmi.width,
    height: bmi.height,
    displayWidth: bmi.width,
    displayHeight: bmi.height,
    rotation: 0,
    frameDurationUs,
    framePrefix: new Uint8Array(0),
  }
  const table = frames.finish()
  const length = video.length > 0 ? video.length : table.count
  return { track, frames: table, durationUs: length * frameDurationUs, tickUs: 1 }
}

/** True for a chunk id of the stream: "00dc" (compressed) or "00db" (uncompressed) for stream 0. */
function isVideoChunk(b: Uint8Array, at: number, stream: number): boolean {
  const digits = stream.toString().padStart(2, '0')
  return (
    b[at] === digits.charCodeAt(0) &&
    b[at + 1] === digits.charCodeAt(1) &&
    b[at + 2] === 0x64 && // d
    (b[at + 3] === 0x63 || b[at + 3] === 0x62) // c or b
  )
}

/**
 * idx1: 16-byte entries (chunk id, flags, offset, size). Offsets count from
 * the "movi" tag in most files and from the start of the file in some; the
 * first non-empty video chunk tells which.
 */
async function readIdx1(
  source: RangeSource,
  idx1: Chunk,
  moviTag: number,
  stream: number,
  startUs: number,
  frameDurationUs: number,
  frames: FrameTableBuilder
): Promise<void> {
  const b = await source.read(idx1.at, idx1.size)
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let base: number | null = null
  let i = 0
  for (let p = 0; p + 16 <= b.length; p += 16) {
    if (!isVideoChunk(b, p, stream)) continue
    const flags = view.getUint32(p + 4, true)
    const offset = view.getUint32(p + 8, true)
    const size = view.getUint32(p + 12, true)
    const timeUs = startUs + i++ * frameDurationUs
    if (size === 0) {
      frames.push(timeUs, 0, 0, FRAME_REPEAT)
      continue
    }
    base ??= await idx1Base(source, b, p, moviTag, offset)
    frames.push(
      timeUs,
      base + offset + 8,
      size,
      flags & AVIIF_KEYFRAME ? FRAME_KEY : 0
    )
  }
}

async function idx1Base(
  source: RangeSource,
  idx: Uint8Array,
  entry: number,
  moviTag: number,
  offset: number
): Promise<number> {
  for (const base of [moviTag, 0]) {
    const h = await source.read(base + offset, 4)
    if (
      h.length === 4 &&
      h[0] === idx[entry] &&
      h[1] === idx[entry + 1] &&
      h[2] === idx[entry + 2] &&
      h[3] === idx[entry + 3]
    )
      return base
  }
  throw new DemuxError('AVI idx1 offsets point at no video chunk')
}

/** The OpenDML super index in the stream header: entries point at standard indexes (ix00 chunks) anywhere in the file. */
async function readSuperIndex(
  source: RangeSource,
  indx: Uint8Array,
  startUs: number,
  frameDurationUs: number,
  frames: FrameTableBuilder
): Promise<void> {
  if (indx.length < 24)
    throw new DemuxError('AVI super index (indx) is cut short')
  const view = new DataView(indx.buffer, indx.byteOffset, indx.byteLength)
  const type = indx[3]
  const subType = indx[2]
  if (subType !== 0) throw new DemuxError('AVI field index is not supported')
  const counter = { next: 0 }
  if (type === AVI_INDEX_OF_CHUNKS) {
    readStandardIndex(indx, startUs, frameDurationUs, frames, counter)
    return
  }
  if (type !== AVI_INDEX_OF_INDEXES)
    throw new DemuxError(`AVI index type ${type} is not supported`)
  const entries = view.getUint32(4, true)
  for (let e = 0; e < entries; e++) {
    const at = 24 + e * 16
    if (at + 16 > indx.length)
      throw new DemuxError('AVI super index (indx) is cut short')
    const offset = Number(view.getBigUint64(at, true))
    const size = view.getUint32(at + 8, true)
    const chunk = await source.read(offset, size)
    if (chunk.length < 8 + 24)
      throw new DemuxError('AVI standard index is cut short')
    readStandardIndex(
      chunk.subarray(8),
      startUs,
      frameDurationUs,
      frames,
      counter
    )
  }
}

/** A standard index (AVISTDINDEX, the data of an ix00 chunk): 8-byte entries of offset from a base and size. */
function readStandardIndex(
  b: Uint8Array,
  startUs: number,
  frameDurationUs: number,
  frames: FrameTableBuilder,
  counter: { next: number }
): void {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (view.getUint16(0, true) !== 2 || b[3] !== AVI_INDEX_OF_CHUNKS)
    throw new DemuxError('AVI standard index has an unknown layout')
  const entries = view.getUint32(4, true)
  const base = Number(view.getBigUint64(12, true))
  for (let e = 0; e < entries; e++) {
    const at = 24 + e * 8
    if (at + 8 > b.length)
      throw new DemuxError('AVI standard index is cut short')
    const offset = view.getUint32(at, true)
    const raw = view.getUint32(at + 4, true)
    const size = raw & ~NOT_KEYFRAME_BIT
    const timeUs = startUs + counter.next++ * frameDurationUs
    if (size === 0) frames.push(timeUs, 0, 0, FRAME_REPEAT)
    else
      frames.push(
        timeUs,
        base + offset,
        size >>> 0,
        raw & NOT_KEYFRAME_BIT ? 0 : FRAME_KEY
      )
  }
}
