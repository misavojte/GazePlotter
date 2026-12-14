import { describe, expect, it } from 'vitest'
import { readMatroska } from '$lib/media/demux/matroska'
import {
  DemuxError,
  FRAME_KEY,
  softCodecOf,
  type FrameTable,
} from '$lib/media/demux/types'
import {
  MKV,
  bitmapInfo,
  blockData,
  concat,
  ebmlHeader,
  el,
  elFloat,
  elString,
  elUint,
  memorySource,
} from './mediaDemux.test.data'

const frame = (n: number, fill: number): Uint8Array =>
  new Uint8Array(n).fill(fill)

function videoTrack(
  number: number,
  codecId: string,
  extra: Uint8Array[] = []
): Uint8Array {
  return el(MKV.TRACK_ENTRY, [
    elUint(MKV.TRACK_NUMBER, number),
    elUint(MKV.TRACK_TYPE, 1),
    elString(MKV.CODEC_ID, codecId),
    ...extra,
  ])
}

const audioTrack = el(MKV.TRACK_ENTRY, [
  elUint(MKV.TRACK_NUMBER, 2),
  elUint(MKV.TRACK_TYPE, 2),
  elString(MKV.CODEC_ID, 'A_PCM/INT/LIT'),
])

function file(...segment: Uint8Array[]): Uint8Array {
  return concat(ebmlHeader(), el(MKV.SEGMENT, segment))
}

/** The bytes the table points at, frame by frame. */
async function frameBytes(
  bytes: Uint8Array,
  t: FrameTable
): Promise<number[][]> {
  const out: number[][] = []
  for (let i = 0; i < t.count; i++)
    out.push([...bytes.subarray(t.offset[i], t.offset[i] + t.size[i])])
  return out
}

