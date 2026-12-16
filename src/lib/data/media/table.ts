import { NONE } from '../parts/table'
import type { EntryDescriptor } from '../evidence/types'
import { packColumns, viewColumn } from '../evidence/layouts'
import type { FrameRuns } from './frameRuns'
import type { Rect } from './mediaAlignment'
import { IDENTITY_TRANSFORM, mediaKindOf, regionTransform, type MediaKind, type MediumTransform } from './stimulusMedia'
import { FITS, needsScreen, placedRegion, type Fit, type ScreenPx } from './placement'
import { COORDINATES, EVERY, type Coordinates, type CoordinatesRecord, type ScreenRecord } from './screens'

/**
 * What the study showed, as five small tables:
 *
 * - A media file is the bytes and their name. Its kind (picture or video)
 *   is its mime type's. A video's file carries its frame times as read
 *   when it was attached ({@link FrameRuns}): they go with the file, so a
 *   replaced or removed file takes its times with it. The bytes live outside runes, in the engine's
 *   store, keyed by file id; a file row whose bytes are missing keeps its
 *   row and only the backdrop is missing.
 * - A medium is one screen: what a cell (one participant on one stimulus)
 *   looks at. It belongs to a stimulus row, either shared by everyone on
 *   that row (`recording` {@link SHARED}) or one recording's own. Its width
 *   and height are the space its outlines are drawn in; a file of another
 *   size is drawn scaled to fill it. `startUs` is when the file's first
 *   frame shows on the cell clock. A medium with a frame source is timed
 *   (a video's); a still one has none.
 * - A mapping says how the experiment placed a medium on the screen, keyed
 *   like a medium: a rule ({@link Fit}), the rectangle read off each
 *   recording's screen size, or a custom rectangle. A missing row means the
 *   medium's own pixels at the screen's top left.
 * - A screen row is a screen as typed, or a mapped picture's real width:
 *   its size and the viewing distance (`screens.ts`). Keyed like a medium,
 *   with EVERY for the stimulus where it holds on all of them.
 * - A coordinates row says how a recording's gaze coordinates count, or
 *   every recording's (SHARED), where the file does not.
 *
 * Every row has a Uint32 id, allocated per session and never reused: a
 * removed row keeps its id as a gap (a file or a screen is marked gone, a
 * medium or a mapping takes stimulus {@link NONE}, a coordinates row code 0), so an undo restores it
 * exactly.
 * File positions, never ids, are written. The table is an immutable value:
 * `apply` returns a new table.
 *
 * The pixel spaces: a file has its own pixels (its natural size); a medium's
 * width and height are the outline space; a mapping's rectangle is the
 * screen's pixels, the gaze coordinates. A file's length is its presentation time as the media
 * element reports it.
 */

/** The recording of a medium or mapping everyone on its stimulus row shares. */
export const SHARED = NONE

/**
 * How a medium's frame time was found: measured from the decoder's frame
 * times, taken from an AOI file's movie frame rate before a video was
 * measured (`file`), or assumed (1/30 s).
 */
export type FrameSource = 'measured' | 'assumed' | 'file'
const FRAME_SOURCES: readonly FrameSource[] = ['measured', 'assumed', 'file']
/** The frame source code of a still medium; a source is its index in {@link FRAME_SOURCES} plus one. */
const STILL = 0

export interface MediaFileRecord {
  name: string
  mime: string
  /** Presentation length in µs; NaN where unknown. */
  lengthUs: number
  /** A video's frame times as read from its file; null for a picture or a video not read. */
  frames: FrameRuns | null
}

export interface MediumRecord {
  stimulus: number
  /** The recording whose screen this is, or {@link SHARED}. */
  recording: number
  /** The file shown, or {@link NONE}. */
  file: number
  /** When the file's first frame shows, µs on the cell clock. */
  startUs: number
  /** The outline space in pixels; NaN where unknown. */
  width: number
  height: number
  /** One frame's time in µs; NaN where unknown or still. */
  frameUs: number
  /** Null for a still medium. */
  frameSource: FrameSource | null
}

export interface MappingRecord {
  stimulus: number
  recording: number
  fit: Fit
  /** The custom rule's rectangle in the screen's pixels; NaN under the other rules. */
  x: number
  y: number
  width: number
  height: number
}

/**
 * A change to the tables, by id: each listed row replaces what is there,
 * null removes it. A file row may bring its bytes. The inverse of a patch is
 * a patch ({@link inverseMediaPatch}).
 */
export interface MediaPatch {
  files?: readonly { id: number; row: MediaFileRecord | null; blob?: Blob }[]
  media?: readonly { id: number; row: MediumRecord | null }[]
  mappings?: readonly { id: number; row: MappingRecord | null }[]
  screens?: readonly { id: number; row: ScreenRecord | null }[]
  coordinates?: readonly { id: number; row: CoordinatesRecord | null }[]
}

