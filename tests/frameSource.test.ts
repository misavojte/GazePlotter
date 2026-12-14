import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { probeVideo } from '$lib/media/demux/probe'
import type { SoftFrame } from '$lib/media/decode/softDecoder'
import { softPictureDecoder } from '$lib/media/source/decoders'
import { FrameDecoder, type PictureDecoder } from '$lib/media/source/decodeSession'
import { slotAt, timelineOf } from '$lib/media/source/timeline'
import type { FromWorker, ToWorker } from '$lib/media/source/protocol'
import {
  CLIP_FRAME_US,
  CLIP_HEIGHT,
  CLIP_WIDTH,
  MKV,
  bitmapInfo,
  blockData,
  chunk,
  clipPackets,
  clipPicture,
  concat,
  ebmlHeader,
  el,
  elString,
  elUint,
  list,
  memorySource,
  riff,
  streamHeader,
  u32,
} from './mediaDemux.test.data'

const wasm = new WebAssembly.Module(readFileSync('src/lib/media/decode/softdec.wasm'))
const ascii = (s: string): Uint8Array => new TextEncoder().encode(s)

/** The clip in Matroska: block times are presentation times. */
function clipMkv(): Uint8Array {
  return concat(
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
        ...clipPackets.map(p => el(MKV.SIMPLE_BLOCK, blockData(1, p.frame * 40, p.key ? 0x80 : 0, p.bytes))),
      ]),
    ])
  )
}

/** The clip in AVI: chunks in decode order, each a display slot; `repeatAt` puts a zero-size chunk (the frame before stays) at that chunk index. */
function clipAvi(repeatAt: number | null = null): Uint8Array {
  const packets = clipPackets.map(p => ({ key: p.key, bytes: p.bytes }))
  if (repeatAt !== null) packets.splice(repeatAt, 0, { key: false, bytes: new Uint8Array(0) })
  const hdrl = list(
    'hdrl',
    chunk('avih', u32(CLIP_FRAME_US, 0, 0, 0, packets.length, 0, 1, 0, CLIP_WIDTH, CLIP_HEIGHT)),
    list('strl', chunk('strh', streamHeader('vids', 'xvid', 1, 25, 0, packets.length)), chunk('strf', bitmapInfo(CLIP_WIDTH, CLIP_HEIGHT, 'XVID')))
  )
  const movi = list('movi', ...packets.map(p => chunk('00dc', p.bytes)))
  const entries: Uint8Array[] = []
  let at = 4
  for (const p of packets) {
    entries.push(concat(ascii('00dc'), u32(p.key ? 0x10 : 0, at, p.bytes.length)))
    at += 8 + p.bytes.length + (p.bytes.length & 1)
  }
  return riff('AVI ', hdrl, movi, chunk('idx1', concat(...entries)))
}

/** Mean absolute difference of a decoded picture from the clip's picture at frame t. */
function error(data: Uint8Array, t: number): number {
  const want = clipPicture(t)
  let sum = 0
  for (let i = 0; i < want.length; i++) sum += Math.abs(data[i] - want[i])
  return sum / want.length
}

/** A decoder for the bytes, counting resets and packets fed. */
async function open(bytes: Uint8Array) {
  const probed = await probeVideo(memorySource(bytes))
  const timeline = timelineOf(probed)
  const inner = await softPictureDecoder(wasm, probed.track, 'mpeg4')
  const counts = { resets: 0, packets: 0 }
  const counting: PictureDecoder<SoftFrame> = {
    ...inner,
    decode: (packet, timeUs, key) => {
      counts.packets++
      return inner.decode(packet, timeUs, key)
    },
    reset: () => {
      counts.resets++
      inner.reset()
    },
  }
  const decoder = new FrameDecoder(probed, timeline, memorySource(bytes), counting)
  /** Decodes slots, returning each delivered slot with which clip frame its picture is. */
  const decode = async (slots: number[]): Promise<[number, number][]> => {
    const got: [number, number][] = []
    await decoder.decode(slots, async (slot, image) => {
      const data = new Uint8Array(image.data)
      const frame = Array.from({ length: 12 }, (_, t) => t).find(t => error(data, t) < 0.5) ?? -1
      got.push([slot, frame])
    })
    return got
  }
  return { probed, timeline, decode, counts }
}

const ALL = Array.from({ length: 12 }, (_, i) => i)
const SHOWN = ALL.map(i => [i, i])

