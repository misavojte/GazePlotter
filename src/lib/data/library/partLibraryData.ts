import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getCategoriesSelections, getEventsSelections, getParticipantOrderVector, itemOfRow, getParticipantsSelections, getStimuli, getStimuliSelections, planIntervalChannels, planIntervalRemoval, stimulusMedium } from '$lib/data/engine'
import type { EventView } from '$lib/data/engine/eventView'
import { EVENT_STRIDE } from '$lib/data/binary'
import { DEFAULT_NO_AOI_TREATMENT, FIXATION_CATEGORY_ID, OUTSIDE_TREATMENT, type StoredSelection } from '$lib/data/types'
import type { Placement } from '$lib/data/media/placement'
import { recipeCycle, recipesOfItem, renamedRecipes, withRecipes, type IntervalDraft, type RecipeEdit } from '$lib/data/events/intervals'
import { CHANNEL_INTERVAL, LIBRARIES, type LibraryKey } from '$lib/data/libraries'
import { NONE, nameKey, type PartPatch, type PartTable } from '$lib/data/parts/table'
import { colourPatch } from '$lib/data/parts/library'
import { mapMetricProjections, mapProjectionPick } from '$lib/metrics/core/projection'
import type { WorkspaceCommand } from '$lib/workspace/commands/types'
import { andList, count, mediaWord, plural } from '$lib/data/library/format'
import { REFUSE, capital, paletteSwatches } from '$lib/data/library/words'
import { LoggedLibraryData, type LibraryBus, type StepFocus, type StepLibrary } from '$lib/data/library/stepLog'
import { mediaLabel, ownMedium, planMediaChanges, planPlacement, planStart, type ScreenChange as MediaScreenChange } from '$lib/data/media/mediaChange'
import { planCoordinates, planScreens, surfacePut, type ScreenChange } from '$lib/data/media/screenChange'
import type { Coordinates } from '$lib/data/media/screens'
import { SHARED } from '$lib/data/media/table'
import { detectJoinOverlap } from '$lib/data/library/overlap'
import { eyeMovementTotalsFor, typeShare } from '$lib/data/library/eyeMovementSummary'
import { namedItemsOf, namedLabel, planNamed, type NamedCommand, type NamedItem, type NamedWords } from '$lib/data/library/namedItems'
import { absentNames, editSelections, nameMembers, rowMembers, type EditedSelections, type SelectionEdit } from '$lib/data/library/selectionEdit'
import type { KitOutcome, KitSelection, NamedLibraryData } from '$lib/prepare/kit/libraryData'
import { CLASSIFIERS, classifierLabel, sameRows, settingRefusal } from '$lib/data/eyeMovements/methods'
import type { Classifier } from '$lib/data/eyeMovements/setting'
import type { RecordingComparison } from '$lib/data/eyeMovements/compare'

/**
 * The data of the four named libraries besides the AOIs (participants,
 * stimuli, eye-movement types, event channels), each a part table on the
 * dataset. Every change is one `library.put` (the item.put and part.put
 * patch, undone by its inverse), with what follows names (selections, plot
 * settings) in the same undo step.
 */

const SOURCE = 'prepare.library'

/** A planned change: the library's patch (and the channels' interval recipes), the steps that follow it, where it lands. */
type Planned = { ok: true; patch: PartPatch | null; recipes: readonly RecipeEdit[]; follow: WorkspaceCommand[]; focus: number | null } | { ok: false; reason: string }

const isNamedCommand = (command: { kind: string }): command is NamedCommand =>
  ['rename', 'join', 'own', 'reorder', 'rename-names', 'selection'].includes(command.kind)

/**
 * The metric library after names changed (old name key to new name): a
 * metric that picks a renamed or joined event channel or eye-movement type
 * picks it under its new name, in the same undo step. Null when no metric
 * picks one. A name that comes free and is later taken again binds to the
 * new item: names are the identity the user controls.
 */
function followMetricPicks(engine: DataEngine, axis: 'category' | 'event', renamed: ReadonlyMap<string, string>): WorkspaceCommand | null {
  const instances = mapMetricProjections(engine.metadata?.metricInstances ?? [], p => mapProjectionPick(p, axis, name => renamed.get(nameKey(name))))
  return instances ? { type: 'updateMetricInstances', instances, source: SOURCE } : null
}

/** A row library's saved selections as the kit sees them: the items their rows hold, and the names of rows the study lacks. */
const rowSelections = (table: PartTable, stored: readonly StoredSelection<number>[]): KitSelection[] => {
  const how = rowMembers(table)
  return stored.map(s => ({ id: s.id, name: s.name, rows: how.held(s.members), absent: absentNames(s.members, how.absent) }))
}

/** A row library's saved selections after `edit`: members are part ids, and a part the table lacks now stays stored until a members change unticks it. */
function editRowSelections(stored: readonly StoredSelection<number>[], edit: SelectionEdit, table: PartTable): EditedSelections<number> {
  const how = rowMembers(table)
  return editSelections(stored, edit, how.of, how.absent)
}

/**
 * What the four libraries share: the list read from the table, the shared
 * commands planned on it, one `library.put` per change. A library adds its
 * saved selections, what follows its names, and its own commands `X`.
 */
