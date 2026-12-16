/**
 * Evidence: what an import wrote, on its own clock, never changed by an AOI
 * command (PLAN.md "AOI system (workspace v7)", Records). Every time is
 * Float64 microseconds on the recording's clock; every id, offset and count
 * is Uint32. Nothing here holds an AOI: AOI hits are given spans (the
 * vendor's) or derived from outlines (`$lib/data/hits/kernel.ts`).
 */

/**
 * `device`: times are µs on the device clock from `originUs`, and sections
 * are spans on it. `cell`: no shared clock is known; the recording has one
 * section starting at 0.
 */
export type Clock = 'device' | 'cell'

/** Where a recording shows a stimulus: [startUs, endUs) on its clock. */
export interface Section {
  stimulus: number
  startUs: number
  endUs: number
}

/**
 * One recording of one participant. `id` is the recording's row id (its
 * index in `Evidence.recordings`), stable inside the workspace, never
 * reindexed.
 */
export interface Recording {
  id: number
  participant: number
  name: string
  clock: Clock
  originUs: number
  durationUs: number
  sections: Section[]
  /** Where its gaze coordinates live: see {@link GazeFrame}. */
  frame: GazeFrame
}

/**
 * Where a recording's gaze coordinates live, as its import knows it:
 * - `screen`: the format states them, in the screen's pixels from its top
 *   left corner, y down (Tobii, SMI BeGaze, OGAMA);
 * - `picture`: an export mapped them onto the stimulus's picture (a Tobii
 *   snapshot or page seen through glasses): the picture's own pixels, on no
 *   screen, nothing to place. Such a recording is a stream of its own beside
 *   the participant's recording, on the same clock, as the same fixations
 *   sit elsewhere on each surface;
 * - `unknown`: a generic file that does not say; the coordinates typed on
 *   the Screen page say (top left pixels until typed).
 */
export type GazeFrame = 'screen' | 'picture' | 'unknown'

export type UnitKind = 'fixation' | 'sample'

/** The units of one import or detection run. Re-detection adds a set. */
export interface UnitSet {
  id: number
  name: string
  kind: UnitKind
  /** The import that brought them, or null for units made in the app. */
  importRecord: number | null
}

/** One import: the files read and what the parser said about them. */
export interface ImportRecord {
  id: number
  files: { name: string; bytes: number; lastModified?: number }[]
  /** The format's type id ('tobii'); 'import' when the reader did not say. */
  format: string
  formatVersion?: string
  /** The software that wrote the files, as the format names it ('Tobii Pro Lab'). */
  software?: string
  /** ISO time of the import. */
  at: string
  settings?: Record<string, string>
  unusedColumns?: string[]
  losses?: string[]
  /** The vendor's AOI strings, each once: a given span's label is an index into them. Absent: none. */
  labels?: string[]
  /** The (label, stimulus) pairs the import declared, flat: an AOI declared there and never hit reads 0. */
  declared?: number[]
}

/** What a given source recorded: hits, misses, activity and presence of AOIs. */
export type GivenState = 'hit' | 'miss' | 'activity' | 'presence'

/**
 * The header of one given source: the vendor's AOI hits for one recording,
 * from one import. Its rows are spans whose label is an index into its import
 * record's `labels`, so evidence never names an AOI.
 */
export interface GivenSource {
  id: number
  recording: number
  format: string
  formatVersion?: string
  importRecord: number | null
  /**
   * Spans judged per unit cover whole units of that set and are void when the
   * units are detected again; spans judged on rows are clipped per unit.
   */
  judgedOn: { unitSet: number } | 'rows'
  states: GivenState[]
  cardinality: 'multi' | 'single'
}

/** Per recording, columnar; rows sorted by start time. In memory all recordings share one set of columns. */
export interface SegmentTable {
  /** Row offset per recording, `recordings.length + 1` long. */
  rowStart: Uint32Array
  startUs: Float64Array
  endUs: Float64Array
  category: Uint32Array
  /** Triplets (row0, row1, unit set) in global rows, covering every row. */
  unitSetRuns: Uint32Array
  /** Gaze point per row in the recording's coordinates; NaN where none. Null when no row has one. */
  x: Float32Array | null
  y: Float32Array | null
}

