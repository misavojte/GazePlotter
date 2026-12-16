import type { EngineMetadata } from '$lib/data/types'
import type { CellView } from '$lib/data/engine/cellView'
import { readAoiFile, type AoiFileRead } from '$lib/data/aois/aoiFiles'
import { mediaKindOf } from '$lib/data/media/stimulusMedia'
import { ownMedium } from '$lib/data/media/mediaChange'
import { SHARED } from '$lib/data/media/table'
import { mediumRange } from '$lib/data/aois/tracks'
import { NONE } from '$lib/data/parts/table'
import type { PartTable } from '$lib/data/parts/table'
import { mediaWord } from '$lib/data/library/format'
import { matchScreenFiles, type NeedsLook, type ScreenFile, type ScreenFileMatch, type ScreenTarget, type StudyNames } from '$lib/data/ingest/screenFiles'

/**
 * The words and facts around matching screen files on a loaded study: the
 * files read by kind, the study's names, the plan the Stimuli library's
 * Attach task shows, and what it says of each file. Pure over the
 * engine's metadata and cells; the service reads the files and applies.
 */

/** A screen file read: a picture or video by kind, or an AOI file read whole. */
export interface ReadScreenFile extends ScreenFile {
  blob: File
  aois: AoiFileRead | null
}

/** Pictures and videos by their kind; any other file read as an AOI file, `unreadable` naming those that are none. */
export async function readScreenFiles(files: readonly File[]): Promise<{ read: ReadScreenFile[]; unreadable: string[] }> {
  const read: ReadScreenFile[] = []
  const unreadable: string[] = []
  for (const file of files) {
    const kind = mediaKindOf(file)
    if (kind !== null) {
      read.push({ name: file.name, kind: kind === 'image' ? 'picture' : 'video', own: null, blob: file, aois: null })
      continue
    }
    let aois: AoiFileRead | null = null
    try {
      aois = readAoiFile(await file.text())
    } catch {
      aois = null
    }
    if (aois) read.push({ name: file.name, kind: 'aoi', own: aois.own, blob: file, aois })
    else unreadable.push(file.name)
  }
  return { read, unreadable }
}

/** Every name an item goes by: its displayed name and the names in the files it is made from. */
function namesOf(table: PartTable, id: number): string[] {
  return [table.itemName[id] ?? '', ...table.partsOf(id).map(row => table.partName[row])].filter(n => n !== '')
}

/** The study's stimuli and participants with their names, and who was recorded where. */
export function studyNames(meta: EngineMetadata, cells: CellView): StudyNames {
  return {
    stimuli: Array.from(meta.stimuli.order, id => ({ id, names: namesOf(meta.stimuli, id) })),
    participants: Array.from(meta.participants.order, id => ({ id, names: namesOf(meta.participants, id) })),
    recorded: (stimulus, participant) => cells.recording(stimulus, participant) >= 0,
  }
}

/**
 * Screen files read and matched by name for the loaded study: each file
 * read (a picture, a video or an AOI file) with its match, in the same
 * order, and the names of the files that are none of those.
 */
export interface ScreenFilePlan {
  read: readonly ReadScreenFile[]
  matches: readonly ScreenFileMatch[]
  unreadable: readonly string[]
  /** The stimulus every file is for (dropped on its tile, added on its page); null: each where its name says. */
  only: number | null
}

/** Matches the files read to the study's screens; with `only`, every file is for that stimulus. */
export function planScreenFiles(meta: EngineMetadata, cells: CellView, read: readonly ReadScreenFile[], unreadable: readonly string[], only: number | null): ScreenFilePlan {
  return { read, matches: matchScreenFiles(read, studyNames(meta, cells), only), unreadable, only }
}

/**
 * Where each file read goes as the answers stand (null: left out): its
 * match, a close name's participant when `near` is ticked, or the screen
 * picked for a file that needs a look (`picks`, by file, an index into its
 * options).
 */
export function answeredTargets(plan: ScreenFilePlan, picks: ReadonlyMap<number, number>, near: boolean): (ScreenTarget | null)[] {
  return plan.matches.map((m, i) => {
    if (m.target) return m.target
    if (m.look?.why === 'near') return near ? m.look.near : null
    const pick = picks.get(i)
    return pick === undefined ? null : (m.options[pick] ?? null)
  })
}

