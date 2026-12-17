import type { StoredSelection } from '$lib/data/types'
import type { MediaPatch } from '$lib/data/media/table'
import type { PartPatch } from '$lib/data/parts/table'
import type { EventEntry } from '$lib/data/events/store'
import type { RecipeEdit } from '$lib/data/events/intervals'
import type { Columns } from '$lib/data/variables/column'
import type { LibraryKey } from '$lib/data/libraries'
import type { MetricInstance } from '$lib/metrics'
import type { AoiEdit, AoiIntent } from '$lib/data/aois/plan'
import type { Palette } from '$lib/color/scale'
import type { Classifier } from '$lib/data/eyeMovements/setting'
import type {
  AllPlotSettings,
  GridItemLayoutUpdate,
  GridItemSnapshot,
  PlotType,
} from '..'

/**
 * Workspace Command System
 *
 * Centralized command types for all workspace changes.
 * All data and settings modifications go through these commands
 * to ensure proper tracking and automatic redraw propagation.
 *
 * Simplified structure without nested payload - TypeScript ensures type safety
 * through discriminated unions based on the 'type' field.
 */

interface BaseCommandInterface {
  type: string
  source: string // this has specific pattern! 'scarfPlot.IDOFPLOT.PLACEOFTRIGGER' and for undo the same 'undo.scarfPlot.IDOFPLOT.PLACEOFTRIGGER'
}

// Data change commands

// AOI commands: the planner's intents (`$lib/data/aois/plan`), typed deltas
// with set payloads (one command for one AOI or for many): AOIs, parts,
// outlines, groups and the No AOI bucket. Each is one undo step, undone by
// the patch of what it changed. Successive edits of one outline within a
// second are one undo step.
export type AoiCommand = BaseCommandInterface & AoiIntent

/** Puts back what an AOI command changed, exactly as it was: the reverse of every AOI command, and of itself. */
export interface AoiRestoreCommand extends BaseCommandInterface {
  type: 'aoi.restore'
  edit: AoiEdit
}

/**
 * A change to a named library (participants, stimuli, eye-movement types,
 * event channels): the item.put and part.put primitives as one patch of its
 * part table (`$lib/data/parts/table`), and for the channels the interval
 * recipes it puts or takes away (their occurrences are derived by the
 * engine, never carried), for the participants their variables as they are
 * after it. Its reverse is the same command with the inverse
 * patch and the recipes and variables it replaced: one undo step.
 */
export interface LibraryPutCommand extends BaseCommandInterface {
  type: 'library.put'
  library: LibraryKey
  patch: PartPatch
  recipes?: RecipeEdit[]
  /** The participants' variables after the change, whole; absent when it changes none. */
  columns?: Columns
}

/**
 * Event imports and deletions in or out: the channels' patch (the parts and
 * items new names bring, or a channel deleted everywhere takes away) and
 * the store's entries put in and taken out by id. An import or a deletion
 * adds one entry (a deletion's cells hold no occurrence); its reverse drops that id and puts the inverse
 * patch, and the reverse of that puts the same entry object back. Entries
 * are immutable, so no buffer is ever copied into history.
 */
export interface EventsPutCommand extends BaseCommandInterface {
  type: 'events.put'
  patch: PartPatch
  add: EventEntry[]
  drop: number[]
}

export type UpdateSelectionsCommand = BaseCommandInterface & {
  type: 'updateSelections'
} & (
    | { axis: 'participant' | 'stimulus' | 'category'; selections: StoredSelection<number>[] }
    | { axis: 'event'; selections: StoredSelection<string>[] }
  )

export type SelectionsAxis = UpdateSelectionsCommand['axis']

/**
 * What the study showed (`$lib/data/media/table`): media files, media and
 * mappings put by id, a null row removing one. A file row brings its bytes
 * (a Blob is a reference, never a byte copy), so the reverse, the rows as
 * they were with their bytes, restores an attach, replace or remove
 * exactly. A change of many stimuli is one command and one undo step.
 */
export interface MediaPutCommand extends BaseCommandInterface, MediaPatch {
  type: 'media.put'
  /** How many stimuli it changes, a joined stimulus once: its Undo label names them. */
  stimuli: number
}

/**
 * The study's classification setting (`DataType.classification`), null for
 * the files' own. Applying it (or its reverse, the setting before)
 * classifies again where the method, its values or its algorithm changed,
 * one recording at a time in a worker, and swaps the rows when they land:
 * the rows are deterministic, so they are never carried in history (the
 * engine holds the rows a switch removed, so an undo installs them at
 * once). The types the method writes that the study lacks are added with
 * it, in the same command: a child would replay after its root on redo,
 * when the rows need the types already.
 */
export interface ClassificationPutCommand extends BaseCommandInterface {
  type: 'classification.put'
  classification: Classifier | null
  /**
   * The eye-movement type patch applied first. Absent on a new command: the
   * types its method writes that the study lacks. Its reverse carries the
   * inverse, so an undo takes the added types away again.
   */
  types?: PartPatch
}