/** A medium as plots and the stage draw it: plain values read off the tables. */
export interface ShownMedium {
  medium: number
  /** The mapping that places it, or {@link NONE} for its own pixels. */
  mapping: number
  /** The placement rule chosen, the mapping's; null where none is (drawn as `corner`, its own pixels at the top left). */
  fit: Fit | null
  /** The live file shown, or {@link NONE}. */
  file: number
  /** The file's kind; null without a file. */
  kind: MediaKind | null
  /** The file's name, '' without one. */
  name: string
  width: number
  height: number
  /** The gaze rectangle it covers on its screen; null when its size is unknown and no custom rectangle places it. */
  region: Rect | null
  /** Whether nobody knows where it lay: said so, or by a rule that rests on a screen said not to be known. Hits of outlines on it are missing. */
  unplaced: boolean
  startUs: number
  timed: boolean
  frameUs: number
  frameSource: FrameSource | null
  /** The file's length in µs, NaN where unknown or without a file. */
  lengthUs: number
  /** The file's frame times; null where unknown or without a file. */
  frames: FrameRuns | null
}

const EMPTY_U32 = new Uint32Array(0)
const EMPTY_F64 = new Float64Array(0)
const EMPTY_U8 = new Uint8Array(0)
const RECORDING_SPAN = 0x100000000

/** Row ids by (stimulus row, recording or SHARED): one lookup for media and mappings. */
class RowKeys {
  readonly #map = new Map<number, number>()
  constructor(stimulus: Uint32Array, recording: Uint32Array) {
    for (let id = 0; id < stimulus.length; id++) if (stimulus[id] !== NONE) this.#map.set(stimulus[id] * RECORDING_SPAN + recording[id], id)
  }
  at(stimulus: number, recording: number): number {
    return this.#map.get(stimulus * RECORDING_SPAN + recording) ?? NONE
  }
}

function grown<T extends Uint32Array | Float64Array | Uint8Array>(from: T, size: number, fill: number): T {
  if (from.length >= size) return from.slice() as T
  const out = new (from.constructor as new (n: number) => T)(size)
  out.fill(fill)
  out.set(from)
  return out
}

/** The table's columns, as a structured clone carries them across the worker boundary. */
export interface MediaColumns {
  fileName: readonly string[]
  fileMime: readonly string[]
  fileLength: Float64Array
  fileLive: Uint8Array
  fileFrames: readonly (FrameRuns | null)[]
  stimulus: Uint32Array
  recording: Uint32Array
  file: Uint32Array
  startUs: Float64Array
  width: Float64Array
  height: Float64Array
  frameUs: Float64Array
  frameSource: Uint8Array
  mapStimulus: Uint32Array
  mapRecording: Uint32Array
  mapRect: Float64Array
  mapFit: Uint8Array
  scrStimulus: Uint32Array
  scrRecording: Uint32Array
  scrLive: Uint8Array
  scrValues: Float64Array
  crdRecording: Uint32Array
  crdCode: Uint8Array
}

/** Screen values per row: width and height in px, in mm, distance in mm. */
const SCREEN_VALUES = 5

export class MediaTable implements MediaColumns {
  readonly fileName: readonly string[]
  readonly fileMime: readonly string[]
  readonly fileLength: Float64Array
  /** 1 for a live file, 0 for a removed one. */
  readonly fileLive: Uint8Array
  readonly fileFrames: readonly (FrameRuns | null)[]
  /** Medium columns by id; a removed medium has stimulus NONE. */
  readonly stimulus: Uint32Array
  readonly recording: Uint32Array
  readonly file: Uint32Array
  readonly startUs: Float64Array
  readonly width: Float64Array
  readonly height: Float64Array
  readonly frameUs: Float64Array
  /** 0 still, else a {@link FrameSource} code. */
  readonly frameSource: Uint8Array
  /** Mapping columns by id; a removed mapping has stimulus NONE. */
  readonly mapStimulus: Uint32Array
  readonly mapRecording: Uint32Array
  /** x, y, width, height per mapping: the custom rule's rectangle. */
  readonly mapRect: Float64Array
  /** The rule per mapping, its index in {@link FITS}. */
  readonly mapFit: Uint8Array
  /** Screen columns by id: the stimulus row or EVERY; the recording or SHARED; 1 for a live row; {@link SCREEN_VALUES} values. */
  readonly scrStimulus: Uint32Array
  readonly scrRecording: Uint32Array
  readonly scrLive: Uint8Array
  readonly scrValues: Float64Array
  /** Coordinates columns by id: the recording or SHARED; the code in {@link COORDINATES} + 1, 0 for a removed row. */
  readonly crdRecording: Uint32Array
  readonly crdCode: Uint8Array
  #media: RowKeys | null = null
  #mappings: RowKeys | null = null
  #screens: Map<string, number> | null = null

