import type { FrameSource } from './table'
import type { FrameRuns } from './frameRuns'

/**
 * Reference media as data: what counts as media, the gaze rectangle a medium
 * covers, and how uploaded files match stimuli by name. Decoding the files is
 * the host's job (`session/mediaUpload`).
 */

const MEDIA_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'avif',
  'mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'ogv',
])
const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'ogv'])

/** A media file's kind: a picture or a video. */
export type MediaKind = 'image' | 'video'

/** A file's kind from its mime type, else its extension; null when it is not media. */
export function mediaKindOf(file: { readonly type: string; readonly name: string }): MediaKind | null {
  // Mime can be absent (drag-drop from some sources, test doubles).
  const mime = file.type ?? ''
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (!mime) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (MEDIA_EXTENSIONS.has(ext)) return VIDEO_EXTENSIONS.has(ext) ? 'video' : 'image'
  }
  return null
}

/** A video's frame timing as read from its file: what its medium's frame time and the file's length are filled from. */
export interface VideoTiming {
  /** One frame's time in µs. */
  frameUs: number
  frameSource: FrameSource
  /** The length in µs; absent where it could not be read. */
  lengthUs?: number
  /** Where the first frame shows on the recording, µs, where the file's source states it (a BeGaze frame table); absent otherwise. */
  startUs?: number
  /** When each new picture shows, from the first frame; null where the file gives no frame table. */
  frames: FrameRuns | null
}

/**
 * Gaze coordinates to a medium's pixels: `pixel = (gaze - origin) * scale`
 * per axis, the inverse of the mapping's rectangle. A medium without a
 * mapping keeps gaze coordinates (identity).
 */
export interface MediumTransform {
  originX: number
  originY: number
  scaleX: number
  scaleY: number
}

export const IDENTITY_TRANSFORM: MediumTransform = { originX: 0, originY: 0, scaleX: 1, scaleY: 1 }

/** The transform of a medium of the given pixel size placed over `region` (gaze coordinates). */
export function regionTransform(
  region: { x: number; y: number; width: number; height: number },
  naturalWidth: number,
  naturalHeight: number
): MediumTransform {
  const { x, y, width, height } = region
  if (![x, y, width, height, naturalWidth, naturalHeight].every(Number.isFinite) || !(width > 0) || !(height > 0))
    return IDENTITY_TRANSFORM
  return { originX: x, originY: y, scaleX: naturalWidth / width, scaleY: naturalHeight / height }
}

export const gazeToMediumX = (t: MediumTransform, x: number) => (x - t.originX) * t.scaleX
export const gazeToMediumY = (t: MediumTransform, y: number) => (y - t.originY) * t.scaleY

/** A stimulus name without a trailing media extension (`scene.jpg` ->
    `scene`); any other dot is kept, so `Trial 1.5` stays whole. */
export function stripMediaExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return name
  return MEDIA_EXTENSIONS.has(name.slice(dot + 1).toLowerCase())
    ? name.slice(0, dot)
    : name
}
