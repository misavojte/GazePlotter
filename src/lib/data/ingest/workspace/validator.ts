import type { DataType, RawIngestPayload } from '$lib/data/types'
import type { Evidence, FeatureFlags } from '$lib/data/evidence/types'
import { cellRecordingTable } from '$lib/data/evidence/store'
import { samplesProblem } from '$lib/data/evidence/samples'
import { AoiTable } from '$lib/data/aois/table'
import { isAoiFileJson, readAoiFile } from '$lib/data/aois/aoiFile'
import { packedOf, type PackedTracks } from '$lib/data/aois/tracks'
import { DEFAULT_NO_AOI_TREATMENT, FIXATION_CATEGORY_ID } from '$lib/data/types'
import { EventStore, readCells, readCovers, type EventEntry } from '$lib/data/events/store'
import { PartTable } from '$lib/data/parts/table'
import { readLibraryOf, type LibraryKey } from '$lib/data/libraries'
import { NO_RECIPES, readRecipes, type IntervalRecipes } from '$lib/data/events/intervals'
import { NO_COLUMNS, type Columns } from '$lib/data/variables/column'
import { readColumns } from '$lib/data/variables/file'
import { MediaTable, readMedia } from '$lib/data/media/table'
import { field, fieldsOf } from '$lib/data/fields'
import { categoryPatch, readClassifier } from '$lib/data/eyeMovements/methods'
import type { Classifier } from '$lib/data/eyeMovements/setting'
import { isDerivedSet } from '$lib/data/evidence/store'

function refuse(what: string): never {
  throw new Error(`Invalid workspace file: ${what}`)
}

/**
 * The classification setting of a file: absent or null for the files' own;
 * anything else damaged is refused. A file of a 2.0 test build (its field
 * `ivt`) is refused: the format was never released, so no reader keeps it.
 */
function classificationOf(data: RawIngestPayload): Classifier | null {
  if (data.ivt !== undefined) throw new Error('Saved by a 2.0 test build. Import the source files again.')
  if (data.classification === undefined || data.classification === null) return null
  const setting = readClassifier(data.classification)
  if ('problem' in setting) refuse(`the classification setting is damaged: ${setting.problem}`)
  return setting
}

/** A library: as handed over in memory, or read from its file form. */
const libraryOf = (key: LibraryKey, value: unknown): PartTable => (value instanceof PartTable ? value : readLibraryOf(key, value))

/**
 * The event store: as handed over in memory, or read from its form
 * (`EventsForm`). Refused when a cell names a channel that is not a part,
 * or a row the axes do not have, or two entries share an id.
 */
function eventsOf(value: unknown, channels: PartTable, stimuli: number, participants: number): EventStore {
  const participant = (p: number) => Number.isInteger(p) && p >= 0 && p < participants
  const valid = (s: number, part: number, p: number) => Number.isInteger(s) && s >= 0 && s < stimuli && participant(p) && channels.isPart(part)
  const store = value instanceof EventStore ? value : value == null ? EventStore.empty() : storeOfForm(value, valid, participant)
  if (!(value instanceof EventStore)) return store
  for (const cells of store.entries) {
    for (let c = 0; c < cells.part.length; c++) if (!valid(cells.stimulus[c], cells.part[c], cells.participant[c])) refuse('the events name a stimulus, participant or channel the workspace does not have')
    if (!cells.covers.every(participant)) refuse('the events cover a participant the workspace does not have')
  }
  return store
}

function storeOfForm(value: unknown, valid: (s: number, part: number, p: number) => boolean, participant: (p: number) => boolean): EventStore {
  const form = fieldsOf(value)
  const list: unknown = form?.entries
  if (!form || !Array.isArray(list)) return refuse('the events are not a list of entries')
  const ids = new Set<number>()
  const entries = list.map((raw): EventEntry => {
    const id = field(raw, 'id')
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || ids.has(id)) return refuse('an event entry has no id of its own')
    ids.add(id)
    const cells = readCells(raw, valid)
    if (!cells) return refuse('an event entry names a stimulus, participant or channel the workspace does not have, or its columns disagree')
    const covers = readCovers(Object(raw), cells, participant)
    if (!covers) return refuse('an event entry covers a participant the workspace does not have')
    return { ...cells, id, covers }
  })
  return new EventStore(entries.sort((a, b) => a.id - b.id))
}

/** The interval recipes: a column of the channels library's file form, or handed over in memory beside a table. */
function recipesOf(data: RawIngestPayload, channels: PartTable): IntervalRecipes {
  if (data.channels instanceof PartTable) return data.intervalRecipes ?? NO_RECIPES
  return data.channels == null ? NO_RECIPES : readRecipes(Reflect.get(Object(data.channels), 'recipes'), channels)
}

/** The participants' variables: in the participants library's file form, or handed over in memory beside a table. */
function variablesOf(data: RawIngestPayload, participants: PartTable): Columns {
  if (data.participants instanceof PartTable) return data.participantsVariables ?? NO_COLUMNS
  return readColumns(field(data.participants, 'variables'), participants)
}

