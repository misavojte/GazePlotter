import type { AoiNumbers, Bucket, CountBy, Flow, PlanCommand, OutlineEdit, StimulusId } from '$lib/prepare/aoi-library/libraryData'
import { OUTSIDE_TREATMENT } from '$lib/data/types'
import { AOI_PALETTE } from '$lib/color/palettes'
import { UNTIL_END_US } from '$lib/data/aois/outlines'
import { agree, andList, clock, count, fixationsWord, plural, stimuliWord } from '$lib/data/library/format'

/**
 * The AOI library's vocabulary: every name of a thing and every template a
 * fact row, a Check, a toast, a refusal or the live region is said with, in
 * one place, so one thing has one word everywhere. Screens and commands
 * import these; none builds its own variant (design system, section 4).
 *
 * Toasts are one sentence of six words or fewer (a name counts as one word)
 * and only where the NOTICE table says so. Delete is the one removal verb.
 * A name never starts a body sentence.
 */

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "Tobii file" for the software that made the import, or "imported file" when unknown. */
function fileWordOf(software: string | null): string {
  return software ? `${software} file` : 'imported file'
}

/** The two counting rules, verbatim wherever a rule is named (ledger 14j). */
export function ruleName(countBy: CountBy, software: string | null): string {
  return countBy === 'outline' ? 'Inside the outlines drawn here' : `Marked in your ${fileWordOf(software)}`
}

/** The meaning sentence under each rule (design system 3.17). */
export function ruleMeaning(countBy: CountBy, aoi: string, software: string | null): string {
  return countBy === 'outline'
    ? `A fixation counts when its point is inside an outline drawn for ${aoi}.`
    : `A fixation counts when your ${fileWordOf(software)} marks ${aoi} at any moment during it. The marks stay in your file.`
}

/** "Outline 1": capitalised wherever an outline is named. */
export const outlineName = (index: number) => `Outline ${index + 1}`

/** The colour's name, capitalised ("Teal"), or the hex code for a free colour. */
export function colorName(color: string): string {
  const named = AOI_PALETTE.find(p => p.color.toLowerCase() === color.toLowerCase())?.name
  return named ? capital(named) : color
}

/** Each palette colour for a colour picker, named, with which of `others` uses it ("Saccade", "3 types"), or null. */
export function paletteSwatches(others: readonly { name: string; color: string }[], many: string): { color: string; name: string; usedBy: string | null }[] {
  return AOI_PALETTE.map(p => {
    const users = others.filter(o => o.color.toLowerCase() === p.color.toLowerCase())
    return { color: p.color, name: colorName(p.color), usedBy: users.length === 0 ? null : users.length === 1 ? users[0].name : `${count(users.length)} ${many}` }
  })
}

/** "0:05 to 0:30" or "0:05 to the end". */
export function spanWords(fromUs: number, toUs: number, durationUs: number | null = null): string {
  const toEnd = toUs >= UNTIL_END_US || (durationUs !== null && toUs >= durationUs)
  return `${clock(fromUs)} to ${toEnd ? 'the end' : clock(toUs)}`
}

/** The verb Undo and Redo name for an outline edit ("Add keyframe"). */
export function outlineEditVerb(edit: OutlineEdit): string {
  switch (edit.kind) {
    case 'shape':
    case 'redraw':
      return 'Change outline'
    case 'remove':
      return 'Delete outline'
    case 'keyframe':
      return 'Add keyframe'
    case 'remove-keyframe':
      return 'Delete keyframe'
    case 'move-keyframe':
      return 'Move keyframe'
    case 'change-keyframe':
      return 'Change keyframe'
    case 'hold':
      return edit.hold ? 'Hold' : 'Move smoothly'
    case 'hide':
      return 'Hide'
    case 'show':
      return 'Show'
    case 'trim':
      return 'Change shown time'
    case 'add-corner':
      return 'Add corner'
    case 'remove-corner':
      return 'Delete corner'
    case 'kind':
      return edit.to === 'box' ? 'Make box' : edit.to === 'ellipse' ? 'Make oval' : 'Make polygon'
    case 'outline':
      return 'Put outline'
  }
}

