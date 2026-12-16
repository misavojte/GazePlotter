import type { EngineMetadata } from '../types'
import type { Track } from '../hits/types'
import type { AoiCommand, MediaPutCommand, WorkspaceCommand } from '$lib/workspace/commands/types'
import type { AoiPutEntry, PartRef, TrackPut } from '../aois/plan'
import type { AoiFileRead } from '../aois/aoiFiles'
import { aoiColourAt } from '../aois/catalog'
import type { CellView } from '../engine/cellView'
import { NONE, nameKey } from '../parts/table'
import { SOURCE_ACCEPTED_UNSEEN, SOURCE_ACCEPTED_VIEWED, SOURCE_DRAWN, retimed } from '../aois/outlines'
import { mediumRange, type TrackTable } from '../aois/tracks'
import { SHARED, type MappingRecord, type MediaFileRecord, type MediaPatch, type MediaTable, type MediumRecord } from './table'
import type { MediaKind, VideoTiming } from './stimulusMedia'
import type { Placement } from './placement'
import type { ScreenRecord } from './screens'

/**
 * The one planner of what a stimulus shows: attach, replace or remove a
 * screen's file, place a picture, or move when a video starts, for the
 * stimulus page, attaching many at once and import. A screen is a
 * stimulus's picture or video for everyone, or one participant's own
 * video (a medium of the recording, keyed by the stimulus row holding it,
 * so a join and Make it its own move nothing). The file is the backdrop
 * only. Outlines live in the screen's own space and on the cell clock, so
 * removing or swapping a file moves no outline and no key:
 *
 * - A stimulus row's first file makes its shared medium: the file's own
 *   pixels at the gaze origin, the gaze coordinates any outline was drawn
 *   in. After that the space is the medium's and a new file is drawn to
 *   fill it. A participant's first own video makes their screen the same way.
 * - A file brings its frame time (a picture none); the start is kept. A
 *   new screen starts where the file's source says its first frame shows,
 *   else at 0. One Blob in a plan is one file, whichever screens show it.
 * - Removing takes the file away and keeps the screen while it has
 *   outlines; a participant's screen without outlines goes with its file.
 * - The first own video on a stimulus that has one picture or video for
 *   everyone makes it each participant's own: the shared screen goes, and
 *   its outlines are copied to a screen for every participant recorded on
 *   it (Copied, not checked: their keys accepted unseen), all in the same
 *   step.
 * - A placement sets how the experiment showed the stimulus's picture on
 *   the screen: a rule, or a custom rectangle in the screen's pixels.
 * - An AOI file puts its outlines on its screen, made when there is none
 *   (no file, the size and frame time the AOI file states), and converts a
 *   shared screen the same way an own video does. An AOI it names that the
 *   study has not is made (counting its outlines where fixations have
 *   positions, else the gaze file's hits); each outline goes on a drawn
 *   part named like its AOI. Outlines already there are kept or replaced,
 *   as asked.
 *
 * A joined stimulus shows its lead row's picture or video. Attaching one
 * for everyone gives the file to every row, so each keeps it after Make it
 * its own; removing takes it from the rows that show it.
 */

/** A file read for a screen: its row, natural size, bytes and, for a video, its timing as read. */
export interface ReadMediaFile {
  file: MediaFileRecord
  kind: MediaKind
  width: number
  height: number
  blob: Blob
  timing: VideoTiming | null
}

/** A file for a screen, or null to remove its file: the stimulus's for everyone (`participant` null), or one participant's own. */
export interface MediaChange {
  stimulus: number
  participant: number | null
  file: ReadMediaFile | null
}

/** An AOI file for a screen: the stimulus's for everyone (`participant` null), or one participant's own; `keep` leaves an AOI's outlines already on the screen. */
export interface AoiFileChange {
  stimulus: number
  participant: number | null
  aois: AoiFileRead
  keep: boolean
}

/** How the experiment placed a stimulus's picture or video, as the source of its file states it. */
export interface PlacementChange {
  stimulus: number
  placement: Placement
}

/** A picture or video for a screen, an AOI file, or where a picture sits. */
export type ScreenChange = MediaChange | AoiFileChange | PlacementChange

