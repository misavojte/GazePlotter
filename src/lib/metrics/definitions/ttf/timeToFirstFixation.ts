import { latencyInScope } from '../../core/dsl'
import { defineFirstHitMetric } from './defineFirstHitMetric'

defineFirstHitMetric({
  id: 'timeToFirstFixation',
  label: 'Time to first fixation',
  description: 'Per AOI: elapsed time (ms) from time 0 (or the start of the time range) to the first fixation that landed in the AOI. Lower values mean the AOI captured attention earlier. No value if the AOI was never fixated.',
  emptyWhen: 'The AOI was never fixated (within the time range or window).',
  searchTags: ['ttff', 'ttf', 'first', 'fixation', 'time', 'latency', 'onset', 'aoi'],
  aoiAggregate: { min: 'first-reached AOI', max: 'last-reached AOI' },
  extractValue: (fix) => latencyInScope(fix.start, fix.frame),
})