/**
 * The video status row after an outline edit, in one order: object, verb,
 * time ("Keyframe saved at 0:05."). The edit confirms itself there, never
 * in a toast.
 */
export function outlineEditStatus(edit: OutlineEdit): string | null {
  switch (edit.kind) {
    case 'keyframe':
    case 'change-keyframe':
      return `Keyframe saved at ${clock(edit.timeUs)}.`
    case 'remove-keyframe':
      return `Keyframe deleted at ${clock(edit.timeUs)}.`
    case 'move-keyframe':
      return `Keyframe moved to ${clock(edit.timeUs)}.`
    case 'hide':
      return `Hidden from ${spanWords(edit.timeUs, edit.toUs)}.`
    case 'show':
      return `Shown from ${spanWords(edit.timeUs, edit.toUs)}.`
    case 'hold':
      return edit.hold ? `Holds from ${clock(edit.timeUs)}.` : `Moves smoothly from ${clock(edit.timeUs)}.`
    case 'trim':
      return 'Shown time saved.'
    case 'add-corner':
    case 'remove-corner':
    case 'kind':
    case 'outline':
    case 'shape':
    case 'redraw':
    case 'remove':
      return null
  }
}

// ── When the library speaks (ledger 14y) ─────────────────────────────────────

/** What the notice table needs: the study before the command, and what a rename by name does. */
export interface NoticeStudy {
  aoiName: (name: string) => string
  stimulusName: (id: StimulusId) => string
  /** AOIs a rename by name changes, how many names they end with, and whether any join. */
  patternCounts: (find: string, to: string) => { changed: number; results: number; joins: boolean }
}

type NoticeOf<K extends PlanCommand['kind']> = ((command: Extract<PlanCommand, { kind: K }>, study: NoticeStudy) => string | null) | null

/**
 * The one place that decides whether a done change raises a toast, and its
 * words (six words or fewer, Undo beside them). null: the change shows
 * itself where the user is looking and is repaired with the header Undo or
 * Cmd+Z; it speaks through the live region instead (SPOKEN). A toast only
 * when the result leaves the view (design system section 5): a delete, a
 * join, a move, an own AOI, a copy, a rename by name, a drag that moves a
 * still video outline for the whole video.
 */
export const NOTICE: { [K in PlanCommand['kind']]: NoticeOf<K> } = {
  create: null,
  addOutline: null,
  editOutline: command => {
    const edit = command.edit
    if (edit.kind === 'remove') return `${outlineName(command.part)} deleted.`
    if (edit.kind === 'shape' && edit.wholeVideo) return 'Moved for the whole video.'
    return null
  },
  copyOutline: command => `${outlineName(command.part)} copied to ${stimuliWord(command.to.length)}.`,
  copyToPeople: command => `${outlineName(command.part)} copied to ${plural(command.to.length, 'participant', 'participants')}.`,
  // It moves on to the next participant with copies not checked, and says so.
  looksRight: null,
  // It lands on the AOI it went to, selected there.
  moveOutline: null,
  rename: null,
  // Kept AOIs stay where they were; the join lands on the AOI that counts them.
  join: (command, study) =>
    command.keep
      ? null
      : command.aois.length === 1 ? `${study.aoiName(command.aois[0])} joined into ${study.aoiName(command.into)}.` : `${plural(command.aois.length, 'AOI', 'AOIs')} joined ${study.aoiName(command.into)}.`,
  unkeep: null,
  recolor: null,
  reorder: null,
  setCountBy: null,
  separate: (command, study) => `${command.name} created on ${study.stimulusName(command.stimulus)}.`,
  movePart: (command, study) => `Moved ${command.part} to ${study.aoiName(command.to)}.`,
  deleteAoi: (command, study) => `${study.aoiName(command.aoi)} deleted.`,
  'rename-names': (command, study) => {
    const { changed, results, joins } = study.patternCounts(command.find, command.to)
    return joins ? `${plural(changed, 'AOI', 'AOIs')} renamed into ${count(results)}.` : `${plural(changed, 'AOI', 'AOIs')} renamed.`
  },
  selection: null,
  renameNoAoi: null,
}

