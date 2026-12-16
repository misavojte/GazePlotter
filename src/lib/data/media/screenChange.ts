import type { MediaPutCommand } from '$lib/workspace/commands/types'
import type { CellView } from '../engine/cellView'
import { NONE } from '../parts/table'
import { COORDINATES_OF, EVERY, typedRows, type Coordinates, type CoordinatesRecord, type ScreenRecord } from './screens'
import { SHARED, type MediaPatch, type MediaTable } from './table'

/**
 * The one planner of what is typed about screens (`screens.ts`): a screen
 * for some trials, and how gaze coordinates count for some recordings.
 *
 * A change names trials; which rows hold it is decided here, the fewest
 * that say it: a screen every recording shares is one row for the study, a
 * stimulus everyone saw on another screen one row for the stimulus, and only
 * what is left takes a row per recording. So the same facts are the same
 * rows whatever order they were typed in, and a study reads as it is.
 */

/** A screen as typed, without where it holds: NaN where not typed. */
export type ScreenValues = Omit<ScreenRecord, 'stimulus' | 'recording'>

export const NO_SCREEN: ScreenValues = { widthPx: Number.NaN, heightPx: Number.NaN, widthMm: Number.NaN, heightMm: Number.NaN, distanceMm: Number.NaN }

const VALUES = ['widthPx', 'heightPx', 'widthMm', 'heightMm', 'distanceMm'] as const
const keyOf = (v: ScreenValues | null): string => (v ? VALUES.map(k => v[k]).join(' ') : '')
/** The values alone. */
const bare = (v: ScreenValues | null): ScreenValues | null => v && { widthPx: v.widthPx, heightPx: v.heightPx, widthMm: v.widthMm, heightMm: v.heightMm, distanceMm: v.distanceMm }
/** The values alone, or null where nothing is typed. */
const valuesOf = (v: ScreenValues | null): ScreenValues | null => (v && VALUES.some(k => Number.isFinite(v[k])) ? bare(v) : null)

/** A trial: a stimulus item and a participant item. */
export type Trial = readonly [stimulus: number, participant: number]

/**
 * A screen for some trials:
 * - `here`: on the screen they are on now, or their recordings' if that is where they are: only the values given change, each trial keeps its others, and NaN takes one away;
 * - `another`: they were on another screen than their recordings' (in place of what the tracker recorded);
 * - `unknown`: on no screen of a known size, as gaze over the video of worn glasses, or nobody knows (`values` are not read);
 * - `own`: on their recordings' screen after all (`values` are not read).
 * A value left out is not typed, but under `here`. Null values take away what was typed.
 */
export interface ScreenChange {
  trials: readonly Trial[]
  values: Partial<ScreenValues> | null
  as: 'here' | 'another' | 'unknown' | 'own'
}

/** The most common of some values, and whether it is the only one; null without any. */
function commonest(values: readonly ScreenValues[]): ScreenValues | null {
  const seen = new Map<string, { value: ScreenValues; n: number }>()
  for (const value of values) {
    const entry = seen.get(keyOf(value))
    if (entry) entry.n++
    else seen.set(keyOf(value), { value, n: 1 })
  }
  return [...seen.values()].reduce<{ value: ScreenValues; n: number } | null>((best, e) => (best && best.n >= e.n ? best : e), null)?.value ?? null
}

