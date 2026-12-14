import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  SoftDecoder,
  frameLayout,
  frameSize,
  type SoftFrame,
} from '$lib/media/decode/softDecoder'
import { readMatroska } from '$lib/media/demux/matroska'
import { softCodecOf } from '$lib/media/demux/types'
import {
  CLIP_FRAME_US,
  CLIP_HEIGHT,
  CLIP_WIDTH,
  MKV,
  bitmapInfo,
  blockData,
  concat,
  clipPackets,
  clipPicture,
  ebmlHeader,
  el,
  elString,
  elUint,
  memorySource,
} from './mediaDemux.test.data'

// vitest runs from the repo root; the app loads the same file through loadSoftDecoderWasm().
const wasm = new WebAssembly.Module(
  readFileSync('src/lib/media/decode/softdec.wasm')
)
const config = {
  codec: 'mpeg4',
  width: CLIP_WIDTH,
  height: CLIP_HEIGHT,
  extradata: new Uint8Array(0),
  bitCount: 0,
} as const

/** Mean absolute difference of a decoded frame from the clip's picture at t. */
function error(frame: SoftFrame, t: number): number {
  const got = new Uint8Array(frame.data)
  const want = clipPicture(t)
  let sum = 0
  for (let i = 0; i < want.length; i++) sum += Math.abs(got[i] - want[i])
  return sum / want.length
}

function expectClip(frames: SoftFrame[], from = 0): void {
  expect(frames.map(f => f.timeUs)).toEqual(
    Array.from({ length: 12 - from }, (_, i) => (from + i) * CLIP_FRAME_US)
  )
  for (const f of frames) {
    const t = f.timeUs / CLIP_FRAME_US
    expect([f.width, f.height, f.data.byteLength]).toEqual([
      CLIP_WIDTH,
      CLIP_HEIGHT,
      frameSize('I420', CLIP_WIDTH, CLIP_HEIGHT),
    ])
    expect(error(f, t)).toBeLessThan(0.5)
    // The neighbor's picture is far off, so a frame shown at the wrong time would fail.
    expect(error(f, t === 0 ? 1 : t - 1)).toBeGreaterThan(5)
  }
}

describe('SoftDecoder, MPEG-4 Part 2', () => {
  it('decodes packets in decode order to pictures in display order, each with its own time', async () => {
    const decoder = await SoftDecoder.open(wasm, config)
    const frames: SoftFrame[] = []
    for (const p of clipPackets)
      frames.push(...decoder.decode(p.bytes, p.frame * CLIP_FRAME_US))
    expect(decoder.reorderDelay).toBeGreaterThan(0)
    frames.push(...decoder.flush())
    expectClip(frames)
    decoder.close()
  })

  it('decodes again after a flush, and from a later keyframe after a reset', async () => {
    const decoder = await SoftDecoder.open(wasm, config)
    for (const p of clipPackets)
      decoder.decode(p.bytes, p.frame * CLIP_FRAME_US)
    expect(decoder.flush().length).toBeGreaterThan(0)
    const again: SoftFrame[] = []
    for (const p of clipPackets)
      again.push(...decoder.decode(p.bytes, p.frame * CLIP_FRAME_US))
    again.push(...decoder.flush())
    expectClip(again)

    // Seek: drop state mid-stream and start at the keyframe of frame 6.
    for (const p of clipPackets.slice(0, 3))
      decoder.decode(p.bytes, p.frame * CLIP_FRAME_US)
    decoder.reset()
    const start = clipPackets.findIndex(p => p.key && p.frame === 6)
    const seeked: SoftFrame[] = []
    for (const p of clipPackets.slice(start))
      seeked.push(...decoder.decode(p.bytes, p.frame * CLIP_FRAME_US))
    seeked.push(...decoder.flush())
    // B-frames 4 and 5 follow the keyframe but need frame 3, which was never decoded: they are skipped.
    expectClip(
      seeked.filter(f => f.timeUs >= 6 * CLIP_FRAME_US),
      6
    )
  })

  it('lays out planes as VideoFrame takes them, I420 chroma rounded up', () => {
    expect(frameLayout('I420', 5, 3)).toEqual([
      { offset: 0, stride: 5 },
      { offset: 15, stride: 3 },
      { offset: 21, stride: 3 },
    ])
    expect(frameSize('I420', 5, 3)).toBe(27)
    expect(frameLayout('I444', 5, 3)).toEqual([
      { offset: 0, stride: 5 },
      { offset: 15, stride: 5 },
      { offset: 30, stride: 5 },
    ])
    expect(frameSize('I444', 5, 3)).toBe(45)
    expect(frameLayout('BGRX', 5, 3)).toEqual([{ offset: 0, stride: 20 }])
    expect(frameSize('BGRX', 5, 3)).toBe(60)
  })

  it('refuses use after close', async () => {
    const decoder = await SoftDecoder.open(wasm, config)
    decoder.close()
    expect(() => decoder.decode(clipPackets[0].bytes, 0)).toThrow(/closed/)
  })

  it('decodes the clip from a VFW Matroska file through the frame table', async () => {
    const bytes = concat(
      ebmlHeader(),
      el(MKV.SEGMENT, [
        el(MKV.TRACKS, [
          el(MKV.TRACK_ENTRY, [
            elUint(MKV.TRACK_NUMBER, 1),
            elUint(MKV.TRACK_TYPE, 1),
            elString(MKV.CODEC_ID, 'V_MS/VFW/FOURCC'),
            el(MKV.CODEC_PRIVATE, bitmapInfo(CLIP_WIDTH, CLIP_HEIGHT, 'XVID')),
          ]),
        ]),
        el(MKV.CLUSTER, [
          elUint(MKV.TIMESTAMP, 0),
          ...clipPackets.map(p =>
            el(
              MKV.SIMPLE_BLOCK,
              blockData(1, p.frame * 40, p.key ? 0x80 : 0, p.bytes)
            )
          ),
        ]),
      ])
    )
    const source = memorySource(bytes)
    const { track, frames } = await readMatroska(source)
    expect(softCodecOf(track)).toBe('mpeg4')
    const decoder = await SoftDecoder.open(wasm, {
      codec: 'mpeg4',
      width: track.width,
      height: track.height,
      extradata: track.extradata,
      bitCount: track.bitCount,
    })
    const out: SoftFrame[] = []
    for (let i = 0; i < frames.count; i++) {
      out.push(
        ...decoder.decode(
          await source.read(frames.offset[i], frames.size[i]),
          frames.timeUs[i]
        )
      )
    }
    out.push(...decoder.flush())
    expectClip(out)
  })
})