abstract class PartLibraryData<X extends { kind: string }> extends LoggedLibraryData<number> implements NamedLibraryData<X> {
  abstract readonly words: NamedWords
  abstract readonly partColumn: string
  protected abstract readonly key: LibraryKey
  /** The axis the steps are filed under ("Stimuli updated"). */
  protected abstract readonly axis: 'participant' | 'stimulus' | 'category' | 'event'
  /** Whether its items have colours. */
  protected abstract readonly coloured: boolean

  constructor(
    protected readonly engine: DataEngine,
    bus: LibraryBus
  ) {
    super(bus)
  }

  get library(): StepLibrary {
    return this.key
  }

  /** A step lands on a row of the list (its id). */
  focusOf(focus: StepFocus): number | null {
    return typeof focus === 'number' ? focus : null
  }

  protected table(): PartTable | null {
    return this.engine.metadata?.[this.key] ?? null
  }

  protected versionKey(key: unknown[]): void {
    key.push(this.bus.history.head, this.table(), this.engine.cells, this.engine.eventVersion)
  }

  items(): NamedItem[] {
    const table = this.table()
    return table ? namedItemsOf(table, this.coloured) : []
  }

  lockedReason(_item: NamedItem): string | null {
    return null
  }

  /** A held row resolves to the item it counts for (lead ids); a free id is the item's own. */
  itemOf(held: number): number {
    const table = this.table()
    return table && LIBRARIES[this.key].ids === 'lead' ? itemOfRow(table, held) : held
  }

  abstract selections(): KitSelection[]
  abstract partValue(part: number): string
  /** The saved selections after one edit, as one step, or why it cannot be made. */
  protected abstract selectionsStep(edit: SelectionEdit, table: PartTable): { ok: true; step: WorkspaceCommand } | { ok: false; reason: string }
  /** What else follows names that changed (old to new) and joins: selections and plots that keep names. */
  protected follow(_renamed: ReadonlyMap<string, string>): WorkspaceCommand[] {
    return []
  }
  /** Why a join cannot apply, beyond the shared rules, or null. */
  protected joinRefusal(_joins: readonly { ids: readonly number[]; into: number }[]): string | null {
    return null
  }
  /** The recipes a named change rewrites in the same put (the channels' interval recipes follow renames and joins), or why it cannot apply. */
  protected recipesFor(_renamed: ReadonlyMap<string, string>, _table: PartTable, _patch: PartPatch): { ok: true; recipes: RecipeEdit[] } | { ok: false; reason: string } {
    return { ok: true, recipes: [] }
  }
  /** The library's own commands. */
  protected abstract planOwn(command: X, table: PartTable): Planned
  protected abstract labelOwn(command: X): string

  private plan(command: NamedCommand | X): Planned {
    const table = this.table()
    if (!table) return { ok: false, reason: REFUSE.notApplied }
    if (!isNamedCommand(command)) return this.planOwn(command, table)
    if (command.kind === 'selection') {
      const edited = this.selectionsStep(command.edit, table)
      return edited.ok ? { ok: true, patch: null, recipes: [], follow: [edited.step], focus: null } : edited
    }
    const items = new Map(namedItemsOf(table, this.coloured).map(i => [i.id, i]))
    const locked = (id: number) => {
      const item = items.get(id)
      return item ? this.lockedReason(item) : null
    }
    const plan = planNamed(command, table, LIBRARIES[this.key].ids, locked, this.words.one)
    if (!plan.ok) return plan
    const refusal = this.joinRefusal(plan.joins)
    if (refusal !== null) return { ok: false, reason: refusal }
    const recipes = this.recipesFor(plan.renamed, table, plan.patch)
    if (!recipes.ok) return recipes
    return { ok: true, patch: plan.patch, recipes: recipes.recipes, follow: this.follow(plan.renamed), focus: plan.focus }
  }

  private labelOf(command: NamedCommand | X): string {
    return isNamedCommand(command) ? namedLabel(command, this.words.one) : this.labelOwn(command)
  }

  /** The change as one workspace step: the library's put, then what follows it. */
  private stepOf(planned: Extract<Planned, { ok: true }>): WorkspaceCommand | null {
    const steps: WorkspaceCommand[] = []
    if (planned.patch) {
      steps.push({ type: 'library.put', library: this.key, patch: planned.patch, ...(planned.recipes.length > 0 ? { recipes: [...planned.recipes] } : {}), source: SOURCE })
    }
    steps.push(...planned.follow)
    if (steps.length === 0) return null
    return steps.length === 1 ? steps[0] : { type: 'applyAxisEdits', axis: this.axis, steps, source: SOURCE }
  }

  preview(command: NamedCommand | X): KitOutcome {
    const planned = this.plan(command)
    return planned.ok ? { ok: true, undoLabel: this.labelOf(command) } : planned
  }

  apply(command: NamedCommand | X): KitOutcome {
    const planned = this.plan(command)
    if (!planned.ok) return planned
    const step = this.stepOf(planned)
    const label = this.labelOf(command)
    if (step === null || !this.applyStep(step, { label, before: planned.focus, after: planned.focus })) return { ok: false, reason: REFUSE.notApplied }
    return { ok: true, undoLabel: label }
  }

  /** Where a change lands: the item a command joined into or made, or null. */
  landing(command: NamedCommand | X): number | null {
    const planned = this.plan(command)
    return planned.ok ? planned.focus : null
  }

  protected source(): string {
    return SOURCE
  }
}

// ── Participants and stimuli ────────────────────────────────────────────────

export type AxisKind = 'participant' | 'stimulus'

