// MP4 and QuickTime (ISO base media file format): the first video track and
// the table of its frames, from the movie box and, in a fragmented file, from
// every movie fragment (moof). The top-level boxes are walked by header only,
// so the media data (mdat), before or after the movie box, is never read;
// segment and random-access indexes (sidx, mfra) are skipped, as walking the
// fragments gives every frame without them.
// Layout: ISO/IEC 14496-12 (boxes, sample tables, edit lists, fragments), 14496-15
// (avcC, hvcC), 14496-1 (esds), the VP9 and AV1 ISO-BMFF bindings, and Apple's
// QuickTime File Format reference.
import {
  av1CodecString,
  avcCodecString,
  hevcCodecString,
  vp9CodecString,
} from './codecString'
import {
  DemuxError,
  FRAME_KEY,
  FrameTableBuilder,
  fourccAt,
  type DemuxedVideo,
  type FrameTable,
  type RangeSource,
  type VideoTrack,
} from './types'

/** The movie box and each movie fragment are read whole; a larger one is not a file this reader can trust. */
const MAX_MOVIE_BOX = 64 * 1024 * 1024
/** esds descriptor tags and the objectTypeIndication of MPEG-4 Visual (Part 2). */
const ES_DESCRIPTOR = 3
const DECODER_CONFIG_DESCRIPTOR = 4
const DECODER_SPECIFIC_INFO = 5
const MPEG4_VISUAL = 0x20
/** Offset of the child boxes in a VisualSampleEntry body, after the fixed fields. */
const VISUAL_ENTRY_CHILDREN = 78

/** A box inside the movie box: `at` is where its body starts, `end` where the box ends. */
interface Box {
  type: string
  at: number
  end: number
}

const u64 = (view: DataView, at: number): number =>
  view.getUint32(at) * 2 ** 32 + view.getUint32(at + 4)
const i64 = (view: DataView, at: number): number =>
  view.getInt32(at) * 2 ** 32 + view.getUint32(at + 4)

/** A box type is four printable characters (QuickTime also uses 0xA9, the copyright sign). */
function isBoxType(b: Uint8Array, at: number): boolean {
  for (let i = at; i < at + 4; i++)
    if ((b[i] < 0x20 || b[i] > 0x7e) && b[i] !== 0xa9) return false
  return true
}

/** The boxes in [start, end) of the movie box. */
function children(view: DataView, start: number, end: number): Box[] {
  const b = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
  const out: Box[] = []
  // QuickTime may end a list with a 32-bit zero, shorter than a box header.
  for (let p = start; p + 8 <= end; ) {
    let size = view.getUint32(p)
    const type = fourccAt(b, p + 4)
    let header = 8
    if (size === 1) {
      if (p + 16 > end) throw new DemuxError(`MP4 box "${type}" is cut short`)
      size = u64(view, p + 8)
      header = 16
    } else if (size === 0) {
      size = end - p
    }
    if (size < header || p + size > end || !isBoxType(b, p + 4))
      throw new DemuxError(`MP4 box "${type}" is damaged`)
    out.push({ type, at: p + header, end: p + size })
    p += size
  }
  return out
}

function child(view: DataView, parent: Box, type: string): Box | null {
  return (
    children(view, parent.at, parent.end).find(c => c.type === type) ?? null
  )
}

function need(view: DataView, parent: Box, type: string): Box {
  const found = child(view, parent, type)
  if (!found) throw new DemuxError(`MP4 ${parent.type} has no ${type} box`)
  return found
}

/** Entry count of a full box table at `box.at + header - 4`, checked to fit in the box. */
function entries(
  view: DataView,
  box: Box,
  header: number,
  entryBytes: number
): number {
  if (box.at + header > box.end)
    throw new DemuxError(`MP4 ${box.type} is cut short`)
  const count = view.getUint32(box.at + header - 4)
  if (box.at + header + count * entryBytes > box.end)
    throw new DemuxError(`MP4 ${box.type} is cut short`)
  return count
}

/** Timescale of an mvhd or mdhd, after creation and modification times of 4 or 8 bytes. */
function timescale(view: DataView, box: Box): number {
  const at = box.at + (view.getUint8(box.at) === 1 ? 20 : 12)
  if (at + 4 > box.end) throw new DemuxError(`MP4 ${box.type} is cut short`)
  const value = view.getUint32(at)
  if (value === 0) throw new DemuxError(`MP4 ${box.type} has no timescale`)
  return value
}

