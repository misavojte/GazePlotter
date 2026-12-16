import type { Evidence, GazeFrame, SampleDisplay, SampleRecord } from '../evidence/types'
import { hasSampleColumn, originColumns } from '../evidence/samples'
import { SHARED, type MediaTable } from './table'
import type { ScreenPx } from './placement'
import { bitOf } from '../capabilities'

/**
 * The screen a recording's gaze was measured on, and how its gaze
 * coordinates count on it. What the tracker recorded always wins; what the
 * user typed (a row of the media table's screens, the recording's own, else
 * the one for every recording) fills only what it left unknown:
 *
 * - the size in pixels: the gaze samples' display, else typed;
 * - the size in millimetres: the display's corners, else typed;
 * - the eye: its position at every sample where the samples hold it, else a
 *   typed viewing distance, the eye taken to sit straight in front of the
 *   screen's centre for the whole recording;
 * - the coordinates (where they start, what they count in): typed, only for
 *   a recording whose format does not state them (`GazeFrame` `unknown`).
 *
 * A size is a pair: typed width and height come from one row, so a
 * recording never gets its own width with another row's height. Only
 * positive values count. A recording whose gaze an export mapped onto a
 * picture has no screen: its coordinates are the picture's own pixels.
 */

/**
 * How gaze coordinates count on the screen, one choice of where they start
 * and what unit they count in:
 * - `px-top-left`: pixels from the top left, y down (GazePlotter's own;
 *   Tobii, SMI, EyeLink, most screen software);
 * - `px-bottom-left`: pixels from the bottom left, y up;
 * - `px-centre-down`: pixels from the centre, y down;
 * - `px-centre-up`: pixels from the centre, y up (PsychoPy `pix` units);
 * - `share-top-left`: shares of the screen, 0 to 1, from the top left, y down;
 * - `share-bottom-left`: shares of the screen, 0 to 1, from the bottom left, y
 *   up (Pupil Labs surfaces);
 * - `norm`: -1 to 1 on both axes from the centre, y up (PsychoPy `norm`);
 * - `height`: from the centre, y up, in screen heights (PsychoPy `height`).
 */
export type Coordinates = 'px-top-left' | 'px-bottom-left' | 'px-centre-down' | 'px-centre-up' | 'share-top-left' | 'share-bottom-left' | 'norm' | 'height'

/** Every choice, by its code: `px-top-left` is 0. */
export const COORDINATES: readonly Coordinates[] = ['px-top-left', 'px-bottom-left', 'px-centre-down', 'px-centre-up', 'share-top-left', 'share-bottom-left', 'norm', 'height']

/** Each choice in words, as the Screen page offers it and the methods text reports it. */
export const COORDINATES_LABEL: Record<Coordinates, string> = {
  'px-top-left': 'Pixels from the top left, y down',
  'px-bottom-left': 'Pixels from the bottom left, y up',
  'px-centre-down': 'Pixels from the centre, y down',
  'px-centre-up': 'Pixels from the centre, y up',
  'share-top-left': 'Shares of the screen from the top left',
  'share-bottom-left': 'Shares of the screen from the bottom left',
  norm: '-1 to 1 from the centre, y up',
  height: 'Screen heights from the centre, y up',
}

/**
 * Why a recording's gaze is not in GazePlotter's frame (screen pixels from
 * the top left): its coordinates need the screen's `size`, which is unknown;
 * or nobody said how they count and they cannot be pixels, as their positions
 * lie within 2 of zero: `share`, none below zero (shares of the screen), or
 * `centred`, some below zero (PsychoPy's norm or height units).
 */
export type Unframed = 'size' | 'share' | 'centred'

/** A screen row as typed: NaN where not typed; `coordinates` null where not typed. */
export interface ScreenRecord {
  /** The recording, or SHARED for every recording. */
  recording: number
  widthPx: number
  heightPx: number
  widthMm: number
  heightMm: number
  distanceMm: number
  coordinates: Coordinates | null
}

/** Where a value of a recording's screen comes from. */
export type ScreenSource = 'tracker' | 'typed' | null

/** A recording's screen as resolved: NaN where unknown. */
export interface RecordingScreen {
  widthPx: number
  heightPx: number
  pxFrom: ScreenSource
  widthMm: number
  heightMm: number
  mmFrom: ScreenSource
  /** The viewing distance in mm: the median of the eyes' positions (`tracker`) or the typed one (`typed`); NaN where unknown. */
  distanceMm: number
  /** `tracker`: the samples hold the eyes' positions, used at every sample; `typed`: one distance, the eye before the screen's centre. */
  distanceFrom: ScreenSource
  coordinates: Coordinates
  /** `tracker`: the file's format states them; `typed`: picked; null: neither, read as pixels from the top left. */
  coordinatesFrom: ScreenSource
}

const length3 = (c: readonly number[], a: number, b: number) => Math.hypot(c[b] - c[a], c[b + 1] - c[a + 1], c[b + 2] - c[a + 2])

/** The display's width and height in mm, from its corners (top left, top right, bottom left). */
export const displayMm = (display: SampleDisplay): { width: number; height: number } => ({ width: length3(display.corners, 0, 3), height: length3(display.corners, 0, 6) })