  constructor(fields: MediaColumns) {
    this.fileName = fields.fileName
    this.fileMime = fields.fileMime
    this.fileLength = fields.fileLength
    this.fileLive = fields.fileLive
    this.fileFrames = fields.fileFrames
    this.stimulus = fields.stimulus
    this.recording = fields.recording
    this.file = fields.file
    this.startUs = fields.startUs
    this.width = fields.width
    this.height = fields.height
    this.frameUs = fields.frameUs
    this.frameSource = fields.frameSource
    this.mapStimulus = fields.mapStimulus
    this.mapRecording = fields.mapRecording
    this.mapRect = fields.mapRect
    this.mapFit = fields.mapFit
    this.scrStimulus = fields.scrStimulus
    this.scrRecording = fields.scrRecording
    this.scrLive = fields.scrLive
    this.scrValues = fields.scrValues
    this.crdRecording = fields.crdRecording
    this.crdCode = fields.crdCode
  }

  static empty(): MediaTable {
    return new MediaTable({
      fileName: [],
      fileMime: [],
      fileLength: EMPTY_F64,
      fileLive: EMPTY_U8,
      fileFrames: [],
      stimulus: EMPTY_U32,
      recording: EMPTY_U32,
      file: EMPTY_U32,
      startUs: EMPTY_F64,
      width: EMPTY_F64,
      height: EMPTY_F64,
      frameUs: EMPTY_F64,
      frameSource: EMPTY_U8,
      mapStimulus: EMPTY_U32,
      mapRecording: EMPTY_U32,
      mapRect: EMPTY_F64,
      mapFit: EMPTY_U8,
      scrStimulus: EMPTY_U32,
      scrRecording: EMPTY_U32,
      scrLive: EMPTY_U8,
      scrValues: EMPTY_F64,
      crdRecording: EMPTY_U32,
      crdCode: EMPTY_U8,
    })
  }

  /** Ids allocated so far: the next new row of each table takes this id. */
  get fileIds(): number {
    return this.fileName.length
  }
  get mediumIds(): number {
    return this.stimulus.length
  }
  get mappingIds(): number {
    return this.mapStimulus.length
  }
  get screenIds(): number {
    return this.scrRecording.length
  }
  get coordinatesIds(): number {
    return this.crdRecording.length
  }

  isFile(id: number): boolean {
    return id < this.fileLive.length && this.fileLive[id] === 1
  }
  isMedium(id: number): boolean {
    return id < this.stimulus.length && this.stimulus[id] !== NONE
  }
  isMapping(id: number): boolean {
    return id < this.mapStimulus.length && this.mapStimulus[id] !== NONE
  }
  isScreen(id: number): boolean {
    return id < this.scrLive.length && this.scrLive[id] === 1
  }
  isCoordinates(id: number): boolean {
    return id < this.crdCode.length && this.crdCode[id] !== 0
  }

  /** Whether the tables hold no live row. */
  get isEmpty(): boolean {
    return this.fileLive.every(v => v === 0) && this.stimulus.every(v => v === NONE) && this.mapStimulus.every(v => v === NONE) && this.scrLive.every(v => v === 0) && this.crdCode.every(v => v === 0)
  }

  /** The medium of (stimulus row, recording or SHARED), or NONE. */
  mediumAt(stimulus: number, recording: number): number {
    this.#media ??= new RowKeys(this.stimulus, this.recording)
    return this.#media.at(stimulus, recording)
  }

  /** The mapping of (stimulus row, recording or SHARED), or NONE. */
  mappingAt(stimulus: number, recording: number): number {
    this.#mappings ??= new RowKeys(this.mapStimulus, this.mapRecording)
    return this.#mappings.at(stimulus, recording)
  }

  /** The screen row of (stimulus row or EVERY, recording or SHARED), or NONE. */
  screenAt(stimulus: number, recording: number): number {
    if (!this.#screens) {
      this.#screens = new Map()
      for (let id = 0; id < this.scrLive.length; id++) if (this.scrLive[id] === 1) this.#screens.set(`${this.scrStimulus[id]} ${this.scrRecording[id]}`, id)
    }
    return this.#screens.get(`${stimulus} ${recording}`) ?? NONE
  }

  /** The live coordinates row of exactly this recording, or of SHARED; NONE without one. */
  coordinatesAt(recording: number): number {
    for (let id = 0; id < this.crdCode.length; id++) if (this.crdCode[id] !== 0 && this.crdRecording[id] === recording) return id
    return NONE
  }

  /** How a recording's coordinates count as typed: its own row, else the one for every recording; null where not typed. */
  coordinatesOf(recording: number): Coordinates | null {
    const own = this.coordinatesAt(recording)
    return this.coordinatesRecord(own !== NONE ? own : this.coordinatesAt(SHARED))?.coordinates ?? null
  }

  /** The live media of a stimulus row, shared and own, by id. */
  mediaOn(stimulus: number): number[] {
    const out: number[] = []
    for (let m = 0; m < this.stimulus.length; m++) if (this.stimulus[m] === stimulus) out.push(m)
    return out
  }

  /** The live mappings of a stimulus row, by id. */
  mappingsOn(stimulus: number): number[] {
    const out: number[] = []
    for (let m = 0; m < this.mapStimulus.length; m++) if (this.mapStimulus[m] === stimulus) out.push(m)
    return out
  }

