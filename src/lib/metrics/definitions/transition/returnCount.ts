import { defineTransitionMetric } from '../../core/defineTransitionMetric'

interface Params { mode: 'fixation' | 'visit' }

/**
 * A return is two transitions in a row, there and back: A → B → A. It is
 * counted in the cell (A, B), the row being where gaze set out from and came
 * back to. A transition from an AOI to itself is no return. A fixation on two
 * AOIs at once makes several transitions in one step, and each that goes back
 * where one of the step before came from counts.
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
    // `fixationIndex` is the same for every transition of one step and one higher for the next.
    if (acc.fixationIndex !== acc.lastStep) {
      acc.lastCells = acc.fixationIndex === acc.lastStep + 1 ? acc.cells : []
      acc.cells = []
      acc.lastStep = acc.fixationIndex
    }
    acc.cells.push(cellIdx)
    const [from, to] = [Math.floor(cellIdx / acc.size), cellIdx % acc.size]
    if (from === to) return
    const there = to * acc.size + from
    if (acc.lastCells.includes(there)) acc.matrix[there]++
  },
  finalize: acc => Array.from(acc.matrix),
})