/** Where a participant's own screen on a stimulus is keyed: the stimulus row holding the recording, and the recording; null without a recording. */
export function ownScreen(cells: CellView, stimulus: number, participant: number): { row: number; recording: number } | null {
  const recording = cells.recording(stimulus, participant)
  return recording < 0 ? null : { row: cells.sourceStimulus(stimulus, participant), recording }
}

/** The participant's own medium on a stimulus, or NONE. */
export function ownMedium(media: MediaTable, cells: CellView, stimulus: number, participant: number): number {
  const at = ownScreen(cells, stimulus, participant)
  return at ? media.mediumAt(at.row, at.recording) : NONE
}

/** Whether the stimulus shows each participant's own video: any participant recorded on it has a screen of their own. */
export function hasOwnScreens(media: MediaTable, cells: CellView, participants: ArrayLike<number>, stimulus: number): boolean {
  for (let i = 0; i < participants.length; i++) if (ownMedium(media, cells, stimulus, participants[i]) !== NONE) return true
  return false
}

/** Whether a person placed an outline against its video: any key drawn by hand or checked after viewing. */
const placedByHand = (t: Track): boolean => t.source.some(s => s === SOURCE_DRAWN || s === SOURCE_ACCEPTED_VIEWED)

/** Rows of a patch being built, by id, the later write winning; and new ids past the table's. */
class Draft {
  readonly files = new Map<number, { row: MediaFileRecord | null; blob?: Blob }>()
  readonly media = new Map<number, MediumRecord | null>()
  readonly mappings = new Map<number, MappingRecord | null>()
  /** Outlines put by (medium, part): the AOI half of the step. */
  readonly tracks = new Map<string, TrackPut>()
  /** AOIs an AOI file names that the study has not, by name key. */
  readonly aois = new Map<string, AoiPutEntry>()
  private nextFile: number
  private nextMedium: number
  private nextMapping: number
  constructor(readonly table: MediaTable) {
    this.nextFile = table.fileIds
    this.nextMedium = table.mediumIds
    this.nextMapping = table.mappingIds
  }
  newFile = () => this.nextFile++
  private readonly byBlob = new Map<Blob, number>()
  /** The file a read file is in this plan: one per Blob, so a recording two screens show is stored once. Blobs here are the main thread's own Files (a format's screens name theirs by path), never copies posted from a worker. */
  fileFor(read: ReadMediaFile): number {
    const known = this.byBlob.get(read.blob)
    if (known !== undefined) return known
    const id = this.newFile()
    this.byBlob.set(read.blob, id)
    this.files.set(id, { row: read.file, blob: read.blob })
    return id
  }
  newMedium = () => this.nextMedium++
  newMapping = () => this.nextMapping++
  /** A medium as the draft has it. */
  medium(id: number): MediumRecord | null {
    return this.media.has(id) ? (this.media.get(id) ?? null) : this.table.mediumRecord(id)
  }
  /** The medium of (row, recording) as the draft has it, or NONE. */
  mediumAt(row: number, recording: number): number {
    for (const [id, rec] of this.media) if (rec && rec.stimulus === row && rec.recording === recording) return id
    const m = this.table.mediumAt(row, recording)
    return m !== NONE && this.medium(m) ? m : NONE
  }
  /** How many media show the file once the draft is made. */
  usesOf(file: number): number {
    let n = 0
    const ids = new Set([...Array.from({ length: this.table.mediumIds }, (_, m) => m), ...this.media.keys()])
    for (const m of ids) if (this.medium(m)?.file === file) n++
    return n
  }
  /** A file no medium shows any more goes. */
  dropIfUnused(file: number): void {
    if (file !== NONE && this.usesOf(file) === 0) this.files.set(file, { row: null })
  }
  putTracks(medium: number, part: PartRef, outlines: readonly Track[]): void {
    this.tracks.set(`${medium}:${typeof part === 'number' ? part : `${part.aoi}\u0000${part.drawn}`}`, { medium, part, outlines })
  }
  /**
   * The step. The outlines need their screens and AOIs in place, and a
   * screen whose outlines go must outlive them: so the media put first, the
   * new AOIs, then the outlines, then a second media put taking away the screens the outlines
   * left (with their placements and the files no screen shows).
   */
  commands(stimuli: number, source: string): WorkspaceCommand[] {
    const emptied = new Set([...this.tracks.values()].filter(t => t.outlines.length === 0).map(t => t.medium))
    const late = (id: number, row: MediumRecord | null) => row === null && emptied.has(id)
    const first: MediaPatch = {
      ...(this.files.size > 0 ? { files: [...this.files].map(([id, { row, blob }]) => ({ id, row, ...(blob ? { blob } : {}) })) } : {}),
      ...([...this.media].some(([id, row]) => !late(id, row)) ? { media: [...this.media].filter(([id, row]) => !late(id, row)).map(([id, row]) => ({ id, row })) } : {}),
      ...(this.mappings.size > 0 && emptied.size === 0 ? { mappings: [...this.mappings].map(([id, row]) => ({ id, row })) } : {}),
    }
    const out: WorkspaceCommand[] = []
    const put = (patch: MediaPatch) => {
      if (patch.files || patch.media || patch.mappings) out.push({ type: 'media.put', ...patch, stimuli, source } satisfies MediaPutCommand)
    }
    put(first)
    if (this.aois.size > 0) out.push({ type: 'aoi.put', put: [...this.aois.values()], remove: [], source } satisfies AoiCommand)
    if (this.tracks.size > 0) out.push({ type: 'track.put', tracks: [...this.tracks.values()], source } satisfies AoiCommand)
    if (emptied.size > 0) {
      const gone = [...this.media].filter(([id, row]) => late(id, row))
      put({
        ...(gone.length > 0 ? { media: gone.map(([id, row]) => ({ id, row })) } : {}),
        ...(this.mappings.size > 0 ? { mappings: [...this.mappings].map(([id, row]) => ({ id, row })) } : {}),
      })
    }
    return out
  }
}

