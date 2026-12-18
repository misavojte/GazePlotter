import { FIXATION_CATEGORY_ID } from '$lib/data/binary/schema'
import { cellRecordingTable, readRows, US_PER_MS } from '$lib/data/evidence/store'
import type { Evidence, GazeFrame } from '$lib/data/evidence/types'
import { NONE, type PartTable } from '$lib/data/parts/table'
import { SHARED, type MediaTable, type ShownMedium } from '$lib/data/media/table'
import { hasVisualAngle, pxPerDegree, readingOf, resolvePicture, resolveScreen, surfacePx, toOwnFrame, trackedOf, typedRows, unitsOf, type Reading, type Surface, type Tracked, type Unframed, type Units } from '$lib/data/media/screens'
import type { ScreenPx } from '$lib/data/media/placement'

/**
 * The evidence as plots and metrics read it: per (stimulus, participant)
 * cell, the rows of the recording's section on that stimulus, with times as
 * Float64 milliseconds from the section's start. A cell is a pair of items:
 * the evidence stays per imported row, and the cell gathers the one
 * (stimulus row, participant row) pair of the two items that holds a
 * recording (a join is refused when two would). Any row addresses its
 * item's cell; the item's id is its lowest row. Derived from the evidence
 * and the two libraries at load and after every join or own; never saved,
 * never in undo.
 *
 * Rows are the evidence's own rows: `category`, `x` and `y` are its
 * columns. Only the times are converted, to the cell's clock, and the gaze
 * points of a recording whose coordinates start elsewhere than the top left
 * or count a share of the screen (as typed): those are moved
 * into GazePlotter's frame, in copies of `x` and `y` made only then. Each
 * cell's surface is resolved once here (`screens.ts`); a change to a
 * screen or coordinates row builds the view anew. Each recording is first narrowed to the run of one unit
 * set (`readRows`: GazePlotter's derived rows where present, else the
 * import's), so within a cell rows are in time order and each row lies in
 * one cell.
 */
export class CellView {
  readonly stimuliCount: number
  readonly participantCount: number
  /** Per evidence row, its start and end in ms on its cell's clock. */
  readonly startMs: Float64Array
  readonly endMs: Float64Array
  /** Per evidence row, its eye-movement category id. */
  readonly category: Uint32Array
  /** Per evidence row, its gaze point; NaN where none. Null when the source carried no gaze points. */
  readonly x: Float32Array | null
  readonly y: Float32Array | null
  /** Whether the gaze point columns exist (some rows may still lack a point). */
  readonly hasSpatialData: boolean
  /** Per cell, [first row, end row) of its rows. */
  private readonly table: Uint32Array
  /** Per cell, the recording holding it, or -1. */
  private readonly recordings: Int32Array
  /** Per cell, the stimulus row whose section it reads, or -1. */
  private readonly sources: Int32Array
  /** Per cell, the section's start on its recording's clock, µs (0 on a cell clock). */
  private readonly origins: Float64Array
  /** Per cell, the end of its section on the cell clock, µs: the section's end, or a row's where one ends later. */
  private readonly ends: Float64Array
  /** Per stimulus row and participant row, its item: the row a cell is addressed by. */
  private readonly stimulusItem: Uint32Array
  private readonly participantItem: Uint32Array
  /** The participant items in id order, each once: every other participant row addresses the cell of its item. */
  readonly participantItems: Uint32Array
  /**
   * Per cell, the medium it reads, NONE without one: its recording's own
   * medium (keyed by the stimulus row holding the recording, so a join and
   * Make it its own move nothing), else its item's lead (lowest) row's
   * shared medium. The other rows' shared media are kept, unread, and come
   * back when a row is made its own. Refilled in place by {@link fillMedia}, so the view's identity, and
   * every cache keyed on it, survive a media change.
   */
  readonly medium: Uint32Array
  /** Per cell, the mapping that places its medium, NONE for the medium's own pixels; found by the same rule. */
  readonly mapping: Uint32Array
  /** Per recording, where its gaze coordinates live (`GazeFrame`): `picture`, an export mapped it onto its stimulus's picture, on no screen. */
  readonly frames: readonly GazeFrame[]
  /** Per recording, what its tracker recorded of the screen and the eyes. */
  readonly trackers: readonly Tracked[]
  /** Per recording, how its gaze coordinates are read. */
  readonly readings: readonly Reading[]
  /** Per recording whose file does not state its coordinates, what its values can count in; null for the others, or without a position. */
  readonly units: readonly (Units | null)[]
  /** Per cell, the surface its gaze was measured on; null where no recording holds it. Cells on one screen share one object. */
  private readonly surfaces: (Surface | null)[]
  /** Cells whose gaze is not in GazePlotter's frame, and why: their positions keep their own unit and origin, and hold no visual angle. */
  private readonly unframed = new Map<number, Unframed>()
  /** The rows that are fixations, cell after cell, in time order. */
  readonly fixationIndex: Uint32Array
  /** Per cell, [first, end) into `fixationIndex`. */
  private readonly fixationTable: Uint32Array

