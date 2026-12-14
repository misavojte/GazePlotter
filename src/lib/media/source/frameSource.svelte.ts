// The one way GazePlotter shows a video: its frames, decoded in the media
// worker, as ImageBitmaps. The caller's clock leads; the source only serves
// the frame shown at a time. Frames of every video share one byte budget.
import MediaWorker from './media.worker?worker'
import { slotAt } from './timeline'
import type { FromWorker, ToWorker, VideoInfo } from './protocol'

/** Decoded frames kept, all videos together (PLAN slice 11). */
const BUDGET_BYTES = 256 * 1024 * 1024
/** Frames asked for and not yet decoded, per video: a scrub drops the oldest asks. */
const MAX_WANTED = 8
/** Decoded ahead of the playhead while playing, in seconds of video at 1x. */
const AHEAD_S = 0.5
/** The share of the budget one video may fill ahead. */
const AHEAD_SHARE = 4
/** Slots in one decode job, so a new ask waits at most this many frames. */
const JOB_SLOTS = 6

/** An ask for a frame the source gave up: a newer one replaced it, or the video was closed. */
export class FrameDropped extends Error {
  override name = 'FrameDropped'
}

interface Settle {
  resolve: (info: VideoInfo) => void
  reject: (error: Error) => void
}

interface Waiter {
  resolve: (bitmap: ImageBitmap) => void
  reject: (error: Error) => void
}

let worker: Worker | null = null
let nextId = 1
const open = new Map<number, FrameSource>()
const ofBlob = new WeakMap<Blob, FrameSource>()
// A source collected with its Blob frees its worker side.
const finalizer = typeof FinalizationRegistry === 'function' ? new FinalizationRegistry<number>(id => send({ type: 'close', id })) : null

function send(message: ToWorker): void {
  worker?.postMessage(message)
}

function channel(): Worker | null {
  if (worker || typeof Worker !== 'function') return worker
  worker = new MediaWorker()
  worker.onmessage = (event: MessageEvent<FromWorker>) => open.get(event.data.id)?.receive(event.data)
  return worker
}

/** Every video's decoded frames, least recently used first. */
const cache = {
  entries: new Map<string, { source: FrameSource; slot: number; bytes: number }>(),
  bytes: 0,
  touch(source: FrameSource, slot: number): void {
    const key = `${source.id} ${slot}`
    const entry = this.entries.get(key)
    if (!entry) return
    this.entries.delete(key)
    this.entries.set(key, entry)
  },
  add(source: FrameSource, slot: number, bitmap: ImageBitmap): void {
    const bytes = bitmap.width * bitmap.height * 4
    this.entries.set(`${source.id} ${slot}`, { source, slot, bytes })
    this.bytes += bytes
    for (const [key, entry] of this.entries) {
      if (this.bytes <= BUDGET_BYTES || (entry.source === source && entry.slot === slot)) break
      this.entries.delete(key)
      this.bytes -= entry.bytes
      entry.source.evict(entry.slot)
    }
  },
  remove(source: FrameSource, slot: number): void {
    const key = `${source.id} ${slot}`
    const entry = this.entries.get(key)
    if (!entry) return
    this.entries.delete(key)
    this.bytes -= entry.bytes
  },
}

/**
 * A video's frames. `info` (size, frame times, length) arrives once the
 * worker has read the file's headers and frame index; `error` says why it
 * cannot be shown. `version` bumps on each decoded frame: read it to repaint.
 */
export class FrameSource {
  readonly id = nextId++
  info = $state.raw<VideoInfo | null>(null)
  error = $state<string | null>(null)
  version = $state(0)
  /** Settles with `info`, or fails with the refusal in words. */
  readonly opened: Promise<VideoInfo>
  #settle: Settle
  readonly #blob: Blob
  #frames = new Map<number, ImageBitmap>()
  /** Slots asked for and not decoded, oldest first. */
  #wanted = new Map<number, Waiter[]>()
  /** The slots of the job the worker runs; null when idle. */
  #job: Set<number> | null = null
  #ahead: { from: number; count: number } | null = null
  #closed = false
  /** A view holds it (`of`): a one-time read (`read`) then leaves it open. */
  #held = false

