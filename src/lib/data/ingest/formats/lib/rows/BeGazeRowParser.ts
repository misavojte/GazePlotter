import { RowParser } from './RowParser'
import { countText } from '$lib/shared/format'
import { bytesEqual, encodeString } from '$lib/data/ingest/utils/byteUtils'

/** Ignores case and spaces: BeGaze versions write `X [px]` or `X[px]`. */
const compact = (name: string) => name.replace(/\s+/g, '').toLowerCase()
const findColumn = (header: string[], name: string) =>
  header.findIndex(column => compact(column) === compact(name))

/** The probe holds Left and Right `Eye L/R` rows (BeGaze interleaves the eyes). */
export function hasBothEyes(slice: string, rowDelimiter: string, columnDelimiter: string): boolean {
  const rows = slice.split(rowDelimiter)
  const eye = findColumn(rows[0].split(columnDelimiter), 'Eye L/R')
  const cells = new Set(rows.slice(1).map(row => row.split(columnDelimiter)[eye]))
  return eye !== -1 && cells.has('Left') && cells.has('Right')
}

const count = (n: number) => n.toLocaleString('en-US')

/**
 * SMI BeGaze Event/AOI Statistics (Single): one row per event. Fixations may
 * carry `Fixation Position X/Y [px]` (sample mean, stimulus px, origin top
 * left). A binocular export lists each event per eye; with an eye chosen only
 * that eye is kept, and both eyes' fixation counts are reported.
 */
export class BeGazeRowParser extends RowParser {
  readonly cX: number
  readonly cY: number

  private readonly pStart = 0
  private readonly pEnd = 1
  private readonly pStimulus = 2
  private readonly pParticipant = 3
  private readonly pCategory = 4
  private readonly pAoi = 5
  private readonly pX = 6
  private readonly pY = 7
  private readonly pEye = 8

  private readonly separatorBytes: Uint8Array
  private readonly dashBytes: Uint8Array
  private readonly whiteSpaceBytes: Uint8Array
  private readonly saccadeNameBytes: Uint8Array
  private readonly fixationBytes: Uint8Array
  private readonly leftBytes: Uint8Array
  private readonly rightBytes: Uint8Array

  // Rows are time-ordered, so a fixation's twin is the previous fixation row.
  private readonly fixations = { left: 0, right: 0 }
  private identical = 0
  private lastLeft = false
  private lastStart = NaN
  private lastEnd = NaN

  /**
   * Rows not read, by category, with the first cell that failed: a start or
   * end that is not a number, such as `3.IX`, a decimal a spreadsheet turned
   * into a date. It is not guessed back. An end of `-` is no failure: BeGaze
   * writes it for an event without length, read as a point event.
   */
  private readonly notNumber = new Map<string, number>()
  private firstNotNumber = ''

  constructor(
    header: string[],
    columnDelimiter: string,
    encoding: 'utf-8' | 'utf-16le' | 'utf-16be' = 'utf-8',
    private readonly eye: 'left' | 'right' | null = null,
    private readonly fileName = ''
  ) {
    super(columnDelimiter, encoding)
    this.separatorBytes = encodeString('Separator', this.encoding)
    this.dashBytes = encodeString('-', this.encoding)
    this.whiteSpaceBytes = encodeString('White Space', this.encoding)
    this.saccadeNameBytes = encodeString('Saccade', this.encoding)
    this.fixationBytes = encodeString('Fixation', this.encoding)
    this.leftBytes = encodeString('Left', this.encoding)
    this.rightBytes = encodeString('Right', this.encoding)

    const required = this.requireColumns(header, [
      'Event Start Trial Time [ms]',
      'Event End Trial Time [ms]',
      'Stimulus',
      'Participant',
      'Category',
      'AOI Name',
    ])
    this.cX = findColumn(header, 'Fixation Position X [px]')
    this.cY = findColumn(header, 'Fixation Position Y [px]')
    this.setupColumns([...required, this.cX, this.cY, findColumn(header, 'Eye L/R')])
  }

