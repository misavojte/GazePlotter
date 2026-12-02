import { RowParser } from './RowParser'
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
    const startNum = this.getNumber(this.pStart)
    const endNum = this.getNumber(this.pEnd)
    if (!Number.isFinite(startNum) || !Number.isFinite(endNum)) return

    if (!this.keepEye(startNum, endNum)) return

    const stimulusBytes = this.getBytes(this.pStimulus)
    const participantBytes = this.getBytes(this.pParticipant)
    const categoryBytes = this.getBytes(this.pCategory)
    const aoiBytes = this.getBytes(this.pAoi)

    if (bytesEqual(categoryBytes, this.separatorBytes)) return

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
      this.getSpatial(this.cX, this.cY, this.pX, this.pY)
    )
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
    const { left, right } = this.fixations
    if (left === 0 || right === 0) return
    const file = this.fileName ? `${this.fileName}: ` : ''
    this.onWarning?.(
      this.eye === null
        ? `${file}both eyes are in the file, but its first rows hold only one, so no eye was asked for and both were read: where the eyes differ, a fixation is counted twice.`
        : `${file}${this.eye} eye used. Fixations: left ${count(left)}, right ${count(right)}; ${count(this.identical)} identical in both (same start and end).`
    )
  }
}
