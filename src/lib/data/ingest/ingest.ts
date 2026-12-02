/**
 * One upload, in process: the steps the app's ingest service runs around the
 * worker (partition, starter seeding, event files) as plain functions, and
 * `ingest`, which composes them with the job for headless callers. Files are
 * `File`s: a browser upload, or in Node `new File([await openAsBlob(path)], name)`.
 */
import { DataEngine } from '../engine/dataEngine.svelte'
import type { DataType, EventDataUpdate } from '../types'
import type { WorkspaceLayoutItem } from '../types'
import { createDefaultMetricInstances } from '$lib/metrics/instances'
import { mediaKindOf } from '../media/stimulusMedia'
import { foldMerges } from '../merge/applyMerges'
import {
  buildDataTypeFromCsvEvents,
  mergeIntoStimulusMap,
  parseCsvEventText,
  resolveContributionsForEngine,
  type StimulusMap,
  type UnmatchedEventRows,
} from './formats/csvEvent'
import { FORMAT_REGISTRY, detectEnrichmentFormat } from './formats/registry'
import type { EnrichmentFormatDefinition } from './kernel/format'
import { IngestJob } from './kernel/job'
import { answerWords } from './kernel/question'
import { QUESTIONS } from './formats/questions'
import type { IngestResult } from './kernel/result'
import type { FileMetadataType, ParseSettings } from './types'
import type { EventContribution } from './kernel/sink'
import { blobSource, probeFromText } from './kernel/source'

/** An upload file claimed by an enrichment format during partition. */
export type ClaimedEventFile = { file: File; format: EnrichmentFormatDefinition }

/**
 * Partitions uploaded files into eye-tracking sources (for the job), event
 * files (claimed by ENRICHMENT_FORMATS, consumed after the load), and
 * stimulus reference media (images/videos, matched to stimuli by file name
 * after the load). Detection is registry-driven. One routing policy lives
 * here, not in a format: a LONE .json upload is a workspace (workspace
 * precedence), unless `loneJsonMayBeEvents` asks for the content to decide:
 * the app does, when a loaded dataset could take the events.
 */
