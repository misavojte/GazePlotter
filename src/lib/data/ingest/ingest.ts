/**
 * One upload, in process: the steps the app's ingest service runs around the
 * worker (partition, starter seeding, event files) as plain functions, and
 * `ingest`, which composes them with the job for headless callers. An upload
 * is files and folders (`Upload`): `File`s of a browser upload, or in Node
 * `new File([await openAsBlob(path)], name)`, and a dropped folder with its
 * files by path.
 */
import { DataEngine } from '../engine/dataEngine.svelte'
import { eventsPastEndText } from '../engine/selectors/eventDataSelectors'
import type { DataType } from '../types'
import { cellParticipants, type EventEntry } from '../events/store'
import type { PartPatch } from '../parts/table'
import type { EngineMetadata, WorkspaceLayoutItem } from '../types'
import type { WorkspaceCommand } from '$lib/workspace/commands/types'
import { planAoi } from '../aois/plan'
import { planMediaChanges, type ScreenChange } from '../media/mediaChange'
import { NONE } from '../parts/table'
import { createDefaultMetricInstances } from '$lib/metrics/instances'
import { mediaKindOf } from '../media/stimulusMedia'
import { isBeGazeAoiFile } from '../aois/aoiFiles'
import { buildDataTypeFromCsvEvents, detectCsvEventHeader, parseCsvEventText } from './formats/csvEvent'
import { FORMAT_REGISTRY, claimsWholeFolder } from './formats/registry'
import { IngestJob, detectStreamFormat } from './kernel/job'
import { answerWords } from './kernel/question'
import { QUESTIONS } from './formats/questions'
import type { IngestResult, ReadFile, ScreenRead } from './kernel/result'
import { formatFileSize, sumFileSizes } from '$lib/shared/format'
import type { FileMetadataType, ParseSettings } from './types'
import { ChannelChange, describeUnmatchedEvents, resolveEvents, type EventContribution, type UnmatchedEventRows } from './kernel/sink'
import { blobSource, probeFromText } from './kernel/source'
import { v6OverlapNote } from './overlapReport'

/** A dropped or picked folder: its name and its files, each by its path inside it (`sub/name`). */
export interface UploadFolder {
  name: string
  files: readonly { path: string; file: File }[]
}

/** What a person hands over: files, and folders. */
export type Upload = File | UploadFolder

/** A file the job reads, with its path: its own name, or `folder/sub/name` in a folder kept together. */
export interface UploadFile {
  path: string
  file: File
}

export const isFolder = (item: Upload): item is UploadFolder => 'files' in item

/** An upload's size: a folder's is all its files'. */
export const uploadBytes = (item: Upload): number => (isFolder(item) ? item.files.reduce((sum, f) => sum + f.file.size, 0) : item.size)

/**
 * Files as a person names what they loaded: each folder once, by its name,
 * with its files in it; each other file on its own. In the order given.
 */
export function readEntries<T extends { name: string }>(files: readonly T[]): { name: string; files: T[] }[] {
  const out: { name: string; files: T[] }[] = []
  const folders = new Map<string, { name: string; files: T[] }>()
  for (const file of files) {
    const at = file.name.indexOf('/')
    if (at < 0) {
      out.push({ name: file.name, files: [file] })
      continue
    }
    const name = file.name.slice(0, at)
    const known = folders.get(name)
    if (known) known.files.push(file)
    else {
      const entry = { name, files: [file] }
      folders.set(name, entry)
      out.push(entry)
    }
  }
  return out
}

/**
 * Why a read cannot be trusted, or null: the parser took in other than the
 * sizes of the files it read (a 7.8 GiB file once read as its first 3.8).
 * Worked out each time it is shown, never stored. Null for a record that
 * did not measure it (`bytesRead` absent).
 */
export function shortfall(meta: FileMetadataType): string | null {
  if (meta.status !== 'success' || meta.bytesRead === undefined) return null
  const expected = sumFileSizes(meta.fileSizes)
  if (meta.bytesRead === expected) return null
  const names = readEntries(meta.fileNames.map(name => ({ name }))).map(entry => entry.name)
  return (
    `read ${formatFileSize(meta.bytesRead)} of ${formatFileSize(expected)} in ${names.join(', ')}: ` +
    (meta.bytesRead < expected ? 'the files were not read to their end' : 'more was read than the files hold')
  )
}

