import { type DataType } from '$lib/data/types'
import { AoiGroupReader, BinaryBufferReader, FIXATION_CATEGORY_ID } from '$lib/data/binary'
import { getAoiRaw, getCategoryRaw } from '$lib/data/engine/utils/interpreters'
import type { ExportNaming } from '../types'
import {
  type CsvFormatOptions,
  resolveCsvFormatOptions,
  formatNumberForCsv,
} from '../encoders/csv'
import { batchCsvs, unifiedCsv, type RowSource } from './utils'

const BATCH_HEADER = ['timestamp', 'duration', 'eyemovementtype', 'AOI']

const BATCH_HEADER_WITH_SPATIAL = [...BATCH_HEADER, 'x', 'y']

/**
 * The segments as CSV rows, written straight from the binary store one
 * recording at a time (stimulus, then participant): no row is kept.
 *
 * `naming` selects how categories and AOIs are named:
 * - 'displayed' (default): the eye movement type and AOIs use their displayed
 *   names, and AOIs are grouped + deduplicated by displayed name (the on-screen
 *   form). Hidden AOIs are excluded.
 * - 'raw': the eye movement type and AOIs use their original imported names, and
 *   every AOI the segment references is listed individually (no grouping, hidden
 *   AOIs included).
 *
 * `keepAoiNames` narrows the AOI column to AOIs with those DISPLAYED names, in
 * both modes, as an AOI selection does: every segment stays, and one left with
 * no kept AOI reads as no AOI.
 */
const segmentRows = (
  data: DataType,
  stimulusIds: Set<string> | undefined,
  participantIds: Set<string> | undefined,
  filterCategoryIds: Set<number> | boolean | undefined,
  keepAoiNames: ReadonlySet<string> | undefined,
  options: CsvFormatOptions | undefined,
  naming: ExportNaming
): RowSource => sink => {
  const displayed = naming !== 'raw'
  const { decimalSeparator } = resolveCsvFormatOptions(options)
  const number = (value: number) => formatNumberForCsv(value, decimalSeparator)

  let activeCategoryIds: Set<number> | null = null
  if (typeof filterCategoryIds === 'boolean') {
    if (filterCategoryIds) {
      activeCategoryIds = new Set([FIXATION_CATEGORY_ID])
    }
  } else if (filterCategoryIds) {
    activeCategoryIds = filterCategoryIds
  }

  const includeSpatial = data.capabilities.spatial
  const reader = new BinaryBufferReader(data.segments)
  // Grouping (merge AOIs by displayed name, drop hidden) is a displayed-mode
  // concern only — raw mode reads the segment's stored AOI ids directly.
  const aoiGroupReader = displayed ? new AoiGroupReader(reader) : null
  if (aoiGroupReader) aoiGroupReader.updateMap(data)
  const aoiBuffer = displayed ? new Uint16Array(32) : null

  const categoryName = (categoryId: number): string => {
    if (!data.categories.data[categoryId]) return String(categoryId)
    const category = getCategoryRaw(categoryId, data)
    return displayed ? category.displayedName : category.originalName
  }

  for (
    let stimulusIndex = 0;
    stimulusIndex < data.segments.stimuliCount;
    stimulusIndex++
  ) {
    const stimulusName = displayed
      ? (data.stimuli.data[stimulusIndex][1] ?? data.stimuli.data[stimulusIndex][0])
      : data.stimuli.data[stimulusIndex][0]
    const stimulusId = stimulusIndex.toString() // id is index

    if (stimulusIds && !stimulusIds.has(stimulusId)) continue

    for (
      let participantIndex = 0;
      participantIndex < data.participants.data.length;
      participantIndex++
    ) {
      // id is index, mirroring the stimulus filter above
      if (participantIds && !participantIds.has(participantIndex.toString()))
        continue
      sink.recording(
        stimulusName,
        displayed
          ? (data.participants.data[participantIndex][1] ?? data.participants.data[participantIndex][0])
          : data.participants.data[participantIndex][0]
      )
      reader.forEachSegment(stimulusIndex, participantIndex, segmentIndex => {
        const start = reader.getSegmentStart(segmentIndex)
        const end = reader.getSegmentEnd(segmentIndex)
        const category = reader.getSegmentCategory(segmentIndex)

        if (activeCategoryIds && !activeCategoryIds.has(category)) return

        let aoiNames: string[] | null
        if (aoiGroupReader && aoiBuffer) {
          const aoiCount = aoiGroupReader.getSegmentAoisUniqueDirect(
            segmentIndex,
            stimulusIndex,
            aoiBuffer
          )
          const names = Array.from(
            { length: aoiCount },
            (_, index) =>
              getAoiRaw(stimulusIndex, aoiBuffer[index], data).displayedName
          ).filter(name => !keepAoiNames || keepAoiNames.has(name))
          aoiNames = names.length > 0 ? names : null
        } else {
          const names = Array.from(reader.getRawAois(segmentIndex), id =>
            getAoiRaw(stimulusIndex, id, data)
          )
            .filter(aoi => !keepAoiNames || keepAoiNames.has(aoi.displayedName))
            .map(aoi => aoi.originalName)
          aoiNames = names.length > 0 ? names : null
        }

        const spatial = reader.getSegmentSpatial(segmentIndex)

        // '|' is the import's multi-AOI separator (custom CSV), so the file re-imports.
        const cells = [number(start), number(end - start), categoryName(category), aoiNames ? aoiNames.join('|') : '']
        if (includeSpatial) cells.push(spatial ? number(spatial.x) : '', spatial ? number(spatial.y) : '')
        sink.row(cells)
      })
    }
  }
}

const header = (data: DataType) => (data.capabilities.spatial ? BATCH_HEADER_WITH_SPATIAL : BATCH_HEADER)

/** One CSV of every exported segment. */
export function generateUnifiedCsv(
  data: DataType,
  stimulusIds?: Set<string>,
  participantIds?: Set<string>,
  filterCategoryIds?: Set<number> | boolean,
  keepAoiNames?: ReadonlySet<string>,
  options?: CsvFormatOptions,
  naming: ExportNaming = 'displayed'
): Blob {
  const rows = segmentRows(data, stimulusIds, participantIds, filterCategoryIds, keepAoiNames, options, naming)
  return unifiedCsv(header(data), rows, options)
}

/** One CSV per participant/stimulus recording, for the ZIP export. */
export function generateMetadataForBatchCsv(
  data: DataType,
  stimulusIds?: Set<string>,
  participantIds?: Set<string>,
  filterCategoryIds?: Set<number> | boolean,
  keepAoiNames?: ReadonlySet<string>,
  options?: CsvFormatOptions,
  naming: ExportNaming = 'displayed'
): { fileName: string; content: Blob }[] {
  const rows = segmentRows(data, stimulusIds, participantIds, filterCategoryIds, keepAoiNames, options, naming)
  return batchCsvs(header(data), rows, options)
}