  /** How many live media show the file. */
  usesOf(file: number): number {
    let n = 0
    for (let m = 0; m < this.stimulus.length; m++) if (this.stimulus[m] !== NONE && this.file[m] === file) n++
    return n
  }

  fileRecord(id: number): MediaFileRecord | null {
    return this.isFile(id) ? { name: this.fileName[id], mime: this.fileMime[id], lengthUs: this.fileLength[id], frames: this.fileFrames[id] ?? null } : null
  }

  mediumRecord(id: number): MediumRecord | null {
    if (!this.isMedium(id)) return null
    const source = this.frameSource[id]
    return {
      stimulus: this.stimulus[id],
      recording: this.recording[id],
      file: this.file[id],
      startUs: this.startUs[id],
      width: this.width[id],
      height: this.height[id],
      frameUs: this.frameUs[id],
      frameSource: source === STILL ? null : (FRAME_SOURCES[source - 1] ?? null),
    }
  }

  mappingRecord(id: number): MappingRecord | null {
    if (!this.isMapping(id)) return null
    const r = this.mapRect
    return { stimulus: this.mapStimulus[id], recording: this.mapRecording[id], fit: FITS[this.mapFit[id]] ?? 'custom', x: r[id * 4], y: r[id * 4 + 1], width: r[id * 4 + 2], height: r[id * 4 + 3] }
  }

  screenRecord(id: number): ScreenRecord | null {
    if (!this.isScreen(id)) return null
    const v = this.scrValues
    const at = id * SCREEN_VALUES
    return {
      stimulus: this.scrStimulus[id],
      recording: this.scrRecording[id],
      widthPx: v[at],
      heightPx: v[at + 1],
      widthMm: v[at + 2],
      heightMm: v[at + 3],
      distanceMm: v[at + 4],
    }
  }

  coordinatesRecord(id: number): CoordinatesRecord | null {
    const coordinates = this.isCoordinates(id) ? COORDINATES[this.crdCode[id] - 1] : undefined
    return coordinates ? { recording: this.crdRecording[id], coordinates } : null
  }

  /** The live file a medium shows, or NONE. */
  fileOf(medium: number): number {
    if (!this.isMedium(medium)) return NONE
    const f = this.file[medium]
    return this.isFile(f) ? f : NONE
  }

  /** The kind of a live file, or null. */
  kindOfFile(file: number): MediaKind | null {
    return this.isFile(file) ? mediaKindOf({ type: this.fileMime[file], name: this.fileName[file] }) : null
  }

  /**
   * The medium and the mapping that places it, as plain values, on a screen
   * of `screen` px (null where unknown: the rules that need it put the
   * medium at its own pixels, top left, or nowhere where the screen was
   * said not to be known, `unknown`); null for no medium.
   */
  shown(medium: number, mapping: number, screen: ScreenPx | null, unknown = false): ShownMedium | null {
    const rec = this.mediumRecord(medium)
    if (!rec) return null
    const file = this.fileOf(medium)
    const placed = this.mappingRecord(mapping)
    const fit = placed ? placed.fit : null
    const unplaced = fit === 'unknown' || (unknown && screen === null && fit !== null && needsScreen(fit))
    const rect = placed && fit === 'custom' ? { x: placed.x, y: placed.y, width: placed.width, height: placed.height } : null
    return {
      medium,
      mapping: placed ? mapping : NONE,
      fit,
      file,
      kind: this.kindOfFile(file),
      name: file === NONE ? '' : this.fileName[file],
      width: rec.width,
      height: rec.height,
      region: unplaced ? null : placedRegion(fit ?? 'corner', rect, rec.width, rec.height, screen),
      unplaced,
      startUs: rec.startUs,
      timed: rec.frameSource !== null,
      frameUs: rec.frameUs,
      frameSource: rec.frameSource,
      lengthUs: file === NONE ? Number.NaN : this.fileLength[file],
      frames: file === NONE ? null : (this.fileFrames[file] ?? null),
    }
  }