  protected override deserializeFromBytes(): void {
    if (this.cellEquals(this.pCategory, this.separatorBytes)) return
    const startNum = this.getNumber(this.pStart)
    const endNum = this.getNumber(this.pEnd)
    if (Number.isFinite(startNum) && !Number.isFinite(endNum) && this.cellEquals(this.pEnd, this.dashBytes)) {
      this.pointEvent(startNum)
      return
    }
    if (!Number.isFinite(startNum) || !Number.isFinite(endNum)) {
      this.skip(Number.isFinite(startNum) ? this.pEnd : this.pStart)
      return
    }

    if (!this.keepEye(startNum, endNum)) return

    const stimulusBytes = this.getBytes(this.pStimulus)
    const participantBytes = this.getBytes(this.pParticipant)
    const categoryBytes = this.getBytes(this.pCategory)
    const aoiBytes = this.getBytes(this.pAoi)

    let aoi: Uint8Array[] | null = null
    if (
      aoiBytes.length &&
      !bytesEqual(aoiBytes, this.dashBytes) &&
      !bytesEqual(aoiBytes, this.whiteSpaceBytes)
    ) {
      aoi = [aoiBytes]
    }

    // Preserve BeGaze's real event types as distinct categories (Fixation maps
    // to id 0 via the interner seed) instead of collapsing them to "Saccade".
    // A blank category cell has no name; fold it into Saccade (the prior
    // behaviour) rather than interning an empty-named category.
    const categoryId = this.resolveCategoryId(
      categoryBytes.length === 0 ? this.saccadeNameBytes : categoryBytes
    )
    this.onSegment?.(
      startNum,
      endNum,
      categoryId,
      stimulusBytes,
      participantBytes,
      aoi,
      this.getCoordinate(this.cX, this.pX),
      this.getCoordinate(this.cY, this.pY)
    )
  }

  /** Counts a row of the read eye whose `cell` (start or end) is not a number. */
  private skip(cell: number): void {
    if (this.otherEye()) return
    const text = this.text(cell)
    if (this.firstNotNumber === '') this.firstNotNumber = text || '(empty)'
    const category = this.text(this.pCategory) || '(no category)'
    this.notNumber.set(category, (this.notNumber.get(category) ?? 0) + 1)
  }

  /** A row with a start and no length (`-` for its end, as BeGaze writes a click): a point event in a channel named by its category. */
  private pointEvent(start: number): void {
    if (this.otherEye()) return
    this.onEvent?.({
      stimulus: this.text(this.pStimulus),
      participant: this.text(this.pParticipant),
      channel: this.text(this.pCategory) || '(no category)',
      start,
      duration: 0,
    })
  }

  /** Whether the row belongs to the eye not read. */
  private otherEye(): boolean {
    return this.eye !== null && this.cellEquals(this.pEye, this.eye === 'left' ? this.rightBytes : this.leftBytes)
  }

  private text(cell: number): string {
    return new TextDecoder(this.encoding).decode(this.getBytes(cell)).trim()
  }

  /** False for the other eye's rows; without `Eye L/R` every row is kept. */
  private keepEye(start: number, end: number): boolean {
    const left = this.cellEquals(this.pEye, this.leftBytes)
    if (!left && !this.cellEquals(this.pEye, this.rightBytes)) return true
    if (this.cellEquals(this.pCategory, this.fixationBytes)) {
      this.fixations[left ? 'left' : 'right']++
      const twin = left !== this.lastLeft && start === this.lastStart && end === this.lastEnd
      if (twin) this.identical++
      this.lastLeft = left
      // A paired fixation is not paired again.
      this.lastStart = twin ? NaN : start
      this.lastEnd = twin ? NaN : end
    }
    return this.eye === null || left === (this.eye === 'left')
  }

  override finalize(): void {
    const file = this.fileName ? `${this.fileName}: ` : ''
    if (this.notNumber.size > 0) {
      const total = [...this.notNumber.values()].reduce((a, b) => a + b, 0)
      const list = [...this.notNumber].map(([category, n]) => `${count(n)} ${category}`).join(', ')
      this.onWarning?.(
        `${file}${countText(total, 'row')} not read (${list}): a start or end time is not a number, such as "${this.firstNotNumber}". A spreadsheet may have turned decimals into dates; export the file from BeGaze again.`
      )
    }
    const { left, right } = this.fixations
    if (left === 0 || right === 0) return
    this.onWarning?.(
      this.eye === null
        ? `${file}both eyes are in the file, but its first rows hold only one, so no eye was asked for and both were read: where the eyes differ, a fixation is counted twice.`
        : `${file}${this.eye} eye used. Fixations: left ${count(left)}, right ${count(right)}; ${count(this.identical)} identical in both (same start and end).`
    )
  }
}
