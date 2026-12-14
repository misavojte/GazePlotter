// The two decoders behind the frame source: the browser's own (WebCodecs)
// for every codec it takes, else the app's software decoder for the codecs
// browsers lack (MPEG-4 Part 2, the TechSmith screen codecs).
import type { SoftCodec, VideoTrack } from '../demux/types'
import { SoftDecoder, type SoftFrame } from '../decode/softDecoder'
import type { Picture, PictureDecoder } from './decodeSession'

/** The software decoder for a track of a software codec, on a compiled module; Node runs it too. */
export async function softPictureDecoder(module: WebAssembly.Module, track: VideoTrack, codec: SoftCodec): Promise<PictureDecoder<SoftFrame>> {
  const decoder = await SoftDecoder.open(module, { codec, width: track.width, height: track.height, extradata: track.extradata, bitCount: track.bitCount })
  const pictures = (frames: SoftFrame[]): Picture<SoftFrame>[] => frames.map(f => ({ timeUs: f.timeUs, image: f }))
  return {
    decode: async (packet, timeUs) => pictures(decoder.decode(packet, timeUs)),
    flush: async () => pictures(decoder.flush()),
    reset: () => decoder.reset(),
    close: () => decoder.close(),
    release: () => {},
  }
}

/** The WebCodecs configuration of a track; null when the browser has no codec string for it. */
export function webCodecsConfig(track: VideoTrack): VideoDecoderConfig | null {
  if (track.webCodecs === null) return null
  return {
    codec: track.webCodecs,
    codedWidth: track.width,
    codedHeight: track.height,
    // AVC and HEVC are framed by their configuration record; VP8, VP9 and AV1 need none.
    ...(track.extradata.length > 0 && /^(avc|hvc|hev)/.test(track.webCodecs) ? { description: track.extradata } : {}),
    optimizeForLatency: true,
  }
}

/** The browser's decoder for a track, when it takes its configuration. */
export async function webCodecsPictureDecoder(track: VideoTrack): Promise<PictureDecoder<VideoFrame> | null> {
  const config = webCodecsConfig(track)
  if (config === null || typeof VideoDecoder === 'undefined') return null
  const support = await VideoDecoder.isConfigSupported(config).catch(() => null)
  if (!support?.supported) return null
  let out: Picture<VideoFrame>[] = []
  let failure: unknown = null
  const decoder = new VideoDecoder({
    output: frame => out.push({ timeUs: frame.timestamp, image: frame }),
    error: e => (failure = e),
  })
  decoder.configure(config)
  const take = (): Picture<VideoFrame>[] => {
    if (failure !== null) throw failure
    const pictures = out
    out = []
    return pictures
  }
  return {
    async decode(packet, timeUs, key) {
      decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: Math.round(timeUs), data: packet }))
      while (decoder.decodeQueueSize > 0 && failure === null)
        await new Promise(resolve => decoder.addEventListener('dequeue', resolve, { once: true }))
      // Pictures of the packet come in a task after it leaves the queue.
      await new Promise(resolve => setTimeout(resolve, 0))
      return take()
    },
    async flush() {
      await decoder.flush()
      return take()
    },
    reset() {
      for (const p of out) p.image.close()
      out = []
      decoder.reset()
      decoder.configure(config)
    },
    close() {
      for (const p of out) p.image.close()
      if (decoder.state !== 'closed') decoder.close()
    },
    release: frame => frame.close(),
  }
}

/** A track's codec in words, for a refusal. */
export function codecName(track: VideoTrack): string {
  if (track.fourcc) return `${track.fourcc} (${track.codecId})`
  return track.webCodecs ?? track.codecId
}
