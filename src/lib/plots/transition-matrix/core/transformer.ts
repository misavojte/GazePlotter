import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { ParticipantScope } from '$lib/data/types'
import { getAois, getParticipantsIds } from '$lib/data/engine'
import {
  queryGroup,
  type GroupScope,
  type PlotMetricContract,
} from '$lib/metrics'
import type { AoiSlotInfo } from '$lib/metrics/core/dsl'
import { asShape, resolveMetric } from '$lib/plots/shared'
import { buildAoiSlots, nonAoiEntries } from '$lib/metrics/core/aoiSlots'
import { refusalOf } from '$lib/plots/shared/refusalPlaceholder'
import { METRIC_MISSING_MESSAGE } from '$lib/plots/shared/drawCanvasPlaceholder'
import type { TransitionMatrixData } from '../types'
import { resolveRanges, type TimeRange } from '$lib/data/engine/timeRange'
import { highlightRef } from '$lib/data/highlightRef'

const CONTRACT = { outputShape: 'aoi-pair-matrix', windowing: 'forbidden', crossParticipant: 'reduce' } as const satisfies PlotMetricContract

/** The mark a compact axis shows in place of an entry's index: No AOI, Outside the stimulus. */
const COMPACT_MARK = { [-1]: 'Ø', [-2]: '+' } as const

export function getTransitionMatrixData(
  engine: DataEngine,
  stimulusId: number,
  participants: ParticipantScope,
  metricInstanceId: string | null,
  range: TimeRange = {},
  hideNoAoi: boolean = false,
  aoiSelectionId?: number,
): TransitionMatrixData {
  const meta = engine.metadata
  if (!meta) throw new Error('Data engine metadata not available')

  // Each participant's own window; one without (an event the trial lacks) is left out, and said.
  const windows = resolveRanges(
    engine,
    stimulusId,
    getParticipantsIds(engine, participants, stimulusId),
    range
  )
  const { participantIds, leftOut } = windows
  const said = { sample: { used: participantIds.length, leftOut: leftOut?.count ?? 0 } }
  const aoiList = getAois(engine, stimulusId, aoiSelectionId)

  /**
   * The axes: the AOI slots, then the entries the result carries (none under
   * "AOIs only"), each row and column at its slot in `matrix` (side `side`).
   * No result: the stimulus's layout, every cell without a value.
   */
  const crop = (slots: AoiSlotInfo | null, matrix: ArrayLike<number> | null, side: number): TransitionMatrixData => {
    const entries = slots ? nonAoiEntries(meta, slots, hideNoAoi) : []
    const shown = [...aoiList.map((_, slot) => slot), ...entries.map(e => e.slot)]
    const n = shown.length
    const out = new Float64Array(n * n).fill(Number.NaN)
    if (matrix) {
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) out[r * n + c] = matrix[shown[r] * side + shown[c]] ?? Number.NaN
    }
    return {
      matrix: out,
      labels: [...aoiList.map(a => a.name), ...entries.map(e => e.name)],
      labelIds: [...aoiList, ...entries].map(e => highlightRef('aoi', e.id)),
      compactMarks: [...aoiList.map(() => null), ...entries.map(e => COMPACT_MARK[e.id])],
      hidEntries: hideNoAoi && (slots?.entries.length ?? 0) > 0,
    }
  }
  const layout = () => buildAoiSlots(engine, stimulusId, aoiSelectionId)

  const resolved = resolveMetric({
    engine,
    id: metricInstanceId,
    contract: CONTRACT,
  })
  if (!resolved.ok) return { ...crop(layout(), null, 0), refusal: METRIC_MISSING_MESSAGE }
  const refused = refusalOf(engine, resolved.instance, stimulusId, aoiSelectionId)
  if (refused) return { ...crop(layout(), null, 0), refusal: refused }
  if (participantIds.length === 0) return { ...crop(layout(), null, 0), ...said }

  const scope: GroupScope = {
    engine,
    stimulusId,
    ranges: windows,
    range,
    aoiSelectionId,
  }
  const result = asShape(queryGroup(resolved.instance, scope), 'aoi-pair-matrix')
  const data = result ? crop(result.slots, result.matrix, result.size) : crop(layout(), null, 0)
  return { ...data, ...said }
}