export async function partitionUploadFiles(
  files: File[],
  { loneJsonMayBeEvents = false }: { loneJsonMayBeEvents?: boolean } = {}
): Promise<{
  eyeFiles: File[]
  eventFiles: ClaimedEventFile[]
  mediaFiles: File[]
}> {
  const eyeFiles: File[] = []
  const eventFiles: ClaimedEventFile[] = []
  const mediaFiles: File[] = []
  for (const file of files) {
    const ext = file.name.split('.').pop()?.toLowerCase()
    const loneJson = ext === 'json' && files.length === 1 && !loneJsonMayBeEvents
    if (ext === 'gazeplotter' || loneJson) {
      eyeFiles.push(file)
      continue
    }
    // Media is claimed by mime/extension BEFORE the text probe: the content
    // is binary and no data format could ever claim it.
    if (mediaKindOf(file) !== null) {
      mediaFiles.push(file)
      continue
    }
    try {
      const slice = await file.slice(0, 256 * 1024).text()
      const format = detectEnrichmentFormat(probeFromText(slice, { fileName: file.name }))
      if (format) {
        eventFiles.push({ file, format })
        continue
      }
    } catch {
      // Unreadable probe: let the job report the real error.
    }
    eyeFiles.push(file)
  }
  return { eyeFiles, eventFiles, mediaFiles }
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

/** CSV event rows resolved against the loaded dataset's stimulus and
 *  participant names, merged into one map per stimulus. `unmatched` counts
 *  and names the rows that matched nothing; `unmatchedFiles` names the files
 *  none of whose rows matched. */
export function resolveCsvEvents(
  engine: DataEngine,
  byFile: { name: string; contributions: EventContribution[] }[],
  into: StimulusMap = new Map()
): {
  stimulusMap: StimulusMap
  warnings: string[]
  unmatched: UnmatchedEventRows
  unmatchedFiles: string[]
} {
  const meta = engine.metadata!
  const warnings: string[] = []
  const unmatched: UnmatchedEventRows = { rows: 0, stimuli: [], participants: [] }
  const unmatchedFiles: string[] = []
  const addUnique = (target: string[], names: string[]) => {
    for (const name of names) if (!target.includes(name)) target.push(name)
  }
  for (const { name, contributions } of byFile) {
    const resolved = resolveContributionsForEngine(
      contributions,
      meta.stimuli.data,
      meta.participants.data,
      meta.participants.data.length,
      meta.aois.data
    )
    warnings.push(...resolved.warnings.map(w => `${name}: ${w}`))
    unmatched.rows += resolved.unmatched.rows
    addUnique(unmatched.stimuli, resolved.unmatched.stimuli)
    addUnique(unmatched.participants, resolved.unmatched.participants)
    if (resolved.stimulusMap.size === 0) unmatchedFiles.push(name)
    mergeIntoStimulusMap(into, resolved.stimulusMap)
  }
  return { stimulusMap: into, warnings, unmatched, unmatchedFiles }
}

/**
 * Event channels folded into the LOADED dataset's channels, as the
 * per-stimulus replacement payloads `updateEventDataBatch` and the
 * `updateEventData` command take. A channel whose name equals an existing
 * channel's displayed name joins it (occurrences concatenated per
 * participant, the rule files of one upload already follow); any other is
 * appended after the existing ones, whose display order is kept.
 * `channels` counts the distinct channel names brought in, `stimuli` the
 * stimuli they land on.
 */
export function eventUpdatesMergedWithLoaded(
  engine: DataEngine,
  stimulusMap: StimulusMap
): { updates: EventDataUpdate[]; channels: number; stimuli: number } {
  const meta = engine.metadata!
  const participantCount = meta.participants.data.length
  const reader = engine.getEventReader()
  const names = new Set<string>()
  const updates: EventDataUpdate[] = []
  for (const [stimulusId, incoming] of stimulusMap) {
    if (incoming.size === 0) continue
    const channelDefs = (meta.eventData.data[stimulusId] ?? []).map(def => [...def])
    const existingBuffers = reader.getStimulusJson(stimulusId)
    const eventBuffers = channelDefs.map((_, c) =>
      Array.from({ length: participantCount }, (_, p) => [...(existingBuffers[c]?.[p] ?? [])])
    )
    const stored = meta.eventData.orderVector?.[stimulusId] ?? []
    const orderVector =
      stored.length === channelDefs.length ? [...stored] : channelDefs.map((_, i) => i)
    const byDisplayedName = new Map(channelDefs.map((def, i) => [def[1] || def[0], i]))

    for (const [name, entry] of incoming) {
      names.add(name)
      let index = byDisplayedName.get(name)
      if (index === undefined) {
        index = channelDefs.length
        channelDefs.push([...entry.def])
        eventBuffers.push(Array.from({ length: participantCount }, () => []))
        orderVector.push(index)
        byDisplayedName.set(name, index)
      }
      const target = eventBuffers[index]
      entry.perParticipant.forEach((occurrences, p) => {
        if (p < participantCount) target[p].push(...occurrences)
      })
    }
    updates.push({ stimulusId, channelDefs, eventBuffers, orderVector })
  }
  return { updates, channels: names.size, stimuli: updates.length }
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
   * Recordings: how they were read. `files` are the gaze recordings, with the
   * sizes their `File`s report; `bytesRead` is counted by the parser as it
   * took bytes in, so it is the sum of those sizes when all was read.
   */
  parsed?: { settings: ParseSettings; formats: string[]; bytesRead: number; files: { name: string; bytes: number }[] }
  /** A workspace file: the record of the files it was made from, as saved in it. */
  fileMetadata?: FileMetadataType | null
  /** Recordings added to a study in this upload: how they were read, as `parsed` says it for a dataset. */
  appended?: { settings: ParseSettings; formats: string[]; bytesRead: number; files: { name: string; bytes: number }[] }
}

/** The whole upload, headless: no worker, no dialogs, no media decoding. */
export async function ingest(files: File[], options: IngestOptions = {}): Promise<Ingested> {
  const { eyeFiles, eventFiles, mediaFiles } = await partitionUploadFiles(files)
  const warnings = mediaFiles.map(f => `${f.name}: reference media is not loaded headlessly`)
  const csvFiles: File[] = []
  for (const { file, format } of eventFiles) {
    if (format.consume !== 'contributions')
      throw new Error(`${file.name}: ${format.displayName} files are mapped in the app, not headlessly`)
    csvFiles.push(file)
  }
  const events = await csvEventContributions(csvFiles)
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

  let bytesRead = 0
  /** One job over `group`: workspaces combine, recordings parse into one dataset. */
  const read = async (group: File[]): Promise<IngestResult> => {
    const job = new IngestJob(
      group.map(f => f.name),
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
        reportBytes: n => {
          bytesRead += n
        },
      }
    )
    let out: IngestResult | null = null
    for (const file of group) out = await job.add(blobSource(file.name, file))
    if (!out) throw new Error('No files to ingest')
    return out
  }
  // A study and recordings: the recordings are added to the study, as a later
  // collection of it (`combineWorkspaces`: matched by name in the file, so the
  // study's renames, selections, design, metrics, plots and media hold for them).
  const studies = eyeFiles.filter(f => /\.gazeplotter$/i.test(f.name))
  const recordings = eyeFiles.filter(f => !studies.includes(f))
  let result: IngestResult
  let appended: { files: File[]; settings: ParseSettings; formats: string[]; bytesRead: number } | null = null
  if (studies.length > 0 && recordings.length > 0) {
    const study = await read(studies)
    bytesRead = 0
    const added = await read(recordings)
    if (study.kind !== 'workspace' || added.kind !== 'dataset') throw new Error('No files to ingest')
    appended = { files: recordings, settings: added.settings, formats: added.formats ?? [added.settings.type], bytesRead }
    const { combineWorkspaces } = await import('./workspace/combine')
    // The study is the base: its ids, layout and library stay. The recordings bring no library of
    // their own, so a starter metric the study replaced does not come back beside it.
    const wrapped = { kind: 'workspace' as const, version: study.version, data: { ...added.data, metricInstances: [] }, fileMetadata: null, gridItems: [] }
    result = combineWorkspaces(
      [
        { name: studies.map(f => f.name).join(', '), workspace: study },
        { name: recordings.map(f => f.name).join(', '), workspace: wrapped },
      ],
      { base: 'first' }
    )
  } else result = await read(eyeFiles)
  if (result.kind === 'dataset') seedStarterMetrics(result.data)
  warnings.push(...(result.warnings ?? []))
  for (const dropped of result.data.dataExclusions ?? []) {
    warnings.push(`${dropped.participant} on ${dropped.stimulus} excluded: malformed interval markers`)
  }
  // A workspace file is original-on-disk: pristine data plus the merge log,
  // folded on load as the app does in applyParsedData.
  engine.loadDataset(result.kind === 'workspace' ? foldMerges(result.data) : result.data)
  if (events.byFile.length > 0) {
    const resolved = resolveCsvEvents(engine, events.byFile)
    warnings.push(...resolved.warnings)
    // Merged, not replaced: the gaze files may bring channels of their own.
    engine.updateEventDataBatch(eventUpdatesMergedWithLoaded(engine, resolved.stimulusMap).updates)
  }
  return {
    engine,
    kind: result.kind,
    warnings,
    ...(result.kind === 'workspace' ? { gridItems: result.gridItems, mediaBlobs: result.mediaBlobs } : {}),
    ...(result.kind === 'dataset'
      ? { parsed: { settings: result.settings, formats: result.formats ?? [result.settings.type], bytesRead, files: eyeFiles.map(f => ({ name: f.name, bytes: f.size })) } }
      : { fileMetadata: result.fileMetadata }),
    ...(appended
      ? { appended: { settings: appended.settings, formats: appended.formats, bytesRead: appended.bytesRead, files: appended.files.map(f => ({ name: f.name, bytes: f.size })) } }
      : {}),
  }
}
