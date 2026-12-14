// The app's software video decoder, for codecs browsers lack: MPEG-4 Part 2
// (Xvid, DivX) and the TechSmith screen codecs (tscc, tscc2) in WebAssembly.
// The module (softdec.wasm: libavcodec's decoders under LGPL-2.1 and zlib,
// built by scripts/soft-decoder/build.sh) is standalone: this file
// instantiates it directly, with stubs for its few WASI imports. Runs in a
// Web Worker, on the main thread and in Node.
import softDecoderUrl from './softdec.wasm?url'
import { SOFT_CODECS, type SoftCodec } from '../demux/types'

/** Plane layouts of a decoded picture: I420 (MPEG-4), I444 (tscc2), or BGRX (tscc, every bit depth, palettes resolved). Order as softdec.c's dec_format. */
const SOFT_FRAME_FORMATS = ['I420', 'I444', 'BGRX'] as const
export type SoftFrameFormat = (typeof SOFT_FRAME_FORMATS)[number]

/** One decoded picture, planes copied out of the decoder so it can be transferred between threads. */
export interface SoftFrame {
  /** Presentation time: the time passed with the packet that held this picture. */
  timeUs: number
  width: number
  height: number
  format: SoftFrameFormat
  /** The planes as frameLayout() places them, rows top to bottom and packed without padding. */
  data: ArrayBuffer
}

export interface SoftDecoderConfig {
  codec: SoftCodec
  width: number
  height: number
  /** Codec setup bytes (VideoTrack.extradata); may be empty when the stream carries its own headers. */
  extradata: Uint8Array
  /** Bits per pixel from the BITMAPINFOHEADER (VideoTrack.bitCount); tscc needs it, 0 when the container gives none. */
  bitCount: number
}

/** Offsets and strides of a picture's planes, as VideoFrame's `layout` takes them: I420 chroma halved and rounded up, I444 full size, BGRX one plane of 4 bytes a pixel. */
export function frameLayout(format: SoftFrameFormat, width: number, height: number): PlaneLayout[] {
  if (format === 'BGRX') return [{ offset: 0, stride: width * 4 }]
  const cw = format === 'I420' ? (width + 1) >> 1 : width
  const ch = format === 'I420' ? (height + 1) >> 1 : height
  const y = width * height
  return [
    { offset: 0, stride: width },
    { offset: y, stride: cw },
    { offset: y + cw * ch, stride: cw },
  ]
}

/** Rows of each plane of frameLayout(). */
function planeRows(format: SoftFrameFormat, height: number): number[] {
  if (format === 'BGRX') return [height]
  const ch = format === 'I420' ? (height + 1) >> 1 : height
  return [height, ch, ch]
}

/** Byte length of a SoftFrame's data. */
export function frameSize(format: SoftFrameFormat, width: number, height: number): number {
  const layout = frameLayout(format, width, height)
  const rows = planeRows(format, height)
  const last = layout.length - 1
  return layout[last].offset + layout[last].stride * rows[last]
}

/** A WebCodecs VideoFrame over a copy of the frame's planes; the frame stays usable. */
export function toVideoFrame(frame: SoftFrame): VideoFrame {
  return new VideoFrame(frame.data, {
    format: frame.format,
    codedWidth: frame.width,
    codedHeight: frame.height,
    timestamp: Math.round(frame.timeUs),
    layout: frameLayout(frame.format, frame.width, frame.height),
  })
}

/** MPEG-4 Part 2 picture kinds (vop_coding_type). */
export const VOP_B = 2

/** The coding type of the first MPEG-4 Part 2 picture (VOP) in a packet: 0 I, 1 P, 2 B, 3 S; -1 when the packet holds none. */
export function vopCodingType(packet: Uint8Array): number {
  for (let i = 0; i + 4 < packet.length; i++)
    if (packet[i] === 0 && packet[i + 1] === 0 && packet[i + 2] === 1 && packet[i + 3] === 0xb6) return packet[i + 4] >> 6
  return -1
}

let compiled: Promise<WebAssembly.Module> | null = null