function handlerType(view: DataView, trak: Box): string {
  const mdia = child(view, trak, 'mdia')
  const hdlr = mdia && child(view, mdia, 'hdlr')
  if (!hdlr || hdlr.at + 12 > hdlr.end) return ''
  const b = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
  return fourccAt(b, hdlr.at + 8)
}

interface Presentation {
  /** Display size before rotation and clockwise rotation, from tkhd. */
  width: number
  height: number
  rotation: number
}

/** tkhd: the matrix after 40 (version 0) or 52 (version 1) bytes, then width and height in 16.16. */
function readTrackHeader(view: DataView, tkhd: Box): Presentation {
  const m = tkhd.at + (view.getUint8(tkhd.at) === 1 ? 52 : 40)
  if (m + 44 > tkhd.end) throw new DemuxError('MP4 tkhd is cut short')
  // The matrix maps (x, y) to (a x + c y, b x + d y), y down: (a, b) is where the x axis turns.
  const a = view.getInt32(m)
  const b = view.getInt32(m + 4)
  const degrees = Math.round((Math.atan2(b, a) * 180) / Math.PI)
  return {
    width: Math.round(view.getUint32(m + 36) / 65536),
    height: Math.round(view.getUint32(m + 40) / 65536),
    rotation: (degrees + 360) % 360,
  }
}

interface Codec {
  codecId: string
  extradata: Uint8Array
  webCodecs: string | null
  width: number
  height: number
}

/** The first sample entry of stsd: the codec, its setup bytes and the coded size. */
function readSampleEntry(view: DataView, stsd: Box): Codec {
  const b = new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
  if (entries(view, stsd, 8, 0) === 0)
    throw new DemuxError('MP4 video track has no sample description')
  const [entry] = children(view, stsd.at + 8, stsd.end)
  if (!entry) throw new DemuxError('MP4 video track has no sample description')
  if (entry.at + VISUAL_ENTRY_CHILDREN > entry.end)
    throw new DemuxError(`MP4 sample entry "${entry.type}" is cut short`)
  const width = view.getUint16(entry.at + 24)
  const height = view.getUint16(entry.at + 26)
  const boxes = children(view, entry.at + VISUAL_ENTRY_CHILDREN, entry.end)
  const config = (type: string): Uint8Array => {
    const found = boxes.find(c => c.type === type)
    if (!found)
      throw new DemuxError(`MP4 ${entry.type} sample entry has no ${type} box`)
    return b.slice(found.at, found.end)
  }
  const codec = (
    codecId: string,
    extradata: Uint8Array,
    webCodecs: string | null
  ): Codec => ({ codecId, extradata, webCodecs, width, height })

  switch (entry.type) {
    case 'avc1':
    case 'avc3': {
      const avcC = config('avcC')
      return codec('V_MPEG4/ISO/AVC', avcC, avcCodecString(entry.type, avcC))
    }
    case 'hvc1':
    case 'hev1': {
      const hvcC = config('hvcC')
      return codec('V_MPEGH/ISO/HEVC', hvcC, hevcCodecString(entry.type, hvcC))
    }
    case 'vp09':
      // VP9 decoders take no setup bytes; vpcC (after its version and flags) gives only the codec string.
      return codec(
        'V_VP9',
        new Uint8Array(0),
        vp9CodecString(config('vpcC').subarray(4))
      )
    case 'av01': {
      const av1C = config('av1C')
      return codec('V_AV1', av1C, av1CodecString(av1C))
    }
    case 'mp4v':
      return codec('V_MPEG4/ISO/ASP', mpeg4VisualSetup(config('esds')), null)
    default:
      throw new DemuxError(
        `MP4 video codec "${entry.type.trim()}" is not supported`
      )
  }
}

/** A descriptor's tag and size (1 to 4 bytes, 7 bits each); `at` moves past the header. */
function descriptor(
  esds: Uint8Array,
  cursor: { at: number }
): { tag: number; size: number } {
  const tag = esds[cursor.at++]
  let size = 0
  for (let i = 0; i < 4; i++) {
    const byte = esds[cursor.at++]
    size = size * 128 + (byte & 0x7f)
    if (!(byte & 0x80)) break
  }
  if (tag === undefined || cursor.at + size > esds.length)
    throw new DemuxError('MP4 esds is damaged')
  return { tag, size }
}