  constructor(evidence: Evidence, stimuli: PartTable, participants: PartTable, media: MediaTable) {
    const stimuliCount = stimuli.partIds
    const participantCount = participants.partIds
    this.stimuliCount = stimuliCount
    this.participantCount = participantCount
    this.medium = new Uint32Array(stimuliCount * participantCount).fill(NONE)
    this.mapping = new Uint32Array(stimuliCount * participantCount).fill(NONE)
    this.stimulusItem = stimuli.partItem
    this.participantItem = participants.partItem
    this.participantItems = Uint32Array.from({ length: participantCount }, (_, p) => p).filter(p => participants.partItem[p] === p)
    const seg = evidence.segments
    const rows = seg.startUs.length
    this.category = seg.category
    this.hasSpatialData = seg.x !== null && seg.y !== null
    const samples = new Map(evidence.samples.map(record => [record.recording, record]))
    this.frames = evidence.recordings.map(rec => rec.frame)
    this.trackers = evidence.recordings.map((_, id) => trackedOf(samples.get(id) ?? null))
    this.readings = evidence.recordings.map((rec, id) => readingOf(rec.frame, samples.has(id), media, id))
    const moved = seg.x !== null && seg.y !== null && this.readings.some(reading => reading.coordinates !== 'px-top-left')
    this.x = moved && seg.x ? seg.x.slice() : seg.x
    this.y = moved && seg.y ? seg.y.slice() : seg.y
    this.startMs = new Float64Array(rows)
    this.endMs = new Float64Array(rows)
    const byRow = cellRecordingTable(evidence, stimuliCount, participantCount)
    this.recordings = new Int32Array(stimuliCount * participantCount).fill(-1)
    this.sources = new Int32Array(stimuliCount * participantCount).fill(-1)
    this.origins = new Float64Array(stimuliCount * participantCount)
    this.ends = new Float64Array(stimuliCount * participantCount)
    this.table = new Uint32Array(stimuliCount * participantCount * 2)
    // Gather: the one row pair of each item pair holding a recording.
    const stimulusRows = stimuli.members
    const participantRows = participants.members
    for (const si of stimuli.order) {
      for (const pi of participants.order) {
        let found = -1
        for (let a = stimulusRows.start[si]; a < stimulusRows.start[si + 1] && found < 0; a++) {
          const s = stimulusRows.parts[a]
          for (let b = participantRows.start[pi]; b < participantRows.start[pi + 1]; b++) {
            const id = byRow[s * participantCount + participantRows.parts[b]]
            if (id >= 0) {
              found = id
              this.sources[si * participantCount + pi] = s
              break
            }
          }
        }
        this.recordings[si * participantCount + pi] = found
      }
    }

    const read = readRows(evidence)
    let fixations = 0
    for (let i = 0; i < rows; i++) if (seg.category[i] === FIXATION_CATEGORY_ID) fixations++
    const fixationIndex = new Uint32Array(fixations)
    this.fixationTable = new Uint32Array(stimuliCount * participantCount * 2)
    let f = 0

    for (let s = 0; s < stimuliCount; s++) {
      for (let p = 0; p < participantCount; p++) {
        const cell = s * participantCount + p
        const id = this.recordings[cell]
        this.fixationTable[cell * 2] = f
        if (id < 0) {
          this.fixationTable[cell * 2 + 1] = f
          continue
        }
        const recording = evidence.recordings[id]
        const source = this.sources[cell]
        const section = recording.sections.find(x => x.stimulus === source)
        let r0 = read[id * 2]
        let r1 = read[id * 2 + 1]
        const originUs = recording.clock === 'cell' || !section ? 0 : section.startUs
        this.origins[cell] = originUs
        if (recording.clock === 'device' && section) {
          // The units overlapping the section: a run of a time-ordered recording.
          while (r0 < r1 && seg.endUs[r0] <= section.startUs) r0++
          let end = r0
          while (end < r1 && seg.startUs[end] < section.endUs) end++
          r1 = end
        }
        this.table[cell * 2] = r0
        this.table[cell * 2 + 1] = r1
        let endUs = section ? section.endUs - originUs : 0
        for (let i = r0; i < r1; i++) {
          this.startMs[i] = (seg.startUs[i] - originUs) / US_PER_MS
          this.endMs[i] = (seg.endUs[i] - originUs) / US_PER_MS
          if (seg.endUs[i] - originUs > endUs) endUs = seg.endUs[i] - originUs
          if (seg.category[i] === FIXATION_CATEGORY_ID) fixationIndex[f++] = i
        }
        this.fixationTable[cell * 2 + 1] = f
        this.ends[cell] = endUs
      }
    }
    this.fixationIndex = fixationIndex.subarray(0, f)
    // Each recording's screens, one object per typed row it meets.
    this.surfaces = new Array(stimuliCount * participantCount).fill(null)
    const resolved = new Map<string, Surface>()
    const ranges: [number, number][][] = evidence.recordings.map(() => [])
    for (let cell = 0; cell < this.recordings.length; cell++) {
      const id = this.recordings[cell]
      if (id < 0) continue
      ranges[id].push([this.table[cell * 2], this.table[cell * 2 + 1]])
      if (this.frames[id] === 'picture') continue
      const rows = typedRows(media, this.sources[cell], id)
      const key = `${id} ${rows.stated ? `${rows.stated.stimulus} ${rows.stated.recording}` : ''}`
      const surface = resolved.get(key) ?? resolveScreen(this.trackers[id], rows)
      resolved.set(key, surface)
      this.surfaces[cell] = surface
    }
    const { x, y } = this
    this.units = this.readings.map((reading, id) => (x && y && reading.from !== 'file' && this.frames[id] === 'unknown' && seg.x && seg.y ? unitsOf(seg.x, seg.y, ranges[id]) : null))
    if (x && y) {
      for (let cell = 0; cell < this.recordings.length; cell++) {
        const id = this.recordings[cell]
        const surface = this.surfaces[cell]
        if (id < 0 || !surface) continue
        const { coordinates, from } = this.readings[id]
        const units = this.units[id]
        if (from === null) {
          if (units !== null && units !== 'px') this.unframed.set(cell, 'start')
        } else if (!toOwnFrame(coordinates, surfacePx(surface), x, y, this.table[cell * 2], this.table[cell * 2 + 1])) this.unframed.set(cell, 'size')
      }
    }
    this.fillMedia(media)
  }

