import { describe, expect, it } from 'vitest'
import { matroskaCodecString } from '$lib/media/demux/codecString'
import { readMp4 } from '$lib/media/demux/mp4'
import {
  DemuxError,
  FRAME_KEY,
  softCodecOf,
  type FrameTable,
  type RangeSource,
} from '$lib/media/demux/types'
import { concat, memorySource } from './mediaDemux.test.data'

// Tiny synthetic MP4 files, built box by box (ISO/IEC 14496-12), big-endian.

const ascii = (s: string): Uint8Array => new TextEncoder().encode(s)

function be(bytes: number, ...values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * bytes)
  const view = new DataView(out.buffer)
  values.forEach((v, i) => {
    if (bytes === 2) view.setUint16(i * 2, v & 0xffff)
    else if (bytes === 4) view.setUint32(i * 4, v >>> 0)
    else {
      view.setUint32(i * 8, Math.floor(v / 2 ** 32) >>> 0)
      view.setUint32(i * 8 + 4, v >>> 0)
    }
  })
  return out
}
const u16 = (...v: number[]) => be(2, ...v)
const u32 = (...v: number[]) => be(4, ...v)
const u64 = (...v: number[]) => be(8, ...v)

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(...parts)
  return concat(u32(8 + body.length), ascii(type), body)
}

/** A box with a 64-bit size (size field 1). */
function box64(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(...parts)
  return concat(u32(1), ascii(type), u64(16 + body.length), body)
}

function fullBox(
  type: string,
  version: number,
  ...parts: Uint8Array[]
): Uint8Array {
  return flagBox(type, version, 0, ...parts)
}

function flagBox(
  type: string,
  version: number,
  flags: number,
  ...parts: Uint8Array[]
): Uint8Array {
  return box(type, u32(version * 2 ** 24 + flags), ...parts)
}

/** A VisualSampleEntry: 78 bytes of fixed fields, the coded size among them, then the codec boxes. */
function visualEntry(
  type: string,
  width: number,
  height: number,
  ...config: Uint8Array[]
): Uint8Array {
  return box(
    type,
    new Uint8Array(6),
    u16(1),
    new Uint8Array(16),
    u16(width, height),
    u32(0x480000, 0x480000, 0),
    u16(1),
    new Uint8Array(32),
    u16(0x18, 0xffff),
    ...config
  )
}

const AVC_C = Uint8Array.of(1, 0x64, 0x00, 0x1f, 0xff, 0xe1, 0, 0)
const avc1 = visualEntry('avc1', 1920, 1088, box('avcC', AVC_C))

/** esds of MPEG-4 Visual with a DecoderSpecificInfo. */
function esds(objectType: number, info: Uint8Array): Uint8Array {
  const dsi = concat(Uint8Array.of(5, info.length), info)
  const config = concat(
    Uint8Array.of(4, 13 + dsi.length, objectType, 0x11, 0, 0, 0),
    u32(0, 0),
    dsi
  )
  const es = concat(
    Uint8Array.of(3, 3 + config.length + 3, 0, 1, 0),
    config,
    Uint8Array.of(6, 1, 2)
  )
  return fullBox('esds', 0, es)
}

type Matrix = [number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1]

interface Spec {
  /** Frame bytes in decode order. */
  frames: Uint8Array[]
  /** Frames per chunk; stsc holds its runs. */
  chunks: number[]
  stts: [number, number][]
  ctts?: { version: number; entries: [number, number][] }
  stss?: number[]
  elst?: { version: number; entries: [number, number, number][] }
  sizes?: 'stsz' | 'fixed' | 'stz2-4' | 'stz2-8' | 'stz2-16'
  co64?: boolean
  moovLast?: boolean
  entry?: Uint8Array
  matrix?: Matrix
  display?: [number, number]
  /** mvex with a trex per track: id, default duration, size and flags. */
  trex?: [number, number, number, number][]
}

