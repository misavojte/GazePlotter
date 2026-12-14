// Messages between the frame source (main thread) and the media worker.
import type { FrameRuns } from '$lib/data/media/frameRuns'

/** What the main thread knows of an opened video. Times in µs from its first frame. */
export interface VideoInfo {
  /** The picture as shown: display size, rotation applied. */
  width: number
  height: number
  /** Slot start times, ascending (Timeline.timeUs). */
  timeUs: Float64Array
  /** Per slot, the slot whose picture it shows (Timeline.shows). */
  shows: Uint32Array
  frameUs: number
  durationUs: number
  /** The frame grid (Timeline.frames). */
  frames: FrameRuns
  /** The codec in words, as a refusal names it. */
  codec: string
}

export type ToWorker =
  | { type: 'open'; id: number; blob: Blob }
  /** Decode these slots (ascending), each answered by a 'frame', then 'done'. */
  | { type: 'decode'; id: number; slots: number[] }
  | { type: 'close'; id: number }

export type FromWorker =
  | { type: 'opened'; id: number; info: VideoInfo }
  /** The file cannot be shown; the message says why, naming its container or codec. */
  | { type: 'refused'; id: number; message: string }
  | { type: 'frame'; id: number; slot: number; bitmap: ImageBitmap }
  /** The decode job ended; slots it sent no frame for could not be decoded. */
  | { type: 'done'; id: number; error: string | null }