/**
 * Partitions an upload into eye-tracking sources (for the job), event
 * files (claimed by their header, consumed after the load), and
 * screen files: pictures, videos and AOI files, matched to the study's
 * screens by file name after the load (`screenFiles.ts`). A folder an
 * archive format reads whole (a BeGaze experiment folder) goes to the job
 * as it is, its files by path; any other folder's files go as if dropped
 * one by one. Detection is registry-driven. One routing policy lives here,
 * not in a format: a LONE .json upload is a workspace (workspace
 * precedence), unless `loneJsonMayBeData` asks for the content to decide:
 * the app does, when a loaded dataset could take the events or AOIs.
 */
export async function partitionUploadFiles(
  items: readonly Upload[],
  { loneJsonMayBeData = false }: { loneJsonMayBeData?: boolean } = {}
): Promise<{
  eyeFiles: UploadFile[]
  eventFiles: File[]
  screenFiles: File[]
}> {
  const eyeFiles: UploadFile[] = []
  const eventFiles: File[] = []
  const screenFiles: File[] = []
  const files: File[] = []
  for (const item of items) {
    if (!isFolder(item)) {
      files.push(item)
      continue
    }
    const inFolder = item.files.map(f => ({ path: `${item.name}/${f.path}`, file: f.file }))
    if (await claimsWholeFolder(inFolder)) eyeFiles.push(...inFolder)
    else files.push(...item.files.map(f => f.file))
  }
  for (const file of files) {
    const ext = file.name.split('.').pop()?.toLowerCase()
    const loneJson = ext === 'json' && files.length === 1 && eyeFiles.length === 0 && !loneJsonMayBeData
    if (ext === 'gazeplotter' || loneJson) {
      eyeFiles.push({ path: file.name, file })
      continue
    }
    // Media is claimed by mime/extension BEFORE the text probe: the content
    // is binary and no data format could ever claim it.
    if (mediaKindOf(file) !== null) {
      screenFiles.push(file)
      continue
    }
    try {
      const slice = await file.slice(0, 256 * 1024).text()
      if (looksLikeAoiFile(ext ?? '', slice)) {
        screenFiles.push(file)
        continue
      }
      if (detectCsvEventHeader(probeFromText(slice, { fileName: file.name }).headerRow)) {
        eventFiles.push(file)
        continue
      }
    } catch {
      // Unreadable probe: let the job report the real error.
    }
    eyeFiles.push({ path: file.name, file })
  }
  return { eyeFiles, eventFiles, screenFiles }
}

/** Whether a text is a recording or a file of events: a format or the event columns claim its first bytes. */
export function isRecordingText(text: string, fileName = ''): boolean {
  const probe = probeFromText(text.slice(0, 256 * 1024), { fileName })
  return detectStreamFormat(FORMAT_REGISTRY.stream, probe) !== null || detectCsvEventHeader(probe.headerRow)
}

/**
 * A fresh dataset's screens (`ScreenRead`) as screen changes: names
 * resolved to the stimulus and participant they name, and each file's path
 * to the uploaded File it names (`uploaded`), so screens naming one path
 * share one File and the plan stores it once. `notes` names what matched
 * nothing and the AOIs left out, each once.
 */
export function screenChangesOf(meta: EngineMetadata, screens: readonly ScreenRead[], uploaded: readonly UploadFile[]): { changes: ScreenChange[]; notes: string[] } {
  const byPath = new Map(uploaded.map(f => [f.path, f.file]))
  const changes: ScreenChange[] = []
  const notes = new Set<string>()
  for (const screen of screens) {
    const stimulus = meta.stimuli.itemNamed(screen.stimulus)
    const participant = screen.participant === null ? null : meta.participants.itemNamed(screen.participant)
    if (stimulus === NONE || participant === NONE) {
      notes.add(`${screen.stimulus}${screen.participant === null ? '' : `, ${screen.participant}`}: no recording to show it on.`)
      continue
    }
    if (screen.file) {
      const { path, ...read } = screen.file
      const blob = byPath.get(path)
      if (blob) changes.push({ stimulus, participant, file: { ...read, blob } })
      else notes.add(`${path}: not in the upload.`)
    }
    if (screen.placement && participant === null) changes.push({ stimulus, placement: screen.placement })
    if (screen.aois) {
      changes.push({ stimulus, participant, aois: screen.aois, keep: false })
      for (const l of screen.aois.left) notes.add(`${screen.stimulus}: ${l.name}, ${l.why}`)
    }
  }
  return { changes, notes: [...notes] }
}

/**
 * Steps a load sets directly, outside the command bus: a load's history
 * starts fresh, so what rides along with it is part of it, no step of its own.
 */
export function applyLoadSteps(engine: DataEngine, steps: readonly WorkspaceCommand[]): void {
  for (const step of steps) {
    const now = engine.metadata
    if (step.type === 'media.put') engine.applyMedia(step)
    else if (now && (step.type === 'aoi.put' || step.type === 'track.put')) engine.applyAoiEdit(planAoi(now, [step]).edit)
    else throw new Error(`A load does not apply ${step.type}`)
  }
}

