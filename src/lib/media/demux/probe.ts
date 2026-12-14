// Which reader a video file takes, from its first bytes: Matroska and WebM
// (EBML), AVI (RIFF), MP4 and QuickTime (ISO base media boxes). Nothing but
// headers and the frame index is read.
import { readAvi } from './avi'
import { readMatroska } from './matroska'
import { readMp4 } from './mp4'
import { DemuxError, fourccAt, type DemuxedVideo, type RangeSource } from './types'

/**
 * The container a video came in. It says what the frame table's times are:
 * presentation times in Matroska and MP4, display slots in decode order in
 * AVI (chunk number times frame duration), which the pictures take in the
 * order the decoder hands them out.
 */
export type Container = 'matroska' | 'avi' | 'mp4'

export interface ProbedVideo extends DemuxedVideo {
  container: Container
}

/** Box types an ISO base media file may begin with. */
const ISO_FIRST_BOXES = new Set(['ftyp', 'moov', 'mdat', 'free', 'skip', 'wide', 'pnot'])

/** The track and frame table of a video file, by its container; refused, naming why, when no reader takes it. */
export async function probeVideo(source: RangeSource): Promise<ProbedVideo> {
  const head = await source.read(0, 12)
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3)
    return { ...(await readMatroska(source)), container: 'matroska' }
  if (head.length >= 12 && fourccAt(head, 0) === 'RIFF' && fourccAt(head, 8) === 'AVI ')
    return { ...(await readAvi(source)), container: 'avi' }
  if (head.length >= 8 && ISO_FIRST_BOXES.has(fourccAt(head, 4)))
    return { ...(await readMp4(source)), container: 'mp4' }
  throw new DemuxError('The file is not a Matroska, WebM, AVI, MP4 or QuickTime video')
}
