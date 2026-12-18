import { RowParser } from './RowParser'
import { bytesEqual, encodeString } from '$lib/data/ingest/utils/byteUtils'

type InvalidRun = { start: number; end: number; stimulusBytes: Uint8Array | null }

/**
 * GazePoint CSV: one row per gaze sample, read into fixations and blinks.
 * - TIME, FPOGS, FPOGD and BKDUR are seconds on one clock for the whole
 *   recording (Gazepoint's Open Gaze API); they are read as ms.
 * - Time 0 of a stimulus is its onset: halfway between the last row before
 *   it and its first row. The stimulus that opens the file starts at its
 *   first row, or earlier at the start of the fixation running there. A
 *   stimulus shown again keeps its first onset, so its showings do not lie
 *   over each other. A fixation or blink that began before the stimulus's
 *   rows starts at their first row.
 * - A fixation starts on a row with FPOGD above 0 and ends when FPOGD stops
 *   growing or the fixation id or the stimulus changes; an emitted one (same
 *   id, duration not longer) never starts again.
 * - A blink takes the rows with BKID above 0, its start from BKDUR, and is
 *   emitted on the row after the first BKID of 0. Its start and end are row
 *   times, so its timing is approximate.
 * - Rows with FPOGV 0 (lost track) become "Invalid" segments.
 */
export class GazePointRowParser extends RowParser {
  private state: 'Idle' | 'Fixation' = 'Idle'
  private currentFix = {
    fixIDBytes: null as Uint8Array | null,
    stimulusBytes: null as Uint8Array | null,
    aoiBytes: null as Uint8Array | null,
    start: 0,
    end: 0,
    lastDur: 0,
  }
  private blinkBuffer: { start: number; end: number } | null = null
  private blinkTerminated = false
  private prevFixIDBytes: Uint8Array | null = null
  private prevFixDur: number = 0
  private participantBytes: Uint8Array
  private readonly fixationNameBytes: Uint8Array
  private readonly blinkNameBytes: Uint8Array
  private readonly invalidNameBytes: Uint8Array
  // Open run of consecutive FPOGV=0 (lost-track) samples, flushed as one
  // "Invalid" segment when tracking resumes (mirrors blinkBuffer).
  private invalidBuffer: InvalidRun | null = null
  /** The stimulus of the rows being read, its time 0 and the first row of this showing, in ms of the file's clock. */
  private stimulusBytes: Uint8Array | null = null
  private zeroMs = 0
  private showingMs = 0
  /** Time 0 of each stimulus seen, by name. */
  private readonly onsets = new Map<string, number>()
  private lastTimeMs: number | null = null
  private readonly stimulusDecoder: TextDecoder

  // Packed columns (strings)
  private readonly pTime = 0
  private readonly pStart = 1
  private readonly pFixDur = 2
  private readonly pBlinkId = 3
  private readonly pBlinkDur = 4
  private readonly pAoi = 5
  private readonly pStim = 6
  private readonly pId = 7
  private readonly pValid = 8

  constructor(
    header: string[],
    fileName: string,
    columnDelimiter: string,
    encoding: 'utf-8' | 'utf-16le' | 'utf-16be' = 'utf-8'
  ) {
    super(columnDelimiter, encoding)
    this.participantBytes = encodeString(fileName.split('_')[0], this.encoding)
    this.fixationNameBytes = encodeString('Fixation', this.encoding)
    this.blinkNameBytes = encodeString('Blink', this.encoding)
    this.invalidNameBytes = encodeString('Invalid', this.encoding)
    this.stimulusDecoder = new TextDecoder(this.encoding)

    // In the order of the packed columns above.
    this.setupColumns([
      header.findIndex(h => h.startsWith('TIME')),
      ...['FPOGS', 'FPOGD', 'BKID', 'BKDUR', 'AOI', 'MEDIA_NAME', 'FPOGID', 'FPOGV'].map(name => header.indexOf(name)),
    ])
  }

