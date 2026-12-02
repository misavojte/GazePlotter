import { RowParser } from './RowParser'
import { countText } from '$lib/shared/format'
import { bytesEqual, encodeString } from '$lib/data/ingest/utils/byteUtils'

export class VarjoRowParser extends RowParser {
  private readonly pTime = 0
  private readonly pActorLabel = 1 // ActorLabel stands for AOI

  mTimeStart = 0
  mTimeLast = 0
  mTimeBase: number | null = null
  mActorLabelBytes: Uint8Array | null = null
  mParticipant: string
  /** Rows whose Time is not yyyy:MM:dd:HH:mm:ss:SSS; reported once at the end. */
  private malformedTimeRows = 0
  /** Reused per-row scratch for the seven timestamp parts (no allocation). */
  private readonly timeParts = new Int32Array(7)
  private readonly participantBytes: Uint8Array
  private readonly stimulusBytes: Uint8Array
  constructor(
    header: string[],
    fileName: string,
    columnDelimiter: string,
    encoding: 'utf-8' | 'utf-16le' | 'utf-16be' = 'utf-8'
  ) {
    super(columnDelimiter, encoding)
    const required = this.requireColumns(header, ['Time', 'Actor Label'])
    this.mParticipant = fileName.split('.')[0]
    this.participantBytes = encodeString(this.mParticipant, this.encoding)
    this.stimulusBytes = encodeString('VarjoScene', this.encoding)

    this.setupColumns(required)
  }

  protected override deserializeFromBytes(): void {
    const timeBytes = this.getBytes(this.pTime)
    const actorLabelBytes = this.getBytes(this.pActorLabel)
    if (!timeBytes.length) return

    const timeNumber = this.convertTimeBytes(timeBytes)
    if (Number.isNaN(timeNumber)) {
      this.malformedTimeRows++
      return
    }
    const isNewSegment = !bytesEqual(actorLabelBytes, this.mActorLabelBytes)

    if (this.mTimeBase === null) this.mTimeBase = timeNumber
    if (isNewSegment) {
      this.emitSegment()
      this.mTimeStart = timeNumber
      this.mActorLabelBytes = actorLabelBytes.length ? actorLabelBytes : null
    }
    this.mTimeLast = timeNumber
  }

  override finalize(): void {
    this.emitSegment()
    const count = this.malformedTimeRows
    if (count > 0) {
      this.onWarning?.(
        `${countText(count, 'row')} skipped: Time is not in yyyy:MM:dd:HH:mm:ss:SSS format`
      )
    }
  }

  private emitSegment(): void {
    const baseTime = this.mTimeBase
    if (baseTime === null) return
    if (!this.mActorLabelBytes || !this.mActorLabelBytes.length) return

    const start = this.mTimeStart - baseTime
    const end = this.mTimeLast - baseTime
    const aoi = [this.mActorLabelBytes]

    this.onSegment?.(
      start,
      end,
      0,
      this.stimulusBytes,
      this.participantBytes,
      aoi
    )
  }

  /**
   * Timestamp bytes "yyyy:MM:dd:HH:mm:ss:SSS" (e.g. "2022:11:11:15:50:18:30")
   * → milliseconds, parsed straight from the column bytes. KEEP hot: this runs
   * per row — no string decode, no split(), no Date object. Only DIFFERENCES
   * of these values survive (emitSegment subtracts the file's base time), and
   * Date.UTC keeps every delta identical to the former local-time
   * `new Date(...)` conversion except across a DST change mid-recording, where
   * the old code injected a spurious ±1 h jump into the gaze timeline.
   * Returns NaN unless the cell is exactly seven digit groups split by colons,
   * so a plain number is not read as a year.
   */
  private convertTimeBytes(bytes: Uint8Array): number {
    const parts = this.timeParts
    parts.fill(0)
    const stride = this.encoding === 'utf-8' ? 1 : 2
    const offset = this.encoding === 'utf-16be' ? 1 : 0
    let part = 0
    let digits = 0
    for (let i = offset; i < bytes.length; i += stride) {
      const c = bytes[i]
      if (c >= 48 && c <= 57) {
        parts[part] = parts[part] * 10 + (c - 48)
        digits++
      } else if (c === 58 && part < 6 && digits > 0) {
        part++
        digits = 0
      } else {
        return Number.NaN
      }
    }
    if (part !== 6 || digits === 0) return Number.NaN
    return Date.UTC(
      parts[0],
      parts[1] - 1, // Months are 0-indexed
      parts[2],
      parts[3],
      parts[4],
      parts[5],
      parts[6]
    )
  }
}
