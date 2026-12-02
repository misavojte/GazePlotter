import { defineMetric } from '../../core/defineMetric'

/**
 * The extent of the participant's gaze record on the stimulus, within the time
 * range: from time 0 (or the range's start) to the end of the last record (or
 * the range's end). It is the same extent the time-share metrics divide by
 * (`scopeDurationMs`). Time 0 is the importer's: the participant's first
 * record on the stimulus where the importer rebases (Tobii, CSV), the trial
 * onset where the export gives trial time (BeGaze). No importer knows when the
 * stimulus left the screen, so time after the last record is not counted.
 */
defineMetric({
  id: 'trialDuration',
  label: 'Trial duration',
  description:
    "Stimulus-level: time (ms) from time 0 to the end of the participant's last record on the stimulus, within the time range. " +
    "Time 0 is the participant's first record for most formats, the trial onset where the export gives trial time (BeGaze). " +
    'Saccades, blinks, and gaps count, unlike in fixation time; time after the last record does not. ' +
    'It is the span of the recording, not the time of an event: with an end bound (an event, say) it is the length of the range only where the recording reaches the bound, and a recording that ends sooner stops at its own end.',
  unit: 'ms',
  category: 'duration',
  rawShape: 'scalar',
  windowUnit: 'ms',
  // Every window would report its own size.
  supportsWindowing: false,
  // Lengths add up: the time recorded across participants is their sum.
  measurementClass: 'extensive',
  searchTags: ['trial', 'duration', 'length', 'recording', 'time', 'rate', 'per second', 'total'],
  params: [] as const,
  // Required of an extensive metric; never applies, as no fixation is read and nothing is windowed.
  windowMembership: 'all',
  accumulation: 'stateful',
  init: () => null,
  onFixation: () => {},
  finalize: (_acc, _slots, { scopeDurationMs }) => [scopeDurationMs],
})
