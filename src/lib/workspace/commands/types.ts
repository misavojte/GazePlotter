import type {
  ExtendedInterpretedDataType,
  BaseInterpretedDataType,
  ParticipantsSelection,
  EntitySelection,
  NameSelection,
  MergeLogEntry,
  StimulusMedia,
  EventDataUpdate,
} from '$lib/data/types'
import type { MetricInstance } from '$lib/metrics'
import type { Palette } from '$lib/color/scale'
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

/**
 * One stimulus's AOI dictionary update. `aois` is the stimulus's FULL list in
 * display order; `orderVector` (carried by inverse commands so undo is
 * byte-exact, e.g. an empty identity vector) is written verbatim, otherwise
 * the order is derived from `aois`.
 */
export interface AoiStimulusUpdate {
  stimulusId: number
  aois: ExtendedInterpretedDataType[]
  orderVector?: number[]
}

/**
 * AOI dictionary edits for a SET of stimuli, applied atomically as one undo
 * step. A single-stimulus edit is a set of one; the AOI modal's "All stimuli"
 * scope is a set of many (one per changed stimulus) — same command, same path.
 */
export interface UpdateAoisCommand extends BaseCommandInterface {
  type: 'updateAois'
  updates: AoiStimulusUpdate[]
}

// Rename + reorder one entity axis. Stimuli and participants are the same
// `[originalName, displayedName]`-row table, so ONE axis-tagged command serves
// both (the axis is also how the merge log is keyed — see MergeLogEntry).
export interface UpdateEntitiesCommand extends BaseCommandInterface {
  type: 'updateEntities'
  axis: 'participant' | 'stimulus'
  items: BaseInterpretedDataType[]
}

export interface UpdateEventDataCommand extends BaseCommandInterface {
  type: 'updateEventData'
  stimulusId: number
  channelDefs: string[][]
  eventBuffers: number[][][]
  /** Display order for the NEW defs (omit for identity). Inverse commands
      carry it so undo restores a custom channel order. */
  orderVector?: number[]
}

// Event files added to the loaded dataset as ONE undo step: one
// updateEventData child per stimulus (each update already holds the
// stimulus's existing channels plus the added ones), whose recorded reverses
// restore the previous channels on undo; the root's own reverse is a noop,
// as for applyAxisEdits.
export interface ImportEventDataCommand extends BaseCommandInterface {
  type: 'importEventData'
  updates: EventDataUpdate[]
}

export interface UpdateEventChannelsCommand extends BaseCommandInterface {
  type: 'updateEventChannels'
  stimulusId: number
  channels: ExtendedInterpretedDataType[]
}

// SELECTIONS update for ONE axis (see NameSelection).
// Carries the FULL selections array — create/rename/delete/edit are one
// operation at different deltas, so one handler, one reverse (snapshot of the
// previous array), one undo step. Metadata-only; never touches
// groupPool/version. The payload type follows the axis: participants keep
// their id-keyed shape, stimuli/categories are id-keyed entities, events and
// AOIs are name-keyed (portable across stimuli).
export type UpdateSelectionsCommand = BaseCommandInterface & {
  type: 'updateSelections'
} & (
    | { axis: 'participant'; selections: ParticipantsSelection[] }
    | { axis: 'stimulus' | 'category'; selections: EntitySelection[] }
    | { axis: 'event' | 'aoi'; selections: NameSelection[] }
  )

export type SelectionsAxis = UpdateSelectionsCommand['axis']

// Set or remove stimulus reference media (image or video), one entry per
// stimulus; `media` null = remove. Several entries (a multi-file upload) are
// ONE undo step. The Blob rides in the command (a Blob is a cheap reference,
// not a byte copy), so the inverse — a snapshot of each stimulus's previous
// media + blob — restores set/replace/remove exactly on undo.
export interface StimulusMediaUpdate {
  stimulusId: number
  media: StimulusMedia | null
  blob?: Blob | null
}

export interface UpdateStimulusMediaCommand extends BaseCommandInterface {
  type: 'updateStimulusMedia'
  updates: StimulusMediaUpdate[]
}

export interface UpdateNoAoiTreatmentCommand extends BaseCommandInterface {
  type: 'updateNoAoiTreatment'
  noAoiTreatment: { displayedName: string; color: string }
}

// Merge commands (see PLANMERGE.md M3). A merge is a lossless, disjoint fold;
// the pair is symmetric so undo/redo just swap them. The reverse of a merge is
// an un-merge carrying the deterministically-precomputed log entry (the entry
// is a pure function of the pre-merge state, so it can be captured before the
// forward runs, satisfying the bus's reverse-before-execute contract).
// One axis-tagged pair for both axes (`axis` selects the participant vs stimulus
// fold — stimulus additionally reconciles the per-stimulus AOI/channel
// dictionaries, entirely below this command layer).
export interface MergeEntitiesCommand extends BaseCommandInterface {
  type: 'mergeEntities'
  axis: 'participant' | 'stimulus'
  representativeId: number
  memberIds: number[]
  /** Timestamp stamped into the log entry; carried so forward + reverse agree. */
  at: number
  /**
   * The merge this one remakes, as it was just before it was taken apart: an
   * undone un-merge, or a group a dialog left unchanged. The AOIs keep the
   * names and the grouping they had, instead of being matched by name anew.
   */
  recorded?: MergeLogEntry
}

