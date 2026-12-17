import type { ScreenRead } from './ingest/kernel/result'
import type { AoiTable } from './aois/table'
import type { PartTable } from './parts/table'
import type { MediaTable } from './media/table'
import type { FileInputType, FileMetadataType } from './ingest/types'
import type { EventStore } from './events/store'
import type { IntervalRecipes } from './events/intervals'
import type { Columns } from './variables/column'
import { FIXATION_CATEGORY_ID } from './binary'
import type { Evidence, FeatureFlags } from './evidence/types'
import type { Classifier } from './eyeMovements/setting'
import type { MetricInstance } from '$lib/metrics/instances'
import type { Palette } from '../color/palettes'
import type { PairingErrorKind } from './events/intervals'
export type { MetricInstance } from '$lib/metrics/instances'
export type { Palette } from '../color/palettes'

import { DEFAULT_NO_AOI_COLOR, OUTSIDE_COLOR } from '../color/palettes'

/**
 * One item of a named library as plots, metrics and exports read it: a
 * participant or a stimulus by its id (its lowest row, see
 * `$lib/data/parts/library`), in the library's order.
 */
export interface ItemView {
  id: number
  name: string
}

/** An item drawn in a colour: an AOI (by slot), an eye-movement type, an event channel. */
export interface ColouredItemView extends ItemView {
  color: string
}

/**
 * Used for No AOI hit treatment configuration.
 */
export interface NoAoiTreatmentType {
  displayedName: string
  color: string
}

/**
 * Default values for No AOI treatment.
 */
export const DEFAULT_NO_AOI_TREATMENT: NoAoiTreatmentType = {
  displayedName: 'No AOI',
  color: DEFAULT_NO_AOI_COLOR,
}

/**
 * Fixations off the attached picture or video, beside No AOI wherever that is
 * an entry. Fixed: no stored treatment and no editor.
 */
export const OUTSIDE_TREATMENT = { displayedName: 'Outside the stimulus', color: OUTSIDE_COLOR } as const

export interface SegmentInterpretedDataType {
  id: number
  start: number
  end: number
  category: ColouredItemView
  aoi: ColouredItemView[]
}

/** Label of the implicit default selection covering everything. */
export const ALL_SELECTION_LABEL = 'All'

/**
 * A saved selection: the members a view ranges over, one shape for every
 * library. Row libraries (participants, stimuli, eye-movement types) and AOI
 * groups hold part or AOI ids (`M = number`); event channels hold displayed
 * names (`M = string`), portable across stimuli and composing with the
 * displayed-name merge. A plot referencing a selection (e.g.
 * settings.aoiSelectionId) shows only its members; the rest collapse to
 * no-AOI (compute-honest). Selection edits are pure metadata: they MUST NOT
 * feed the hit index remap nor bump its versions, or every edit would blow
 * the metric result cache.
 */
export interface StoredSelection<M> {
  id: number
  name: string
  members: readonly M[]
}

/** The participants axis of a plot's settings. */
export type ParticipantScope = {
  /** Per-plot participant SELECTION id; unset/0 = all participants. */
  participantSelectionId?: number
  /** Drop participants with no recording on the stimulus; only in plots that give each participant a row. */
  hideEmptyParticipants?: boolean
}

/**
 * The two "layer off" narrowings are ORDINARY rows, not a sentinel id, so a
 * selection id either names a stored row or means "All" (unset / 0 / unknown).
 * Seeded once per workspace (ingest kernel for a fresh dataset, the v5 → v6
 * migration for an older file); after that they are user data, so renaming or
 * deleting one sticks.
 */
export const seededCategoriesSelection = (id: number): StoredSelection<number> => ({
  id,
  name: 'Just fixations',
  members: [FIXATION_CATEGORY_ID],
})

/** Named for what it holds, so it reads the same in the picker and as a
    library chip — where a row called "None" would not. */
export const seededEventsSelection = (id: number): StoredSelection<string> => ({
  id,
  name: 'No events',
  members: [],
})

/**
 * One outline shape, in MEDIUM PIXELS: the image's or video's own pixel grid
 * (gaze coordinates on a stimulus without media). Gaze points map into it
 * through the inverse of the medium's `region`, so moving the picture moves
 * what its outlines count.
 *
 * Every shape carries its `angle`: radians, clockwise on screen (y points
 * down), unwrapped (a shape turned twice round says so). Its other numbers
 * are read along the axes that angle turns: u = x cos + y sin,
 * v = y cos - x sin, so at angle 0 they are x and y. These are the numbers
 * the study stores, so a shape reads back exactly; `aois/shape.ts` turns
 * them into screen points.
 */