/** The outlines of a medium, by part, in order. */
function outlinesByPart(tracks: TrackTable, medium: number): Map<number, Track[]> {
  const out = new Map<number, Track[]>()
  const [from, to] = mediumRange(tracks, medium)
  for (let i = from; i < to; i++) {
    const list = out.get(tracks[i].part) ?? []
    list.push(tracks[i].outline)
    out.set(tracks[i].part, list)
  }
  return out
}

const fileTiming = (file: ReadMediaFile) => ({ frameUs: file.timing ? file.timing.frameUs : Number.NaN, frameSource: file.timing ? file.timing.frameSource : null })
/** Where a new screen of the file starts. */
const fileStart = (file: ReadMediaFile) => file.timing?.startUs ?? 0

/**
 * Plans `changes` on `meta` as one step: a `media.put`, and the outlines a
 * conversion to own screens copies. Empty when nothing changes.
 */
export function planMediaChanges(meta: EngineMetadata, cells: CellView, changes: readonly ScreenChange[], source: string): WorkspaceCommand[] {
  const draft = new Draft(meta.media)
  const reached = new Set<number>()
  const converted = new Set<number>()
  // Pictures and videos first: an AOI file then lands on the screen its video made.
  for (const change of changes) {
    if (!('file' in change)) continue
    if (change.participant === null) planShared(meta, draft, change.stimulus, change.file, reached)
    else planOwn(meta, cells, draft, change.stimulus, change.participant, change.file, reached, converted)
  }
  for (const change of changes) if ('aois' in change) planAoiFile(meta, cells, draft, change, reached, converted)
  for (const change of changes) {
    if (!('placement' in change)) continue
    reached.add(change.stimulus)
    const g = meta.media.mappingAt(change.stimulus, SHARED)
    const row = mappingRow(change.stimulus, change.placement, null)
    if (row) draft.mappings.set(meta.media.isMapping(g) ? g : draft.newMapping(), row)
  }
  return draft.commands(reached.size, source)
}

