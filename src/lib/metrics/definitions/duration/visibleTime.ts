import { defineMetric } from '../../core/defineMetric'

/**
 * How long each AOI was on screen for the participant: the union of its
 * counting parts' visible spans, cut to the playing video, the time range and
 * the participant's record (`InitCtx.visible`). It reads no fixation, so a
 * participant without fixations still has one. On a still picture every AOI
 * is visible for the whole trial, so it equals Trial duration. The check on
 * where Time to first fixation's "From when the AOI is visible" clock starts.
 */
defineMetric({
  id: 'visibleTime',
  label: 'Visible time',
  description:
    "Per AOI: time (ms) the AOI was visible while the participant was recorded, within the time range. On a video an AOI drawn as outlines is visible outside its hidden spans while the video plays, from the first frame (an outline drawn from a later frame still counts from the start unless that time is marked hidden). On a still picture every AOI is visible for the whole trial, so it equals Trial duration. 0 when the AOI was never visible.",
  emptyWhen: 'No AOI and Outside have no visible time.',
  unit: 'ms',
  category: 'duration',
  rawShape: 'aoi-vector',
  windowUnit: 'ms',
  // Visibility is cut to one scope per scan.
  supportsWindowing: false,
  // Lengths add up across participants.
  measurementClass: 'extensive',
  searchTags: ['visible', 'visibility', 'shown', 'on screen', 'appear', 'hidden', 'duration', 'time', 'aoi'],
  params: [] as const,
  needs: ['known-visibility'],
  // Required of an extensive metric; never applies, as nothing is windowed.
  windowMembership: 'all',
  accumulation: 'stateful',
  init: () => null,
  onFixation: () => {},
  finalize: (_acc, slots, { visible }) => {
    const out = new Array<number>(slots.totalSlots).fill(Number.NaN)
    if (!visible) return out
    for (let a = 0; a + 1 < visible.offsets.length; a++) {
      let total = 0
      for (let k = visible.offsets[a]; k < visible.offsets[a + 1]; k += 2) total += visible.ms[k + 1] - visible.ms[k]
      out[a] = total
    }
    return out
  },
})
