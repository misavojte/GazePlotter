import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getRecordedParticipantsIds } from '$lib/data/engine'
import { CellHitReader, type ResolvedAoiSlots } from './aoiSlots'
import { makeScanCursor } from './runtime'
import { symbolOf } from './scanpathAlphabet'
import { inSequence, type NoAoiHandling } from './noAoi'

/** How fixations become a scanpath string: which fixations in no AOI stay, and whether repeats fold. */
export interface ScanpathEncoding {
  /** Taken out first ({@link inSequence}), so A, x, A collapses to A. */
  noAoi: NoAoiHandling
  /** Consecutive identical symbols fold: "AABBC" becomes "ABC". */
  collapsed: boolean
}

/**
 * One participant's fixation sequence as a scanpath string. Each fixation is
 * its label over the whole fixation ({@link CellHitReader.read}), written by
 * {@link symbolOf}. The label is one symbol
 * per fixation only on a partition, so callers ask the gate first (shown AOIs
 * sharing no fixation on the stimulus). A fixation an outline cannot judge
 * (Missing: no gaze point) is left out, and so is one `encoding.noAoi` takes
 * out, before `encoding.collapsed` folds repeats.
 *
 * Time window: one span (a scanpath is one stretch of gaze; the recipes that
 * compare them are `oneSpan`). A fixation is encoded when its onset falls in
 * the span, and then with its whole extent, not clipped to it.
 */
function encodeScanpath(
  slots: ResolvedAoiSlots,
  participantId: number,
  { noAoi, collapsed }: ScanpathEncoding,
  spans: Float64Array,
): string {
  if (spans.length !== 2) throw new Error('[metrics] a scanpath is encoded over one span; the caller must refuse a window of several (oneSpan)')
  const timeStart = spans[0]
  const timeEnd = spans[1]
  const { cells, stimulusId, noAoiSlot } = slots
  const hitSlots: number[] = []
  const hitMs: number[] = []
  const { fixEvent } = makeScanCursor(hitSlots, hitMs)
  const reader = new CellHitReader(slots, stimulusId, participantId, hitSlots, hitMs)
  let result = ''
  let prevChar = ''

  const { startIndex, endIndex } = cells.fixationRange(stimulusId, participantId)
  for (let k = startIndex; k < endIndex; k++) {
    const row = cells.fixationIndex[k]
    const segStart = cells.startMs[row]
    if (segStart < timeStart) continue
    if (segStart >= timeEnd) break
    if (!reader.read(fixEvent, row, segStart, cells.endMs[row])) continue
    if (!inSequence(noAoi, fixEvent.label, noAoiSlot)) continue

    const ch = symbolOf(fixEvent.label, noAoiSlot)
    if (collapsed && ch === prevChar) continue
    result += ch
    prevChar = ch
  }

  return result
}

/**
 * The participants whose scanpaths are compared on a stimulus: the selection's
 * participants (unset = all) recorded there, with a fixation. One without has
 * no scanpath to compare, never a similarity of 0 with everyone, so the
 * Scanpath Similarity plot, the ScanGraph export and the metric export all
 * leave them out.
 */
export const scanpathParticipantIds = (
  engine: DataEngine,
  stimulusId: number,
  participantSelectionId?: number
): number[] => getRecordedParticipantsIds(engine, { participantSelectionId }, stimulusId)

/**
 * Scanpath strings ({@link encodeScanpath}) for the given participants in
 * their input order, over the plot's shown AOIs `slots` (null: no hits, so
 * every scanpath is empty).
 */
export function collectAllScanpaths(
  engine: DataEngine,
  slots: ResolvedAoiSlots | null,
  participantIds: readonly number[],
  encoding: ScanpathEncoding,
  /** The window of the `index`-th participant, one span. */
  windowOf: (index: number) => Float64Array,
): { participantId: number; label: string; scanpath: string }[] {
  const meta = engine.metadata
  if (!meta) return []

  return participantIds.map((pid, index) => {
    return {
      participantId: pid,
      label: meta.participants.itemName[meta.participants.partItem[pid] ?? pid] || `P${pid}`,
      scanpath: slots ? encodeScanpath(slots, pid, encoding, windowOf(index)) : '',
    }
  })
}