  /** Reads each cell's medium and mapping off `media` anew, in place, and the surface of gaze mapped onto a picture, which is its medium. */
  fillMedia(media: MediaTable): void {
    const P = this.participantCount
    for (let s = 0; s < this.stimuliCount; s++) {
      // A cell is addressed by its items: `s` is a lead row when the cell exists.
      const shared = media.mediumAt(s, SHARED)
      const placed = media.mappingAt(s, SHARED)
      for (let p = 0; p < P; p++) {
        const cell = s * P + p
        const recording = this.recordings[cell]
        const row = this.sources[cell]
        const own = recording >= 0 ? media.mediumAt(row, recording) : NONE
        const ownMapping = recording >= 0 ? media.mappingAt(row, recording) : NONE
        this.medium[cell] = own !== NONE ? own : shared
        // Gaze mapped onto the picture is in its pixels already: nothing places it.
        const mapped = recording >= 0 && this.frames[recording] === 'picture'
        this.mapping[cell] = mapped ? NONE : ownMapping !== NONE ? ownMapping : placed
        if (!mapped) continue
        const medium = media.mediumRecord(this.medium[cell])
        this.surfaces[cell] = resolvePicture(medium && { width: medium.width, height: medium.height }, typedRows(media, row, recording).stated)
      }
    }
  }

  /** The cell of the items holding these rows, or -1. */
  private at(stimulus: number, participant: number): number {
    if (stimulus < 0 || stimulus >= this.stimuliCount || participant < 0 || participant >= this.participantCount) return -1
    const s = this.stimulusItem[stimulus]
    const p = this.participantItem[participant]
    return s < this.stimuliCount && p < this.participantCount ? s * this.participantCount + p : -1
  }

