import type { MediaKind } from './stimulusMedia'

/**
 * Non-reactive byte store of the media files (`DataType.media`), by file
 * id. The table holds the light rows inside runes; the Blobs stay out here,
 * the same split as the binary segment buffers, because a 50-minute
 * recording can be GBs and must never be copied into reactive state or
 * base64. A file row whose bytes are missing keeps its row: only the
 * backdrop is missing.
 *
 * Decoding bytes into pictures and video frames is the plots' concern
 * (`plots/shared/mediaCache`), keyed off {@link stamp}: a new stamp
 * means new bytes to decode.
 */
export class MediaFileStore {
  /** Bumps on every set, remove, and clear: the canvas repaint dep. */
  version = $state(0)

  private blobs = new Map<number, Blob>()
  private stamps = new Map<number, number>()
  private counter = 0

  setBlob(file: number, blob: Blob): void {
    // Same bytes (an undo bringing them back): nothing to re-decode.
    if (this.blobs.get(file) === blob) return
    this.blobs.set(file, blob)
    this.stamps.set(file, ++this.counter)
    this.version++
  }

  /** Same bytes from a new source (the file a save just wrote). A decoded
   *  image keeps its pixels; a video streams from its source, so it reloads. */
  rebindBlob(file: number, blob: Blob, kind: MediaKind | null): void {
    if (!this.blobs.has(file)) return
    this.blobs.set(file, blob)
    if (kind === 'video') {
      this.stamps.set(file, ++this.counter)
      this.version++
    }
  }

  getBlob(file: number): Blob | null {
    return this.blobs.get(file) ?? null
  }

  /** Changes whenever the file has new bytes to decode; 0 = none stored. */
  stamp(file: number): number {
    return this.stamps.get(file) ?? 0
  }

  remove(file: number): void {
    this.blobs.delete(file)
    this.stamps.delete(file)
    this.version++
  }

  clear(): void {
    this.blobs.clear()
    this.stamps.clear()
    this.version++
  }
}
