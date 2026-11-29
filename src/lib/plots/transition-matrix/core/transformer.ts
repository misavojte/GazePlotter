import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { ParticipantScope } from '$lib/data/types'
import { getAois, getParticipantsIds } from '$lib/data/engine'
import {
  queryGroup,
  type GroupScope,
  type PlotMetricContract,
} from '$lib/metrics'
import { asShape, resolveMetric } from '$lib/plots/shared'
import type { TransitionMatrixData } from '../types'
import { resolveWindows, type TimeRange } from '$lib/data/engine/timeWindow'

const CONTRACT = { outputShape: 'aoi-pair-matrix', windowing: 'forbidden', crossParticipant: 'reduce' } as const satisfies PlotMetricContract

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
  const { participantIds, windows, leftOut } = resolveWindows(
    engine,
    stimulusId,
    getParticipantsIds(engine, participants, stimulusId),
    range
  )
  const said = leftOut ? { leftOut } : {}
  const aoiList = getAois(engine, stimulusId, aoiSelectionId)
  const aoiCount = aoiList.length
  const size = hideNoAoi ? aoiCount : aoiCount + 1
  const aoiLabels = [
    ...aoiList.map(a => a.displayedName),
  ]
  if (!hideNoAoi) {
    aoiLabels.push(meta.noAoiTreatment.displayedName)
  }

  const resolved = resolveMetric({
    engine,
    id: metricInstanceId,
    contract: CONTRACT,
  })
  if (!resolved.ok) {
    return { matrix: new Float64Array(size * size), aoiLabels, aoiList, noMetric: true }
  }
  if (participantIds.length === 0) {
    return { matrix: new Float64Array(size * size), aoiLabels, aoiList, ...said }
  }

  const scope: GroupScope = {
    engine,
    stimulusId,
    participantIds,
    windows,
    aoiSelectionId,
  }
  const result = asShape(queryGroup(resolved.instance, scope), 'aoi-pair-matrix')
  let rawMatrix = result ? Float64Array.from(result.matrix) : new Float64Array(0)

  if (hideNoAoi && rawMatrix.length > 0) {
    const origSize = aoiCount + 1
    const filtered = new Float64Array(aoiCount * aoiCount)
    for (let r = 0; r < aoiCount; r++) {
      for (let c = 0; c < aoiCount; c++) {
        filtered[r * aoiCount + c] = rawMatrix[r * origSize + c]
      }
    }
    rawMatrix = filtered
  }

  return {
    matrix: rawMatrix,
    aoiLabels,
    aoiList,
    ...said,
  }
}