/**
 * Whether a plan goes on without a look: every file read and matched, none
 * to a participant's own screen (a wrong pairing there is the one error no
 * later check catches), and no AOI file landing where outlines of its AOIs
 * already are.
 */
export function plainPlan(meta: EngineMetadata, cells: CellView, plan: ScreenFilePlan): boolean {
  return plan.unreadable.length === 0 && plan.matches.every(m => m.target !== null && m.target.participant === null) && outlinedBy(meta, cells, plan, plan.matches.map(m => m.target)) === 0
}

/** How many screens the plan's AOI files land on (at `targets`) that already have outlines of an AOI the file names. */
export function outlinedBy(meta: EngineMetadata, cells: CellView, plan: ScreenFilePlan, targets: readonly (ScreenTarget | null)[]): number {
  return screensWithOutlines(
    meta,
    cells,
    plan.read.flatMap((r, i) => {
      const target = targets[i]
      return target && r.aois ? [{ target, aois: r.aois }] : []
    })
  )
}

const stimulusName = (meta: EngineMetadata, id: number) => meta.stimuli.itemName[id] ?? ''
const participantName = (meta: EngineMetadata, id: number) => meta.participants.itemName[id] ?? ''

/** A screen in a picker: "App, for everyone" or "P14 on App". */
export function targetLabel(meta: EngineMetadata, t: ScreenTarget): string {
  return t.participant === null ? `${stimulusName(meta, t.stimulus)}, for everyone` : `${participantName(meta, t.participant)} on ${stimulusName(meta, t.stimulus)}`
}

/** Why a file goes nowhere yet, in the words of its row in the Attach table. */
export function whyText(meta: EngineMetadata, look: NeedsLook): string {
  switch (look.why) {
    case 'no-participant':
      return `No participant ${look.name.toUpperCase()} in this study`
    case 'near':
      return `Close to ${participantName(meta, look.near.participant ?? NONE)}`
    case 'not-recorded':
      return `${participantName(meta, look.target.participant ?? NONE)} has no recording on ${stimulusName(meta, look.target.stimulus)}`
    case 'two-claims':
      return `Goes to the same screen as ${look.others.join(', ')}`
    case 'no-name':
      return 'Its name matches no participant'
    case 'no-stimulus':
      return 'No stimulus has this name'
    case 'not-played':
      return 'A video GazePlotter does not read; convert it to MP4'
  }
}

/** What a participant's own file takes from the screen for everyone: its file goes, its outlines are copied to each participant. Null without one. */
export function sharedGoes(meta: EngineMetadata, stimulus: number): string | null {
  const shared = meta.media.mediumAt(stimulus, SHARED)
  if (shared === NONE) return null
  const kind = meta.media.shown(shared, NONE, null)?.kind ?? null
  const [from, to] = mediumRange(meta.aois.tracks, shared)
  const copied = to > from ? `${kind ? 'Its' : 'The'} outlines are copied to each participant, not checked.` : ''
  return [kind ? `The ${mediaWord([kind])} for everyone is removed.` : '', copied].filter(t => t !== '').join(' ') || null
}

/** How many screens the matched AOI files land on that already have outlines of an AOI the file names. */
export function screensWithOutlines(meta: EngineMetadata, cells: CellView, aoiFiles: readonly { target: ScreenTarget; aois: AoiFileRead }[]): number {
  let n = 0
  for (const { target, aois } of aoiFiles) {
    const m = target.participant === null ? meta.media.mediumAt(target.stimulus, SHARED) : ownMedium(meta.media, cells, target.stimulus, target.participant)
    if (m === NONE) continue
    const [from, to] = mediumRange(meta.aois.tracks, m)
    const named = new Set(aois.outlines.map(o => meta.aois.parts.itemNamed(o.name)).filter(id => id !== NONE))
    for (let i = from; i < to; i++) {
      if (named.has(meta.aois.parts.partItem[meta.aois.tracks[i].part])) {
        n++
        break
      }
    }
  }
  return n
}