function sampleSizes(spec: Spec): Uint8Array {
  const sizes = spec.frames.map(f => f.length)
  const n = sizes.length
  switch (spec.sizes ?? 'stsz') {
    case 'stsz':
      return fullBox('stsz', 0, u32(0, n, ...sizes))
    case 'fixed':
      return fullBox('stsz', 0, u32(sizes[0], n))
    case 'stz2-16':
      return fullBox(
        'stz2',
        0,
        Uint8Array.of(0, 0, 0, 16),
        u32(n),
        u16(...sizes)
      )
    case 'stz2-8':
      return fullBox(
        'stz2',
        0,
        Uint8Array.of(0, 0, 0, 8),
        u32(n),
        Uint8Array.from(sizes)
      )
    case 'stz2-4': {
      const packed = new Uint8Array(Math.ceil(n / 2))
      sizes.forEach((s, i) => (packed[i >> 1] |= i & 1 ? s : s << 4))
      return fullBox('stz2', 0, Uint8Array.of(0, 0, 0, 4), u32(n), packed)
    }
  }
}

function stsc(chunks: number[]): Uint8Array {
  const runs: number[] = []
  chunks.forEach((n, i) => {
    if (i === 0 || n !== chunks[i - 1]) runs.push(i + 1, n, 1)
  })
  return fullBox('stsc', 0, u32(runs.length / 3, ...runs))
}

function moov(spec: Spec, chunkOffsets: number[]): Uint8Array {
  const [a, b, c, d] = spec.matrix ?? IDENTITY
  const [w, h] = spec.display ?? [1920, 1080]
  const tkhd = fullBox(
    'tkhd',
    0,
    u32(0, 0, 1, 0, 0, 0, 0, 0, 0),
    u32(a * 65536, b * 65536, 0, c * 65536, d * 65536, 0, 0, 0, 0x40000000),
    u32(w * 65536, h * 65536)
  )
  const stbl = box(
    'stbl',
    fullBox('stsd', 0, u32(1), spec.entry ?? avc1),
    fullBox('stts', 0, u32(spec.stts.length, ...spec.stts.flat())),
    spec.ctts
      ? fullBox(
          'ctts',
          spec.ctts.version,
          u32(spec.ctts.entries.length, ...spec.ctts.entries.flat())
        )
      : new Uint8Array(0),
    spec.stss
      ? fullBox('stss', 0, u32(spec.stss.length, ...spec.stss))
      : new Uint8Array(0),
    stsc(spec.chunks),
    sampleSizes(spec),
    spec.co64
      ? fullBox('co64', 0, u32(chunkOffsets.length), u64(...chunkOffsets))
      : fullBox('stco', 0, u32(chunkOffsets.length, ...chunkOffsets))
  )
  const elst = spec.elst
  const edts = elst
    ? box(
        'edts',
        fullBox(
          'elst',
          elst.version,
          u32(elst.entries.length),
          ...elst.entries.map(([duration, mediaTime, rate]) =>
            elst.version === 1
              ? concat(
                  u64(duration),
                  mediaTime < 0 ? u32(0xffffffff, 0xffffffff) : u64(mediaTime),
                  u16(rate, 0)
                )
              : concat(u32(duration, mediaTime), u16(rate, 0))
          )
        )
      )
    : new Uint8Array(0)
  const trak = (handler: string, ...inner: Uint8Array[]) =>
    box(
      'trak',
      ...inner,
      box(
        'mdia',
        fullBox('mdhd', 0, u32(0, 0, 1000, 0), u16(0, 0)),
        fullBox(
          'hdlr',
          0,
          u32(0),
          ascii(handler),
          u32(0, 0, 0),
          Uint8Array.of(0)
        ),
        box('minf', handler === 'vide' ? stbl : box('stbl'))
      )
    )
  return box(
    'moov',
    fullBox('mvhd', 0, u32(0, 0, 600, 0), new Uint8Array(80)),
    trak('soun', fullBox('tkhd', 0, new Uint8Array(80))),
    trak('vide', tkhd, edts),
    spec.trex
      ? box(
          'mvex',
          ...spec.trex.map(([id, duration, size, flags]) =>
            fullBox('trex', 0, u32(id, 1, duration, size, flags))
          )
        )
      : new Uint8Array(0)
  )
}

