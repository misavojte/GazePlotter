import type { AttributeDataType, DataType, EntitySelection, NameSelection } from '$lib/data/types'
import { FIXATION_CATEGORY_ID, SEGMENT_STRIDE, SegmentField, type BinarySegmentBuffers } from '$lib/data/binary/schema'
import { binaryEventsToJson, jsonEventsToBinary } from '$lib/data/binary/reader.event'
import { displayedNameOf } from '$lib/data/merge/shared'
import { withFreeSuffix } from '$lib/shared/namePattern'
import type { IngestResult } from '../kernel/result'

type Workspace = Extract<IngestResult, { kind: 'workspace' }>

/**
 * Where a combined recording comes from: a cell of one file's segment store,
 * with that file's category and AOI ids mapped into the combined ones (none:
 * the base file's own ids).
 */
type CellSource = { from: BinarySegmentBuffers; s: number; p: number; category?: number[]; aoi?: number[] }

/**
 * Several saved workspaces as one: separate data collections of one study.
 * Stimuli, participants, categories, AOIs and event channels match by
 * ORIGINAL name (the recording's identity, as a multi-file parse keys them);
 * the rest append. The earliest collection (by when its data was parsed,
 * whatever the upload order) is the base: its ids, names, layout and settings
 * stay as they were, and later collections follow it. A (stimulus, participant) cell held by two
 * files is refused, never overwritten or concatenated. A new participant or
 * stimulus shown under a name an earlier file uses gets a numbered one, so
 * the combine never merges by display name; renaming them alike does.
 */
