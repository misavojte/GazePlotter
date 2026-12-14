import { FIXATION_CATEGORY_ID } from '$lib/data/binary/schema'
import type { CellView } from '$lib/data/engine/cellView'
import { segmentSpans } from '$lib/data/library/eyeMovementSummary'

/**
 * What the Participants and Stimuli libraries show, as pure functions over
 * the cell view: who recorded what, when each recording ran and where its
 * fixations fall.
 */

/** One participant's recording of one stimulus, on the stimulus's clock in ms. */
export interface Recording {
  /** The earliest segment start. */
  start: number
  /** The latest segment end: gaps between segments are part of the recording. */
  end: number
}

/**
 * The participant's recording on each of `stimulusIds`, in that order, or
 * null where there is none: from its earliest segment start to its latest
 * segment end, so two recordings compare by how long each one ran.
 */
export function participantRecordings(cells: CellView, participantId: number, stimulusIds: readonly number[]): (Recording | null)[] {
  return stimulusIds.map(stimulusId => {
    const from = cells.rowStart(stimulusId, participantId)
    const to = cells.rowEnd(stimulusId, participantId)
    if (to <= from) return null
    let start = Infinity
    let end = -Infinity
    for (let i = from; i < to; i++) {
      if (cells.startMs[i] < start) start = cells.startMs[i]
      if (cells.endMs[i] > end) end = cells.endMs[i]
    }
    return { start, end: Math.max(start, end) }
  })
}

/** A recording's fixations, `[start, end, ...]` in ms: saccades, blinks and other movements left out. */
export const fixationSpans = (cells: CellView, stimulusId: number, participantId: number): Float64Array =>
  segmentSpans(cells, stimulusId, participantId, [FIXATION_CATEGORY_ID])

/** How many participants have a recording on each of `stimulusIds`, in that order: each participant once. */
export function recordedBy(cells: CellView, stimulusIds: readonly number[]): number[] {
  return stimulusIds.map(stimulusId => {
    if (stimulusId < 0 || stimulusId >= cells.stimuliCount) return 0
    let n = 0
    for (const p of cells.participantItems) {
      if (cells.rowEnd(stimulusId, p) > cells.rowStart(stimulusId, p)) n++
    }
    return n
  })
}

/**
 * Every participant's recordings on every stimulus (`recordings[p][s]`, in
 * the order given), and each stimulus's latest recording end: the scale its
 * column is drawn on.
 */
export function recordingTable(
  cells: CellView,
  participantIds: readonly number[],
  stimulusIds: readonly number[]
): { recordings: (Recording | null)[][]; extents: number[] } {
  const recordings = participantIds.map(p => participantRecordings(cells, p, stimulusIds))
  const extents = stimulusIds.map((_, s) => recordings.reduce((most, row) => Math.max(most, row[s]?.end ?? 0), 0))
  return { recordings, extents }
}

