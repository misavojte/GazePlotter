// The TechSmith Screen Capture Codec (tscc) through the software decoder and
// the frame source. FFmpeg has no tscc encoder, so the clip is made here the
// way the codec is defined: each frame MS RLE coded (bottom row first, without
// padding, pixels of 8, 16, 24 or 32 bits) and zlib-compressed. Delta frames
// write only what changed; a packet that is not zlib data (Camtasia and Tobii
// Pro Lab write 00 01) changes nothing and gives no picture.
import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { SoftDecoder, frameSize, type SoftFrame } from '$lib/media/decode/softDecoder'
import { probeVideo } from '$lib/media/demux/probe'
import { softCodecOf, type VideoTrack } from '$lib/media/demux/types'
import { softPictureDecoder } from '$lib/media/source/decoders'
import { FrameDecoder } from '$lib/media/source/decodeSession'
import { timelineOf } from '$lib/media/source/timeline'
import { bitmapInfo, chunk, concat, list, memorySource, riff, streamHeader, u32 } from './mediaDemux.test.data'

const wasm = new WebAssembly.Module(readFileSync('src/lib/media/decode/softdec.wasm'))

const W = 16
const H = 8
const FRAME_US = 33_333
type Rgb = readonly [number, number, number]
// Each channel survives 5 bits and back (v = 8 k + k >> 2), so 16-bit frames compare exactly.
const BACKGROUND: Rgb = [66, 132, 198]
const SQUARE: Rgb = [255, 0, 66]

/** Frame t: the background with a 4 x 4 square at x = 2 t, y = 2. */
function picture(t: number): Rgb[] {
  const out: Rgb[] = []
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out.push(x >= 2 * t && x < 2 * t + 4 && y >= 2 && y < 6 ? SQUARE : BACKGROUND)
  return out
}

/** The 8-bit clip's palette: index 0 the background, 1 the square, as RGBQUADs (B, G, R, 0) after the header. */
const PALETTE = Uint8Array.from([BACKGROUND[2], BACKGROUND[1], BACKGROUND[0], 0, SQUARE[2], SQUARE[1], SQUARE[0], 0])

function pixelBytes(c: Rgb, depth: number): number[] {
  const [r, g, b] = c
  if (depth === 8) return [c === BACKGROUND ? 0 : 1]
  if (depth === 16) {
    const v = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    return [v & 255, v >> 8]
  }
  if (depth === 24) return [b, g, r]
  return [b, g, r, 0]
}

/** MS RLE of a frame; with `before`, only the runs that differ from it, reached by skips. */
function rle(now: Rgb[], depth: number, before: Rgb[] | null): Uint8Array {
  const out: number[] = []
  for (let line = 0; line < H; line++) {
    const y = H - 1 - line
    let pos = 0
    for (let x = 0; x < W; ) {
      const c = now[y * W + x]
      let n = 1
      while (x + n < W && now[y * W + x + n] === c && n < 255) n++
      const changed = before === null || now.slice(y * W + x, y * W + x + n).some((p, i) => p !== before[y * W + x + i])
      if (changed) {
        if (x > pos) out.push(0, 2, x - pos, 0)
        out.push(n, ...pixelBytes(c, depth))
        pos = x + n
      }
      x += n
    }
    out.push(0, line === H - 1 ? 1 : 0)
  }
  return Uint8Array.from(out)
}

/** The clip's packets: keyframes 0 and 4, frame 3 unchanged (no picture), the rest deltas. */
function packets(depth: number): { key: boolean; bytes: Uint8Array; shows: number }[] {
  const frame = (t: number, key: boolean) => ({ key, bytes: new Uint8Array(deflateSync(rle(picture(t), depth, key ? null : picture(t - 1)))), shows: t })
  return [frame(0, true), frame(1, false), frame(2, false), { key: false, bytes: Uint8Array.from([0, 1]), shows: 2 }, frame(4, true), frame(5, false)]
}

/** BGRX bytes of frame t. */
function expected(t: number): Uint8Array {
  return Uint8Array.from(picture(t).flatMap(([r, g, b]) => [b, g, r, 255]))
}

function open(depth: number): Promise<SoftDecoder> {
  return SoftDecoder.open(wasm, { codec: 'tscc', width: W, height: H, extradata: depth === 8 ? PALETTE : new Uint8Array(0), bitCount: depth })
}

const bytesOf = (f: SoftFrame) => new Uint8Array(f.data)

