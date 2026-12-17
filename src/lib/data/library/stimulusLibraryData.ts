import { getStimuliSelections, stimulusMedium } from '$lib/data/engine'
import { DEFAULT_NO_AOI_TREATMENT, OUTSIDE_TREATMENT, type StoredSelection } from '$lib/data/types'
import type { Placement } from '$lib/data/media/placement'
import { NONE, type PartTable } from '$lib/data/parts/table'
import { andList, mediaWord, plural } from '$lib/data/library/format'
import { REFUSE, capital } from '$lib/data/library/words'
import { mediaLabel, ownMedium, planMediaChanges, planPlacement, planStart, type ScreenChange as MediaScreenChange } from '$lib/data/media/mediaChange'
import { planCoordinates, planScreens, surfacePut, type ScreenChange } from '$lib/data/media/screenChange'
import type { Coordinates } from '$lib/data/media/screens'
import { SHARED } from '$lib/data/media/table'
import type { NamedCommand, NamedWords } from '$lib/data/library/namedItems'
import { AxisLibraryData } from '$lib/data/library/axisLibraryData'
import { SOURCE, type Planned } from '$lib/data/library/partLibraryData'

/**
 * The Stimuli library's own changes, each one undo step named for Undo with its reach: files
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

/** The Stimuli library: the stimuli, and the pictures, videos and screens they were shown with. */
export class StimulusLibraryData extends AxisLibraryData<AxisMediaCommand> {
  readonly words: NamedWords = { one: 'stimulus', many: 'stimuli' }
  readonly partColumn = 'Participants'
  protected readonly key = 'stimuli'
  protected readonly axis = 'stimulus'

  protected saved(): StoredSelection<number>[] {
    return getStimuliSelections(this.engine)
  }

  /**
   * A joined stimulus shows its lead (lowest) row's picture or
   * video, and the others' own stay, unread, until made their own again.
   * Said once when they show different files ("Ad uses Ad's picture.
   * Ad_pilot's own picture comes back if you make it its own again.").
   */
  joinNote(ids: readonly number[], into: number): string | null {
    const table = this.table()
    const media = this.engine.metadata?.media
    if (!table || !media) return null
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
    if (!meta || stimuli.length === 0 || stimuli.some(s => !table.isItem(s))) return { ok: false, reason: REFUSE.notApplied }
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