/** The bundled decoder module, fetched and compiled once per thread. */
export function loadSoftDecoderWasm(): Promise<WebAssembly.Module> {
  compiled ??= WebAssembly.compileStreaming(fetch(softDecoderUrl))
  return compiled
}

/** A libavcodec error, with its negative code. */
export class SoftDecodeError extends Error {
  override name = 'SoftDecodeError'
  constructor(
    readonly step: string,
    readonly code: number
  ) {
    super(`Video decoder: ${step} failed (${code})`)
  }
}

type WasmFn = (...args: number[]) => number

interface Exports {
  memory: WebAssembly.Memory
  initialize: WasmFn
  open: WasmFn
  alloc: WasmFn
  free: WasmFn
  send: WasmFn
  receive: WasmFn
  width: WasmFn
  height: WasmFn
  format: WasmFn
  time: WasmFn
  plane: WasmFn
  stride: WasmFn
  delay: WasmFn
  reset: WasmFn
}

function isWasmFn(value: unknown): value is WasmFn {
  return typeof value === 'function'
}

function exportedFn(exports: WebAssembly.Exports, name: string): WasmFn {
  const fn = exports[name]
  if (!isWasmFn(fn)) throw new Error(`softdec.wasm does not export ${name}`)
  return fn
}

/** dec_send: the decoder must hand out frames before it takes the packet. */
const SEND_AGAIN = 1
/** WASI errno for calls the module never needs (files, seeking). */
const WASI_ENOSYS = 52

async function instantiate(module: WebAssembly.Module): Promise<Exports> {
  let memory: WebAssembly.Memory | null = null
  const view = (): DataView => {
    if (!memory) throw new Error('softdec.wasm called out before it started')
    return new DataView(memory.buffer)
  }
  const imports: WebAssembly.Imports = {
    env: { emscripten_notify_memory_growth: () => {} },
    wasi_snapshot_preview1: {
      // av_log is silenced in dec_open; anything still written is dropped, reported as written.
      fd_write: (_fd: number, iovs: number, count: number, written: number) => {
        const v = view()
        let n = 0
        for (let i = 0; i < count; i++) n += v.getUint32(iovs + i * 8 + 4, true)
        v.setUint32(written, n, true)
        return 0
      },
      fd_read: () => WASI_ENOSYS,
      fd_close: () => WASI_ENOSYS,
      fd_seek: () => WASI_ENOSYS,
      fd_fdstat_get: () => WASI_ENOSYS,
      clock_time_get: (_id: number, _precision: bigint, out: number) => {
        view().setBigUint64(
          out,
          BigInt(Math.round(performance.now() * 1e6)),
          true
        )
        return 0
      },
      environ_sizes_get: (count: number, size: number) => {
        view().setUint32(count, 0, true)
        view().setUint32(size, 0, true)
        return 0
      },
      environ_get: () => 0,
    },
  }
  const instance = await WebAssembly.instantiate(module, imports)
  const e = instance.exports
  if (!(e.memory instanceof WebAssembly.Memory))
    throw new Error('softdec.wasm does not export its memory')
  memory = e.memory
  const exports: Exports = {
    memory,
    initialize: exportedFn(e, '_initialize'),
    open: exportedFn(e, 'dec_open'),
    alloc: exportedFn(e, 'dec_alloc'),
    free: exportedFn(e, 'dec_free'),
    send: exportedFn(e, 'dec_send'),
    receive: exportedFn(e, 'dec_receive'),
    width: exportedFn(e, 'dec_width'),
    height: exportedFn(e, 'dec_height'),
    format: exportedFn(e, 'dec_format'),
    time: exportedFn(e, 'dec_time'),
    plane: exportedFn(e, 'dec_plane'),
    stride: exportedFn(e, 'dec_stride'),
    delay: exportedFn(e, 'dec_delay'),
    reset: exportedFn(e, 'dec_reset'),
  }
  exports.initialize()
  return exports
}

/**
 * One video's decoder: feed packets in decode order from a keyframe, get
 * pictures in display order. Each decoder is its own wasm instance, so
 * decoders never share state and close() returns all their memory.
 */
export class SoftDecoder {
  private input = 0
  private inputCapacity = 0
  private closed = false