/** The DecoderSpecificInfo of an esds body (MPEG-4 Visual setup: VOS and VOL headers). */
function mpeg4VisualSetup(esds: Uint8Array): Uint8Array {
  const cursor = { at: 4 }
  if (descriptor(esds, cursor).tag !== ES_DESCRIPTOR)
    throw new DemuxError('MP4 esds has no ES descriptor')
  const flags = esds[cursor.at + 2]
  cursor.at += 3
  if (flags & 0x80) cursor.at += 2
  if (flags & 0x40) cursor.at += 1 + esds[cursor.at]
  if (flags & 0x20) cursor.at += 2
  const config = descriptor(esds, cursor)
  if (config.tag !== DECODER_CONFIG_DESCRIPTOR || config.size < 13)
    throw new DemuxError('MP4 esds has no decoder configuration')
  const objectType = esds[cursor.at]
  if (objectType !== MPEG4_VISUAL)
    throw new DemuxError(
      `MP4 mp4v stream of object type 0x${objectType.toString(16)} is not supported; only MPEG-4 Visual (0x20) is`
    )
  const configEnd = cursor.at + config.size
  cursor.at += 13
  if (cursor.at >= configEnd) return new Uint8Array(0)
  const info = descriptor(esds, cursor)
  if (info.tag !== DECODER_SPECIFIC_INFO) return new Uint8Array(0)
  return esds.slice(cursor.at, cursor.at + info.size)
}

/** Where the media timeline starts showing (`mediaTime`, media ticks), after how long (`shiftUs`), and until when (`endUs`). */
interface Edit {
  mediaTime: number
  shiftUs: number
  endUs: number | null
}

/**
 * elst: empty edits (media time -1) delay the start; one media edit picks
 * where in the media the presentation starts and how long it runs. Several
 * media edits (cuts) and rates other than 1 are refused: no single frame
 * table can show them.
 */
function readEditList(
  view: DataView,
  elst: Box | null,
  movieTimescale: number
): Edit {
  const edit: Edit = { mediaTime: 0, shiftUs: 0, endUs: null }
  if (!elst) return edit
  const wide = view.getUint8(elst.at) === 1
  const entryBytes = wide ? 20 : 12
  const count = entries(view, elst, 8, entryBytes)
  let media = false
  for (let i = 0; i < count; i++) {
    const e = elst.at + 8 + i * entryBytes
    const durationUs =
      ((wide ? u64(view, e) : view.getUint32(e)) * 1e6) / movieTimescale
    const mediaTime = wide ? i64(view, e + 8) : view.getInt32(e + 4)
    const rate = view.getInt16(e + (wide ? 16 : 8))
    if (mediaTime === -1) {
      if (!media) edit.shiftUs += durationUs
      continue
    }
    if (media)
      throw new DemuxError(
        'MP4 edit list with more than one media segment is not supported'
      )
    if (rate !== 1)
      throw new DemuxError(`MP4 edit list with rate ${rate} is not supported`)
    media = true
    edit.mediaTime = mediaTime
    edit.endUs = durationUs > 0 ? edit.shiftUs + durationUs : null
  }
  return edit
}

/** Sample sizes from stsz (one size for all, or one each) or stz2 (4, 8 or 16 bits each). */
function readSampleSizes(view: DataView, stbl: Box): Uint32Array {
  const stsz = child(view, stbl, 'stsz')
  if (stsz) {
    if (stsz.at + 12 > stsz.end) throw new DemuxError('MP4 stsz is cut short')
    const fixed = view.getUint32(stsz.at + 4)
    if (fixed > 0)
      return new Uint32Array(view.getUint32(stsz.at + 8)).fill(fixed)
    const count = entries(view, stsz, 12, 4)
    const sizes = new Uint32Array(count)
    for (let i = 0; i < count; i++)
      sizes[i] = view.getUint32(stsz.at + 12 + i * 4)
    return sizes
  }
  const stz2 = child(view, stbl, 'stz2')
  if (!stz2) throw new DemuxError('MP4 sample table has no stsz or stz2 box')
  if (stz2.at + 12 > stz2.end) throw new DemuxError('MP4 stz2 is cut short')
  const bits = view.getUint8(stz2.at + 7)
  if (bits !== 4 && bits !== 8 && bits !== 16)
    throw new DemuxError(`MP4 stz2 field size ${bits} is not valid`)
  const count = entries(view, stz2, 12, bits / 8)
  const sizes = new Uint32Array(count)
  const at = stz2.at + 12
  for (let i = 0; i < count; i++)
    sizes[i] =
      bits === 16
        ? view.getUint16(at + i * 2)
        : bits === 8
          ? view.getUint8(at + i)
          : (view.getUint8(at + (i >> 1)) >> (i & 1 ? 0 : 4)) & 0x0f
  return sizes
}