/** The file, with the frames in one mdat in chunk order, the movie box before or after it. */
function mp4(spec: Spec): { bytes: Uint8Array; mdatPayload: number } {
  const ftyp = box('ftyp', ascii('isom'), u32(0x200), ascii('isomavc1'))
  const payload = concat(...spec.frames)
  const mdat = box('mdat', payload)
  const relative: number[] = []
  let at = 0
  let frame = 0
  for (const n of spec.chunks) {
    relative.push(at)
    for (let k = 0; k < n; k++) at += spec.frames[frame++].length
  }
  const placeholder = moov(spec, relative)
  const mdatData = ftyp.length + (spec.moovLast ? 0 : placeholder.length) + 8
  const movie = moov(
    spec,
    relative.map(r => r + mdatData)
  )
  const bytes = spec.moovLast
    ? concat(ftyp, mdat, movie)
    : concat(ftyp, movie, mdat)
  return { bytes, mdatPayload: payload.length }
}

const frame = (n: number, fill: number): Uint8Array =>
  new Uint8Array(n).fill(fill)

async function frameBytes(bytes: Uint8Array, frames: FrameTable) {
  const out: number[][] = []
  for (let i = 0; i < frames.count; i++)
    out.push([
      ...bytes.slice(frames.offset[i], frames.offset[i] + frames.size[i]),
    ])
  return out
}

/** Eight frames of 2 to 9 bytes, filled with their decode index. */
const EIGHT = Array.from({ length: 8 }, (_, i) => frame(i + 2, i))