/**
 * Whether a file's first bytes read as a vendor AOI file: BeGaze AOI XML,
 * or Tobii AOIs (.aois, or JSON with AOIs and key frames). The whole file
 * is read after the load (`readAoiFile`); one that then reads as none is
 * named in a warning.
 */
function looksLikeAoiFile(ext: string, slice: string): boolean {
  if (isBeGazeAoiFile(slice)) return true
  if (ext === 'aois') return true
  return ext === 'json' && /"Aois"\s*:/.test(slice) && /"KeyFrames"\s*:/.test(slice)
}

/** Fresh datasets get the starter metric library; a workspace carries its own. */
export function seedStarterMetrics(data: DataType): DataType {
  data.metricInstances = createDefaultMetricInstances()
  return data
}

/** The rows of CSV event files, each warning prefixed with its file name. */
export async function csvEventContributions(
  files: File[]
): Promise<{ byFile: { name: string; contributions: EventContribution[] }[]; warnings: string[] }> {
  const warnings: string[] = []
  const byFile = []
  for (const file of files) {
    const parsed = parseCsvEventText(await file.text())
    warnings.push(...parsed.warnings.map(w => `${file.name}: ${w}`))
    byFile.push({ name: file.name, contributions: parsed.contributions })
  }
  return { byFile, warnings }
}

/** A dataset from CSV event rows alone (an event-only upload). */
export function eventOnlyDataset(
  contributions: EventContribution[]
): { data: DataType; warnings: string[] } {
  const built = buildDataTypeFromCsvEvents(contributions)
  return { data: seedStarterMetrics(built.data), warnings: built.warnings }
}

/**
 * CSV event files for the LOADED dataset, resolved file by file into one
 * event import (`events.put`) by `resolveEvents`. `unmatched` counts and
 * names the rows that matched nothing; `unmatchedFiles` names the files none
 * of whose rows matched; `matched` says whether any row did. `update` holds
 * only the (stimulus row, part, participant row) cells whose occurrences
 * differ from what counts now, as the store's next entry, with the channel
 * parts and stimulus rows it changes; null when the files bring nothing new.
 */
export function eventChangeForLoaded(
  engine: DataEngine,
  byFile: { name: string; contributions: EventContribution[] }[]
): {
  unmatched: UnmatchedEventRows
  unmatchedFiles: string[]
  matched: boolean
  update: { patch: PartPatch; entry: EventEntry; channels: number; stimuli: number } | null
} {
  const meta = engine.metadata
  if (!meta) throw new Error('No dataset is loaded')
  const change = new ChannelChange(meta.channels, meta.participants.partIds)
  const unmatched: UnmatchedEventRows = { rows: 0, stimuli: [], participants: [] }
  const unmatchedFiles: string[] = []
  let rows = 0
  for (const { name, contributions } of byFile) {
    const before = unmatched.rows
    resolveEvents(meta.stimuli, meta.participants, meta.channels, contributions, { aois: meta.aois, change, unmatched })
    if (unmatched.rows - before === contributions.length) unmatchedFiles.push(name)
    rows += contributions.length
  }
  const store = engine.eventStore
  const all = change.cells()
  const cells = store.novel(all)
  // An event file names only the participants with an occurrence: those are what it covers.
  const update = cells ? { patch: change.patch, entry: { ...cells, id: store.nextId, covers: cellParticipants(all) }, channels: new Set(cells.part).size, stimuli: new Set(cells.stimulus).size } : null
  return { unmatched, unmatchedFiles, matched: unmatched.rows < rows, update }
}

export interface IngestOptions {
  /** Answers by question id, as typed: `{ 'begaze-eye': 'right' }`. An unanswered question is an error. */
  prompts?: Record<string, string>
}

export interface Ingested {
  engine: DataEngine
  /** 'dataset' for recordings, 'workspace' for a saved GazePlotter file. */
  kind: IngestResult['kind']
  warnings: string[]
  /** The saved plot layout of a workspace file. */
  gridItems?: WorkspaceLayoutItem[]
  /** A workspace file's stimulus media, by stimulus id: slices of the file, read when written. */
  mediaBlobs?: Record<number, Blob>
  /**
   * Recordings: how they were read. `files` are the files read (a folder's
   * only those its format read, by their paths in the upload), with the sizes
   * their `File`s report; `bytesRead` is counted by the parser as it took
   * bytes in, so it is the sum of those sizes when all was read.
   */
  parsed?: { settings: ParseSettings; formats: string[]; bytesRead: number; files: ReadFile[] }
  /** A workspace file: the records of the reads it was made from, as saved in it, oldest first. */
  reads?: FileMetadataType[]
  /** Recordings added to a study in this upload: how they were read, as `parsed` says it for a dataset. */
  appended?: { settings: ParseSettings; formats: string[]; bytesRead: number; files: ReadFile[] }
}

