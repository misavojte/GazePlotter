import { defineMetric } from '../../core/defineMetric'
import { percentShare } from '../../core/numeric'

defineMetric({
  id: 'relativeTime',
  label: 'Relative dwell time',
  description: "Per AOI: dwell time as a percentage of all the participant's fixation time, on and off the stimulus (in AOIs, in no AOI, and outside the picture or video). Normalises attention across participants with different overall scan durations. It does not depend on when an AOI was visible: an AOI shown for a short time has a small share.",
  unit: '%',
  emptyWhen: 'There is no fixation time at all (within the time range or bin): a share of nothing.',
  category: 'duration',
  rawShape: 'aoi-vector',
  windowUnit: 'ms',
  aoiAggregate: { max: 'most-dwelled AOI', min: 'least-dwelled AOI' },
  measurementClass: 'intensive',
  searchTags: ['dwell', 'gaze', 'time', 'relative', 'percent', 'proportion', 'duration', 'aoi'],
  params: [] as const,
  // Clipped share of divisible time; see absoluteTime.
  windowMembership: 'all',
  accumulation: 'clippedDurationShare',
  init: ({ slots }) => new Float64Array(slots.totalSlots),
  onFixation: (acc, { frame, slots, hitMs, restMs }, { slots: info }) => {
    const dur = frame.duration // in-window overlap; see absoluteTime
    acc[info.anyFixationSlot] += dur
    // Dwell is the hit interval per AOI (the whole frame for a whole-unit
    // hit); the rest of the frame on the medium is No AOI.
    acc[info.noAoiSlot] += restMs
    for (let i = 0; i < slots.length; i++) acc[slots[i]] += hitMs[i]
  },
  // Denominator is the anyFixation slot, NOT the sum of AOI slots — that would
  // count every fixation twice (its slot + anyFixation) and halve every
  // percentage. Zero-total → NaN, per percentShare.
  finalize: (acc, slots) => percentShare(acc, acc[slots.anyFixationSlot]),
})
