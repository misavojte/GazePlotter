import { describe, expect, it } from 'vitest'
import { readAvi } from '$lib/media/demux/avi'
import {
  FRAME_KEY,
  FRAME_REPEAT,
  softCodecOf,
  type FrameTable,
} from '$lib/media/demux/types'
import {
  bitmapInfo,
  chunk,
  concat,
  list,
  memorySource,
  riff,
  streamHeader,
  u32,
} from './mediaDemux.test.data'

const ascii = (s: string): Uint8Array => new TextEncoder().encode(s)
const frame = (n: number, fill: number): Uint8Array =>
  new Uint8Array(n).fill(fill)

/** hdrl with an audio stream first and the video stream second (stream 01), 25 fps. */
function headerList(
  videoExtra: Uint8Array[] = [],
  start = 0,
  height = 480
): Uint8Array {
  return list(
    'hdrl',
    chunk('avih', u32(40_000, 0, 0, 0, 3, 0, 2, 0, 640, 480)),
    list(
      'strl',
      chunk('strh', streamHeader('auds', '\0\0\0\0', 1, 8000, 0, 0)),
      chunk('strf', new Uint8Array(18))
    ),
    list(
      'strl',
      chunk('strh', streamHeader('vids', 'xvid', 1, 25, start, 5)),
      chunk(
        'strf',
        bitmapInfo(640, height, 'XVID', Uint8Array.of(0, 0, 1, 0xb0))
      ),
      ...videoExtra
    )
  )
}

/** movi with interleaved audio, a zero-size repeat chunk and a padded odd-size chunk. */
const moviChunks: [string, Uint8Array][] = [
  ['01dc', frame(6, 1)],
  ['00wb', frame(4, 9)],
  ['01dc', frame(3, 2)],
  ['01dc', new Uint8Array(0)],
  ['01dc', frame(5, 3)],
]

/** Builds the file with an idx1 whose offsets count from the movi tag, or from the start of the file. */
function idx1File(absolute: boolean): Uint8Array {
  const hdrl = headerList([], 2, -480)
  const movi = list('movi', ...moviChunks.map(([id, data]) => chunk(id, data)))
  const moviTag = 12 + hdrl.length + 8
  const entries: Uint8Array[] = []
  let at = 4
  for (const [id, data] of moviChunks) {
    const flags = data[0] === 1 ? 0x10 : 0
    entries.push(
      concat(ascii(id), u32(flags, absolute ? moviTag + at : at, data.length))
    )
    at += 8 + data.length + (data.length & 1)
  }
  return riff('AVI ', hdrl, movi, chunk('idx1', concat(...entries)))
}

async function frameBytes(
  bytes: Uint8Array,
  t: FrameTable
): Promise<number[][]> {
  const out: number[][] = []
  for (let i = 0; i < t.count; i++)
    out.push([...bytes.subarray(t.offset[i], t.offset[i] + t.size[i])])
  return out
}

describe('readAvi', () => {
  for (const absolute of [false, true]) {
    it(`reads the video stream from idx1 with offsets from ${absolute ? 'the file start' : 'the movi tag'}, keeping zero-size chunks as repeats`, async () => {
      const bytes = idx1File(absolute)
      const { track, frames, durationUs } = await readAvi(memorySource(bytes))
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
      // dwStart 2: the first frame shows at 80 ms.
      expect([...frames.timeUs]).toEqual([80_000, 120_000, 160_000, 200_000])
      expect([...frames.flags]).toEqual([FRAME_KEY, 0, FRAME_REPEAT, 0])
      expect(await frameBytes(bytes, frames)).toEqual([
        [1, 1, 1, 1, 1, 1],
        [2, 2, 2],
        [],
        [3, 3, 3, 3, 3],
      ])
    })
  }

  it('reads the OpenDML super index across the AVIX part, with key bits and repeats', async () => {
    // Layout: RIFF AVI (hdrl, movi with 2 frames, ix01) then RIFF AVIX (movi with 2 frames, ix01).
    const superIndexSize = 24 + 2 * 16
    const hdrlFor = (entries: Uint8Array) =>
      headerList([
        chunk(
          'indx',
          concat(
            Uint8Array.of(4, 0, 0, 0),
            u32(2),
            ascii('01dc'),
            u32(0, 0, 0),
            entries
          )
        ),
      ])
    const hdrlLength = hdrlFor(new Uint8Array(32)).length
    expect(hdrlLength).toBe(headerList().length + 8 + superIndexSize)

    const standardIndex = (base: number, entries: [number, number][]) =>
      chunk(
        'ix01',
        concat(
          Uint8Array.of(2, 0, 0, 1),
          u32(entries.length),
          ascii('01dc'),
          u32(base, 0, 0),
          ...entries.map(([o, s]) => u32(o, s))
        )
      )

    const first = [frame(4, 1), frame(2, 2)]
    const second = [frame(3, 3), new Uint8Array(0)]
    const movi1 = list('movi', ...first.map(d => chunk('01dc', d)))
    const movi1At = 12 + hdrlLength
    const ix1At = movi1At + movi1.length
    // Data offsets in a standard index point past the chunk header and count from qwBaseOffset.
    const ix1 = standardIndex(movi1At, [
      [12 + 8, 4],
      [12 + 8 + 12, 2 | 0x80000000],
    ])
    const riff1Length = ix1At + ix1.length
    const movi2 = list('movi', ...second.map(d => chunk('01dc', d)))
    const movi2At = riff1Length + 12
    const ix2At = movi2At + movi2.length
    const ix2 = standardIndex(movi2At, [
      [12 + 8, 3],
      [0, 0],
    ])
    const superEntries = concat(
      u32(ix1At, 0, ix1.length, 2),
      u32(ix2At, 0, ix2.length, 2)
    )
    const bytes = concat(
      riff('AVI ', hdrlFor(superEntries), movi1, ix1),
      riff('AVIX', movi2, ix2)
    )
    expect(bytes.length).toBe(ix2At + ix2.length)

    const { frames } = await readAvi(memorySource(bytes))
    expect([...frames.timeUs]).toEqual([0, 40_000, 80_000, 120_000])
    expect([...frames.flags]).toEqual([FRAME_KEY, 0, FRAME_KEY, FRAME_REPEAT])
    expect(await frameBytes(bytes, frames)).toEqual([
      [1, 1, 1, 1],
      [2, 2],
      [3, 3, 3],
      [],
    ])
  })

  it('refuses what it cannot read, saying why', async () => {
    const refuse = (bytes: Uint8Array, message: RegExp) =>
      expect(readAvi(memorySource(bytes))).rejects.toThrow(message)
    await refuse(
      riff('WAVE', chunk('fmt ', new Uint8Array(16))),
      /Not an AVI file/
    )
    await refuse(riff('AVI ', list('movi')), /no header list/)
    await refuse(
      riff('AVI ', list('hdrl', chunk('avih', new Uint8Array(56)))),
      /no video stream/
    )
    await refuse(
      riff('AVI ', headerList(), list('movi', chunk('01dc', frame(2, 1)))),
      /no index/
    )
    const wrong = riff(
      'AVI ',
      headerList(),
      list('movi', chunk('01dc', frame(2, 1))),
      chunk('idx1', concat(ascii('01dc'), u32(0x10, 999, 2)))
    )
    await refuse(wrong, /point at no video chunk/)
  })
})