export type OutlineShape =
  /** The box [u0, u1) x [v0, v1) in its axes (u0 < u1, v0 < v1). */
  | { kind: 'box'; angle: number; u0: number; v0: number; u1: number; v1: number }
  /** The ellipse inscribed in the box [u0, u1] x [v0, v1] in its axes. */
  | { kind: 'ellipse'; angle: number; u0: number; v0: number; u1: number; v1: number }
  /** Corners as a flat list `[u0, v0, u1, v1, ...]` in its axes, at least three. */
  | { kind: 'polygon'; angle: number; points: number[] }

/**
 * One key of an outline as a value: what an outline change puts, and what
 * its inverse puts back. Outlines themselves are stored typed
 * (`aois/outlines.ts`, the hit kernel's `Track`), never as key objects.
 */
export interface OutlineKey {
  /**
   * Cell time: µs on the clock of the cells that read the medium, a frame
   * start (frame i of the video shows at the medium's start plus its time). Null only
   * on the single key of a still outline, which holds over the whole medium.
   */
  timeUs: number | null
  shape: OutlineShape
  /** How each number goes from this key to the next: lerped, or held. */
  interpolation: 'linear' | 'step'
  /** Where the key came from: an index into `OUTLINE_SOURCES` (0 drawn by hand). */
  source: number
}

/** An AOI whose rows had more than one colour before the catalog gave it one (the v6 to v7 migration). */
export interface AoiColourChange {
  name: string
  /** The colour it has now: the most common of its rows. */
  color: string
  /** The other colours its rows had. */
  was: string[]
}

/** One malformed marker occurrence behind a data exclusion. */
export interface DatasetExclusionIssue {
  kind: PairingErrorKind
  /** When the offending marker occurred, in seconds of recording time. */
  timeSeconds: number
}

/** What the names of one kind of thing say; only stimulus names can be read so far. */
export interface StudyDesign {
  stimulus?: string
}

/** Where a dataset came from: the version that imported it and each file, by name, size and SHA-256. */
export interface DatasetSource {
  gazeplotter: string
  inputs: { name: string; bytes: number; sha256: string }[]
}

/**
 * One call of `set` on a dataset: when, by which version, and what it was given:
 * the recordings by name, and the operations as they were typed, so the
 * history alone repeats the changes.
 */
export interface DatasetHistoryEntry {
  when: string
  gazeplotter: string
  recordings: string[]
  /** The operations done, in order, each written out in full (defaults, units, quoting): replaying them repeats the changes. */
  do?: string[]
  /** The lines as typed, when they differ from `do` (a shorter form, or a line that could not be done and was skipped). */
  typed?: string[]
  /** The studies whose analysis was replayed (`--do other.gazeplotter`), as they were then: their lines are in `do`. */
  from?: { name: string; sha256: string }[]
  /** SHA-256 of the study before this change: a run record of the study as it was names this hash. */
  before?: string
  /** The answers given to format questions (`id=value`). */
  prompt?: string[]
  lenient?: true
}

/**
 * A (stimulus, participant) recording left out at import because its start
 * and end markers do not pair by strict alternation (a start while one is
 * open, an end with none open, or a start that never ends), so its extent is
 * undefined. Written for Tobii web pages and frame recordings; 1.x workspaces
 * hold those of their interval stimuli. Persisted with the dataset so the
 * reason survives save and load and shows in the metadata view.
 */
export interface DatasetExclusionNotice {
  stimulus: string
  participant: string
  issues: DatasetExclusionIssue[]
}

/**
 * Data for workspace are stored in this unique format.
 */
