// Decoding the pictures of chosen slots, for the media worker: from the
// keyframe at or before the first, forward, keeping the decoder's place so the
// next slots (playing on) continue without a seek. Pure of browser APIs: the
// decoder and what is done with a picture come in, so Node tests run it with
// the wasm decoder.
import { isScreenCodec, softCodecOf, WindowedReader, FRAME_KEY, type RangeSource } from '../demux/types'
import type { ProbedVideo } from '../demux/probe'
import { VOP_B, vopCodingType } from '../decode/softDecoder'
import { keyAtOrBefore, slotNearest, type Timeline } from './timeline'

/** A decoded picture and the time passed in with the packet that held it. */
export interface Picture<P> {
  timeUs: number
  image: P
}

/** A codec's decoder as the session drives it: packets in decode order from a keyframe, pictures out in display order. */
export interface PictureDecoder<P> {
  decode(packet: Uint8Array, timeUs: number, key: boolean): Promise<Picture<P>[]>
  /** Hands out the pictures held back; the next packet must be a keyframe. */
  flush(): Promise<Picture<P>[]>
  /** Drops held pictures for a seek; the next packet must be a keyframe. */
  reset(): void
  close(): void
  /** Frees a picture the session no longer needs. */
  release(image: P): void
}

/** Packets fed past the last wanted slot's own before a decoder that holds pictures back is made to hand them out. */
const MAX_LAG = 32
/** Read-ahead over the file while decoding forward: a few keyframes of a screen recording. */
const READ_WINDOW = 4 * 1024 * 1024

/**
 * One video's decoding. Pictures take their slot by the time they carry,
 * except in AVI, whose times are display slots in decode order: there the
 * pictures, handed out in display order, take the slots fed in ascending
 * order. After a seek an MPEG-4 decoder drops the B-pictures right after the
 * keyframe (they need the group before), so their slots are passed over.
 * A screen codec never reorders, so its pictures keep their packet's time in
 * AVI too, and a packet it gives no picture for shows the picture before.
 */
export class FrameDecoder<P> {
  readonly #video: ProbedVideo
  readonly #t: Timeline
  readonly #reader: WindowedReader
  readonly #decoder: PictureDecoder<P>
  readonly #slotTimes: boolean
  readonly #mpeg4: boolean
  readonly #screen: boolean
  /** The row fed next; -1 when decoding must start at a keyframe. */
  #next = -1
  /** The keyframe row the current run started at. */
  #runStart = 0
  /** The run's first picture's slot; -1 before it. */
  #runFirst = -1
  /** AVI: times fed and not yet taken by a picture, ascending (AVI times grow in decode order). */
  #fed: number[] = []
  #fedHead = 0
  /** AVI MPEG-4: B-pictures right after the run's keyframe, dropped by the decoder; counting until the first other picture. */
  #lead = 0
  #counting = false
  /** The latest picture out of the decoder, kept for slots the decoder hands out none for. */
  #last: { slot: number; image: P } | null = null

  constructor(video: ProbedVideo, timeline: Timeline, read: RangeSource, decoder: PictureDecoder<P>) {
    this.#video = video
    this.#t = timeline
    this.#reader = new WindowedReader(read, READ_WINDOW)
    this.#decoder = decoder
    this.#screen = isScreenCodec(video.track)
    this.#slotTimes = video.container === 'avi' && !this.#screen
    this.#mpeg4 = softCodecOf(video.track) === 'mpeg4'
  }

