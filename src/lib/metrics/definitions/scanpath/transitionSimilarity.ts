import { defineMetric, getRecipe } from '../../core/defineMetric'
import { pairMatrix } from '../../core/pairMatrix'
import { enumParam } from '../../core/params'
import { participantScope, runSingleWindow } from '../../core/runtime'
import type { MetricInstance } from '../../instances'
import { TRANSITION_MODE_OPTIONS } from '../../core/defineTransitionMetric'
import { noAoiParam } from '../../core/noAoi'

const params = [
  enumParam('mode', 'Count mode', 'visit' as 'fixation' | 'visit', TRANSITION_MODE_OPTIONS),
  noAoiParam('keep'),
] as const

/**
 * Cosine of two non-negative count vectors over the cells both hold (a cell
 * without a value in either, such as the row and column of an AOI absent from
 * one participant's recording, is left out); NaN when either has no counts.
 */
function cosine(a: readonly number[], b: readonly number[]): number {
  let ab = 0
  let aa = 0
  let bb = 0
  for (let c = 0; c < a.length; c++) {
    if (!Number.isFinite(a[c]) || !Number.isFinite(b[c])) continue
    ab += a[c] * b[c]
    aa += a[c] * a[c]
    bb += b[c] * b[c]
  }
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : NaN
}

/**
 * Cosine similarity of two participants' AOI transition counts, as in
 * GazeAlytics' "Cosine of Transitions". The counts are the `transitionCount`
 * recipe's own matrices, with the same Fixations in no AOI setting (an entry
 * taken out has no row or column, so it adds nothing), so this metric shares
 * its scan, its cache and its count modes.
 */
defineMetric({
  id: 'transitionSimilarity',
  label: 'Transition similarity',
  description:
    "Per participant pair: cosine similarity of the two participants' AOI transition counts (from → to), " +
    'from 0 (no transition in common) to 1 (the same mix of transitions). Only the mix counts, not how many transitions there are or when. ' +
    'Visit changes counts moves between AOIs; Fixation pairs also counts staying in an AOI.',
  unit: '',
  emptyWhen: 'Either participant has no transition (within the time range or bin).',
  category: 'scanpath',
  // A scanpath is one AOI symbol per fixation.
  needs: ['partition'],
  rawShape: 'participant-pair-matrix',
  windowUnit: 'ms',
  supportsWindowing: false,
  oneSpan: true,
  measurementClass: 'relational',
  searchTags: ['scanpath', 'similarity', 'transition', 'cosine', 'pairwise', 'comparison', 'markov'],
  params,
  scanGroup: (scope, { mode, no_aoi }) => {
    const participantIds = [...scope.ranges.participantIds]
    const counts = getRecipe('transitionCount')!
    const instance: MetricInstance = {
      id: 'transitionSimilarity:counts',
      baseId: 'transitionCount',
      params: { mode, no_aoi },
      label: '',
      projection: { kind: 'identity-aoi-pair-matrix' },
    }
    const vectors = participantIds.map((_, index) => runSingleWindow(counts, instance, participantScope(scope, index)))
    return { matrix: pairMatrix(vectors, cosine), participantIds }
  },
})
