import type { Track } from '$lib/data/hits/types'
import { isShownAt, isStill } from '$lib/data/aois/outlines'
import { copyGains } from '$lib/data/library/commands'
import type { CountBy, LibraryAoi, LibraryStimulus, StimulusId } from './libraryData'
import type { KitTask } from '../kit/libraryUi.svelte'
import type { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'

/**
 * Tasks, the drawing mode and the state of the AOI page's counting rule.
 * Pure: the screens render what these return, and the tests drive them on
 * the fixture.
 *
 * One rule decides when the library asks (R-ask): a change with no
 * destination happens in place, with Undo (name, colour, counting rule,
 * outline shape, keyframes, the plot order, Delete). A task with numbered
 * steps picks a destination or a drawing: New AOI, Add outline, Copy, Move,
 * Own AOI on a stimulus. Drawing asks for its shape in its Draw step, never
 * on the picture, and the drawn outline is committed at once: inside a
 * drawing task every edit is its own undo step, and Undo stops at the
 * task's start. Join and Rename several are the kit's tasks, as in
 * every library. A taken name (an AOI's, or an imported name another AOI
 * gathers) is a destination: Join.
 *
 * Outlines need a picture and gaze X and Y (`canOutline`): without them no
 * outline tool is offered at all.
 */

/** The drawing tools. */
export type Tool = 'box' | 'ellipse' | 'polygon'

/** Where Move takes what it moves: an AOI of its own (named by the task), or into another AOI. */
export type MoveChoice = { kind: 'own' } | { kind: 'into'; aoi: string }

/** What Move moves out of its AOI: every part of a name in the file, or one drawn outline (keyframes and hidden spans too) on one stimulus. */
export type Moving = { kind: 'name'; name: string } | { kind: 'outline'; stimulus: StimulusId; index: number }

/** The outline a drawing task drew: the history step that made it, its AOI and the outline's index there. */
export type Drawn = { step: number; aoi: string; part: number }

/**
 * What a drawing task holds. A drawn outline is never held here: drawing it
 * commits it at once as one undo step, and every later edit is a step of
 * its own; the task keeps only which step drew it (`drawn`), so Undo can
 * take it back to Draw. Before that it holds the shape picked, the polygon
 * corners placed so far (flat x, y, each one an undo step of the task's
 * own) and the corners Undo took back (`undone`, for Redo). `undrawn` is
 * the outline Undo took back, for Redo to restore.
 */
export type Sketch = {
  tool: Tool | null
  corners: readonly number[]
  undone: readonly number[]
  drawn: Drawn | null
  undrawn: Drawn | null
}

/**
 * The tasks with steps beside the picture (TaskPanel): New AOI, Add outline,
 * Copy outline, Own AOI, Move. Each holds its answers and where its steps
 * stand (`place`), so a task left open with Close is there on reopen.
 */
export type Task = { place: StepPlace } & (
  /**
   * New AOI on `stimulus`: name, draw, done. The name comes first, since an
   * outline cannot exist before its AOI has one; drawing creates the AOI
   * named `name` with that outline, and `aoi` is then its name.
   */
  | ({ kind: 'new-aoi'; stimulus: StimulusId | null; name: string; aoi: string | null } & Sketch)
  /**
   * Add outline to an AOI on `stimulus`: draw, done. `redraw` replaces that
   * whole outline in any shape (the Draw step starts on the one it has), a
   * still one only (see {@link redrawBlock}): a moving outline is edited at
   * the playhead, each drag a keyframe there.
   */
  | ({ kind: 'outline'; aoi: string; stimulus: StimulusId; redraw: number | null } & Sketch)
  /**
   * Copies outline `part` of the AOI on `from` to the stimuli ticked; on a
   * stimulus that shows each participant's own video, from `participant`'s
   * video to the participants ticked.
   */
  | { kind: 'copy'; aoi: string; from: StimulusId; participant: number | null; part: number; ticked: readonly number[] }
  /** Own AOI on `stimulus`: `name` as typed, starting on the free name `suggested`. */
  | { kind: 'separate'; aoi: string; stimulus: StimulusId; name: string; suggested: string }
  /**
   * Move out of `aoi` (null, a name only: its AOI was deleted, the marks
   * stay in the file) to an AOI of its own or into another one; an
   * outline's own AOI takes `name`, as typed.
   */
  | { kind: 'move'; aoi: string | null; moving: Moving; choice: MoveChoice | null; name: string }
)

/** The drawing tasks: New AOI and Add outline. */
export type SketchTask = Extract<Task, { kind: 'new-aoi' } | { kind: 'outline' }>

export function isSketch(task: KitTask | Task | null): task is SketchTask {
  return task !== null && (task.kind === 'new-aoi' || task.kind === 'outline')
}

/** An empty sketch with the shape picked last (null the first time). */
export const sketch = (tool: Tool | null): Sketch => ({ tool, corners: [], undone: [], drawn: null, undrawn: null })

/**
 * Whether a stimulus can carry an outline: it has a picture or video, and
 * its recordings carry gaze X and Y to check and count an outline by.
 */
export function canOutline(stimulus: LibraryStimulus | null): boolean {
  return stimulus !== null && stimulus.media !== null && stimulus.hasGazePositions
}

/**
 * Why outline `t` cannot be redrawn at `timeUs`, or null when it can. A
 * moving outline never is (its handles key it at the playhead: same kind,
 * same corners, no jump); a still one hidden there would vanish once drawn.
 */
export function redrawBlock(t: Track, timeUs: number): 'moving' | 'hidden' | null {
  if (!isStill(t)) return 'moving'
  return isShownAt(t.hidden, timeUs) ? null : 'hidden'
}

/** Whether moving one of `aoi`'s `outlinesThere` outlines on a stimulus away takes the AOI off it: it counts its outlines and that is its last one there. */
export function leavesWith(aoi: LibraryAoi, outlinesThere: number): boolean {
  return aoi.countBy === 'outline' && outlinesThere === 1
}

/** Why a stimulus cannot carry an outline, or null when it can. */
function noOutlineReason(stimulus: LibraryStimulus): 'no-picture' | 'no-gaze' | null {
  if (stimulus.media === null) return 'no-picture'
  return stimulus.hasGazePositions ? null : 'no-gaze'
}

/** Why New AOI cannot draw on a stimulus, or null when it can. */
export function newAoiBlock(stimulus: LibraryStimulus | null): 'pick-stimulus' | 'no-picture' | 'no-gaze' | null {
  if (stimulus === null) return 'pick-stimulus'
  return noOutlineReason(stimulus)
}

/** The drawing task once `drawn` is committed (a draw, or its Redo): placed corners go; New AOI now names its AOI. */
export function afterDraw(task: SketchTask, drawn: Drawn): SketchTask {
  return task.kind === 'new-aoi'
    ? { ...task, aoi: drawn.aoi, corners: [], undone: [], drawn, undrawn: null }
    : { ...task, corners: [], undone: [], drawn, undrawn: null }
}

/** The drawing task after Undo took its outline back: Draw again, the outline kept for Redo; New AOI's AOI is gone with it. */
export function afterUndraw(task: SketchTask): SketchTask {
  if (task.drawn === null) return task
  return task.kind === 'new-aoi' ? { ...task, aoi: null, drawn: null, undrawn: task.drawn } : { ...task, drawn: null, undrawn: task.drawn }
}

/** The same task with another shape picked, before anything is drawn; placed corners go. */
export function withTool(task: SketchTask, tool: Tool): SketchTask {
  return { ...task, tool, corners: [], undone: [] }
}

/** The task with one more polygon corner placed (an undo step of the task's own). */
export const withCorner = (task: SketchTask, x: number, y: number): SketchTask => ({ ...task, corners: [...task.corners, x, y], undone: [] })

/** Undo of the newest corner: it goes to `undone` for Redo. */
export const withoutCorner = (task: SketchTask): SketchTask =>
  task.corners.length < 2 ? task : { ...task, corners: task.corners.slice(0, -2), undone: [...task.undone, ...task.corners.slice(-2)] }

/** Redo of the corner Undo took back last. */
export const withCornerAgain = (task: SketchTask): SketchTask =>
  task.undone.length < 2 ? task : { ...task, corners: [...task.corners, ...task.undone.slice(-2)], undone: task.undone.slice(0, -2) }

/** A pinch took back the corner its first finger placed: gone, not undoable. */
export const droppedCorner = (task: SketchTask): SketchTask => ({ ...task, corners: task.corners.slice(0, -2) })

/** Whether Own AOI on the open stimulus is offered: the AOI is on it and on at least one other. */
export function canSeparate(aoi: LibraryAoi, stimulus: LibraryStimulus | null): boolean {
  return stimulus !== null && aoi.stimuli.length > 1 && aoi.stimuli.includes(stimulus.id)
}

// ── The counting rule ───────────────────────────────────────────────────────

export type CountsState =
  /** Only outlines can count it (no marks in the file): no choice to show. */
  | { kind: 'outlines-only' }
  /** Only the file's marks can count it (no outline anywhere yet): no choice to show. */
  | { kind: 'file-only' }
  | {
      kind: 'choice'
      current: CountBy
      /** The AOI's stimuli with no outline: counting its outlines, it is not on them (no value there, not 0). */
      undrawn: readonly StimulusId[]
    }

/**
 * The counting section of an AOI page: shown only when the AOI has marks in
 * the imported file AND an outline on some stimulus (ledger 14s). Either
 * rule can always be picked: an AOI that counts its outlines is on the
 * stimuli where it is drawn, so a stimulus left undrawn is the decision
 * that it is not there.
 */
export function countsState(aoi: LibraryAoi, stimuli: readonly LibraryStimulus[]): CountsState {
  if (!aoi.hasFileHits) return { kind: 'outlines-only' }
  // An outline counts nothing where gaze X and Y are missing: then "Inside the outlines" does not exist.
  if (!aoi.outlined.some(id => canOutline(stimuli.find(s => s.id === id) ?? null))) return { kind: 'file-only' }
  return { kind: 'choice', current: aoi.countBy, undrawn: aoi.stimuli.filter(s => !aoi.outlined.includes(s)) }
}

/** Whether the AOI is on the stimulus: counting its outlines, where it is drawn (or where an AOI it keeps is); else where it is named or drawn. */
export function isOn(aoi: LibraryAoi, stimulus: StimulusId): boolean {
  return aoi.countBy === 'outline' && aoi.keeps.length === 0 ? aoi.outlined.includes(stimulus) : aoi.stimuli.includes(stimulus)
}

// ── Copy ────────────────────────────────────────────────────────────────────

/** Reads the outlines of an AOI on a stimulus. */
type OutlinesOf = (stimulus: StimulusId, aoi: string) => readonly Track[]

/**
 * Where outline `part` of the AOI on `from` can be copied (`fits`): every
 * other stimulus with the same kind of picture, whether the AOI is on it yet
 * or not; the copy goes beside the outlines there. `there` are the fits that
 * have this outline already: listed, never ticked, since a tick always means
 * a change. `leftOut` are the AOI's own stimuli that cannot take this
 * outline, for one sentence.
 */
export function copyTargets(
  aoi: LibraryAoi,
  from: StimulusId,
  part: number,
  stimuli: readonly LibraryStimulus[],
  outlines: OutlinesOf
): { fits: StimulusId[]; there: ReadonlySet<StimulusId>; leftOut: LibraryStimulus[] } {
  const source = stimuli.find(s => s.id === from)?.media ?? null
  // A copy needs the same picture size and, for a video, the same duration: the outline lands where it was drawn.
  const takes = (s: LibraryStimulus) =>
    source !== null &&
    s.media !== null &&
    s.media.kind === source.kind &&
    s.media.width === source.width &&
    s.media.height === source.height &&
    (source.kind !== 'video' || s.media.durationUs === source.durationUs)
  const fits: StimulusId[] = []
  const leftOut: LibraryStimulus[] = []
  for (const s of stimuli) {
    if (s.id === from) continue
    if (canOutline(s) && takes(s)) fits.push(s.id)
    else if (aoi.stimuli.includes(s.id) && !aoi.outlined.includes(s.id)) leftOut.push(s)
  }
  const gains = new Set(copyGains(outlines, { aoi: aoi.name, from, part, to: fits }))
  return { fits, there: new Set(fits.filter(id => !gains.has(id))), leftOut }
}

/** Why Copy is off, or null when it is offered: no other stimulus takes the same kind of picture, or every one that does has this outline already. */
export function copyBlock(aoi: LibraryAoi, from: StimulusId, part: number, stimuli: readonly LibraryStimulus[], outlines: OutlinesOf): 'no-fit' | 'all-there' | null {
  const { fits, there } = copyTargets(aoi, from, part, stimuli, outlines)
  if (fits.length === 0) return 'no-fit'
  return there.size === fits.length ? 'all-there' : null
}
