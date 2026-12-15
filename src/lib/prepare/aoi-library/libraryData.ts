/**
 * AOI library data contract beyond `ListLibraryData`: stimuli, numbers, outlines, fixations, and AOI commands.
 * Units: times in µs on the cell clock (video first frame at `startUs`), coordinates in medium pixels, counts in fixations.
 * A fixation counts in every AOI covering it; No AOI, Outside, and No gaze position count each uncovered fixation once.
 */
import type { ScreenLane } from '$lib/data/library/ownScreens'
import type { Track } from '$lib/data/hits/types'
import type { FixationTable } from '$lib/data/library/fixationTable'
import type { TrackEdit } from '$lib/data/aois/outlines'
import type { KitCommand, ListLibraryData } from '$lib/prepare/kit/libraryData'
import type { EditedSelections } from '$lib/data/library/selectionEdit'

export type StimulusId = number
export type ScreenParticipant = { participant: number; name: string; video: boolean }

export interface LibraryStimulus {
  id: StimulusId
  name: string
  /** null: no picture or video attached (drawing is refused with a reason). */
  media: null | {
    kind: 'image' | 'video'
    width: number
    height: number
    /** Videos: when the first frame shows on the cell clock, the file's length and the frame grid the playhead snaps to. */
    startUs?: number
    durationUs?: number
    frameDurationUs?: number
  }
  /** False when recordings carry no gaze X/Y here: outlines cannot be checked or counted (imported marks still count). */
  hasGazePositions: boolean
}

export type CountBy = 'given' | 'outline'

/** Whether fixations hit an AOI on one stimulus by the file's marks and by its outlines' geometry, whatever it counts. */
export interface StimulusHits {
  file: boolean
  outline: boolean
}

export interface LibraryAoi {
  /** The row's id: one per AOI name for as long as the library is open, never saved (a rename keeps it). */
  id: number
  name: string
  color: string
  countBy: CountBy
  /** Stimuli the AOI is on (has file hits, a file name, or an outline there). */
  stimuli: readonly StimulusId[]
  /** Stimuli where it has at least one outline. */
  outlined: readonly StimulusId[]
  /** True when the imported file marks fixations for it somewhere (so it can count those marks). */
  hasFileHits: boolean
  /** The AOIs it also counts, by name: their hits' union joins its own. Empty: none. */
  keeps: readonly string[]
}

/** The rows for fixations in no AOI: in none, off the picture, or with no gaze position to judge. */
export type Bucket = 'no-aoi' | 'outside' | 'no-gaze'

/** One row of numbers, for an AOI or for No AOI / Outside / No gaze position, over one scope. */
export interface AoiNumbers {
  fixations: number
  /** Participants with at least one of these fixations ("14 of 15 people", out of the dataset's roster). */
  participants: number
  /** Stimuli of the scope where the row has at least one fixation. */
  stimuli: number
}

/** An AOI's numbers, plus the AOIs it shares fixations with (most first, at most three): what plots that need one AOI per fixation refuse. */
export interface AoiRowNumbers extends AoiNumbers {
  shares: readonly { name: string; fixations: number }[]
}

/** Which stimuli a numbers table counts: one, all (null), or all but one. */
export type NumbersScope = StimulusId | null | { except: StimulusId }

/** One name an AOI is made from (file string, drawn name, or both); Move moves every part of that name. */
export interface LibraryPart {
  name: string
  /** A name in your file: the file's marks count from it. */
  file: boolean
  /** Outlines were drawn under it. */
  drawn: boolean
  /** Stimuli it is on: its marks are declared there, or it has an outline there. */
  stimuli: number
  /** The AOI's fixations it brings (with no AOI: the fixations its marks carry). */
  fixations: number
  /** Its outlines, on every stimulus. */
  outlines: number
}

/** An edit of one outline: Undo names it, and the notice table decides whether it is said. */
export type OutlineEdit =
  | TrackEdit
  | { kind: 'remove' }
  /** Drawn again: its keyframes and hidden spans become `outline`'s. */
  | { kind: 'redraw'; outline: Track }

