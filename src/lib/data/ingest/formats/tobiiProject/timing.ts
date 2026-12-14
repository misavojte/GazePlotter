import { refuse } from '../lib/refuse'
import type { TobiiCompositeFrame, TobiiPresentation } from './streams'

/**
 * When each stimulus was on the screen in one recording.
 *
 * A presentation record says when Pro Lab asked for a stimulus; it reaches
 * the screen later. Pro Lab's own exports start a stimulus at the
 * presentation time of the first display frame the composite renderer drew
 * for it plus the recording's presentation latency: on the project the
 * built-in demo comes from, this rule puts the start between the same two
 * gaze samples as the export in all 52 stimulus intervals (39 images, 13
 * videos), 22 to 110 ms after the presentation record. With any latency
 * other than the recorded 10 ms (tried from -5 to 25 ms in 0.5 ms steps) at
 * most 45 of the 52 agree. The presentation record alone, or it plus the
 * latency, is off by one to six frames.
 *
 * A stimulus stays on the screen until the next one shows: on that project
 * the export's last sample of a stimulus lies within half a sample of the
 * next stimulus's start in all 52 intervals, while the hidden record plus
 * the latency is 13 to 40 ms early. Where nothing drawn follows (the last
 * stimulus, or one before a calibration), the hidden record plus the
 * latency ends it: never seen, and never later than the screen changed.
 */
export interface TobiiStimulusInterval {
  stimulusKey: string
  contextId: string
  /** The presentation records: shown and hidden, µs on the recording's clock. */
  requestedUs: number
  hiddenUs: number
  /** First frame's presentation time plus the latency; null for a stimulus not drawn by the composite renderer (calibration). */
  shownUs: number | null
  /** When it left the screen: the next stimulus's `shownUs`, else the hidden record plus the latency. */
  endUs: number
}

/**
 * Pairs a recording's presentation records into intervals, in time order,
 * and finds each one's first frame. A stimulus shown twice without being
 * hidden, or hidden without being shown, is refused.
 */
export function stimulusIntervals(presentations: readonly TobiiPresentation[], frames: readonly TobiiCompositeFrame[], latencyUs: number): TobiiStimulusInterval[] {
  const open = new Map<string, TobiiPresentation>()
  const out: TobiiStimulusInterval[] = []
  for (const p of presentations) {
    const key = `${p.stimulusKey}/${p.contextId}`
    if (p.shown) {
      if (open.has(key)) refuse(`stimulus ${p.stimulusKey} is shown again before it is hidden`)
      open.set(key, p)
      continue
    }
    const start = open.get(key) ?? refuse(`stimulus ${p.stimulusKey} is hidden without being shown`)
    open.delete(key)
    if (p.timeUs < start.timeUs) refuse(`stimulus ${p.stimulusKey} is hidden before it is shown`)
    out.push({ stimulusKey: p.stimulusKey, contextId: p.contextId, requestedUs: start.timeUs, hiddenUs: p.timeUs, shownUs: null, endUs: p.timeUs + latencyUs })
  }
  if (open.size > 0) refuse(`stimulus ${[...open.values()][0].stimulusKey} is never hidden`)
  out.sort((a, b) => a.requestedUs - b.requestedUs)
  // Frames run in time order; each interval takes the first frame of its stimulus drawn after it was requested.
  let f = 0
  for (const interval of out) {
    while (f < frames.length && frames[f].beginUs < interval.requestedUs) f++
    for (let g = f; g < frames.length && frames[g].beginUs < interval.hiddenUs; g++) {
      if (frames[g].stimulusKey === interval.stimulusKey) {
        interval.shownUs = frames[g].presentationUs + latencyUs
        break
      }
    }
  }
  for (let i = 0; i + 1 < out.length; i++) out[i].endUs = out[i + 1].shownUs ?? out[i].endUs
  return out
}
