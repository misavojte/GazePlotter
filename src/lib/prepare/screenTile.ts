import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { CellView } from '$lib/data/engine/cellView'
import { mediumOfCell, stimulusMedium } from '$lib/data/engine'
import { ownVideos } from '$lib/data/library/ownScreens'
import { count } from '$lib/data/library/format'
import { participantRecordings } from '$lib/data/library/participantSummary'
import { stimulusFixations, type Rect } from './aoiOutlines'
import type { ScreenPx } from '$lib/data/media/placement'

/**
 * One stimulus as the Stimuli tiles draw it (the overview, a running
 * Join): the screen in the eye tracker's coordinates with the picture or
 * video at its true place and size and, on a still picture, its
 * fixations; one line saying what it is; who was recorded on it and for
 * how long. Read from the engine, once per data change by its caller.
 */
export interface ScreenTile {
  id: number
  name: string
  /** The box's corner marks; null without a file stored (the box's note says so). */
  marks: MediaMarks | null
  /** The screen and the picture on it; for each person's own video, the first one alone; null when there is none (a dark box). */
  screen: { size: ScreenPx | null; region: Rect | null; picture: { file: number; kind: 'image' | 'video' } | null; dots: Float64Array | null } | null
  /** Written in the box. */
  note: string | undefined
  label: string | undefined
  /** The participants recorded on it, by item id, each once. */
  people: readonly number[]
  /** How long each of them saw it, ms: the shortest and the longest; null when nobody did. */
  seen: { from: number; to: number } | null
}

/**
 * A tile's corner marks: top left the stored file's size, in the Stimuli
 * library only, where a picture is attached and placed; bottom left what
 * moves, a video with its length or each person's own video with how many.
 */
export interface MediaMarks {
  /** "1920 × 1080"; "Mixed sizes" for own videos of different sizes; null: the corner stays empty. */
  size: string | null
  video: { own: boolean; text: string } | null
}

/** A picture's or video's marks with its size, `width` by `height`, a video `lengthUs` long (0: not known yet). */
export function mediaMarks(kind: 'image' | 'video', width: number, height: number, lengthUs: number): MediaMarks {
  return { ...videoMarks(kind, lengthUs), size: `${width} × ${height}` }
}

/** Only what moves: outside the Stimuli library a tile's size is noise. */
export function videoMarks(kind: 'image' | 'video', lengthUs: number): MediaMarks {
  return { size: null, video: kind === 'video' ? { own: false, text: lengthUs > 0 ? `${seconds(lengthUs / 1000)} s` : '' } : null }
}

/** The fixations drawn on a tile: enough to show where they fall. */
const THUMB_DOTS = 1500

/** Seconds as the tiles write them: one decimal under 10 s, whole above. */
export function seconds(ms: number): string {
  const s = ms / 1000
  return s < 10 ? String(Math.round(s * 10) / 10) : String(Math.round(s))
}

/** "4.2 to 12 s each", or "Not recorded". */
export function seenLine(seen: ScreenTile['seen']): string {
  if (!seen) return 'Not recorded'
  const a = seconds(seen.from)
  const b = seconds(seen.to)
  return a === b ? `${a} s each` : `${a} to ${b} s each`
}

/** The stimulus `id` as its tile shows it; `cells` null before the data has any. */
export function screenTile(engine: DataEngine, cells: CellView | null, id: number, name: string): ScreenTile {
  const people: number[] = []
  let from = Infinity
  let to = -Infinity
  if (cells) {
    for (const p of cells.participantItems) {
      const [rec] = participantRecordings(cells, p, [id])
      if (!rec) continue
      people.push(p)
      from = Math.min(from, rec.end - rec.start)
      to = Math.max(to, rec.end - rec.start)
    }
  }
  const seen = people.length > 0 ? { from, to } : null
  const own = ownVideos(engine, id)
  if (own) {
    const missing = own.missing > 0 ? `${count(own.missing)} of ${count(own.people)} videos missing` : `${count(own.people)} people, each their own video`
    // The size top left when every video has the same one; the first video stands for them all in the box.
    const sizes = new Set<string>()
    for (const p of people) {
      const v = mediumOfCell(engine, id, p)
      if (v && v.kind === 'video') sizes.add(`${v.width} × ${v.height}`)
    }
    const first = own.first === null ? null : mediumOfCell(engine, id, own.first)
    const shown = own.people - own.missing
    const marks: MediaMarks = { size: sizes.size === 1 ? [...sizes][0] : sizes.size > 1 ? 'Mixed sizes' : null, video: { own: true, text: own.missing > 0 ? `${count(shown)} of ${count(own.people)}` : count(own.people) } }
    const screen = first && first.kind !== null ? { size: null, region: { x: 0, y: 0, width: first.width, height: first.height }, picture: { file: first.file, kind: first.kind }, dots: null } : null
    return { id, name, marks, screen, note: screen ? undefined : 'No videos yet', label: `${name}, ${missing}`, people, seen }
  }
  const m = stimulusMedium(engine, id)
  const media = m && m.kind !== null ? m : null
  // The screen as its stage reads it: the size most of its recordings' screens have, where known.
  const size = cells ? cells.commonScreen(id) : null
  if (!media) return { id, name, marks: null, screen: { size, region: null, picture: null, dots: null }, note: 'Drop a picture here', label: undefined, people, seen }
  const still = media.kind === 'image'
  // Said to have no one place: the picture alone, without a screen it would claim to lie on.
  if (media.unplaced) {
    const screen = { size: null, region: { x: 0, y: 0, width: media.width, height: media.height }, picture: { file: media.file, kind: media.kind ?? 'image' }, dots: null }
    return { id, name, marks: mediaMarks(media.kind ?? 'image', media.width, media.height, media.lengthUs), screen, note: undefined, label: undefined, people, seen }
  }
  return {
    id,
    name,
    marks: mediaMarks(media.kind ?? 'image', media.width, media.height, media.lengthUs),
    screen: { size, region: media.region, picture: { file: media.file, kind: media.kind ?? 'image' }, dots: still && cells ? stimulusFixations(cells, id, THUMB_DOTS).points : null },
    note: undefined,
    label: undefined,
    people,
    seen,
  }
}