describe('readMp4', () => {
  for (const moovLast of [false, true]) {
    it(`reads an avc1 track with the movie box ${moovLast ? 'after' : 'before'} the media data, without reading the media data`, async () => {
      const { bytes, mdatPayload } = mp4({
        frames: EIGHT,
        chunks: [2, 2, 1, 3],
        stts: [[8, 40]],
        moovLast,
      })
      const source = memorySource(bytes)
      const { track, frames, durationUs } = await readMp4(source)
      expect(track).toEqual({
        codecId: 'V_MPEG4/ISO/AVC',
        fourcc: null,
        bitCount: 0,
        extradata: AVC_C,
        webCodecs: 'avc1.64001F',
        width: 1920,
        height: 1088,
        displayWidth: 1920,
        displayHeight: 1080,
        rotation: 0,
        frameDurationUs: 40_000,
        framePrefix: new Uint8Array(0),
      })
      expect(softCodecOf(track)).toBe(null)
      expect(durationUs).toBe(320_000)
      expect([...frames.timeUs]).toEqual(
        [0, 40, 80, 120, 160, 200, 240, 280].map(ms => ms * 1000)
      )
      // No stss: every frame is a keyframe.
      expect([...frames.flags]).toEqual(Array(8).fill(FRAME_KEY))
      expect(await frameBytes(bytes, frames)).toEqual(EIGHT.map(f => [...f]))
      expect(source.bytesRead).toBeLessThan(bytes.length - mdatPayload + 32)
    })
  }

  it('reads 64-bit box sizes and co64 offsets past 4 GB, with the movie box after a 5 GB mdat it never reads', async () => {
    const ftyp = box('ftyp', ascii('qt  '), u32(0))
    const big = 5 * 2 ** 30
    const mdatHeader = concat(u32(1), ascii('mdat'), u64(16 + big))
    const spec: Spec = {
      frames: [frame(100, 0), frame(50, 0), frame(70, 0)],
      chunks: [1, 2],
      stts: [[3, 40]],
      stss: [1],
      co64: true,
    }
    const dataAt = ftyp.length + 16
    const movie = moov(spec, [dataAt + 2 ** 32 + 10, dataAt + big - 120])
    const moovAt = dataAt + big
    const reads: [number, number][] = []
    const source: RangeSource = {
      size: moovAt + movie.length,
      read: async (offset, length) => {
        reads.push([offset, length])
        const out = new Uint8Array(
          Math.min(length, moovAt + movie.length - offset)
        )
        for (const [start, part] of [
          [0, concat(ftyp, mdatHeader)],
          [moovAt, movie],
        ] as const)
          for (let i = 0; i < out.length; i++) {
            const at = offset + i - start
            if (at >= 0 && at < part.length) out[i] = part[at]
          }
        return out
      },
    }
    const { frames } = await readMp4(source)
    expect([...frames.offset]).toEqual([
      dataAt + 2 ** 32 + 10,
      dataAt + big - 120,
      dataAt + big - 70,
    ])
    expect([...frames.size]).toEqual([100, 50, 70])
    expect([...frames.flags]).toEqual([FRAME_KEY, 0, 0])
    // Box headers and the movie box only: nothing inside the media data.
    for (const [offset, length] of reads) {
      expect(offset < dataAt || offset >= moovAt).toBe(true)
      expect(length).toBeLessThanOrEqual(movie.length)
    }
  })

  // Decode order I P B B; shown as I B B P.
  const reordered = [0, 120_000, 40_000, 80_000]
  it('puts the composition offset of ctts version 1 (signed) on each frame, keeping decode order', async () => {
    const { bytes } = mp4({
      frames: EIGHT.slice(0, 4),
      chunks: [4],
      stts: [[4, 40]],
      ctts: {
        version: 1,
        entries: [
          [1, 0],
          [1, 80],
          [2, -40],
        ],
      },
      stss: [1],
    })
    const { frames, durationUs } = await readMp4(memorySource(bytes))
    expect([...frames.timeUs]).toEqual(reordered)
    expect([...frames.flags]).toEqual([FRAME_KEY, 0, 0, 0])
    expect(durationUs).toBe(160_000)
    expect(await frameBytes(bytes, frames)).toEqual(
      EIGHT.slice(0, 4).map(f => [...f])
    )
  })

  for (const version of [0, 1])
    it(`starts at the edit list's media time (elst version ${version}) over ctts version 0 offsets`, async () => {
      const { bytes } = mp4({
        frames: EIGHT.slice(0, 4),
        chunks: [4],
        stts: [[4, 40]],
        ctts: {
          version: 0,
          entries: [
            [1, 40],
            [1, 120],
            [2, 0],
          ],
        },
        // 160 ms at the movie timescale of 600.
        elst: { version, entries: [[96, 40, 1]] },
      })
      const { frames, durationUs } = await readMp4(memorySource(bytes))
      expect([...frames.timeUs]).toEqual(reordered)
      expect(durationUs).toBe(160_000)
    })

  it('delays the start by empty edits and ends the duration with the media edit', async () => {
    const { bytes } = mp4({
      frames: EIGHT,
      chunks: [8],
      stts: [[8, 40]],
      // 500 ms empty, then 100 ms of media from its start.
      elst: {
        version: 0,
        entries: [
          [300, -1, 1],
          [60, 0, 1],
        ],
      },
    })
    const { frames, durationUs } = await readMp4(memorySource(bytes))
    expect(frames.timeUs[0]).toBe(500_000)
    expect(frames.timeUs[7]).toBe(780_000)
    expect(durationUs).toBe(600_000)
  })

  it('refuses an edit list that cuts the media into several segments', async () => {
    const { bytes } = mp4({
      frames: EIGHT,
      chunks: [8],
      stts: [[8, 40]],
      elst: {
        version: 0,
        entries: [
          [60, 0, 1],
          [60, 200, 1],
        ],
      },
    })
    await expect(readMp4(memorySource(bytes))).rejects.toThrow(
      /more than one media segment/
    )
  })

  for (const sizes of ['stz2-4', 'stz2-8', 'stz2-16', 'fixed'] as const)
    it(`reads frame sizes from ${sizes === 'fixed' ? 'one stsz size for all' : sizes}, over several stsc runs`, async () => {
      const five =
        sizes === 'fixed'
          ? Array.from({ length: 5 }, (_, i) => frame(6, i))
          : [frame(3, 1), frame(15, 2), frame(1, 3), frame(7, 4), frame(2, 5)]
      const { bytes } = mp4({
        frames: five,
        chunks: [1, 3, 1],
        stts: [
          [2, 40],
          [3, 20],
        ],
        stss: [1, 4],
        sizes,
      })
      const { track, frames, durationUs } = await readMp4(memorySource(bytes))
      expect(await frameBytes(bytes, frames)).toEqual(five.map(f => [...f]))
      expect([...frames.timeUs]).toEqual([0, 40_000, 80_000, 100_000, 120_000])
      expect([...frames.flags]).toEqual([FRAME_KEY, 0, 0, FRAME_KEY, 0])
      expect(track.frameDurationUs).toBeNull()
      expect(durationUs).toBe(140_000)
    })

  it('reports the display size and the clockwise rotation of the track matrix', async () => {
    const turns: [Matrix, number][] = [
      [[0, 1, -1, 0], 90],
      [[-1, 0, 0, -1], 180],
      [[0, -1, 1, 0], 270],
    ]
    for (const [matrix, rotation] of turns) {
      const { bytes } = mp4({
        frames: EIGHT.slice(0, 1),
        chunks: [1],
        stts: [[1, 40]],
        matrix,
        display: [1280, 720],
      })
      const { track } = await readMp4(memorySource(bytes))
      expect([track.displayWidth, track.displayHeight, track.rotation]).toEqual(
        [1280, 720, rotation]
      )
    }
  })

  it('reads mp4v as MPEG-4 Part 2 with the DecoderSpecificInfo as setup bytes', async () => {
    const vol = Uint8Array.of(0, 0, 1, 0xb0, 1, 0, 0, 1, 0xb5)
    const { bytes } = mp4({
      frames: EIGHT.slice(0, 2),
      chunks: [2],
      stts: [[2, 40]],
      entry: visualEntry('mp4v', 640, 480, esds(0x20, vol)),
    })
    const { track } = await readMp4(memorySource(bytes))
    expect(track.codecId).toBe('V_MPEG4/ISO/ASP')
    expect([...track.extradata]).toEqual([...vol])
    expect(track.webCodecs).toBeNull()
    expect([track.width, track.height]).toEqual([640, 480])
    expect(softCodecOf(track)).toBe('mpeg4')
  })

  it('derives the WebCodecs string of hvc1, hev1, vp09 and av01', async () => {
    const hvcC = Uint8Array.of(
      1,
      0x01,
      0x60,
      0,
      0,
      0,
      0x90,
      0,
      0,
      0,
      0,
      0,
      93,
      0xf0,
      0,
      0xfc,
      0xfd,
      0xf8,
      0xf8,
      0,
      0,
      0x0f,
      0
    )
    const vpcC = Uint8Array.of(0, 10, 0x80, 1, 1, 1, 0, 0)
    const av1C = Uint8Array.of(0x81, 0x08, 0x0c, 0)
    const cases: [Uint8Array, string, string, Uint8Array][] = [
      [
        visualEntry('hvc1', 3840, 2160, box('hvcC', hvcC)),
        'V_MPEGH/ISO/HEVC',
        'hvc1.1.6.L93.90',
        hvcC,
      ],
      [
        visualEntry('hev1', 3840, 2160, box('hvcC', hvcC)),
        'V_MPEGH/ISO/HEVC',
        'hev1.1.6.L93.90',
        hvcC,
      ],
      [
        visualEntry('vp09', 1280, 720, fullBox('vpcC', 1, vpcC)),
        'V_VP9',
        'vp09.00.10.08',
        new Uint8Array(0),
      ],
      [
        visualEntry('av01', 1280, 720, box('av1C', av1C)),
        'V_AV1',
        'av01.0.08M.08',
        av1C,
      ],
    ]
    for (const [entry, codecId, webCodecs, extradata] of cases) {
      const { bytes } = mp4({
        frames: EIGHT.slice(0, 1),
        chunks: [1],
        stts: [[1, 40]],
        entry,
      })
      const { track } = await readMp4(memorySource(bytes))
      expect([track.codecId, track.webCodecs, [...track.extradata]]).toEqual([
        codecId,
        webCodecs,
        [...extradata],
      ])
    }
    expect(matroskaCodecString('V_MPEG4/ISO/AVC', AVC_C)).toBe('avc1.64001F')
    expect(matroskaCodecString('V_MPEGH/ISO/HEVC', hvcC)).toBe(
      'hvc1.1.6.L93.90'
    )
    expect(matroskaCodecString('V_AV1', av1C)).toBe('av01.0.08M.08')
    expect(matroskaCodecString('V_VP8', new Uint8Array(0))).toBe('vp8')
    expect(matroskaCodecString('V_VP9', new Uint8Array(0))).toBeNull()
  })

  const refusals: [string, () => Uint8Array, RegExp][] = [
    [
      'a movie fragment before the movie box',
      () =>
        concat(
          box('ftyp', ascii('iso6')),
          box('moof', fullBox('mfhd', 0, u32(1)))
        ),
      /fragment \(moof\) comes before/,
    ],
    [
      'an unknown codec, naming its four characters',
      () =>
        mp4({
          frames: EIGHT,
          chunks: [8],
          stts: [[8, 40]],
          entry: visualEntry('apcn', 1920, 1080),
        }).bytes,
      /"apcn" is not supported/,
    ],
    [
      'mp4v that is not MPEG-4 Visual',
      () =>
        mp4({
          frames: EIGHT,
          chunks: [8],
          stts: [[8, 40]],
          entry: visualEntry('mp4v', 720, 576, esds(0x61, Uint8Array.of(0))),
        }).bytes,
      /object type 0x61/,
    ],
    [
      'a recording cut off before its movie box',
      () =>
        concat(
          box('ftyp', ascii('isom')),
          u32(1000),
          ascii('mdat'),
          frame(20, 0)
        ),
      /no movie box/,
    ],
    [
      'a Matroska file',
      () => Uint8Array.of(0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81),
      /Not an MP4/,
    ],
  ]
  for (const [what, build, message] of refusals)
    it(`refuses ${what}`, async () => {
      const error = await readMp4(memorySource(build())).catch(
        (e: unknown) => e
      )
      expect(error).toBeInstanceOf(DemuxError)
      expect(String(error)).toMatch(message)
    })
})