/** Each pair of a stimulus and a participant gathers one recording: two in one pair are refused. */
function assertGatherable(evidence: Evidence, stimuli: PartTable, participants: PartTable): void {
  const byRow = cellRecordingTable(evidence, stimuli.partIds, participants.partIds)
  const s = stimuli.members
  const p = participants.members
  for (const si of stimuli.order)
    for (const pi of participants.order) {
      let found = 0
      for (let a = s.start[si]; a < s.start[si + 1]; a++)
        for (let b = p.start[pi]; b < p.start[pi + 1]; b++) if (byRow[s.parts[a] * participants.partIds + p.parts[b]] >= 0) found++
      if (found > 1) refuse(`${participants.itemName[pi]} has two recordings on ${stimuli.itemName[si]}`)
    }
}

/** The AOI file form as a reader hands it over: the JSON and the outline table, if any. */
const fileFormOf = (value: unknown): { json: unknown; tracks: PackedTracks | null } | null => {
  if (isAoiFileJson(value)) return { json: value, tracks: null }
  const json = field(value, 'json')
  const tracks = field(value, 'tracks')
  return isAoiFileJson(json) ? { json, tracks: field(tracks, 'part') instanceof Uint32Array ? packedOf(name => field(tracks, name)) : null } : null
}

/**
 * The media tables: as handed over in memory, or read from their file form
 * (`MediaForm`). The per-stimulus maps of builds before the tables
 * (`stimuliMedia`, `stimuliGeometry`) are refused: a version 7 file holding
 * them was written by a test build, and version 6 files are migrated.
 */
function mediaOf(data: RawIngestPayload, stimuli: number, recordings: number): MediaTable {
  if (Reflect.has(data, 'stimuliMedia') || Reflect.has(data, 'stimuliGeometry')) refuse('pictures and videos are in the form of a test build; open the file in the build that saved it and attach them again')
  if (data.media instanceof MediaTable) return data.media
  try {
    return readMedia(data, stimuli, recordings)
  } catch (error) {
    refuse(error instanceof Error ? error.message : 'the pictures and videos cannot be read')
  }
}

/** The AOI table: as handed over in memory, or read from its file form. */
function aoiTableOf(value: unknown, stimuli: number, media: MediaTable): AoiTable {
  if (value instanceof AoiTable) return value
  const form = fileFormOf(value)
  if (!form) refuse('aois is not an AOI table')
  return readAoiFile(form.json, form.tracks, stimuli, media)
}

/** The evidence as columns of the right types and lengths; anything else is refused. */
function isEvidence(value: unknown): value is Evidence {
  if (typeof value !== 'object' || value === null) return false
  const seg: unknown = Reflect.get(value, 'segments')
  const given: unknown = Reflect.get(value, 'given')
  if (typeof seg !== 'object' || seg === null || typeof given !== 'object' || given === null) return false
  const lists = ['recordings', 'unitSets', 'importRecords', 'givenSources', 'samples', 'passthrough', 'passthroughColumns']
  return (
    lists.every(key => Array.isArray(Reflect.get(value, key))) &&
    Reflect.get(seg, 'rowStart') instanceof Uint32Array &&
    Reflect.get(seg, 'startUs') instanceof Float64Array &&
    Reflect.get(seg, 'endUs') instanceof Float64Array &&
    Reflect.get(seg, 'category') instanceof Uint32Array &&
    Reflect.get(seg, 'unitSetRuns') instanceof Uint32Array &&
    Reflect.get(given, 'rowStart') instanceof Uint32Array &&
    Reflect.get(given, 'label') instanceof Uint32Array
  )
}

