import { mediaKindOf, type VideoTiming } from '$lib/data/media/stimulusMedia'
import type { ReadMediaFile } from '$lib/data/media/mediaChange'
import { FrameSource } from '$lib/media/source/frameSource.svelte'
import type { VideoInfo } from '$lib/media/source/protocol'

/**
 * Decoding uploaded reference media in the browser: the "Upload data" path
 * and the stimulus page's picker both read their files here.
 * Matching files to stimuli is data (`data/media/stimulusMedia`).
 */

/** Picker/drop affordances advertise these next to the data formats. */
export const MEDIA_FILE_ACCEPT = 'image/*,video/*'
/** Files a screen takes: pictures, videos and vendor AOI files (BeGaze XML, Tobii .aois or JSON). */
export const SCREEN_FILE_ACCEPT = `${MEDIA_FILE_ACCEPT},.xml,.aois,.json`

/** A picture's intrinsic pixel size, the gaze coordinate space. Main thread only. */
async function readPictureSize(file: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return { width: img.naturalWidth, height: img.naturalHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A video's timing from its frame table: the nominal frame time, the length from the first frame to the last one's end, and when each picture shows. */
function timingOf(info: VideoInfo): VideoTiming {
  return { frameUs: info.frameUs, frameSource: 'file', lengthUs: info.durationUs, frames: info.frames }
}

/**
 * A video's timing, read from the frame index of its file by its frame
 * source. Null where the file cannot be read (a container or codec the
 * source refuses) or without a browser: the clock then stays as it is.
 */
export async function readVideoTiming(source: Blob): Promise<VideoTiming | null> {
  const info = await FrameSource.read(source, s => s.opened).catch(() => null)
  return info ? timingOf(info) : null
}

/**
 * One upload read for a stimulus: its file row, natural size and bytes, and
 * a video's timing (what its medium's frame time and the file's length are
 * filled from); throws when undecodable.
 */
export async function readMediaFile(file: File): Promise<ReadMediaFile> {
  const kind = mediaKindOf(file)
  if (!kind) throw new Error('Not an image or video file')
  // A video is read by its frame source, which refuses a container or codec it cannot show, saying which.
  const info = kind === 'video' ? await FrameSource.read(file, s => s.opened) : null
  const { width, height } = info ?? (await readPictureSize(file))
  if (!(width > 0) || !(height > 0)) {
    throw new Error('The file has no readable pixel dimensions')
  }
  const timing = info ? timingOf(info) : null
  const mime = file.type || (kind === 'video' ? 'video/mp4' : 'image/png')
  return { file: { name: file.name, mime, lengthUs: timing?.lengthUs ?? Number.NaN, frames: timing?.frames ?? null }, kind, width, height, blob: file, timing }
}
