import type { FrameTable } from './types'
import type { FrameRuns } from '../media/frameRuns'

/** The frame duration counted where none was measured: 1/30 s. */
export const ASSUMED_FRAME_DURATION_US = 1e6 / 30

/** Frames `from + k * step` for k in [k0, k1), appended to `out` at `at`; returns the next free index. */
function fill(out: Float64Array, at: number, from: number, step: number, k0: number, k1: number): number {
  for (let k = k0; k < k1; k++) out[at++] = from + k * step
  return at
}

/**
 * The clock rule: a timed medium's frame grid on one cell's clock. Frame i
 * of its file shows at `startUs + frameTime(i)`, the frame times from the
 * first of these that exists:
 * 1. the file's frame runs, read when it was attached;
 * 2. else a uniform step of the medium's `frameUs`;
 * 3. else the assumed 1/30 s step.
 *
 * The grid starts at the video's first frame (`startUs`, or the frame
 * holding time 0 when the video began before the recording) and runs to
 * `endUs`, the end of the cell's section or of the video
 * ({@link videoWindowUs}), whichever comes first: after the last run it goes
 * on at its step. No frame shows outside it, so nothing is hit there.
 */
export function frameGrid(runs: FrameRuns | null, frameUs: number, startUs: number, endUs: number): FrameTable {
  const uniform = frameUs > 0 ? frameUs : ASSUMED_FRAME_DURATION_US
  const n = runs ? runs.count.length : 0
  if (!runs || n === 0) {
    // The first frame, or the one holding the cell's time 0 when the video began before it.
    const k0 = Math.max(0, Math.floor(-startUs / uniform))
    const k1 = Math.max(k0, Math.ceil((endUs - startUs) / uniform))
    const out = new Float64Array(k1 - k0)
    fill(out, 0, startUs, uniform, k0, k1)
    return { startUs: out, mediaEndUs: endUs }
  }
  const step = (r: number) => (runs.stepUs[r] > 0 ? runs.stepUs[r] : uniform)
  const first = startUs + runs.startUs[0]
  let last = first
  let total = 0
  for (let r = 0; r < n; r++) {
    total += runs.count[r]
    last = Math.max(last, startUs + runs.startUs[r] + runs.count[r] * step(r))
  }
  const after = Math.max(0, Math.ceil((endUs - last) / step(n - 1)))
  const out = new Float64Array(total + after)
  let at = 0
  for (let r = 0; r < n; r++) {
    const from = startUs + runs.startUs[r]
    for (let i = 0; i < runs.count[r]; i++) {
      const t = from + i * step(r)
      // Strictly ascending: a run that starts inside the one before loses its overlap.
      if (at === 0 || t > out[at - 1]) out[at++] = t
    }
  }
  at = fill(out, at, last, step(n - 1), 0, after)
  // Runs that reach past the end stop there, as the uniform grid does.
  while (at > 0 && out[at - 1] >= endUs) at--
  return { startUs: out.subarray(0, at), mediaEndUs: endUs }
}

/**
 * When a video is on screen, µs on the cell clock: from its first frame
 * (`startUs`) to the end of its file's length, open when the length is not
 * known. Hits and visibility read this one window, so an outline counts only
 * while its video shows and a fixation wholly outside it is Outside.
 */
export function videoWindowUs(shown: { startUs: number; lengthUs: number }): [number, number] {
  return [shown.startUs, shown.lengthUs > 0 ? shown.startUs + shown.lengthUs : Number.POSITIVE_INFINITY]
}