describe('readMatroska', () => {
  it('reads a VFW video track and its frames from known- and unknown-size clusters, skipping other tracks', async () => {
    const bytes = file(
      el(MKV.INFO, [
        elUint(MKV.TIMESTAMP_SCALE, 1_000_000),
        elFloat(MKV.DURATION, 200),
      ]),
      el(MKV.TRACKS, [
        videoTrack(1, 'V_MS/VFW/FOURCC', [
          el(
            MKV.CODEC_PRIVATE,
            bitmapInfo(640, -480, 'XVID', Uint8Array.of(0, 0, 1, 0xb0))
          ),
          elUint(MKV.DEFAULT_DURATION, 40_000_000),
        ]),
        audioTrack,
      ]),
      el(MKV.CLUSTER, [
        elUint(MKV.TIMESTAMP, 0),
        el(MKV.SIMPLE_BLOCK, blockData(1, 0, 0x80, frame(5, 1))),
        el(MKV.SIMPLE_BLOCK, blockData(2, 0, 0x80 | 0x02, frame(9, 9))),
        el(MKV.VOID, new Uint8Array(3)),
        el(MKV.SIMPLE_BLOCK, blockData(1, 40, 0, frame(3, 2))),
      ]),
      el(
        MKV.CLUSTER,
        [
          elUint(MKV.TIMESTAMP, 80),
          el(MKV.SIMPLE_BLOCK, blockData(1, 0, 0, frame(4, 3))),
          el(MKV.SIMPLE_BLOCK, blockData(1, 40, 0x80, frame(2, 4))),
        ],
        true
      ),
      el(MKV.CUES, new Uint8Array(6))
    )
    const { track, frames, durationUs } = await readMatroska(
      memorySource(bytes)
    )
    expect(track).toEqual({
      codecId: 'V_MS/VFW/FOURCC',
      fourcc: 'XVID',
      bitCount: 12,
      extradata: Uint8Array.of(0, 0, 1, 0xb0),
      webCodecs: null,
      width: 640,
      height: 480,
      displayWidth: 640,
      displayHeight: 480,
      rotation: 0,
      frameDurationUs: 40_000,
      framePrefix: new Uint8Array(0),
    })
    expect(softCodecOf(track)).toBe('mpeg4')
    expect(durationUs).toBe(200_000)
    expect([...frames.timeUs]).toEqual([0, 40_000, 80_000, 120_000])
    expect([...frames.flags]).toEqual([FRAME_KEY, 0, 0, FRAME_KEY])
    expect(await frameBytes(bytes, frames)).toEqual([
      [1, 1, 1, 1, 1],
      [2, 2, 2],
      [3, 3, 3, 3],
      [4, 4],
    ])
  })

  it('takes keyframes in BlockGroups from the absence of a ReferenceBlock, and honors TimestampScale', async () => {
    const bytes = file(
      el(MKV.INFO, [elUint(MKV.TIMESTAMP_SCALE, 100_000)]),
      el(MKV.TRACKS, [
        videoTrack(1, 'V_MPEG4/ISO/ASP', [
          el(MKV.CODEC_PRIVATE, Uint8Array.of(7, 7)),
          el(MKV.VIDEO, [
            elUint(MKV.PIXEL_WIDTH, 320),
            elUint(MKV.PIXEL_HEIGHT, 240),
          ]),
        ]),
      ]),
      el(MKV.CLUSTER, [
        elUint(MKV.TIMESTAMP, 10),
        el(MKV.BLOCK_GROUP, [el(MKV.BLOCK, blockData(1, 0, 0, frame(2, 5)))]),
        el(MKV.BLOCK_GROUP, [
          el(MKV.BLOCK, blockData(1, 5, 0, frame(3, 6))),
          el(MKV.REFERENCE_BLOCK, Uint8Array.of(0xfb)),
        ]),
      ])
    )
    const { track, frames, durationUs } = await readMatroska(
      memorySource(bytes)
    )
    expect([
      track.codecId,
      track.fourcc,
      track.width,
      track.height,
      [...track.extradata],
      track.frameDurationUs,
    ]).toEqual(['V_MPEG4/ISO/ASP', null, 320, 240, [7, 7], null])
    expect(softCodecOf(track)).toBe('mpeg4')
    expect(durationUs).toBeNull()
    expect([...frames.timeUs]).toEqual([1000, 1500])
    expect([...frames.flags]).toEqual([FRAME_KEY, 0])
    expect(await frameBytes(bytes, frames)).toEqual([
      [5, 5],
      [6, 6, 6],
    ])
  })

  it('chooses the default video track and accepts WebM', async () => {
    const bytes = concat(
      ebmlHeader('webm'),
      el(MKV.SEGMENT, [
        el(MKV.TRACKS, [
          videoTrack(1, 'V_VP8', [elUint(MKV.FLAG_DEFAULT, 0)]),
          videoTrack(3, 'V_VP9'),
        ]),
        el(MKV.CLUSTER, [
          elUint(MKV.TIMESTAMP, 0),
          el(MKV.SIMPLE_BLOCK, blockData(1, 0, 0x80, frame(1, 1))),
          el(MKV.SIMPLE_BLOCK, blockData(3, 0, 0x80, frame(2, 3))),
        ]),
      ])
    )
    const { track, frames } = await readMatroska(memorySource(bytes))
    expect(track.codecId).toBe('V_VP9')
    expect(softCodecOf(track)).toBe(null)
    expect(await frameBytes(bytes, frames)).toEqual([[3, 3]])
  })

  it('gives header-stripped bytes back as the frame prefix', async () => {
    const encodings = el(MKV.CONTENT_ENCODINGS, [
      el(MKV.CONTENT_ENCODING, [
        el(MKV.CONTENT_COMPRESSION, [
          elUint(MKV.CONTENT_COMP_ALGO, 3),
          el(MKV.CONTENT_COMP_SETTINGS, Uint8Array.of(0, 0, 1, 0xb6)),
        ]),
      ]),
    ])
    const bytes = file(
      el(MKV.TRACKS, [videoTrack(1, 'V_MPEG4/ISO/ASP', [encodings])]),
      el(MKV.CLUSTER, [elUint(MKV.TIMESTAMP, 0)])
    )
    const { track, frames } = await readMatroska(memorySource(bytes))
    expect([...track.framePrefix]).toEqual([0, 0, 1, 0xb6])
    expect(frames.count).toBe(0)
  })

  it('refuses what it cannot read, saying why', async () => {
    const refuse = (bytes: Uint8Array, message: RegExp) =>
      expect(readMatroska(memorySource(bytes))).rejects.toThrow(message)
    const zlib = el(MKV.CONTENT_ENCODINGS, [
      el(MKV.CONTENT_ENCODING, [
        el(MKV.CONTENT_COMPRESSION, [elUint(MKV.CONTENT_COMP_ALGO, 0)]),
      ]),
    ])
    const encrypted = el(MKV.CONTENT_ENCODINGS, [
      el(MKV.CONTENT_ENCODING, [elUint(MKV.CONTENT_ENCODING_TYPE, 1)]),
    ])
    await refuse(new Uint8Array(64), /Not a Matroska file/)
    await refuse(
      concat(ebmlHeader('mkvx'), el(MKV.SEGMENT, [])),
      /document type "mkvx"/
    )
    await refuse(file(el(MKV.TRACKS, [audioTrack])), /no video track/)
    await refuse(
      file(
        el(MKV.CLUSTER, [elUint(MKV.TIMESTAMP, 0)]),
        el(MKV.TRACKS, [videoTrack(1, 'V_VP9')])
      ),
      /Tracks come after the first Cluster/
    )
    await refuse(
      file(el(MKV.TRACKS, [videoTrack(1, 'V_VP9', [zlib])])),
      /compressed \(algorithm 0\)/
    )
    await refuse(
      file(el(MKV.TRACKS, [videoTrack(1, 'V_VP9', [encrypted])])),
      /encrypted/
    )
    for (const lacing of [0x02, 0x04, 0x06]) {
      const laced = file(
        el(MKV.TRACKS, [videoTrack(1, 'V_VP9')]),
        el(MKV.CLUSTER, [
          elUint(MKV.TIMESTAMP, 0),
          el(MKV.SIMPLE_BLOCK, blockData(1, 0, 0x80 | lacing, frame(4, 0))),
        ])
      )
      await refuse(laced, /lacing/)
    }
    await expect(
      readMatroska(memorySource(new Uint8Array(8)))
    ).rejects.toBeInstanceOf(DemuxError)
  })

  it('keeps the whole frames of a file cut off inside a frame', async () => {
    const bytes = file(
      el(MKV.TRACKS, [videoTrack(1, 'V_VP9')]),
      el(
        MKV.CLUSTER,
        [
          elUint(MKV.TIMESTAMP, 0),
          el(MKV.SIMPLE_BLOCK, blockData(1, 0, 0x80, frame(4, 1))),
          el(MKV.SIMPLE_BLOCK, blockData(1, 40, 0, frame(9, 2))),
        ],
        true
      )
    )
    const cut = bytes.subarray(0, bytes.length - 3)
    const { frames } = await readMatroska(memorySource(cut))
    expect(await frameBytes(cut, frames)).toEqual([[1, 1, 1, 1]])
  })

  it('skips large frames unread', async () => {
    const big = 4 * 1024 * 1024
    const blocks = Array.from({ length: 8 }, (_, i) =>
      el(MKV.SIMPLE_BLOCK, blockData(1, i * 40, 0x80, new Uint8Array(big)))
    )
    const bytes = file(
      el(MKV.TRACKS, [videoTrack(1, 'V_VP9')]),
      el(MKV.CLUSTER, [elUint(MKV.TIMESTAMP, 0), ...blocks])
    )
    const source = memorySource(bytes)
    const { frames } = await readMatroska(source)
    expect(frames.count).toBe(8)
    expect([...frames.size]).toEqual(Array(8).fill(big))
    expect(source.bytesRead).toBeLessThan(bytes.length / 8)
  })
})