  protected override deserializeFromBytes(): void {
    const timeMs = this.getNumber(this.pTime) * 1000
    const startMs = this.getNumber(this.pStart) * 1000
    const durFix = this.getNumber(this.pFixDur) * 1000
    const blinkIdNum = this.getNumber(this.pBlinkId)
    const blinkDur = this.getNumber(this.pBlinkDur) * 1000

    const blinkId = Number.isFinite(blinkIdNum) ? Math.trunc(blinkIdNum) : 0
    const fixDur = Number.isFinite(durFix) ? durFix : 0
    const blinkDuration = Number.isFinite(blinkDur) ? blinkDur : 0

    if (!Number.isFinite(timeMs) || !Number.isFinite(startMs)) return

    const aoiBytes = this.getBytes(this.pAoi)
    const fixIDBytes = this.getBytes(this.pId)
    const stimBytes = this.getBytes(this.pStim)
    if (stimBytes.length > 0 && !bytesEqual(stimBytes, this.stimulusBytes)) this.openShowing(stimBytes, timeMs, startMs)
    this.lastTimeMs = timeMs
    // Times from the stimulus's time 0; nothing before this showing's first row.
    const time = timeMs - this.zeroMs
    const startRaw = Math.max(startMs, this.showingMs) - this.zeroMs

    // 0) Validity (FPOGV): lost-track samples are not valid gaze, so they must
    // not be folded into fixations. Reclassify each contiguous FPOGV=0 run as a
    // distinct "Invalid" segment instead of silently inflating fixation counts/
    // durations. Without the column (older exports) every sample is valid: its
    // cell reads as no number.
    if (this.getNumber(this.pValid) === 0) {
      if (this.state === 'Fixation') {
        this.emitFixation()
        this.state = 'Idle'
      }
      if (!this.invalidBuffer) {
        this.invalidBuffer = {
          start: time,
          end: time,
          stimulusBytes: stimBytes.length
            ? stimBytes
            : this.currentFix.stimulusBytes,
        }
      } else {
        this.invalidBuffer.end = time
      }
      return
    }
    // Tracking resumed: flush the accumulated invalid run as its own segment.
    if (this.invalidBuffer) this.flushInvalid(this.invalidBuffer)

    // 1) Blink detection
    if (blinkId > 0) {
      this.blinkBuffer = { start: Math.max(timeMs - blinkDuration, this.showingMs) - this.zeroMs, end: time }
      this.blinkTerminated = false
      if (this.state === 'Fixation') {
        this.emitFixation()
        this.state = 'Idle'
      }
      return
    }
    if (this.blinkBuffer) {
      if (!this.blinkTerminated) {
        this.blinkBuffer.end = time
        this.blinkTerminated = true
        return
      }
      const { start, end } = this.blinkBuffer
      this.emitNamed(start, end, this.blinkNameBytes, this.currentFix.stimulusBytes)
      this.blinkBuffer = null
      this.blinkTerminated = false
      return
    }

    // 2) Fixation handling
    const isFix = fixDur > 0

    if (this.state === 'Fixation') {
      const idChanged = !bytesEqual(fixIDBytes, this.currentFix.fixIDBytes)
      const stimChanged = !bytesEqual(stimBytes, this.currentFix.stimulusBytes)
      const durFallen = fixDur <= this.currentFix.lastDur
      if (isFix && !idChanged && !stimChanged && !durFallen) {
        this.currentFix.end = time
        this.currentFix.lastDur = fixDur
        if (aoiBytes.length) this.currentFix.aoiBytes = aoiBytes
        return
      }
      this.emitFixation()
      this.state = 'Idle'
      this.prevFixIDBytes = this.currentFix.fixIDBytes
      this.prevFixDur = this.currentFix.lastDur
    }

    // Idle: a fixation starts on a new ID, or on the same ID once its duration grows.
    if (isFix && (!bytesEqual(fixIDBytes, this.prevFixIDBytes) || fixDur > this.prevFixDur)) {
      this.currentFix = {
        fixIDBytes: fixIDBytes.length ? fixIDBytes : null,
        stimulusBytes: stimBytes.length ? stimBytes : null,
        aoiBytes: aoiBytes.length ? aoiBytes : null,
        start: startRaw,
        end: time,
        lastDur: fixDur,
      }
      this.state = 'Fixation'
    }
  }

  /** A row of another stimulus than the row before: its showing starts here. */
  private openShowing(stimBytes: Uint8Array, timeMs: number, fixationStartMs: number): void {
    const name = this.stimulusDecoder.decode(stimBytes)
    const onset = this.lastTimeMs === null ? Math.min(timeMs, Math.max(fixationStartMs, 0)) : (this.lastTimeMs + timeMs) / 2
    if (!this.onsets.has(name)) this.onsets.set(name, onset)
    this.zeroMs = this.onsets.get(name) ?? onset
    this.showingMs = onset
    this.stimulusBytes = stimBytes.slice()
  }

  override finalize(): void {
    // Flush a trailing lost-track run (recording ended while tracking was lost).
    if (this.invalidBuffer) this.flushInvalid(this.invalidBuffer)
    if (this.blinkBuffer && this.blinkTerminated) {
      const { start, end } = this.blinkBuffer
      this.blinkBuffer = null
      this.blinkTerminated = false
      this.emitNamed(start, end, this.blinkNameBytes, this.currentFix.stimulusBytes)
      return
    }
    if (this.state === 'Fixation') {
      this.emitFixation()
    }
    return
  }

  private emitFixation(): void {
    const { start, end, stimulusBytes, aoiBytes } = this.currentFix
    const aoi = aoiBytes ? [aoiBytes] : null
    this.emitNamed(start, end, this.fixationNameBytes, stimulusBytes, aoi)
  }

  /** Emit a lost-track run as one "Invalid" segment and close it. */
  private flushInvalid(run: InvalidRun): void {
    this.emitNamed(run.start, run.end, this.invalidNameBytes, run.stimulusBytes)
    this.invalidBuffer = null
  }

  /** One segment of a named category, dropped without a stimulus. */
  private emitNamed(
    start: number,
    end: number,
    nameBytes: Uint8Array,
    stimulusBytes: Uint8Array | null,
    aoi: Uint8Array[] | null = null
  ): void {
    if (!stimulusBytes) return
    this.onSegment?.(
      start,
      end,
      this.resolveCategoryId(nameBytes),
      stimulusBytes,
      this.participantBytes,
      aoi
    )
  }
}
