// A video's frames in presentation order: the slots the frame source serves.
// Pure, shared by the media worker (decoding) and the main thread (lookups).
import { FRAME_KEY, FRAME_REPEAT } from '../demux/types'
import type { ProbedVideo } from '../demux/probe'
import { fitFrameRuns, type FrameRuns } from '$lib/data/media/frameRuns'

/** The frame table read in presentation order. Slot i shows from `timeUs[i]` until the next slot's time. */
export interface Timeline {
  /** Slot times in µs from the first frame (slot 0 at 0), ascending. */
  timeUs: Float64Array
  /** The table's time of slot 0: a slot's time on the container's clock is `timeUs + originUs`. */
  originUs: number
  /** Per slot, the table row (decode order) carrying its time. */
  row: Uint32Array
  /** Per slot, the slot whose picture it shows: itself, or the one before for a row that repeats the frame shown (FRAME_REPEAT). */
  shows: Uint32Array
  /** Table rows of the keyframes, ascending. */
  keys: Uint32Array
  /** One frame's time in µs: the container's nominal one, else the median step between slots. */
  frameUs: number
  /** From the first frame's start to the last frame's end, µs. */
  durationUs: number
  /** When each new picture shows, as runs fitted within half the container's time resolution: the frame grid hits are counted on. */
  frames: FrameRuns
}

/** The timeline of a probed video. */
export function timelineOf(video: ProbedVideo): Timeline {
  const { frames } = video
  const n = frames.count
  const order = new Uint32Array(n)
  for (let i = 0; i < n; i++) order[i] = i
  // Stable: rows with equal times keep their decode order.
  order.sort((a, b) => frames.timeUs[a] - frames.timeUs[b] || a - b)
  const originUs = n > 0 ? frames.timeUs[order[0]] : 0
  const timeUs = new Float64Array(n)
  const shows = new Uint32Array(n)
  for (let s = 0; s < n; s++) {
    const row = order[s]
    timeUs[s] = frames.timeUs[row] - originUs
    shows[s] = s > 0 && frames.flags[row] & FRAME_REPEAT ? shows[s - 1] : s
  }
  let keyCount = 0
  for (let i = 0; i < n; i++) if (frames.flags[i] & FRAME_KEY) keyCount++
  const keys = new Uint32Array(keyCount)
  for (let i = 0, k = 0; i < n; i++) if (frames.flags[i] & FRAME_KEY) keys[k++] = i

  const frameUs = video.track.frameDurationUs ?? medianStep(timeUs)
  const last = n > 0 ? timeUs[n - 1] : 0
  // The container's end where it is within two frames of the last one (a longer audio track must not stretch it), else one frame on.
  const containerLast = video.durationUs === null ? NaN : video.durationUs - originUs - last
  const lastFrameUs = containerLast > 0 && containerLast <= 2 * frameUs ? containerLast : frameUs
  return { timeUs, originUs, row: order, shows, keys, frameUs, durationUs: n > 0 ? last + lastFrameUs : 0, frames: fitFrameRuns(timeUs, shows, video.tickUs / 2) }
}

function medianStep(timeUs: Float64Array): number {
  if (timeUs.length < 2) return 0
  const steps = new Float64Array(timeUs.length - 1)
  for (let i = 1; i < timeUs.length; i++) steps[i - 1] = timeUs[i] - timeUs[i - 1]
  steps.sort()
  return steps[steps.length >> 1]
}

/** The slot shown at `us` (from the first frame): the last that starts at or before it; the first before it starts. */
export function slotAt(t: Pick<Timeline, 'timeUs'>, us: number): number {
  let lo = 0
  let hi = t.timeUs.length - 1
  if (hi < 0 || us <= t.timeUs[0]) return 0
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (t.timeUs[mid] <= us) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** The slot whose container time is nearest `containerUs`: how a decoded picture's time finds its slot. */
export function slotNearest(t: Timeline, containerUs: number): number {
  const us = containerUs - t.originUs
  const s = slotAt(t, us)
  return s + 1 < t.timeUs.length && t.timeUs[s + 1] - us < us - t.timeUs[s] ? s + 1 : s
}

/** The last keyframe row at or before `row`; -1 when none is. */
export function keyAtOrBefore(t: Timeline, row: number): number {
  let lo = 0
  let hi = t.keys.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (t.keys[mid] <= row) {
      found = t.keys[mid]
      lo = mid + 1
    } else hi = mid - 1
  }
  return found
}