  /** The source of a file's bytes, one per Blob, opened on the first ask and held open for the views that show it. */
  static of(blob: Blob): FrameSource {
    const source = FrameSource.#live(blob)
    source.#held = true
    return source
  }

  /**
   * A one-time read of a file's frames (its timing, a still): the source
   * the views share when one is open, else one closed again once `use`
   * settles, unless a view took it meanwhile. So reading many files never
   * leaves their decoders open in the worker.
   */
  static async read<T>(blob: Blob, use: (source: FrameSource) => Promise<T>): Promise<T> {
    const source = FrameSource.#live(blob)
    try {
      return await use(source)
    } finally {
      if (!source.#held) source.close()
    }
  }

  static #live(blob: Blob): FrameSource {
    const known = ofBlob.get(blob)
    if (known && !known.#closed) return known
    const source = new FrameSource(blob)
    ofBlob.set(blob, source)
    return source
  }

  private constructor(blob: Blob) {
    this.#blob = blob
    const settle: Settle = { resolve: () => {}, reject: () => {} }
    this.opened = new Promise<VideoInfo>((resolve, reject) => Object.assign(settle, { resolve, reject }))
    this.#settle = settle
    // A refusal is read from `error`; the promise is for those who wait.
    this.opened.catch(() => {})
    const w = channel()
    if (!w) {
      this.#refuse('Video frames are decoded only in a browser')
      return
    }
    open.set(this.id, this)
    finalizer?.register(this, this.id)
    send({ type: 'open', id: this.id, blob })
  }

  /** The slot whose picture shows at `us` (µs from the first frame). */
  #slot(us: number): number {
    const info = this.info
    return info ? info.shows[slotAt(info, us)] : 0
  }