/** The toast of a done command, or null when it shows itself. */
export function noticeOf<K extends PlanCommand['kind']>(command: Extract<PlanCommand, { kind: K }> & { kind: K }, study: NoticeStudy): string | null {
  const notice: NoticeOf<K> = NOTICE[command.kind]
  return notice?.(command, study) ?? null
}

/**
 * What the live region says after a change that raises no toast (design
 * system 3.16): every in-place change is spoken once. A change with a toast
 * says its words instead (LibraryUi.run).
 */
export function spokenOf(command: PlanCommand, study: NoticeStudy): string {
  switch (command.kind) {
    case 'create':
      return `${command.name} created.`
    case 'addOutline':
      return 'Outline saved.'
    case 'moveOutline':
      return `Moved to ${study.aoiName(command.to)}.`
    case 'editOutline':
      return outlineEditStatus(command.edit) ?? 'Outline saved.'
    case 'rename':
      return `Renamed to ${command.to}.`
    case 'join': {
      const into = study.aoiName(command.into)
      const n = command.aois.filter(name => study.aoiName(name) !== into).length
      return `${into} counts ${plural(n, 'AOI', 'AOIs')}.`
    }
    case 'unkeep':
      return `${study.aoiName(command.part)} left ${study.aoiName(command.aoi)}.`
    case 'recolor':
      return `Colour changed to ${colorName(command.color)}.`
    case 'reorder':
      return 'Plot order changed.'
    case 'setCountBy':
      return `Counting rule changed to ${command.countBy === 'outline' ? 'inside the outlines drawn here' : 'the marks in your file'}.`
    case 'selection':
      return 'Selection changed.'
    case 'renameNoAoi':
      return 'No AOI changed.'
    case 'looksRight':
      return 'Marked as looked at.'
    default:
      return 'Done.'
  }
}

// ── Refusals (design system 3.22): one authored string per reason ───────────

/** A taken name (an AOI's, an imported name, a selection's). */
export const takenWords = (name: string) => `${name} is taken.`

export const REFUSE = {
  noName: 'Type a name first.',
  noAoi: (name: string) => `No AOI is named ${name}.`,
  noStimulus: 'Pick at least one stimulus.',
  noParticipant: 'Pick at least one participant.',
  ownParticipant: 'Pick another participant.',
  noScreen: 'That participant has no video here.',
  alreadyThereFor: (people: number) => (people === 1 ? 'That participant has this outline already.' : 'Some of them have this outline already.'),
  nothingUnchecked: 'Nothing here waits for a look.',
  noVideoToCheck: 'Attach the video to check against it.',
  noOutline: (outline: string) => `${outline} is gone.`,
  ownStimulus: 'Pick another stimulus.',
  alreadyThere: (stimuli: number) => (stimuli === 1 ? 'That stimulus has this outline already.' : 'Those stimuli have this outline already.'),
  sameName: (name: string) => `${name} is its name already.`,
  joinItself: (name: string) => `${name} cannot join itself.`,
  sameColour: (name: string) => `${name} has that colour already.`,
  orderIncomplete: 'The order must list every AOI.',
  sameOrder: 'Already in this order.',
  sameRule: (name: string) => `${name} counts that way already.`,
  notOn: (aoi: string, stimulus: string) => `${aoi} is not on ${stimulus}.`,
  alreadyIn: (part: string, aoi: string) => `${part} is in ${aoi} already.`,
  keepsOthers: (name: string) => `${name} counts other AOIs already.`,
  isKept: (name: string, category: string) => `${name} is counted in ${category}.`,
  noMatch: 'No AOI matches.',
  noPattern: 'Type the names first.',
  unchanged: (name: string) => `${name} is like that already.`,
  timeFormat: 'Type a time like 0:05.000.',
  keyframeHere: (time: string) => `A keyframe is at ${time}.`,
  noKeyframe: (time: string) => `No keyframe at ${time}.`,
  pickOutline: 'Pick an outline first.',
  /** Done in a drawing task while a keyframe's edges cross (the crossing edges show red). */
  edgesCross: (time: string | null) => (time === null ? 'Edges cross; move a corner.' : `Edges cross at ${time}.`),
  fewCorners: 'A polygon keeps three corners.',
  hiddenHere: (time: string) => `Hidden at ${time}.`,
  notApplied: 'The change could not be made.',
} as const

