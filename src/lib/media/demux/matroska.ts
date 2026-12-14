// Matroska and WebM: the first video track and the table of its frames,
// read by ranges. Every frame's place is in a Cluster, so the reader walks
// the clusters' element headers and skips the frame bytes; Cues index only
// keyframes and are not needed. Element ids and layout:
// https://www.matroska.org/technical/elements.html
import {
  DemuxError,
  FRAME_KEY,
  FrameTableBuilder,
  VFW_CODEC_ID,
  WindowedReader,
  readBitmapInfoHeader,
  type DemuxedVideo,
  type RangeSource,
  type VideoTrack,
} from './types'
import { matroskaCodecString } from './codecString'

const EBML = 0x1a45dfa3
const DOC_TYPE = 0x4282
const SEGMENT = 0x18538067
const SEEK_HEAD = 0x114d9b74
const INFO = 0x1549a966
const TIMESTAMP_SCALE = 0x2ad7b1
const DURATION = 0x4489
const TRACKS = 0x1654ae6b
const TRACK_ENTRY = 0xae
const TRACK_NUMBER = 0xd7
const TRACK_TYPE = 0x83
const FLAG_ENABLED = 0xb9
const FLAG_DEFAULT = 0x88
const CODEC_ID = 0x86
const CODEC_PRIVATE = 0x63a2
const DEFAULT_DURATION = 0x23e383
const VIDEO = 0xe0
const PIXEL_WIDTH = 0xb0
const PIXEL_HEIGHT = 0xba
const CONTENT_ENCODINGS = 0x6d80
const CONTENT_ENCODING = 0x6240
const CONTENT_ENCODING_TYPE = 0x5033
const CONTENT_COMPRESSION = 0x5034
const CONTENT_COMP_ALGO = 0x4254
const CONTENT_COMP_SETTINGS = 0x4255
const CLUSTER = 0x1f43b675
const CLUSTER_TIMESTAMP = 0xe7
const SIMPLE_BLOCK = 0xa3
const BLOCK_GROUP = 0xa0
const BLOCK = 0xa1
const REFERENCE_BLOCK = 0xfb
const CUES = 0x1c53bb6b
const CHAPTERS = 0x1043a770
const TAGS = 0x1254c367
const ATTACHMENTS = 0x1941a469

/** Elements that end a cluster of unknown size: the Segment's children, or a next EBML document. */
const SEGMENT_LEVEL = new Set([
  CLUSTER,
  CUES,
  TAGS,
  CHAPTERS,
  ATTACHMENTS,
  SEEK_HEAD,
  INFO,
  TRACKS,
  EBML,
])

const TRACK_TYPE_VIDEO = 1
const ENCODING_COMPRESSION = 0
const COMPRESSION_HEADER_STRIPPING = 3
const LACING_BITS = 0x06
const KEYFRAME_BIT = 0x80
/** An element header is at most a 4-byte id and an 8-byte size. */
const MAX_HEADER = 12
/** A block header is the track number (at most 8 bytes), a 16-bit relative time and a flags byte. */
const MAX_BLOCK_HEADER = 11
/** Info and Tracks are read whole; larger ones are not a video file this reader can trust. */
const MAX_HEADER_ELEMENT = 16 * 1024 * 1024

/** One element header, reused by the walk instead of an object per element. */
interface Header {
  id: number
  /** Bytes of the header; the data starts this far after the element's start. */
  length: number
  /** Data size, or -1 when unknown (live-written clusters and segments). */
  size: number
}

/** Reads an element header at `at` of `b` into `out`; false when `b` ends inside it. */
function readHeader(b: Uint8Array, at: number, out: Header): boolean {
  const idLength = vintLength(b, at)
  if (at + idLength >= b.length) return false
  let id = 0
  for (let i = 0; i < idLength; i++) id = id * 256 + b[at + i]
  const sizeAt = at + idLength
  const sizeLength = vintLength(b, sizeAt)
  if (sizeAt + sizeLength > b.length) return false
  let size = b[sizeAt] & (0xff >> sizeLength)
  let unknown = size === 0xff >> sizeLength
  for (let i = 1; i < sizeLength; i++) {
    size = size * 256 + b[sizeAt + i]
    if (b[sizeAt + i] !== 0xff) unknown = false
  }
  out.id = id
  out.length = idLength + sizeLength
  out.size = unknown ? -1 : size
  return true
}

/** Length of the variable-size integer at `at`, from its leading zero bits. */
function vintLength(b: Uint8Array, at: number): number {
  const first = b[at]
  if (first === undefined) return 1
  if (first === 0)
    throw new DemuxError(
      'Matroska element with an invalid variable-size integer'
    )
  return Math.clz32(first) - 23
}

