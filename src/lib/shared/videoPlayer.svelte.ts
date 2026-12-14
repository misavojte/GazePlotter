import { FrameSource } from '$lib/media/source/frameSource.svelte'

/** The bytes (null without them), the frame grid, the stored length (null: the file's), and when the first frame shows on the playhead's clock. */
type Source = { blob: () => Blob | null; frameUs: () => number; durationUs: () => number | null; startUs: () => number }

/**
 * A frame-stepped playhead on a µs clock and the video frame it shows: the
 * cell clock, on which the video's first frame shows at `startUs` and the
 * frame grid is anchored there (the clock rule). Before the start the first
 * frame shows. The playhead is the wall clock while playing; the video never
 * leads, its frame source serves the frame under the playhead. The user's
 * actions (`toggle`, `pause`, `seek`) do the side effects.
 */
export class VideoPlayer {
  #us = $state(0)
  #playing = $state(false)
  /** Counts the user's moves of the playhead (a seek, a play): a view that pans by itself follows only moves made after it was set. */
  #moves = $state(0)
  #source: Source
  #raf = 0
  /** The wall clock's time at the playhead's zero, in ms. */
  #origin = 0

  constructor(source: Source) {
    this.#source = source
  }

  get frameUs(): number {
    return this.#source.frameUs()
  }

  /** When the video's first frame shows on the clock. */
  get startUs(): number {
    return this.#source.startUs()
  }

  /** The video's frames; null without bytes. */
  get #frames(): FrameSource | null {
    const blob = this.#source.blob()
    return blob ? FrameSource.of(blob) : null
  }

  /** The clock's end: the start plus the stored length, else the file's once its frame index is read. */
  get durationUs(): number {
    const stored = this.#source.durationUs()
    const length = stored ?? this.#frames?.info?.durationUs ?? 0
    return this.startUs + (length > 0 ? length : 1)
  }

  /** Clamped to the frame grid anchored at the start, from its first frame at or after 0 to the last. */
  snap = (us: number): number => {
    const f = this.frameUs
    const a = this.startUs
    return Math.max(a - Math.floor(a / f) * f, Math.min(this.durationUs - f, a + Math.round((us - a) / f) * f))
  }

  get moves(): number {
    return this.#moves
  }

  get playing(): boolean {
    return this.#playing
  }

  /** The playhead: the start of the frame shown. */
  get us(): number {
    return this.#us
  }

  /**
   * The frame to draw: the one under the playhead, else the nearest decoded
   * while it decodes; null before any is (opening, undecodable, no bytes).
   * Reading it subscribes to decoded frames; playing, it decodes ahead.
   */
  get picture(): ImageBitmap | null {
    const frames = this.#frames
    if (!frames) return null
    void frames.version
    const local = Math.max(0, this.#us - this.startUs)
    frames.ahead(this.#playing ? local : null)
    return frames.peek(local) ?? frames.nearest(local)
  }

  toggle() {
    if (this.#playing) this.pause()
    else this.#play()
  }

  /** Stops on the frame shown; paused, nothing changes. */
  pause() {
    if (this.#playing) this.seek(this.#us)
  }

  /** Stops and shows the frame at `us`. */
  seek(us: number) {
    this.#stop()
    this.#us = us
    this.#moves++
  }

  /** Stops the clock; the frames stay their source's. */
  release() {
    this.#stop()
  }

  #stop() {
    if (this.#raf) cancelAnimationFrame(this.#raf)
    this.#raf = 0
    this.#playing = false
    this.#frames?.ahead(null)
  }

  #play() {
    this.#playing = true
    this.#moves++
    this.#origin = performance.now() - this.#us / 1000
    this.#raf = requestAnimationFrame(this.#tick)
  }

  #tick = (now: number) => {
    const at = (now - this.#origin) * 1000
    const end = this.snap(Infinity)
    if (at >= end) return this.seek(end)
    this.#us = this.snap(at - this.frameUs / 2)
    this.#raf = requestAnimationFrame(this.#tick)
  }
}
