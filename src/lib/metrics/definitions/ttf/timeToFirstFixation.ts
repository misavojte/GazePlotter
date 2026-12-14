import { latencyInScope } from '../../core/dsl'
import { boolParam } from '../../core/params'
import { defineFirstHitMetric } from './defineFirstHitMetric'

/**
 * Off, the clock starts at time 0 (or the start of the time range) for every
 * AOI: the vendor default. On, each AOI's clock starts when it first became
 * visible in the time range (and while the participant was recorded), so AOIs
 * shown at different moments compare; a fixation already on the AOI when it
 * appears counts as 0.
 * Needs known visibility; refuses the extremes across AOIs, which would
 * compare clocks that start at different moments.
 */
const fromVisible = boolParam('fromVisible', 'From when the AOI is visible', false, {
  description:
    'Counts each AOI from the moment it first became visible. On a still picture every AOI is visible from the start, so the values do not change.',
  toLabel: on => (on ? 'from AOI visible' : null),
  whenOn: { needs: ['known-visibility'], refusesLeaves: ['aggregate-aoi'] },
  storedOnlyWhenSet: true,
})

defineFirstHitMetric({
  id: 'timeToFirstFixation',
  label: 'Time to first fixation',
  description: 'Per AOI: elapsed time (ms) to the first fixation that landed in the AOI, counted from time 0 (or the start of the time range), or from when the AOI first became visible with "From when the AOI is visible" on. Lower values mean the AOI captured attention earlier. No value if the AOI was never fixated.',
  emptyWhen: 'The AOI was never fixated (within the time range or bin), or, counted from when it is visible, it was never visible.',
  searchTags: ['ttff', 'ttf', 'first', 'fixation', 'time', 'latency', 'onset', 'aoi', 'visible', 'appear'],
  aoiAggregate: { min: 'first-reached AOI', max: 'last-reached AOI' },
  params: [fromVisible],
  extractValue: (fix) => latencyInScope(fix.start, fix.frame),
  // Each AOI's first visible instant in the scan's scope.
  slotOrigins: ({ params, visible }) => {
    if (!params.fromVisible) return null
    const n = visible ? visible.offsets.length - 1 : 0
    const origins = new Float64Array(n).fill(Number.NaN)
    for (let a = 0; a < n && visible; a++) if (visible.offsets[a + 1] > visible.offsets[a]) origins[a] = visible.ms[visible.offsets[a]]
    return origins
  },
})
