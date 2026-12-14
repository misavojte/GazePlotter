// What the container readers (matroska.ts, avi.ts, mp4.ts) give the frame source: one
// video track and its frame table, read by ranges from a file that may be GBs.

/** Bytes of a file by range. `read` may return fewer bytes only at the end of the file. */
export interface RangeSource {
  readonly size: number
  read(offset: number, length: number): Promise<Uint8Array>
}

/** A Blob (a File in the browser) as a range source; nothing is read up front. */
export function blobRangeSource(blob: Blob): RangeSource {
  return {
    size: blob.size,
    read: async (offset, length) =>
      new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer()),
  }
}

/** Matroska's codec id for Video for Windows streams; AVI streams carry it too. */
export const VFW_CODEC_ID = 'V_MS/VFW/FOURCC'

export interface VideoTrack {
  /**
   * Matroska CodecID (V_MPEG4/ISO/ASP, V_VP9, ...); VFW_CODEC_ID for AVI and
   * VFW-in-Matroska. MP4 sample entries map to the same ids: avc1 and avc3 to
   * V_MPEG4/ISO/AVC, hvc1 and hev1 to V_MPEGH/ISO/HEVC, vp09 to V_VP9, av01 to
   * V_AV1, mp4v (MPEG-4 Visual) to V_MPEG4/ISO/ASP.
   */
  codecId: string
  /** BITMAPINFOHEADER compression of a VFW stream (XVID, DIVX, tscc, ...); null otherwise. */
  fourcc: string | null
  /** BITMAPINFOHEADER bits per pixel of a VFW stream (screen codecs need it); 0 otherwise. */
  bitCount: number
  /** Codec setup bytes for the decoder: Matroska CodecPrivate, what follows a BITMAPINFOHEADER, or the MP4 configuration record (avcC, hvcC, av1C, the esds DecoderSpecificInfo). */
  extradata: Uint8Array
  /** WebCodecs codec string derived from the codec setup bytes (avc1.64001F, hvc1.1.6.L93.B0, vp09.00.10.08, av01.0.04M.08, vp8); null when they give none. */
  webCodecs: string | null
  /** Coded picture size, as the decoder gives it. */
  width: number
  height: number
  /** Size to show the picture at before rotation, pixel aspect applied: the MP4 track header; the coded size in Matroska and AVI. */
  displayWidth: number
  displayHeight: number
  /** Clockwise degrees to turn the picture for display (the MP4 track matrix, so 90 for a phone held upright); 0 in Matroska and AVI. */
  rotation: number
  /** Nominal frame duration: Matroska DefaultDuration, AVI scale / rate; null when the file gives none. */
  frameDurationUs: number | null
  /** Bytes the muxer stripped from every frame (Matroska header stripping), to put back before decoding; usually empty. */
  framePrefix: Uint8Array
}

/** The frame is a keyframe: decoding can start at it. */
export const FRAME_KEY = 1
/** An AVI zero-size chunk: no bytes, the previous frame stays on screen for this frame's time. */
export const FRAME_REPEAT = 2

/**
 * Every frame of the track in storage (decode) order, as columns. `timeUs` is
 * the presentation time the container gives: Matroska block times (out of
 * order around B-frames), AVI chunk number times frame duration. A frame's
 * bytes are `size` bytes at `offset`, behind `VideoTrack.framePrefix`.
 */
export interface FrameTable {
  count: number
  timeUs: Float64Array
  offset: Float64Array
  size: Uint32Array
  /** FRAME_KEY and FRAME_REPEAT bits. */
  flags: Uint8Array
}

export interface DemuxedVideo {
  track: VideoTrack
  frames: FrameTable
  /** The container's duration (Matroska Segment Duration, AVI stream length); null when it gives none. */
  durationUs: number | null
  /**
   * The resolution of the frame table's times in µs: Matroska TimestampScale,
   * one MP4 media tick. AVI times are exact multiples of the frame time
   * (chunk number times scale / rate), so 1 µs: half a frame would let a run
   * absorb the one-frame slip a repeated picture leaves.
   */
  tickUs: number
}

/**
 * Codecs browsers lack, decoded by the app's software decoder
 * (decode/softDecoder.ts, libavcodec in WebAssembly). The order is the codec
 * numbers of scripts/soft-decoder/softdec.c.
 */
export const SOFT_CODECS = ['mpeg4', 'tscc', 'tscc2'] as const
export type SoftCodec = (typeof SOFT_CODECS)[number]

/** Matroska codec ids of MPEG-4 Part 2 (Xvid, DivX and kin). */
const MPEG4_PART2_CODEC_IDS = new Set([
  'V_MPEG4/ISO/SP',
  'V_MPEG4/ISO/ASP',
  'V_MPEG4/ISO/AP',
])

