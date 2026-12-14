import type { AoiNarrowing } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { buildAoiSlots, CellHitReader } from './aoiSlots'
import { makeScanCursor } from './runtime'
import { fillWindowFrame, segmentInRange } from './dsl'
import { inSequence, type NoAoiHandling } from './noAoi'

/**
 * Consumer-facing helpers for fixation-windowed metrics, which by convention
 * all accumulate into a `.seq: number[]`. They let a plot compute a metric's
 * scalar over a pre-extracted sub-sequence, bypassing the DSL's windowing.
 */

export interface FixationSequence {
  seq: number[]
  timestamps: number[]
  endTimestamps: number[]
}

/**
 * The RQA recipes' sequence with each fixation's time span: the fixation's
 * label, read from the same clipped frame the scan reads. A fixation labelled
 * with an AOI always counts; missing ones never do. Fixations in no AOI count
 * where `noAoi` keeps them ({@link inSequence}), each as its own slot (No AOI
 * or Outside), so the RQA equality check treats two No AOI fixations, or two
 * Outside ones, as recurrent. The label is meaningful only where the shown
 * AOIs share no fixation, which the RQA metrics' `rqa-aoi` category gates.
 *
 * Callers feeding a recipe's accumulator must pass the instance's resolved
 * `no_aoi`, and the `aoiSelectionId` and time range the recipe was queried
 * with, or the indices stop aligning. Pinned by `tests/fixationSequenceAlignment.test.ts`.
 */
export function extractFixationSequence(
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  options: {
    noAoi: NoAoiHandling
    aoiSelectionId?: AoiNarrowing
    /** The window `scanAccumulator` scans, span by span (see `RecordingRange`). */
    spans: Float64Array
  },
): FixationSequence {
  const slots = buildAoiSlots(engine, stimulusId, options.aoiSelectionId)
  if (!slots) return { seq: [], timestamps: [], endTimestamps: [] }
  const { cells, noAoiSlot } = slots
  const { startIndex, endIndex } = cells.fixationRange(stimulusId, participantId)
  const { spans } = options
  const seq: number[] = []
  const timestamps: number[] = []
  const endTimestamps: number[] = []
  const rStart = cells.startTime(stimulusId, participantId)
  const rEnd = cells.endTime(stimulusId, participantId)
  const hitSlots: number[] = []
  const hitMs: number[] = []
  const { frame, fixEvent } = makeScanCursor(hitSlots, hitMs)
  // Same reader and the same clipped frame as the scan, so this function
  // cannot drift from it on the resolution half; the alignment test then
  // only has to hold the POLICY half (which fixations are kept).
  const reader = new CellHitReader(slots, stimulusId, participantId, hitSlots, hitMs)
  let from = startIndex
  for (let w = 0; w < spans.length; w += 2) {
    const spanStart = spans[w]
    const spanEnd = spans[w + 1]
    while (from < endIndex && cells.endMs[cells.fixationIndex[from]] < spanStart) from++
    for (let k = from; k < endIndex; k++) {
      const i = cells.fixationIndex[k]
      const start = cells.startMs[i]
      const end = cells.endMs[i]
      if (start > spanEnd) break
      if (!segmentInRange(start, end, spanStart, spanEnd, rStart, rEnd)) continue
      fillWindowFrame(frame, start, end, spanStart, spanEnd, w / 2)
      if (!reader.read(fixEvent, i, frame.start, frame.end)) continue
      const label = fixEvent.label
      if (!inSequence(options.noAoi, label, noAoiSlot)) continue
      seq.push(label)
      timestamps.push(start)
      endTimestamps.push(end)
    }
  }
  return { seq, timestamps, endTimestamps }
}


/**
 * How many fixations of a trial a window holds: each fixation in some span by
 * the scan's own membership rule (`segmentInRange`), once however many spans
 * it reaches. The sample size behind a value over that window.
 */
export function fixationsInSpans(engine: DataEngine, stimulusId: number, participantId: number, spans: ArrayLike<number>): number {
  const cells = engine.cells
  if (!cells) return 0
  const { startIndex, endIndex } = cells.fixationRange(stimulusId, participantId)
  const rStart = cells.startTime(stimulusId, participantId)
  const rEnd = cells.endTime(stimulusId, participantId)
  let count = 0
  for (let k = startIndex; k < endIndex; k++) {
    const i = cells.fixationIndex[k]
    const start = cells.startMs[i]
    const end = cells.endMs[i]
    for (let w = 0; w < spans.length; w += 2) {
      if (segmentInRange(start, end, spans[w], spans[w + 1], rStart, rEnd)) {
        count++
        break
      }
    }
  }
  return count
}