describe('frame source decoding (wasm MPEG-4, synthetic B-frame clip)', () => {
  for (const [name, bytes] of [
    ['Matroska', clipMkv()],
    ['AVI', clipAvi()],
  ] as const) {
    it(`${name}: the frame table gives the timeline; every slot shows its own picture`, async () => {
      const { probed, timeline, decode } = await open(bytes)
      expect(probed.container).toBe(name === 'AVI' ? 'avi' : 'matroska')
      expect(Array.from(timeline.timeUs)).toEqual(ALL.map(i => i * CLIP_FRAME_US))
      expect(timeline.frameUs).toBe(CLIP_FRAME_US)
      expect(timeline.durationUs).toBe(12 * CLIP_FRAME_US)
      expect(slotAt(timeline, 5.5 * CLIP_FRAME_US)).toBe(5)
      expect(slotAt(timeline, -1)).toBe(0)
      expect(await decode(ALL)).toEqual(SHOWN)
    })

    it(`${name}: random access is exact, the B-pictures before a keyframe included, seeking back and forth`, async () => {
      const { decode } = await open(bytes)
      for (const s of [7, 4, 5, 11, 0, 3, 10, 6, 1, 9, 2, 8]) expect(await decode([s])).toEqual([[s, s]])
    })

    it(`${name}: the next frames continue from the decoder's place, without a seek`, async () => {
      const { decode, counts } = await open(bytes)
      expect(await decode([2])).toEqual([[2, 2]])
      const resets = counts.resets
      const packets = counts.packets
      for (const s of [3, 4, 5, 6, 7]) expect(await decode([s])).toEqual([[s, s]])
      expect(counts.resets).toBe(resets)
      // Each frame costs about one packet: nothing is decoded twice.
      expect(counts.packets - packets).toBeLessThanOrEqual(6)
    })
  }

  it('AVI: a zero-size chunk repeats the frame before it, and the clip goes on after it', async () => {
    // Chunk 4 is the keyframe of frame 6; the repeat before it takes slot 4, so every later picture is one slot later.
    const { timeline, decode } = await open(clipAvi(4))
    expect(timeline.timeUs.length).toBe(13)
    expect(Array.from(timeline.shows)).toEqual([0, 1, 2, 3, 3, 5, 6, 7, 8, 9, 10, 11, 12])
    const got = await decode([0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12])
    expect(got).toEqual([0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12].map(s => [s, s < 4 ? s : s - 1]))
  })
})

/** Stands in for the media worker: opens every file as a video of `size` px square, answering each decode with frames. */
class FakeWorker {
  static size = 4096
  static instances: FakeWorker[] = []
  onmessage: ((event: MessageEvent<FromWorker>) => void) | null = null
  jobs: number[][] = []
  closed: number[] = []
  constructor() {
    FakeWorker.instances.push(this)
  }
  postMessage(m: ToWorker): void {
    if (m.type === 'close') this.closed.push(m.id)
    if (m.type === 'open') {
      const n = 100
      const timeUs = Float64Array.from({ length: n }, (_, i) => i * CLIP_FRAME_US)
      const shows = Uint32Array.from({ length: n }, (_, i) => i)
      const size = FakeWorker.size
      this.reply({ type: 'opened', id: m.id, info: { width: size, height: size, timeUs, shows, frameUs: CLIP_FRAME_US, durationUs: n * CLIP_FRAME_US, frames: { startUs: Float64Array.of(0), stepUs: Float64Array.of(CLIP_FRAME_US), count: Uint32Array.of(n) }, codec: 'test' } })
    } else if (m.type === 'decode') this.jobs.push(m.slots)
  }
  /** Answers the oldest decode job. */
  finish(id: number): void {
    const slots = this.jobs.shift() ?? []
    for (const slot of slots) this.reply({ type: 'frame', id, slot, bitmap: new FakeBitmap(FakeWorker.size) })
    this.reply({ type: 'done', id, error: null })
  }
  reply(m: FromWorker): void {
    this.onmessage?.(new MessageEvent('message', { data: m }))
  }
}

class FakeBitmap implements ImageBitmap {
  closed = false
  constructor(readonly width: number, readonly height = width) {}
  close(): void {
    this.closed = true
  }
}

