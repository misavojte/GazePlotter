import { defineMetric } from '../../core/defineMetric'
import { shownMedium } from '$lib/data/engine/selectors/entitySelectors'
import { pictureRegion } from '$lib/data/media/table'
import type { GroupScope } from '../../core/dsl'
import {
  autoRadius,
  autoRadiusText,
  densityExtent,
  gridFor,
  scopedFixations,
  stampFixations,
} from '../../core/fixationDensity'
import { pairMatrix } from '../../core/pairMatrix'
import { numberParam } from '../../core/params'

/** Cell size as a share of the radius. The overlap sums over cells, so a
 *  quarter radius (0.75 sigma) samples the kernel finely enough. */
const CELLS_PER_RADIUS = 4
/** Cell budget of one participant's map: every map stays in memory for the pairs. */
const MAX_CELLS = 256 * 256

const params = [
  numberParam('radius', 'Radius R (0 = Auto)', 0, {
    min: 0,
    description: "Kernel radius in gaze units, as on the heatmap. 0 uses the heatmap's Auto radius.",
    toLabel: v => (v > 0 ? `radius ${v}` : 'auto radius'),
    auto: autoRadiusText,
  }),
] as const

/** A map's non-zero cells: per run, its start and end cell and the offset of its values. */
export type SparseMap = { runs: Uint32Array; values: Float32Array }

export function sparseOf(dense: Float32Array): SparseMap {
  const runs: number[] = []
  const values: number[] = []
  for (let c = 0; c < dense.length; c++) {
    if (!(dense[c] > 0)) continue
    if (c === 0 || !(dense[c - 1] > 0)) runs.push(c, c, values.length)
    runs[runs.length - 2] = c + 1
    values.push(dense[c])
  }
  return { runs: Uint32Array.from(runs), values: Float32Array.from(values) }
}

/**
 * Each participant's heatmap on one shared grid, scaled to sum to 1 (their
 * share of fixation time). Null without a located fixation on the grid.
 */
function participantMaps(scope: GroupScope, radius: number): (SparseMap | null)[] {
  const { participantIds } = scope.ranges
  const none = participantIds.map(() => null)
  const cells = scope.engine.cells
  if (!cells?.hasSpatialData) return none
  // The picture all of them saw; participants who saw different screens share gaze coordinates.
  const picture = pictureRegion(shownMedium(scope.engine, scope.stimulusId, participantIds))
  const extent = densityExtent(cells, scope.stimulusId, picture)
  if (!extent) return none

  const r = radius > 0 ? radius : autoRadius(cells, scope.stimulusId, picture)
  const grid = gridFor(extent, r, CELLS_PER_RADIUS, MAX_CELLS)
  const values = new Float32Array(grid.cols * grid.rows)
  // Every participant's fixations at once, pooled over their spans; each one's
  // run of `owner` is contiguous, in participant order.
  const f = scopedFixations(cells, scope.stimulusId, scope.ranges, 'duration')
  let from = 0
  return participantIds.map((_, index) => {
    let to = from
    while (to < f.owner.length && f.owner[to] === index) to++
    values.fill(0)
    stampFixations(f.xs.subarray(from, to), f.ys.subarray(from, to), f.weights.subarray(from, to), to - from, grid, r, values)
    from = to
    let sum = 0
    for (let c = 0; c < values.length; c++) sum += values[c]
    if (!(sum > 0)) return null
    for (let c = 0; c < values.length; c++) values[c] /= sum
    return sparseOf(values)
  })
}

/** Histogram intersection, over the cells both maps hold: term for term the dense sum. */
export function overlap({ runs: ra, values: av }: SparseMap, { runs: rb, values: bv }: SparseMap): number {
  let sum = 0
  for (let i = 0, j = 0; i < ra.length && j < rb.length; ) {
    const lo = Math.max(ra[i], rb[j])
    const hi = Math.min(ra[i + 1], rb[j + 1])
    for (let c = lo, p = ra[i + 2] + lo - ra[i], q = rb[j + 2] + lo - rb[j]; c < hi; c++, p++, q++) sum += av[p] < bv[q] ? av[p] : bv[q]
    if (ra[i + 1] < rb[j + 1]) i += 3
    else j += 3
  }
  return sum
}

defineMetric({
  id: 'heatmapOverlap',
  label: 'Heatmap overlap',
  description:
    "Per participant pair: how much the two participants' heatmaps overlap, from 0 (no common area) to 1 (identical). " +
    "Each map is one participant's share of fixation time, spread by the heatmap's kernel; the overlap sums the smaller share in every cell (SIM). " +
    'Ignores fixation order and needs no AOIs. Typical values sit well above 0, because most viewers look at the same central and salient areas.',
  unit: '',
  emptyWhen: 'Either participant has no fixation with coordinates (within the time range or bin).',
  category: 'spatial',
  rawShape: 'participant-pair-matrix',
  needsCoordinates: true,
  windowUnit: 'ms',
  supportsWindowing: false,
  measurementClass: 'relational',
  searchTags: ['heat map', 'heatmap', 'attention map', 'overlap', 'similarity', 'spatial', 'pairwise', 'sim', 'histogram intersection'],
  params,
  scanGroup: (scope, { radius }) => ({
    matrix: pairMatrix(participantMaps(scope, radius), overlap),
    participantIds: [...scope.ranges.participantIds],
  }),
})