/** Rows of every given source, grouped by source and sorted by start within one. */
export interface GivenTable {
  /** Row offset per source (index in `Evidence.givenSources`), sources + 1 long. */
  rowStart: Uint32Array
  startUs: Float64Array
  endUs: Float64Array
  label: Uint32Array
}

/** Which eyes a recording's samples hold. */
export type SampleEyes = 'both' | 'left' | 'right'

/**
 * The screen plane in the mm frame of the eye origins: its top-left,
 * top-right and bottom-left corners (x y z each, 9 numbers) and its size in
 * px. A gaze point in px lies at `tl + (x / W)(tr - tl) + (y / H)(bl - tl)`.
 */
export interface SampleDisplay {
  corners: number[]
  widthPx: number
  heightPx: number
}

/**
 * Gaze samples of one recording, on its device clock: the entry of layout
 * `samples` (`evidence/samples.ts`), held encoded and cold. Invalid values
 * are NaN. Columns are read one use at a time (`readSamples`), never kept.
 */
export interface SampleRecord {
  recording: number
  importRecord: number | null
  /** The tracker's nominal rate: I-VT converts its window with 1e6 / nominalHz. */
  nominalHz: number
  eyes: SampleEyes
  /** Null: no geometry, so no I-VT. */
  display: SampleDisplay | null
  /** The median distance of the eyes from the display, mm, from the tracker's eye positions: the viewing distance; NaN without them. */
  eyeDistanceMm: number
  rows: number
  /** The encoded entry: each column its own stream, as `columns` places them. */
  bytes: Blob
  /** Every column of the entry with its stream's offset and size, those of a newer build included. */
  columns: Required<ColumnDescriptor>[]
}

/**
 * A binary entry this build does not know (a layout or a column from a newer
 * build): its descriptor and bytes, kept verbatim and written back. Left out
 * of every count.
 */
export interface PassthroughEntry {
  descriptor: EntryDescriptor
  bytes: Blob
}

/** A column of a known layout that this build does not read: kept for the entry it came with. */
export interface PassthroughColumn {
  layout: string
  /** The owner key of the entry, as `ownerKey` writes it. */
  owner: string
  column: ColumnDescriptor
  bytes: Blob
}

/** One column of a binary entry. */
export interface ColumnDescriptor {
  name: string
  type: ColumnType
  /** The unit of the values ('us', 'px', 'id'), or '' for none. */
  unit: string
  /** Byte offset of the column in the entry. */
  offset: number
  /** Byte length of an encoded column (layout `samples`): its stream in the entry. Raw columns span `rows` elements of their type. */
  size?: number
}

export type ColumnType = 'f64' | 'f32' | 'u32' | 'u8'

/**
 * Names one binary entry of a workspace: where it is, which record owns it,
 * its layout and version, its row count and columns. Readers find entries
 * through descriptors only, never by building a path.
 */
export interface EntryDescriptor {
  path: string
  /** The owning record, e.g. `{ recording: 3 }` or `{ source: 7 }`. */
  owner: Record<string, number>
  layout: string
  version: number
  rows: number
  columns: ColumnDescriptor[]
  /** Record fields that are not columns (eye stream, unit, source). */
  header?: Record<string, string | number | null | number[]>
  /**
   * Columns of a known layout that this build does not read, kept with the
   * entry: the entry is then written back as it was opened.
   */
  unknownColumns?: string[]
}

/** All evidence of a workspace. */
export interface Evidence {
  recordings: Recording[]
  unitSets: UnitSet[]
  importRecords: ImportRecord[]
  givenSources: GivenSource[]
  segments: SegmentTable
  given: GivenTable
  samples: SampleRecord[]
  /** Entries kept verbatim, written back on save. */
  passthrough: PassthroughEntry[]
  /** Unknown columns of known entries, written back with their entry. */
  passthroughColumns: PassthroughColumn[]
}

/** A workspace's feature flags, as glTF's `extensionsUsed` and `extensionsRequired`. */
export interface FeatureFlags {
  features: string[]
  requires: string[]
}

/** The features this build knows. A file that requires another opens its AOIs read-only. */
export const KNOWN_FEATURES: readonly string[] = []