/**
 * Stimuli only, one undo step named for Undo with its reach: files
 * attached, replaced or removed (`media`, planned by `planMediaChanges`),
 * how the experiment placed the stimuli's media on the screen (`placement`) and
 * when its video starts on the cell clock (`start`, µs).
 */
export type AxisMediaCommand =
  | { kind: 'media'; changes: readonly MediaScreenChange[] }
  /** How the experiment showed the picture or video for everyone on each stimulus. */
  | { kind: 'placement'; stimuli: readonly number[]; placement: Placement }
  /** The screen some trials' gaze was measured on, or a mapped picture's real width, and the viewing distance (`planScreens`). */
  | { kind: 'screen'; change: ScreenChange }
  /** How some recordings' gaze coordinates count (`planCoordinates`). */
  | { kind: 'coordinates'; recordings: readonly number[]; coordinates: Coordinates | null }
  /** A screen's video start: the stimulus's for everyone (`participant` null), or one participant's own. */
  | { kind: 'start'; stimulus: number; participant: number | null; startUs: number }

/** Why a join is refused: recordings of the parts would overlap. */
export function overlapWords(axis: AxisKind, n: number): string {
  return axis === 'participant'
    ? `Both have recordings on ${plural(n, 'stimulus', 'stimuli')}.`
    : `${plural(n, 'participant', 'participants')} have recordings on both.`
}

/**
 * The Participants and Stimuli libraries: the data's two axes. Joining two
 * items gathers their rows at read time (the evidence never moves), so two
 * items join only when no counterpart has recordings on both.
 */
export class AxisLibraryData extends PartLibraryData<AxisMediaCommand> {
  readonly words: NamedWords
  readonly partColumn: string
  protected readonly key: LibraryKey
  protected readonly axis: AxisKind
  protected readonly coloured = false

  constructor(
    engine: DataEngine,
    bus: LibraryBus,
    readonly kind: AxisKind
  ) {
    super(engine, bus)
    this.axis = kind
    this.key = kind === 'participant' ? 'participants' : 'stimuli'
    this.words = kind === 'participant' ? { one: 'participant', many: 'participants' } : { one: 'stimulus', many: 'stimuli' }
    this.partColumn = kind === 'participant' ? 'Stimuli recorded' : 'Participants'
  }

  private saved(): StoredSelection<number>[] {
    return this.kind === 'participant' ? getParticipantsSelections(this.engine) : getStimuliSelections(this.engine)
  }

  selections(): KitSelection[] {
    const table = this.table()
    return table ? rowSelections(table, this.saved()) : []
  }

  protected selectionsStep(edit: SelectionEdit, table: PartTable): { ok: true; step: WorkspaceCommand } | { ok: false; reason: string } {
    const edited = editRowSelections(this.saved(), edit, table)
    if (!edited.ok) return edited
    return { ok: true, step: { type: 'updateSelections', axis: this.kind, selections: edited.list, source: SOURCE } }
  }

  /** How many of the other axis a part has recordings on (stimuli for a participant, participants for a stimulus). */
  recordedOn(part: number): number {
    const cells = this.engine.cells
    const evidence = this.engine.evidence
    if (!cells || !evidence) return 0
    // By row: the part's own recordings, whatever item it counts for.
    const seen = new Set<number>()
    const { rowStart } = evidence.segments
    for (const recording of evidence.recordings) {
      if (rowStart[recording.id + 1] <= rowStart[recording.id]) continue
      for (const section of recording.sections) {
        if (this.kind === 'participant' ? recording.participant === part : section.stimulus === part)
          seen.add(this.kind === 'participant' ? cells.stimulusOf(section.stimulus) : cells.participantOf(recording.participant))
      }
    }
    return seen.size
  }

  partValue(part: number): string {
    return count(this.recordedOn(part))
  }

  /**
   * Stimuli only: a joined stimulus shows its lead (lowest) row's picture or
   * video, and the others' own stay, unread, until made their own again.
   * Said once when they show different files ("Ad uses Ad's picture.
   * Ad_pilot's own picture comes back if you make it its own again.").
   */
  joinNote(ids: readonly number[], into: number): string | null {
    const table = this.table()
    const media = this.engine.metadata?.media
    if (this.kind !== 'stimulus' || !table || !media) return null
    const all = [into, ...ids.filter(id => id !== into)]
    // Lead ids: an item's id is its lowest row, so the joined one shows the lowest item's.
    const source = Math.min(...all)
    const fileOf = (item: number) => media.fileOf(media.mediumAt(item, SHARED))
    const kindOf = (item: number) => media.kindOfFile(fileOf(item)) ?? 'image'
    const name = (item: number) => table.itemName[item] ?? ''
    const shown = fileOf(source)
    const kept = all.filter(id => id !== source && fileOf(id) !== NONE && fileOf(id) !== shown)
    if (kept.length === 0) return null
    const uses = shown === NONE ? `${name(into)} has no picture or video.` : `${name(into)} uses ${name(source)}'s ${mediaWord([kindOf(source)])}.`
    const back =
      kept.length === 1
        ? `${name(kept[0])}'s own ${mediaWord([kindOf(kept[0])])} comes back if you make it its own again.`
        : `${andList(kept.map(name))} get their own ${mediaWord(kept.map(kindOf))} back if you make them their own again.`
    return `${uses} ${back}`
  }