export interface DataType {
  isOrdinalOnly: boolean
  /** The AOI decisions: the part table, the outlines and the groups (`$lib/data/aois/table`). */
  aois: AoiTable
  /** The eye-movement types: one part per imported type (a segment's category is its part id), lead ids. */
  categories: PartTable
  /** The participants: one part per imported participant row (the evidence's participant ids), lead ids. */
  participants: PartTable
  /** What is known about the participants beside their recordings (group, age), a column each over the participant rows (`$lib/data/variables`). Saved in the participants library's file form. */
  participantsVariables: Columns
  participantsSelections: StoredSelection<number>[]
  /** Saved stimulus selections (absent in older workspaces). */
  stimuliSelections?: StoredSelection<number>[]
  /** Saved eye-movement-category selections (absent in older workspaces). */
  categoriesSelections?: StoredSelection<number>[]
  /** Saved event-channel selections, name-keyed (absent in older workspaces). */
  eventsSelections?: StoredSelection<string>[]
  metricInstances: MetricInstance[]
  /** The workspace's own colour palettes (the Color Palette Library), saved
   *  with the file. Absent in older workspaces and when none was made. */
  palettes?: Palette[]
  /** The stimuli: one part per imported stimulus row (the evidence's stimulus ids), lead ids. */
  stimuli: PartTable
  /** The event channels: imported channel parts and the interval parts the event library derives, study-wide. */
  channels: PartTable
  /**
   * A column of the channels library: each interval part's recipe, the
   * names of its start and end items (`$lib/data/events/intervals`). Saved
   * in the channels library's file form; the occurrences it makes are
   * derived, never saved.
   */
  intervalRecipes: IntervalRecipes
  /**
   * Who classifies the eye movements (`$lib/data/eyeMovements/setting`):
   * null for the files' own; a method with its parameters and the algorithm
   * version of its rows, which are saved in the evidence as one unit set.
   */
  classification: Classifier | null
  /**
   * The imported event occurrences, each import an immutable entry
   * (`$lib/data/events/store`). Binary and outside runes; what counts per
   * (stimulus row, channel part, participant row) is the newest entry
   * holding it, beside the derived interval channels, read through the
   * engine's `EventBufferReader`.
   */
  events: EventStore
  /**
   * What the imports wrote: recordings, unit sets, segments as Float64 µs
   * columns with no AOI field, the vendor's AOI hits as given spans, and
   * the other evidence records (see `$lib/data/evidence`). Binary and outside
   * runes; the engine derives the cell view and the hit index from it.
   */
  evidence: Evidence
  /** Feature flags of the file, as glTF's `extensionsUsed` / `extensionsRequired`. Absent = none. */
  flags?: FeatureFlags
  noAoiTreatment: NoAoiTreatmentType
  /** Groups dropped at import time, with why. Absent when nothing was dropped. */
  /**
   * What the names say: `stimulus` is a pattern such as `{task}_{difficulty}`
   * that reads conditions out of stimulus names. Absent when none is set.
   */
  design?: StudyDesign
  /** The recordings this dataset was imported from, for the run record. Absent in files made elsewhere. */
  source?: DatasetSource
  /** Every `set` that made or changed this dataset, oldest first: the audit trail. Absent in files made elsewhere. */
  history?: DatasetHistoryEntry[]
  dataExclusions?: DatasetExclusionNotice[]
  /**
   * What the study showed: media files, media (one per screen) and the
   * mappings that place them in gaze coordinates (`$lib/data/media/table`).
   * The bytes live outside runes in the engine's store, by file id.
   */
  media: MediaTable
}

/**
 * The data engine's reactive metadata: the full workspace dataset minus the
 * two binary stores it owns outside runes, the evidence and the event
 * occurrences, and the participants' variables, which it holds whole.
 */
export type EngineMetadata = Omit<DataType, 'evidence' | 'events' | 'participantsVariables'>

/**
 * Current workspace-schema version. `main` ships v6 (1.11.x). The single bump
 * above it (v6 to v7) is the study-wide AOI part table: AOIs with one colour,
 * order and counting source each, made of named parts, saved as
 * `aois/aois.json` and the outline table. Both the export mapper (the version it stamps)
 * and the migration ceiling (the version it produces) source this one
 * constant, so a freshly exported file always carries the version of the data
 * inside it, and no re-import migration is relied upon to reconcile a mislabel.
 *
 * Keep this comment's "`main` ships vN" claim checked against `main` when
 * bumping: it went stale once already (it still said v4 after v5 shipped),
 * which would have sent a released format down an unreachable migration path.
 */
export const CURRENT_SCHEMA_VERSION = 7

/**
 * One plot in a saved layout, as the workspace file holds it. The UI narrows
 * `type` and `settings` to its plot registry; the engine only carries them.
 */
