import { CellView } from '$lib/data/engine/cellView'
import { MediaTable } from '$lib/data/media/table'
import type { PartTable } from '$lib/data/parts/table'
import { tableOfNames } from './libraryTables'
import { evidenceFromNested, sourcesByRecording, US_PER_MS } from '$lib/data/evidence/store'
import type { Evidence } from '$lib/data/evidence/types'
import { fileRows } from '$lib/data/aois/catalog'
import type { AoiTable } from '$lib/data/aois/table'

/**
 * Nested test rows `[stimulus][participant][i] = [startMs, endMs, category,
 * ...labels]` to and from evidence. Labels are given spans over their unit,
 * a label being a row of the stimulus's name map.
 */
export const evidenceOf = (
  segments: readonly (readonly (readonly (readonly number[])[] | undefined)[] | undefined)[],
  spatial?: readonly (readonly (readonly (readonly number[] | null)[] | undefined)[] | undefined)[] | null
): Evidence => evidenceFromNested(segments, spatial)

/**
 * The nested form of the evidence, cell by cell: a unit's labels are the
 * given spans written for its interval, in order (as ingest and
 * `evidenceFromNested` write them).
 */
export function nestedOf(evidence: Evidence, stimuliTable: PartTable, participantsTable: PartTable): number[][][][] {
  const cells = new CellView(evidence, stimuliTable, participantsTable, MediaTable.empty())
  const stimuli = stimuliTable.partIds
  const participants = participantsTable.partIds
  const sources = sourcesByRecording(evidence)
  const { given } = evidence
  const out: number[][][][] = []
  for (let s = 0; s < stimuli; s++) {
    const row: number[][][] = []
    for (let p = 0; p < participants; p++) {
      const list: number[][] = []
      const r0 = cells.rowStart(s, p)
      const r1 = cells.rowEnd(s, p)
      const recording = cells.recording(s, p)
      const spans: number[] = []
      for (const index of recording >= 0 ? (sources[recording] ?? []) : [])
        for (let k = given.rowStart[index]; k < given.rowStart[index + 1]; k++) spans.push(k)
      let g = 0
      for (let r = r0; r < r1; r++) {
        const segment = [cells.startMs[r], cells.endMs[r], cells.category[r]]
        const startUs = evidence.segments.startUs[r]
        const endUs = evidence.segments.endUs[r]
        while (g < spans.length && given.startUs[spans[g]] === startUs && given.endUs[spans[g]] === endUs) {
          segment.push(given.label[spans[g]])
          g++
        }
        list.push(segment)
      }
      row.push(list)
    }
    out.push(row)
  }
  return out
}

/** Per unit `[x, y]` or null, in the nested order of {@link nestedOf}. */
export function nestedPointsOf(evidence: Evidence, stimuliTable: PartTable, participantsTable: PartTable): (number[] | null)[][][] {
  const cells = new CellView(evidence, stimuliTable, participantsTable, MediaTable.empty())
  const stimuli = stimuliTable.partIds
  const participants = participantsTable.partIds
  return Array.from({ length: stimuli }, (_, s) =>
    Array.from({ length: participants }, (_, p) => {
      const points: (number[] | null)[] = []
      for (let r = cells.rowStart(s, p); r < cells.rowEnd(s, p); r++) {
        const point = cells.point(r)
        points.push(point ? [point.x, point.y] : null)
      }
      return points
    })
  )
}

export { US_PER_MS }

/** The vendor strings a stimulus declares, as `[string, AOI name there]` rows (the order `fileRows` lists them). */
export const stimulusRows = (data: { aois: AoiTable; evidence: Evidence; stimuli: PartTable }, s: number): string[][] =>
  fileRows(data.aois, data.evidence, data.stimuli.partIds).rows[s] ?? []

/**
 * A dataset's units read row by row, for pins on what ingest or a merge
 * wrote: the cell view plus each unit's given labels.
 */
export class TestRows {
  readonly cells: CellView
  private readonly labels: number[][]
  private readonly names: string[][]

  constructor(data: { evidence: Evidence; stimuli: PartTable; participants: PartTable }) {
    const { evidence } = data
    this.cells = new CellView(evidence, data.stimuli, data.participants, MediaTable.empty())
    this.labels = Array.from({ length: evidence.segments.startUs.length }, () => [])
    this.names = Array.from({ length: evidence.segments.startUs.length }, () => [])
    const sources = sourcesByRecording(evidence)
    const { given, segments } = evidence
    evidence.recordings.forEach((_, recording) => {
      const spans: number[] = []
      const strings: (readonly string[])[] = []
      for (const index of sources[recording] ?? []) {
        const record = evidence.givenSources[index].importRecord
        for (let k = given.rowStart[index]; k < given.rowStart[index + 1]; k++) {
          spans.push(k)
          strings.push(record === null ? [] : (evidence.importRecords[record]?.labels ?? []))
        }
      }
      let g = 0
      for (let r = segments.rowStart[recording]; r < segments.rowStart[recording + 1]; r++) {
        while (g < spans.length && given.startUs[spans[g]] === segments.startUs[r] && given.endUs[spans[g]] === segments.endUs[r]) {
          this.labels[r].push(given.label[spans[g]])
          this.names[r].push(strings[g][given.label[spans[g]]] ?? '')
          g++
        }
      }
    })
  }

  get hasSpatialData(): boolean {
    return this.cells.hasSpatialData
  }

  getSegmentCount(s: number, p: number): number {
    return this.cells.count(s, p)
  }

  getSegmentRange(s: number, p: number): { startIndex: number; endIndex: number } {
    return this.cells.range(s, p)
  }

  getFixationRange(s: number, p: number): { startIndex: number; endIndex: number } {
    return this.cells.fixationRange(s, p)
  }

  getFixationSegmentIndex(k: number): number {
    return this.cells.fixationIndex[k]
  }

  forEachSegment(s: number, p: number, visit: (row: number) => void): void {
    for (let r = this.cells.rowStart(s, p); r < this.cells.rowEnd(s, p); r++) visit(r)
  }

  getSegmentStart(row: number): number {
    return this.cells.startMs[row]
  }

  getSegmentEnd(row: number): number {
    return this.cells.endMs[row]
  }

  getSegmentCategory(row: number): number {
    return this.cells.category[row]
  }

  getRawAois(row: number): readonly number[] {
    return this.labels[row] ?? []
  }

  /** The vendor strings of the unit's given spans, through their import record. */
  getLabelNames(row: number): readonly string[] {
    return this.names[row] ?? []
  }

  getSegmentSpatial(row: number): { x: number; y: number } | null {
    return this.cells.point(row)
  }
}

/** A cell view over nested test rows, as wide as the widest stimulus. */
export const cellsOf = (
  segments: readonly (readonly (readonly (readonly number[])[] | undefined)[] | undefined)[],
  spatial?: readonly (readonly (readonly (readonly number[] | null)[] | undefined)[] | undefined)[] | null
): CellView =>
  new CellView(
    evidenceOf(segments, spatial),
    tableOfNames(Array.from({ length: segments.length }, (_, i) => `S${i}`)),
    tableOfNames(Array.from({ length: Math.max(0, ...segments.map(s => s?.length ?? 0)) }, (_, i) => `P${i}`)),
    MediaTable.empty()
  )