  protected override joinRefusal(joins: readonly { ids: readonly number[]; into: number }[]): string | null {
    const cells = this.engine.cells
    if (!cells) return null
    for (const { ids, into } of joins) {
      const conflicts = detectJoinOverlap(cells, this.kind, into, ids)
      if (conflicts.length > 0) return overlapWords(this.kind, conflicts.length)
    }
    return null
  }

  protected planOwn(command: AxisMediaCommand, table: PartTable): Planned {
    const meta = this.engine.metadata
    const cells = this.engine.cells
    if (command.kind === 'screen' || command.kind === 'coordinates') {
      if (!meta || !cells) return { ok: false, reason: REFUSE.notApplied }
      const screens = command.kind === 'screen' ? planScreens(meta.media, cells, command.change) : null
      const coordinates = command.kind === 'coordinates' ? planCoordinates(meta.media, cells, command.recordings, command.coordinates) : null
      if (!screens && !coordinates) return { ok: false, reason: REFUSE.notApplied }
      const stimuli = command.kind === 'screen' ? new Set(command.change.trials.map(t => t[0])).size : 0
      return { ok: true, patch: null, recipes: [], follow: [surfacePut({ ...(screens ? { screens } : {}), ...(coordinates ? { coordinates } : {}) }, stimuli, SOURCE)], focus: null }
    }
    const stimuli = command.kind === 'media' ? command.changes.map(c => c.stimulus) : command.kind === 'placement' ? command.stimuli : [command.stimulus]
    if (this.kind !== 'stimulus' || !meta || stimuli.length === 0 || stimuli.some(s => !table.isItem(s))) return { ok: false, reason: REFUSE.notApplied }
    // One stimulus lands on it; several stay where the list is.
    const focus = stimuli.length === 1 ? stimuli[0] : null
    if (command.kind === 'media') {
      if (!cells) return { ok: false, reason: REFUSE.notApplied }
      return { ok: true, patch: null, recipes: [], follow: planMediaChanges(meta, cells, command.changes, SOURCE), focus }
    }
    if (command.kind === 'placement') {
      // Placement moves the lead rows' media, which must exist.
      const step = planPlacement(meta, command.stimuli, command.placement, SOURCE)
      return step ? { ok: true, patch: null, recipes: [], follow: [step], focus } : { ok: false, reason: REFUSE.notApplied }
    }
    // Only a video has a start: the screen's, for everyone or the participant's own.
    const medium = command.participant === null ? meta.media.mediumAt(command.stimulus, SHARED) : cells ? ownMedium(meta.media, cells, command.stimulus, command.participant) : NONE
    const steps = planStart(meta, medium, command.startUs, SOURCE)
    return steps.length > 0 ? { ok: true, patch: null, recipes: [], follow: steps, focus } : { ok: false, reason: REFUSE.notApplied }
  }

  /** "Attach pictures to 12 stimuli", "Replace video of Ad", "Remove picture from Ad", "Placement of Ad": read before the change. */
  protected labelOwn(command: AxisMediaCommand): string {
    const table = this.table()
    const reach = (ids: readonly number[]) => (ids.length === 1 && table ? (table.itemName[ids[0]] ?? '') : plural(ids.length, 'stimulus', 'stimuli'))
    if (command.kind === 'screen') {
      const stimuli = [...new Set(command.change.trials.map(t => t[0]))]
      return stimuli.length === 1 ? `Screen of ${reach(stimuli)}` : 'Screen'
    }
    if (command.kind === 'coordinates') return 'Gaze coordinates'
    if (command.kind === 'placement') return mediaLabel('place', '', reach(command.stimuli))
    if (command.kind === 'start') return mediaLabel('start', '', reach([command.stimulus]))
    const { changes } = command
    const stimuli = [...new Set(changes.map(c => c.stimulus))]
    // One participant's own screen reads "P14 on S3".
    const [person, ...others] = new Set(changes.map(c => ('participant' in c ? c.participant : null)))
    const whose = others.length === 0 && person !== undefined && person !== null && stimuli.length === 1 ? `${this.engine.metadata?.participants.itemName[person] ?? ''} on ${reach(stimuli)}` : reach(stimuli)
    const media = changes.flatMap(c => ('file' in c ? [c] : []))
    const aoiFiles = changes.filter(c => 'aois' in c).length
    const had = media.map(c => this.mediumOf(c)?.kind ?? null)
    if (aoiFiles === 0 && media.every(c => c.file === null)) return mediaLabel('remove', mediaWord(had.flatMap(k => (k ? [k] : []))), whose)
    const kinds = media.flatMap(c => (c.file ? [c.file.kind] : []))
    const word = [kinds.length > 0 ? mediaWord(kinds) : '', aoiFiles > 0 ? (aoiFiles === 1 ? 'AOI file' : 'AOI files') : ''].filter(w => w !== '').join(' and ')
    return mediaLabel(aoiFiles === 0 && had.every(k => k !== null) ? 'replace' : 'attach', word, whose)
  }

  /** The medium a change replaces: the stimulus's for everyone, or the participant's own (none while they have none). */
  private mediumOf(change: { stimulus: number; participant: number | null }) {
    if (change.participant === null) return stimulusMedium(this.engine, change.stimulus)
    const media = this.engine.metadata?.media
    const cells = this.engine.cells
    return media && cells ? media.shown(ownMedium(media, cells, change.stimulus, change.participant), NONE, null) : null
  }

