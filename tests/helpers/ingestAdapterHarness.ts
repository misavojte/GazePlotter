import { decodeBytes, encodeString } from '$lib/data/ingest/utils/byteUtils'
import { TobiiRowParser } from '$lib/data/ingest/formats/lib/rows/TobiiRowParser'
import { SegmentWriter } from '$lib/data/ingest/kernel/segmentWriter'
import type { ParseSettings } from '$lib/data/ingest/types'
import type { DataType } from '$lib/data/types'
import { EventBufferReader } from '$lib/data/binary'
import { TestRows } from './evidenceFixtures'
import type { TobiiParsingConfig } from '$lib/data/ingest/formats/lib/rows/tobiiParsingConfig'

export type EmittedSegment = {
  start: number
  end: number
  categoryId: number
  stimulus: string
  participant: string
  aoi: string[] | null
  spatial?: { x: number; y: number }
}

type SegmentHandler = (
  start: number,
  end: number,
  categoryId: number,
  stimulus: Uint8Array,
  participant: Uint8Array,
  aoi: Uint8Array[] | null,
  x?: number,
  y?: number
) => void

type SegmentEmittingAdapter = {
  onSegment: SegmentHandler | null
  processRowBytes(rawRow: Uint8Array): void
  finalize(): void
}

const decoder = new TextDecoder('utf-8')

export function collectAdapterOutputs<T extends SegmentEmittingAdapter>(
  sut: T
): EmittedSegment[] {
  const outputs: EmittedSegment[] = []
  sut.onSegment = (
    start,
    end,
    categoryId,
    stimulus,
    participant,
    aoi,
    x = Number.NaN,
    y = Number.NaN
  ) => {
    const output: EmittedSegment = {
      start,
      end,
      categoryId,
      stimulus: decodeBytes(stimulus, decoder),
      participant: decodeBytes(participant, decoder),
      aoi: aoi ? aoi.map(value => decodeBytes(value, decoder)) : null,
    }

    // The parser's point; absent when the segment has none.
    if (Number.isFinite(x) && Number.isFinite(y)) output.spatial = { x, y }

    outputs.push(output)
  }
  return outputs
}

export function processAdapterRow<T extends SegmentEmittingAdapter>(
  sut: T,
  row: string
): void {
  sut.processRowBytes(encodeString(row, 'utf-8'))
}

export function processAdapterRows<T extends SegmentEmittingAdapter>(
  sut: T,
  rows: Iterable<string>,
  options: { finalize?: boolean } = {}
): void {
  for (const row of rows) {
    processAdapterRow(sut, row)
  }
  if (options.finalize) {
    sut.finalize()
  }
}

export function createAdapterHarness<T extends SegmentEmittingAdapter>(sut: T) {
  return {
    outputs: collectAdapterOutputs(sut),
    processRow: (row: string) => processAdapterRow(sut, row),
    processRows: (rows: Iterable<string>, options?: { finalize?: boolean }) =>
      processAdapterRows(sut, rows, options),
    finalize: () => sut.finalize(),
  }
}

// Shared base header for Tobii TSV fixtures; tests append/splice extra columns.
export const TOBII_HEADER = [
  'Recording timestamp',
  'Sensor',
  'Participant name',
  'Recording name',
  'Event',
  'Eye movement type',
  'Eye movement type index',
]

export type TobiiRowOpts = {
  ts: number
  event?: string
  gaze?: boolean
  catIdx?: number
  participant?: string
  recording?: string
  /** Extra cells by column name; names absent from the header are ignored. */
  cells?: Record<string, string>
}

export function tobiiRow(
  opts: TobiiRowOpts,
  header: string[] = TOBII_HEADER
): string {
  const cells: string[] = new Array(header.length).fill('')
  const set = (name: string, value: string) => {
    const i = header.indexOf(name)
    if (i >= 0) cells[i] = value
  }
  set('Recording timestamp', String(opts.ts))
  set('Participant name', opts.participant ?? 'P1')
  set('Recording name', opts.recording ?? 'R1')
  if (opts.event) set('Event', opts.event)
  if (opts.gaze) {
    set('Sensor', 'Eye Tracker')
    set('Eye movement type', 'Fixation')
    set('Eye movement type index', String(opts.catIdx ?? 1))
    set('Fixation point X', '500')
    set('Fixation point Y', '500')
  }
  for (const [name, value] of Object.entries(opts.cells ?? {})) set(name, value)
  return cells.join('\t')
}