// ── Next's missing answer (design system 3.10) ──────────────────────────────

/** The last line of every task's Check, in every library: a commit is one undo step. */
export const UNDO_LINE = 'You can undo this afterwards.'

/** A saved selection's member the study lacks: its greyed row says so. */
export const NOT_IN_STUDY = 'Not in this study'

export const MISSING = {
  shape: 'Pick a shape first.',
  draw: 'Draw the outline first.',
  name: 'Type a name first.',
  freeName: 'Type a free name first.',
  pick: 'Pick where it goes first.',
  stimuli: 'Tick a stimulus first.',
  participants: 'Tick a participant first.',
} as const


// ── Without gaze X and Y, or without a picture (ledger 14x, 3.15) ───────────

/** The band when no stimulus of the dataset has gaze X and Y. */
export function noGazeFileWords(software: string | null): { fact: string; step: string } {
  return {
    fact: 'No gaze X and Y in this file, so outlines cannot be checked or counted.',
    step: software === 'Tobii' ? 'Export with the Fixation point X and Y columns.' : 'Export with the fixation X and Y columns.',
  }
}

/** The band when this stimulus lacks gaze X and Y but another has them. */
export function noGazeStimulusWords(stimulus: string): { fact: string; step: string } {
  return {
    fact: `No gaze X and Y on ${stimulus}, so outlines cannot be checked or counted here.`,
    step: 'Check the recordings of this stimulus for missing gaze points.',
  }
}

/** The band on a stimulus without a picture: the fact only; the panel's Attach button is the one door. */
export function noPictureWords(stimulus: string): { fact: string; step: string } {
  return { fact: `No picture or video for ${stimulus}, so outlines cannot be drawn.`, step: '' }
}

/**
 * The band over a picture that shows its fixations: how to read the dots.
 * In focus: the AOI, No AOI or Outside of the page or task open, whose dots
 * keep their full colour; `dashed`: its outlines here are drawn but not counted.
 */
export function dotsWords(focus: string | null, video: boolean, dashed: boolean): { fact: string; step: string } {
  const dot = `Each dot is a fixation${video ? ' at this moment' : ''}`
  return focus === null
    ? { fact: `${dot}, in the colour of the AOI it counts for.`, step: 'A grey dot is in no AOI, an empty one outside the stimulus.' }
    : { fact: `${dot}, in full colour where it counts for ${focus}.`, step: `A pale dot does not.${dashed ? ' The dashed outline is not used: your file says what counts.' : ''}` }
}

/** The AOIs list footer note when New AOI is absent. */
export function noNewAoiWords(reason: 'no-gaze' | 'no-picture' | 'all', stimulus: string): string {
  if (reason === 'all') return 'Pick a stimulus to create an AOI.'
  return reason === 'no-gaze' ? `No gaze X and Y on ${stimulus}.` : `No picture or video for ${stimulus}.`
}

// ── Advanced: bulk tasks (ledger 14w) ────────────────────────────────────────

/** Counted by, short, as the AOI page's table names it: "Outlines" or "Tobii marks". */
export function countByWord(countBy: CountBy, software: string | null): string {
  return countBy === 'outline' ? 'Outlines' : `${software ?? 'File'} marks`
}

/** What hit an AOI on one stimulus, in the words of the counting rule: "Tobii marks", "Outlines", "Tobii marks & outlines". */
export function hitsWord(hits: { file: boolean; outline: boolean }, software: string | null): string {
  const file = countByWord('given', software)
  if (hits.file && hits.outline) return `${file} & outlines`
  return hits.file ? file : countByWord('outline', software)
}