/** An AOI file's outlines on its screen, the screen and the AOIs made where missing. */
function planAoiFile(meta: EngineMetadata, cells: CellView, draft: Draft, change: AoiFileChange, reached: Set<number>, converted: Set<number>): void {
  const { aois: read, stimulus, participant } = change
  let row = stimulus
  let recording = SHARED
  if (participant !== null) {
    const at = ownScreen(cells, stimulus, participant)
    if (!at) return
    if (!converted.has(stimulus)) {
      converted.add(stimulus)
      makeOwn(meta, cells, draft, stimulus, read.width, read.height)
    }
    row = at.row
    recording = at.recording
  }
  if (read.outlines.length === 0) return
  reached.add(stimulus)
  let m = draft.mediumAt(row, recording)
  const framed = Number.isFinite(read.frameUs)
  if (m === NONE) {
    m = draft.newMedium()
    // A new screen begins where the file's video does, else at the recording's start.
    draft.media.set(m, { stimulus: row, recording, file: NONE, startUs: Number.isFinite(read.startUs) ? read.startUs : 0, width: read.width, height: read.height, frameUs: framed ? read.frameUs : Number.NaN, frameSource: framed ? 'file' : null })
  } else {
    // A screen of unknown size, frame time or start (0, the default) takes the file's.
    const rec = draft.medium(m)
    if (rec) {
      const sized = Number.isFinite(rec.width) && Number.isFinite(rec.height)
      const timed = rec.frameSource === 'measured' || (rec.frameSource !== null && !framed)
      const started = rec.startUs !== 0 || !Number.isFinite(read.startUs)
      if (!sized || !timed || !started)
        draft.media.set(m, {
          ...rec,
          ...(sized ? {} : { width: read.width, height: read.height }),
          ...(timed || !framed ? {} : { frameUs: read.frameUs, frameSource: 'file' }),
          ...(started ? {} : { startUs: read.startUs }),
        })
    }
  }
  const table = meta.aois
  const spatial = cells.hasSpatialData
  const there = outlinesByPart(meta.aois.tracks, m)
  for (const { name, track } of read.outlines) {
    const aoi = table.parts.itemNamed(name)
    if (aoi === NONE && !draft.aois.has(nameKey(name)))
      draft.aois.set(nameKey(name), { name, color: aoiColourAt(table.parts.order.length + draft.aois.size), countBy: spatial ? 'outline' : 'given' })
    if (change.keep && aoi !== NONE && table.parts.partsOf(aoi).some(part => there.has(part))) continue
    draft.putTracks(m, { drawn: name, aoi: name }, [track])
  }
}

function planShared(meta: EngineMetadata, draft: Draft, stimulus: number, file: ReadMediaFile | null, reached: Set<number>): void {
  const rows = meta.stimuli.partsOf(stimulus)
  const lead = meta.media.mediumAt(stimulus, SHARED)
  const leadFile = draft.medium(lead)?.file ?? NONE
  if (!file) {
    // From the rows that show the lead row's file; the file goes with its last medium.
    if (leadFile === NONE) return
    reached.add(stimulus)
    for (const row of rows) {
      const m = meta.media.mediumAt(row, SHARED)
      const rec = draft.medium(m)
      if (rec && rec.file === leadFile) draft.media.set(m, { ...rec, file: NONE })
    }
    draft.dropIfUnused(leadFile)
    return
  }
  reached.add(stimulus)
  const id = draft.fileFor(file)
  const was = new Set<number>()
  const { frameUs, frameSource } = fileTiming(file)
  for (const row of rows) {
    const m = meta.media.mediumAt(row, SHARED)
    const rec = draft.medium(m)
    if (!rec) {
      draft.media.set(draft.newMedium(), { stimulus: row, recording: SHARED, file: id, startUs: fileStart(file), width: file.width, height: file.height, frameUs, frameSource })
      continue
    }
    if (rec.file !== NONE) was.add(rec.file)
    draft.media.set(m, { ...rec, file: id, frameUs, frameSource })
  }
  for (const old of was) draft.dropIfUnused(old)
}

