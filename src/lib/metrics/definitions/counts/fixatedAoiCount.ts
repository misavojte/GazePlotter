import { defineMetric } from '../../core/defineMetric'

/**
 * One number for the stimulus: how many different AOIs were fixated. AOIs of
 * one displayed name are one AOI here as everywhere, so with AOIs grouped by
 * renames it counts the groups. A fixation outside every AOI adds nothing.
 */
defineMetric({
  id: 'fixatedAoiCount',
  label: 'AOIs fixated',
  description:
    'Stimulus-level: number of different AOIs the participant fixated at least once. ' +
    'How much of what there is to look at was looked at; beside the fixation count it tells searching wide from looking back.',
  unit: 'count',
  category: 'counts',
  rawShape: 'scalar',
  windowUnit: 'ms',
  // A count per participant, not of events that add up across participants: averaged, never summed.
  measurementClass: 'intensive',
  searchTags: ['aoi', 'count', 'distinct', 'different', 'coverage', 'fixated', 'visited', 'number'],
  params: [] as const,
  // A presence question, as `fixated`: any overlap with the window counts.
  windowMembership: 'all',
  accumulation: 'stateful',
  restsOnAois: true,
  init: ({ slots }) => new Uint8Array(slots.totalSlots),
  onFixation: (acc, { slots }, { slots: info }) => {
    // AOI slots only: No AOI and Outside are not AOIs.
    for (let i = 0; i < slots.length; i++) if (slots[i] < info.noAoiSlot) acc[slots[i]] = 1
  },
  finalize: acc => {
    let count = 0
    for (let i = 0; i < acc.length; i++) count += acc[i]
    return [count]
  },
})