/** The whole upload, headless: no worker, no dialogs, no media decoding. A folder's screens are put on the study as read, not decoded. */
export async function ingest(items: readonly Upload[], options: IngestOptions = {}): Promise<Ingested> {
  const { eyeFiles, eventFiles, screenFiles } = await partitionUploadFiles(items)
  const warnings = screenFiles.map(f => `${f.name}: pictures, videos and AOI files are added in the app, not headlessly`)
  const events = await csvEventContributions(eventFiles)
  warnings.push(...events.warnings)

  const engine = new DataEngine()
  if (eyeFiles.length === 0) {
    const contributions = events.byFile.flatMap(f => f.contributions)
    if (contributions.length === 0) throw new Error('No gaze data and no valid event rows')
    const built = eventOnlyDataset(contributions)
    warnings.push(...built.warnings)
    engine.loadDataset(built.data)
    return { engine, kind: 'dataset', warnings }
  }

  // One job over every gaze file: a study among them takes the recordings in
  // as a later collection, its name map applied first (`IngestJob`).
  const job = new IngestJob(
    eyeFiles.map(f => f.path),
    FORMAT_REGISTRY,
    {
      // A prompt is a parsing decision; headless, it is answered up front or
      // the run stops, never guessed.
      prompt: async id => {
        const answer = options.prompts?.[id]
        const question = QUESTIONS.find(q => q.id === id)!
        if (answer === undefined)
          throw new Error(`${question.text} The answer is ${answerWords(question)}: pass prompts: { '${id}': answer }`)
        return answer
      },
      // Headless, nothing shows progress; the job counts the bytes read itself.
      reportBytes: () => {},
      skipBytes: () => {},
    }
  )
  let out: IngestResult | null = null
  for (const { path, file } of eyeFiles) out = await job.add(blobSource(path, file))
  if (!out) throw new Error('No files to ingest')
  const result: IngestResult = out
  const appended = result.kind === 'workspace' ? (result.appended ?? null) : null
  if (result.kind === 'dataset') seedStarterMetrics(result.data)
  warnings.push(...(result.warnings ?? []), ...(result.kind === 'dataset' ? (result.report ?? []) : (appended?.report ?? [])))
  for (const dropped of result.data.dataExclusions ?? []) {
    warnings.push(`${dropped.participant} on ${dropped.stimulus} excluded: its start and end markers do not pair`)
  }
  engine.loadDataset(result.data)
  const meta = engine.metadata
  const cells = engine.cells
  if (result.kind === 'dataset' && result.screens.length > 0 && meta && cells) {
    const { changes, notes } = screenChangesOf(meta, result.screens, eyeFiles)
    warnings.push(...notes)
    applyLoadSteps(engine, planMediaChanges(meta, cells, changes, 'ingest.screens'))
  }
  // A study opened from a version 6 file says once what its overlapping AOIs now do in plots.
  const v6Note = result.kind === 'workspace' && result.fromV6 ? v6OverlapNote(engine) : null
  if (v6Note) warnings.push(v6Note)
  if (events.byFile.length > 0) {
    const resolved = eventChangeForLoaded(engine, events.byFile)
    const skipped = describeUnmatchedEvents(resolved.unmatched)
    if (skipped) warnings.push(skipped)
    // A newer entry: per recording and channel it supersedes what the gaze files brought.
    // Rows that all matched nothing are told by `skipped` alone.
    if (resolved.update) engine.applyEvents(resolved.update.patch, [resolved.update.entry], [])
    else if (resolved.matched) warnings.push('Nothing new in these files.')
  }
  const pastEnd = eventsPastEndText(engine)
  if (pastEnd) warnings.push(`${pastEnd}.`)
  return {
    engine,
    kind: result.kind,
    warnings,
    ...(result.kind === 'workspace' ? { gridItems: result.gridItems, mediaBlobs: result.mediaBlobs } : {}),
    ...(result.kind === 'dataset'
      ? { parsed: { settings: result.settings, formats: result.formats ?? [result.settings.type], bytesRead: result.bytesRead, files: result.files } }
      : { reads: result.reads }),
    ...(appended
      ? { appended: { settings: appended.settings, formats: appended.formats, bytesRead: appended.bytesRead, files: appended.files } }
      : {}),
  }
}