  /** The tables with `patch` made. */
  apply(patch: MediaPatch): MediaTable {
    let { fileName, fileMime, fileLength, fileLive, fileFrames, stimulus, recording, file, startUs, width, height, frameUs, frameSource, mapStimulus, mapRecording, mapRect, mapFit } = this
    let { scrStimulus, scrRecording, scrLive, scrValues, crdRecording, crdCode } = this
    if (patch.files && patch.files.length > 0) {
      const size = Math.max(fileName.length, ...patch.files.map(c => c.id + 1))
      const names = [...fileName]
      const mimes = [...fileMime]
      const frames = [...fileFrames]
      while (names.length < size) {
        names.push('')
        mimes.push('')
      }
      while (frames.length < size) frames.push(null)
      fileLength = grown(fileLength, size, Number.NaN)
      fileLive = grown(fileLive, size, 0)
      for (const { id, row } of patch.files) {
        fileLive[id] = row ? 1 : 0
        frames[id] = row ? row.frames : null
        if (!row) continue
        names[id] = row.name
        mimes[id] = row.mime
        fileLength[id] = row.lengthUs
      }
      fileName = names
      fileMime = mimes
      fileFrames = frames
    }
    if (patch.media && patch.media.length > 0) {
      const size = Math.max(stimulus.length, ...patch.media.map(c => c.id + 1))
      stimulus = grown(stimulus, size, NONE)
      recording = grown(recording, size, SHARED)
      file = grown(file, size, NONE)
      startUs = grown(startUs, size, 0)
      width = grown(width, size, Number.NaN)
      height = grown(height, size, Number.NaN)
      frameUs = grown(frameUs, size, Number.NaN)
      frameSource = grown(frameSource, size, STILL)
      for (const { id, row } of patch.media) {
        stimulus[id] = row ? row.stimulus : NONE
        if (!row) continue
        recording[id] = row.recording
        file[id] = row.file
        startUs[id] = row.startUs
        width[id] = row.width
        height[id] = row.height
        frameUs[id] = row.frameUs
        frameSource[id] = row.frameSource === null ? STILL : FRAME_SOURCES.indexOf(row.frameSource) + 1
      }
    }
    if (patch.mappings && patch.mappings.length > 0) {
      const size = Math.max(mapStimulus.length, ...patch.mappings.map(c => c.id + 1))
      mapStimulus = grown(mapStimulus, size, NONE)
      mapRecording = grown(mapRecording, size, SHARED)
      mapRect = grown(mapRect, size * 4, Number.NaN)
      mapFit = grown(mapFit, size, 0)
      for (const { id, row } of patch.mappings) {
        mapStimulus[id] = row ? row.stimulus : NONE
        if (!row) continue
        mapRecording[id] = row.recording
        mapFit[id] = FITS.indexOf(row.fit)
        mapRect.set(row.fit === 'custom' ? [row.x, row.y, row.width, row.height] : [Number.NaN, Number.NaN, Number.NaN, Number.NaN], id * 4)
      }
    }
    if (patch.screens && patch.screens.length > 0) {
      const size = Math.max(scrRecording.length, ...patch.screens.map(c => c.id + 1))
      scrStimulus = grown(scrStimulus, size, EVERY)
      scrRecording = grown(scrRecording, size, SHARED)
      scrLive = grown(scrLive, size, 0)
      scrValues = grown(scrValues, size * SCREEN_VALUES, Number.NaN)
      for (const { id, row } of patch.screens) {
        scrLive[id] = row ? 1 : 0
        if (!row) continue
        scrStimulus[id] = row.stimulus
        scrRecording[id] = row.recording
        scrValues.set([row.widthPx, row.heightPx, row.widthMm, row.heightMm, row.distanceMm], id * SCREEN_VALUES)
      }
    }
    if (patch.coordinates && patch.coordinates.length > 0) {
      const size = Math.max(crdRecording.length, ...patch.coordinates.map(c => c.id + 1))
      crdRecording = grown(crdRecording, size, SHARED)
      crdCode = grown(crdCode, size, 0)
      for (const { id, row } of patch.coordinates) {
        crdCode[id] = row ? COORDINATES.indexOf(row.coordinates) + 1 : 0
        if (row) crdRecording[id] = row.recording
      }
    }
    return new MediaTable({
      fileName,
      fileMime,
      fileLength,
      fileLive,
      fileFrames,
      stimulus,
      recording,
      file,
      startUs,
      width,
      height,
      frameUs,
      frameSource,
      mapStimulus,
      mapRecording,
      mapRect,
      mapFit,
      scrStimulus,
      scrRecording,
      scrLive,
      scrValues,
      crdRecording,
      crdCode,
    })
  }
}

/** The transform from gaze coordinates into the medium's own pixels; identity without one. */
export function transformOf(shown: ShownMedium | null): MediumTransform {
  return shown?.region ? regionTransform(shown.region, shown.width, shown.height) : IDENTITY_TRANSFORM
}

/** Where the medium's picture sits in gaze coordinates while it shows a file; null otherwise (plots frame the data then). */
export const pictureRegion = (shown: ShownMedium | null): Rect | null => (shown && shown.file !== NONE ? shown.region : null)

/** Whether a medium's extent is known: Outside can be told from on it. */
export const hasExtent = (shown: ShownMedium | null): shown is ShownMedium => !!shown && Number.isFinite(shown.width) && Number.isFinite(shown.height)

/**
 * The medium's extent in its own pixels: [0, width) x [0, height). Without a
 * medium of known size every point at or right of and below the gaze origin
 * is on it.
 */
export function extentOf(shown: ShownMedium | null): { width: number; height: number } {
  return hasExtent(shown) ? { width: shown.width, height: shown.height } : { width: Number.MAX_VALUE, height: Number.MAX_VALUE }
}