  /** The cell's first row; equal to {@link rowEnd} when it has none. */
  rowStart(stimulus: number, participant: number): number {
    const cell = this.at(stimulus, participant)
    return cell < 0 ? 0 : this.table[cell * 2]
  }

  rowEnd(stimulus: number, participant: number): number {
    const cell = this.at(stimulus, participant)
    return cell < 0 ? 0 : this.table[cell * 2 + 1]
  }

  /** [startIndex, endIndex) of the cell's rows. */
  range(stimulus: number, participant: number): { startIndex: number; endIndex: number } {
    return { startIndex: this.rowStart(stimulus, participant), endIndex: this.rowEnd(stimulus, participant) }
  }

  /** [startIndex, endIndex) into {@link fixationIndex} for the cell's fixations. */
  fixationRange(stimulus: number, participant: number): { startIndex: number; endIndex: number } {
    const cell = this.at(stimulus, participant)
    if (cell < 0) return { startIndex: 0, endIndex: 0 }
    return { startIndex: this.fixationTable[cell * 2], endIndex: this.fixationTable[cell * 2 + 1] }
  }

  count(stimulus: number, participant: number): number {
    return this.rowEnd(stimulus, participant) - this.rowStart(stimulus, participant)
  }

  /** The recording holding the cell, or -1. */
  recording(stimulus: number, participant: number): number {
    const cell = this.at(stimulus, participant)
    return cell < 0 ? -1 : this.recordings[cell]
  }

  /** The stimulus item (its id: its lowest row) a stimulus row counts for. */
  stimulusOf(row: number): number {
    return row >= 0 && row < this.stimuliCount ? this.stimulusItem[row] : row
  }

  /** The participant item a participant row counts for. */
  participantOf(row: number): number {
    return row >= 0 && row < this.participantCount ? this.participantItem[row] : row
  }

  /** The stimulus row whose section the cell reads, or -1. */
  sourceStimulus(stimulus: number, participant: number): number {
    const cell = this.at(stimulus, participant)
    return cell < 0 ? -1 : this.sources[cell]
  }

  /** The medium the cell reads, NONE without one. */
  mediumOf(stimulus: number, participant: number): number {
    const cell = this.at(stimulus, participant)
    return cell < 0 ? NONE : this.medium[cell]
  }

  /** The mapping of the cell's medium, NONE for its own pixels. */
  mappingOf(stimulus: number, participant: number): number {
    const cell = this.at(stimulus, participant)
    return cell < 0 ? NONE : this.mapping[cell]
  }

  /** The surface the cell's gaze was measured on, or null without a recording. */
  surface(stimulus: number, participant: number): Surface | null {
    const cell = this.at(stimulus, participant)
    return cell < 0 ? null : this.surfaces[cell]
  }

  /** Why the cell's gaze is not in GazePlotter's frame; null where it is. */
  unframedOn(stimulus: number, participant: number): Unframed | null {
    return this.unframed.get(this.at(stimulus, participant)) ?? null
  }

  /** Whether the cell's gaze makes angles: its surface has visual angle, and its positions count in the surface's pixels. */
  hasVisualAngle(stimulus: number, participant: number): boolean {
    const surface = this.surface(stimulus, participant)
    return surface !== null && this.unframedOn(stimulus, participant) === null && hasVisualAngle(surface)
  }

  /** The size of the screen the cell's gaze was measured on, px; null where unknown or mapped onto the picture. */
  screenOf(stimulus: number, participant: number): ScreenPx | null {
    const surface = this.surface(stimulus, participant)
    return surface?.kind === 'screen' ? surfacePx(surface) : null
  }

  /**
   * The screens a stimulus item's people were recorded on, by size, the most
   * people first (the first of a tie keeps its place): a null size for people
   * on a screen of unknown size. People whose gaze was mapped onto the
   * picture are on no screen and left out.
   */
  screensOn(stimulus: number): { size: ScreenPx | null; people: number }[] {
    const out: { size: ScreenPx | null; people: number }[] = []
    for (const p of this.participantItems) {
      if (this.surface(stimulus, p)?.kind !== 'screen') continue
      const size = this.screenOf(stimulus, p)
      const entry = out.find(e => e.size?.width === size?.width && e.size?.height === size?.height)
      if (entry) entry.people++
      else out.push({ size, people: 1 })
    }
    return out.sort((a, b) => b.people - a.people)
  }