describe('SoftDecoder, tscc', () => {
  for (const depth of [8, 16, 24, 32]) {
    it(`decodes ${depth}-bit frames to BGRX, a delta on the picture before, no picture for an unchanged frame`, async () => {
      const decoder = await open(depth)
      const clip = packets(depth)
      const out: { at: number; frame: SoftFrame }[] = []
      clip.forEach((p, i) => {
        for (const frame of decoder.decode(p.bytes, i * FRAME_US)) out.push({ at: i, frame })
      })
      out.push(...decoder.flush().map(frame => ({ at: -1, frame })))
      expect(decoder.reorderDelay).toBe(0)
      expect(out.map(o => [o.at, o.frame.timeUs])).toEqual([0, 1, 2, 4, 5].map(i => [i, i * FRAME_US]))
      for (const { at, frame } of out) {
        expect([frame.format, frame.width, frame.height, frame.data.byteLength]).toEqual(['BGRX', W, H, frameSize('BGRX', W, H)])
        expect(bytesOf(frame)).toEqual(expected(clip[at].shows))
      }
      decoder.close()
    })
  }

  it('starts afresh at a later keyframe after a reset', async () => {
    const decoder = await open(16)
    const clip = packets(16)
    decoder.decode(clip[0].bytes, 0)
    decoder.decode(clip[1].bytes, FRAME_US)
    decoder.reset()
    const got = [4, 5].flatMap(i => decoder.decode(clip[i].bytes, i * FRAME_US))
    expect(got.map(f => f.timeUs)).toEqual([4 * FRAME_US, 5 * FRAME_US])
    expect(bytesOf(got[0])).toEqual(expected(4))
    expect(bytesOf(got[1])).toEqual(expected(5))
  })

  it('refuses a depth the codec does not define', async () => {
    await expect(open(12)).rejects.toThrow(/open failed/)
  })
})

describe('softCodecOf', () => {
  const vfw = (fourcc: string): VideoTrack => ({
    codecId: 'V_MS/VFW/FOURCC',
    fourcc,
    bitCount: 16,
    extradata: new Uint8Array(0),
    webCodecs: null,
    width: W,
    height: H,
    displayWidth: W,
    displayHeight: H,
    rotation: 0,
    frameDurationUs: FRAME_US,
    framePrefix: new Uint8Array(0),
  })
  it('names the codec by four-character code, in any case', () => {
    expect(['tscc', 'TSCC', 'TSC2', 'xvid', 'MJPG'].map(f => softCodecOf(vfw(f)))).toEqual(['tscc', 'tscc', 'tscc2', 'mpeg4', null])
  })
})

/** The 16-bit clip in AVI as Pro Lab writes it: keyframes in 00db chunks, deltas in 00dc, idx1 offsets from the file start. */
function clipAvi(): Uint8Array {
  const clip = packets(16)
  const ascii = (s: string) => new TextEncoder().encode(s)
  const hdrl = list(
    'hdrl',
    chunk('avih', u32(FRAME_US, 0, 0, 0, clip.length, 0, 1, 0, W, H)),
    list('strl', chunk('strh', streamHeader('vids', 'tscc', 333_333, 10_000_000, 0, clip.length)), chunk('strf', bitmapInfo(W, H, 'tscc', new Uint8Array(0), 16)))
  )
  const ids = clip.map(p => (p.key ? '00db' : '00dc'))
  const movi = list('movi', ...clip.map((p, i) => chunk(ids[i], p.bytes)))
  const moviTag = 12 + hdrl.length + 8
  const entries: Uint8Array[] = []
  let at = moviTag + 4
  clip.forEach((p, i) => {
    entries.push(concat(ascii(ids[i]), u32(p.key ? 0x10 : 0, at, p.bytes.length)))
    at += 8 + p.bytes.length + (p.bytes.length & 1)
  })
  return riff('AVI ', hdrl, movi, chunk('idx1', concat(...entries)))
}

describe('frame source decoding (tscc in AVI)', () => {
  async function session() {
    const bytes = clipAvi()
    const probed = await probeVideo(memorySource(bytes))
    const timeline = timelineOf(probed)
    const decoder = new FrameDecoder(probed, timeline, memorySource(bytes), await softPictureDecoder(wasm, probed.track, 'tscc'))
    const shown = async (slots: number[]) => {
      const got: [number, number][] = []
      await decoder.decode(slots, async (slot, image) => {
        const data = bytesOf(image)
        got.push([slot, [0, 1, 2, 3, 4, 5].findIndex(t => expected(t).every((v, i) => v === data[i]))])
      })
      return got
    }
    return { probed, timeline, shown }
  }

  it('shows every slot its picture, the unchanged frame the one before it', async () => {
    const { probed, timeline, shown } = await session()
    expect([probed.track.fourcc, probed.track.bitCount, softCodecOf(probed.track)]).toEqual(['tscc', 16, 'tscc'])
    expect([...timeline.keys]).toEqual([0, 4])
    expect(await shown([0, 1, 2, 3, 4, 5])).toEqual([
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 2],
      [4, 4],
      [5, 5],
    ])
  })

  it('serves slots by random access and plays on from the unchanged frame', async () => {
    const { shown } = await session()
    expect(await shown([5])).toEqual([[5, 5]])
    expect(await shown([1])).toEqual([[1, 1]])
    expect(await shown([3])).toEqual([[3, 2]])
    expect(await shown([4])).toEqual([[4, 4]])
    // Back to the unchanged frame: a seek to keyframe 0, whose run reaches it with the picture before.
    expect(await shown([3])).toEqual([[3, 2]])
  })
})