function readUint(b: Uint8Array, at: number, size: number): number {
  let v = 0
  for (let i = 0; i < size; i++) v = v * 256 + b[at + i]
  return v
}

function readFloat(b: Uint8Array, at: number, size: number): number {
  const view = new DataView(b.buffer, b.byteOffset + at, size)
  if (size === 4) return view.getFloat32(0)
  if (size === 8) return view.getFloat64(0)
  return 0
}

function readString(b: Uint8Array, at: number, size: number): string {
  return new TextDecoder().decode(b.subarray(at, at + size)).replace(/\0+$/, '')
}

/** Calls `visit` for each child in `b[start, end)`, with its data start and size. */
function eachChild(
  b: Uint8Array,
  start: number,
  end: number,
  visit: (id: number, at: number, size: number) => void
): void {
  const h: Header = { id: 0, length: 0, size: 0 }
  let p = start
  while (p < end) {
    if (!readHeader(b, p, h) || h.size < 0 || p + h.length + h.size > end) {
      throw new DemuxError(
        'Matroska header element is cut short or has an unknown size'
      )
    }
    visit(h.id, p + h.length, h.size)
    p += h.length + h.size
  }
}

interface TrackEntry {
  number: number
  type: number
  enabled: boolean
  isDefault: boolean
  codecId: string
  codecPrivate: Uint8Array
  defaultDurationNs: number
  width: number
  height: number
  framePrefix: Uint8Array
}

function readTrackEntry(b: Uint8Array, start: number, end: number): TrackEntry {
  const t: TrackEntry = {
    number: 0,
    type: 0,
    enabled: true,
    isDefault: true,
    codecId: '',
    codecPrivate: new Uint8Array(0),
    defaultDurationNs: 0,
    width: 0,
    height: 0,
    framePrefix: new Uint8Array(0),
  }
  eachChild(b, start, end, (id, at, size) => {
    if (id === TRACK_NUMBER) t.number = readUint(b, at, size)
    else if (id === TRACK_TYPE) t.type = readUint(b, at, size)
    else if (id === FLAG_ENABLED) t.enabled = readUint(b, at, size) !== 0
    else if (id === FLAG_DEFAULT) t.isDefault = readUint(b, at, size) !== 0
    else if (id === CODEC_ID) t.codecId = readString(b, at, size)
    else if (id === CODEC_PRIVATE) t.codecPrivate = b.slice(at, at + size)
    else if (id === DEFAULT_DURATION)
      t.defaultDurationNs = readUint(b, at, size)
    else if (id === VIDEO) {
      eachChild(b, at, at + size, (vid, vat, vsize) => {
        if (vid === PIXEL_WIDTH) t.width = readUint(b, vat, vsize)
        else if (vid === PIXEL_HEIGHT) t.height = readUint(b, vat, vsize)
      })
    } else if (id === CONTENT_ENCODINGS)
      t.framePrefix = readEncodings(b, at, at + size, t.number)
  })
  return t
}

/** Header stripping becomes a frame prefix; zlib and other compressions or encryption are refused. */
function readEncodings(
  b: Uint8Array,
  start: number,
  end: number,
  track: number
): Uint8Array {
  let prefix = new Uint8Array(0)
  eachChild(b, start, end, (id, at, size) => {
    if (id !== CONTENT_ENCODING) return
    let type = ENCODING_COMPRESSION
    let algo = 0
    let settings = new Uint8Array(0)
    eachChild(b, at, at + size, (eid, eat, esize) => {
      if (eid === CONTENT_ENCODING_TYPE) type = readUint(b, eat, esize)
      else if (eid === CONTENT_COMPRESSION) {
        eachChild(b, eat, eat + esize, (cid, cat, csize) => {
          if (cid === CONTENT_COMP_ALGO) algo = readUint(b, cat, csize)
          else if (cid === CONTENT_COMP_SETTINGS)
            settings = b.slice(cat, cat + csize)
        })
      }
    })
    if (type !== ENCODING_COMPRESSION)
      throw new DemuxError(`Matroska track ${track} is encrypted`)
    if (algo !== COMPRESSION_HEADER_STRIPPING)
      throw new DemuxError(
        `Matroska track ${track} is compressed (algorithm ${algo})`
      )
    const joined = new Uint8Array(prefix.length + settings.length)
    joined.set(prefix)
    joined.set(settings, prefix.length)
    prefix = joined
  })
  return prefix
}

/** The enabled video track flagged default, else the first enabled video track. */
function chooseVideo(entries: TrackEntry[]): TrackEntry {
  const videos = entries.filter(t => t.type === TRACK_TYPE_VIDEO && t.enabled)
  const chosen = videos.find(t => t.isDefault) ?? videos[0]
  if (!chosen) throw new DemuxError('Matroska file has no video track')
  return chosen
}

