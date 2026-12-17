import type { StoredSelection } from '$lib/data/types'
import { cellRecordingTable, isDerivedSet, joinEvidence, rowRanges } from '$lib/data/evidence/store'
import type { Evidence, SampleRecord } from '$lib/data/evidence/types'
import { gazeColumns, readSamples } from '$lib/data/evidence/samples'
import type { EventStore } from '$lib/data/events/store'
import { mergeAoiTables } from '$lib/data/aois/catalog'
import type { AoiTable } from '$lib/data/aois/table'
import { NONE, mergeParts, nameKey, sameNamedPart, type PartTable } from '$lib/data/parts/table'
import { relead } from '$lib/data/parts/library'
import { matchRows, splitNames } from './matchRows'
import { freeOfSelections, mergeColumns } from '$lib/data/variables/merge'
import { SHARED, type MediaFileRecord, type MediaTable } from '$lib/data/media/table'
import { CHANNEL_INTERVAL, LIBRARIES, type LibraryKey } from '$lib/data/libraries'
import { withFreeSuffix } from '$lib/shared/namePattern'
import type { IngestResult } from '../kernel/result'
import { EVERY, gazeSources, typedRows, type CoordinatesRecord, type ScreenRecord } from '$lib/data/media/screens'
import { planCoordinates, planScreens } from '$lib/data/media/screenChange'
import { CellView } from '$lib/data/engine/cellView'
import { CLASSIFIERS, categoryPatch, classifiable, classifierLabel, derivedSetName, sameRows } from '$lib/data/eyeMovements/methods'
import type { Classifier } from '$lib/data/eyeMovements/setting'
import { derivedRecordings, replaceDerivedRows } from '$lib/data/evidence/derivedRows'
import { FIXATION_CATEGORY_ID } from '$lib/data/binary/schema'
import { countText } from '$lib/shared/format'

type Workspace = Extract<IngestResult, { kind: 'workspace' }>

/**
 * One file's evidence as the combine joins it: its ids mapped into the
 * combined ones (identity for the base).
 */
type EvidencePart = Parameters<typeof joinEvidence>[0][number]

const identity = (id: number) => id

/** Whether a recording holds participant `p` on stimulus `s` with rows. */
function recordedCells(evidence: Evidence, stimuli: number, participants: number): (s: number, p: number) => boolean {
  const table = cellRecordingTable(evidence, stimuli, participants)
  return (s, p) => {
    const id = s >= 0 && s < stimuli && p >= 0 && p < participants ? table[s * participants + p] : -1
    return id >= 0 && evidence.segments.rowStart[id + 1] > evidence.segments.rowStart[id]
  }
}

/**
 * The (stimulus row, participant row) pairs any event entry names, as
 * `"s p"`: those holding an occurrence, and those a deletion emptied, so an
 * incoming deletion never reaches the other file's recording.
 */
function occurringCells(store: EventStore): Set<string> {
  const out = new Set<string>()
  for (const cells of store.entries) for (let c = 0; c < cells.part.length; c++) out.add(`${cells.stimulus[c]} ${cells.participant[c]}`)
  return out
}

/**
 * A library of the base joined with an incoming one (`mergeParts`): items by
 * name, the base's record winning; parts as `partOf` says (`matchRows` for
 * participants and stimuli, else by kind and name), an incoming part keeping
 * the base's item when both have it. Membership is never decided by
 * the incoming file for a part both have, and no exceptions are made. An
 * incoming item none of whose parts is new is left out; a lead-id library
 * gets its ids from its parts again. Returns the table and incoming part id
 * to combined part id.
 */
function mergeLibrary(
  key: LibraryKey,
  base: PartTable,
  incoming: PartTable,
  partOf: (part: number) => number = sameNamedPart(base, incoming)
): { table: PartTable; partTo: Uint32Array } {
  const { table, partTo } = mergeParts(base, incoming, partOf, s => s, [], false)
  return { table: LIBRARIES[key].ids === 'lead' ? relead(table) : table, partTo }
}

/** The incoming id to combined id of a library's parts, as an array (a dropped part, NONE, keeps its id). */
const remapOf = (partTo: Uint32Array): number[] => Array.from(partTo, (to, id) => (to === NONE ? id : to))

