import type { EngineMetadata } from '$lib/data/types'
import type { CellView } from '$lib/data/engine/cellView'
import { readAoiFile, type AoiFileRead } from '$lib/data/aois/aoiFiles'
import { mediaKindOf } from '$lib/data/media/stimulusMedia'
import { ownMedium } from '$lib/data/media/mediaChange'
import { SHARED } from '$lib/data/media/table'
import { mediumRange } from '$lib/data/aois/tracks'
import { NONE } from '$lib/data/parts/table'
import type { PartTable } from '$lib/data/parts/table'
import { countText } from '$lib/shared/format'
import { mediaWord } from '$lib/data/library/format'
import type { NeedsLook, ScreenFile, ScreenFileMatch, ScreenTarget, StudyNames } from '$lib/data/ingest/screenFiles'

/**
 * The words and facts around matching screen files on a loaded study: the
 * files read by kind, the study's names, and what Check files says of each
 * row. Pure over the engine's metadata and cells; the service asks and
 * applies.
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

const stimulusName = (meta: EngineMetadata, id: number) => meta.stimuli.itemName[id] ?? ''
const participantName = (meta: EngineMetadata, id: number) => meta.participants.itemName[id] ?? ''

/** A screen in a picker: "App, for everyone" or "P14 on App". */
export function targetLabel(meta: EngineMetadata, t: ScreenTarget): string {
  return t.participant === null ? `${stimulusName(meta, t.stimulus)}, for everyone` : `${participantName(meta, t.participant)} on ${stimulusName(meta, t.stimulus)}`
}

/** Why a row needs a look, in one sentence. */
export function whyText(meta: EngineMetadata, look: NeedsLook): string {
  switch (look.why) {
    case 'no-participant':
      return `No participant ${look.name.toUpperCase()} in this study.`
    case 'near':
      return `Not found. Did you mean ${participantName(meta, look.near.participant ?? NONE)}?`
    case 'not-recorded':
      return `${participantName(meta, look.target.participant ?? NONE)} has no recording on ${stimulusName(meta, look.target.stimulus)}.`
    case 'two-claims':
      return `${look.others.join(', ')} ${look.others.length === 1 ? 'claims' : 'claim'} the same screen.`
    case 'no-name':
      return 'Its name matches no participant.'
    case 'no-stimulus':
      return 'Its name matches no stimulus.'
    case 'not-played':
      return 'GazePlotter does not read this kind of video. Convert it to MP4 first.'
  }
}

/**
 * The files matched by name, one group per stimulus: its line ("App: 24
 * videos and 24 AOI files, one per participant."), what own files take
 * from the screen for everyone, and each file with where it goes
 * ("App_P14.mp4 to P14"), so a confident pairing is seen before it is
 * applied.
 */
export function matchedGroups(meta: EngineMetadata, matches: readonly ScreenFileMatch[]): { line: string; note: string | null; pairs: string[] }[] {
  const by = new Map<number, { own: Map<string, number>; shared: string[]; pairs: string[] }>()
  for (const m of matches) {
    if (!m.target) continue
    const entry = by.get(m.target.stimulus) ?? { own: new Map<string, number>(), shared: [], pairs: [] }
    const word = m.file.kind === 'aoi' ? 'AOI file' : m.file.kind
    if (m.target.participant === null) entry.shared.push(word === 'AOI file' ? 'an AOI file' : `a ${word}`)
    else entry.own.set(word, (entry.own.get(word) ?? 0) + 1)
    entry.pairs.push(`${m.file.name} to ${m.target.participant === null ? 'everyone' : participantName(meta, m.target.participant)}`)
    by.set(m.target.stimulus, entry)
  }
  return [...by].map(([stimulus, { own, shared, pairs }]) => {
    const parts: string[] = []
    if (shared.length > 0) parts.push(`${shared.join(' and ')} for everyone`)
    if (own.size > 0) parts.push(`${[...own].map(([word, n]) => countText(n, word)).join(' and ')}, one per participant`)
    return { line: `${stimulusName(meta, stimulus)}: ${parts.join(', ')}.`, note: own.size > 0 ? sharedGoes(meta, stimulus) : null, pairs }
  })
}

/** What a participant's own file takes from the screen for everyone: its file goes, its outlines are copied to each participant. Null without one. */
function sharedGoes(meta: EngineMetadata, stimulus: number): string | null {
  const shared = meta.media.mediumAt(stimulus, SHARED)
  if (shared === NONE) return null
  const kind = meta.media.shown(shared, NONE)?.kind ?? null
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