  /** A removed file leaves no trace on the page: "Video removed." (read before the change, from the file it removes). */
  notice(command: NamedCommand | AxisMediaCommand): string | null {
    const [only] = command.kind === 'media' && command.changes.length === 1 ? command.changes : []
    if (!only || !('file' in only) || only.file !== null) return null
    const gone = this.mediumOf(only)?.kind
    return gone ? `${capital(mediaWord([gone]))} removed.` : null
  }

  /**
   * A file attached or removed: said only when it changes whether fixations
   * off the picture or video can be told apart on one of its stimuli (the
   * gate by the media they read once any recount lands).
   */
  afterWords(command: NamedCommand | AxisMediaCommand): () => string | null {
    if (command.kind !== 'media') return () => null
    const stimuli = command.changes.map(c => c.stimulus)
    const gate = () => stimuli.map(s => this.engine.hits?.outsideKnownOnMedia(s) ?? false)
    const before = gate()
    return () => {
      const after = gate()
      const noAoi = (this.engine.metadata?.noAoiTreatment ?? DEFAULT_NO_AOI_TREATMENT).displayedName
      const outside = OUTSIDE_TREATMENT.displayedName
      if (after.some((on, i) => on && !before[i])) return `Fixations off the picture or video now count as ${outside}, not ${noAoi}.`
      if (after.some((on, i) => !on && before[i])) return `${outside} counts as ${noAoi} again.`
      return null
    }
  }
}

// ── Coloured libraries ──────────────────────────────────────────────────────

/** The colour every part of an item is drawn in. */
export type ColourCommand = { kind: 'colour'; id: number; color: string }

const isColour = (command: { kind: string }): command is ColourCommand => command.kind === 'colour'

/** A library whose items have colours: the colour command and the palette. */
abstract class ColouredPartLibraryData<X extends { kind: string }> extends PartLibraryData<ColourCommand | X> {
  protected readonly coloured = true

  /** The palette in order, each colour with who else in the list uses it ("Saccade", "3 types"), or null. */
  swatches(self: number) {
    const table = this.table()
    const others = table ? Array.from(table.order, id => ({ id, name: table.itemName[id], color: table.itemColor[id] })).filter(i => i.id !== self) : []
    return paletteSwatches(others, this.words.many)
  }

  protected abstract planExtra(command: X, table: PartTable): Planned
  protected abstract labelExtra(command: X): string

  protected planOwn(command: ColourCommand | X, table: PartTable): Planned {
    return isColour(command) ? this.planColour(command, table) : this.planExtra(command, table)
  }

  private planColour(command: ColourCommand, table: PartTable): Planned {
    if (!table.isItem(command.id)) return { ok: false, reason: REFUSE.notApplied }
    if (table.itemColor[command.id].toLowerCase() === command.color.toLowerCase()) return { ok: false, reason: REFUSE.sameColour(table.itemName[command.id]) }
    return { ok: true, patch: colourPatch(table, command.id, command.color), recipes: [], follow: [], focus: command.id }
  }

  protected labelOwn(command: ColourCommand | X): string {
    return isColour(command) ? 'Colour' : this.labelExtra(command)
  }
}

// ── Events ──────────────────────────────────────────────────────────────────

/** A recording by its stimulus and participant items. */
export interface RecordingKey {
  stimulus: number
  participant: number
}

/** A recording an imported channel has occurrences on, and how many. */
export interface ChannelRecording extends RecordingKey {
  occurrences: number
}

/**
 * The Events library's own changes: interval channels derived from start
 * and end events on every stimulus, taking one away again, and deleting an
 * imported channel's occurrences on the recordings picked. A deletion is an
 * entry of the event store like an import (`events.put`): the imported
 * entries never change. On every recording it is on, the channel goes from
 * the list too.
 */
export type EventChannelCommand =
  | { kind: 'create-intervals'; drafts: readonly IntervalDraft[] }
  | { kind: 'delete-interval'; id: number; name: string }
  | { kind: 'delete-imported'; id: number; name: string; recordings: readonly RecordingKey[] }

/** A plot as the Events library reads it: its id and settings. */
export interface EventPlot {
  id: number
  settings: object
}

const stringField = (settings: object, key: string): string | null => {
  const value: unknown = Reflect.get(settings, key)
  return typeof value === 'string' ? value : null
}

/**
 * The event channels, study-wide: imported channel parts and the interval
 * parts this library derives. Saved selections and plots' time ranges hold
 * channel names, so a rename or join takes them along.
 */
/** Two occurrences of different channels this close are the same moment: a join counts it twice. */
export const COINCIDE_MS = 20

/**
 * Where channels about to join fire at the same moment: per stimulus and
 * participant, the times an occurrence of one channel falls within
 * `COINCIDE_MS` of one of another (its onset), and how many there are.
 */
export function coincidences(
  events: EventView,
  channels: readonly number[],
  stimuli: readonly number[],
  participants: readonly number[]
): { at: Map<string, Float64Array>; total: number; recordings: number } {
  const at = new Map<string, Float64Array>()
  let total = 0
  for (const s of stimuli) {
    for (const p of participants) {
      const marks: { t: number; c: number }[] = []
      for (const c of channels) {
        const buf = events.occurrences(s, c, p)
        for (let i = 0; i < buf.length; i += EVENT_STRIDE) marks.push({ t: buf[i], c })
      }
      if (marks.length < 2) continue
      marks.sort((a, b) => a.t - b.t)
      const hit: number[] = []
      for (let i = 1; i < marks.length; i++) if (marks[i].c !== marks[i - 1].c && marks[i].t - marks[i - 1].t <= COINCIDE_MS) hit.push(marks[i].t)
      if (hit.length === 0) continue
      at.set(`${s}:${p}`, Float64Array.from(hit))
      total += hit.length
    }
  }
  return { at, total, recordings: at.size }
}

