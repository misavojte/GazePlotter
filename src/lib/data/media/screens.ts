import type { Evidence, GazeFrame, SampleDisplay, SampleRecord } from '../evidence/types'
import { hasSampleColumn, originColumns } from '../evidence/samples'
import { NONE } from '../parts/table'
import { SHARED, type MediaTable } from './table'
import type { ScreenPx } from './placement'
import { bitOf } from '../capabilities'

/**
 * The surface a trial's gaze was measured on (one recording on one
 * stimulus): a screen, or the picture an export mapped the gaze onto.
 *
 * A typed screen is a row of the media table, keyed like a picture: by
 * stimulus or EVERY, and by recording or SHARED. A row describes one whole
 * screen, so rows never mix: the narrowest row counts alone. Two kinds of
 * row meet the tracker differently:
 *
 * - a row of a recording, or of the study, describes the screen the tracker
 *   sat on, so what the tracker recorded (the samples' display, the eyes'
 *   positions) wins over it value by value;
 * - a row of a stimulus says it was shown on another screen than the
 *   tracker's, so it replaces what the tracker recorded.
 *
 * Gaze mapped onto a picture counts in that picture's own pixels. Its row
 * (always a stimulus's) holds the picture's real width and the distance it
 * was seen from; the height follows from the picture. Rows of screens never
 * reach it.
 *
 * Only positive values count. A typed distance is one eye straight in front
 * of the surface's centre for the whole trial; recorded eyes are used at
 * every sample.
 */

/** The stimulus of a screen row that holds on every stimulus. */
export const EVERY = NONE

/**
 * How a recording's gaze coordinates count on its screen, one choice of where they start
 * and what unit they count in: a fact of how the file was written, not of
 * the screen. Typed (by recording, or SHARED) only where the format does not
 * state it (`GazeFrame` `unknown`).
 * - `px-top-left`: pixels from the top left, y down (GazePlotter's own;
 *   Tobii, SMI, EyeLink, most screen software);
 * - `px-bottom-left`: pixels from the bottom left, y up;
 * - `px-centre-down`: pixels from the centre, y down;
 * - `px-centre-up`: pixels from the centre, y up (PsychoPy `pix` units);
 * - `share-top-left`: shares of the screen, 0 to 1, from the top left, y
 *   down (Tobii Pro SDK);
 * - `share-bottom-left`: shares of the screen, 0 to 1, from the bottom left, y
 *   up (Pupil Labs surfaces);
 * - `norm`: -1 to 1 on both axes from the centre, y up (PsychoPy `norm`);
 * - `height`: from the centre, y up, in screen heights (PsychoPy `height`).
 */
export type Coordinates = 'px-top-left' | 'px-bottom-left' | 'px-centre-down' | 'px-centre-up' | 'share-top-left' | 'share-bottom-left' | 'norm' | 'height'

/** Every choice, by its code: `px-top-left` is 0. */
export const COORDINATES: readonly Coordinates[] = ['px-top-left', 'px-bottom-left', 'px-centre-down', 'px-centre-up', 'share-top-left', 'share-bottom-left', 'norm', 'height']

/** Each choice in words, as the page offers it and the methods text reports it. */
export const COORDINATES_LABEL: Record<Coordinates, string> = {
  'px-top-left': 'Pixels from the top left',
  'px-bottom-left': 'Pixels from the bottom left',
  'px-centre-down': 'Pixels from the centre, y down',
  'px-centre-up': 'Pixels from the centre, y up',
  'share-top-left': '0 to 1 from the top left',
  'share-bottom-left': '0 to 1 from the bottom left',
  norm: '-1 to 1 from the centre',
  height: 'Screen heights from the centre',
}

/**
 * What a recording's gaze positions can count in, told from the values
 * alone: pixels from a corner, pixels from the centre (a good part below
 * zero), shares of the screen (none far from 0 to 1), or units around zero
 * (PsychoPy's norm or height).
 */