/** A unit of a Tobii import as its cell reads it: times in ms from the section's start. */
export type TobiiUnit = EmittedSegment & { recording: string }

/** A discrete event of a Tobii import, as its cell holds it. */
export type TobiiEvent = { stimulus: string; participant: string; channel: string; start: number; duration: number }

const TOBII_SETTINGS: ParseSettings = {
  type: 'tobii-with-event',
  rowDelimiter: '\n',
  columnDelimiter: '\t',
  encoding: 'utf-8',
  userInputSetting: '',
  headerRowId: 0,
}

type TobiiRun = { outputs: TobiiUnit[]; events: TobiiEvent[]; warnings: string[]; data: DataType }

function parseTobii(rows: string[], config: TobiiParsingConfig, header: string[]): SegmentWriter {
  const sink = new SegmentWriter()
  sink.beginFile(TOBII_SETTINGS)
  const parser = new TobiiRowParser(header, config, sink, '\t')
  processAdapterRows(parser, rows, { finalize: true })
  return sink
}

/**
 * Runs a TobiiRowParser over the rows (finalized) into a real dataset and
 * reads it back through the cell view: every unit in a cell, in recording
 * and time order; every event; the warnings and exclusions.
 */
export function runTobiiParser(rows: string[], config: TobiiParsingConfig = {}, header: string[] = TOBII_HEADER): TobiiRun {
  return readTobiiRun(parseTobii(rows, config, header))
}

/** `runTobiiParser` for rows with gaze samples: they finish encoding before the dataset is built. */
export async function runTobiiParserWithSamples(rows: string[], config: TobiiParsingConfig = {}, header: string[] = TOBII_HEADER): Promise<TobiiRun> {
  const sink = parseTobii(rows, config, header)
  await sink.samplesPacked()
  return readTobiiRun(sink)
}

function readTobiiRun(sink: SegmentWriter): TobiiRun {
  const data = sink.buildFinalData()
  const reader = new TestRows(data)
  const { stimuli, participants, evidence } = data
  const found: { row: number; unit: TobiiUnit }[] = []
  // Two rows of one participant (a second recording, a frame recording) read one cell: each unit once.
  const seen = new Set<number>()
  for (let s = 0; s < stimuli.partIds; s++) {
    for (let p = 0; p < participants.partIds; p++) {
      const recording = evidence.recordings[reader.cells.recording(s, p)]
      reader.forEachSegment(s, p, row => {
        if (seen.has(row)) return
        seen.add(row)
        const names = reader.getLabelNames(row)
        const point = reader.getSegmentSpatial(row)
        const unit: TobiiUnit = {
          start: reader.getSegmentStart(row),
          end: reader.getSegmentEnd(row),
          categoryId: reader.getSegmentCategory(row),
          stimulus: stimuli.partName[s],
          participant: participants.partName[p],
          recording: recording?.name ?? '',
          aoi: names.length ? [...names] : null,
        }
        if (point) unit.spatial = point
        found.push({ row, unit })
      })
    }
  }
  const events: TobiiEvent[] = []
  const eventReader = new EventBufferReader(data.events.current(stimuli.partIds, participants.partIds))
  for (let s = 0; s < stimuli.partIds; s++) {
    for (let c = 0; c < eventReader.channelCount(s); c++) {
      const channel = data.channels.partName[eventReader.channelPart(s, c)]
      for (let p = 0; p < participants.partIds; p++) {
        const run = eventReader.occurrences(s, c, p)
        for (let k = 0; k + 1 < run.length; k += 2) {
          events.push({ stimulus: stimuli.partName[s], participant: participants.partName[p], channel, start: run[k], duration: run[k + 1] })
        }
      }
    }
  }
  events.sort((a, b) => a.participant.localeCompare(b.participant) || a.start - b.start)
  return { outputs: found.sort((a, b) => a.row - b.row).map(f => f.unit), events, warnings: sink.warnings, data }
}