/** Sample flags (trex, tfhd, trun): not a sync sample, or depends on other samples. */
const SAMPLE_IS_NON_SYNC = 0x10000
const DEPENDS_ON_OTHERS = 1
const isKeySample = (flags: number): boolean =>
  !(flags & SAMPLE_IS_NON_SYNC) && ((flags >>> 24) & 3) !== DEPENDS_ON_OTHERS

/**
 * The frames of the track in decode order (the order a decoder takes them),
 * each with its presentation time: decode time plus composition offset, less
 * the edit's media start, plus its empty-edit delay. Frames before the edit's
 * start keep their negative times; a decoder needs them to rebuild the first
 * shown frame. Frames whose bytes run past the end of a cut-off file are left out.
 */
class Timeline {
  /** Decode time of the next frame, in media ticks. */
  dts = 0
  count = 0
  private maxEnd = -Infinity
  private nominal: number | null = null
  private variable = false
  private afterOdd = false
  private readonly toUs: number

  constructor(
    ticksPerSecond: number,
    private readonly edit: Edit,
    private readonly fileSize: number,
    private readonly frames: FrameTableBuilder
  ) {
    this.toUs = 1e6 / ticksPerSecond
  }

  push(
    duration: number,
    composition: number,
    offset: number,
    size: number,
    key: boolean
  ): void {
    const pts = this.dts + composition - this.edit.mediaTime
    this.dts += duration
    if (offset + size > this.fileSize) return
    this.frames.push(
      pts * this.toUs + this.edit.shiftUs,
      offset,
      size,
      key ? FRAME_KEY : 0
    )
    this.count++
    this.maxEnd = Math.max(this.maxEnd, pts + duration)
    // One duration for all frames, the last one excepted, is a nominal frame rate.
    if (this.nominal === null) this.nominal = duration
    else if (this.afterOdd) this.variable = true
    if (duration !== this.nominal) this.afterOdd = true
  }

  finish(): FrameTable & {
    frameDurationUs: number | null
    durationUs: number
    tickUs: number
  } {
    if (this.count === 0) throw new DemuxError('MP4 video track has no frames')
    const lastEndUs = this.maxEnd * this.toUs + this.edit.shiftUs
    const { endUs } = this.edit
    return {
      ...this.frames.finish(),
      frameDurationUs:
        this.variable || !this.nominal ? null : this.nominal * this.toUs,
      durationUs: endUs === null ? lastEndUs : Math.min(lastEndUs, endUs),
      tickUs: this.toUs,
    }
  }
}