/** The patch that takes `patch` back on `table` as it is before `patch` applies; a file brings back its bytes. */
export function inverseMediaPatch(table: MediaTable, patch: MediaPatch, blobOf: (file: number) => Blob | null): MediaPatch {
  return {
    ...(patch.files
      ? {
          files: patch.files.map(({ id }) => {
            const blob = blobOf(id)
            return { id, row: table.fileRecord(id), ...(blob ? { blob } : {}) }
          }),
        }
      : {}),
    ...(patch.media ? { media: patch.media.map(({ id }) => ({ id, row: table.mediumRecord(id) })) } : {}),
    ...(patch.mappings ? { mappings: patch.mappings.map(({ id }) => ({ id, row: table.mappingRecord(id) })) } : {}),
    ...(patch.screens ? { screens: patch.screens.map(({ id }) => ({ id, row: table.screenRecord(id) })) } : {}),
    ...(patch.coordinates ? { coordinates: patch.coordinates.map(({ id }) => ({ id, row: table.coordinatesRecord(id) })) } : {}),
  }
}

// ── Files: positions as pointers, trailing elements a later build may add ──

/**
 * The tables as `workspace.json` holds them, each absent when empty:
 * - `mediaFiles`: `[name, mime, lengthUs | null]`
 * - `media`: `[stimulus row, recording | -1, file position | -1, startUs, width | null, height | null, frameUs | null, frameSource | null]`
 * - `mappings`: `[stimulus row, recording | -1, x | null, y | null, width | null, height | null, rule]`, the rectangle the custom rule's;
 *   a row without a rule, written by a build before rules, is a custom rectangle
 * - `screens`: `[stimulus row | -1, recording | -1, width px, height px, width mm, height mm, distance mm]`, a value null where not typed
 * - `coordinates`: `[recording | -1, how they count]`, a name of {@link COORDINATES}
 * - `mediaFrames`: the descriptor of the entry holding every file's frame
 *   runs ({@link MEDIA_FRAMES_PATH}); on open, the columns read from it.
 *
 * A row may carry trailing elements a later build added; this build ignores
 * them. Later entries refer to a file by name or fingerprint, never by
 * position: positions are rewritten on every save.
 */
export interface MediaForm {
  mediaFiles?: [string, string, number | null][]
  media?: [number, number, number, number, number | null, number | null, number | null, FrameSource | null][]
  mappings?: [number, number, number | null, number | null, number | null, number | null, Fit][]
  screens?: [number, number, number | null, number | null, number | null, number | null, number | null][]
  coordinates?: [number, Coordinates][]
  mediaFrames?: EntryDescriptor
}

/** The entry holding the files' frame runs. */
export const MEDIA_FRAMES_PATH = 'media/frames.bin'
const MEDIA_FRAMES_LAYOUT = 'media-frames'

/** Every written file's frame runs as one table, rows by file position and then time. */
export interface MediaFramesColumns {
  file: Uint32Array
  startUs: Float64Array
  stepUs: Float64Array
  count: Uint32Array
}

const FRAME_COLUMNS = [
  { name: 'file', type: 'u32', unit: 'id' },
  { name: 'startUs', type: 'f64', unit: 'us' },
  { name: 'stepUs', type: 'f64', unit: 'us' },
  { name: 'count', type: 'u32', unit: '' },
] as const

/** The frame runs read from their entry through its descriptor, as views of `bytes`. Throws on a damaged entry. */
export function unpackMediaFrames(descriptor: EntryDescriptor, bytes: ArrayBuffer): MediaFramesColumns {
  if (descriptor.layout !== MEDIA_FRAMES_LAYOUT) throw new Error('Invalid workspace file: the frame times are not a frame table')
  const column = (name: (typeof FRAME_COLUMNS)[number]['name']) => {
    const spec = FRAME_COLUMNS.find(c => c.name === name)
    const d = descriptor.columns.find(c => c.name === name)
    if (!spec || !d || d.type !== spec.type) throw new Error('Invalid workspace file: the frame times are damaged')
    return viewColumn(d.type, bytes, d.offset, descriptor.rows)
  }
  const [file, startUs, stepUs, count] = [column('file'), column('startUs'), column('stepUs'), column('count')]
  if (!(file instanceof Uint32Array && startUs instanceof Float64Array && stepUs instanceof Float64Array && count instanceof Uint32Array)) {
    throw new Error('Invalid workspace file: the frame times are damaged')
  }
  return { file, startUs, stepUs, count }
}

const isFramesColumns = (v: unknown): v is MediaFramesColumns =>
  typeof v === 'object' &&
  v !== null &&
  Reflect.get(v, 'file') instanceof Uint32Array &&
  Reflect.get(v, 'startUs') instanceof Float64Array &&
  Reflect.get(v, 'stepUs') instanceof Float64Array &&
  Reflect.get(v, 'count') instanceof Uint32Array

const orNull = (v: number): number | null => (Number.isFinite(v) ? v : null)
const fromNull = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN)
const refOf = (v: number, at: Int32Array): number => (v === NONE ? -1 : (at[v] ?? -1))