// Several commands of one library change as one undo step (a library.put and
// the selections and plot settings that follow its names): the children do
// the work and carry the reverses.
export interface ApplyAxisEditsCommand extends BaseCommandInterface {
  type: 'applyAxisEdits'
  axis: 'stimulus' | 'participant' | 'aoi' | 'event' | 'category'
  steps: WorkspaceCommand[]
}

// A command that does nothing. Used as the reverse of a pure orchestrator
// (applyAxisEdits and the like) whose every effect lives in child commands: the bus
// requires a non-null reverse, and the children's own reverses do the undo.
export interface NoopCommand extends BaseCommandInterface {
  type: 'noop'
}

export interface UpdateMetricInstancesCommand extends BaseCommandInterface {
  type: 'updateMetricInstances'
  instances: MetricInstance[]
}

// Color Palette Library command: the FULL list of the workspace's own palettes,
// like the metric library (one handler, one snapshot reverse, one undo step).
export interface UpdatePalettesCommand extends BaseCommandInterface {
  type: 'updatePalettes'
  palettes: Palette[]
}

// Settings change command.
// Operates on a *set* of items: a single edit is a list of one, a bulk edit
// is a list of N. There is no separate "bulk" command — single and bulk are
// the same operation at different cardinality, so they share one handler,
// one reverse, and one undo step.
export interface UpdateSettingsCommand extends BaseCommandInterface {
  type: 'updateSettings'
  updates: { itemId: number; settings: Partial<AllPlotSettings> }[]
}

// Layout change command. Like updateSettings, it targets a *set* of items:
// a single move/resize is a list of one; a group move is a list of N,
// committed and reversed as one atomic undo step.
export interface UpdateLayoutCommand extends BaseCommandInterface {
  type: 'updateLayout'
  updates: { itemId: number; layout: GridItemLayoutUpdate }[]
}

// Shifts every grid item by the same number of cells. Dispatched as a child of
// a move or resize that left a plot above or left of the grid origin, so
// stored coordinates never go negative; the view scrolls by the same amount
// (on undo and redo too), so nothing appears to move.
export interface TranslateLayoutCommand extends BaseCommandInterface {
  type: 'translateLayout'
  dx: number
  dy: number
}

// Grid item management commands
export interface AddGridItemCommand extends BaseCommandInterface {
  type: 'addGridItem'
  vizType: PlotType
  options?: GridItemSnapshot
  itemId: number // Required itemId for command reversal
}

// A leaf: the reverse of addGridItem and the child of removeGridItems.
export interface RemoveGridItemCommand extends BaseCommandInterface {
  type: 'removeGridItem'
  itemId: number
}

// Removes a set of items (one or many) as ONE undo step: the root dispatches
// one removeGridItem child per item, whose reverses restore them.
export interface RemoveGridItemsCommand extends BaseCommandInterface {
  type: 'removeGridItems'
  itemIds: number[]
}

// Duplicates a set of items (one or many) as ONE undo step: the root reserves
// one free area the size of the set's bounding box and dispatches an
// addGridItem child per copy, carrying the id the copy gets and its cell, so
// a redo recreates the same copies in the same arrangement.
export interface DuplicateGridItemsCommand extends BaseCommandInterface {
  type: 'duplicateGridItems'
  itemIds: number[]
  duplicateIds: number[]
}

export interface SetLayoutStateCommand extends BaseCommandInterface {
  type: 'setLayoutState'
  layoutState: GridItemSnapshot[]
}

export type WorkspaceCommand =
  | AoiCommand
  | AoiRestoreCommand
  | LibraryPutCommand
  | EventsPutCommand
  | UpdateSelectionsCommand
  | MediaPutCommand
  | ClassificationPutCommand
  | ApplyAxisEditsCommand
  | NoopCommand
  | UpdateMetricInstancesCommand
  | UpdatePalettesCommand
  | UpdateSettingsCommand // includes position and size updates
  | UpdateLayoutCommand
  | TranslateLayoutCommand
  | AddGridItemCommand
  | RemoveGridItemCommand
  | RemoveGridItemsCommand
  | DuplicateGridItemsCommand
  | SetLayoutStateCommand

/**
 * WorkspaceCommandChain
 *
 * A workspace command with an associated chain identifier.
 * When a command triggers additional commands (e.g., collision resolution),
 * those generated commands share the same chainId to track the operation chain.
 *
 * This enables tracking causality: "which commands were triggered by which original action?"
 * Essential for logging, debugging, and future undo/redo functionality.
 */
export type WorkspaceCommandChain = WorkspaceCommand & {
  /** Unique identifier for the command chain. All related commands share the same chainId. */
  chainId: number
  isRootCommand: boolean
}