// Fragmented MP4: movie fragments (moof) after a movie box with mvex.

/** Sample flags: a sync sample that depends on no other, and a non-sync one that depends on others. */
const KEY = 0x02000000
const DELTA = 0x01010000
/** Depends on others with the non-sync bit clear, as some writers flag B-frames: still not a keyframe. */
const DEPENDS = 0x01000000
/** trun per-sample fields. */
const DURATION = 0x100
const SIZE = 0x200
const FLAGS = 0x400
const COMPOSITION = 0x800

interface FragmentSample {
  bytes: Uint8Array
  duration?: number
  flags?: number
  composition?: number
}
interface RunSpec {
  samples: FragmentSample[]
  fields: number
  version?: number
  firstFlags?: number
  /** Write data_offset; without it the run follows the previous run, or starts at the traf's base. */
  dataOffset?: boolean
}
interface TrafSpec {
  trackId: number
  /** moof: default-base-is-moof; explicit: base_data_offset at the traf's data; implicit: neither. */
  base: 'moof' | 'explicit' | 'implicit'
  tfdt?: [version: number, time: number]
  defaults?: { duration?: number; size?: number; flags?: number }
  runs: RunSpec[]
}

/** A moof at `moofAt` and its mdat, with the runs' frames in order. */
function fragment(moofAt: number, trafs: TrafSpec[]): Uint8Array {
  const build = (dataStart: number): Uint8Array => {
    let within = 0
    let previousEnd = moofAt
    const trafBoxes = trafs.map(t => {
      const trafStart = dataStart + within
      const base =
        t.base === 'moof'
          ? moofAt
          : t.base === 'explicit'
            ? trafStart
            : previousEnd
      let flags = t.base === 'moof' ? 0x20000 : t.base === 'explicit' ? 1 : 0
      const parts = t.base === 'explicit' ? [u64(base)] : []
      const d = t.defaults ?? {}
      for (const [bit, value] of [
        [0x8, d.duration],
        [0x10, d.size],
        [0x20, d.flags],
      ] as const)
        if (value !== undefined) {
          flags |= bit
          parts.push(u32(value))
        }
      const runs = t.runs.map(r => {
        const runStart = dataStart + within
        within += r.samples.reduce((n, x) => n + x.bytes.length, 0)
        const head = [u32(r.samples.length)]
        let runFlags = r.fields
        if (r.dataOffset !== false) {
          runFlags |= 1
          head.push(u32(runStart - base))
        }
        if (r.firstFlags !== undefined) {
          runFlags |= 4
          head.push(u32(r.firstFlags))
        }
        const body = r.samples.flatMap(x => [
          ...(r.fields & DURATION ? [x.duration ?? 0] : []),
          ...(r.fields & SIZE ? [x.bytes.length] : []),
          ...(r.fields & FLAGS ? [x.flags ?? 0] : []),
          ...(r.fields & COMPOSITION ? [x.composition ?? 0] : []),
        ])
        return flagBox('trun', r.version ?? 0, runFlags, ...head, u32(...body))
      })
      previousEnd = dataStart + within
      return box(
        'traf',
        flagBox('tfhd', 0, flags, u32(t.trackId), ...parts),
        t.tfdt
          ? t.tfdt[0] === 1
            ? fullBox('tfdt', 1, u64(t.tfdt[1]))
            : fullBox('tfdt', 0, u32(t.tfdt[1]))
          : new Uint8Array(0),
        ...runs
      )
    })
    return box('moof', fullBox('mfhd', 0, u32(1)), ...trafBoxes)
  }
  const dataStart = moofAt + build(0).length + 8
  const payload = concat(
    ...trafs.flatMap(t => t.runs.flatMap(r => r.samples.map(x => x.bytes)))
  )
  return concat(build(dataStart), box('mdat', payload))
}