export function combineWorkspaces(
  files: { name: string; workspace: IngestResult }[],
  /** `first`: the first is the base whatever the dates say (a study and the recordings added to it). */
  { base: chosen }: { base?: 'earliest' | 'first' } = {}
): Workspace {
  const checked = files.map(({ name, workspace }) => {
    if (workspace.kind !== 'workspace') throw new Error(`${name} is not a GazePlotter workspace`)
    if (workspace.data.merges?.length)
      throw new Error(`${name} has merged stimuli or participants. Unmerge them and save it before combining.`)
    return { name, workspace }
  })
  const [first, ...rest] = chosen === 'first' ? checked : checked.sort((a, b) => compareParseDates(a.workspace, b.workspace))
  const base = first.workspace
  const data = base.data
  // Each combined cell's source; the store is written once, after every file.
  const cells: (CellSource | undefined)[][] = data.stimuli.data.map((_, s) =>
    data.participants.data.map((_, p) => ({ from: data.segments, s, p }))
  )
  // Coordinates are kept if any file has them; a recording without reads as none.
  let spatial = data.segments.hasSpatialData
  // Occurrences are joined nested (a file's channels are remapped into the combined ones), stored binary after.
  const events = binaryEventsToJson(data.eventData.events)
  const warnings: string[] = []
  const mediaBlobs = { ...base.mediaBlobs }
  let fileMetadata = base.fileMetadata

  for (const { name, workspace } of rest) {
    const inc = workspace.data
    if (inc.isOrdinalOnly !== data.isOrdinalOnly)
      throw new Error(`${first.name} and ${name} cannot combine: only one of them has timing`)

    const stimulusCountBefore = data.stimuli.data.length
    const participantCountBefore = data.participants.data.length
    const stim = combineAttribute(data.stimuli, inc.stimuli)
    const part = combineAttribute(data.participants, inc.participants)
    warnings.push(...renameNotice('Participants', disambiguate(data.participants, participantCountBefore), name))
    warnings.push(...renameNotice('Stimuli', disambiguate(data.stimuli, stimulusCountBefore), name))
    const cat = combineAttribute(data.categories, inc.categories)
    const stimuli = data.stimuli.data.length
    const participants = data.participants.data.length

    // Per-stimulus dictionaries: a matched stimulus unifies, a new one copies.
    const aoi = combinePerStimulus(data.aois, inc.aois, stim, stimulusCountBefore, stimuli)
    const channel = combinePerStimulus(data.eventData, inc.eventData, stim, stimulusCountBefore, stimuli)

    const incEvents = binaryEventsToJson(inc.eventData.events)
    for (let s = 0; s < stimuli; s++) {
      const channels = (events[s] ??= [])
      for (let c = 0; c < data.eventData.data[s].length; c++) {
        const byParticipant = (channels[c] ??= [])
        for (let p = byParticipant.length; p < participants; p++) byParticipant[p] = []
      }
    }
    for (let s = 0; s < inc.stimuli.data.length; s++) {
      const S = stim[s]
      for (let p = 0; p < inc.participants.data.length; p++) {
        const P = part[p]
        const cellEvents = (incEvents[s] ?? []).map(byParticipant => byParticipant?.[p] ?? [])
        const recorded = cellLength({ from: inc.segments, s, p }) > 0
        if (!recorded && cellEvents.every(e => e.length === 0)) continue
        if (holdsCell(events, cells, S, P)) {
          throw new Error(
            `${name} and ${first.name} both hold ${displayedNameOf(data.participants.data[P])} on ${displayedNameOf(data.stimuli.data[S])}: a participant's recording of a stimulus is joined to a study once, never twice.`
          )
        }
        if (recorded) (cells[S] ??= [])[P] = { from: inc.segments, s, p, category: cat, aoi: aoi[s] }
        cellEvents.forEach((occurrences, c) => {
          if (occurrences.length > 0) events[S][channel[s][c]][P] = occurrences
        })
      }
    }
    spatial ||= inc.segments.hasSpatialData

    data.participantsSelections = appendSelections(
      data.participantsSelections,
      inc.participantsSelections,
      s => ({ ...s, participantsIds: s.participantsIds.map(id => part[id]) }),
      s => s.participantsIds
    )
    data.stimuliSelections = appendIdSelections(data.stimuliSelections, inc.stimuliSelections, stim)
    data.categoriesSelections = appendIdSelections(data.categoriesSelections, inc.categoriesSelections, cat)
    data.eventsSelections = appendNameSelections(data.eventsSelections, inc.eventsSelections)
    data.aois.selections = appendNameSelections(data.aois.selections, inc.aois.selections)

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
    for (const [id, media] of Object.entries(inc.stimuliMedia ?? {})) {
      const S = stim[Number(id)]
      if (data.stimuliMedia?.[S]) continue
      data.stimuliMedia = { ...data.stimuliMedia, [S]: media }
      const blob = workspace.mediaBlobs?.[Number(id)]
      if (blob) mediaBlobs[S] = blob
    }

    const incMeta = workspace.fileMetadata
    if (!fileMetadata) fileMetadata = incMeta
    else if (incMeta)
      fileMetadata = {
        ...fileMetadata,
        fileNames: [...fileMetadata.fileNames, ...incMeta.fileNames],
        fileSizes: [...fileMetadata.fileSizes, ...incMeta.fileSizes],
      }
  }

  data.segments = joinCells(cells, data.stimuli.data.length, data.participants.data.length, spatial)
  data.eventData = { ...data.eventData, events: jsonEventsToBinary(events) }
  data.capabilities = {
    segmented: data.segments.segmentBuffer.length > 0,
    spatial: data.segments.hasSpatialData,
    event: events.some(channels => channels.some(cells => cells.some(e => e?.length > 0))),
  }
  return {
    ...base,
    data,
    fileMetadata,
    ...(Object.keys(mediaBlobs).length > 0 ? { mediaBlobs } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  }
}

/** Earlier parse first; a file without a date goes last (the sort is stable, so ties keep upload order). */
function compareParseDates(a: Workspace, b: Workspace): number {
  const dateA = a.fileMetadata?.parseDate ?? '￿'
  const dateB = b.fileMetadata?.parseDate ?? '￿'
  return dateA < dateB ? -1 : dateA > dateB ? 1 : 0
}

/** Display order as a full id list: the stored vector (empty = identity) plus any id it leaves out. */
function fullOrder(order: readonly number[] | undefined, count: number): number[] {
  const out = [...new Set(order ?? [])].filter(id => id >= 0 && id < count)
  const listed = new Set(out)
  for (let id = 0; id < count; id++) if (!listed.has(id)) out.push(id)
  return out
}

/** Appends `incoming` rows `target` lacks (by original name); incoming id -> combined id. */
function unify(target: string[][], incoming: readonly string[][]): number[] {
  const byName = new Map(target.map((row, id) => [row[0], id]))
  return incoming.map(row => {
    let id = byName.get(row[0])
    if (id === undefined) {
      id = target.push([...row]) - 1
      byName.set(row[0], id)
    }
    return id
  })
}

/** `order` (over `countBefore` rows) followed by the rows `remap` appended, in their own order. */
function extendOrder(order: readonly number[] | undefined, countBefore: number, incOrder: readonly number[] | undefined, remap: number[]): number[] {
  const out = fullOrder(order, countBefore)
  for (const id of fullOrder(incOrder, remap.length)) if (remap[id] >= countBefore) out.push(remap[id])
  return out
}

function combineAttribute(target: AttributeDataType, incoming: AttributeDataType): number[] {
  const before = target.data.length
  const remap = unify(target.data, incoming.data)
  target.orderVector = extendOrder(target.orderVector, before, incoming.orderVector, remap)
  return remap
}

/** AOIs or event channels: `[incoming stimulus][incoming id]` -> combined id. */
function combinePerStimulus(
  target: { data: string[][][]; orderVector: number[][] },
  incoming: { data: string[][][]; orderVector: number[][] },
  stim: number[],
  stimulusCountBefore: number,
  stimuli: number
): number[][] {
  const orderVector = target.data.map((rows, s) => fullOrder(target.orderVector[s], rows.length))
  const remaps = stim.map((S, s) => {
    const rows = incoming.data[s] ?? []
    if (S >= stimulusCountBefore) {
      target.data[S] = rows.map(row => [...row])
      orderVector[S] = fullOrder(incoming.orderVector[s], rows.length)
      return rows.map((_, id) => id)
    }
    const before = (target.data[S] ??= []).length
    const remap = unify(target.data[S], rows)
    orderVector[S] = extendOrder(orderVector[S], before, incoming.orderVector[s], remap)
    return remap
  })
  for (let S = 0; S < stimuli; S++) {
    target.data[S] ??= []
    orderVector[S] ??= fullOrder(undefined, target.data[S].length)
  }
  target.orderVector = orderVector
  return remaps
}

function holdsCell(events: number[][][][], cells: (CellSource | undefined)[][], s: number, p: number): boolean {
  const source = cells[s]?.[p]
  return (!!source && cellLength(source) > 0) || events[s].some(byParticipant => (byParticipant[p]?.length ?? 0) > 0)
}

/** A source cell's [start, end) in its store; a cell outside the store's tables is empty. */
function cellRange({ from, s, p }: CellSource): [number, number] {
  if (s >= from.stimuliCount || p >= from.maxParticipants) return [0, 0]
  const i = (s * from.maxParticipants + p) * 2
  return [from.indexTable[i], from.indexTable[i + 1]]
}

const cellLength = (source: CellSource) => {
  const [start, end] = cellRange(source)
  return end - start
}

/**
 * One segment store of the combined recordings, cell by cell in stimulus then
 * participant order: counted in one pass, copied straight from each file's
 * typed arrays in the next, category and AOI ids mapped on the way.
 */
function joinCells(
  cells: (CellSource | undefined)[][],
  stimuli: number,
  participants: number,
  hasSpatialData: boolean
): BinarySegmentBuffers {
  const each = (visit: (source: CellSource, segment: number) => void, onCell?: (s: number, p: number) => void) => {
    for (let s = 0; s < stimuli; s++)
      for (let p = 0; p < participants; p++) {
        onCell?.(s, p)
        const source = cells[s]?.[p]
        if (!source) continue
        const [start, end] = cellRange(source)
        for (let i = start; i < end; i++) visit(source, i)
      }
  }
  const field = (source: CellSource, i: number, f: SegmentField) => source.from.segmentBuffer[i * SEGMENT_STRIDE + f]
  const categoryOf = (source: CellSource, i: number) => {
    const raw = field(source, i, SegmentField.CATEGORY_ID)
    return source.category?.[raw] ?? raw
  }

  let segmentCount = 0
  let aoiCount = 0
  let fixationCount = 0
  each((source, i) => {
    segmentCount++
    aoiCount += field(source, i, SegmentField.AOI_COUNT)
    if (categoryOf(source, i) === FIXATION_CATEGORY_ID) fixationCount++
  })

  const segmentBuffer = new Float32Array(segmentCount * SEGMENT_STRIDE)
  const aoiPool = new Uint16Array(aoiCount)
  const fixationIndex = new Uint32Array(fixationCount)
  const indexTable = new Uint32Array(stimuli * participants * 2)
  const fixationIndexTable = new Uint32Array(stimuli * participants * 2)
  const spatialBuffer = hasSpatialData ? new Float32Array(segmentCount * 2).fill(Number.NaN) : undefined
  let segment = 0
  let pool = 0
  let fixation = 0
  // Each cell's range closes where the next one opens; the last closes after the loop.
  const close = (cell: number) => {
    if (cell < 0) return
    indexTable[cell * 2 + 1] = segment
    fixationIndexTable[cell * 2 + 1] = fixation
  }
  let cell = -1
  each(
    (source, i) => {
      const at = segment * SEGMENT_STRIDE
      const category = categoryOf(source, i)
      const count = field(source, i, SegmentField.AOI_COUNT)
      const pointer = field(source, i, SegmentField.AOI_POINTER)
      segmentBuffer[at + SegmentField.START_TIME] = field(source, i, SegmentField.START_TIME)
      segmentBuffer[at + SegmentField.END_TIME] = field(source, i, SegmentField.END_TIME)
      segmentBuffer[at + SegmentField.CATEGORY_ID] = category
      segmentBuffer[at + SegmentField.AOI_COUNT] = count
      segmentBuffer[at + SegmentField.AOI_POINTER] = pool
      for (let k = 0; k < count; k++) {
        const raw = source.from.aoiPool[pointer + k]
        aoiPool[pool++] = source.aoi?.[raw] ?? raw
      }
      if (spatialBuffer && source.from.spatialBuffer) {
        spatialBuffer[segment * 2] = source.from.spatialBuffer[i * 2]
        spatialBuffer[segment * 2 + 1] = source.from.spatialBuffer[i * 2 + 1]
      }
      if (category === FIXATION_CATEGORY_ID) fixationIndex[fixation++] = segment
      segment++
    },
    (s, p) => {
      close(cell)
      cell = s * participants + p
      indexTable[cell * 2] = segment
      fixationIndexTable[cell * 2] = fixation
    }
  )
  close(cell)
  return {
    segmentBuffer,
    indexTable,
    fixationIndex,
    fixationIndexTable,
    aoiPool,
    hasSpatialData,
    spatialBuffer,
    maxParticipants: participants,
    stimuliCount: stimuli,
  }
}

/** Rows from `before` on that show a name an earlier row shows get the next free "name (n)"; returns "old -> new". */
function disambiguate(target: AttributeDataType, before: number): string[] {
  const earlier = new Set(target.data.slice(0, before).map(row => displayedNameOf(row)))
  const taken = new Set(target.data.map(row => displayedNameOf(row)))
  const renames: string[] = []
  for (const row of target.data.slice(before)) {
    const name = displayedNameOf(row)
    if (name === '' || !earlier.has(name)) continue
    row[1] = withFreeSuffix(name, candidate => taken.has(candidate))
    taken.add(row[1])
    renames.push(`${name} to ${row[1]}`)
  }
  return renames
}

function renameNotice(axis: string, renames: string[], name: string): string[] {
  if (renames.length === 0) return []
  const listed = renames.length > 3 ? `${renames.slice(0, 3).join(', ')} and ${renames.length - 3} more` : renames.join(', ')
  return [`${axis} in ${name} renamed ${listed}: those names belong to other recordings. Give two the same name to make them one.`]
}

/** Incoming selections with fresh ids, skipping exact copies and renaming name clashes. */
function appendSelections<T extends { id: number; name: string }>(
  target: T[] | undefined,
  incoming: T[] | undefined,
  remap: (s: T) => T,
  members: (s: T) => readonly (number | string)[]
): T[] {
  const out = [...(target ?? [])]
  const key = (s: T) => JSON.stringify([...members(s)].sort())
  for (const selection of incoming ?? []) {
    const mapped = remap(selection)
    if (out.some(s => s.name === mapped.name && key(s) === key(mapped))) continue
    const clashes = (name: string) => out.some(s => s.name === name)
    const name = clashes(mapped.name) ? withFreeSuffix(mapped.name, clashes) : mapped.name
    out.push({ ...mapped, id: Math.max(0, ...out.map(s => s.id)) + 1, name })
  }
  return out
}

const appendIdSelections = (target: EntitySelection[] | undefined, incoming: EntitySelection[] | undefined, remap: number[]) =>
  appendSelections(target, incoming, s => ({ ...s, memberIds: s.memberIds.map(id => remap[id]) }), s => s.memberIds)

const appendNameSelections = (target: NameSelection[] | undefined, incoming: NameSelection[] | undefined) =>
  appendSelections(target, incoming, s => s, s => s.names)