const positive = (v: number) => Number.isFinite(v) && v > 0

/** The first row (own, then every recording's) with both values positive: that row's pair, else null. */
function pair(rows: readonly (ScreenRecord | null)[], pick: (r: ScreenRecord) => readonly [number, number]): readonly [number, number] | null {
  for (const row of rows) {
    if (!row) continue
    const [a, b] = pick(row)
    if (positive(a) && positive(b)) return [a, b]
  }
  return null
}

/**
 * A recording's screen from what its samples hold (`display`, null without;
 * `eyeMm`, the median distance of the eyes' positions, null where the
 * samples hold none), where its format says its coordinates live (`frame`),
 * and the typed rows (`own`, the recording's; `all`, every recording's).
 */
export function resolveScreen(display: SampleDisplay | null, eyeMm: number | null, frame: GazeFrame, own: ScreenRecord | null, all: ScreenRecord | null): RecordingScreen {
  const rows = [own, all]
  const mm = display ? displayMm(display) : null
  const px = display ? null : pair(rows, r => [r.widthPx, r.heightPx])
  const typedMm = mm ? null : pair(rows, r => [r.widthMm, r.heightMm])
  const picked = own?.coordinates ?? all?.coordinates ?? null
  const typedMmDistance = rows.find(r => r && positive(r.distanceMm))?.distanceMm ?? Number.NaN
  return {
    widthPx: display ? display.widthPx : (px?.[0] ?? Number.NaN),
    heightPx: display ? display.heightPx : (px?.[1] ?? Number.NaN),
    pxFrom: display ? 'tracker' : px ? 'typed' : null,
    widthMm: mm ? mm.width : (typedMm?.[0] ?? Number.NaN),
    heightMm: mm ? mm.height : (typedMm?.[1] ?? Number.NaN),
    mmFrom: mm ? 'tracker' : typedMm ? 'typed' : null,
    distanceMm: eyeMm !== null ? eyeMm : typedMmDistance,
    distanceFrom: eyeMm !== null ? 'tracker' : positive(typedMmDistance) ? 'typed' : null,
    coordinates: frame === 'unknown' ? (picked ?? 'px-top-left') : 'px-top-left',
    coordinatesFrom: frame !== 'unknown' ? 'tracker' : picked ? 'typed' : null,
  }
}

/** The screen's size in pixels, or null where unknown. */
export const screenPx = (screen: RecordingScreen): ScreenPx | null => (screen.pxFrom ? { width: screen.widthPx, height: screen.heightPx } : null)

/**
 * Whether the recording's gaze makes angles: a screen of known size in px
 * and mm, and the eye: the tracker's positions, or a typed distance. The
 * capability `visualAngle`.
 */
export const hasVisualAngle = (screen: RecordingScreen): boolean => screen.pxFrom !== null && screen.mmFrom !== null && screen.distanceFrom !== null

/**
 * How many screen pixels one degree of visual angle spans straight in
 * front of the eye, at the screen's centre: 2 d tan(0.5°) in mm at the
 * viewing distance d, times the pixels per mm. Null without a size in px
 * and mm and a distance. Off the centre a degree spans more pixels, as the
 * screen is farther and slanted there.
 */
export function pxPerDegree(screen: RecordingScreen): number | null {
  if (!screen.pxFrom || !screen.mmFrom || !positive(screen.distanceMm) || !positive(screen.widthMm)) return null
  return 2 * screen.distanceMm * Math.tan(Math.PI / 360) * (screen.widthPx / screen.widthMm)
}

/** The screen's width as a visual angle from the eye before its centre, degrees: 2 atan(w / 2d); null without its mm and a distance. */
export function screenDegrees(screen: RecordingScreen): number | null {
  if (!screen.mmFrom || !positive(screen.distanceMm)) return null
  return (2 * Math.atan(screen.widthMm / (2 * screen.distanceMm)) * 180) / Math.PI
}

/** Whether the recording's gaze counts in GazePlotter's own frame already: pixels from the top left, y down. */
export const isOwnFrame = (screen: RecordingScreen): boolean => screen.coordinates === 'px-top-left'

/**
 * Moves gaze points from the recording's coordinates into GazePlotter's
 * frame in place (`x`, `y` from `start` to `end`): pixels from the top
 * left, y down. False, changing nothing, where that needs the screen's
 * size and it is unknown.
 */
export function toOwnFrame(screen: RecordingScreen, x: Float32Array, y: Float32Array, start: number, end: number): boolean {
  const c = screen.coordinates
  if (c === 'px-top-left') return true
  const w = screen.widthPx
  const h = screen.heightPx
  if (!(w > 0 && h > 0)) return false
  // x' = x * ax + bx, y' = y * ay + by.
  const [ax, bx, ay, by] =
    c === 'px-bottom-left' ? [1, 0, -1, h]
    : c === 'px-centre-down' ? [1, w / 2, 1, h / 2]
    : c === 'px-centre-up' ? [1, w / 2, -1, h / 2]
    : c === 'share-top-left' ? [w, 0, h, 0]
    : c === 'share-bottom-left' ? [w, 0, -h, h]
    : c === 'norm' ? [w / 2, w / 2, -h / 2, h / 2]
    : [h, w / 2, -h, h / 2]
  for (let i = start; i < end; i++) {
    x[i] = x[i] * ax + bx
    y[i] = y[i] * ay + by
  }
  return true
}

