import { FIXATION_CATEGORY_ID } from '$lib/data/binary/schema'
import { cellRecordingTable, readRows, US_PER_MS } from '$lib/data/evidence/store'
import type { Evidence, GazeFrame } from '$lib/data/evidence/types'
import { NONE, type PartTable } from '$lib/data/parts/table'
import { SHARED, type MediaTable, type ShownMedium } from '$lib/data/media/table'
import { isOwnFrame, pxPerDegree, screenPx, screensOf, toOwnFrame, unitsLike, type RecordingScreen, type Unframed } from '$lib/data/media/screens'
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
 * or count a share of the screen (as typed on its screen): those are moved
 * into GazePlotter's frame, in copies of `x` and `y` made only then. Each
 * recording's screen is resolved once here (`screens.ts`); a change to a
 * screen row builds the view anew. Each recording is first narrowed to the run of one unit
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
  /** Per recording, its screen: what the tracker recorded, else what was typed. */
  readonly screens: readonly RecordingScreen[]
  /** Per recording, where its gaze coordinates live (`GazeFrame`): `picture`, an export mapped it onto its stimulus's picture, on no screen. */
  readonly frames: readonly GazeFrame[]
  /** Recordings whose gaze is not in GazePlotter's frame, and why (`Unframed`): their positions stay as imported, and hold no visual angle. */
  readonly unframed: ReadonlyMap<number, Unframed>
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
    this.screens = screensOf(evidence, media)
    this.frames = evidence.recordings.map(rec => rec.frame)
    const moved = seg.x !== null && seg.y !== null && this.screens.some((screen, r) => !isOwnFrame(screen) && this.frames[r] !== 'picture')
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
    const unframed = new Map<number, Unframed>()
    const undescribed = new Map<number, [number, number][]>()
    if (this.x && this.y) {
      for (let cell = 0; cell < this.recordings.length; cell++) {
        const r = this.recordings[cell]
        if (r < 0 || this.frames[r] === 'picture') continue
        const start = this.table[cell * 2]
        const end = this.table[cell * 2 + 1]
        if (this.screens[r].coordinatesFrom === null) undescribed.set(r, [...(undescribed.get(r) ?? []), [start, end]])
        else if (!toOwnFrame(this.screens[r], this.x, this.y, start, end)) unframed.set(r, 'size')
      }
      for (const [r, ranges] of undescribed) {
        const like = unitsLike(this.x, this.y, ranges)
        if (like) unframed.set(r, like)
      }
    }
    this.unframed = unframed
    this.fillMedia(media)
  }

  /** Reads each cell's medium and mapping off `media` anew, in place. */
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
        this.mapping[cell] = recording >= 0 && this.frames[recording] === 'picture' ? NONE : ownMapping !== NONE ? ownMapping : placed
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

  /** The size of the screen the cell's gaze was measured on, px; null where unknown or mapped onto the picture. */
  screenOf(stimulus: number, participant: number): ScreenPx | null {
    const r = this.recording(stimulus, participant)
    return r < 0 || this.frames[r] === 'picture' ? null : screenPx(this.screens[r])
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
      const r = this.recording(stimulus, p)
      if (r < 0 || this.frames[r] === 'picture') continue
      const size = screenPx(this.screens[r])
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

  /** The recordings on a stimulus item, one a person, whose gaze lies on a screen and has a position there. */
  gazeOn(stimulus: number): number[] {
    const { x, y } = this
    if (!x || !y) return []
    return Array.from(this.participantItems).flatMap(p => {
      const r = this.recording(stimulus, p)
      if (r < 0 || this.frames[r] === 'picture') return []
      for (let i = this.rowStart(stimulus, p); i < this.rowEnd(stimulus, p); i++) if (Number.isFinite(x[i]) && Number.isFinite(y[i])) return [r]
      return []
    })
  }

  /** A recording's gaze pixels per degree at its screen's centre (`pxPerDegree`); null where its gaze is not in screen pixels. */
  pxPerDegree(recording: number): number | null {
    return this.frames[recording] === 'picture' || this.unframed.has(recording) ? null : pxPerDegree(this.screens[recording])
  }

  /** The medium the cell reads, placed on its screen; null without one. */
  shown(media: MediaTable, stimulus: number, participant: number): ShownMedium | null {
    return media.shown(this.mediumOf(stimulus, participant), this.mappingOf(stimulus, participant), this.screenOf(stimulus, participant))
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

  /** End of the cell's last row, 0 when it has none. */
  endTime(stimulus: number, participant: number): number {
    const r0 = this.rowStart(stimulus, participant)
    const r1 = this.rowEnd(stimulus, participant)
    return r1 > r0 ? this.endMs[r1 - 1] : 0
  }

  /** The row's gaze point, or null. */
  point(row: number): { x: number; y: number } | null {
    if (!this.x || !this.y) return null
    const x = this.x[row]
    return Number.isNaN(x) ? null : { x, y: this.y[row] }
  }
}