/** A movie box with empty sample tables (or the given frames) and the fragments after it. */
function fmp4(
  spec: Partial<Spec>,
  fragments: TrafSpec[][],
  between: Uint8Array = new Uint8Array(0)
): Uint8Array {
  const head = mp4({ frames: [], chunks: [], stts: [], ...spec }).bytes
  let bytes = concat(head, between)
  for (const trafs of fragments)
    bytes = concat(bytes, fragment(bytes.length, trafs))
  return bytes
}

/** Where each top-level mdat is and its size. */
function mediaData(bytes: Uint8Array): [number, number][] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out: [number, number][] = []
  for (let p = 0; p < bytes.length; p += view.getUint32(p))
    if (String.fromCharCode(...bytes.slice(p + 4, p + 8)) === 'mdat')
      out.push([p, view.getUint32(p)])
  return out
}

/** A range source over bytes that keeps every read's offset and length. */
function recordingSource(
  bytes: Uint8Array
): RangeSource & { reads: [number, number][] } {
  const reads: [number, number][] = []
  return {
    size: bytes.length,
    reads,
    read: async (offset, length) => {
      reads.push([offset, length])
      return bytes.slice(offset, offset + length)
    },
  }
}

const fill = (n: number, value: number): FragmentSample => ({
  bytes: frame(n, value),
})