export class EventLibraryData extends ColouredPartLibraryData<EventChannelCommand> {
  readonly words: NamedWords = { one: 'event', many: 'events' }
  readonly partColumn = 'Occurrences'
  protected readonly key: LibraryKey = 'channels'
  protected readonly axis = 'event'

  constructor(
    engine: DataEngine,
    bus: LibraryBus,
    private readonly plots: () => readonly EventPlot[] = () => []
  ) {
    super(engine, bus)
  }

  /** Whether a channel has durations (any occurrence lasting), else instants; null with no occurrence. */
  private kindOf(channel: number): 'instant' | 'duration' | null {
    const events = this.engine.events
    const meta = this.engine.metadata
    if (!events || !meta) return null
    let any = false
    for (const s of getStimuli(this.engine)) {
      for (const p of getParticipantOrderVector(this.engine)) {
        const buf = events.occurrences(s.id, channel, p)
        for (let i = 1; i < buf.length; i += EVENT_STRIDE) {
          if (buf[i] > 0) return 'duration'
          any = true
        }
      }
    }
    return any ? 'instant' : null
  }

  /** Instants and durations are different things: they never join. */
  protected override joinRefusal(joins: readonly { ids: readonly number[]; into: number }[]): string | null {
    for (const { ids, into } of joins) {
      const all = [into, ...ids]
      const kinds = all.map(id => this.kindOf(id))
      const instant = all.find((_, i) => kinds[i] === 'instant')
      const duration = all.find((_, i) => kinds[i] === 'duration')
      if (instant !== undefined && duration !== undefined) return `${this.nameOf(instant)} has instants and ${this.nameOf(duration)} has durations; they cannot join.`
    }
    return null
  }

  joinNote(ids: readonly number[], into: number): string | null {
    const events = this.engine.events
    if (!events || !this.engine.metadata) return null
    const found = coincidences(events, [into, ...ids], getStimuli(this.engine).map(s => s.id), getParticipantOrderVector(this.engine))
    if (found.total === 0) return null
    return `${plural(found.total, 'occurrence falls', 'occurrences fall')} within ${COINCIDE_MS} ms of one from another event, in ${plural(found.recordings, 'recording', 'recordings')}: joined, each such moment counts twice.`
  }

  private nameOf(id: number): string {
    return this.items().find(i => i.id === id)?.name ?? ''
  }

  selections(): KitSelection[] {
    const table = this.table()
    if (!table) return []
    const how = nameMembers(table)
    return getEventsSelections(this.engine).map(s => ({ id: s.id, name: s.name, rows: how.held(s.members), absent: absentNames(s.members, how.absent) }))
  }

  protected selectionsStep(edit: SelectionEdit, table: PartTable): { ok: true; step: WorkspaceCommand } | { ok: false; reason: string } {
    const how = nameMembers(table)
    const edited = editSelections(getEventsSelections(this.engine), edit, how.of, how.absent)
    if (!edited.ok) return edited
    return { ok: true, step: { type: 'updateSelections', axis: 'event', selections: edited.list, source: SOURCE } }
  }

  protected override follow(renamed: ReadonlyMap<string, string>): WorkspaceCommand[] {
    if (renamed.size === 0) return []
    const steps: WorkspaceCommand[] = []
    const stored = getEventsSelections(this.engine)
    const moved = stored.map(s => ({ ...s, members: [...new Set(s.members.map(n => renamed.get(nameKey(n)) ?? n))].sort() }))
    if (moved.some((s, i) => s.members.join('\x1f') !== [...stored[i].members].sort().join('\x1f'))) {
      steps.push({ type: 'updateSelections', axis: 'event', selections: moved, source: SOURCE })
    }
    // A plot whose time range starts or ends at a renamed channel follows it; a bound on an AOI of that name stays.
    const updates = this.plots().flatMap(plot => {
      const onEvent = (bound: 'Start' | 'End') =>
        Reflect.get(plot.settings, `timeline${bound}Shown`) === true ? undefined : renamed.get(nameKey(stringField(plot.settings, `timeline${bound}Event`) ?? ''))
      const start = onEvent('Start')
      const end = onEvent('End')
      if (start === undefined && end === undefined) return []
      return [{ itemId: plot.id, settings: { ...(start !== undefined ? { timelineStartEvent: start } : {}), ...(end !== undefined ? { timelineEndEvent: end } : {}) } }]
    })
    if (updates.length > 0) steps.push({ type: 'updateSettings', updates, source: SOURCE })
    const metrics = followMetricPicks(this.engine, 'event', renamed)
    if (metrics) steps.push(metrics)
    return steps
  }

  /** How many plots start or end their time range at this event (a bound on an AOI shown span of that name does not count). */
  plotsUsing(id: number): number {
    const table = this.table()
    if (!table) return 0
    const key = nameKey(table.itemName[id] ?? '')
    const names = (plot: EventPlot) =>
      (['Start', 'End'] as const).filter(bound => Reflect.get(plot.settings, `timeline${bound}Shown`) !== true).map(bound => nameKey(stringField(plot.settings, `timeline${bound}Event`) ?? ''))
    return this.plots().filter(plot => names(plot).includes(key)).length
  }

