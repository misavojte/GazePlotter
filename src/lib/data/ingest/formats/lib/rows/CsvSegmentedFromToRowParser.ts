import { RowParser } from './RowParser'
import { splitAoiColumn, encodeString } from '$lib/data/ingest/utils/byteUtils'

/**
 * This class is used to deserialize eye data from a CSV file which contains segments.
 * That means it has information about the start and end of each segment.
 */
export class CsvSegmentedFromToRowParser extends RowParser {
  private readonly pFrom = 0
  private readonly pTo = 1
  private readonly pAoi = 2
  private readonly pParticipant = 3
  private readonly pStimulus = 4
  private readonly pX = 5
  private readonly pY = 6

  protected readonly pipeDelimiterBytes: Uint8Array

  constructor(
    header: string[],
    columnDelimiter: string,
    encoding: 'utf-8' | 'utf-16le' | 'utf-16be' = 'utf-8'
  ) {
    super(columnDelimiter, encoding)
    const required = this.requireColumns(header, [
      'From',
      'To',
      'AOI',
      'Participant',
      'Stimulus',
    ])
    this.pipeDelimiterBytes = encodeString('|', encoding)

    this.setupColumns([...required, this.findOptionalColumn(header, 'x'), this.findOptionalColumn(header, 'y')])
  }

  /**
   * Emits the row as a fixation. A row without a finite From and To, a
   * participant and a stimulus is left out.
   */
  protected override deserializeFromBytes(): void {
    const from = this.getNumber(this.pFrom)
    const to = this.getNumber(this.pTo)
    const aoiBytes = this.getBytes(this.pAoi)
    const participantBytes = this.getBytes(this.pParticipant)
    const stimulusBytes = this.getBytes(this.pStimulus)

    if (
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      participantBytes.length === 0 ||
      stimulusBytes.length === 0
    )
      return

    const aoi =
      aoiBytes.length > 0
        ? splitAoiColumn(aoiBytes, this.pipeDelimiterBytes)
        : null
    this.onSegment?.(
      from,
      to,
      0,
      stimulusBytes,
      participantBytes,
      aoi,
      this.getNumber(this.pX),
      this.getNumber(this.pY)
    )
  }
}
