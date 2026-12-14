import { writeAoiFile } from '$lib/data/aois/aoiFile'
import { unpackRows } from '$lib/data/aois/tracks'
import { plain } from './outlines'
/**
 * Shared full-DataType fixture. ONE place owns the
 * DataType literal SHAPE (same rationale as testEngine.ts), so a schema change
 * is an edit here instead of in six hand-rolled per-file fixtures. Defaults
 * are derived from the `segments` dimensions (stimuli S0..Sn−1, participants
 * P0..Pn−1, one AOI 'A' per stimulus, empty events); a test overrides only
 * what its pin is about.
 */
import { aoisFromRows } from './aoiTable'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { EventStore } from '$lib/data/events/store'
import { PartTable } from '$lib/data/parts/table'
import { MediaTable } from '$lib/data/media/table'
import { nestedOccurrences, tableOfNames } from './libraryTables'
import { evidenceOf, nestedOf, nestedPointsOf } from './evidenceFixtures'
import { createDefaultMetricInstances } from '$lib/metrics/instances'
import type { DataType, StoredSelection } from '$lib/data/types'

/**
 * Build a DataType over nested `segments[stimulus][participant][segment]`
 * rows of `[start, end, categoryId, ...rawAoiIds]`.
 */
export function makeDataType(
  segments: number[][][][],
  over: Partial<DataType> = {},
  /** AOI rows per stimulus, written the v6 way (`aoisFromRows`); default one AOI 'A' per stimulus. */
  aoi: { rows?: readonly (readonly (readonly string[] | null)[])[]; orders?: readonly (readonly number[])[]; selections?: StoredSelection<string>[] } = {}
): DataType {
  const stimulusCount = segments.length
  const participantCount = Math.max(0, ...segments.map(s => s.length))
  return {
    isOrdinalOnly: false,
    stimuli: tableOfNames(Array.from({ length: stimulusCount }, (_, i) => `S${i}`)),
    participants: tableOfNames(Array.from({ length: participantCount }, (_, i) => `P${i}`)),
    participantsSelections: [],
    metricInstances: createDefaultMetricInstances(),
    categories: tableOfNames(['Fixation'], ['#000000']),
    noAoiTreatment: { displayedName: 'No AOI', color: '#cbd5e1' },
    ...aoisFromRows(aoi.rows ?? Array.from({ length: stimulusCount }, () => [['A', 'A', '#ff0000']]), aoi.orders ?? [], evidenceOf(segments), { selections: aoi.selections }),
    channels: PartTable.empty(),
    events: EventStore.empty(),
    intervalRecipes: new Map(),
    classification: null,
    media: MediaTable.empty(),
    ...over,
  }
}

/** Nested segment form of a DataType's evidence (for structural pins). */
export const nestedSegments = (d: DataType): number[][][][] =>
  nestedOf(d.evidence, d.stimuli, d.participants)

/**
 * Compare DataTypes by their nested segment form (the evidence is otherwise
 * opaque typed arrays) and their AOIs by the file form (names and positions,
 * as a save writes them); everything else compares structurally.
 */
export const normalizeSegments = (d: DataType) => {
  const { evidence, aois, participants, stimuli, categories, channels, events, ...rest } = d
  const file = writeAoiFile(aois, medium => medium)
  return {
    ...rest,
    // Live items and parts by id (a removed one's tombstone is not what a library holds).
    participants: liveView(participants),
    stimuli: liveView(stimuli),
    categories: liveView(categories),
    channels: liveView(channels),
    // What counts, nested per stimulus row.
    occurrences: nestedOccurrences(events, stimuli.partIds, participants.partIds),
    aois: { ...file.json, tracks: unpackRows(file.tracks).map(row => [row.medium, row.part, plain(row.outline)]) },
    evidence: { importRecords: evidence.importRecords },
    segments: nestedSegments(d),
    points: evidence.segments.x ? nestedPointsOf(evidence, d.stimuli, d.participants) : null,
  }
}

/** A library as it reads: its items in order with their parts, and every live part. */
export const liveView = (table: PartTable) => ({
  items: Array.from(table.order, id => [id, table.itemName[id], table.itemColor[id], table.partsOf(id)]),
  parts: Array.from({ length: table.partIds }, (_, p) => (table.isPart(p) ? [p, table.partKind[p], table.partName[p], table.partItem[p]] : null)).filter(p => p !== null),
})

/** Nested segment form of an engine's current dataset. */
export function engineNestedSegments(engine: DataEngine): number[][][][] {
  const data = engine.toDataType()
  if (!data) throw new Error('no dataset')
  return nestedSegments(data)
}
