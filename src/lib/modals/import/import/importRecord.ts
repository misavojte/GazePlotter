import type { DatasetExclusionNotice } from '$lib/data/types'
import type { FileInputType, FileMetadataType, ParseSettings } from '$lib/data/ingest/types'
import { describePairingError } from '$lib/data/events/intervals'
import { formatDisplayName } from '$lib/data/ingest/formats/registry'
import { readEntries, shortfall } from '$lib/data/ingest/ingest'
import { QUESTIONS } from '$lib/data/ingest/formats/questions'
import { savedAnswer } from '$lib/data/ingest/kernel/question'
import { naturalCompare } from '$lib/shared/naturalCompare'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { CHANNEL_IMPORTED } from '$lib/data/libraries'
import { PART_ROW } from '$lib/data/parts/library'
import { NONE } from '$lib/data/parts/table'
import { TOBII_INTERVAL_MARKERS } from '$lib/data/ingest/formats/lib/rows/tobiiParsingConfig'

/**
 * What Import says about the loaded data: where it came from and what was
 * left out. Counts of stimuli, AOIs and events are the libraries' to show;
 * the app's own state (errors, memory) goes with an error's Copy details.
 */
export interface ImportRecord {
  /** A saved workspace the data was opened from; null when the data was read
   *  from the export itself. */
  opened: ImportEntry[] | null
  /** Each read the study was made from, oldest first: the original export,
   *  recordings added to it, each workspace combined into it. Empty when it
   *  was read before GazePlotter 1.7.0, which kept no record of it. */
  sources: ImportSource[]
  /** Which AOIs share fixations now, from the current AOIs (`overlapReport`). */
  overlaps: string[]
  /** Recordings left out of the dataset, sorted by stimulus; a frame's rows
   *  after the scene recording it comes from, sorted under it. */
  excluded: ExcludedRow[]
}

export interface ImportFile {
  name: string
  size: number
}

/** A row of Import's file list: a file, or a folder with the files read from it, by their paths inside it, folded under it. */
export interface ImportEntry extends ImportFile {
  /** A folder's files; empty for a file. */
  files: ImportFile[]
}

export interface ImportSource {
  files: ImportEntry[]
  /** The format's name ("Tobii Pro Lab"). */
  format: string
  /** ISO time of the read. */
  readAt: string
  /** Milliseconds the read took. */
  duration: number
  gazePlotterVersion: string
  /** How the files were read: the answer to the format's question, the
   *  delimiters and encoding, and what the read noted. */
  details: { label: string; value: string }[]
}

export interface ExcludedRow {
  /** The scene recording's stimulus a frame recording comes from; null for any other row. */
  scene: string | null
  stimulus: string
  participant: string
  issue: string
  /** Seconds into the recording. */
  time: number
}

/** A record's files as rows: each folder once, its files under it. */
const entriesOf = (input: FileInputType): ImportEntry[] =>
  readEntries(input.fileNames.map((name, i) => ({ name, size: input.fileSizes[i] ?? 0 }))).map(entry => {
    const size = entry.files.reduce((sum, f) => sum + f.size, 0)
    const folder = entry.files[0]?.name !== entry.name
    return { name: entry.name, size, files: folder ? entry.files.map(f => ({ name: f.name.slice(entry.name.length + 1), size: f.size })) : [] }
  })

/** The loaded data in a few words: one file or folder by name, else the first and how many more. */
export function headline(entries: readonly ImportEntry[]): string {
  if (entries.length === 0) return ''
  return entries.length === 1 ? entries[0].name : `${entries[0].name} and ${entries.length - 1} more`
}

const sameFiles = (a: FileInputType, b: FileInputType): boolean =>
  a.parseDate === b.parseDate &&
  a.fileNames.length === b.fileNames.length &&
  a.fileNames.every((name, i) => name === b.fileNames[i] && a.fileSizes[i] === b.fileSizes[i])

const DELIMITERS: Record<string, string> = {
  '\t': 'tab',
  ',': 'comma',
  ';': 'semicolon',
  ' ': 'space',
  '|': 'vertical bar',
  '\n': 'line feed',
  '\r\n': 'carriage return and line feed',
  '\r': 'carriage return',
}
const delimiterName = (text: string): string => DELIMITERS[text] ?? JSON.stringify(text)

const ENCODINGS: Record<ParseSettings['encoding'], string> = {
  'utf-8': 'UTF-8',
  'utf-16le': 'UTF-16 (little-endian)',
  'utf-16be': 'UTF-16 (big-endian)',
}

