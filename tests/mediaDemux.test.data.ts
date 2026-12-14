// Builders for tiny synthetic Matroska and AVI files, and a synthetic MPEG-4
// Part 2 clip, for the media demux and decode tests. No real recordings.
import type { RangeSource } from '$lib/media/demux/types'

/** A range source over bytes in memory that counts what is read. */
export function memorySource(
  bytes: Uint8Array
): RangeSource & { reads: number; bytesRead: number } {
  const source = {
    size: bytes.length,
    reads: 0,
    bytesRead: 0,
    read: async (offset: number, length: number) => {
      const part = bytes.slice(offset, Math.min(offset + length, bytes.length))
      source.reads++
      source.bytesRead += part.length
      return part
    },
  }
  return source
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

const ascii = (s: string): Uint8Array => new TextEncoder().encode(s)

// EBML (Matroska)

function idBytes(id: number): Uint8Array {
  const out: number[] = []
  for (let v = id; v > 0; v = Math.floor(v / 256)) out.unshift(v & 0xff)
  return Uint8Array.from(out)
}

/** An 8-byte size, or the 8-byte unknown size. */
function sizeBytes(size: number | null): Uint8Array {
  const out = new Uint8Array(8)
  out[0] = 0x01
  if (size === null) out.fill(0xff, 1)
  else
    for (let i = 7, v = size; i > 0; i--, v = Math.floor(v / 256))
      out[i] = v & 0xff
  return out
}

/** An element with the given data; `unknownSize` writes the size as unknown. */
export function el(
  id: number,
  data: Uint8Array | Uint8Array[],
  unknownSize = false
): Uint8Array {
  const body = Array.isArray(data) ? concat(...data) : data
  return concat(idBytes(id), sizeBytes(unknownSize ? null : body.length), body)
}

export function elUint(id: number, value: number): Uint8Array {
  const out: number[] = []
  for (let v = value; v > 0 || out.length === 0; v = Math.floor(v / 256))
    out.unshift(v & 0xff)
  return el(id, Uint8Array.from(out))
}

export function elString(id: number, value: string): Uint8Array {
  return el(id, ascii(value))
}

export function elFloat(id: number, value: number): Uint8Array {
  const b = new Uint8Array(8)
  new DataView(b.buffer).setFloat64(0, value)
  return el(id, b)
}

/** SimpleBlock or Block data: track number (one byte), relative time, flags, frame. */
export function blockData(
  track: number,
  relative: number,
  flags: number,
  frame: Uint8Array
): Uint8Array {
  const head = new Uint8Array(4)
  head[0] = 0x80 | track
  new DataView(head.buffer).setInt16(1, relative)
  head[3] = flags
  return concat(head, frame)
}

export const MKV = {
  EBML: 0x1a45dfa3,
  DOC_TYPE: 0x4282,
  SEGMENT: 0x18538067,
  INFO: 0x1549a966,
  TIMESTAMP_SCALE: 0x2ad7b1,
  DURATION: 0x4489,
  TRACKS: 0x1654ae6b,
  TRACK_ENTRY: 0xae,
  TRACK_NUMBER: 0xd7,
  TRACK_TYPE: 0x83,
  FLAG_DEFAULT: 0x88,
  CODEC_ID: 0x86,
  CODEC_PRIVATE: 0x63a2,
  DEFAULT_DURATION: 0x23e383,
  VIDEO: 0xe0,
  PIXEL_WIDTH: 0xb0,
  PIXEL_HEIGHT: 0xba,
  CONTENT_ENCODINGS: 0x6d80,
  CONTENT_ENCODING: 0x6240,
  CONTENT_ENCODING_TYPE: 0x5033,
  CONTENT_COMPRESSION: 0x5034,
  CONTENT_COMP_ALGO: 0x4254,
  CONTENT_COMP_SETTINGS: 0x4255,
  CLUSTER: 0x1f43b675,
  TIMESTAMP: 0xe7,
  SIMPLE_BLOCK: 0xa3,
  BLOCK_GROUP: 0xa0,
  BLOCK: 0xa1,
  REFERENCE_BLOCK: 0xfb,
  CUES: 0x1c53bb6b,
  VOID: 0xec,
} as const

export function ebmlHeader(docType = 'matroska'): Uint8Array {
  return el(MKV.EBML, [elString(MKV.DOC_TYPE, docType)])
}

// RIFF (AVI)

export function chunk(id: string, data: Uint8Array): Uint8Array {
  const head = new Uint8Array(8)
  head.set(ascii(id))
  new DataView(head.buffer).setUint32(4, data.length, true)
  return data.length & 1
    ? concat(head, data, new Uint8Array(1))
    : concat(head, data)
}

export function list(type: string, ...children: Uint8Array[]): Uint8Array {
  return chunk('LIST', concat(ascii(type), ...children))
}

export function riff(type: string, ...children: Uint8Array[]): Uint8Array {
  return chunk('RIFF', concat(ascii(type), ...children))
}

export function u32(...values: number[]): Uint8Array {
  const b = new Uint8Array(values.length * 4)
  const v = new DataView(b.buffer)
  values.forEach((x, i) => v.setUint32(i * 4, x, true))
  return b
}

export function bitmapInfo(
  width: number,
  height: number,
  fourcc: string,
  extradata = new Uint8Array(0),
  bitCount = 12
): Uint8Array {
  const b = new Uint8Array(40)
  const v = new DataView(b.buffer)
  v.setUint32(0, 40 + extradata.length, true)
  v.setInt32(4, width, true)
  v.setInt32(8, height, true)
  v.setUint16(12, 1, true)
  v.setUint16(14, bitCount, true)
  b.set(ascii(fourcc), 16)
  return concat(b, extradata)
}

/** strh of a stream: type, handler, scale, rate, start, length. */
export function streamHeader(
  type: string,
  handler: string,
  scale: number,
  rate: number,
  start: number,
  length: number
): Uint8Array {
  return concat(
    ascii(type),
    ascii(handler),
    u32(0, 0, 0, scale, rate, start, length, 0, 0, 0, 0, 0)
  )
}

// The synthetic clip from scripts/soft-decoder/mpeg4-test-clip.c: 64 x 48, 12
// frames at 25 fps, B-frames, VOL headers in band. Packets in decode order
// as [pts in frames, keyframe, base64 bytes]. Frame t is gray (Y 60) with a
// 16 x 16 square of Y 200 at x = 4 t, y = 16, and U = 128 + 4 t, V = 128 - 4 t.
const CLIP: [number, number, string][] = [
  [
    0,
    1,
    'AAABsPEAAAG1qRMAAAEAAAABIAjUjQgAzQIEBhQYPwAAAbJMYXZjNjEuMTkuMTAwAAABswAQBwAAAbYQYFGC7bfxtt/G238bbfxgYxt/GBc238bbfxtt/GBc238bbfxtt/G2378=',
  ],
  [
    3,
    0,
    'AAABtlHwIhfB8CAvB8D/TC+D4EBeD4H+mF8HwIC8HwP9ML4PgQF4Pgf6YVYAUHgIRcHgPwUHhIFkHiP8cHzIDMHgIRcHgPwUHhIFkHiP8cHzIDMHwIC8HwP9MLgJg+BAXg+B/phfB8CAvB8D/TC+D4EBeD4H+mF8HwIC8HwP9ML4PgQF4Pgf6YXwfAgLwfA/0wvg+BAXg+B/pg==',
  ],
  [
    1,
    0,
    'AAABtpDgRJDwCwCiHgFgFEPALAKIeAWAUEMBiD4H/GD4EA+Q8AsAoh4BYBRDwCwCiHgFgFEPALAKIeAWAUQ8AsAp',
  ],
  [
    2,
    0,
    'AAABtpFgRJDwCgCyHgFAFkPAKALIeAUAWEMC0HwP/MHwIA8h4BQBZDwCgCyHgFAFkPAKALIeAUAWQ8AoAsh4BQBb',
  ],
  [
    6,
    1,
    'AAABsPEAAAG1qRMAAAEAAAABIAjUjQgAzQIEBhQYPwAAAbJMYXZjNjEuMTkuMTAwAAABswAQBwAAAbYTYFGC7bYcBPG238bbfxtt/G238bAxjfxsC5t/G238bbfxsC5t/G238bbfvw==',
  ],
  [
    4,
    0,
    'AAABtpJgRJDwCwCiHgFgFEPALAKIeAWAUQwXgFgFBDAYg+B/xg+BAPkMDEAsAoh4BYBRDwCwCiHgFgFEPALAKIeAWAU/',
  ],
  [
    5,
    0,
    'AAABtpLgRJDwCgCyHgFAFkPAKALIeAUAWQwXgFAFhDAtB8D/zB8CAPBDAZg+BAPg+B/xkPAKALIeAUAWQ8AoAsh4BQBZDwCgC38=',
  ],
  [
    9,
    0,
    'AAABtlTwIhfB8CAvB8D/TC+D4EBeD4H+mF8HwIC8HwP9ML4PgQF4Pgf6YXwfAgLwfA/0wuBmD4EBeD4H+mFwEwfAgLwfA/0wuAmD4EBeD4H+mF8HwIC8HwP9MLgYg+BAXg+B/phcBEHwIC8HwP9ML4PgQF4Pgf6b',
  ],
  [
    7,
    0,
    'AAABtpPgRJDwCwCiHgFgFEPALAKIeAWAUQ8AsAoEMC8HwIA8HwP/Mh4BYBRDwCwCiHgFgFEPALAKIeAWAUQ8AsAp',
  ],
  [
    8,
    0,
    'AAABtpRgRJDwCgCyHgFAFkPAKALIeAUAWQ8AoAshhMAoAsh4BQBZDwCgCyHgFAFkPAKALIeAUAWQ8AoAtw==',
  ],
  [
    11,
    1,
    'AAABsPEAAAG1qRMAAAEAAAABIAjUjQgAzQIEBhQYPwAAAbJMYXZjNjEuMTkuMTAwAAABswAQBwAAAbYV4FGC7bYNgKcbbfxtt/G238bbfxtt/OwYwPAfgoPCQLIPEf44PmQGbYPAfgoPCQLIPEf44PmQGfzgxgXIPAQfoPCf1IPEQHYPmf57YPAQfoPCf1IPEQHYPmf5/xtt/G238bBct/G2378=',
  ],
  [10, 0, 'AAABtpVgRP4IYF4PgQB4Pgf+YIbB8CAPB8D/z98='],
]

export const CLIP_WIDTH = 64
export const CLIP_HEIGHT = 48
export const CLIP_FRAME_US = 40_000

export interface ClipPacket {
  frame: number
  key: boolean
  bytes: Uint8Array
}

export const clipPackets: ClipPacket[] = CLIP.map(([frame, key, b64]) => ({
  frame,
  key: key === 1,
  bytes: Uint8Array.from(atob(b64), c => c.charCodeAt(0)),
}))

/** The picture the clip shows at frame t, as I420 (Y, U, V packed). */
export function clipPicture(t: number): Uint8Array {
  const w = CLIP_WIDTH
  const h = CLIP_HEIGHT
  const out = new Uint8Array(w * h * 1.5)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++)
      out[y * w + x] =
        x >= 4 * t && x < 4 * t + 16 && y >= 16 && y < 32 ? 200 : 60
  }
  out.fill(128 + 4 * t, w * h, w * h * 1.25)
  out.fill(128 - 4 * t, w * h * 1.25)
  return out
}