  partValue(part: number): string {
    void this.engine.eventVersion
    return count(this.engine.getEventReader().partOccurrenceCount(part))
  }

  /** Whether an item is made wholly of channels derived here (Create intervals), so it can be deleted at once. */
  isInterval(id: number): boolean {
    const table = this.table()
    if (!table || !table.isItem(id)) return false
    const parts = table.partsOf(id)
    return parts.length > 0 && parts.every(p => table.partKind[p] === CHANNEL_INTERVAL)
  }

  /** The imported parts of a channel item (not those Create intervals derived). */
  private importedParts(id: number): number[] {
    const table = this.table()
    return table && table.isItem(id) ? table.partsOf(id).filter(p => table.partKind[p] !== CHANNEL_INTERVAL) : []
  }

  /** Whether an item holds an imported channel, so its occurrences can be deleted. */
  isImported(id: number): boolean {
    return this.importedParts(id).length > 0
  }

  /** The recordings the item's imported channels have occurrences on, by stimulus then participant, in the libraries' order. */
  importedRecordings(id: number): ChannelRecording[] {
    void this.engine.eventVersion
    const meta = this.engine.metadata
    const parts = this.importedParts(id)
    if (!meta || parts.length === 0) return []
    const reader = this.engine.getEventReader()
    const counts = new Map<string, ChannelRecording>()
    for (let s = 0; s < Math.min(reader.stimuliCount, meta.stimuli.partIds); s++) {
      for (const part of parts) {
        const c = reader.channelOf(s, part)
        if (c < 0) continue
        for (let p = 0; p < Math.min(reader.participantCount, meta.participants.partIds); p++) {
          const n = reader.occurrences(s, c, p).length / EVENT_STRIDE
          if (n === 0) continue
          const key = { stimulus: meta.stimuli.partItem[s], participant: meta.participants.partItem[p] }
          const k = `${key.stimulus} ${key.participant}`
          const was = counts.get(k)
          if (was) was.occurrences += n
          else counts.set(k, { ...key, occurrences: n })
        }
      }
    }
    const stimulusAt = new Map(Array.from(meta.stimuli.order, (id, i) => [id, i]))
    const participantAt = new Map(Array.from(getParticipantOrderVector(this.engine), (id, i) => [id, i]))
    const at = (m: Map<number, number>, id: number) => m.get(id) ?? Number.MAX_SAFE_INTEGER
    return [...counts.values()].sort((a, b) => at(stimulusAt, a.stimulus) - at(stimulusAt, b.stimulus) || at(participantAt, a.participant) - at(participantAt, b.participant))
  }

  /**
   * Delete an imported channel on the recordings picked: one store entry
   * that empties its cells there (`EventStore.deletion`), so Undo drops it
   * and a later import counts again. Picked on every recording it is on,
   * its imported parts go from the channels too, and the item when it holds
   * nothing else. Interval channels made from it derive again.
   */
  private planDeletion(id: number, recordings: readonly RecordingKey[]): Planned {
    const meta = this.engine.metadata
    const table = this.table()
    const parts = this.importedParts(id)
    if (!meta || !table || parts.length === 0) return { ok: false, reason: REFUSE.notApplied }
    const key = (r: RecordingKey) => `${r.stimulus} ${r.participant}`
    const picked = new Set(recordings.map(key))
    const on = this.importedRecordings(id)
    const covered = on.filter(r => picked.has(key(r))).length
    if (on.length > 0 && covered === 0) return { ok: false, reason: 'Pick at least one recording.' }
    const store = this.engine.eventStore
    const cells = store.deletion(new Set(parts), (s, p) => picked.has(`${meta.stimuli.partItem[s]} ${meta.participants.partItem[p]}`))
    const everywhere = covered === on.length
    const alone = table.partsOf(id).length === parts.length
    const patch: PartPatch = everywhere
      ? {
          parts: parts.map(part => ({ id: part, rec: null })),
          ...(alone ? { items: [{ id, rec: null }], order: Uint32Array.from(Array.from(table.order).filter(item => item !== id)) } : {}),
        }
      : {}
    const step: WorkspaceCommand = { type: 'events.put', patch, add: cells ? [{ ...cells, id: store.nextId, covers: new Uint32Array(0) }] : [], drop: [], source: SOURCE }
    return { ok: true, patch: null, recipes: [], follow: [step], focus: everywhere && alone ? null : id }
  }

  protected planExtra(command: EventChannelCommand): Planned {
    if (command.kind === 'delete-imported') return this.planDeletion(command.id, command.recordings)
    const change = command.kind === 'create-intervals' ? planIntervalChannels(this.engine, command.drafts) : planIntervalRemoval(this.engine, command.id)
    if (!change.ok) return change
    return { ok: true, patch: change.patch, recipes: change.recipes, follow: [], focus: change.focus }
  }

  /** Renamed or joined channels carry the recipes that read them; a result made from itself is refused. */
  protected override recipesFor(renamed: ReadonlyMap<string, string>, table: PartTable, patch: PartPatch): { ok: true; recipes: RecipeEdit[] } | { ok: false; reason: string } {
    const now = this.engine.metadata?.intervalRecipes
    if (!now || now.size === 0) return { ok: true, recipes: [] }
    const recipes = renamedRecipes(now, renamed)
    const cycle = recipeCycle({ channels: table, recipes: now }, { channels: table.apply(patch), recipes: withRecipes(now, recipes) })
    return cycle === null ? { ok: true, recipes } : { ok: false, reason: cycle }
  }