  /**
   * Decodes the pictures of `slots` (slots that show their own picture) and
   * hands each to `deliver`, once, in display order; the picture is released
   * after `deliver` settles, so it must copy what it keeps. A slot never
   * decoded (a broken file) is left out.
   */
  async decode(slots: readonly number[], deliver: (slot: number, image: P) => Promise<void>): Promise<void> {
    const t = this.#t
    const want = new Set(slots.filter(s => s >= 0 && s < t.timeUs.length))
    if (want.size === 0) return
    const first = Math.min(...want)
    let start = this.#keyFor(t.row[first])
    const lastSlot = this.#last?.slot ?? -1
    if (!(this.#next >= 0 && lastSlot < first && start <= this.#next)) this.#start(start)
    for (;;) {
      const backUp = await this.#run(want, deliver)
      if (!backUp) return
      // A wanted slot shows before the run's keyframe: one of its dropped B-pictures. Start a group earlier.
      const earlier = keyAtOrBefore(t, start - 1)
      if (earlier < 0) return
      start = earlier
      this.#start(start)
    }
  }

  /** Frees the decoder and the kept picture. */
  close(): void {
    this.#drop()
    this.#decoder.close()
  }

  /** Feeds rows until every wanted slot is delivered; true when some lie before the run's first picture. */
  async #run(want: Set<number>, deliver: (slot: number, image: P) => Promise<void>): Promise<boolean> {
    const { frames, track } = this.#video
    const t = this.#t
    let lastRow = 0
    for (const s of want) lastRow = Math.max(lastRow, t.row[s])
    while (want.size > 0) {
      if (this.#runFirst >= 0 && Math.min(...want) < this.#runFirst) return true
      if (this.#next < 0 || this.#next >= frames.count || this.#next > lastRow + MAX_LAG) {
        if (this.#next < 0) return false
        // The end of the file, or a decoder holding pictures back: hand out what it holds.
        const held = await this.#decoder.flush()
        this.#next = -1
        await this.#take(held, want, deliver)
        if (this.#runFirst >= 0 && want.size > 0 && Math.min(...want) < this.#runFirst) return true
        // Slots after the last picture show it.
        if (this.#last) for (const s of [...want]) if (s > this.#last.slot) await this.#give(s, this.#last.image, want, deliver)
        return false
      }
      const row = this.#next++
      const size = frames.size[row]
      if (size === 0) continue
      const bytes = await this.#reader.bytes(frames.offset[row], size)
      const packet = withPrefix(track.framePrefix, bytes)
      if (this.#counting && row !== this.#runStart) {
        if (vopCodingType(packet) === VOP_B) this.#lead++
        else this.#counting = false
      }
      if (this.#slotTimes) this.#fed.push(frames.timeUs[row])
      const out = await this.#decoder.decode(packet, frames.timeUs[row], (frames.flags[row] & FRAME_KEY) !== 0)
      if (out.length === 0 && this.#screen) await this.#repeat(slotNearest(t, frames.timeUs[row]), want, deliver)
      else await this.#take(out, want, deliver)
    }
    return false
  }

  /** Gives each picture its slot, delivers the wanted ones, and fills wanted slots it passed over with the picture before. */
  async #take(out: Picture<P>[], want: Set<number>, deliver: (slot: number, image: P) => Promise<void>): Promise<void> {
    for (const picture of out) {
      const slot = this.#slotOf(picture)
      if (this.#runFirst < 0) this.#runFirst = slot
      const before = this.#last
      if (before) for (const s of [...want]) if (s > before.slot && s < slot) await this.#give(s, before.image, want, deliver)
      if (want.has(slot)) await this.#give(slot, picture.image, want, deliver)
      if (before) this.#decoder.release(before.image)
      this.#last = { slot, image: picture.image }
    }
  }

  /** A screen codec's packet without a picture: its slot shows the latest picture, which moves on to that slot. */
  async #repeat(slot: number, want: Set<number>, deliver: (slot: number, image: P) => Promise<void>): Promise<void> {
    const last = this.#last
    if (!last) return
    if (want.has(slot)) await this.#give(slot, last.image, want, deliver)
    this.#last = { slot, image: last.image }
  }

  async #give(slot: number, image: P, want: Set<number>, deliver: (slot: number, image: P) => Promise<void>): Promise<void> {
    want.delete(slot)
    await deliver(slot, image)
  }

  #slotOf(picture: Picture<P>): number {
    if (!this.#slotTimes) return slotNearest(this.#t, picture.timeUs)
    if (this.#runFirst < 0) this.#fedHead += this.#lead
    const time = this.#fed[this.#fedHead++] ?? picture.timeUs
    if (this.#fedHead > 1024) {
      this.#fed = this.#fed.slice(this.#fedHead)
      this.#fedHead = 0
    }
    return slotNearest(this.#t, time)
  }

  /** The keyframe to decode `row` from: the last at or before it, else the first. */
  #keyFor(row: number): number {
    const key = keyAtOrBefore(this.#t, row)
    return key >= 0 ? key : (this.#t.keys[0] ?? 0)
  }

  #start(row: number): void {
    this.#decoder.reset()
    this.#drop()
    this.#next = row
    this.#runStart = row
    this.#runFirst = -1
    this.#fed = []
    this.#fedHead = 0
    this.#lead = 0
    this.#counting = this.#slotTimes && this.#mpeg4
  }

  #drop(): void {
    if (this.#last) this.#decoder.release(this.#last.image)
    this.#last = null
  }
}

function withPrefix(prefix: Uint8Array, bytes: Uint8Array): Uint8Array {
  if (prefix.length === 0) return bytes
  const out = new Uint8Array(prefix.length + bytes.length)
  out.set(prefix)
  out.set(bytes, prefix.length)
  return out
}