  /** The screen a stimulus item was shown on, px: the known size most of its people's screens have; null where none is known. Where it shows the picture for everyone, as one, on its page. */
  commonScreen(stimulus: number): ScreenPx | null {
    return this.screensOn(stimulus).find(e => e.size !== null)?.size ?? null
  }

  /** Whether the tracker recorded the cell's screen or the eyes before it. */
  isTracked(stimulus: number, participant: number): boolean {
    const tracker = this.trackers[this.recording(stimulus, participant)]
    return tracker !== undefined && (tracker.display !== null || tracker.eyeMm !== null)
  }

  /** Whether a stimulus item's gaze counts in its screens' pixels, for some of its people at least; true without gaze on a screen. */
  isFramed(stimulus: number): boolean {
    const gaze = this.unframed.size > 0 ? this.gazeOn(stimulus) : []
    return gaze.length === 0 || gaze.some(p => this.unframedOn(stimulus, p) === null)
  }

  /** Whether a picture of this size is exactly as large as every screen the stimulus item was shown on: every placement rule but a typed position then puts it in the same place. */
  fillsScreens(stimulus: number, width: number, height: number): boolean {
    const screens = this.screensOn(stimulus)
    return screens.length > 0 && screens.every(e => e.size?.width === width && e.size.height === height)
  }

  /** Whether every recording on a stimulus item holds gaze an export mapped onto its picture (and one does). */
  isMapped(stimulus: number): boolean {
    let any = false
    for (const p of this.participantItems) {
      const r = this.recording(stimulus, p)
      if (r < 0) continue
      if (this.frames[r] !== 'picture') return false
      any = true
    }
    return any
  }

  /** The participant items whose gaze on a stimulus item lies on a screen and has a position there. */
  gazeOn(stimulus: number): number[] {
    const { x, y } = this
    if (!x || !y) return []
    return Array.from(this.participantItems).filter(p => {
      if (this.surface(stimulus, p)?.kind !== 'screen') return false
      for (let i = this.rowStart(stimulus, p); i < this.rowEnd(stimulus, p); i++) if (Number.isFinite(x[i]) && Number.isFinite(y[i])) return true
      return false
    })
  }

  /** The cell's gaze pixels per degree at its surface's centre (`pxPerDegree`); null without visual angle. */
  pxPerDegree(stimulus: number, participant: number): number | null {
    const surface = this.surface(stimulus, participant)
    return surface && this.unframedOn(stimulus, participant) === null ? pxPerDegree(surface) : null
  }

  /** The medium the cell reads, placed on its screen; null without one. */
  shown(media: MediaTable, stimulus: number, participant: number): ShownMedium | null {
    return media.shown(this.mediumOf(stimulus, participant), this.mappingOf(stimulus, participant), this.screenOf(stimulus, participant), this.unframedOn(stimulus, participant) === null)
  }

  /** Where the cell's clock starts on its recording's clock, µs: the evidence times minus this are the cell's. */
  originUs(stimulus: number, participant: number): number {
    const cell = this.at(stimulus, participant)
    return cell < 0 ? 0 : this.origins[cell]
  }

  /** Where the cell's section ends on its clock, µs (a row's end where one is later); 0 without rows. */
  sectionEndUs(stimulus: number, participant: number): number {
    const cell = this.at(stimulus, participant)
    return cell < 0 ? 0 : this.ends[cell]
  }

  /** Start of the cell's first row, 0 when it has none. */
  startTime(stimulus: number, participant: number): number {
    const r0 = this.rowStart(stimulus, participant)
    return r0 < this.rowEnd(stimulus, participant) ? this.startMs[r0] : 0
  }

  /**
   * The end of the recording on the stimulus, ms on the cell clock: where its
   * section ends as the source recorded it (the media's end, the trial's
   * length; a recording of events alone, its last event's end), or a row's
   * end where one is later. Every time range is cut here: events cannot
   * stretch it. 0 without a recording.
   */
  endTime(stimulus: number, participant: number): number {
    return this.sectionEndUs(stimulus, participant) / US_PER_MS
  }

  /** The row's gaze point, or null. */
  point(row: number): { x: number; y: number } | null {
    if (!this.x || !this.y) return null
    const x = this.x[row]
    return Number.isNaN(x) ? null : { x, y: this.y[row] }
  }
}
