import { defineMetric } from '../../core/defineMetric'
import { boolParam } from '../../core/params'
import { noAoiParam } from '../../core/noAoi'
import { collectAllScanpaths } from '../../core/scanpathEncoding'
import { buildAoiSlots, isUnjudged } from '../../core/aoiSlots'
import { pairMatrix } from '../../core/pairMatrix'
import { spansAt } from '$lib/data/engine/timeRange'
import { prepareScanpath, SIMILARITY, type SimilarityMethod } from '../../core/scanpathSimilarity'

const params = [
  boolParam('collapsed', 'Collapse consecutive AOIs', false, {
    toLabel: v => (v ? 'collapsed' : null),
  }),
  // A glance off the material is noise to the order of attention on it; its background is attention.
  noAoiParam('skip_outside'),
] as const

/**
 * Shared scaffold for the pairwise scanpath similarities, which differ only in
 * the string-comparison `method`.
 *
 * Values in [0, 1], rounded to three decimals so matrix labels stay stable.
 * Sliding windows are unsupported, but time-of-interest cropping via
 * `scope.timeStart/timeEnd` works: a fixation is encoded when its onset falls
 * in `[timeStart, timeEnd)`. `no_aoi` takes fixations in no AOI out first
 * (Skip Outside the stimulus by default), then `collapsed` folds "AABBC" →
 * "ABC", for when dwell duration should not dominate the structural
 * comparison.
 */
export function defineScanpathSimilarityMetric(spec: {
  id: string
  label: string
  description: string
  searchTags: string[]
  method: SimilarityMethod
}): void {
  defineMetric({
    id: spec.id,
    label: spec.label,
    description: spec.description,
    emptyWhen: 'Both scanpaths of the pair are empty (within the time range), or nobody knows where the picture lay for one of them: nothing to compare.',
    unit: '',
    category: 'scanpath',
    // A scanpath is one AOI symbol per fixation.
    needs: ['partition'],
    rawShape: 'participant-pair-matrix',
    windowUnit: 'ms',
    supportsWindowing: false,
    oneSpan: true,
    measurementClass: 'relational',
    searchTags: spec.searchTags,
    params,
    scanGroup: (scope, { collapsed, no_aoi }) => {
      const meta = scope.engine.metadata
      const slots = meta && scope.stimulusId >= 0 && scope.stimulusId < meta.stimuli.partIds
        ? buildAoiSlots(scope.engine, scope.stimulusId, scope.aoiSelectionId)
        : null
      const entries = collectAllScanpaths(
        scope.engine,
        slots,
        scope.ranges.participantIds,
        { noAoi: no_aoi, collapsed },
        index => spansAt(scope.ranges, index),
      )
      return {
        matrix: pairMatrix(entries.map(e => (slots && isUnjudged(slots, e.participantId) ? null : prepareScanpath(e.scanpath))), SIMILARITY[spec.method]),
        participantIds: entries.map(e => e.participantId),
      }
    },
  })
}