export type Units = 'px' | 'centred-px' | 'share' | 'centred'

/** The choices the values allow; the first is the commoner one. */
export const COORDINATES_OF: Record<Units, readonly Coordinates[]> = {
  px: ['px-top-left', 'px-bottom-left'],
  'centred-px': ['px-centre-up', 'px-centre-down'],
  share: ['share-top-left', 'share-bottom-left'],
  centred: ['norm', 'height'],
}

/** How a recording's coordinates are read: stated by its file's format, typed, or (null) neither, taken as pixels from the top left. */
export interface Reading {
  coordinates: Coordinates
  from: 'file' | 'typed' | null
}

/**
 * Why a trial's gaze is not in GazePlotter's frame (pixels from the top
 * left): its coordinates need the screen's size, which is unknown (`size`);
 * or nobody said how they count and they are not pixels from a corner (`start`).
 */
export type Unframed = 'size' | 'start'

/** A screen row as typed: NaN where not typed. A stimulus's row without a value says nobody knows them (`Surface.unknown`). */
export interface ScreenRecord {
  /** The stimulus row, or EVERY. */
  stimulus: number
  /** The recording, or SHARED. */
  recording: number
  widthPx: number
  heightPx: number
  widthMm: number
  heightMm: number
  distanceMm: number
}

/** What a coordinates row says of a recording, or of every one (SHARED). */
export interface CoordinatesRecord {
  recording: number
  coordinates: Coordinates
}

/** Where a value comes from: the tracker, a typed row, or the picture's own file. */
export type SurfaceSource = 'tracker' | 'typed' | 'picture' | null

/** The surface of a trial as resolved: NaN where unknown. */
export interface Surface {
  kind: 'screen' | 'picture'
  widthPx: number
  heightPx: number
  pxFrom: SurfaceSource
  widthMm: number
  heightMm: number
  mmFrom: SurfaceSource
  /** The viewing distance in mm: the median of the eyes' positions (`tracker`), or the typed one. */
  distanceMm: number
  distanceFrom: SurfaceSource
  /** Said to have no known size and distance, as a screen seen through worn glasses: a typed row without a value. */
  unknown: boolean
}

const length3 = (c: readonly number[], a: number, b: number) => Math.hypot(c[b] - c[a], c[b + 1] - c[a + 1], c[b + 2] - c[a + 2])

/** The display's width and height in mm, from its corners (top left, top right, bottom left). */
export const displayMm = (display: SampleDisplay): { width: number; height: number } => ({ width: length3(display.corners, 0, 3), height: length3(display.corners, 0, 6) })

const positive = (v: number) => Number.isFinite(v) && v > 0

/** What a tracker recorded of its own screen and of the eyes before it: null where it did not. */
export interface Tracked {
  display: SampleDisplay | null
  /** The median distance of the eyes' positions. */
  eyeMm: number | null
}

export const trackedOf = (record: SampleRecord | null): Tracked => ({
  display: record?.display ?? null,
  eyeMm: record !== null && hasOrigins(record) ? record.eyeDistanceMm : null,
})

/** A trial's typed rows: `stated`, its stimulus row's (the recording's own, else everyone's); `base`, its recording's, else the study's. */
export interface TypedRows {
  stated: ScreenRecord | null
  base: ScreenRecord | null
}

/** Whether a stimulus's row says that nobody knows: it has no value. */
const saidUnknown = (stated: ScreenRecord | null): boolean => stated !== null && ![stated.widthPx, stated.heightPx, stated.widthMm, stated.heightMm, stated.distanceMm].some(Number.isFinite)

/**
 * The typed rows of a recording on the stimulus row `row`, the one it was
 * recorded under: joining stimuli moves nobody to another screen, so a
 * joined stimulus's recordings keep what was typed for them.
 */
