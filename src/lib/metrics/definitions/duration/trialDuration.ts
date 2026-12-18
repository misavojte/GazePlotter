import { defineMetric } from '../../core/defineMetric'

/**
 * The recorded part of the time range: its spans cut to the recording, from
 * time 0 to where the source says the stimulus ended (`CellView.endTime`), the
 * same length the time-share metrics divide by (`scopeDurationMs`). Time 0 is
 * the importer's: the participant's first record on the stimulus where the
 * importer rebases (Tobii, CSV), the trial onset where the export gives trial
 * time (BeGaze). The end is the trial's end where the source records it (a
 * BeGaze folder), else the end of the last record. Events never move it.
 */
defineMetric({
  id: 'trialDuration',
  label: 'Trial duration',
  description:
    'Stimulus-level: the recorded part of the time range, in ms. A recording runs from time 0 to its end: the trial end where the source records it (a BeGaze folder), else the end of its last record. ' +
    "Time 0 is the participant's first record for most formats, the trial onset where the export gives trial time (BeGaze). " +
    'Saccades, blinks, and gaps count, unlike in fixation time. A range that reaches past the end of a recording stops at that end, and events never move it.',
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