/** The screen rows after `change`, as a patch of the media table; null when nothing changes. */
export function planScreens(media: MediaTable, cells: CellView, change: ScreenChange): MediaPatch['screens'] | null {
  const next = valuesOf(change.values && { ...NO_SCREEN, ...change.values })
  // What every trial reads now, by level: its stimulus's screen, and its recording's.
  interface Held {
    row: number
    recording: number
    picture: boolean
    stated: ScreenValues | null
  }
  const held: Held[] = []
  const base = new Map<number, ScreenValues | null>()
  const at = new Map<string, Held>()
  for (let s = 0; s < cells.stimuliCount; s++) {
    if (cells.stimulusOf(s) !== s) continue
    for (const p of cells.participantItems) {
      const recording = cells.recording(s, p)
      if (recording < 0) continue
      const row = cells.sourceStimulus(s, p)
      const rows = typedRows(media, row, recording)
      const picture = cells.surface(s, p)?.kind === 'picture'
      const entry = { row, recording, picture, stated: bare(rows.stated) }
      held.push(entry)
      at.set(`${s} ${p}`, entry)
      if (!picture) base.set(recording, valuesOf(rows.base))
    }
  }

  for (const [s, p] of change.trials) {
    const entry = at.get(`${cells.stimulusOf(s)} ${cells.participantOf(p)}`)
    if (!entry) continue
    if (change.as === 'own') {
      entry.stated = null
      continue
    }
    if (change.as === 'unknown') {
      entry.stated = NO_SCREEN
      continue
    }
    const stated = entry.picture || change.as === 'another' || entry.stated !== null
    const was = stated ? entry.stated : (base.get(entry.recording) ?? null)
    const now = change.as === 'here' && change.values ? valuesOf({ ...NO_SCREEN, ...was, ...change.values }) : next
    if (stated) entry.stated = now
    else base.set(entry.recording, now)
  }

  // A recording whose every trial has a screen of its own rests on none: it holds no row back, and keeps only one typed for it.
  const resting = new Set(held.filter(h => !h.picture && h.stated === null).map(h => h.recording))
  for (const r of base.keys()) if (!resting.has(r)) base.set(r, valuesOf(media.screenRecord(media.screenAt(EVERY, r))))

  // The fewest rows that say it.
  const rows = new Map<string, ScreenRecord | null>()
  const put = (stimulus: number, recording: number, values: ScreenValues | null) => rows.set(`${stimulus} ${recording}`, values && { stimulus, recording, ...values })
  const typed = [...base].filter(([r, v]) => resting.has(r) && (v !== null || !cells.trackers[r].display || cells.trackers[r].eyeMm === null))
  const study =
    resting.size === 0 ? valuesOf(media.screenRecord(media.screenAt(EVERY, SHARED)))
    : typed.every(([, v]) => v !== null) ? commonest(typed.flatMap(([, v]) => (v ? [v] : [])))
    : null
  put(EVERY, SHARED, study)
  for (const [r, v] of base) put(EVERY, r, keyOf(v) === keyOf(study) ? null : v)
  for (const s of new Set(held.map(h => h.row))) {
    const here = held.filter(h => h.row === s)
    // Everyone's at once only where all were on a screen, or all on the picture: a size is read otherwise on each.
    const all = here.every(h => h.stated !== null && h.picture === here[0].picture) ? commonest(here.flatMap(h => (h.stated ? [h.stated] : []))) : null
    put(s, SHARED, all)
    for (const h of here) put(s, h.recording, keyOf(h.stated) === keyOf(all) ? null : h.stated)
  }
  return screenRows(media, [...rows].map(([key, row]) => ({ key: key.split(' ').map(Number) as [number, number], row })))
}

/** Rows put at exactly these keys (a stimulus row or EVERY, a recording or SHARED), null taking one away, as a patch; null when nothing changes. */
export function screenRows(media: MediaTable, puts: readonly { key: readonly [number, number]; row: ScreenRecord | null }[]): MediaPatch['screens'] | null {
  const out: { id: number; row: ScreenRecord | null }[] = []
  let id = media.screenIds
  for (const { key, row } of puts) {
    const was = media.screenAt(...key)
    if (keyOf(media.screenRecord(was)) === keyOf(row)) continue
    out.push({ id: was === NONE ? id++ : was, row })
  }
  return out.length > 0 ? out : null
}

/** Recordings whose file does not state how gaze coordinates count. */
export const undescribed = (cells: CellView): number[] => cells.readings.flatMap((reading, r) => (reading.from !== 'file' ? [r] : []))

/** Whether a recording's gaze values allow a choice; every choice where it has no position to tell from. */
export function allowsCoordinates(cells: CellView, recording: number, coordinates: Coordinates): boolean {
  const units = cells.units[recording]
  return units === null || COORDINATES_OF[units].includes(coordinates)
}

/** How gaze coordinates count for some recordings (null: not said), as a patch: one row where every recording that needs it agrees, else a row each. Null when nothing changes. */
export function planCoordinates(media: MediaTable, cells: CellView, recordings: readonly number[], coordinates: Coordinates | null): MediaPatch['coordinates'] | null {
  const open = undescribed(cells)
  const want = new Map(open.map(r => [r, recordings.includes(r) ? coordinates : media.coordinatesOf(r)]))
  const all = new Set(want.values())
  const study = all.size === 1 ? ([...all][0] ?? null) : null
  const out: { id: number; row: CoordinatesRecord | null }[] = []
  let id = media.coordinatesIds
  const put = (recording: number, value: Coordinates | null) => {
    const was = media.coordinatesAt(recording)
    if ((media.coordinatesRecord(was)?.coordinates ?? null) === value) return
    out.push({ id: was === NONE ? id++ : was, row: value && { recording, coordinates: value } })
  }
  put(SHARED, study)
  for (const [r, value] of want) put(r, value === study ? null : value)
  return out.length > 0 ? out : null
}

/** A change of screens or coordinates as one undo step. */
export const surfacePut = (patch: Pick<MediaPatch, 'screens' | 'coordinates'>, stimuli: number, source: string): MediaPutCommand => ({ type: 'media.put', ...patch, stimuli, source })