/** The name a row is shown under. */
const rowName = (table: PartTable, row: number): string => table.itemName[table.partItem[row]] ?? table.partName[row] ?? ''

/** A library's item names by name key, written as the library writes them. */
function itemNames(table: PartTable, kind: number | null): Map<string, string> {
  const out = new Map<string, string>()
  for (let part = 0; part < table.partIds; part++) {
    if (!table.isPart(part) || (kind !== null && table.partKind[part] !== kind)) continue
    const name = table.itemName[table.partItem[part]] ?? table.partName[part]
    if (name) out.set(nameKey(name), name)
  }
  return out
}

/**
 * The names that are a stimulus in one workspace and an interval channel in
 * the other (a 1.x reading of interval markers as stimuli beside a reading of
 * them as intervals): the two stay apart, which the record says once a name.
 */
function stimulusIntervalClashes(a: Workspace['data'], b: Workspace['data']): string[] {
  const out: string[] = []
  for (const [stimuli, channels] of [
    [a.stimuli, b.channels],
    [b.stimuli, a.channels],
  ]) {
    const intervals = itemNames(channels, CHANNEL_INTERVAL)
    for (const [key, name] of itemNames(stimuli, null)) if (intervals.has(key)) out.push(name)
  }
  return out
}

/**
 * Several saved workspaces as one: separate data collections of one study.
 * The four libraries join items by name and parts by kind and name
 * (`mergeLibrary`): an eye-movement type or event channel recorded under the
 * same name in two files is one part, a participant or stimulus too, unless
 * the files gave that name two names (map.png, shown as Pre and as Post):
 * then they stay apart, which a warning says (`matchRows`). The
 * participants' variables join by name, the base's value of a participant
 * winning, which a warning says too (`mergeColumns`). An incoming item
 * named like a base item is that item, said where only one of the two was
 * given the name. AOIs join by name and
 * their parts by kind and name, the base's AOI (colour, counting source,
 * place) winning (`mergeAoiTables`); import records are carried verbatim, so
 * no given span is relabelled. The earliest collection (by when its data was
 * parsed, whatever the upload order) is the base: its ids, names, layout and
 * settings stay as they were, and later collections follow it. A (stimulus,
 * participant) pair held by two files is refused, never overwritten or
 * concatenated; so is one recording held twice under two names
 * (`assertNotTwice`).
 */
