import { type SegmentInterpretedDataType } from '$lib/data/types'
import type { DataEngine } from '../dataEngine.svelte'
import { getAoiAt } from '../utils/interpreters'
import { getCategory } from './entitySelectors'
import { RowHits } from '$lib/data/hits/rowHits'

const requireCells = (engine: DataEngine) => {
  const cells = engine.cells
  if (!cells) throw new Error('Cell view not available')
  return cells
}

export const getNumberOfSegments = (engine: DataEngine, stimulusId: number, participantId: number): number =>
  requireCells(engine).count(stimulusId, participantId)

/**
 * Number of FIXATION segments (category 0) for a stimulus × participant — the
 * count the metric scan actually iterates, as opposed to
 * `getNumberOfSegments`, which counts every segment (fixations, saccades,
 * blinks). A recording with segments but zero fixations is a capture
 * failure: present but unusable, distinct from both an absent recording and
 * a real metric value.
 */
export const getNumberOfFixations = (engine: DataEngine, stimulusId: number, participantId: number): number => {
  const { startIndex, endIndex } = requireCells(engine).fixationRange(stimulusId, participantId)
  return endIndex - startIndex
}

export const getParticipantStartTime = (engine: DataEngine, stimulusId: number, particIndex: number): number =>
  requireCells(engine).startTime(stimulusId, particIndex)

export const getParticipantEndTime = (engine: DataEngine, stimulusId: number, particIndex: number): number =>
  requireCells(engine).endTime(stimulusId, particIndex)

export const getStimulusHighestEndTime = (engine: DataEngine, stimulusIndex: number): number => {
  const meta = engine.metadata
  if (!meta) throw new Error('Data engine metadata not available')
  let max = 0
  for (const p of meta.participants.order) max = Math.max(max, getParticipantEndTime(engine, stimulusIndex, p))
  return max
}

const rowHits = new RowHits()

/** One segment of a cell with the AOIs it counts in (the union of its hit intervals, per AOI). */
export const getSegment = (
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  segmentId: number
): SegmentInterpretedDataType => {
  const cells = requireCells(engine)
  const metadata = engine.metadata
  const hits = engine.hits
  if (!metadata || !hits) throw new Error('Data engine not initialized')
  const r0 = cells.rowStart(stimulusId, participantId)
  const row = r0 + segmentId
  if (row >= cells.rowEnd(stimulusId, participantId)) throw new Error(`Segment ${segmentId} out of range`)
  const start = cells.startMs[row]
  const end = cells.endMs[row]
  rowHits.resolve(hits.block(stimulusId, participantId), segmentId, hits.remap(stimulusId), start, end, start, end)
  const aoi = rowHits.slots.map(slot => getAoiAt(slot, metadata))
  return {
    id: segmentId,
    start,
    end,
    aoi,
    category: getCategory(engine, cells.category[row]),
  }
}