  /** The frame shown at `us`, µs from the first frame: before it the first, after the end the last. */
  frameAt(us: number): Promise<ImageBitmap> {
    return this.opened.then(() => {
      const slot = this.#slot(us)
      const frame = this.#frames.get(slot)
      if (frame) {
        cache.touch(this, slot)
        return frame
      }
      return new Promise<ImageBitmap>((resolve, reject) => this.#want(slot, { resolve, reject }))
    })
  }

  /** The frame shown at `us` when it is decoded, else null; asks for it either way, and `version` bumps when it lands. */
  peek(us: number): ImageBitmap | null {
    if (!this.info) return null
    const slot = this.#slot(us)
    const frame = this.#frames.get(slot)
    if (frame) {
      cache.touch(this, slot)
      return frame
    }
    this.#want(slot, null)
    return null
  }

  /** The decoded frame nearest the one shown at `us`, without asking: what to show while that one decodes. */
  nearest(us: number): ImageBitmap | null {
    if (!this.info) return null
    const slot = this.#slot(us)
    let best: ImageBitmap | null = null
    let gap = Infinity
    for (const [s, frame] of this.#frames) {
      const d = Math.abs(s - slot)
      if (d < gap) {
        gap = d
        best = frame
      }
    }
    return best
  }

  /** Playing from `us` at `rate`: the frames after it decode ahead while the worker is idle. Null stops. */
  ahead(us: number | null, rate = 1): void {
    const info = this.info
    if (!info || us === null) {
      this.#ahead = null
      return
    }
    const bytes = Math.max(1, info.width * info.height * 4)
    const frames = Math.ceil((AHEAD_S * Math.abs(rate) * 1e6) / Math.max(1, info.frameUs))
    this.#ahead = { from: this.#slot(us), count: Math.max(1, Math.min(frames, Math.floor(BUDGET_BYTES / AHEAD_SHARE / bytes))) }
    this.#pump()
  }

  /** Frees the frames and the worker's decoder; asks still waiting fail. */
  close(): void {
    if (this.#closed) return
    this.#closed = true
    this.#refuse('The video is closed')
    send({ type: 'close', id: this.id })
    open.delete(this.id)
    finalizer?.unregister(this)
    for (const [slot, frame] of this.#frames) {
      cache.remove(this, slot)
      frame.close()
    }
    this.#frames.clear()
    if (ofBlob.get(this.#blob) === this) ofBlob.delete(this.#blob)
  }

  /** Called by the shared cache when it drops a frame for the budget. */
  evict(slot: number): void {
    this.#frames.get(slot)?.close()
    this.#frames.delete(slot)
  }

  /** A message from the worker for this source. */
  receive(m: FromWorker): void {
    if (this.#closed) {
      if (m.type === 'frame') m.bitmap.close()
      return
    }
    if (m.type === 'opened') {
      this.info = m.info
      this.#settle.resolve(m.info)
      this.#pump()
    } else if (m.type === 'refused') this.#refuse(m.message)
    else if (m.type === 'frame') {
      const known = this.#frames.get(m.slot)
      if (known) {
        m.bitmap.close()
        return
      }
      this.#frames.set(m.slot, m.bitmap)
      cache.add(this, m.slot, m.bitmap)
      for (const w of this.#wanted.get(m.slot) ?? []) w.resolve(m.bitmap)
      this.#wanted.delete(m.slot)
      this.version++
    } else {
      const job = this.#job
      this.#job = null
      // Asked slots the job sent nothing for cannot be decoded.
      for (const slot of job ?? []) {
        if (this.#frames.has(slot)) continue
        const waiters = this.#wanted.get(slot)
        this.#wanted.delete(slot)
        for (const w of waiters ?? []) w.reject(new Error(m.error ?? 'The frame could not be decoded'))
      }
      this.#pump()
    }
  }

  #want(slot: number, waiter: Waiter | null): void {
    if (this.#closed || this.error !== null) {
      waiter?.reject(new FrameDropped(this.error ?? 'The video is closed'))
      return
    }
    const waiters = this.#wanted.get(slot) ?? []
    if (waiter) waiters.push(waiter)
    this.#wanted.delete(slot)
    this.#wanted.set(slot, waiters)
    for (const [old, dropped] of this.#wanted) {
      if (this.#wanted.size <= MAX_WANTED) break
      if (this.#job?.has(old)) continue
      this.#wanted.delete(old)
      for (const w of dropped) w.reject(new FrameDropped('A newer frame was asked for'))
    }
    this.#pump()
  }

  /** Sends the next job when the worker is idle: the newest ask with the asks just after it, else the frames ahead. */
  #pump(): void {
    const info = this.info
    if (this.#job || !info || this.#closed) return
    const slots = new Set<number>()
    const newest = [...this.#wanted.keys()].at(-1)
    if (newest !== undefined) {
      slots.add(newest)
      for (const s of this.#wanted.keys()) if (s > newest && s <= newest + JOB_SLOTS) slots.add(s)
    } else if (this.#ahead) {
      const { from, count } = this.#ahead
      const end = Math.min(info.shows.length, from + count)
      for (let s = from; s < end && slots.size < JOB_SLOTS; s++) {
        const shown = info.shows[s]
        if (!this.#frames.has(shown)) slots.add(shown)
      }
    }
    if (slots.size === 0) return
    this.#job = slots
    send({ type: 'decode', id: this.id, slots: [...slots].sort((a, b) => a - b) })
  }

  #refuse(message: string): void {
    this.error ??= message
    this.#settle.reject(new Error(message))
    for (const waiters of this.#wanted.values()) for (const w of waiters) w.reject(new FrameDropped(message))
    this.#wanted.clear()
  }
}