function planOwn(
  meta: EngineMetadata,
  cells: CellView,
  draft: Draft,
  stimulus: number,
  participant: number,
  file: ReadMediaFile | null,
  reached: Set<number>,
  converted: Set<number>
): void {
  const at = ownScreen(cells, stimulus, participant)
  if (!at) return
  if (file && !converted.has(stimulus)) {
    converted.add(stimulus)
    makeOwn(meta, cells, draft, stimulus, file.width, file.height)
  }
  const m = draft.mediumAt(at.row, at.recording)
  const rec = draft.medium(m)
  if (!file) {
    if (!rec || rec.file === NONE) return
    reached.add(stimulus)
    const kept = outlinesByPart(meta.aois.tracks, m).size > 0 || [...draft.tracks.values()].some(t => t.medium === m && t.outlines.length > 0)
    draft.media.set(m, kept ? { ...rec, file: NONE } : null)
    draft.dropIfUnused(rec.file)
    return
  }
  reached.add(stimulus)
  const id = draft.fileFor(file)
  const { frameUs, frameSource } = fileTiming(file)
  if (!rec) {
    draft.media.set(draft.newMedium(), { stimulus: at.row, recording: at.recording, file: id, startUs: fileStart(file), width: file.width, height: file.height, frameUs, frameSource })
    return
  }
  const sized = Number.isFinite(rec.width) && Number.isFinite(rec.height)
  draft.media.set(m, { ...rec, file: id, frameUs, frameSource, ...(sized ? {} : { width: file.width, height: file.height }) })
  draft.dropIfUnused(rec.file)
}

/**
 * The stimulus becomes each participant's own: every participant recorded
 * on it gets a screen (the shared one's size, else `width` by `height`),
 * the shared screen's outlines are copied to each screen that has none of
 * that part (keys accepted unseen, times through each screen's start), and
 * the shared screen and its outlines go.
 */
function makeOwn(meta: EngineMetadata, cells: CellView, draft: Draft, stimulus: number, width: number, height: number): void {
  const shared = meta.media.mediumAt(stimulus, SHARED)
  const was = draft.medium(shared)
  const outlines = was ? outlinesByPart(meta.aois.tracks, shared) : new Map<number, Track[]>()
  if (!was) return
  // Screens for everyone recorded only where there are outlines to carry over.
  const order = outlines.size > 0 ? meta.participants.order : new Uint32Array(0)
  for (let i = 0; i < order.length; i++) {
    const at = ownScreen(cells, stimulus, order[i])
    if (!at) continue
    let m = draft.mediumAt(at.row, at.recording)
    if (m === NONE) {
      m = draft.newMedium()
      const sized = Number.isFinite(was.width) && Number.isFinite(was.height)
      draft.media.set(m, { stimulus: at.row, recording: at.recording, file: NONE, startUs: 0, width: sized ? was.width : width, height: sized ? was.height : height, frameUs: was.frameUs, frameSource: was.frameSource })
    }
    const own = draft.medium(m)
    const delta = (own?.startUs ?? 0) - was.startUs
    const has = outlinesByPart(meta.aois.tracks, m)
    for (const [part, list] of outlines) {
      if (has.has(part)) continue
      draft.putTracks(m, part, list.map(t => retimed(t, delta, SOURCE_ACCEPTED_UNSEEN)))
    }
  }
  for (const part of outlines.keys()) draft.putTracks(shared, part, [])
  draft.media.set(shared, null)
  const mapping = meta.media.mappingAt(stimulus, SHARED)
  if (meta.media.isMapping(mapping)) draft.mappings.set(mapping, null)
  draft.dropIfUnused(was.file)
}

/**
 * The mapping row of a placement for everyone on a stimulus: a chosen rule
 * is always a row (no row: not set). A custom rectangle that equals the
 * corner's (`own`, the medium's size, where known) is the corner rule; a
 * custom rule without its rectangle is no placement (null).
 */