function toVideoTrack(t: TrackEntry): VideoTrack {
  const frameDurationUs =
    t.defaultDurationNs > 0 ? t.defaultDurationNs / 1000 : null
  if (t.codecId === VFW_CODEC_ID) {
    const bmi = readBitmapInfoHeader(t.codecPrivate)
    const width = t.width || bmi.width
    const height = t.height || bmi.height
    return {
      codecId: t.codecId,
      fourcc: bmi.fourcc,
      bitCount: bmi.bitCount,
      extradata: bmi.extradata,
      webCodecs: null,
      width,
      height,
      displayWidth: width,
      displayHeight: height,
      rotation: 0,
      frameDurationUs,
      framePrefix: t.framePrefix,
    }
  }
  return {
    codecId: t.codecId,
    fourcc: null,
    bitCount: 0,
    extradata: t.codecPrivate,
    webCodecs: matroskaCodecString(t.codecId, t.codecPrivate),
    width: t.width,
    height: t.height,
    displayWidth: t.width,
    displayHeight: t.height,
    rotation: 0,
    frameDurationUs,
    framePrefix: t.framePrefix,
  }
}

/** Reads a whole element's data (Info, Tracks), refusing an unknown or oversized one. */
async function elementData(
  reader: WindowedReader,
  at: number,
  h: Header,
  what: string
): Promise<Uint8Array> {
  if (h.size < 0 || h.size > MAX_HEADER_ELEMENT)
    throw new DemuxError(`Matroska ${what} has an unknown or too large size`)
  const data = await reader.bytes(at + h.length, h.size)
  if (data.length < h.size)
    throw new DemuxError(`Matroska ${what} is cut short`)
  return data.slice()
}

/** Reads the first video track of a Matroska or WebM file and the table of its frames. */
export async function readMatroska(source: RangeSource): Promise<DemuxedVideo> {
  const reader = new WindowedReader(source)
  const h: Header = { id: 0, length: 0, size: 0 }

  let head = await reader.bytes(0, MAX_HEADER)
  const magic =
    head.length >= 4 &&
    head[0] === 0x1a &&
    head[1] === 0x45 &&
    head[2] === 0xdf &&
    head[3] === 0xa3
  if (!magic || !readHeader(head, 0, h) || h.size < 0)
    throw new DemuxError('Not a Matroska file')
  const ebml = await elementData(reader, 0, h, 'EBML header')
  let docType = ''
  eachChild(ebml, 0, ebml.length, (id, at, size) => {
    if (id === DOC_TYPE) docType = readString(ebml, at, size)
  })
  if (docType !== 'matroska' && docType !== 'webm')
    throw new DemuxError(`Matroska document type "${docType}" is not supported`)

  let p = h.length + h.size
  head = await reader.bytes(p, MAX_HEADER)
  if (!readHeader(head, 0, h) || h.id !== SEGMENT)
    throw new DemuxError('Matroska file has no Segment')
  const segmentEnd =
    h.size < 0 ? source.size : Math.min(source.size, p + h.length + h.size)
  p += h.length

  let timestampScale = 1_000_000
  let durationTicks: number | null = null
  let entries: TrackEntry[] | null = null
  let video: TrackEntry | null = null
  const frames = new FrameTableBuilder()
  const blockHeader: BlockHeader = {
    track: 0,
    length: 0,
    relative: 0,
    flags: 0,
  }

  while (p < segmentEnd) {
    head = await reader.bytes(p, MAX_HEADER)
    if (!readHeader(head, 0, h)) break
    // A fresh number: the Segment check above would otherwise narrow h.id.
    const id: number = h.id
    if (id === INFO) {
      const info = await elementData(reader, p, h, 'Info')
      eachChild(info, 0, info.length, (id, at, size) => {
        if (id === TIMESTAMP_SCALE) timestampScale = readUint(info, at, size)
        else if (id === DURATION) durationTicks = readFloat(info, at, size)
      })
    } else if (id === TRACKS) {
      const tracks = await elementData(reader, p, h, 'Tracks')
      const found: TrackEntry[] = []
      eachChild(tracks, 0, tracks.length, (id, at, size) => {
        if (id === TRACK_ENTRY)
          found.push(readTrackEntry(tracks, at, at + size))
      })
      entries = found
      video = chooseVideo(found)
    } else if (id === CLUSTER) {
      if (!video)
        throw new DemuxError(
          entries
            ? 'Matroska file has no video track'
            : 'Matroska Tracks come after the first Cluster'
        )
      p = await readCluster(
        reader,
        p,
        h,
        segmentEnd,
        video.number,
        timestampScale / 1000,
        frames,
        blockHeader
      )
      continue
    } else if (h.size < 0) {
      throw new DemuxError(
        `Matroska element 0x${id.toString(16)} has an unknown size`
      )
    }
    p += h.length + h.size
  }

  if (!video) throw new DemuxError('Matroska file has no video track')
  const ticks: number | null = durationTicks
  return {
    track: toVideoTrack(video),
    frames: frames.finish(),
    durationUs: ticks === null ? null : (ticks * timestampScale) / 1000,
    tickUs: timestampScale / 1000,
  }
}

