import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { ownMedium } from '$lib/data/media/mediaChange'
import { NONE } from '$lib/data/parts/table'
import { participantRecordings } from './participantSummary'

/**
 * A stimulus that shows each participant's own video, as its page lists it:
 * one lane per participant recorded on it, those with a problem first.
 */

/** One participant's screen on a stimulus: their recording, the video over it, and what is wrong. */
export interface ScreenLane {
  participant: number
  name: string
  /** The recording, ms on its clock. */
  start: number
  end: number
  /** The video over the recording, ms on its clock: from its first frame to its end, null where its length is unknown. */
  video: { start: number; end: number | null } | null
  /** The video's file name, null without one. */
  file: string | null
  /** No video; or a video named whose bytes this study does not hold. */
  problem: 'no-video' | 'not-found' | null
  /** On an AOI's lanes: when the AOI is shown on this video, ms pairs on the recording's clock; null on a stimulus's lanes. */
  shown: number[] | null
  /** On an AOI's lanes: its outlines on this video. */
  outlines: number
  /** On an AOI's lanes: it has keys copied here and not looked at. */
  unchecked: boolean
}

/** Whether a stimulus shows each participant's own video: any participant recorded on it has a screen of their own. */
export function showsOwnScreens(engine: DataEngine, stimulus: number): boolean {
  void engine.mediaVersion
  const meta = engine.metadata
  const cells = engine.cells
  if (!meta || !cells) return false
  for (const p of meta.participants.order) if (cells.recording(stimulus, p) >= 0 && ownMedium(meta.media, cells, stimulus, p) !== NONE) return true
  return false
}

/** The lanes of a stimulus's own screens: problems first, then in participant order. Empty where it shows none. */
export function screenLanes(engine: DataEngine, stimulus: number): ScreenLane[] {
  void engine.mediaVersion
  void engine.files.version
  const meta = engine.metadata
  const cells = engine.cells
  if (!meta || !cells || !showsOwnScreens(engine, stimulus)) return []
  const media = meta.media
  const lanes: ScreenLane[] = []
  for (const p of meta.participants.order) {
    const [rec] = participantRecordings(cells, p, [stimulus])
    if (!rec || cells.recording(stimulus, p) < 0) continue
    const m = ownMedium(media, cells, stimulus, p)
    const row = m === NONE ? null : media.mediumRecord(m)
    const fileRow = row && row.file !== NONE ? media.fileRecord(row.file) : null
    const startMs = row ? row.startUs / 1000 : 0
    const lengthMs = fileRow && Number.isFinite(fileRow.lengthUs) ? fileRow.lengthUs / 1000 : null
    const problem = !row || !fileRow ? 'no-video' : engine.files.getBlob(row.file) === null ? 'not-found' : null
    lanes.push({
      participant: p,
      name: meta.participants.itemName[p] ?? '',
      start: rec.start,
      end: rec.end,
      video: fileRow ? { start: startMs, end: lengthMs === null ? null : startMs + lengthMs } : null,
      file: fileRow?.name ?? null,
      problem,
      shown: null,
      outlines: 0,
      unchecked: false,
    })
  }
  return [...lanes.filter(l => l.problem !== null), ...lanes.filter(l => l.problem === null)]
}

/**
 * A stimulus's own videos as its tile counts them: everyone recorded on it,
 * how many have no video to show, and the first participant (in plot order)
 * who has one. Null on a stimulus that shows no own videos.
 */
export function ownVideos(engine: DataEngine, stimulus: number): { people: number; missing: number; first: number | null } | null {
  const lanes = screenLanes(engine, stimulus)
  if (lanes.length === 0) return null
  const shown = lanes.filter(l => l.problem === null)
  return { people: lanes.length, missing: lanes.length - shown.length, first: shown[0]?.participant ?? null }
}