/** Positions this rare say nothing of a recording's units: a code for missing data, a glance far off the screen. */
const STRAY_SHARE = 0.02

/** What gaze positions nobody described look like, when they cannot be pixels (`Unframed`); null for pixels, or without a position. Exact zeros, a lost eye in many files, tell nothing. */
export function unitsLike(x: Float32Array, y: Float32Array, ranges: readonly (readonly [number, number])[]): 'share' | 'centred' | null {
  let n = 0
  let beyond = 0
  let negative = 0
  for (const [start, end] of ranges) {
    for (let i = start; i < end; i++) {
      if (!Number.isFinite(x[i]) || !Number.isFinite(y[i]) || (x[i] === 0 && y[i] === 0)) continue
      n++
      if (Math.abs(x[i]) > 2 || Math.abs(y[i]) > 2) beyond++
      else if (x[i] < -0.1 || y[i] < -0.1) negative++
    }
  }
  if (n === 0 || beyond > n * STRAY_SHARE) return null
  return negative > n * STRAY_SHARE ? 'centred' : 'share'
}

/** Each recording's screen, by recording id, from its samples, its frame and the typed rows of `media`. */
export function screensOf(evidence: Evidence, media: MediaTable): RecordingScreen[] {
  const samples = new Map(evidence.samples.map(r => [r.recording, r]))
  const all = media.screenRecord(media.screenAt(SHARED))
  return evidence.recordings.map((recording, r) => {
    const record = samples.get(r) ?? null
    // Samples come only from formats that state their frame.
    return resolveScreen(record?.display ?? null, record !== null && hasOrigins(record) ? record.eyeDistanceMm : null, record ? 'screen' : recording.frame, media.screenRecord(media.screenAt(r)), all)
  })
}

/** Whether the samples hold every eye position column of their eyes. */
export const hasOrigins = (record: Pick<SampleRecord, 'eyes' | 'columns'>): boolean => originColumns(record.eyes).every(name => hasSampleColumn(record, name))

/**
 * What a classifier's angles are measured on: the display plane its gaze
 * points lie on, and the eye: the samples' own positions (`eye` null), or
 * one typed position in the plane's mm frame, straight in front of the
 * screen's centre at the typed distance. An angle between two gaze points
 * is the same on either side of the plane, so the side is not needed.
 */
export interface Geometry {
  display: SampleDisplay
  eye: readonly [number, number, number] | null
}

/** A sample record with the geometry its angles use; null geometry: none is known (no visual angle). */
export interface GazeSource {
  record: SampleRecord
  geometry: Geometry | null
}

/**
 * The geometry of a recording's samples on its screen, or null without
 * visual angle. A typed screen is a plane in the tracker's display frame
 * (origin at the top left corner, mm, z toward the viewer), so the
 * samples' own eye positions are used with it as they are.
 */
export function geometryOf(record: Pick<SampleRecord, 'display' | 'eyes' | 'columns'>, screen: RecordingScreen): Geometry | null {
  if (!hasVisualAngle(screen)) return null
  const display = record.display ?? { corners: [0, 0, 0, screen.widthMm, 0, 0, 0, screen.heightMm, 0], widthPx: screen.widthPx, heightPx: screen.heightPx }
  if (hasOrigins(record)) return { display, eye: null }
  const c = display.corners
  const u = [c[3] - c[0], c[4] - c[1], c[5] - c[2]]
  const v = [c[6] - c[0], c[7] - c[1], c[8] - c[2]]
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const k = screen.distanceMm / Math.hypot(n[0], n[1], n[2])
  return { display, eye: [c[0] + (u[0] + v[0]) / 2 + n[0] * k, c[1] + (u[1] + v[1]) / 2 + n[1] * k, c[2] + (u[2] + v[2]) / 2 + n[2] * k] }
}

/** A geometry as a value to compare: two recordings classify alike exactly when their keys are equal. */
export const geometryKey = (geometry: Geometry | null): string => (geometry ? JSON.stringify([geometry.display.corners, geometry.display.widthPx, geometry.display.heightPx, geometry.eye]) : '')

/** Each sample record with its geometry, in the evidence's order. */
export const gazeSources = (evidence: Evidence, screens: readonly RecordingScreen[]): GazeSource[] =>
  evidence.samples.map(record => ({ record, geometry: screens[record.recording] ? geometryOf(record, screens[record.recording]) : null }))

const GAZE_SAMPLES = bitOf('gazeSamples')
const VISUAL_ANGLE = bitOf('visualAngle')

/** The capability bits a sample record gives its recording: `gazeSamples`, and `visualAngle` where its geometry is known. */
export const sourceBits = (source: GazeSource): number => GAZE_SAMPLES | (source.geometry ? VISUAL_ANGLE : 0)