function mappingRow(stimulus: number, placement: Placement, own: { width: number; height: number } | null): MappingRecord | null {
  const { rect } = placement
  if (placement.fit === 'custom' && !rect) return null
  const corner = own && rect && rect.x === 0 && rect.y === 0 && rect.width === own.width && rect.height === own.height
  const fit = corner ? 'corner' : placement.fit
  if (fit !== 'custom' || !rect) return { stimulus, recording: SHARED, fit, x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN }
  return { stimulus, recording: SHARED, fit, x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}

const sameMapping = (a: MappingRecord | null, b: MappingRecord | null): boolean =>
  a === b || (!!a && !!b && a.fit === b.fit && (a.fit !== 'custom' || (a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)))

/**
 * How the experiment showed the picture or video for everyone on each of
 * `stimuli`, as one step: their lead rows' mappings, each a chosen rule. A
 * stimulus without a medium is passed over. Null when nothing changes.
 */
export function planPlacement(meta: Pick<EngineMetadata, 'media'>, stimuli: readonly number[], placement: Placement, source: string): MediaPutCommand | null {
  const media = meta.media
  const mappings: { id: number; row: MappingRecord | null }[] = []
  let next = media.mappingIds
  for (const stimulus of stimuli) {
    const m = media.mediumAt(stimulus, SHARED)
    if (!media.isMedium(m)) continue
    const g = media.mappingAt(stimulus, SHARED)
    const was = media.mappingRecord(g)
    const row = mappingRow(stimulus, placement, { width: media.width[m], height: media.height[m] })
    if (sameMapping(was, row)) continue
    mappings.push({ id: was ? g : next++, row })
  }
  return mappings.length > 0 ? { type: 'media.put', mappings, stimuli: new Set(mappings.map(c => c.row?.stimulus ?? media.mapStimulus[c.id])).size, source } : null
}

/**
 * When a screen's video starts on the cell clock, µs, as one step: the
 * medium moves, and so does every outline a person placed against the
 * video (any key drawn by hand or checked after viewing), keys and hidden
 * spans; outlines from a file or copied and not checked stay on the
 * recording. Empty when the screen shows no video or nothing changes.
 */
export function planStart(meta: EngineMetadata, medium: number, startUs: number, source: string): WorkspaceCommand[] {
  const rec = meta.media.mediumRecord(medium)
  if (!rec || rec.frameSource === null || rec.startUs === startUs) return []
  const delta = startUs - rec.startUs
  const out: WorkspaceCommand[] = [{ type: 'media.put', media: [{ id: medium, row: { ...rec, startUs } }], stimuli: 1, source }]
  const tracks: TrackPut[] = []
  for (const [part, list] of outlinesByPart(meta.aois.tracks, medium)) {
    if (!list.some(placedByHand)) continue
    tracks.push({ medium, part, outlines: list.map(t => (placedByHand(t) ? retimed(t, delta) : t)) })
  }
  if (tracks.length > 0) out.push({ type: 'track.put', tracks, source })
  return out
}

/** What a change of a stimulus's file or placement does: its Undo label's verb. */
export type MediaVerb = 'attach' | 'replace' | 'remove' | 'place' | 'start'

/**
 * A media change as its Undo names it, with its reach: the stimulus's
 * name, or how many ("Attach pictures to 12 stimuli", "Remove video from
 * Ad", "Placement of Ad"). `word` names the files ("picture", "videos").
 */
export function mediaLabel(verb: MediaVerb, word: string, reach: string): string {
  switch (verb) {
    case 'attach':
      return `Attach ${word} to ${reach}`
    case 'replace':
      return `Replace ${word} of ${reach}`
    case 'remove':
      return `Remove ${word} from ${reach}`
    case 'place':
      return `Placement of ${reach}`
    case 'start':
      return `Video start of ${reach}`
  }
}

/** What the Screen page types for every recording: a screen row without its recording. */
export type ScreenValues = Omit<ScreenRecord, 'recording'>

/**
 * The screen typed for every recording, as one step: the row for every
 * recording (SHARED) set to `values`, or taken away where nothing is typed
 * in it; with `dropOwn`, the rows of single recordings (a combined study's)
 * go too, so the values reach every recording. Null when nothing changes.
 */
export function planScreen(media: MediaTable, values: ScreenValues, dropOwn: boolean, source: string): MediaPutCommand | null {
  const screens: { id: number; row: ScreenRecord | null }[] = []
  const g = media.screenAt(SHARED)
  const was = media.screenRecord(g)
  const empty = [values.widthPx, values.heightPx, values.widthMm, values.heightMm, values.distanceMm].every(v => !Number.isFinite(v)) && values.coordinates === null
  const row: ScreenRecord | null = empty ? null : { recording: SHARED, ...values }
  const same = (a: ScreenRecord | null, b: ScreenRecord | null) => JSON.stringify(a) === JSON.stringify(b)
  if (!same(was, row)) screens.push({ id: was ? g : media.screenIds, row })
  if (dropOwn) for (let id = 0; id < media.screenIds; id++) if (media.isScreen(id) && media.scrRecording[id] !== SHARED) screens.push({ id, row: null })
  return screens.length > 0 ? { type: 'media.put', screens, stimuli: 0, source } : null
}