/** The frames in the movie box's own sample tables; empty in most fragmented files. */
function readSampleTables(view: DataView, stbl: Box, timeline: Timeline): void {
  const sizes = readSampleSizes(view, stbl)
  const count = sizes.length
  if (count === 0) return

  const stts = need(view, stbl, 'stts')
  const sttsCount = entries(view, stts, 8, 8)
  const ctts = child(view, stbl, 'ctts')
  const cttsCount = ctts ? entries(view, ctts, 8, 8) : 0
  const stss = child(view, stbl, 'stss')
  const stssCount = stss ? entries(view, stss, 8, 4) : 0
  const stsc = need(view, stbl, 'stsc')
  const stscCount = entries(view, stsc, 8, 12)
  const co64 = child(view, stbl, 'co64')
  const stco = co64 ?? need(view, stbl, 'stco')
  const chunkCount = entries(view, stco, 8, co64 ? 8 : 4)

  let sample = 0
  let sttsEntry = -1
  let sttsLeft = 0
  let delta = 0
  let cttsEntry = -1
  let cttsLeft = 0
  let composition = 0
  let stssEntry = 0

  for (let s = 0; s < stscCount; s++) {
    const e = stsc.at + 8 + s * 12
    const firstChunk = view.getUint32(e)
    const perChunk = view.getUint32(e + 4)
    if (view.getUint32(e + 8) !== 1) throw severalDescriptions()
    const nextChunk =
      s + 1 < stscCount ? view.getUint32(e + 12) : chunkCount + 1
    if (firstChunk < 1 || nextChunk <= firstChunk || nextChunk > chunkCount + 1)
      throw new DemuxError('MP4 stsc is damaged')

    for (let chunk = firstChunk; chunk < nextChunk && sample < count; chunk++) {
      const c = stco.at + 8 + (chunk - 1) * (co64 ? 8 : 4)
      let offset = co64 ? u64(view, c) : view.getUint32(c)
      for (let k = 0; k < perChunk && sample < count; k++, sample++) {
        while (sttsLeft === 0) {
          if (++sttsEntry >= sttsCount)
            throw new DemuxError('MP4 stts covers fewer frames than stsz')
          sttsLeft = view.getUint32(stts.at + 8 + sttsEntry * 8)
          delta = view.getUint32(stts.at + 12 + sttsEntry * 8)
        }
        sttsLeft--
        if (ctts) {
          while (cttsLeft === 0) {
            if (++cttsEntry >= cttsCount)
              throw new DemuxError('MP4 ctts covers fewer frames than stsz')
            cttsLeft = view.getUint32(ctts.at + 8 + cttsEntry * 8)
            // Signed in version 1; version 0 says unsigned, yet writers put negative offsets there too.
            composition = view.getInt32(ctts.at + 12 + cttsEntry * 8)
          }
          cttsLeft--
        }
        let key = true
        if (stss) {
          while (
            stssEntry < stssCount &&
            view.getUint32(stss.at + 8 + stssEntry * 4) < sample + 1
          )
            stssEntry++
          key =
            stssEntry < stssCount &&
            view.getUint32(stss.at + 8 + stssEntry * 4) === sample + 1
        }
        timeline.push(delta, composition, offset, sizes[sample], key)
        offset += sizes[sample]
      }
    }
  }
  if (sample < count)
    throw new DemuxError(
      'MP4 chunk tables (stsc, stco) cover fewer frames than stsz'
    )
}

const severalDescriptions = (): DemuxError =>
  new DemuxError(
    'MP4 video track with several sample descriptions is not supported'
  )

/** Per-track sample defaults of a fragmented file (trex), overridden per fragment by tfhd. */
interface SampleDefaults {
  description: number
  duration: number
  size: number
  flags: number
}

/** trex of every track: track id, then the default description index, duration, size and flags. */
function readTrackExtends(
  view: DataView,
  mvex: Box
): Map<number, SampleDefaults> {
  const out = new Map<number, SampleDefaults>()
  for (const trex of children(view, mvex.at, mvex.end)) {
    if (trex.type !== 'trex') continue
    if (trex.at + 24 > trex.end) throw new DemuxError('MP4 trex is cut short')
    out.set(view.getUint32(trex.at + 4), {
      description: view.getUint32(trex.at + 8),
      duration: view.getUint32(trex.at + 12),
      size: view.getUint32(trex.at + 16),
      flags: view.getUint32(trex.at + 20),
    })
  }
  return out
}

/** tfhd flags. */
const BASE_DATA_OFFSET = 0x1
const DESCRIPTION_INDEX = 0x2
const DEFAULT_DURATION = 0x8
const DEFAULT_SIZE = 0x10
const DEFAULT_FLAGS = 0x20
const DEFAULT_BASE_IS_MOOF = 0x20000
/** trun flags. */
const DATA_OFFSET = 0x1
const FIRST_SAMPLE_FLAGS = 0x4
const SAMPLE_DURATION = 0x100
const SAMPLE_SIZE = 0x200
const SAMPLE_FLAGS = 0x400
const SAMPLE_COMPOSITION = 0x800

/** A fragmented file's video track: its id and every track's sample defaults. */
interface Fragments {
  trackId: number
  defaults: Map<number, SampleDefaults>
}

/**
 * One movie fragment (moof, read whole, at `moofAt` in the file): the frames
 * of the video track's traf. Every traf is walked, as one without a base
 * offset starts its data where the previous traf's data ended.
 */