interface BlockHeader {
  track: number
  /** Bytes before the frame data. */
  length: number
  relative: number
  flags: number
}

/** Reads a (Simple)Block header at the start of `b`; false when `b` is too short. */
function readBlockHeader(b: Uint8Array, out: BlockHeader): boolean {
  const n = vintLength(b, 0)
  if (b.length < n + 3) return false
  let track = b[0] & (0xff >> n)
  for (let i = 1; i < n; i++) track = track * 256 + b[i]
  out.track = track
  out.relative = (((b[n] << 8) | b[n + 1]) << 16) >> 16
  out.flags = b[n + 2]
  out.length = n + 3
  return true
}

/**
 * Walks one Cluster from `start` (its header in `h`) and adds the video
 * track's blocks to `frames`. A cluster of unknown size ends at the next
 * Segment-level element. Returns where the next element starts.
 */
async function readCluster(
  reader: WindowedReader,
  start: number,
  h: Header,
  segmentEnd: number,
  track: number,
  usPerTick: number,
  frames: FrameTableBuilder,
  block: BlockHeader
): Promise<number> {
  const end =
    h.size < 0 ? segmentEnd : Math.min(segmentEnd, start + h.length + h.size)
  const unknownSize = h.size < 0
  let clusterTime = 0
  let p = start + h.length
  while (p < end) {
    const head = await reader.bytes(p, MAX_HEADER)
    if (!readHeader(head, 0, h)) break
    if (unknownSize && SEGMENT_LEVEL.has(h.id)) return p
    if (h.size < 0)
      throw new DemuxError(
        `Matroska element 0x${h.id.toString(16)} in a Cluster has an unknown size`
      )
    const dataAt = p + h.length
    const dataEnd = dataAt + h.size
    // A recording cut off mid-write: the frames read so far are whole, the rest is gone.
    if (dataEnd > reader.source.size) return reader.source.size
    if (h.id === CLUSTER_TIMESTAMP) {
      clusterTime = readUint(await reader.bytes(dataAt, h.size), 0, h.size)
    } else if (h.id === SIMPLE_BLOCK) {
      if (!readBlockHeader(await reader.bytes(dataAt, MAX_BLOCK_HEADER), block))
        throw new DemuxError('Matroska SimpleBlock is cut short')
      if (block.track === track) {
        checkLacing(block)
        const key = block.flags & KEYFRAME_BIT ? FRAME_KEY : 0
        frames.push(
          (clusterTime + block.relative) * usPerTick,
          dataAt + block.length,
          h.size - block.length,
          key
        )
      }
    } else if (h.id === BLOCK_GROUP) {
      await readBlockGroup(
        reader,
        dataAt,
        dataEnd,
        track,
        clusterTime,
        usPerTick,
        frames,
        block,
        h
      )
    }
    p = dataEnd
  }
  return end
}

/** A BlockGroup's Block is a keyframe unless the group references another block. */
async function readBlockGroup(
  reader: WindowedReader,
  start: number,
  end: number,
  track: number,
  clusterTime: number,
  usPerTick: number,
  frames: FrameTableBuilder,
  block: BlockHeader,
  h: Header
): Promise<void> {
  let blockAt = -1
  let blockSize = 0
  let key = FRAME_KEY
  let p = start
  while (p < end) {
    const head = await reader.bytes(p, MAX_HEADER)
    if (!readHeader(head, 0, h) || h.size < 0)
      throw new DemuxError(
        'Matroska BlockGroup is cut short or has an unknown size'
      )
    const dataAt = p + h.length
    if (h.id === BLOCK) {
      if (!readBlockHeader(await reader.bytes(dataAt, MAX_BLOCK_HEADER), block))
        throw new DemuxError('Matroska Block is cut short')
      if (block.track !== track) return
      checkLacing(block)
      blockAt = dataAt
      blockSize = h.size
    } else if (h.id === REFERENCE_BLOCK) {
      key = 0
    }
    p = dataAt + h.size
  }
  if (blockAt >= 0)
    frames.push(
      (clusterTime + block.relative) * usPerTick,
      blockAt + block.length,
      blockSize - block.length,
      key
    )
}

function checkLacing(block: BlockHeader): void {
  if (block.flags & LACING_BITS)
    throw new DemuxError(
      `Matroska video track ${block.track} uses lacing, which is not supported`
    )
}
