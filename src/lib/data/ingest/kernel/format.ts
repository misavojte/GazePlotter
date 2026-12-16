import type { GazeFrame } from '$lib/data/evidence/types'
/**
 * Format contract — see `src/lib/data/ingest/README.md` for the model and
 * `src/lib/data/ingest/formats/` for every implementation.
 *
 * A format is a self-contained module that (1) recognizes its files from a
 * `SourceProbe` and (2) reads them into the `DatasetSink`. There are four
 * kinds, distinguished by what they consume and produce:
 *
 *  - 'stream'     sequential text data, read file-by-file into the shared
 *                 sink (all eye-tracker exports).
 *  - 'archive'    binary bundles taken by reference (each file a Blob read
 *                 by range, never a whole buffer), read as one group into
 *                 the shared sink; what their screens show comes back
 *                 beside the dataset (Pupil Cloud zips, a BeGaze
 *                 experiment folder).
 *  - 'workspace'  a single self-describing file that IS the whole result
 *                 (saved GazePlotter workspace JSON).
 *  - 'enrichment' event files that annotate a dataset rather than carry
 *                 gaze data. Claimed at detection like every other kind,
 *                 but parsed AFTER the dataset exists (their names resolve
 *                 against dictionaries that segments produce), on the main
 *                 thread — the job never sees them.
 */
import type { IngestContext } from './context'
import type { IngestResult, ReadFile, ScreenRead } from './result'
import type { DatasetSink, EventContribution } from './sink'
import type { OpenedSource, SourceProbe } from './source'
import type { ParseSettings } from '../types'
import type { Answer, IngestQuestion } from './question'
import type { SuffixPair } from '$lib/data/events/intervals'
import type { CapabilityKey } from '$lib/data/capabilities'

/** Everything a stream format's `read` receives for one source. */
export interface StreamFormatInput {
  /** Source with its first chunk already read (it was used for detection).
      Process `opened.firstChunk` first, then drain `opened.reader`. */
  opened: OpenedSource
  /** The id `detect` resolved for this source (e.g. 'tobii-with-event'). */
  typeId: string
  probe: SourceProbe
  settings: ParseSettings
  /** The answer, when the format's question was asked. */
  answer: Answer | null
}

/** Where a file's gaze coordinates live, as its format declares: never `picture`, which only a mapping lane of a recording is. */
export type FileFrame = Exclude<GazeFrame, 'picture'>

/**
 * A capability a format's recordings bring (`$lib/data/capabilities`), and
 * what the export must hold for it, in words ("the gaze point of each
 * eye"), or null when every file of the format brings it. The import
 * remedies are made of these (`remedyOf`).
 */
export interface Brings {
  key: CapabilityKey
  when: string | null
}

export interface StreamFormatDefinition {
  kind: 'stream'
  /** All type ids this module can resolve. Ids are persisted in workspace
      files (`parseSettings.type`) — append-only, never rename. */
  ids: readonly string[]
  displayName: string
  /** The program that wrote these files, as the import record and "Classified by" name it; null when the format does not tell (a generic CSV). */
  software: string | null
  /** Where its gaze coordinates live: `screen` when the format states the screen's pixels from the top left, else `unknown` (the coordinates set in Stimuli say). */
  frame: FileFrame
  /** The capabilities its recordings can bring; empty for most. */
  brings: readonly Brings[]
  /**
   * Content sniff against the probe. Returns the resolved type id, or null
   * when the source is not this format. Must be cheap and side-effect free.
   * Registry order decides ties — see `formats/registry.ts`.
   */
  detect(probe: SourceProbe): string | null
  /** Static column delimiter, or content-derived (the csv family). */
  columnDelimiter: string | ((probe: SourceProbe) => string)
  /** 0-based row index of the header row. Default 0 (Ogama: 8). */
  headerRowId?: number
  /** Asked before reading when `when` holds; once per upload. */
  ask?: { question: IngestQuestion; when(typeId: string, probe: SourceProbe): boolean }
  /**
   * Event names that open and close an interval, as the format writes them:
   * the import makes one interval channel per stem that has both
   * (`proposePairsBySuffix`), its occurrences derived like any recipe's.
   */
  intervalMarkers?: SuffixPair
  /**
   * Read one source into the sink. Called once per matched source, in
   * upload order (so a format never sees sources it didn't claim, and
   * multi-file uploads keep their arrival order in the shared dictionaries).
   */
  read(
    input: StreamFormatInput,
    sink: DatasetSink,
    ctx: IngestContext
  ): Promise<void>
}