export function typedRows(media: MediaTable, row: number, recording: number): TypedRows {
  const at = (stimulus: number, r: number) => media.screenRecord(media.screenAt(stimulus, r))
  return { stated: at(row, recording) ?? at(row, SHARED), base: at(EVERY, recording) ?? at(EVERY, SHARED) }
}

/** The screen of a trial, from what the tracker recorded and its typed rows. */
export function resolveScreen(tracked: Tracked, rows: TypedRows): Surface {
  const display = rows.stated ? null : tracked.display
  const eyeMm = rows.stated ? null : tracked.eyeMm
  const row = rows.stated ?? rows.base
  const mm = display ? displayMm(display) : null
  const px = !display && row && positive(row.widthPx) && positive(row.heightPx)
  const typedMm = !mm && row && positive(row.widthMm) && positive(row.heightMm)
  const typedEye = eyeMm === null && row && positive(row.distanceMm)
  return {
    kind: 'screen',
    widthPx: display ? display.widthPx : px ? row.widthPx : Number.NaN,
    heightPx: display ? display.heightPx : px ? row.heightPx : Number.NaN,
    pxFrom: display ? 'tracker' : px ? 'typed' : null,
    widthMm: mm ? mm.width : typedMm ? row.widthMm : Number.NaN,
    heightMm: mm ? mm.height : typedMm ? row.heightMm : Number.NaN,
    mmFrom: mm ? 'tracker' : typedMm ? 'typed' : null,
    distanceMm: eyeMm !== null ? eyeMm : typedEye ? row.distanceMm : Number.NaN,
    distanceFrom: eyeMm !== null ? 'tracker' : typedEye ? 'typed' : null,
    unknown: saidUnknown(rows.stated),
  }
}

/** The picture a trial's gaze was mapped onto, as a surface: its own pixels, the typed real width (the height keeps its proportions, once they are known) and distance. */
export function resolvePicture(size: ScreenPx | null, row: ScreenRecord | null): Surface {
  const px = size !== null && positive(size.width) && positive(size.height)
  const mm = row !== null && positive(row.widthMm)
  const eye = row !== null && positive(row.distanceMm)
  return {
    kind: 'picture',
    widthPx: px ? size.width : Number.NaN,
    heightPx: px ? size.height : Number.NaN,
    pxFrom: px ? 'picture' : null,
    widthMm: mm ? row.widthMm : Number.NaN,
    heightMm: mm && px ? (row.widthMm * size.height) / size.width : Number.NaN,
    mmFrom: mm ? 'typed' : null,
    distanceMm: eye ? row.distanceMm : Number.NaN,
    distanceFrom: eye ? 'typed' : null,
    unknown: saidUnknown(row),
  }
}

/** How a recording's coordinates are read: its format's word, else the typed row, else pixels from the top left, assumed. */
export function readingOf(frame: GazeFrame, hasSamples: boolean, media: MediaTable, recording: number): Reading {
  // Samples come only from formats that state their frame.
  if (frame !== 'unknown' || hasSamples) return { coordinates: 'px-top-left', from: 'file' }
  const typed = media.coordinatesOf(recording)
  return typed ? { coordinates: typed, from: 'typed' } : { coordinates: 'px-top-left', from: null }
}

/** The surface's size in pixels, or null where unknown. */
export const surfacePx = (surface: Surface): ScreenPx | null => (surface.pxFrom ? { width: surface.widthPx, height: surface.heightPx } : null)

/**
 * Whether gaze on the surface makes angles: its size in px and mm is
 * known, and the eye: the tracker's positions, or a typed distance. The
 * capability `visualAngle`.
 */
export const hasVisualAngle = (s: Surface): boolean => s.pxFrom !== null && s.mmFrom !== null && s.distanceFrom !== null

/**
 * How many of the surface's pixels one degree of visual angle spans straight in
 * front of the eye, at its centre: 2 d tan(0.5°) in mm at the
 * viewing distance d, times the pixels per mm. Null without a size in px
 * and mm and a distance. Off the centre a degree spans more pixels, as the
 * surface is farther and slanted there.
 */