export async function combineWorkspaces(
  files: { name: string; workspace: IngestResult }[],
  /**
   * `first`: the first is the base whatever the dates say (a study and the
   * recordings added to it). `reimport`: the later files are fresh imports,
   * whose AOI names decide nothing and follow the base's parts.
   */
  { base: chosen, reimport = false }: { base?: 'earliest' | 'first'; reimport?: boolean } = {}
): Promise<Workspace> {
  const checked = files.map(({ name, workspace }) => {
    if (workspace.kind !== 'workspace') throw new Error(`${name} is not a GazePlotter workspace`)
    return { name, workspace }
  })
  const [first, ...rest] = chosen === 'first' ? checked : checked.sort((a, b) => compareParseDates(a.workspace, b.workspace))
  const base = first.workspace
  const data = base.data
  // Each file's evidence with its id maps; joined once, after every file.
  const parts: EvidencePart[] = [
    { evidence: data.evidence, participantOf: identity, stimulusOf: identity, categoryOf: identity, fileOf: identity, keep: () => true },
  ]
  // Each later file's media, placed once the recordings are joined: own media follow their recording.
  const pending: { name: string; media: MediaTable; stimuli: PartTable; aois: AoiTable; decides: boolean; stim: number[]; fileTo: Map<number, number>; part: number }[] = []
  // The combined row cells with a recording or an occurrence.
  const held = new Set<string>()
  const baseRecorded = recordedCells(data.evidence, data.stimuli.partIds, data.participants.partIds)
  for (let s = 0; s < data.stimuli.partIds; s++)
    for (let p = 0; p < data.participants.partIds; p++) if (baseRecorded(s, p)) held.add(`${s} ${p}`)
  // Each file's event entries follow the base's, rows and channel parts remapped into the combined ones.
  let events = data.events
  // What an earlier combine of this upload said is still true.
  const warnings: string[] = [...(base.warnings ?? [])]
  const mediaBlobs = { ...base.mediaBlobs }
  // Each file's reads follow the base's: every workspace keeps the record of what it was read from.
  const reads = [...base.reads]
  // Each part's classification setting and what its recordings hold: one setting a study is settled after the join.
  const settings: PartSetting[] = [partSetting(first.name, data.classification, data.evidence)]
  // Names said once as both a stimulus and an interval.
  const clashes = new Set<string>()

  // The names that stand for two things, read over every file before the first is joined.
  const splitStimuli = splitNames(checked.map(c => c.workspace.data.stimuli))
  const splitParticipants = splitNames(checked.map(c => c.workspace.data.participants))
  // A variable never shares its name with a selection, in whichever file each is.
  const variables = freeOfSelections(
    checked.map(c => c.workspace.data.participantsVariables),
    checked.flatMap(c => c.workspace.data.participantsSelections.map(selection => selection.name))
  )
  warnings.push(...variables.warnings)
  const variableNames = variables.files.flatMap(file => file.columns.map(column => column.name))
  data.participantsVariables = variables.files[0]

  for (const [at, { name, workspace }] of rest.entries()) {
    const inc = workspace.data
    if (inc.isOrdinalOnly !== data.isOrdinalOnly)
      throw new Error(`${first.name} and ${name} cannot combine: only one of them has timing`)

    for (const clash of stimulusIntervalClashes(data, inc)) {
      if (clashes.has(nameKey(clash))) continue
      clashes.add(nameKey(clash))
      warnings.push(`${clash} is a stimulus in one workspace and an event in the other: the two are analyzed apart.`)
    }
    const stimulusRows = matchRows(data.stimuli, inc.stimuli, splitStimuli, { one: 'stimulus', many: 'stimuli' }, name)
    const participantRows = matchRows(data.participants, inc.participants, splitParticipants, { one: 'participant', many: 'participants' }, name)
    warnings.push(...stimulusRows.warnings, ...participantRows.warnings)
    const stimuliMerge = mergeLibrary('stimuli', data.stimuli, stimulusRows.incoming, row => stimulusRows.partOf[row])
    const participantsMerge = mergeLibrary('participants', data.participants, participantRows.incoming, row => participantRows.partOf[row])
    const categoriesMerge = mergeLibrary('categories', data.categories, inc.categories)
    const channelsMerge = mergeLibrary('channels', data.channels, inc.channels)
    const stim = remapOf(stimuliMerge.partTo)
    const part = remapOf(participantsMerge.partTo)
    const cat = remapOf(categoriesMerge.partTo)
    const channel = remapOf(channelsMerge.partTo)
    data.stimuli = stimuliMerge.table
    data.participants = participantsMerge.table
    data.categories = categoriesMerge.table
    data.channels = channelsMerge.table
    const merged = mergeColumns(data.participantsVariables, variables.files[at + 1], participantsMerge.partTo, data.participants, name)
    data.participantsVariables = merged.columns
    warnings.push(...merged.warnings)
    // An incoming interval channel brings its recipe; one the base has by name keeps the base's.
    const recipes = new Map(data.intervalRecipes)
    for (const [p, recipe] of inc.intervalRecipes) if (!recipes.has(channel[p])) recipes.set(channel[p], recipe)
    data.intervalRecipes = recipes

    const baseOccurring = occurringCells(events)
    const incOccurring = occurringCells(inc.events)
    const incRecorded = recordedCells(inc.evidence, inc.stimuli.partIds, inc.participants.partIds)
    for (let s = 0; s < inc.stimuli.partIds; s++) {
      const S = stim[s]
      for (let p = 0; p < inc.participants.partIds; p++) {
        const P = part[p]
        const recorded = incRecorded(s, p)
        if (!recorded && !incOccurring.has(`${s} ${p}`)) continue
        const clash = held.has(`${S} ${P}`) || baseOccurring.has(`${S} ${P}`)
        if (clash) {
          const renamed = (base: PartTable, row: number, own: PartTable, ownRow: number) => nameKey(rowName(base, row)) !== nameKey(rowName(own, ownRow))
          const wayOut = renamed(data.stimuli, S, inc.stimuli, s)
            ? ' If these are two stimuli, rename the stimulus in both files first.'
            : renamed(data.participants, P, inc.participants, p)
              ? ' If these are two participants, rename the participant in both files first.'
              : ''
          throw new Error(
            `${name} and ${first.name} both hold ${rowName(data.participants, P)} on ${rowName(data.stimuli, S)}: a participant's recording of a stimulus is joined to a study once, never twice.${wayOut}`
          )
        }
        if (recorded) held.add(`${S} ${P}`)
      }
    }
    events = inc.events.mapped({ stimulus: s => stim[s], part: c => channel[c], participant: p => part[p] }).after(events)
    // Incoming media files are appended with their bytes; identical files are not shared.
    const fileTo = new Map<number, number>()
    const files: { id: number; row: MediaFileRecord }[] = []
    for (let f = 0; f < inc.media.fileIds; f++) {
      const row = inc.media.fileRecord(f)
      if (!row) continue
      const id = data.media.fileIds + files.length
      fileTo.set(f, id)
      files.push({ id, row })
      const blob = workspace.mediaBlobs?.[f]
      if (blob) mediaBlobs[id] = blob
    }
    if (files.length > 0) data.media = data.media.apply({ files })
    // Media and the outlines on them land once the recordings have their combined ids.
    pending.push({ name, media: inc.media, stimuli: inc.stimuli, aois: inc.aois, decides: !reimport, stim, fileTo, part: parts.length })
    settings.push(partSetting(name, inc.classification, inc.evidence))
    parts.push({
      evidence: inc.evidence,
      participantOf: p => part[p],
      stimulusOf: s => stim[s],
      categoryOf: c => cat[c] ?? c,
      fileOf: f => fileTo.get(f) ?? NONE,
      keep: () => true,
    })

    data.participantsSelections = appendSelections(data.participantsSelections, inc.participantsSelections, id => part[id], variableNames)
    data.stimuliSelections = appendSelections(data.stimuliSelections, inc.stimuliSelections, id => stim[id])
    data.categoriesSelections = appendSelections(data.categoriesSelections, inc.categoriesSelections, id => cat[id])
    data.eventsSelections = appendSelections(data.eventsSelections, inc.eventsSelections)

    const instanceIds = new Map(data.metricInstances.map(i => [i.id, JSON.stringify(i)]))
    for (const instance of inc.metricInstances) {
      const known = instanceIds.get(instance.id)
      if (known === undefined) data.metricInstances.push(instance)
      else if (known !== JSON.stringify(instance)) data.metricInstances.push({ ...instance, id: crypto.randomUUID() })
    }

    // Palettes merge like metric instances: new ids join, a clash with other
    // stops joins under a fresh id, an identical palette is kept once.
    if (inc.palettes?.length) {
      const palettes = [...(data.palettes ?? [])]
      const known = new Map(palettes.map(p => [p.id, JSON.stringify(p)]))
      for (const palette of inc.palettes) {
        const k = known.get(palette.id)
        if (k === undefined) palettes.push(palette)
        else if (k !== JSON.stringify(palette)) palettes.push({ ...palette, id: crypto.randomUUID() })
      }
      data.palettes = palettes
    }

    if (inc.dataExclusions?.length) data.dataExclusions = [...(data.dataExclusions ?? []), ...inc.dataExclusions]

    reads.push(...workspace.reads)
  }

  const joined = joinEvidence(parts)
  // Recordings in order only have no times to tell them by.
  if (!data.isOrdinalOnly) await assertNotTwice(joined.evidence, joined.recordingTo, checked.map(c => c.name), data.stimuli, data.participants)
  if (rest.length > 0) carryScreens(data, joined.evidence, [{ media: data.media, stimuli: data.stimuli, stim: null, part: 0 }, ...pending], joined.recordingTo)
  data.classification = combinedSetting(settings, warnings)
  data.evidence = settleClassification(joined.evidence, joined.recordingTo, settings, data.classification, data, warnings)
  const types = data.classification ? categoryPatch(data.categories, data.classification) : null
  if (types) data.categories = data.categories.apply(types)
  for (const { name, media, aois, decides, stim, fileTo, part } of pending) {
    assertOutlinesFit(data.media, media, aois, stim, joined.recordingTo[part], data.stimuli, `${first.name} and ${name}`)
    const mediumTo = placeMedia(data, media, stim, fileTo, joined.recordingTo[part], mediaBlobs)
    data.aois = mergeAoiTables(data.aois, aois, stim, m => mediumTo.get(m) ?? NONE, decides)
  }
  assertOnePerPair(data.evidence, data.stimuli, data.participants)
  data.events = events
  return {
    ...base,
    data,
    reads,
    ...(checked.some(c => c.workspace.fromV6) ? { fromV6: true } : {}),
    ...(Object.keys(mediaBlobs).length > 0 ? { mediaBlobs } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

/** One combined file's classification setting and what its recordings hold. */
interface PartSetting {
  name: string
  setting: Classifier | null
  /** Some recording has gaze samples. */
  samples: boolean
  /** Some recording has gaze samples and no fixations in its file's rows. */
  rawOnly: boolean
}

function partSetting(name: string, setting: Classifier | null, evidence: Evidence): PartSetting {
  // Per recording, whether its file's rows (not GazePlotter's) hold a fixation.
  const { rowStart, unitSetRuns: runs, category } = evidence.segments
  const fixations = new Uint8Array(evidence.recordings.length)
  let r = 0
  for (let i = 0; i + 2 < runs.length; i += 3) {
    while (r + 1 < rowStart.length - 1 && rowStart[r + 1] <= runs[i]) r++
    if (isDerivedSet(evidence.unitSets[runs[i + 2]])) continue
    for (let row = runs[i]; row < runs[i + 1] && !fixations[r]; row++) if (category[row] === FIXATION_CATEGORY_ID) fixations[r] = 1
  }
  return { name, setting, samples: evidence.samples.length > 0, rawOnly: evidence.samples.some(record => !fixations[record.recording]) }
}

/**
 * The combined study's one setting: the earliest file's that holds gaze
 * samples (a file without them was never offered a choice). When that is
 * the files' own and another file has recordings with samples and no
 * fixations of their own, the earliest method setting wins instead, so no
 * recording with samples is left without fixations; a note says so.
 */
function combinedSetting(parts: readonly PartSetting[], warnings: string[]): Classifier | null {
  const winner = parts.find(p => p.samples)
  if (!winner) return null
  if (winner.setting) return winner.setting
  const raw = parts.find(p => p.rawOnly)
  const method = parts.find(p => p.setting !== null)?.setting ?? null
  if (!raw || !method) return null
  warnings.push(
    `Fixations now come from GazePlotter ${CLASSIFIERS[method.method].name} for every recording with gaze samples, since ${raw.name} has no fixations of its own.`
  )
  return method
}

/**
 * The joined evidence under the study's one setting: GazePlotter's rows of
 * files made with another method, other values or another algorithm version
 * go, so the engine classifies those recordings again on load, as it does
 * recordings with samples and no such rows; the files' sets become one. One
 * report line says how many recordings are classified again.
 */
function settleClassification(
  evidence: Evidence,
  recordingTo: readonly ReadonlyMap<number, number>[],
  parts: readonly PartSetting[],
  setting: Classifier | null,
  { media, stimuli }: Pick<Workspace['data'], 'media' | 'stimuli'>,
  warnings: string[]
): Evidence {
  const held = derivedRecordings(evidence)
  const drop = new Map<number, null>()
  parts.forEach(({ setting: own }, part) => {
    if (sameRows(own, setting)) return
    for (const id of recordingTo[part].values()) if (held[id]) drop.set(id, null)
  })
  const settled = held.some(Boolean) ? replaceDerivedRows(evidence, drop, new Uint32Array(0), setting ? derivedSetName(setting) : '') : evidence
  if (setting) {
    const classified = derivedRecordings(settled)
    const again = classifiable(
      setting,
      gazeSources(settled, media).filter(source => !classified[source.record.recording])
    ).length
    const verb = again === 1 ? 'is' : 'are'
    // Under another build's setting the engine classifies nothing, so those recordings wait for Run again.
    if (again > 0)
      warnings.push(
        setting.version === CLASSIFIERS[setting.method].version
          ? `${countText(again, 'recording')} ${verb} classified again with this study's setting, ${classifierLabel(setting)}.`
          : `${countText(again, 'recording')} ${verb} left without GazePlotter's eye movements: this study's were made by another GazePlotter version. Run the classification again to classify every recording with this one.`
      )
  }
  return settled
}

/**
 * Refuses an incoming file whose outlines sit on a screen the base already
 * has in another pixel space or on another clock (size or start differ):
 * they would count the wrong region or time.
 */
function assertOutlinesFit(
  base: MediaTable,
  media: MediaTable,
  aois: AoiTable,
  stim: readonly number[],
  recordingTo: ReadonlyMap<number, number>,
  stimuli: Workspace['data']['stimuli'],
  files: string
): void {
  const checked = new Set<number>()
  for (const row of aois.tracks) {
    if (checked.has(row.medium)) continue
    checked.add(row.medium)
    const rec = media.mediumRecord(row.medium)
    const recording = rec && (rec.recording === SHARED ? SHARED : recordingTo.get(rec.recording))
    if (!rec || recording === undefined || recording === null) continue
    const stimulus = stim[rec.stimulus]
    const there = base.mediumRecord(base.mediumAt(stimulus, recording))
    if (!there) continue
    if (Object.is(there.width, rec.width) && Object.is(there.height, rec.height) && there.startUs === rec.startUs) continue
    throw new Error(
      `${files} cannot combine: ${stimuli.itemName[stimuli.partItem[stimulus]] ?? 'a stimulus'} shows a picture or video of another size or start in each, so the outlines drawn on it would land in the wrong place. Attach the same picture or video in both, then combine.`
    )
  }
}

/**
 * An incoming file's media and mappings in the combined tables: on its
 * stimuli's combined rows, own ones on their recording's combined id. A
 * screen and its placement travel together: where the base already has a
 * medium for that row and recording, the base's medium and placement stay
 * and the incoming ones are dropped. Incoming files no medium shows in the
 * end are taken out again, with their bytes. Returns where each incoming
 * medium went (the base's where it stayed), for the outlines on it.
 */
function placeMedia(
  data: Workspace['data'],
  media: MediaTable,
  stim: readonly number[],
  fileTo: ReadonlyMap<number, number>,
  recordingTo: ReadonlyMap<number, number>,
  blobs: Record<number, Blob>
): Map<number, number> {
  const mediumTo = new Map<number, number>()
  const recordingOf = (r: number) => (r === SHARED ? SHARED : recordingTo.get(r))
  // The base's screens, before any incoming one lands.
  const before = data.media
  for (let m = 0; m < media.mediumIds; m++) {
    const row = media.mediumRecord(m)
    const recording = row && recordingOf(row.recording)
    if (!row || recording === undefined || recording === null) continue
    const stimulus = stim[row.stimulus]
    const there = data.media.mediumAt(stimulus, recording)
    if (there !== NONE) {
      mediumTo.set(m, there)
      continue
    }
    const file = fileTo.get(row.file) ?? NONE
    mediumTo.set(m, data.media.mediumIds)
    data.media = data.media.apply({ media: [{ id: data.media.mediumIds, row: { ...row, stimulus, recording, file } }] })
  }
  for (let g = 0; g < media.mappingIds; g++) {
    const row = media.mappingRecord(g)
    const recording = row && recordingOf(row.recording)
    if (!row || recording === undefined || recording === null) continue
    const stimulus = stim[row.stimulus]
    if (before.mediumAt(stimulus, recording) !== NONE || data.media.mappingAt(stimulus, recording) !== NONE) continue
    data.media = data.media.apply({ mappings: [{ id: data.media.mappingIds, row: { ...row, stimulus, recording } }] })
  }
  const unused = [...fileTo.values()].filter(f => data.media.usesOf(f) === 0)
  if (unused.length > 0) {
    data.media = data.media.apply({ files: unused.map(id => ({ id, row: null })) })
    for (const id of unused) delete blobs[id]
  }
  return mediumTo
}

/**
 * What each file typed of its screens and gaze coordinates, on the joined
 * recordings: every recording first takes the rows it read in its file as
 * its own, so no file's word reaches another's, then the study's rows are
 * written as the fewest that say it (`planScreens`).
 */
function carryScreens(data: Workspace['data'], evidence: Evidence, files: readonly { media: MediaTable; stimuli: PartTable; stim: readonly number[] | null; part: number }[], recordingTo: readonly ReadonlyMap<number, number>[]): void {
  const screens = new Map<string, ScreenRecord>()
  const coordinates: CoordinatesRecord[] = []
  for (const { media, stimuli, stim, part } of files) {
    for (const [from, to] of recordingTo[part]) {
      const how = media.coordinatesOf(from)
      if (how) coordinates.push({ recording: to, coordinates: how })
      const rowTo = (row: number) => (stim ? stim[row] : row)
      const back = new Map(Array.from({ length: stimuli.partIds }, (_, row) => [rowTo(row), row]))
      for (const section of evidence.recordings[to].sections) {
        const row = back.get(section.stimulus)
        if (row === undefined) continue
        const { stated, base } = typedRows(media, row, from)
        if (stated) screens.set(`${section.stimulus} ${to}`, { ...stated, stimulus: section.stimulus, recording: to })
        if (base) screens.set(`${EVERY} ${to}`, { ...base, recording: to })
      }
    }
  }
  const { media } = data
  if (screens.size === 0 && coordinates.length === 0 && media.screenIds === 0 && media.coordinatesIds === 0) return
  const gone = (n: number, live: (id: number) => boolean) => Array.from({ length: n }, (_, id) => id).filter(live).map(id => ({ id, row: null }))
  data.media = media.apply({
    screens: [...gone(media.screenIds, id => media.isScreen(id)), ...[...screens.values()].map((row, i) => ({ id: media.screenIds + i, row }))],
    coordinates: [...gone(media.coordinatesIds, id => media.isCoordinates(id)), ...coordinates.map((row, i) => ({ id: media.coordinatesIds + i, row }))],
  })
  const cells = new CellView(evidence, data.stimuli, data.participants, data.media)
  data.media = data.media.apply({
    screens: planScreens(data.media, cells, { trials: [], values: null, as: 'here' }) ?? [],
    coordinates: planCoordinates(data.media, cells, [], null) ?? [],
  })
}

/** Earlier parse first; a file without a date goes last (the sort is stable, so ties keep upload order). */
function compareParseDates(a: Workspace, b: Workspace): number {
  const dateA = a.reads[0]?.parseDate ?? '￿'
  const dateB = b.reads[0]?.parseDate ?? '￿'
  return dateA < dateB ? -1 : dateA > dateB ? 1 : 0
}

/**
 * One recording held by two files under two names is refused: rows kept apart
 * by their names would count it twice. Compared are recordings of different
 * files whose participant and stimuli have the same names in the file. They
 * are the same when the file's own eye movements start and end at the same
 * times, whatever each study's classification made beside them; where a file
 * gave none, when the gaze samples are equal. One with neither is not compared.
 */
async function assertNotTwice(
  evidence: Evidence,
  recordingTo: readonly ReadonlyMap<number, number>[],
  files: readonly string[],
  stimuli: PartTable,
  participants: PartTable
): Promise<void> {
  const { startUs, endUs } = evidence.segments
  const { imported } = rowRanges(evidence)
  const samplesOf = new Map(evidence.samples.map(record => [record.recording, record]))
  const rowsOf = (id: number) => Math.max(0, imported[id * 2 + 1] - imported[id * 2])
  const same = async (a: number, b: number): Promise<boolean> => {
    const n = rowsOf(a)
    if (n !== rowsOf(b)) return false
    const [a0, b0] = [imported[a * 2], imported[b * 2]]
    for (let i = 0; i < n; i++) if (startUs[a0 + i] !== startUs[b0 + i] || endUs[a0 + i] !== endUs[b0 + i]) return false
    return n > 0 || (await sameSamples(samplesOf.get(a), samplesOf.get(b)))
  }
  const seen = new Map<string, { file: number; id: number }[]>()
  for (const [file, ids] of recordingTo.entries()) {
    for (const id of ids.values()) {
      if (rowsOf(id) === 0 && !samplesOf.has(id)) continue
      const { participant, sections } = evidence.recordings[id]
      const key = JSON.stringify([participants.partName[participant], ...sections.map(section => stimuli.partName[section.stimulus])])
      const alike = seen.get(key) ?? []
      seen.set(key, alike)
      let twin: (typeof alike)[number] | null = null
      for (const other of alike) if (!twin && other.file !== file && (await same(other.id, id))) twin = other
      alike.push({ file, id })
      if (!twin) continue
      const first = evidence.recordings[twin.id]
      const who = [...new Set([rowName(participants, first.participant), rowName(participants, participant)])]
      // The stimulus named differently, when one is; else the first.
      const at = Math.max(0, sections.findIndex((section, i) => rowName(stimuli, section.stimulus) !== rowName(stimuli, first.sections[i].stimulus)))
      const where = [...new Set([first, evidence.recordings[id]].map(r => rowName(stimuli, r.sections[at].stimulus)))]
      throw new Error(
        `${files[twin.file]} and ${files[file]} both hold the same recording of ${who.join(' and of ')}, on ${where.join(' and on ')}: a recording is joined to a study once, never twice.`
      )
    }
  }
}

/** Whether two recordings hold the same gaze: the same times and the same points. */
async function sameSamples(a: SampleRecord | undefined, b: SampleRecord | undefined): Promise<boolean> {
  if (!a || !b || a.rows !== b.rows || a.eyes !== b.eyes) return false
  const names = gazeColumns(a.eyes)
  const [one, other] = [await readSamples(a, names), await readSamples(b, names)]
  const equal = (x: Float64Array | Float32Array, y: Float64Array | Float32Array) => x.every((value, i) => Object.is(value, y[i]))
  return equal(one.timeUs, other.timeUs) && one.columns.every((column, i) => equal(column, other.columns[i]))
}

/**
 * A participant item and a stimulus item gather one recording: two files
 * whose items joined by name both hold one pair are refused.
 */
function assertOnePerPair(evidence: Evidence, stimuli: PartTable, participants: PartTable): void {
  const byRow = cellRecordingTable(evidence, stimuli.partIds, participants.partIds)
  const { rowStart } = evidence.segments
  const s = stimuli.members
  const p = participants.members
  for (const si of stimuli.order)
    for (const pi of participants.order) {
      let found = 0
      for (let a = s.start[si]; a < s.start[si + 1]; a++)
        for (let b = p.start[pi]; b < p.start[pi + 1]; b++) {
          const id = byRow[s.parts[a] * participants.partIds + p.parts[b]]
          if (id >= 0 && rowStart[id + 1] > rowStart[id]) found++
        }
      if (found > 1)
        throw new Error(`${participants.itemName[pi]} has two recordings of ${stimuli.itemName[si]} once the files are combined: a participant's recording of a stimulus is joined to a study once, never twice.`)
    }
}

/** Incoming selections with members through `remap`, fresh ids, skipping exact copies and renaming name clashes; names are one by `nameKey`. */
function appendSelections<M extends number | string>(
  target: StoredSelection<M>[] | undefined,
  incoming: readonly StoredSelection<M>[] | undefined,
  remap: (member: M) => M = m => m,
  /** Names none may take, beside the others'. */
  taken: readonly string[] = []
): StoredSelection<M>[] {
  const out = [...(target ?? [])]
  const key = (s: StoredSelection<M>) => JSON.stringify([...s.members].sort())
  for (const selection of incoming ?? []) {
    const mapped = { ...selection, members: selection.members.map(remap) }
    const clashes = (name: string) => [...out.map(s => s.name), ...taken].some(other => nameKey(other) === nameKey(name))
    if (out.some(s => nameKey(s.name) === nameKey(mapped.name) && key(s) === key(mapped))) continue
    const name = clashes(mapped.name) ? withFreeSuffix(mapped.name, clashes) : mapped.name
    out.push({ ...mapped, id: Math.max(0, ...out.map(s => s.id)) + 1, name })
  }
  return out
}