/** The row ranges size every loop over the columns: damaged ranges would otherwise hang a reader. */
function assertEvidenceAgrees(evidence: Evidence, stimuli: number, participants: number): void {
  const { segments: seg, given } = evidence
  const rows = seg.startUs.length
  const sameLength = (a: { length: number } | null) => a === null || a.length === rows
  let consistent =
    seg.rowStart.length === evidence.recordings.length + 1 &&
    seg.endUs.length === rows &&
    seg.category.length === rows &&
    sameLength(seg.x) &&
    sameLength(seg.y) &&
    given.rowStart.length === evidence.givenSources.length + 1 &&
    given.startUs.length === given.label.length &&
    given.endUs.length === given.label.length
  for (let i = 0; consistent && i + 1 < seg.rowStart.length; i++) consistent = seg.rowStart[i] <= seg.rowStart[i + 1]
  consistent &&= seg.rowStart[seg.rowStart.length - 1] <= rows
  for (let i = 0; consistent && i + 1 < given.rowStart.length; i++) consistent = given.rowStart[i] <= given.rowStart[i + 1]
  consistent &&= given.rowStart[given.rowStart.length - 1] <= given.label.length
  consistent &&= evidence.recordings.every(
    (r, id) =>
      r.id === id &&
      Number.isInteger(r.participant) &&
      r.participant >= 0 &&
      r.participant < participants &&
      r.sections.every(section => Number.isInteger(section.stimulus) && section.stimulus >= 0 && section.stimulus < stimuli)
  )
  consistent &&= evidence.givenSources.every(source => source.recording >= 0 && source.recording < evidence.recordings.length)
  // Vendor strings once per import; declared pairs point at one of them and at a stimulus.
  consistent &&= evidence.importRecords.every(record => {
    const labels = record.labels ?? []
    const pairs = record.declared ?? []
    if (!Array.isArray(labels) || !labels.every(l => typeof l === 'string') || !Array.isArray(pairs) || pairs.length % 2 !== 0) return false
    for (let i = 0; i < pairs.length; i += 2) {
      const [label, stimulus] = [pairs[i], pairs[i + 1]]
      if (!Number.isInteger(label) || label < 0 || label >= labels.length || !Number.isInteger(stimulus) || stimulus < 0 || stimulus >= stimuli) return false
    }
    return true
  })
  // Each run of rows names a unit set: a reader picks one set a recording by it.
  for (let i = 0; consistent && i + 2 < seg.unitSetRuns.length; i += 3) {
    consistent = seg.unitSetRuns[i] <= seg.unitSetRuns[i + 1] && seg.unitSetRuns[i + 1] <= rows && seg.unitSetRuns[i + 2] < evidence.unitSets.length
  }
  if (!consistent) refuse('the recordings do not match their rows, stimuli and participants')
  const samples = samplesProblem(evidence)
  if (samples) refuse(samples)
  try {
    cellRecordingTable(evidence, stimuli, participants)
  } catch {
    refuse('two recordings hold one participant on one stimulus')
  }
}

/**
 * Normalizes and validates the data structure.
 * Ensures required fields exist and segments are properly formatted and sorted.
 */
export function processAndValidateData(
  data: RawIngestPayload
): DataType {
  const participants = libraryOf('participants', data.participants)
  const participantsVariables = variablesOf(data, participants)
  const stimuli = libraryOf('stimuli', data.stimuli)
  const classification = classificationOf(data)
  const types = data.categories == null ? libraryOf('categories', { items: [], parts: [[]] }) : libraryOf('categories', data.categories)
  // A study with a method set has every type its rows take.
  const methodTypes = classification ? categoryPatch(types, classification) : null
  const categories = methodTypes ? types.apply(methodTypes) : types
  const channels = data.channels == null ? libraryOf('channels', { items: [], parts: [[], []] }) : libraryOf('channels', data.channels)
  // Fixation (part 0) is the baseline every AOI number scans: it counts for itself alone.
  if (categories.isPart(FIXATION_CATEGORY_ID) && categories.partsOf(categories.partItem[FIXATION_CATEGORY_ID]).length > 1)
    refuse('the fixation type is joined with another type')
  const intervalRecipes = recipesOf(data, channels)
  const events = eventsOf(data.events, channels, stimuli.partIds, participants.partIds)

  // The evidence (the migration chain moved older segments here)
  if (data.evidence === undefined) refuse('segments are missing')
  const evidence = data.evidence
  if (!isEvidence(evidence)) refuse('the recordings are not a binary table')
  assertEvidenceAgrees(evidence, stimuli.partIds, participants.partIds)
  // Rows made in the app without the setting that made them would be eye movements of no stated method.
  if (!classification && evidence.unitSets.some(isDerivedSet)) refuse("it holds GazePlotter's eye movements without the classification setting that made them")
  assertGatherable(evidence, stimuli, participants)
  const media = mediaOf(data, stimuli.partIds, evidence.recordings.length)
  // Outlines sit on media: read after them.
  const aois = aoiTableOf(data.aois, stimuli.partIds, media)

  // Feature flags as glTF's: lists of names, or none.
  const flags: unknown = data.flags
  const names = (v: unknown): string[] | null => (Array.isArray(v) && v.every(n => typeof n === 'string') ? v.map(String) : null)
  let checkedFlags: FeatureFlags | undefined
  if (flags !== undefined) {
    const features = names(field(flags, 'features'))
    const requires = names(field(flags, 'requires'))
    if (!features || !requires) refuse('flags are not lists of feature names')
    checkedFlags = { features, requires }
  }

  const { aois: _aois, evidence: _evidence, events: _events, participants: _p, participantsVariables: _variables, stimuli: _s, categories: _c, channels: _ch, intervalRecipes: _recipes, classification: _classification, ivt: _ivt, flags: _flags, segments: _segments, spatialData: _spatial, capabilities: _caps, media: _media, mediaFiles: _files, mappings: _mappings, mediaFrames: _frames, ...rest } = data
  return {
    ...rest,
    isOrdinalOnly: rest.isOrdinalOnly ?? false,
    aois,
    participants,
    participantsVariables,
    stimuli,
    categories,
    channels,
    intervalRecipes,
    classification,
    events,
    evidence,
    media,
    ...(checkedFlags ? { flags: checkedFlags } : {}),
    noAoiTreatment: rest.noAoiTreatment ?? { ...DEFAULT_NO_AOI_TREATMENT },
    participantsSelections: rest.participantsSelections ?? [],
    metricInstances: rest.metricInstances ?? [],
  }
}
