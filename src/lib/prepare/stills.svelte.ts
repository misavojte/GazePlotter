import { FrameSource } from '$lib/media/source/frameSource.svelte'

/**
 * One still per stored file, shared by every thumbnail: a picture, or a
 * video's middle frame, decoded once and kept while the file is (a WeakMap
 * on its Blob). A thumbnail that mounts after the decode draws the still at
 * its first paint, so it never shows a blank first. Decodes run one at a
 * time, so a grid of videos never holds many decoders at once, and the
 * still is scaled to at most {@link LONG_SIDE} pixels on its long side.
 * A still is decoded only when a thumbnail asks for it, and a video's
 * source closes after unless a view holds it.
 */

const LONG_SIDE = 1280

class Still {
  /** The decoded still; null while decoding. */
  bitmap = $state.raw<ImageBitmap | null>(null)
  /** The file could not be decoded (a codec the frame source refuses). */
  failed = $state(false)
}

const stills = new WeakMap<Blob, Still>()
let queue: Promise<void> = Promise.resolve()

/** The still of a stored file, decoding it on first ask; read `bitmap` and `failed` reactively. */
export function stillOf(blob: Blob, kind: 'image' | 'video'): Still {
  const known = stills.get(blob)
  if (known) return known
  const still = new Still()
  stills.set(blob, still)
  if (typeof document !== 'undefined') {
    queue = queue
      .then(() => decode(blob, kind))
      .then(
        bitmap => {
          still.bitmap = bitmap
        },
        () => {
          still.failed = true
        }
      )
  }
  return still
}

function scaled(width: number, height: number): ImageBitmapOptions {
  const factor = Math.min(1, LONG_SIDE / Math.max(width, height, 1))
  return factor === 1 ? {} : { resizeWidth: Math.round(width * factor), resizeHeight: Math.round(height * factor), resizeQuality: 'high' }
}

async function decode(blob: Blob, kind: 'image' | 'video'): Promise<ImageBitmap> {
  if (kind === 'video') {
    return await FrameSource.read(blob, async source => {
      const { durationUs } = await source.opened
      const frame = await source.frameAt(durationUs / 2)
      // A copy of its own: the source's frames go when its budget needs the room, or with the source.
      return await createImageBitmap(frame, scaled(frame.width, frame.height))
    })
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return await createImageBitmap(img, scaled(img.naturalWidth, img.naturalHeight))
  } finally {
    URL.revokeObjectURL(url)
  }
}