/**
 * The tables as a file: live rows only, in id order. `fileAt` maps a live
 * file id to its position (-1 for none), the `media/<position>.<ext>` entry
 * it is written under; `mediumAt` likewise for media. `frames` is the entry
 * of the files' frame runs, which `form.mediaFrames` describes; null when no
 * file has runs.
 */
export function writeMedia(table: MediaTable): { form: MediaForm; fileAt: Int32Array; mediumAt: Int32Array; frames: Blob | null } {
  const fileAt = new Int32Array(table.fileIds).fill(-1)
  const mediumAt = new Int32Array(table.mediumIds).fill(-1)
  const form: MediaForm = {}
  const files: NonNullable<MediaForm['mediaFiles']> = []
  let runs = 0
  for (let f = 0; f < table.fileIds; f++) {
    if (!table.isFile(f)) continue
    fileAt[f] = files.length
    files.push([table.fileName[f], table.fileMime[f], orNull(table.fileLength[f])])
    runs += table.fileFrames[f]?.count.length ?? 0
  }
  let frames: Blob | null = null
  if (runs > 0) {
    const columns: MediaFramesColumns = { file: new Uint32Array(runs), startUs: new Float64Array(runs), stepUs: new Float64Array(runs), count: new Uint32Array(runs) }
    let at = 0
    for (let f = 0; f < table.fileIds; f++) {
      const r = table.isFile(f) ? table.fileFrames[f] : null
      if (!r) continue
      columns.file.fill(fileAt[f], at, at + r.count.length)
      columns.startUs.set(r.startUs, at)
      columns.stepUs.set(r.stepUs, at)
      columns.count.set(r.count, at)
      at += r.count.length
    }
    const packed = packColumns(FRAME_COLUMNS.map(c => ({ ...c, values: columns[c.name] })))
    form.mediaFrames = { path: MEDIA_FRAMES_PATH, owner: {}, layout: MEDIA_FRAMES_LAYOUT, version: 1, rows: runs, columns: packed.columns }
    frames = packed.bytes
  }
  const media: NonNullable<MediaForm['media']> = []
  for (let m = 0; m < table.mediumIds; m++) {
    const r = table.mediumRecord(m)
    if (!r) continue
    mediumAt[m] = media.length
    media.push([r.stimulus, r.recording === SHARED ? -1 : r.recording, refOf(table.fileOf(m), fileAt), r.startUs, orNull(r.width), orNull(r.height), orNull(r.frameUs), r.frameSource])
  }
  const mappings: NonNullable<MediaForm['mappings']> = []
  for (let m = 0; m < table.mappingIds; m++) {
    const r = table.mappingRecord(m)
    if (r) mappings.push([r.stimulus, r.recording === SHARED ? -1 : r.recording, orNull(r.x), orNull(r.y), orNull(r.width), orNull(r.height), r.fit])
  }
  const screens: NonNullable<MediaForm['screens']> = []
  for (let id = 0; id < table.screenIds; id++) {
    const r = table.screenRecord(id)
    if (r) screens.push([r.stimulus === EVERY ? -1 : r.stimulus, r.recording === SHARED ? -1 : r.recording, orNull(r.widthPx), orNull(r.heightPx), orNull(r.widthMm), orNull(r.heightMm), orNull(r.distanceMm)])
  }
  const coordinates: NonNullable<MediaForm['coordinates']> = []
  for (let id = 0; id < table.coordinatesIds; id++) {
    const r = table.coordinatesRecord(id)
    if (r) coordinates.push([r.recording === SHARED ? -1 : r.recording, r.coordinates])
  }
  if (files.length > 0) form.mediaFiles = files
  if (media.length > 0) form.media = media
  if (mappings.length > 0) form.mappings = mappings
  if (screens.length > 0) form.screens = screens
  if (coordinates.length > 0) form.coordinates = coordinates
  return { form, fileAt, mediumAt, frames }
}