export function pxPerDegree(s: Surface): number | null {
  if (!hasVisualAngle(s) || !positive(s.distanceMm) || !positive(s.widthMm)) return null
  return 2 * s.distanceMm * Math.tan(Math.PI / 360) * (s.widthPx / s.widthMm)
}

/** The surface's width as a visual angle from the eye before its centre, degrees: 2 atan(w / 2d); null without its mm and a distance. */
export function surfaceDegrees(s: Surface): number | null {
  if (!s.mmFrom || !positive(s.distanceMm)) return null
  return (2 * Math.atan(s.widthMm / (2 * s.distanceMm)) * 180) / Math.PI
}

/** The choices whose y counts up. */
const COUNTS_UP: ReadonlySet<Coordinates> = new Set<Coordinates>(['px-bottom-left', 'px-centre-up', 'share-bottom-left', 'norm', 'height'])

/**
 * Moves gaze points from the recording's coordinates into GazePlotter's
 * frame in place (`x`, `y` from `start` to `end`): pixels from the top
 * left, y down. False where that needs the size of the screen (`px`) and it
 * is unknown: then only y is turned to count down, so the gaze is the right
 * way up, in its own unit from its own origin.
 */
export function toOwnFrame(c: Coordinates, px: ScreenPx | null, x: Float32Array, y: Float32Array, start: number, end: number): boolean {
  if (c === 'px-top-left') return true
  if (!px) {
    if (COUNTS_UP.has(c)) for (let i = start; i < end; i++) y[i] = -y[i]
    return false
  }
  const { width: w, height: h } = px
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
/** From a corner, gaze below zero is off the screen; from the centre about half of it is. */
const CENTRED_SHARE = 0.2

/** What gaze positions can count in (`Units`), over the rows in `ranges`; null without a position. Exact zeros, a lost eye in many files, tell nothing. */
export function unitsOf(x: Float32Array, y: Float32Array, ranges: readonly (readonly [number, number])[]): Units | null {
  let n = 0
  let beyond = 0
  let left = 0
  let above = 0
  let around = 0
  for (const [start, end] of ranges) {
    for (let i = start; i < end; i++) {
      if (!Number.isFinite(x[i]) || !Number.isFinite(y[i]) || (x[i] === 0 && y[i] === 0)) continue
      n++
      if (Math.abs(x[i]) > 2 || Math.abs(y[i]) > 2) {
        beyond++
        if (x[i] < 0) left++
        if (y[i] < 0) above++
      } else if (x[i] < -0.1 || y[i] < -0.1) around++
    }
  }
  if (n === 0) return null
  if (beyond > n * STRAY_SHARE) return left > n * CENTRED_SHARE && above > n * CENTRED_SHARE ? 'centred-px' : 'px'
  return around > n * STRAY_SHARE ? 'centred' : 'share'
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

/** A run of a recording on one geometry, µs on its clock: from its first section's start to the next stretch's. */
export interface Stretch {
  startUs: number
  endUs: number
  geometry: Geometry
}

/**
 * A sample record with the geometry its angles use, in stretches that cover
 * the whole recording: one, unless stimuli within it were shown on
 * different screens. Null where a stimulus has no visual angle: a
 * recording's eye movements come from one classifier, so it needs all.
 */
export interface GazeSource {
  record: SampleRecord
  stretches: readonly Stretch[] | null
}

/**
 * The geometry of samples on a screen, or null without
 * visual angle. A typed screen is a plane in the tracker's display frame
 * (origin at the top left corner, mm, z toward the viewer), so the
 * samples' own eye positions are used with it as they are.
 */
export function geometryOf(record: Pick<SampleRecord, 'display'>, screen: Surface): Geometry | null {
  if (!hasVisualAngle(screen)) return null
  const display =
    screen.pxFrom === 'tracker' && record.display
      ? record.display
      : { corners: [0, 0, 0, screen.widthMm, 0, 0, 0, screen.heightMm, 0], widthPx: screen.widthPx, heightPx: screen.heightPx }
  if (screen.distanceFrom === 'tracker') return { display, eye: null }
  const c = display.corners
  const u = [c[3] - c[0], c[4] - c[1], c[5] - c[2]]
  const v = [c[6] - c[0], c[7] - c[1], c[8] - c[2]]
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const k = screen.distanceMm / Math.hypot(n[0], n[1], n[2])
  return { display, eye: [c[0] + (u[0] + v[0]) / 2 + n[0] * k, c[1] + (u[1] + v[1]) / 2 + n[1] * k, c[2] + (u[2] + v[2]) / 2 + n[2] * k] }
}

/** Numbers per stretch in {@link sourceKey}: its start, the display's corners (9) and size, the eye (NaN without one). */
const STRETCH_FIELDS = 15

/** A source's geometry as numbers: a recording classifies alike exactly while its key holds the same ones ({@link sameNumbers}). */
export function sourceKey({ stretches }: GazeSource): Float64Array {
  const list = stretches ?? []
  const key = new Float64Array(list.length * STRETCH_FIELDS).fill(Number.NaN)
  list.forEach(({ startUs, geometry: { display, eye } }, i) => {
    const at = i * STRETCH_FIELDS
    key[at] = startUs
    for (let c = 0; c < 9; c++) key[at + 1 + c] = display.corners[c]
    key[at + 10] = display.widthPx
    key[at + 11] = display.heightPx
    if (eye) key.set(eye, at + 12)
  })
  return key
}

/** Two geometries place gaze alike. */
function sameGeometry(a: Geometry, b: Geometry): boolean {
  const [ca, cb] = [a.display.corners, b.display.corners]
  if (a.display.widthPx !== b.display.widthPx || a.display.heightPx !== b.display.heightPx || ca.length !== cb.length) return false
  for (let i = 0; i < ca.length; i++) if (!Object.is(ca[i], cb[i])) return false
  if (!a.eye || !b.eye) return a.eye === b.eye
  return a.eye.every((v, i) => Object.is(v, b.eye![i]))
}

/** Each sample record with the geometry of its sections, in the evidence's order. */
export function gazeSources(evidence: Evidence, media: MediaTable): GazeSource[] {
  return evidence.samples.map(record => {
    const recording = evidence.recordings[record.recording]
    const tracked = trackedOf(record)
    const on = (row: number) => geometryOf(record, resolveScreen(tracked, typedRows(media, row, record.recording)))
    const sections = recording ? [...recording.sections].sort((a, b) => a.startUs - b.startUs) : []
    if (sections.length === 0 || recording.clock === 'cell') {
      const geometry = on(sections[0]?.stimulus ?? EVERY)
      return { record, stretches: geometry && [{ startUs: -Infinity, endUs: Infinity, geometry }] }
    }
    const stretches: Stretch[] = []
    for (const section of sections) {
      const geometry = on(section.stimulus)
      if (!geometry) return { record, stretches: null }
      const last = stretches[stretches.length - 1]
      if (last && sameGeometry(last.geometry, geometry)) continue
      if (last) last.endUs = section.startUs
      stretches.push({ startUs: last ? section.startUs : -Infinity, endUs: Infinity, geometry })
    }
    return { record, stretches }
  })
}

const GAZE_SAMPLES = bitOf('gazeSamples')
const VISUAL_ANGLE = bitOf('visualAngle')

/** The capability bits a classifier finds in a sample record: `gazeSamples`, and `visualAngle` where its geometry is known on every stimulus. */
export const sourceBits = (source: GazeSource): number => GAZE_SAMPLES | (source.stretches ? VISUAL_ANGLE : 0)