/** How many people looked at a row, out of every participant in the dataset: "14 of 15 people". */
export function peopleWords(looked: number, roster: number): string {
  return `${count(looked)} of ${plural(roster, 'person', 'people')}`
}


// ── Check sentences (design system 3.12) ─────────────────────────────────────

/** Said in every Check that touches imported names: reassurance before numbers. */
export function fileWords(software: string | null, names: readonly string[], becomes: string | null): string {
  const file = fileWordOf(software)
  const marks = names.length === 0 ? '' : `Fixations your ${file} marks as ${andList(names)} then count for ${becomes ?? 'no AOI'}. `
  return `${marks}Your ${file} stays as it is.`
}

/** "Rings: 11 fixations here move from Logo to Header banner." */
export function ringsWords(n: number, from: string | null, to: string | null): string {
  const what = fixationsWord(n)
  if (from && to) return `Rings: ${what} here ${agree(n, 'moves', 'move')} from ${from} to ${to}.`
  if (to) return `Rings: ${what} here start counting for ${to}.`
  return `Rings: ${what} here stop counting for ${from ?? 'it'}.`
}

/** The edge sentences: one template per case. */
export const EDGE = {
  targetCountsOutlines: (target: string) => `As it counts its outlines, ${target} gains no fixations.`,
  leftOut: (names: readonly string[]) =>
    names.length <= 3 ? `${stimuliWord(names.length)} ${agree(names.length, 'is', 'are')} left out, ${andList(names)}.` : `${stimuliWord(names.length)} are left out.`,
  notCounted: (stimulus: string, n: number) => `On ${stimulus}, ${fixationsWord(n)} ${agree(n, 'becomes', 'become')} Not counted.`,
  nameTaken: (typed: string, owner: string, ownName: string) => `${typed} is taken by ${owner}, so it becomes ${ownName}.`,
  /** An AOI counting its outlines loses its last one on a stimulus: it is no longer on it. */
  leaves: (aoi: string, stimulus: string) => `${aoi} leaves ${stimulus}.`,
} as const

/** "In Products, Header banner takes the place of Logo." or "In Products, Product A is no longer picked." */
export function selectionWords(selection: string, added: readonly string[], removed: readonly string[]): string {
  if (added.length > 0 && removed.length > 0) return `In ${selection}, ${andList(added)} ${agree(added.length, 'takes', 'take')} the place of ${andList(removed)}.`
  if (removed.length > 0) return `In ${selection}, ${andList(removed)} ${agree(removed.length, 'is', 'are')} no longer picked.`
  return `In ${selection}, ${andList(added)} ${agree(added.length, 'is', 'are')} picked now.`
}

/** "A fixation inside two AOIs counts in both...": under a total that is not the sum of its rows. */
export const OVERLAP_WORDS = 'A fixation inside two AOIs counts in both, so AOI rows can add up to more than the total.'

/** "Also in Shelf label": a fixation another AOI keeps through overlap. */
export const alsoIn = (name: string) => `Also in ${name}`

// ── The counting rule's consequence (3.17) ───────────────────────────────────

/**
 * What switching to the option not picked would do, split by cause, from
 * the very preview its commit runs. Stimuli are named when three or fewer
 * change.
 */
