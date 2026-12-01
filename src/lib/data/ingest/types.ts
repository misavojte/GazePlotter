
/**
 * Settings used to parse one uploaded file. Produced by format detection,
 * persisted verbatim inside workspace JSON as `fileMetadata.parseSettings`.
 *
 * SERIALIZATION CONTRACT: the JSON shape of this object and the existing
 * `type` string values ('tobii', 'csv-segmented-duration', …) are frozen —
 * old workspace files must keep loading. New formats may add new `type`
 * values (append-only), never rename existing ones.
 */
export interface ParseSettings {
  /** The character or string used to separate rows in the data file */
  rowDelimiter: string
  /** The character or string used to separate columns in the data file */
  columnDelimiter: string
  /** The detected text encoding for the header (used only for header decoding) */
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be'
  /** The format type id (e.g. 'tobii', 'begaze' — see formats/registry.ts) */
  type: string
  /** User-provided setting captured via an ingest prompt (e.g. Tobii media parsing) */
  userInputSetting: string
  /** The row number (0-based) where the header information is located in the file */
  headerRowId: number
}

/**
 * One parsed segment row in string form — the slow-path input to
 * `SegmentWriter.add`. Hot-path formats emit bytes via
 * `DatasetSink.addSegmentBytes` instead.
 */
export interface SegmentRow {
  start: string
  end: string
  stimulus: string
  participant: string
  category: string
  aoi: string[] | null
}

/**
 * Basic file input information captured when files are selected.
 * This is available for both successful and failed file processing.
 */
export interface FileInputType {
  fileNames: string[]
  fileSizes: number[] // bytes
  parseDate: string // YYYY-MM-DD HH:MM:SS in UTC
}

/**
 * Complete metadata for successfully processed files.
 * Extends FileInputType with additional parse settings and system information.
 */
export interface FileMetadataSuccessType extends FileInputType {
  status: 'success'
  parseSettings: ParseSettings
  parseDuration: number // seconds
  /**
   * Bytes the parser took in, counted as it read. Set by the command line:
   * a read that stopped short of `fileSizes` shows as the two differing,
   * which a size taken from the same reader could never show. Absent in
   * records made by the app.
   */
  bytesRead?: number
  /** Non-fatal notices of the parse, as said at the time (events outside any stimulus dropped, ...). Set by the command line. */
  warnings?: string[]
  gazePlotterVersion: string
  clientUserAgent: string // e.g. "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
}

export interface FileMetadataFailureType extends FileInputType {
  status: 'failure'
  errorId: number
  errorCreatedAt: string
  userMessage: string
  debugMessage: string
  stack?: string
  attemptedParseDuration?: number // seconds - if we have partial timing
  gazePlotterVersion: string
  clientUserAgent: string
}

/**
 * Union type for file metadata that can represent either success or failure states.
 */
export type FileMetadataType = FileMetadataSuccessType | FileMetadataFailureType

/**
 * Prepares the initial files for a GazePlotter session. The returned `File`s
 * flow through the same ingest job as drag-drop / the upload button —
 * detection, parsing, and error reporting are the library's concern.
 *
 * Called **once per `<GazePlotter>` mount**. To re-trigger, call
 * `resetLayout()` on the instance or remount via `{#key value}`. After a
 * failed load, the "Data load failed" screen's Try again calls it again.
 *
 * Contract:
 * - **Files**: return one or more `File`s with meaningful names — the
 *   extension drives classification (`.json` workspace, `.csv`, `.zip`, …).
 *   Return `[]` to open an empty workspace with upload UI ready.
 * - **Errors**: throw `Error` whose `message` is user-facing — GazePlotter
 *   surfaces it verbatim. Use `new Error(msg, { cause })` to preserve the
 *   underlying error in the metadata report.
 * - **Cancellation**: the `signal` aborts when the load is superseded
 *   (unmount, `resetLayout()`, or the user importing their own data).
 *   Forward it to `fetch(..., { signal })`.
 *   While `signal.aborted`, the library drops rejections silently; any
 *   rejection that surfaces *before* abort — including stray `AbortError`s
 *   from your own logic — is reported as a fatal-load error.
 * - **Progress** (optional): call `onProgress` while downloading and the
 *   loading screen shows the bytes. Loaders that never call it show a
 *   spinner until their files arrive.
 */
export type DataLoader = (
  signal: AbortSignal,
  onProgress: (progress: LoadProgress) => void
) => Promise<File[]>

/** A download or a parse, as the loading screen shows it. */
export interface LoadProgress {
  /** What is loading, as the screen names it: "data.csv from osf.io". */
  source?: string
  /** Bytes received or read so far. */
  loaded: number
  /** Null when the size is unknown. */
  total: number | null
  /** The size may still arrive, so a null total is not final yet. */
  sizePending?: boolean
  /** Between attempts: an attempt failed, or the browser is offline. */
  waiting: 'retrying' | 'offline' | null
}