/** One file of an upload, by reference: its path (relative to the dropped folder's parent, or its own name) and its bytes. */
export interface ArchiveFormatInput {
  path: string
  file: Blob
}

/** Asks a question once per upload: the answer given before, else the user's. */
export type AskQuestion = (question: IngestQuestion) => Promise<Answer>

export interface ArchiveFormatDefinition {
  kind: 'archive'
  /** Persisted type id (e.g. 'pupil-cloud-zip') — append-only. */
  id: string
  displayName: string
  /** The program that wrote these files, as the import record and "Classified by" name it; null when the format does not tell (a generic CSV). */
  software: string | null
  /** Where its gaze coordinates live: `screen` when the format states the screen's pixels from the top left, else `unknown` (the coordinates set in Stimuli say). */
  frame: FileFrame
  /** The capabilities its recordings can bring; empty for most. */
  brings: readonly Brings[]
  /** The column delimiter of the tables its files hold, as its `ParseSettings` record it. */
  columnDelimiter: string
  /**
   * The files of the upload this format reads: by name (a Pupil Cloud .zip),
   * or every file of a folder whose root holds the format's index, checked
   * by its content. Reads no more than it needs to decide.
   */
  claim(files: readonly ArchiveFormatInput[]): Promise<ArchiveFormatInput[]>
  /**
   * Read ALL claimed files in one call (a multi-archive upload is one
   * logical dataset — e.g. one Pupil Cloud zip per stimulus). Returns what
   * its screens show and the files it read, each with its size on disk. The
   * job records its parse settings, with the answer `ask` gave.
   */
  read(
    inputs: readonly ArchiveFormatInput[],
    sink: DatasetSink,
    ctx: IngestContext,
    ask: AskQuestion
  ): Promise<{ screens: ScreenRead[]; files: ReadFile[] }>
}

export interface WorkspaceFormatDefinition {
  kind: 'workspace'
  id: string
  displayName: string
  matchesFileName(fileName: string): boolean
  /** Claims a file whose name doesn't match (e.g. a browser-renamed copy) by
      its content. Only whole-file sources (archives) are offered. */
  matchesContent?(file: Blob): Promise<boolean>
  /** A workspace file is the whole result — no sink involved. */
  read(file: Blob, ctx: IngestContext): Promise<IngestResult>
}

/**
 * Event files claimed at detection, consumed post-load: self-contained
 * text to events parses, resolved later through the shared event currency.
 */
export type EnrichmentFormatDefinition = {
  kind: 'enrichment'
  id: string
  displayName: string
  /** Content sniff against the probe. Cheap and side-effect free, like
      stream detection; enrichment runs BEFORE stream detection. */
  detect(probe: SourceProbe): boolean
  parse(text: string): {
    contributions: EventContribution[]
    warnings: string[]
  }
}

export function resolveColumnDelimiter(
  def: StreamFormatDefinition,
  probe: SourceProbe
): string {
  return typeof def.columnDelimiter === 'function'
    ? def.columnDelimiter(probe)
    : def.columnDelimiter
}

/** Assembles the persisted `ParseSettings` for a detected stream source. */
export function buildParseSettings(
  def: StreamFormatDefinition,
  typeId: string,
  probe: SourceProbe,
  /** `id=answer` as typed; '' when nothing was asked. */
  answered: string
): ParseSettings {
  return {
    type: typeId,
    rowDelimiter: probe.rowDelimiter,
    columnDelimiter: resolveColumnDelimiter(def, probe),
    encoding: probe.encoding,
    userInputSetting: answered,
    headerRowId: def.headerRowId ?? 0,
  }
}
