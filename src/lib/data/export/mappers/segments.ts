import { PART_FILE } from '$lib/data/aois/table'
import { type DataType } from '$lib/data/types'
import { CellView } from '$lib/data/engine/cellView'
import { HitIndex } from '$lib/data/hits/hitIndex'
import { itemSlotsOf, RowHits } from '$lib/data/hits/rowHits'
import { classifiedByRecording } from '$lib/data/eyeMovements/provenance'
import type { ExportNaming } from '../types'
import type { ExportTable, RowSource } from './utils'

const BATCH_HEADER = ['timestamp', 'duration', 'eyemovementtype', 'AOI']

const BATCH_HEADER_WITH_SPATIAL = [...BATCH_HEADER, 'x', 'y']

/** Last: who classified the recording's eye movements (`recordingClassifiedBy`), on each of its rows. */
const CLASSIFIED_BY = 'classifiedby'

/**
 * The segments as CSV rows, written straight from the evidence one
 * recording at a time (stimulus, then participant): no row is kept.
 *
 * `naming` selects how categories and AOIs are named:
 * - 'displayed' (default): stimuli, participants, eye movement types and AOIs
 *   use their names in the libraries (the on-screen form), one recording per
 *   stimulus and participant item.
 * - 'raw': each uses the name the imported file gave it (the stimulus and
 *   participant rows the recording was imported under), and every label the
 *   file gave the segment is listed individually (outlines do not count here).
 *
 * Every row ends with who classified its recording's eye movements
 * (`classifiedby`): "Tobii Pro Lab", "GazePlotter I-VT", "GazePlotter I2MC".
 *
 * `keepAoiNames` narrows the AOI column to AOIs with those DISPLAYED names, in
 * both modes, as an AOI selection does: every segment stays, and one left with
 * no kept AOI reads as no AOI.
 */
const segmentRows = (
  data: DataType,
  { stimulusIds, participantIds, filterCategoryIds, keepAoiNames, naming }: SegmentSelection
): RowSource => sink => {
  const displayed = naming !== 'raw'

  const { stimuli, participants, categories } = data
  const cells = new CellView(data.evidence, stimuli, participants, data.media)
  const includeSpatial = hasPoints(data)
  const classifiedBy = classifiedByRecording(data.evidence, data.classification)
  // Displayed mode writes the counted AOIs (outlines included) by slot; raw
  // mode the file's own strings: every file part resolves to itself.
  const hits = new HitIndex(cells, data.evidence, data.aois, data.media)
  const rowHits = new RowHits()
  const { aois } = data
  const { parts } = aois
  const aoiNames = aois.list.map(entry => entry.name)
  const rawSlots = itemSlotsOf(Int32Array.from(parts.partKind, (kind, p) => (kind === PART_FILE ? p : -1)), null)
  /** A file part's AOI name on a stimulus, '' for none. */
  const aoiOfPart = (s: number, p: number) => {
    const id = parts.itemOf(s, p)
    return aois.parts.isItem(id) ? aois.parts.itemName[id] : ''
  }

  // A segment's category is a part: its type's name, or the file's name for it.
  const categoryName = (categoryId: number): string => {
    if (!categories.isPart(categoryId)) return String(categoryId)
    return displayed ? (categories.itemName[categories.partItem[categoryId]] ?? '') : (categories.partName[categoryId] ?? '')
  }

  for (const stimulusIndex of stimuli.order) {
    if (stimulusIds && !stimulusIds.has(stimulusIndex.toString())) continue

    for (const participantIndex of participants.order) {
      if (participantIds && !participantIds.has(participantIndex.toString())) continue
      // Raw names are the rows the recording was imported under.
      const recordingId = cells.recording(stimulusIndex, participantIndex)
      const recording = data.evidence.recordings[recordingId]
      const by = classifiedBy[recordingId] ?? ''
      const stimulusRow = cells.sourceStimulus(stimulusIndex, participantIndex)
      sink.recording(
        displayed || stimulusRow < 0 ? stimuli.itemName[stimulusIndex] : stimuli.partName[stimulusRow],
        displayed || !recording ? participants.itemName[participantIndex] : participants.partName[recording.participant]
      )
      const itemToSlot = displayed ? hits.remap(stimulusIndex) : rawSlots
      // Built for this cell only and dropped after it: live memory stays about one cell.
      const block = hits.block(stimulusIndex, participantIndex, false)
      const r0 = cells.rowStart(stimulusIndex, participantIndex)
      const r1 = cells.rowEnd(stimulusIndex, participantIndex)
      for (let row = r0; row < r1; row++) {
        const start = cells.startMs[row]
        const end = cells.endMs[row]
        const category = cells.category[row]

        // The filter holds eye-movement types (items); a segment's category is a part of one.
        if (filterCategoryIds && !filterCategoryIds.has(categories.isPart(category) ? categories.partItem[category] : category)) continue

        rowHits.resolve(block, row - r0, itemToSlot, start, end, start, end)
        const ids = rowHits.slots.slice(0, rowHits.count).sort((a, b) => a - b)
        const names = displayed
          ? ids.map(slot => aoiNames[slot]).filter(name => !keepAoiNames || keepAoiNames.has(name))
          : ids.filter(p => !keepAoiNames || keepAoiNames.has(aoiOfPart(stimulusIndex, p))).map(p => parts.partName[p])

        const spatial = cells.point(row)

        // '|' is the import's multi-AOI separator (custom CSV), so the file re-imports.
        const out: (number | string)[] = [start, end - start, categoryName(category), names.join('|')]
        if (includeSpatial) out.push(spatial ? spatial.x : '', spatial ? spatial.y : '')
        out.push(by)
        sink.row(out)
      }
    }
  }
}

/** Whether some row has a gaze point (capability `gazePositions` somewhere): then every file has x and y columns. */
function hasPoints(data: DataType): boolean {
  const { x, y } = data.evidence.segments
  return !!x && !!y && x.some(v => !Number.isNaN(v))
}

/** Which segments a segment table holds (item ids; unset = all), and how it names and writes them. */
export type SegmentSelection = {
  stimulusIds?: ReadonlySet<string>
  participantIds?: ReadonlySet<string>
  /** Eye-movement types (items) whose segments are kept. */
  filterCategoryIds?: ReadonlySet<number>
  /** Displayed AOI names the AOI column keeps. */
  keepAoiNames?: ReadonlySet<string>
  naming?: ExportNaming
}

/** The exported segments, one recording at a time. */
export function segmentTable(data: DataType, selection: SegmentSelection = {}): ExportTable {
  return {
    header: [...(hasPoints(data) ? BATCH_HEADER_WITH_SPATIAL : BATCH_HEADER), CLASSIFIED_BY],
    rows: segmentRows(data, selection),
  }
}