// A real BeGaze screen recording, local only: MPEG4_SAMPLE=/path/to/file.mkv.
// Counts, times and a checksum; pixels are never looked at.
const sample = process.env.MPEG4_SAMPLE
describe.skipIf(!sample)('SoftDecoder on a local MPEG-4 recording', () => {
  it('decodes every frame in time order', { timeout: 120_000 }, async () => {
    const { blobRangeSource } = await import('$lib/media/demux/types')
    const { openAsBlob } = await import('node:fs')
    const source = blobRangeSource(await openAsBlob(sample ?? ''))
    const t0 = performance.now()
    const { track, frames } = await readMatroska(source)
    const t1 = performance.now()
    const decoder = await SoftDecoder.open(wasm, {
      codec: 'mpeg4',
      width: track.width,
      height: track.height,
      extradata: track.extradata,
      bitCount: track.bitCount,
    })
    const times: number[] = []
    let checksum = 0
    let small = 0
    const packets: Uint8Array[] = []
    for (let i = 0; i < frames.count; i++)
      packets.push(await source.read(frames.offset[i], frames.size[i]))
    const t2 = performance.now()
    for (let i = 0; i < frames.count; i++) {
      if (packets[i].length <= 8) small++
      for (const f of decoder.decode(packets[i], frames.timeUs[i])) {
        times.push(f.timeUs)
        const y = new Uint8Array(f.data)
        for (let p = 0; p < y.length; p += 9973)
          checksum = (checksum * 31 + y[p]) % 1_000_003
      }
    }
    for (const f of decoder.flush()) times.push(f.timeUs)
    const t3 = performance.now()
    const keys = frames.flags.reduce((n, f) => n + (f & 1), 0)
    console.log(
      JSON.stringify({
        codec: track.codecId,
        fourcc: track.fourcc,
        size: `${track.width}x${track.height}`,
        extradata: track.extradata.length,
        frameDurationUs: track.frameDurationUs,
        blocks: frames.count,
        keys,
        small,
        decoded: times.length,
        delay: decoder.reorderDelay,
        firstTimes: times.slice(0, 3),
        lastTime: times.at(-1),
        demuxMs: Math.round(t1 - t0),
        readsMs: Math.round(t2 - t1),
        decodeMs: Math.round(t3 - t2),
        fps: Math.round(times.length / ((t3 - t2) / 1000)),
        checksum,
      })
    )
    expect(times.every((t, i) => i === 0 || t > times[i - 1])).toBe(true)
    expect(times.length).toBeGreaterThan(0)
  })
})
