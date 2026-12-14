import { defineMetric } from '../../core/defineMetric'
import { latencyInScope } from '../../core/dsl'

/**
 * First-write-wins per type slot: timeToFirstFixation transposed onto the
 * category axis. NaN = never occurred; a type the recording never contains
 * is "no value", never 0 (contrast movementCount). The sentinel is NaN, not
 * TTFF's -1: workspace JSON permits negative onsets, so -1 is in-band here.
 * Latency is a stimulus-lifetime concept, so windowing is vetoed like TTFF.
 */
defineMetric({
  id: 'movementLatency',
  label: 'Time to first eye movement',
  description: 'Per eye-movement type: elapsed time (ms) from time 0 (or the start of the time range) to the start of the first segment of that type. Picked at Saccade this is the time to first saccade (saccadic latency). No value if the type never occurs in the recording.',
  unit: 'ms',
  emptyWhen: 'The type never occurred (within the time range or bin).',
  category: 'eye-movement',
  rawShape: 'category-vector',
  windowUnit: 'ms',
  supportsWindowing: false,
  firstSpanOnly: true,
  measurementClass: 'intensive',
  searchTags: ['saccade', 'saccadic latency', 'latency', 'reaction time', 'srt', 'onset', 'first', 'blink', 'eye movement', 'type'],
  params: [] as const,
  scanSource: 'categories',
  accumulation: 'stateful',
  init: ({ axisSlotCount }) => new Float64Array(axisSlotCount).fill(Number.NaN),
  // fix.start is the segment's actual onset, never the scope-clipped frame.
  onFixation: (acc, { axisSlot, start, frame }) => {
    if (axisSlot < 0) return
    if (Number.isNaN(acc[axisSlot])) acc[axisSlot] = latencyInScope(start, frame)
  },
  finalize: acc => Array.from(acc),
})