/** Every change the library can make, as the planner, the words and the history read it: every AOI by its name. Each one is one undo step. */
export type PlanCommand =
  /** A new AOI with its first outline (still, or keyed on a video), in `color` (null: the default colour). A name in use is refused. */
  | { kind: 'create'; name: string; stimulus: StimulusId; part: Track; color: string | null }
  | { kind: 'addOutline'; aoi: string; stimulus: StimulusId; part: Track }
  /** One edit of the AOI's outline `part` on one stimulus (by its position in `outlines`): a shape, a keyframe, a span, a removal. */
  | { kind: 'editOutline'; aoi: string; stimulus: StimulusId; part: number; edit: OutlineEdit }
  /** Copies outline `part` on `from` (with keyframes and hidden spans) to each of `to`; refused if a target already has it. */
  | { kind: 'copyOutline'; aoi: string; from: StimulusId; part: number; to: readonly StimulusId[] }
  /** Copies outline `part` from participant `from`'s video to each of `to` (times aligned by video start; existing outlines take its shapes on their own key times; copied keys are marked unseen). */
  | { kind: 'copyToPeople'; aoi: string; stimulus: StimulusId; from: number; part: number; to: readonly number[] }
  /** Every key accepted unseen on the participant's own video of the stimulus is accepted after viewing ("Looks right"). */
  | { kind: 'looksRight'; stimulus: StimulusId; participant: number }
  /** Moves outline `part` on `stimulus` (with keyframes and hidden spans) into `to`, creating `to` in `color` (null: default) if new. */
  | { kind: 'moveOutline'; aoi: string; stimulus: StimulusId; part: number; to: string; color: string | null }
  /** A free name, on every stimulus. A taken name is refused: that is `join`. */
  | { kind: 'rename'; aoi: string; to: string }
  /** Joins all `aois` into `into` on every stimulus in one step; with `keep`, originals stay AOIs and `into` (which may be new) also counts them. */
  | { kind: 'join'; aois: readonly string[]; into: string; keep?: boolean }
  /** The AOI `part` leaves the AOIs `aoi` counts ("Make it its own"). */
  | { kind: 'unkeep'; aoi: string; part: string }
  | { kind: 'recolor'; aoi: string; color: string }
  /** The plot order (a row dragged or a sort). */
  | { kind: 'reorder'; names: readonly string[] }
  | { kind: 'setCountBy'; aoi: string; countBy: CountBy }
  /** What the AOI has on one stimulus becomes the AOI `name`: a new one (in `color`, null: the default colour), or the AOI of that name. */
  | { kind: 'separate'; aoi: string; stimulus: StimulusId; name: string; color: string | null }
  /** Every part named `part` leaves `from` (null: no AOI) on all its stimuli, into the AOI `to` (made in `color` when no AOI has that name; null: the default colour). */
  | { kind: 'movePart'; part: string; from: string | null; to: string; color: string | null }
  | { kind: 'deleteAoi'; aoi: string }
  /** Renames/joins every AOI matching `find` (case-insensitive, `*` wildcard repeated in `to`); colliding names join. */
  | { kind: 'rename-names'; find: string; to: string }
  /** Updates saved selections (picking AOIs by name) under `undoLabel`, keeping untouched selections' stored names. */
  | { kind: 'selection'; after: EditedSelections<string>; undoLabel: string }
  | { kind: 'renameNoAoi'; name: string; color: string }

/**
 * What the library issues: the kit's shared commands by row id (an AOI has
 * no imported part to make its own), the rest by AOI name. The data names
 * the rows (`named`) before planning.
 */
export type LibraryCommand = KitCommand | Exclude<PlanCommand, { kind: KitCommand['kind'] }>

/** One numbers row a change moves: fixations before and after, on the stimuli it reaches. */
export interface EffectRow {
  name: string
  kind: 'aoi' | 'no-aoi' | 'outside'
  before: number
  after: number
}

/** One selection a change touches: the members it gains and loses (a selection only picks AOIs; it never counts). */
export interface EffectSelection {
  name: string
  added: readonly string[]
  removed: readonly string[]
}

/** Where the focus object's fixations go (or come from): one row per destination or source. */
export interface FlowRow {
  /** `aoi`: destination/source AOI; `also`: kept via overlap; `no-aoi`/`outside`; `not-counted`: new rule cannot judge. */
  kind: 'aoi' | 'also' | 'no-aoi' | 'outside' | 'not-counted'
  name: string
  fixations: number
}

export interface FlowSide {
  /** The fixations that leave (goes) or join (comes) the focus object. */
  total: number
  rows: readonly FlowRow[]
  /** A fixation sits in more than one row, so the rows add up to more than the total. */
  overlap: boolean
}

/** The account of a change on its focus object, fixation by fixation, under each AOI's own counting rule. */
export interface Flow {
  goes: FlowSide
  comes: FlowSide
  /** Of the fixations that leave, those that stay in at least one other AOI. */
  keptElsewhere: number
  /** Of the fixations that leave, those the new rule cannot judge, per stimulus. */
  notCounted: readonly { stimulus: StimulusId; fixations: number }[]
}

/** What a command changes, measured by running it. */
export interface Effect {
  /** The stimuli whose fixations it can move. */
  reach: readonly StimulusId[]
  /** Rows whose fixations change, after following a rename. Unchanged rows are not listed. */
  rows: readonly EffectRow[]
  selections: readonly EffectSelection[]
  /** The fixations the changed AOI gains and loses, to ring on the picture. */
  keys: { gained: readonly number[]; lost: readonly number[] }
  /** The changed AOI's fixations per stimulus, where they change. */
  perStimulus: readonly { stimulus: StimulusId; before: number; after: number }[]
  countRule: { from: CountBy; to: CountBy } | null
  /** The account on the focus object, or null when the change has none (a rename, a colour, the order). */
  flow: Flow | null
}