const isIndex = (v: unknown, size: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= -1 && v < size
const listOf = (v: unknown, what: string): unknown[] => {
  if (v === undefined) return []
  if (!Array.isArray(v)) throw new Error(`${what} is not a list`)
  return v
}
const rowOf = (v: unknown, length: number, what: string): unknown[] => {
  if (!Array.isArray(v) || v.length < length) throw new Error(`a row of ${what} is too short`)
  return v
}
const finite = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what} is not a number`)
  return v
}

/** Each file's runs from the written table, by file position: views of its columns. */
function framesByFile(form: unknown, files: number): (FrameRuns | null)[] {
  const out: (FrameRuns | null)[] = new Array(files).fill(null)
  if (form === undefined) return out
  if (!isFramesColumns(form)) throw new Error('the frame times of the videos are missing')
  const { file, startUs, stepUs, count } = form
  for (let a = 0; a < file.length; ) {
    let b = a + 1
    while (b < file.length && file[b] === file[a]) b++
    if (file[a] >= files || out[file[a]]) throw new Error('the frame times name no file')
    out[file[a]] = { startUs: startUs.subarray(a, b), stepUs: stepUs.subarray(a, b), count: count.subarray(a, b) }
    a = b
  }
  return out
}

/**
 * The tables from their file form: ids are positions. `stimuli` and
 * `recordings` bound the rows a medium or a mapping may name. Throws on a
 * malformed form, and on two rows of one key in a table.
 */
export function readMedia(form: { mediaFiles?: unknown; media?: unknown; mappings?: unknown; screens?: unknown; coordinates?: unknown; mediaFrames?: unknown }, stimuli: number, recordings: number): MediaTable {
  const files = listOf(form.mediaFiles, 'mediaFiles')
  const media = listOf(form.media, 'media')
  const mappings = listOf(form.mappings, 'mappings')
  const screens = listOf(form.screens, 'screens')
  const coordinates = listOf(form.coordinates, 'coordinates')
  const frames = framesByFile(form.mediaFrames, files.length)
  const key = (s: unknown, r: unknown, what: string): [number, number] => {
    if (!isIndex(s, stimuli) || s < 0) throw new Error(`${what} names no stimulus`)
    if (!isIndex(r, recordings)) throw new Error(`${what} names no recording`)
    return [s, r === -1 ? SHARED : r]
  }
  const patch: MediaPatch = {
    files: files.map((v, id) => {
      const row = rowOf(v, 2, 'mediaFiles')
      if (typeof row[0] !== 'string' || typeof row[1] !== 'string') throw new Error('a media file has no name or type')
      return { id, row: { name: row[0], mime: row[1], lengthUs: fromNull(row[2]), frames: frames[id] } }
    }),
    media: media.map((v, id) => {
      const row = rowOf(v, 8, 'media')
      const [stimulus, recording] = key(row[0], row[1], 'a medium')
      if (!isIndex(row[2], files.length)) throw new Error('a medium names no file')
      const source = row[7]
      if (source !== null && !FRAME_SOURCES.includes(source as FrameSource)) throw new Error('a medium has an unknown frame source')
      return {
        id,
        row: {
          stimulus,
          recording,
          file: row[2] === -1 ? NONE : row[2],
          startUs: finite(row[3], 'a medium start'),
          width: fromNull(row[4]),
          height: fromNull(row[5]),
          frameUs: fromNull(row[6]),
          frameSource: source === null ? null : (source as FrameSource),
        },
      }
    }),
    mappings: mappings.map((v, id) => {
      const row = rowOf(v, 6, 'mappings')
      const [stimulus, recording] = key(row[0], row[1], 'a mapping')
      // A row written before rules were kept is a rectangle: the custom rule's.
      const fit = FITS.find(f => f === (row[6] ?? 'custom'))
      if (!fit) throw new Error('a mapping has an unknown rule')
      const custom = fit === 'custom'
      const value = (u: unknown) => (custom ? finite(u, 'a mapping') : Number.NaN)
      return { id, row: { stimulus, recording, fit, x: value(row[2]), y: value(row[3]), width: value(row[4]), height: value(row[5]) } }
    }),
    screens: screens.map((v, id) => {
      const row = rowOf(v, 7, 'screens')
      if (!isIndex(row[0], stimuli)) throw new Error('a screen names no stimulus')
      if (!isIndex(row[1], recordings)) throw new Error('a screen names no recording')
      return {
        id,
        row: {
          stimulus: row[0] === -1 ? EVERY : row[0],
          recording: row[1] === -1 ? SHARED : row[1],
          widthPx: fromNull(row[2]),
          heightPx: fromNull(row[3]),
          widthMm: fromNull(row[4]),
          heightMm: fromNull(row[5]),
          distanceMm: fromNull(row[6]),
        },
      }
    }),
    coordinates: coordinates.map((v, id) => {
      const row = rowOf(v, 2, 'coordinates')
      if (!isIndex(row[0], recordings)) throw new Error('gaze coordinates name no recording')
      const how = COORDINATES.find(c => c === row[1])
      if (!how) throw new Error('gaze coordinates count in an unknown way')
      return { id, row: { recording: row[0] === -1 ? SHARED : row[0], coordinates: how } }
    }),
  }
  const table = MediaTable.empty().apply(patch)
  const once = (keys: readonly (string | null)[], what: string) => {
    const live = keys.filter(k => k !== null)
    if (new Set(live).size < live.length) throw new Error(what)
  }
  const keyOf = ({ row }: { row: { stimulus: number; recording: number } | null }) => (row ? `${row.stimulus} ${row.recording}` : null)
  once((patch.media ?? []).map(keyOf), 'a stimulus has two media for one recording')
  once((patch.mappings ?? []).map(keyOf), 'a stimulus has two mappings for one recording')
  once((patch.screens ?? []).map(keyOf), 'a stimulus has two screens for one recording')
  once((patch.coordinates ?? []).map(({ row }) => (row ? String(row.recording) : null)), 'a recording has two kinds of gaze coordinates')
  return table
}