export interface WorkspaceLayoutItem {
  id?: number
  x?: number
  y?: number
  w?: number
  h?: number
  min?: { w: number; h: number }
  redrawTimestamp?: number
  type: string
  settings?: object
}

export interface JsonImportNewFormat {
  version: 2 | 3 | 4 | 5 | 6 | 7
  data: DataType
  gridItems?: WorkspaceLayoutItem[]
  /** The record of each read the study was made from (a fresh import, recordings
   *  added to it, each workspace combined into it), oldest first. */
  reads: FileMetadataType[]
  /** Notes said once the load finishes (one toast, full text a copy away): from
   *  opening a file, its migration notes and entries kept for a newer build; from
   *  a fresh read, its parse notes (the record keeps those too). */
  warnings?: string[]
  /** Migrated from version 6 or older: the load says the AOI overlap note once (`v6OverlapNote`). Never saved. */
  fromV6?: boolean
  /** Migrated from version 6: per media file position, the stimulus its `media/<stimulus>.<ext>` entry is named after. Never saved. */
  v6MediaEntries?: number[]
}

export interface RawIngestPayload {
  isOrdinalOnly?: boolean
  /** An AOI table, or its file form (`aoiFile.ts`): checked by the workspace validator before use. */
  aois: unknown
  /** The libraries in their file form (`$lib/data/parts/library`), or as tables when handed over in memory: checked by the validator. */
  categories?: unknown
  participants: unknown
  /** The participants' variables as handed over in memory beside a participants table; a file holds them in `participants`. */
  participantsVariables?: Columns
  participantsSelections?: StoredSelection<number>[]
  stimuliSelections?: StoredSelection<number>[]
  categoriesSelections?: StoredSelection<number>[]
  eventsSelections?: StoredSelection<string>[]
  metricInstances?: MetricInstance[]
  palettes?: Palette[]
  stimuli: unknown
  channels?: unknown
  /** The interval recipes as handed over in memory beside a channels table; a file holds them in `channels`. */
  intervalRecipes?: IntervalRecipes
  /** The classification setting, checked by the validator; absent or null for the files' own. */
  classification?: unknown
  /** A field of 2.0 test builds, refused by the validator. */
  ivt?: unknown
  /** The event store's file form (`EventsForm`), or the store when handed over in memory. */
  events?: unknown
  /** v2 to v6: nested segment lists, or the 1.11 binary buffers of a `.gazeplotter` file. */
  segments?: unknown
  /** v7: the evidence, read through its descriptors. */
  evidence?: unknown
  flags?: unknown
  noAoiTreatment?: NoAoiTreatmentType
  spatialData?: unknown
  /** Files of 1.x and earlier 2.0 builds: derived data, dropped on read (capabilities are the engine's bits). */
  capabilities?: unknown
  design?: StudyDesign
  source?: DatasetSource
  history?: DatasetHistoryEntry[]
  dataExclusions?: DatasetExclusionNotice[]
  /** The media tables in their file form (`MediaForm`), or the table when handed over in memory: checked by the validator. */
  media?: unknown
  mediaFiles?: unknown
  mappings?: unknown
  /** The files' frame runs, read from their entry (`MediaFramesColumns`). */
  mediaFrames?: unknown
}

export interface MigratedJsonFormat {
  version: number
  data: RawIngestPayload
  gridItems?: unknown[]
  reads?: unknown
  /** What reads differently after moving the segments to the evidence store, for the import report. Absent when none. */
  migrationNotes?: string[]
  /**
   * The open report's lines: what the v6 to v7 migration
   * changed in counts, then in look only, then the twin rule's joins and
   * renames (`library/twins.ts`). Absent when none.
   */
  migrationReport?: string[]
  /** The file was version 6 or older: the load says the AOI overlap note once (`v6OverlapNote`). */
  fromV6?: boolean
  /** Version 6: per media file position, the stimulus its archive entry is named after. */
  v6MediaEntries?: number[]
}

export type ParsedData = JsonImportNewFormat & {
  current: FileInputType
  /** True for freshly parsed datasets (not restored workspaces) —
      gates post-upload notices like the imported-events toast. */
  freshDataset?: boolean
  /** Media file bytes from a workspace archive, keyed by file id (`DataType.media`). */
  mediaBlobs?: Record<number, Blob>
  /** What a fresh dataset's format read for its screens, by names: put on them once it is applied. */
  screens?: ScreenRead[]
}

// Binary relational memory model
export * from './binary'
