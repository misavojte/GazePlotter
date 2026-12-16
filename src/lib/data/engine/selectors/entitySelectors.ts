import type { ScreenPx } from '$lib/data/media/placement'
import type { ColouredItemView, ItemView } from '$lib/data/types'
import { NONE, type PartTable } from '$lib/data/parts/table'
import { SHARED, type ShownMedium } from '$lib/data/media/table'
import type { DataEngine } from '../dataEngine.svelte'
import { mediumRange } from '$lib/data/aois/tracks'
import { SOURCE_ACCEPTED_UNSEEN } from '$lib/data/aois/outlines'

/**
 * The items of the named libraries as plots, metrics and exports read them:
 * in the library's order, each by its id. Participants, stimuli and
 * eye-movement types have lead ids (an item's id is its lowest row, see
 * `$lib/data/parts/library`), so any row an outside record holds (a plot's
 * stimulus, a selection member, a segment's type) resolves to its item.
 */

const requireMeta = (engine: DataEngine) => {
  const meta = engine.metadata
  if (!meta) throw new Error('Data engine metadata not available')
  return meta
}

/** The item a row counts for (itself when it is not a row of the table). */
export const itemOfRow = (table: PartTable, row: number): number =>
  row >= 0 && row < table.partIds && table.isItem(table.partItem[row]) ? table.partItem[row] : row

const viewOf = (table: PartTable, id: number): ItemView => ({ id, name: table.itemName[id] ?? '' })
const colouredOf = (table: PartTable, id: number): ColouredItemView => ({ id, name: table.itemName[id] ?? '', color: table.itemColor[id] ?? '' })

const itemOrThrow = (table: PartTable, row: number, what: string): number => {
  const id = itemOfRow(table, row)
  if (!table.isItem(id)) throw new Error(`${what} with this id does not exist`)
  return id
}

/** The participant ids in plot order. */
export const getParticipantOrderVector = (engine: DataEngine): number[] => Array.from(requireMeta(engine).participants.order)

/** The stimulus a row counts for. */
export const getStimulus = (engine: DataEngine, id: number): ItemView => {
  const table = requireMeta(engine).stimuli
  return viewOf(table, itemOrThrow(table, id, 'Stimulus'))
}

/** The participant a row counts for. */
export const getParticipant = (engine: DataEngine, id: number): ItemView => {
  const table = requireMeta(engine).participants
  return viewOf(table, itemOrThrow(table, id, 'Participant'))
}

/**
 * The stimulus item a held stimulus row counts for now. Plot settings hold
 * rows: a join or own moves the row's item, and every read that keys on the
 * item (its medium, its outlines, the picker, links between plots) resolves
 * here.
 */
export const stimulusItemOf = (engine: DataEngine, row: number): number => (engine.metadata ? itemOfRow(engine.metadata.stimuli, row) : row)

/** The participant item a held participant row counts for now. */
export const participantItemOf = (engine: DataEngine, row: number): number => (engine.metadata ? itemOfRow(engine.metadata.participants, row) : row)

/**
 * The shared medium of the stimulus a row counts for, with its mapping: the
 * one its page shows and edits (a joined stimulus's is its lead row's).
 * Null without one. Reactive through `mediaVersion`.
 */
export function stimulusMedium(engine: DataEngine, row: number): ShownMedium | null {
  void engine.mediaVersion
  const meta = engine.metadata
  if (!meta) return null
  const item = stimulusItemOf(engine, row)
  const { cells } = engine
  // Gaze mapped onto the picture is in its pixels already: nothing places it.
  const mapping = cells?.isMapped(item) ? NONE : meta.media.mappingAt(item, SHARED)
  return meta.media.shown(meta.media.mediumAt(item, SHARED), mapping, cells?.commonScreen(item) ?? null, cells?.isFramed(item))
}

/**
 * How many of `participants` read, on a stimulus, outlines copied onto their
 * video that nobody has looked at since (Copy to, or a shared video's outlines
 * moved to each participant's own). Those count as drawn; a plot says so.
 */
export function uncheckedCopies(engine: DataEngine, row: number, participants: readonly number[]): number {
  void engine.hitEpoch
  const meta = engine.metadata
  const cells = engine.cells
  if (!meta || !cells) return 0
  const item = stimulusItemOf(engine, row)
  const tracks = meta.aois.tracks
  const unchecked = new Map<number, boolean>()
  let n = 0
  for (const p of participants) {
    if (cells.recording(item, p) < 0) continue
    const m = cells.mediumOf(item, p)
    let has = unchecked.get(m)
    if (has === undefined) {
      const [t0, t1] = mediumRange(tracks, m)
      has = false
      for (let i = t0; i < t1 && !has; i++) has = tracks[i].outline.source.includes(SOURCE_ACCEPTED_UNSEEN)
      unchecked.set(m, has)
    }
    if (has) n++
  }
  return n
}

/** The medium the cell of a stimulus row and a participant row reads (`CellView.medium`), or null. */
export function mediumOfCell(engine: DataEngine, stimulus: number, participant: number): ShownMedium | null {
  void engine.mediaVersion
  const cells = engine.cells
  const media = engine.metadata?.media
  if (!cells || !media) return null
  return cells.shown(media, stimulus, participant)
}

/**
 * The one medium the cells of `participants` on a stimulus read (by default
 * every participant), with its mapping; a participant not recorded there
 * reads none and is passed over. Null when they read different media (each
 * participant's own video) or sit on screens of different sizes (a rule
 * places the picture apart on each), or count in different units, and a pooled plot then shows an empty
 * screen in gaze coordinates. With no such cell, the stimulus's own
 * ({@link stimulusMedium}).
 */
export function shownMedium(engine: DataEngine, row: number, participants?: readonly number[]): ShownMedium | null {
  void engine.mediaVersion
  const meta = engine.metadata
  const cells = engine.cells
  if (!meta || !cells) return stimulusMedium(engine, row)
  const item = stimulusItemOf(engine, row)
  let medium = -1
  let mapping = -1
  let screen = null as ScreenPx | null
  let framed = true
  for (const p of participants ?? meta.participants.order) {
    if (cells.recording(item, p) < 0) continue
    const m = cells.mediumOf(item, p)
    const g = cells.mappingOf(item, p)
    const at = cells.screenOf(item, p)
    const inPixels = cells.unframedOn(item, p) === null
    if (medium === -1) {
      medium = m
      mapping = g
      screen = at
      framed = inPixels
    } else if (m !== medium || g !== mapping || at?.width !== screen?.width || at?.height !== screen?.height || inPixels !== framed) return null
  }
  return medium === -1 ? stimulusMedium(engine, row) : meta.media.shown(medium, mapping, screen, framed)
}

export const getStimuli = (engine: DataEngine): ItemView[] => {
  const table = requireMeta(engine).stimuli
  return Array.from(table.order, id => viewOf(table, id))
}

export const getAllParticipants = (engine: DataEngine): ItemView[] => {
  const table = requireMeta(engine).participants
  return Array.from(table.order, id => viewOf(table, id))
}

/** Every eye-movement type in plot order. */
export const getAllCategories = (engine: DataEngine): ColouredItemView[] => {
  const meta = engine.metadata
  if (!meta) return []
  const table = meta.categories
  return Array.from(table.order, id => colouredOf(table, id))
}

/** The eye-movement type a segment's category (a part id) counts for. */
export const getCategory = (engine: DataEngine, category: number): ColouredItemView => {
  const table = requireMeta(engine).categories
  return colouredOf(table, itemOrThrow(table, category, 'Category'))
}
