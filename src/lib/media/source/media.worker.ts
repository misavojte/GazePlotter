// The media worker: opens videos (headers and frame index only) and decodes
// the frames the main thread asks for into ImageBitmaps. The only code that
// knows about postMessage on this side; see protocol.ts.
import { DemuxError, blobRangeSource, softCodecOf, type VideoTrack } from '../demux/types'
import { probeVideo, type ProbedVideo } from '../demux/probe'
import { loadSoftDecoderWasm, toVideoFrame, type SoftFrame } from '../decode/softDecoder'
import { FrameDecoder } from './decodeSession'
import { codecName, softPictureDecoder, webCodecsPictureDecoder } from './decoders'
import { timelineOf, type Timeline } from './timeline'
import type { FromWorker, ToWorker, VideoInfo } from './protocol'

/** Decoders kept open at once; one closed longest ago is made again when asked. */
const MAX_DECODERS = 4

interface Video {
  probed: ProbedVideo
  timeline: Timeline
  /** Makes the video's decoder: the browser's, else the wasm one. */
  make: () => Promise<Session>
  session: Session | null
  /** A job runs: its decoder stays open. */
  busy: boolean
  used: number
}

interface Session {
  decode(slots: number[], deliver: (slot: number, bitmap: ImageBitmap) => void): Promise<void>
  close(): void
}

const videos = new Map<number, Video>()
let clock = 0

const post = (message: FromWorker, transfer: Transferable[] = []) => self.postMessage(message, { transfer })

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const m = event.data
  if (m.type === 'open') void open(m.id, m.blob)
  else if (m.type === 'decode') void decode(m.id, m.slots)
  else {
    videos.get(m.id)?.session?.close()
    videos.delete(m.id)
  }
}

async function open(id: number, blob: Blob): Promise<void> {
  try {
    const probed = await probeVideo(blobRangeSource(blob))
    const timeline = timelineOf(probed)
    if (timeline.timeUs.length === 0) throw new DemuxError('The video has no frames')
    const make = await chooseDecoder(probed, timeline, blob)
    videos.set(id, { probed, timeline, make, session: null, busy: false, used: 0 })
    post({ type: 'opened', id, info: infoOf(probed.track, timeline) })
  } catch (e) {
    post({ type: 'refused', id, message: e instanceof DemuxError ? e.message : `The video could not be read: ${String(e)}` })
  }
}

/** The browser's decoder when it takes the track, else the software one for the codecs browsers lack; refused otherwise. */
async function chooseDecoder(probed: ProbedVideo, timeline: Timeline, blob: Blob): Promise<() => Promise<Session>> {
  const { track } = probed
  const read = blobRangeSource(blob)
  const probe = await webCodecsPictureDecoder(track)
  if (probe) {
    probe.close()
    return async () => {
      const decoder = await webCodecsPictureDecoder(track)
      if (!decoder) throw new Error(`the browser no longer decodes ${codecName(track)}`)
      return session(new FrameDecoder(probed, timeline, read, decoder), frame => bitmapOf(frame, track))
    }
  }
  const codec = softCodecOf(track)
  if (codec !== null) {
    if (typeof VideoFrame === 'undefined') throw new DemuxError('This browser cannot show video frames (it has no WebCodecs)')
    return async () => {
      const decoder = await softPictureDecoder(await loadSoftDecoderWasm(), track, codec)
      return session(new FrameDecoder(probed, timeline, read, decoder), async (frame: SoftFrame) => {
        const vf = toVideoFrame(frame)
        try {
          return await bitmapOf(vf, track)
        } finally {
          vf.close()
        }
      })
    }
  }
  throw new DemuxError(`This browser cannot decode the video's codec, ${codecName(track)}`)
}

function session<P>(decoder: FrameDecoder<P>, toBitmap: (image: P) => Promise<ImageBitmap>): Session {
  return {
    decode: (slots, deliver) => decoder.decode(slots, async (slot, image) => deliver(slot, await toBitmap(image))),
    close: () => decoder.close(),
  }
}

async function decode(id: number, slots: number[]): Promise<void> {
  const video = videos.get(id)
  if (!video) return post({ type: 'done', id, error: 'The video is closed' })
  video.busy = true
  video.used = ++clock
  try {
    if (!video.session) {
      closeIdle()
      video.session = await video.make()
    }
    await video.session.decode(slots, (slot, bitmap) => post({ type: 'frame', id, slot, bitmap }, [bitmap]))
    post({ type: 'done', id, error: null })
  } catch (e) {
    // A decoder that failed starts afresh at the next job.
    video.session?.close()
    video.session = null
    post({ type: 'done', id, error: String(e) })
  } finally {
    video.busy = false
  }
}

/** Closes the least recently used idle decoders, leaving room for one more. */
function closeIdle(): void {
  const open = [...videos.values()].filter(v => v.session && !v.busy).sort((a, b) => a.used - b.used)
  let count = [...videos.values()].filter(v => v.session).length
  for (const v of open) {
    if (count < MAX_DECODERS) return
    v.session?.close()
    v.session = null
    count--
  }
}

/** Display size, a quarter turn swapping width and height. */
function shownSize(track: VideoTrack): { width: number; height: number } {
  const turned = track.rotation % 180 !== 0
  return turned ? { width: track.displayHeight, height: track.displayWidth } : { width: track.displayWidth, height: track.displayHeight }
}

function infoOf(track: VideoTrack, t: Timeline): VideoInfo {
  return { ...shownSize(track), timeUs: t.timeUs, shows: t.shows, frameUs: t.frameUs, durationUs: t.durationUs, frames: t.frames, codec: codecName(track) }
}

/** The frame as shown: scaled to the display size and turned by the track's rotation. */
async function bitmapOf(frame: VideoFrame, track: VideoTrack): Promise<ImageBitmap> {
  const { width, height } = shownSize(track)
  if (track.rotation === 0 && width === frame.codedWidth && height === frame.codedHeight) return createImageBitmap(frame)
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no 2D canvas in the media worker')
  ctx.translate(width / 2, height / 2)
  ctx.rotate((track.rotation * Math.PI) / 180)
  ctx.drawImage(frame, -track.displayWidth / 2, -track.displayHeight / 2, track.displayWidth, track.displayHeight)
  return canvas.transferToImageBitmap()
}