describe('readMp4 of fragmented files', () => {
  const trex: [number, number, number, number][] = [
    [1, 40, 0, DELTA],
    [2, 1024, 0, 0],
  ]

  it('walks several fragments with trex defaults, default-base-is-moof and first-sample flags, skipping sidx and mfra and never reading the media data', async () => {
    const samples = [0, 1, 2, 3, 4, 5].map(i => fill(3 + i, i))
    const run = (from: number): RunSpec => ({
      samples: samples.slice(from, from + 3),
      fields: SIZE,
      firstFlags: KEY,
    })
    const sidx = fullBox('sidx', 0, new Uint8Array(24))
    const bytes = concat(
      fmp4(
        { trex },
        [
          [{ trackId: 1, base: 'moof', tfdt: [1, 0], runs: [run(0)] }],
          [{ trackId: 1, base: 'moof', tfdt: [0, 120], runs: [run(3)] }],
        ],
        sidx
      ),
      box('mfra', fullBox('mfro', 0, u32(16)))
    )
    const source = recordingSource(bytes)
    const { track, frames, durationUs } = await readMp4(source)
    expect([...frames.timeUs]).toEqual(
      [0, 40, 80, 120, 160, 200].map(ms => ms * 1000)
    )
    expect([...frames.flags]).toEqual([FRAME_KEY, 0, 0, FRAME_KEY, 0, 0])
    expect(await frameBytes(bytes, frames)).toEqual(
      samples.map(x => [...x.bytes])
    )
    expect(track.frameDurationUs).toBe(40_000)
    expect(durationUs).toBe(240_000)
    // Box headers (16-byte reads) may reach 8 bytes into an mdat; nothing reads further in.
    for (const [at, size] of mediaData(bytes))
      for (const [offset, length] of source.reads)
        expect(offset + length <= at + 16 || offset >= at + size).toBe(true)
  })

  it('takes explicit base offsets and an implicit base after another track, with signed composition offsets in trun version 1', async () => {
    const audio: TrafSpec = {
      trackId: 2,
      base: 'implicit',
      runs: [{ samples: [fill(5, 9), fill(4, 9)], fields: SIZE }],
    }
    // Decode order I P B B, shown as I B B P.
    const reorder = (from: number): FragmentSample[] => [
      { bytes: frame(4, from), duration: 40, flags: KEY, composition: 0 },
      {
        bytes: frame(5, from + 1),
        duration: 40,
        flags: DELTA,
        composition: 80,
      },
      {
        bytes: frame(6, from + 2),
        duration: 40,
        flags: DEPENDS,
        composition: -40,
      },
      {
        bytes: frame(7, from + 3),
        duration: 40,
        flags: DEPENDS,
        composition: -40,
      },
    ]
    const all = DURATION | SIZE | FLAGS | COMPOSITION
    const first = reorder(0)
    const second = reorder(4)
    const bytes = fmp4({ trex }, [
      [
        audio,
        {
          trackId: 1,
          base: 'implicit',
          tfdt: [1, 0],
          // The first run starts at the base (the end of the audio data), the second follows it.
          runs: [
            {
              samples: first.slice(0, 2),
              fields: all,
              version: 1,
              dataOffset: false,
            },
            {
              samples: first.slice(2),
              fields: all,
              version: 1,
              dataOffset: false,
            },
          ],
        },
      ],
      [
        {
          trackId: 1,
          base: 'explicit',
          defaults: { duration: 40 },
          runs: [
            { samples: second, fields: SIZE | FLAGS | COMPOSITION, version: 1 },
          ],
        },
        audio,
      ],
    ])
    const { frames, durationUs } = await readMp4(memorySource(bytes))
    expect([...frames.timeUs]).toEqual(
      [0, 120, 40, 80, 160, 280, 200, 240].map(ms => ms * 1000)
    )
    expect([...frames.flags]).toEqual([FRAME_KEY, 0, 0, 0, FRAME_KEY, 0, 0, 0])
    expect(await frameBytes(bytes, frames)).toEqual(
      [...first, ...second].map(x => [...x.bytes])
    )
    expect(durationUs).toBe(320_000)
  })

  it('puts the movie box frames first, continues their decode time without tfdt, and applies the edit list', async () => {
    const bytes = fmp4(
      {
        frames: EIGHT.slice(0, 2),
        chunks: [2],
        stts: [[2, 40]],
        stss: [1],
        trex,
        // 100 ms empty at the movie timescale of 600.
        elst: {
          version: 0,
          entries: [
            [60, -1, 1],
            [0, 0, 1],
          ],
        },
      },
      [
        [
          {
            trackId: 1,
            base: 'moof',
            runs: [
              {
                samples: [fill(3, 7), fill(2, 8)],
                fields: SIZE,
                firstFlags: KEY,
              },
            ],
          },
        ],
      ]
    )
    const { frames } = await readMp4(memorySource(bytes))
    expect([...frames.timeUs]).toEqual(
      [100, 140, 180, 220].map(ms => ms * 1000)
    )
    expect([...frames.flags]).toEqual([FRAME_KEY, 0, FRAME_KEY, 0])
    expect(await frameBytes(bytes, frames)).toEqual([
      [...EIGHT[0]],
      [...EIGHT[1]],
      [7, 7, 7],
      [8, 8],
    ])
  })

  it('keeps the frames of a recording cut off in its last fragment whose bytes are all there', async () => {
    const run: RunSpec = {
      samples: [fill(8, 1), fill(8, 2)],
      fields: SIZE,
      firstFlags: KEY,
    }
    const whole = fmp4({ trex }, [
      [{ trackId: 1, base: 'moof', tfdt: [0, 0], runs: [run] }],
      [{ trackId: 1, base: 'moof', tfdt: [0, 80], runs: [run] }],
    ])
    // Cut inside the last mdat, the frames whose bytes are all there stay; cut inside the last moof, its fragment goes.
    for (const [cut, shown] of [
      [4, [0, 40_000, 80_000]],
      [30, [0, 40_000]],
    ] as const) {
      const { frames } = await readMp4(
        memorySource(whole.slice(0, whole.length - cut))
      )
      expect([...frames.timeUs]).toEqual(shown)
    }
  })
})