describe('FrameSource (main thread, fake worker)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('serves frames by time, keeps them within 256 MB for all videos, and drops the oldest asks of a scrub', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const { FrameSource } = await import('$lib/media/source/frameSource.svelte')
    const source = FrameSource.of(new Blob([new Uint8Array(1)]))
    expect(FrameSource.of(new Blob([]))).not.toBe(source)
    const info = await source.opened
    expect(info.width).toBe(4096)
    const worker = FakeWorker.instances[0]

    // 64 MB frames: the budget holds four.
    const frames: Promise<ImageBitmap>[] = []
    for (let i = 0; i < 6; i++) {
      frames.push(source.frameAt(i * CLIP_FRAME_US + 1))
      await Promise.resolve()
      await Promise.resolve()
      worker.finish(source.id)
    }
    const bitmaps = await Promise.all(frames)
    expect(bitmaps.map(b => b instanceof FakeBitmap && b.closed)).toEqual([true, true, false, false, false, false])
    expect(source.peek(5 * CLIP_FRAME_US)).toBe(bitmaps[5])
    expect(source.peek(0)).toBeNull()
    worker.finish(source.id)
    expect(source.peek(0)).not.toBeNull()

    // A scrub: asks while a job runs; past eight waiting, the oldest fail.
    const asks = Array.from({ length: 12 }, (_, i) => source.frameAt((20 + i) * CLIP_FRAME_US).then(
      () => 'shown',
      (e: Error) => e.name
    ))
    await Promise.resolve()
    await Promise.resolve()
    while (worker.jobs.length > 0) worker.finish(source.id)
    expect(await Promise.all(asks)).toEqual(['shown', ...Array(4).fill('FrameDropped'), ...Array(7).fill('shown')])

    // Ahead: playing from frame 40, the frames after it decode while the worker is idle.
    source.ahead(40 * CLIP_FRAME_US, 1)
    expect(worker.jobs.at(-1)?.[0]).toBe(40)
    source.close()
    expect(source.peek(0)).toBeNull()
  })

  it('closes a one-time read again, unless a view holds the source', async () => {
    vi.stubGlobal('Worker', FakeWorker)
    const { FrameSource } = await import('$lib/media/source/frameSource.svelte')
    const blob = new Blob([new Uint8Array(1)])
    const read = await FrameSource.read(blob, async s => ((await s.opened).width === 4096 ? s : null))
    const worker = FakeWorker.instances[0]
    expect(read && worker.closed.includes(read.id)).toBe(true)
    // A view holds it: a read shares it and leaves it open, and so does a view taking it during a read.
    const held = FrameSource.of(blob)
    expect(held).not.toBe(read)
    await FrameSource.read(blob, s => (expect(s).toBe(held), s.opened))
    const other = new Blob([new Uint8Array(2)])
    await FrameSource.read(other, s => (expect(FrameSource.of(other)).toBe(s), s.opened))
    expect(worker.closed.filter(id => id === held.id || id === FrameSource.of(other).id)).toEqual([])
    held.close()
  })
})

// A real screen recording, local only: FRAME_SOURCE_SAMPLE=/path/to/file. Counts and checksums; pixels are never looked at.
const sample = process.env.FRAME_SOURCE_SAMPLE
describe.skipIf(!sample)('frame source on a local recording', () => {
  it('serves the same picture for a slot by random access as by playing through', { timeout: 300_000 }, async () => {
    const { blobRangeSource, softCodecOf } = await import('$lib/media/demux/types')
    const { openAsBlob } = await import('node:fs')
    const read = blobRangeSource(await openAsBlob(sample ?? ''))
    const probed = await probeVideo(read)
    const timeline = timelineOf(probed)
    const sum = (image: SoftFrame) => {
      const y = new Uint8Array(image.data)
      let s = 0
      for (let p = 0; p < y.length; p += 997) s = (s * 31 + y[p]) % 1_000_003
      return s
    }
    const codec = softCodecOf(probed.track)
    if (codec === null) throw new Error(`no software decoder for ${probed.track.fourcc ?? probed.track.codecId}`)
    const open = async () => new FrameDecoder(probed, timeline, read, await softPictureDecoder(wasm, probed.track, codec))
    const n = timeline.timeUs.length
    const through = new Map<number, number>()
    const playing = await open()
    await playing.decode(Array.from({ length: n }, (_, i) => i).filter(i => timeline.shows[i] === i), async (slot, image) => {
      through.set(slot, sum(image))
    })
    const picks = Array.from({ length: 40 }, (_, i) => timeline.shows[Math.floor(((i * 7919) % 1000) / 1000 * n)])
    const seeking = await open()
    let same = 0
    for (const s of picks)
      await seeking.decode([s], async (slot, image) => {
        if (slot === s && through.get(s) === sum(image)) same++
      })
    console.log(JSON.stringify({ container: probed.container, slots: n, keys: timeline.keys.length, delivered: through.size, frameUs: timeline.frameUs, durationUs: timeline.durationUs, picks: picks.length, same }))
    expect(through.size).toBe(new Set(timeline.shows).size)
    expect(same).toBe(picks.length)
  })
})
