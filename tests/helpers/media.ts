import { NONE } from '$lib/data/parts/table'
import { MediaTable, SHARED, type FrameSource, type MediaPatch } from '$lib/data/media/table'
import type { Rect } from '$lib/data/media/mediaAlignment'
import type { FrameRuns } from '$lib/data/media/frameRuns'

/**
 * One medium for a test table: a stimulus row's shared screen (or one
 * recording's own), its file if any, and where it sits in gaze coordinates.
 */
export interface TestMedium {
  stimulus: number
  /** The recording whose own screen it is; default shared. */
  recording?: number
  /** The file's kind; null for a medium without a file. Default a picture. */
  kind?: 'image' | 'video' | null
  name?: string
  width: number
  height: number
  /** Where it sits in gaze coordinates; default its own pixels at the origin. */
  region?: Rect
  startUs?: number
  /** A video's frame time; default 1/30 s, assumed. */
  frameUs?: number
  frameSource?: FrameSource
  /** The file's length, µs; NaN where unknown. */
  lengthUs?: number
  /** The file's frame runs; default none. */
  frames?: FrameRuns
}

/** A media table holding each medium, its file and mapping, ids in the order given. */
export function mediaTable(media: readonly TestMedium[]): MediaTable {
  return MediaTable.empty().apply(mediaPatch(media))
}

/** The patch that puts each medium, its file and mapping on an empty table (`engine.applyMedia` on a study without media). */
export function mediaPatch(media: readonly TestMedium[]): MediaPatch {
  const files: NonNullable<MediaPatch['files']>[number][] = []
  const rows: NonNullable<MediaPatch['media']>[number][] = []
  const mappings: NonNullable<MediaPatch['mappings']>[number][] = []
  for (const m of media) {
    const kind = m.kind === undefined ? 'image' : m.kind
    const recording = m.recording ?? SHARED
    let file = NONE
    if (kind !== null) {
      file = files.length
      const name = m.name ?? (kind === 'video' ? `s${m.stimulus}.mp4` : `s${m.stimulus}.png`)
      files.push({ id: file, row: { name, mime: kind === 'video' ? 'video/mp4' : 'image/png', lengthUs: m.lengthUs ?? Number.NaN, frames: m.frames ?? null } })
    }
    const video = kind === 'video' || m.frameSource !== undefined
    rows.push({
      id: rows.length,
      row: {
        stimulus: m.stimulus,
        recording,
        file,
        startUs: m.startUs ?? 0,
        width: m.width,
        height: m.height,
        frameUs: video ? (m.frameUs ?? 1_000_000 / 30) : Number.NaN,
        frameSource: video ? (m.frameSource ?? 'assumed') : null,
      },
    })
    if (m.region) mappings.push({ id: mappings.length, row: { stimulus: m.stimulus, recording, ...m.region, fit: 'custom' } })
  }
  return { files, media: rows, mappings }
}

/** The patch that takes medium `m`'s file away, the medium kept; the file row goes with it. */
export function removeFile(table: MediaTable, m: number): MediaPatch {
  const row = table.mediumRecord(m)
  if (!row) throw new Error(`no medium ${m}`)
  return { files: [{ id: row.file, row: null }], media: [{ id: m, row: { ...row, file: NONE } }] }
}

/** One shared screen per stimulus row 0 .. n - 1, without a file and of unknown size, medium id = row: where outlines are drawn without a picture's space. */
export function blankScreens(stimuli: number): MediaTable {
  return mediaTable(Array.from({ length: stimuli }, (_, stimulus) => ({ stimulus, kind: null, width: Number.NaN, height: Number.NaN })))
}