  private constructor(private readonly wasm: Exports) {}

  /** Opens a decoder on a compiled module (loadSoftDecoderWasm() in the app, the file's bytes compiled in Node). */
  static async open(
    module: WebAssembly.Module,
    config: SoftDecoderConfig
  ): Promise<SoftDecoder> {
    const wasm = await instantiate(module)
    const decoder = new SoftDecoder(wasm)
    const extra = decoder.packetBuffer(config.extradata.length)
    new Uint8Array(wasm.memory.buffer).set(config.extradata, extra)
    const r = wasm.open(
      SOFT_CODECS.indexOf(config.codec),
      extra,
      config.extradata.length,
      config.width,
      config.height,
      config.bitCount
    )
    if (r < 0) throw new SoftDecodeError('open', r)
    return decoder
  }

  /** Pictures the decoder holds back to put B-frames in display order; known once it has seen the stream's headers. */
  get reorderDelay(): number {
    return this.wasm.delay()
  }

  /** Decodes one packet (a frame's bytes from the container) and returns the pictures it completed, often none or one. */
  decode(packet: Uint8Array, timeUs: number): SoftFrame[] {
    this.checkOpen()
    if (packet.length === 0) return []
    const at = this.packetBuffer(packet.length)
    new Uint8Array(this.wasm.memory.buffer).set(packet, at)
    const frames: SoftFrame[] = []
    for (;;) {
      const r = this.wasm.send(at, packet.length, Math.round(timeUs))
      if (r < 0) throw new SoftDecodeError('decoding a packet', r)
      this.drain(frames)
      if (r !== SEND_AGAIN) return frames
    }
  }

  /** Hands out the pictures still held back at the end of the stream, then resets for new input. */
  flush(): SoftFrame[] {
    this.checkOpen()
    const frames: SoftFrame[] = []
    const r = this.wasm.send(0, 0, 0)
    if (r < 0) throw new SoftDecodeError('flushing', r)
    this.drain(frames)
    this.wasm.reset()
    return frames
  }

  /** Drops held pictures for a seek; the next packet must be a keyframe. */
  reset(): void {
    this.checkOpen()
    this.wasm.reset()
  }

  /** Releases the instance; the decoder cannot be used afterwards. */
  close(): void {
    this.closed = true
  }

  private checkOpen(): void {
    if (this.closed) throw new Error('Video decoder is closed')
  }

  private packetBuffer(size: number): number {
    if (size > this.inputCapacity) {
      if (this.input) this.wasm.free(this.input)
      this.inputCapacity = Math.max(size, this.inputCapacity * 2, 64 * 1024)
      this.input = this.wasm.alloc(this.inputCapacity)
      if (!this.input)
        throw new SoftDecodeError('allocating a packet buffer', -12)
    }
    return this.input
  }

  private drain(out: SoftFrame[]): void {
    for (;;) {
      const r = this.wasm.receive()
      if (r < 0) throw new SoftDecodeError('receiving a frame', r)
      if (r === 0) return
      out.push(this.copyFrame())
    }
  }

  private copyFrame(): SoftFrame {
    const w = this.wasm
    const format = SOFT_FRAME_FORMATS[w.format()]
    if (format === undefined)
      throw new SoftDecodeError(`picture layout ${w.format()} is unknown`, -1)
    const width = w.width()
    const height = w.height()
    const data = new Uint8Array(frameSize(format, width, height))
    const heap = new Uint8Array(w.memory.buffer)
    const layout = frameLayout(format, width, height)
    const planes = planeRows(format, height)
    for (let i = 0; i < layout.length; i++) {
      const rowBytes = layout[i].stride
      const rows = planes[i]
      const src = w.plane(i)
      const stride = w.stride(i)
      let dst = layout[i].offset
      if (stride === rowBytes) {
        data.set(heap.subarray(src, src + rowBytes * rows), dst)
        continue
      }
      for (let r = 0; r < rows; r++, dst += rowBytes) {
        const from = src + r * stride
        data.set(heap.subarray(from, from + rowBytes), dst)
      }
    }
    return { timeUs: w.time(), width, height, format, data: data.buffer }
  }
}