function readFragment(
  bytes: Uint8Array,
  moofAt: number,
  fragments: Fragments,
  timeline: Timeline
): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const header = view.getUint32(0) === 1 ? 16 : 8
  let dataEnd = moofAt
  for (const traf of children(view, header, bytes.length)) {
    if (traf.type !== 'traf') continue
    const tfhd = need(view, traf, 'tfhd')
    if (tfhd.at + 8 > tfhd.end) throw new DemuxError('MP4 tfhd is cut short')
    const flags = view.getUint32(tfhd.at) & 0xffffff
    const trackId = view.getUint32(tfhd.at + 4)
    const video = trackId === fragments.trackId
    const trex = fragments.defaults.get(trackId)
    if (!trex && video)
      throw new DemuxError('MP4 video track has no fragment defaults (trex)')
    const d = {
      ...(trex ?? { description: 1, duration: 0, size: 0, flags: 0 }),
    }
    let p = tfhd.at + 8
    const field = (flag: number, bytes: number): number | null => {
      if (!(flags & flag)) return null
      if (p + bytes > tfhd.end) throw new DemuxError('MP4 tfhd is cut short')
      const value = bytes === 8 ? u64(view, p) : view.getUint32(p)
      p += bytes
      return value
    }
    const base =
      field(BASE_DATA_OFFSET, 8) ??
      (flags & DEFAULT_BASE_IS_MOOF ? moofAt : dataEnd)
    d.description = field(DESCRIPTION_INDEX, 4) ?? d.description
    d.duration = field(DEFAULT_DURATION, 4) ?? d.duration
    d.size = field(DEFAULT_SIZE, 4) ?? d.size
    d.flags = field(DEFAULT_FLAGS, 4) ?? d.flags

    const boxes = children(view, traf.at, traf.end)
    const tfdt = boxes.find(c => c.type === 'tfdt')
    if (video && tfdt) {
      const wide = view.getUint8(tfdt.at) === 1
      if (tfdt.at + (wide ? 12 : 8) > tfdt.end)
        throw new DemuxError('MP4 tfdt is cut short')
      timeline.dts = wide ? u64(view, tfdt.at + 4) : view.getUint32(tfdt.at + 4)
    }
    let next = base
    for (const trun of boxes) {
      if (trun.type !== 'trun') continue
      if (trun.at + 8 > trun.end) throw new DemuxError('MP4 trun is cut short')
      const runFlags = view.getUint32(trun.at) & 0xffffff
      const count = view.getUint32(trun.at + 4)
      let q = trun.at + 8
      if (runFlags & DATA_OFFSET) {
        next = base + view.getInt32(q)
        q += 4
      }
      let first: number | null = null
      if (runFlags & FIRST_SAMPLE_FLAGS) {
        first = view.getUint32(q)
        q += 4
      }
      const perSample =
        4 *
        [SAMPLE_DURATION, SAMPLE_SIZE, SAMPLE_FLAGS, SAMPLE_COMPOSITION].filter(
          f => runFlags & f
        ).length
      if (q + count * perSample > trun.end)
        throw new DemuxError('MP4 trun is cut short')
      if (video && count > 0 && d.description !== 1) throw severalDescriptions()
      for (let i = 0; i < count; i++) {
        let duration = d.duration
        let size = d.size
        let sampleFlags = i === 0 && first !== null ? first : d.flags
        let composition = 0
        if (runFlags & SAMPLE_DURATION) {
          duration = view.getUint32(q)
          q += 4
        }
        if (runFlags & SAMPLE_SIZE) {
          size = view.getUint32(q)
          q += 4
        }
        if (runFlags & SAMPLE_FLAGS) {
          sampleFlags = view.getUint32(q)
          q += 4
        }
        if (runFlags & SAMPLE_COMPOSITION) {
          // Signed in version 1; read signed in version 0 too, as for ctts.
          composition = view.getInt32(q)
          q += 4
        }
        if (video)
          timeline.push(
            duration,
            composition,
            next,
            size,
            isKeySample(sampleFlags)
          )
        next += size
      }
    }
    dataEnd = next
  }
}

/** The video track of the movie box, its frames so far, and the fragments to come, if any. */
interface Movie {
  track: Omit<VideoTrack, 'frameDurationUs'>
  timeline: Timeline
  fragments: Fragments | null
}