/** The screen a change concerns: where Undo and Redo return to. */
export type FocusScreen =
  | { kind: 'list' }
  | { kind: 'aoi'; name: string }
  | { kind: 'bucket'; bucket: Bucket }

/** The object a change touched: its screen, the outline (on `stimulus`) and the row that flashes. */
export interface Focus {
  screen: FocusScreen
  stimulus: StimulusId | null
  /** On a stimulus with each participant's own video, whose screen; null: the one in view. */
  participant: number | null
  selected: number | null
  /** The playhead's time the change was made at (an outline edit on a video), where Undo and Redo seek; null: no time of its own. */
  time: number | null
  flash: string | null
}

export type Outcome =
  | {
      ok: true
      /** The change's verb for Undo and Redo, as its button says it ("Delete", "Rename"): "Delete undone." */
      undoLabel: string
      effect: Effect
      /** The object after the change. */
      focus: Focus
    }
  | { ok: false; reason: string }

export interface LibraryData extends ListLibraryData<LibraryAoi, LibraryCommand, Outcome, Focus> {
  // Reading.
  stimuli(): readonly LibraryStimulus[]
  /** The command with its rows named, as the planner and the words read it. */
  named(command: LibraryCommand): PlanCommand
  numbers(scope: NumbersScope): {
    aois: ReadonlyMap<string, AoiRowNumbers>
    noAoi: AoiNumbers
    outside: AoiNumbers | null
    /** Fixations without a gaze position on a stimulus with a picture: null when there are none. */
    noGaze: AoiNumbers | null
    /** Every fixation of the scope, each once (the list's total row). */
    total: number
    /** Every participant in the dataset: the base of the list's "14 of 15 people". */
    roster: number
  }
  /** Names in your file that count for this AOI, per stimulus. */
  fileNames(aoi: string): ReadonlyMap<StimulusId, readonly string[]>
  /** Every name the AOI is made from (null: the names in your file that count for no AOI), with what each brings. */
  parts(aoi: string | null): readonly LibraryPart[]
  /** The eye-tracking software that made the imported file ("Tobii"), or null when unknown. */
  importedFrom(): string | null
  /** The AOI's hits per stimulus, by the file's marks and by its outlines. Stimuli with neither are absent. */
  hitsOn(aoi: string): ReadonlyMap<StimulusId, StimulusHits>
  /** The AOI's outlines on a stimulus, as stored (read them through `aois/outlines`; never copied). */
  outlines(stimulus: StimulusId, aoi: string): readonly Track[]
  /** Fixations to draw: on pictures all of them (one table per version), on video those overlapping [fromUs, toUs) (two tables taking turns, refilled by later windowed reads). */
  fixations(stimulus: StimulusId, fromUs?: number, toUs?: number): FixationTable
  /** Fixations inside each outline of `aoi` on `stimulus` by geometry (regardless of the AOI's counting rule). */
  insideCounts(stimulus: StimulusId, aoi: string): readonly number[]
  /** Next default palette colour (first unused, else least used), shared by preview and commit when `color` is null. */
  newColor(): string
  noAoi(): { name: string; color: string }
  /** The picture's or video's bytes, to show under the outlines; null when none are stored. The same Blob comes back until the media changes. */
  media(stimulus: StimulusId): Blob | null

  // The screen in view, on a stimulus that shows each participant's own video.
  /** Whose own screen is in view (the UI's choice); null, or one without a screen there: the first participant who has one. */
  viewing: () => number | null
  /** The participants with a screen of their own on a stimulus, in study order; empty where it shows one screen for everyone. */
  screens(stimulus: StimulusId): ScreenParticipant[]
  /** The participant whose own screen is in view on a stimulus; null where it shows one screen for everyone. */
  viewedOn(stimulus: StimulusId): number | null
  /** Every participant's own video of the stimulus, one lane each, problems first; with `aoi`, when it is shown on each and whether its copies wait for a look. */
  lanes(stimulus: StimulusId, aoi: string | null): readonly ScreenLane[]
  /** Of `to`, the participants a copy of outline `part` of the AOI on `from`'s video would change: those that have the same outline already do not gain it. */
  peopleGains(stimulus: StimulusId, aoi: string, from: number, part: number, to: readonly number[]): number[]
  /** The AOI's outlines on a participant's own video of the stimulus. */
  screenOutlines(stimulus: StimulusId, participant: number, aoi: string): readonly Track[]
  /** A participant's clicks on the stimulus (the point events of channels named for clicks), µs on the cell clock, in time order: moments where a screen may change. */
  clicks(stimulus: StimulusId, participant: number): number[]
  /** The AOIs with keys copied and not checked on a participant's own video of the stimulus, in study order. */
  unchecked(stimulus: StimulusId, participant: number): readonly string[]
}
