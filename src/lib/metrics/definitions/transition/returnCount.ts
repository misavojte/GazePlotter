import { defineTransitionMetric } from '../../core/defineTransitionMetric'

interface Params { mode: 'fixation' | 'visit' }

/**
 * A return is two transitions in a row, there and back: A → B → A. It is
 * counted in the cell (A, B), the row being where gaze set out from and came
 * back to. A transition from an AOI to itself is no return.
 */
defineTransitionMetric<Params>({
  id: 'returnCount',
  label: 'Returns',
  description:
    'Per AOI pair (A → B): count of times gaze went from A to B and straight back to A. ' +
    'The look-back that comparing two things makes. In visit mode a stay on B of several fixations is one step; ' +
    'in fixation mode B must be a single fixation.',
  unit: 'count',
  measurementClass: 'extensive',
  defaultReduction: 'sum',
  searchTags: ['return', 'revisit', 'back', 'comparison', 'transition', 'matrix', 'pair', 'aoi', 'count', 'sequence', 'aba'],
  onTransition: (acc, cellIdx) => {
    const from = Math.floor(cellIdx / acc.size)
    const to = cellIdx % acc.size
    const there = to * acc.size + from
    if (from !== to && acc.lastCell === there) acc.matrix[there]++
    acc.lastCell = cellIdx
  },
  finalize: acc => Array.from(acc.matrix),
})