/**
 * A saved answer (`tobii-stimuli=web`) as the question and the choice it
 * named, then, for a choice no longer offered, what the read holds now. The
 * note is said from the answer each time the record is shown, never saved.
 */
function describeAnswer(setting: string): { label: string; value: string }[] {
  const read = savedAnswer(QUESTIONS, setting)
  if (!read) return [{ label: 'Answer', value: setting }]
  const { question, choice } = read
  const params = choice.params?.map((name, i) => `${name} ${read.params[i]}`).join(', ')
  const answer = { label: question.title, value: params ? `${choice.label} (${params})` : choice.label }
  return 'note' in choice ? [answer, { label: 'Note', value: choice.note(read.params) }] : [answer]
}

function sourceOf(metadata: FileMetadataType): ImportSource | [] {
  // A failed read shows on the error screen, not as a source.
  if (metadata.status !== 'success') return []
  const settings = metadata.parseSettings
  const short = shortfall(metadata)
  return {
    files: entriesOf(metadata),
    format: formatDisplayName(settings.type),
    readAt: metadata.parseDate,
    duration: metadata.parseDuration,
    gazePlotterVersion: metadata.gazePlotterVersion,
    details: [
      ...(settings.userInputSetting ? describeAnswer(settings.userInputSetting) : []),
      { label: 'Columns separated by', value: delimiterName(settings.columnDelimiter) },
      { label: 'Rows separated by', value: delimiterName(settings.rowDelimiter) },
      { label: 'Text encoding', value: ENCODINGS[settings.encoding] ?? settings.encoding },
      ...(metadata.warnings ?? []).map(note => ({ label: 'Note', value: note })),
      ...(short ? [{ label: 'Note', value: short }] : []),
    ],
  }
}

/** Where a left-out recording's frame comes from: the scene's stimulus, or null. */
export type SceneOf = (stimulus: string, participant: string) => string | null

/**
 * The scene a left-out frame recording comes from, read from the events the
 * import keeps: a frame is the gaze mapped onto a snapshot between its
 * markers (`Shelf A IntervalStart`), and those markers stay imported events
 * on the participant's scene recording. The stimulus that recording shows is
 * the scene. Names are the file's (part names), as the notices are. Null for
 * a row with no such marker: a page, or a 1.x interval stimulus.
 */
export function frameScenes(engine: DataEngine): SceneOf {
  const meta = engine.metadata
  if (!meta) return () => null
  const reader = engine.getEventReader()
  const stimuli = Math.min(reader.stimuliCount, meta.stimuli.partIds)
  return (stimulus, participant) => {
    const marker = meta.channels.partNamed(CHANNEL_IMPORTED, `${stimulus} ${TOBII_INTERVAL_MARKERS.startSuffix}`)
    const person = meta.participants.partNamed(PART_ROW, participant)
    if (marker === NONE || person === NONE || person >= reader.participantCount) return null
    for (let s = 0; s < stimuli; s++) {
      if (meta.stimuli.partName[s] === stimulus) continue
      const c = reader.channelOf(s, marker)
      if (c >= 0 && reader.occurrences(s, c, person).length > 0) return meta.stimuli.partName[s]
    }
    return null
  }
}

export function buildImportRecord(
  input: FileInputType | null,
  reads: readonly FileMetadataType[],
  overlaps: readonly string[],
  exclusions: readonly DatasetExclusionNotice[],
  sceneOf: SceneOf = () => null
): ImportRecord {
  const last = reads.at(-1)
  const opened = input !== null && (last === undefined || !sameFiles(input, last)) ? entriesOf(input) : null
  const placed = exclusions.map(notice => ({ notice, scene: sceneOf(notice.stimulus, notice.participant) }))
  // A frame sorts under its scene: by the scene's name, then after the scene's own rows.
  const key = (row: { notice: DatasetExclusionNotice; scene: string | null }) => row.scene ?? row.notice.stimulus
  return {
    opened,
    sources: reads.flatMap(sourceOf),
    overlaps: [...overlaps],
    excluded: placed
      .sort(
        (a, b) =>
          naturalCompare(key(a), key(b)) ||
          Number(a.scene !== null) - Number(b.scene !== null) ||
          naturalCompare(a.notice.stimulus, b.notice.stimulus) ||
          naturalCompare(a.notice.participant, b.notice.participant)
      )
      .flatMap(({ notice, scene }) =>
        notice.issues.map(issue => ({
          scene,
          stimulus: notice.stimulus,
          participant: notice.participant,
          issue: describePairingError(issue.kind),
          time: issue.timeSeconds,
        }))
      ),
  }
}