function readMovie(
  bytes: Uint8Array,
  fileSize: number,
  frames: FrameTableBuilder
): Movie {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const moov: Box = {
    type: 'moov',
    at: view.getUint32(0) === 1 ? 16 : 8,
    end: bytes.length,
  }
  const movieTimescale = timescale(view, need(view, moov, 'mvhd'))
  const trak = children(view, moov.at, moov.end).find(
    c => c.type === 'trak' && handlerType(view, c) === 'vide'
  )
  if (!trak) throw new DemuxError('MP4 file has no video track')

  const mdia = need(view, trak, 'mdia')
  const stbl = need(view, need(view, mdia, 'minf'), 'stbl')
  const codec = readSampleEntry(view, need(view, stbl, 'stsd'))
  const tkhd = need(view, trak, 'tkhd')
  const shown = readTrackHeader(view, tkhd)
  const edts = child(view, trak, 'edts')
  const edit = readEditList(
    view,
    edts && child(view, edts, 'elst'),
    movieTimescale
  )
  const timeline = new Timeline(
    timescale(view, need(view, mdia, 'mdhd')),
    edit,
    fileSize,
    frames
  )
  readSampleTables(view, stbl, timeline)

  const mvex = child(view, moov, 'mvex')
  const idAt = tkhd.at + (view.getUint8(tkhd.at) === 1 ? 20 : 12)
  return {
    track: {
      codecId: codec.codecId,
      fourcc: null,
      bitCount: 0,
      extradata: codec.extradata,
      webCodecs: codec.webCodecs,
      width: codec.width,
      height: codec.height,
      displayWidth: shown.width || codec.width,
      displayHeight: shown.height || codec.height,
      rotation: shown.rotation,
      framePrefix: new Uint8Array(0),
    },
    timeline,
    fragments: mvex
      ? {
          trackId: view.getUint32(idAt),
          defaults: readTrackExtends(view, mvex),
        }
      : null,
  }
}

/** A top-level box header at `p`: its type and whole size. */
async function readTopBox(
  source: RangeSource,
  p: number
): Promise<{ type: string; size: number } | null> {
  const h = await source.read(p, 16)
  if (h.length < 8) return null
  const view = new DataView(h.buffer, h.byteOffset, h.byteLength)
  let size = view.getUint32(0)
  let header = 8
  if (size === 1) {
    if (h.length < 16) return null
    size = u64(view, 8)
    header = 16
  } else if (size === 0) {
    size = source.size - p
  }
  if (size < header || !isBoxType(h, 4))
    throw new DemuxError(
      p === 0
        ? 'Not an MP4 or QuickTime file'
        : `MP4 file is damaged at byte ${p}`
    )
  return { type: fourccAt(h, 4), size }
}

/**
 * Reads the first video track of an MP4 or QuickTime file and the table of
 * its frames in decode order (see Timeline), fragmented files included.
 */
export async function readMp4(source: RangeSource): Promise<DemuxedVideo> {
  const frames = new FrameTableBuilder()
  let movie: Movie | null = null
  for (let p = 0; p + 8 <= source.size; ) {
    const box = await readTopBox(source, p)
    if (!box) break
    if (box.type === 'moov' || box.type === 'moof') {
      if (box.size > MAX_MOVIE_BOX)
        throw new DemuxError(`MP4 ${box.type} box is too large`)
      const bytes = await source.read(p, box.size)
      if (box.type === 'moov') {
        if (bytes.length < box.size)
          throw new DemuxError('MP4 movie box (moov) is cut short')
        movie = readMovie(bytes, source.size, frames)
        // Without mvex there are no fragments: the rest is media data.
        if (!movie.fragments) break
      } else {
        if (!movie?.fragments)
          throw new DemuxError(
            'MP4 movie fragment (moof) comes before a movie box that announces fragments'
          )
        // A fragment cut short ends a recording that was cut off.
        if (bytes.length < box.size) break
        readFragment(bytes, p, movie.fragments, movie.timeline)
      }
    }
    p += box.size
  }
  if (!movie)
    throw new DemuxError(
      'MP4 file has no movie box (moov); the recording may have been cut off'
    )
  const { frameDurationUs, durationUs, tickUs, ...table } = movie.timeline.finish()
  return {
    track: { ...movie.track, frameDurationUs },
    frames: table,
    durationUs,
    tickUs,
  }
}