export function flowWords(
  to: CountBy,
  aoi: string,
  software: string | null,
  flow: Flow,
  stimuli: number,
  stimulusName: (id: StimulusId) => string
): string {
  const lead = `Switching to ${ruleName(to, software)}`
  const gained = flow.comes.total
  const notCounted = flow.notCounted.reduce((n, s) => n + s.fixations, 0)
  const stop = flow.goes.total - notCounted
  const parts: string[] = []
  if (gained > 0) parts.push(`${fixationsWord(gained)} start counting for ${aoi}`)
  if (stop > 0) {
    const kept = flow.keptElsewhere > 0 ? `, ${count(flow.keptElsewhere)} of them stay in other AOIs` : ''
    parts.push(`${gained > 0 ? count(stop) : fixationsWord(stop)} stop${kept}`)
  }
  const head = parts.length > 0 ? `${lead}, on ${stimuliWord(stimuli)}, ${parts.join(' and ')}.` : notCounted > 0 ? '' : `${lead}, no fixation changes.`
  const tail =
    notCounted === 0
      ? []
      : flow.notCounted.length <= 3
        ? flow.notCounted.map(s => EDGE.notCounted(stimulusName(s.stimulus), s.fixations))
        : [`On ${stimuliWord(flow.notCounted.length)}, ${fixationsWord(notCounted)} become Not counted.`]
  return [head, ...tail].filter(x => x !== '').join(' ')
}

/** Switching to outlines: the stimuli the AOI leaves for want of an outline, named when three or fewer. */
export function notDrawnWords(aoi: string, stimuli: readonly string[]): string {
  const where = stimuli.length <= 3 ? andList(stimuli) : stimuliWord(stimuli.length)
  return `With no outline on ${where}, ${aoi} is not there.`
}

// ── The fact rows (design system 3.4): fixed lines per label ────────────────

/** A fact value: its fixed lines, and the tint of the first (count) line. */
export interface FactValue {
  lines: readonly string[]
  tone: 'has' | 'none' | 'neutral'
}

/** "Inside the outline": by geometry, whatever the AOI counts. */
export function insideFact(n: number): FactValue {
  return n > 0 ? { lines: [fixationsWord(n)], tone: 'has' } : { lines: ['No fixations'], tone: 'none' }
}

/** "Counted": whether the AOI counts this outline. */
export function countedFact(aoi: string, counting: boolean, software: string | null): FactValue {
  return counting ? { lines: [`Yes, for ${aoi}`], tone: 'neutral' } : { lines: [`No, ${aoi} counts`, `its ${software ?? 'file'} marks`], tone: 'neutral' }
}

/** A drawing task's Check, when the AOI counts its file marks: the outline just drawn counts nothing. */
export function notCountedWords(aoi: string, software: string | null): string {
  return `Not counted: ${aoi} counts its ${software ?? 'file'} marks.`
}

// ── Videos ───────────────────────────────────────────────────────────────────

/** The hit criterion on video ("Counts when" row, and the meaning of the outline rule on video). */
export function videoCriterion(kind: 'screen' | 'scene'): string {
  return kind === 'screen'
    ? 'A fixation counts when its point is inside the outline in any frame it lasts. Hidden time does not count. A hollow dot counts because of another frame of its fixation.'
    : 'A sample counts when it is inside the outline in its frame; a fixation counts by its samples. Hidden time does not count.'
}

// ── Buckets (3.24) ───────────────────────────────────────────────────────────

/** The fixed bucket names; No AOI's is the name the user sets. */
export const BUCKET_TITLES = { outside: OUTSIDE_TREATMENT.displayedName, 'no-gaze': 'No gaze position' } as const

/** A bucket's definition (the Holds row); `outsideKnown`: Outside the stimulus is told apart. */
export function bucketDefinition(bucket: Bucket, outsideKnown: boolean): string {
  if (bucket === 'outside') return 'Fixations off the picture or video, or while the video was not on screen.'
  if (bucket === 'no-gaze') return 'Fixations without a gaze position, where an AOI outline needs one. No measure counts them.'
  return outsideKnown ? 'Fixations on the picture or video that hit no AOI.' : 'Fixations that hit no AOI.'
}

// ── Drawing (3.14) ───────────────────────────────────────────────────────────

/** The delete control of a selected corner: it goes from every keyframe of its smooth stretch, and says how many. */
export function deleteCornerWords(keys: number): string {
  return keys > 1 ? `Delete from ${count(keys)} keyframes` : 'Delete corner'
}

/** Esc on work only Cancel discards ("picks", "points"). */
export const escHoldWords = (what: string) => `Press Cancel to discard the ${what}.`