  /**
   * What an interval channel is made from, one line per interval part:
   * "Video-0 to Video-1", a source no channel has now named with ", gone";
   * and what pairing skipped on the stimulus rows given (all when null).
   * Null when the item holds no interval part.
   */
  madeFrom(id: number, stimuli: readonly number[] | null): { lines: string[]; skipped: number } | null {
    void this.engine.eventVersion
    const meta = this.engine.metadata
    const table = this.table()
    if (!meta || !table) return null
    const made = recipesOfItem(table, meta.intervalRecipes, id)
    if (made.length === 0) return null
    const named = (name: string) => {
      const item = table.itemNamed(name)
      return item === NONE ? `${name}, gone` : table.itemName[item]
    }
    return {
      lines: made.map(({ recipe }) => `${named(recipe.start)} to ${named(recipe.end)}`),
      skipped: made.reduce((n, { part }) => n + this.engine.intervals.skipped(part, stimuli), 0),
    }
  }

  /** A channel that leaves the list says so; one deleted on some recordings stays in view. */
  notice(command: ColourCommand | EventChannelCommand | NamedCommand): string | null {
    if (command.kind === 'delete-interval') return `${command.name} deleted.`
    if (command.kind !== 'delete-imported') return null
    const on = this.importedRecordings(command.id)
    const picked = new Set(command.recordings.map(r => `${r.stimulus} ${r.participant}`))
    return on.every(r => picked.has(`${r.stimulus} ${r.participant}`)) ? `${command.name} deleted.` : null
  }

  protected labelExtra(command: EventChannelCommand): string {
    return command.kind === 'create-intervals' ? 'Pair start and end events' : `Delete ${command.name}`
  }
}

// ── Eye movements ───────────────────────────────────────────────────────────

/** Who classifies the study's eye movements: the setting to put (`classification.put`), null for the files. */
export type ClassificationCommand = { kind: 'classification'; classification: Classifier | null }

/**
 * The eye-movement types (fixation, saccade, blink, ...). Fixation is the
 * reserved baseline type (part 0, item 0): every AOI number counts
 * fixations, so it is never renamed, joined or joined into, and its name is
 * taken. Saved selections hold type rows; an item is in a selection when
 * any of its rows is. Its own command puts the study's classification
 * setting: who classifies the eye movements.
 */
export class EyeMovementLibraryData extends ColouredPartLibraryData<ClassificationCommand> {
  readonly words: NamedWords = { one: 'type', many: 'types' }
  readonly partColumn = 'Segments'
  protected readonly key: LibraryKey = 'categories'
  protected readonly axis = 'category'

  override lockedReason(item: NamedItem): string | null {
    return item.parts.some(p => p.id === FIXATION_CATEGORY_ID) ? `${item.name} is the reserved baseline type.` : null
  }

  /** Saved selections hold type rows and follow by themselves; metrics pick types by name. */
  protected override follow(renamed: ReadonlyMap<string, string>): WorkspaceCommand[] {
    const metrics = followMetricPicks(this.engine, 'category', renamed)
    return metrics ? [metrics] : []
  }

  selections(): KitSelection[] {
    const table = this.table()
    return table ? rowSelections(table, getCategoriesSelections(this.engine)) : []
  }

  protected selectionsStep(edit: SelectionEdit, table: PartTable): { ok: true; step: WorkspaceCommand } | { ok: false; reason: string } {
    const edited = editRowSelections(getCategoriesSelections(this.engine), edit, table)
    if (!edited.ok) return edited
    return { ok: true, step: { type: 'updateSelections', axis: 'category', selections: edited.list, source: SOURCE } }
  }

  partValue(part: number): string {
    const meta = this.engine.metadata
    const cells = this.engine.cells
    if (!meta || !cells) return count(0)
    const totals = eyeMovementTotalsFor(cells, meta.categories.partIds)
    let n = 0
    for (let p = 0; p < totals.participants; p++) n += typeShare(totals, [part], p).count
    return count(n)
  }

  /** The study's classification setting as it stands, or null for the files. */
  classification(): Classifier | null {
    return this.engine.metadata?.classification ?? null
  }

  /** Classifies the study with `compared` (null: the files' own) beside its setting, in the background (`DataEngine.compareClassification`). */
  compare(compared: Classifier | null, progress: (done: number, total: number) => void): Promise<RecordingComparison[] | null> {
    return this.engine.compareClassification(compared, progress)
  }

  /** A setting that changes nothing is refused, as is one no recording can take (`settingRefusal`, worded as the Classification page). */
  protected planExtra(command: ClassificationCommand): Planned {
    const now = this.classification()
    const next = command.classification
    if (sameRows(now, next)) return { ok: false, reason: 'Eye movements come from there already.' }
    const refusal = next && this.engine.evidence ? settingRefusal(next, this.engine.gazeSources) : null
    if (refusal) return { ok: false, reason: refusal }
    return { ok: true, patch: null, recipes: [], follow: [{ type: 'classification.put', classification: next, source: SOURCE }], focus: null }
  }

  protected labelExtra(command: ClassificationCommand): string {
    const next = command.classification
    const now = this.classification()
    if (now && next && now.method === next.method && now.version !== next.version && sameRows(now, { ...next, version: now.version })) return `Run ${CLASSIFIERS[next.method].name} again`
    return `Classification by ${classifierLabel(next)}`
  }
}