/** VFW four-character codes, upper-cased, of each software codec, as libavcodec's AVI reader maps them. */
const SOFT_CODEC_FOURCCS = new Map<string, SoftCodec>([
  ...[
    'XVID',
    'XVIX',
    'DIVX',
    'DX50',
    'DIV1',
    'FMP4',
    'MP4V',
    'MP4S',
    'M4S2',
    '3IV2',
    'BLZ0',
    'UMP4',
    'RMP4',
    'SMP4',
    'DXGM',
    'HDX4',
    'DM4V',
  ].map(f => [f, 'mpeg4'] as const),
  // TechSmith Screen Capture Codec (Camtasia, Tobii Pro Lab and Morae screen recordings).
  ['TSCC', 'tscc'],
  // TechSmith Screen Codec 2.
  ['TSC2', 'tscc2'],
])

/** The software codec that decodes the track; null when it is none of them. */
export function softCodecOf(track: VideoTrack): SoftCodec | null {
  if (track.codecId === VFW_CODEC_ID)
    return track.fourcc === null ? null : (SOFT_CODEC_FOURCCS.get(track.fourcc.toUpperCase()) ?? null)
  return MPEG4_PART2_CODEC_IDS.has(track.codecId) ? 'mpeg4' : null
}

/**
 * Screen codecs code every picture in its own packet, in display order, and
 * give no picture for a packet that changes nothing: the picture before stays.
 */
export function isScreenCodec(track: VideoTrack): boolean {
  const codec = softCodecOf(track)
  return codec === 'tscc' || codec === 'tscc2'
}

/** A container the readers refuse, with the reason in words. */
export class DemuxError extends Error {
  override name = 'DemuxError'
}

export interface BitmapInfo {
  width: number
  height: number
  bitCount: number
  fourcc: string
  extradata: Uint8Array
}

/** BITMAPINFOHEADER: width at 4, height at 8 (negative for top-down rows), bits per pixel at 14, compression at 16; codec setup bytes after the 40-byte header. */
export function readBitmapInfoHeader(bytes: Uint8Array): BitmapInfo {
  if (bytes.length < 40)
    throw new DemuxError(`BITMAPINFOHEADER is ${bytes.length} bytes, needs 40`)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return {
    width: view.getInt32(4, true),
    height: Math.abs(view.getInt32(8, true)),
    bitCount: view.getUint16(14, true),
    fourcc: fourccAt(bytes, 16),
    extradata: bytes.slice(40),
  }
}

/** Four bytes as text, the way RIFF and VFW name things. */
export function fourccAt(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(
    bytes[at],
    bytes[at + 1],
    bytes[at + 2],
    bytes[at + 3]
  )
}

/** Collects a frame table into growing typed columns, without an object per frame. */
export class FrameTableBuilder {
  private count = 0
  private timeUs = new Float64Array(1024)
  private offset = new Float64Array(1024)
  private size = new Uint32Array(1024)
  private flags = new Uint8Array(1024)

  push(timeUs: number, offset: number, size: number, flags: number): void {
    if (this.count === this.timeUs.length) this.grow()
    const i = this.count++
    this.timeUs[i] = timeUs
    this.offset[i] = offset
    this.size[i] = size
    this.flags[i] = flags
  }

  finish(): FrameTable {
    const n = this.count
    return {
      count: n,
      timeUs: this.timeUs.slice(0, n),
      offset: this.offset.slice(0, n),
      size: this.size.slice(0, n),
      flags: this.flags.slice(0, n),
    }
  }

  private grow(): void {
    const n = this.timeUs.length * 2
    const timeUs = new Float64Array(n)
    timeUs.set(this.timeUs)
    this.timeUs = timeUs
    const offset = new Float64Array(n)
    offset.set(this.offset)
    this.offset = offset
    const size = new Uint32Array(n)
    size.set(this.size)
    this.size = size
    const flags = new Uint8Array(n)
    flags.set(this.flags)
    this.flags = flags
  }
}

/**
 * Reads a range source through one window, so that walking many small headers
 * costs one read per window rather than one per header, while a jump past a
 * large payload skips it unread.
 */
export class WindowedReader {
  private window: Uint8Array = new Uint8Array(0)
  private start = 0

  constructor(
    readonly source: RangeSource,
    private readonly windowSize = 256 * 1024
  ) {}

  /** Bytes at [offset, offset + length), shorter only at the end of the file. A view into the window: copy what must outlive the next call. */
  async bytes(offset: number, length: number): Promise<Uint8Array> {
    const end = Math.min(offset + length, this.source.size)
    if (offset < this.start || end > this.start + this.window.length) {
      const want = Math.max(length, this.windowSize)
      this.window = await this.source.read(
        offset,
        Math.min(want, this.source.size - offset)
      )
      this.start = offset
    }
    return this.window.subarray(offset - this.start, end - this.start)
  }
}
