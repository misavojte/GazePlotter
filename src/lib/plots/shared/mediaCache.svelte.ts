import type { MediaFileStore } from '$lib/data/media/mediaStore.svelte'
import { FrameSource } from '$lib/media/source/frameSource.svelte'
import { sessionScoped } from '$lib/session/context'

/**
 * What the engine's media bytes are drawn from: a decoded `<img>` per
 * picture file, a {@link FrameSource} per video file. An entry is made again
 * when the store's {@link MediaFileStore.stamp} for its file changes.
 * `version` is the repaint signal for pictures: it bumps when the store
 * changes and when a picture finishes decoding or fails; a video's own
 * `version` bumps per decoded frame.
 */
export class MediaCache {
  private readonly store: MediaFileStore
  private ticks = $state(0)
  /** Repaint signal: the store's bytes changed, or a picture decoded or failed. */
  get version(): number {
    return this.store.version + this.ticks
  }

  private pictures = new Map<number, { stamp: number; url: string; el: HTMLImageElement; ready: boolean; failed: boolean }>()
  private videos = new Map<number, { stamp: number; source: FrameSource }>()

  constructor(store: MediaFileStore) {
    this.store = store
  }

  /** The decoded picture of a file, or null while it decodes (the `version` bump on ready triggers the re-read) or when it failed. */
  picture(file: number): HTMLImageElement | null {
    const cached = this.pictures.get(file)
    if (cached && cached.stamp === this.store.stamp(file)) return cached.ready ? cached.el : null
    // A replaced picture holds no reactive state, so it is released here; stale videos close in `sweep`, after the read.
    if (cached) this.evictPicture(file)
    const blob = this.store.getBlob(file)
    if (!blob || typeof document === 'undefined') return null
    const url = URL.createObjectURL(blob)
    const el = new Image()
    const entry = { stamp: this.store.stamp(file), url, el, ready: false, failed: false }
    this.pictures.set(file, entry)
    el.addEventListener('load', () => {
      entry.ready = true
      this.ticks++
    }, { once: true })
    el.addEventListener('error', () => {
      // Evicted: its src was cleared.
      if (this.pictures.get(file) !== entry) return
      entry.failed = true
      this.ticks++
    }, { once: true })
    el.src = url
    return null
  }

  /** The frame source of a video file; null without its bytes. */
  video(file: number): FrameSource | null {
    const cached = this.videos.get(file)
    if (cached && cached.stamp === this.store.stamp(file)) return cached.source
    const blob = this.store.getBlob(file)
    const source = blob ? FrameSource.of(blob) : null
    // Read while deriving: a replaced source closes after, as closing writes its state.
    if (cached && cached.source !== source) queueMicrotask(() => this.evictVideo(file, cached.source))
    if (source) this.videos.set(file, { stamp: this.store.stamp(file), source })
    return source
  }

  /** The file cannot be shown: a picture the browser refused, a video the frame source refused. Read alongside `version`. */
  failed(file: number): boolean {
    const picture = this.pictures.get(file)
    if (picture) return picture.stamp === this.store.stamp(file) && picture.failed
    return (this.videos.get(file)?.source.error ?? null) !== null
  }

  /** Releases what bytes the store replaced or dropped hold (recordings can be GBs). Closing a video writes its state: call it from an effect or an action, never while deriving. */
  sweep(): void {
    for (const [id, entry] of this.pictures) if (entry.stamp !== this.store.stamp(id)) this.evictPicture(id)
    for (const [id, entry] of this.videos) if (entry.stamp !== this.store.stamp(id)) this.evictVideo(id)
  }

  /** Releases every picture, object URL and frame source. */
  clear(): void {
    for (const id of [...this.pictures.keys()]) this.evictPicture(id)
    for (const id of [...this.videos.keys()]) this.evictVideo(id)
  }

  private evictPicture(file: number): void {
    const entry = this.pictures.get(file)
    if (!entry) return
    entry.el.src = ''
    URL.revokeObjectURL(entry.url)
    this.pictures.delete(file)
  }

  private evictVideo(file: number, source = this.videos.get(file)?.source): void {
    source?.close()
    if (this.videos.get(file)?.source === source) this.videos.delete(file)
  }
}

/** One cache per session, over that session's engine media store. */
export const useMediaCache = sessionScoped(session => new MediaCache(session.engine.files))