export interface UnmergeEntitiesCommand extends BaseCommandInterface {
  type: 'unmergeEntities'
  axis: 'participant' | 'stimulus'
  entry: MergeLogEntry
}

// Atomic merge reconciliation for the stimulus/participant modal (PLANMERGE.md
// M2 UX). One Apply, one undo step. The modal edits the FULL entity list
// (visible entities + the members currently merged into them) and derives the
// desired merge groups from the displayed-name grouping. This command replays
// that intent as ONE chain: unmerge everything active on the axis (restoring a
// clean, un-tombstoned order), commit the edited names + order, then merge the
// desired groups. Renaming a member apart drops it from `groups`, so it stays
// un-merged; renaming two together adds a group, so they merge. Because all
// work happens in child commands, the root's own reverse is a `noop` — the
// children's recorded reverses restore the pre-Apply state on undo.
export interface ReconcileMergesCommand extends BaseCommandInterface {
  type: 'reconcileMerges'
  axis: 'stimulus' | 'participant'
  /** Full entity list (visible + currently-merged members) with edited names/order. */
  items: BaseInterpretedDataType[]
  /** Desired merge groups after this Apply; `at` reuses an unchanged group's
      original timestamp (provenance) and is fresh for a newly-formed merge. */
  groups: { representativeId: number; memberIds: number[]; at: number }[]
}

// The Stimuli or Participants dialog's Apply as ONE undo step: every edit
// (media, merges, selections) runs as a child, in order, and the root's own
// reverse is a noop, as for reconcileMerges.
export interface ApplyAxisEditsCommand extends BaseCommandInterface {
  type: 'applyAxisEdits'
  axis: 'stimulus' | 'participant'
  steps: WorkspaceCommand[]
}

// A command that does nothing. Used as the reverse of a pure orchestrator
// (reconcileMerges, applyAxisEdits) whose every effect lives in child commands: the bus
// requires a non-null reverse, and the children's own reverses do the undo.
export interface NoopCommand extends BaseCommandInterface {
  type: 'noop'
}

export interface UpdateCategoriesCommand extends BaseCommandInterface {
  type: 'updateCategories'
  categories: ExtendedInterpretedDataType[]
}

// Metric library command. Carries the FULL instances array — rename, create,
// delete, replace and reorder are all the same operation at different deltas,
// so they share one handler, one reverse (snapshot of the previous array) and
// one atomic undo step. All metric-library mutations go through this command;
// nothing edits `engine.metadata.metricInstances` directly.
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

export interface RemoveGridItemCommand extends BaseCommandInterface {
  type: 'removeGridItem'
  itemId: number
}

// Removes a multi-selection as ONE undo step: the root dispatches one
// removeGridItem child per item, whose reverses restore them (like reconcileMerges).
export interface RemoveGridItemsCommand extends BaseCommandInterface {
  type: 'removeGridItems'
  itemIds: number[]
}

export interface DuplicateGridItemCommand extends BaseCommandInterface {
  type: 'duplicateGridItem'
  itemId: number
  duplicateId: number
  /** Where the copy lands, when the caller has already found it a place (a
   *  group duplication places the whole group). Left out: the grid finds one
   *  next to the original, as a lone duplication does. */
  position?: { x: number; y: number }
}

// Duplicates a multi-selection as ONE undo step, like removeGridItems: the
// root dispatches one duplicateGridItem child per item, each carrying the id
// its copy gets and the cell it lands in, so a redo recreates the same copies
// in the same arrangement.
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
  | UpdateAoisCommand
  | UpdateEntitiesCommand
  | UpdateEventDataCommand
  | ImportEventDataCommand
  | UpdateEventChannelsCommand
  | UpdateSelectionsCommand
  | UpdateStimulusMediaCommand
  | UpdateNoAoiTreatmentCommand
  | MergeEntitiesCommand
  | UnmergeEntitiesCommand
  | ReconcileMergesCommand
  | ApplyAxisEditsCommand
  | NoopCommand
  | UpdateCategoriesCommand
  | UpdateMetricInstancesCommand
  | UpdatePalettesCommand
  | UpdateSettingsCommand // includes position and size updates
  | UpdateLayoutCommand
  | TranslateLayoutCommand
  | AddGridItemCommand
  | RemoveGridItemCommand
  | RemoveGridItemsCommand
  | DuplicateGridItemCommand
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
