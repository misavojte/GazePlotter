import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { CellView } from '$lib/data/engine/cellView'
import { stimulusMedium } from '$lib/data/engine'
import { ownVideos } from '$lib/data/library/ownScreens'
import { count } from '$lib/data/library/format'
import { participantRecordings } from '$lib/data/library/participantSummary'
import { stimulusFixations, type Rect } from './aoiOutlines'
import { stimulusScreen, type ScreenSize } from './stage'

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
  /** The corner chip: a video's length or a picture's size; null without one stored (the box's note says so). */
  chip: MediaChip | null
  /** The screen and the picture on it; null for each person's own video (a dark box). */
  screen: { size: ScreenSize | null; region: Rect | null; picture: { file: number; kind: 'image' | 'video' } | null; dots: Float64Array | null } | null
  /** Written in the box. */
  note: string | undefined
  label: string | undefined
  /** The participants recorded on it, by item id, each once. */
  people: readonly number[]
  /** How long each of them saw it, ms: the shortest and the longest; null when nobody did. */
  seen: { from: number; to: number } | null
}

/** A tile's corner chip: a play mark and its length for a video, the size for a picture. */
export interface MediaChip {
  video: boolean
  text: string
}

/** The chip of a picture or video `width` by `height`, a video `lengthUs` long (0: not known yet). */
export function mediaChip(kind: 'image' | 'video', width: number, height: number, lengthUs: number): MediaChip {
  if (kind === 'video') return { video: true, text: lengthUs > 0 ? `${seconds(lengthUs / 1000)} s` : '' }
  return { video: false, text: `${width} × ${height}` }
}

/** The fixations drawn on a tile: enough to show where they fall. */
const THUMB_DOTS = 1500

/** Seconds as the tiles write them: one decimal under 10 s, whole above. */
export function seconds(ms: number): string {
  const s = ms / 1000
  return s < 10 ? String(Math.round(s * 10) / 10) : String(Math.round(s))
}

/** "Seen for 4.2 to 12 s", or "Not recorded". */
export function seenLine(seen: ScreenTile['seen']): string {
  if (!seen) return 'Not recorded'
  const a = seconds(seen.from)
  const b = seconds(seen.to)
  return a === b ? `Seen for ${a} s` : `Seen for ${a} to ${b} s`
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
    return { id, name, chip: null, screen: null, note: own.missing > 0 ? `Own videos, ${count(own.missing)} missing` : "Each person's own video", label: `${name}, ${missing}`, people, seen }
  }
  const m = stimulusMedium(engine, id)
  const media = m && m.kind !== null ? m : null
  // The screen as its stage reads it: from the recordings, else from the same evenly thinned fixations.
  const size = cells ? stimulusScreen(engine, id, stimulusFixations(cells, id).points) : null
  if (!media) return { id, name, chip: null, screen: { size, region: null, picture: null, dots: null }, note: 'Drop a picture here', label: undefined, people, seen }
  const still = media.kind === 'image'
  return {
    id,
    name,
    chip: mediaChip(media.kind ?? 'image', media.width, media.height, media.lengthUs),
    screen: { size, region: media.region, picture: { file: media.file, kind: media.kind ?? 'image' }, dots: still && cells ? stimulusFixations(cells, id, THUMB_DOTS).points : null },
    note: media.region ? undefined : 'Not placed on the screen',
    label: undefined,
    people,
    seen,
  }
}
