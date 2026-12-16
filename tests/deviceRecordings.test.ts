import { describe, expect, it } from 'vitest'
import { SegmentWriter } from '$lib/data/ingest/kernel/segmentWriter'
import { CellView } from '$lib/data/engine/cellView'
import { MediaTable } from '$lib/data/media/table'
import { SampleBuffers, type PackedSamples } from '$lib/data/evidence/samples'
import { SAMPLE_ENCODES_IN_FLIGHT } from '$lib/data/ingest/kernel/segmentWriter'
import { nestedOf, nestedPointsOf } from './helpers/evidenceFixtures'
import type { DataType } from '$lib/data/types'

// Recordings on a device clock: one clock for a whole recording, sections
// where it shows each stimulus, units cut at section edges, unit sets read
// one at a time, repeats and second recordings settled by the twin rule.

const encode = (text: string) => new TextEncoder().encode(text)
const names = (data: DataType, axis: 'stimuli' | 'participants') => Array.from(data[axis].order, item => data[axis].itemName[item])

/** Units on the device clock: [startUs, endUs, category, x, y]. */
const UNITS: [number, number, number, number, number][] = [
  [1_100_000, 1_200_000, 0, 10, 20], // inside A
  [1_450_000, 1_550_000, 0, 30, 40], // across the edge of A and B
  [1_550_000, 1_560_000, 1, Number.NaN, Number.NaN], // a saccade in B
  [1_950_000, 2_150_000, 0, 50, 60], // from B through the gap into C
  [2_390_000, 2_500_000, 0, 70, 80], // out of C, past the last section
]
const SECTIONS: [string, number, number][] = [
  ['A', 1_000_000, 1_500_000],
  ['B', 1_500_000, 2_000_000],
  ['C', 2_100_000, 2_400_000],
]

function deviceStudy(): DataType {
  const sink = new SegmentWriter()
  const fixation = sink.internCategory('Fixation')
  const saccade = sink.internCategory('Saccade')
  const recording = sink.beginRecording('P1', '', 900_000, 'screen')
  for (const [stimulus, start, end] of SECTIONS) sink.addSection(recording, stimulus, start, end)
  for (const [start, end, category, x, y] of UNITS) sink.addRecordingSegment(recording, start, end, category === 0 ? fixation : saccade, x, y)
  return sink.buildFinalData()
}

/** The same units as a cell-clock source would write them: cut by hand, in ms from each section's start. */
function cellStudy(): DataType {
  const sink = new SegmentWriter()
  const fixation = sink.internCategory('Fixation')
  const saccade = sink.internCategory('Saccade')
  const add = (stimulus: string, start: number, end: number, category: number, x: number, y: number) =>
    sink.addSegmentBytes(start, end, category, encode(stimulus), encode('P1'), null, x, y)
  add('A', 100, 200, fixation, 10, 20)
  add('A', 450, 500, fixation, 30, 40)
  add('B', 0, 50, fixation, 30, 40)
  add('B', 50, 60, saccade, Number.NaN, Number.NaN)
  add('B', 450, 500, fixation, 50, 60)
  add('C', 0, 50, fixation, 50, 60)
  add('C', 290, 300, fixation, 70, 80)
  return sink.buildFinalData()
}

describe('a device-clock recording', () => {
  it('gives the cells the cell-clock path gives, units cut at section edges', () => {
    const device = deviceStudy()
    const cell = cellStudy()
    expect(names(device, 'stimuli')).toEqual(['A', 'B', 'C'])
    expect(nestedOf(device.evidence, device.stimuli, device.participants)).toEqual(nestedOf(cell.evidence, cell.stimuli, cell.participants))
    expect(nestedPointsOf(device.evidence, device.stimuli, device.participants)).toEqual(nestedPointsOf(cell.evidence, cell.stimuli, cell.participants))
    const [recording] = device.evidence.recordings
    expect(recording).toMatchObject({ clock: 'device', originUs: 900_000, durationUs: 1_600_000 })
    expect(recording.sections).toEqual([
      { stimulus: 0, startUs: 1_000_000, endUs: 1_500_000 },
      { stimulus: 1, startUs: 1_500_000, endUs: 2_000_000 },
      { stimulus: 2, startUs: 2_100_000, endUs: 2_400_000 },
    ])
    // Parts between and after sections stay rows of the recording, in no cell: 5 units, 9 rows.
    expect(Array.from(device.evidence.segments.startUs)).toEqual([
      1_100_000, 1_450_000, 1_500_000, 1_550_000, 1_950_000, 2_000_000, 2_100_000, 2_390_000, 2_400_000,
    ])
    expect(device.evidence.givenSources).toEqual([])
  })

  it('makes a stimulus shown again its own row, kept apart by the twin rule', () => {
    const sink = new SegmentWriter()
    const fixation = sink.internCategory('Fixation')
    for (const participant of ['P1', 'P2']) {
      const recording = sink.beginRecording(participant, '', 0, 'screen')
      // Added out of order: the sink orders sections by time.
      sink.addSection(recording, 'Cross', 2_000_000, 2_500_000)
      sink.addSection(recording, 'Cross', 0, 500_000)
      sink.addSection(recording, 'Picture', 500_000, 2_000_000)
      sink.addRecordingSegment(recording, 100_000, 200_000, fixation, 1, 1)
      sink.addRecordingSegment(recording, 2_100_000, 2_200_000, fixation, 1, 1)
    }
    const data = sink.buildFinalData()
    expect(names(data, 'stimuli')).toEqual(['Cross', 'Cross (2)', 'Picture'])
    expect(sink.report).toEqual(['Cross and Cross were both seen by P1 and P2, kept apart as Cross (2)'])
    const cells = new CellView(data.evidence, data.stimuli, data.participants, MediaTable.empty())
    const second = data.stimuli.partName.indexOf('Cross', 1)
    expect(cells.count(second, 1)).toBe(1)
    expect(cells.startMs[cells.rowStart(second, 1)]).toBe(100)
  })

  it('joins a participant’s second recording into one row item, or keeps it apart when both show one stimulus', () => {
    const sink = new SegmentWriter()
    const fixation = sink.internCategory('Fixation')
    const record = (participant: string, stimulus: string) => {
      const recording = sink.beginRecording(participant, '', 0, 'screen')
      sink.addSection(recording, stimulus, 0, 1_000_000)
      sink.addRecordingSegment(recording, 0, 100_000, fixation, 1, 1)
    }
    record('P1', 'A')
    record('P1', 'B')
    record('P2', 'A')
    record('P2', 'A')
    const data = sink.buildFinalData()
    expect(names(data, 'participants')).toEqual(['P1', 'P2', 'P2 (2)'])
    expect(data.participants.partIds).toBe(4)
    expect(sink.report).toEqual(['P2 and P2 both recorded A, kept apart as P2 (2)'])
  })

  it('leaves out a section that overlaps the one before, with a warning', () => {
    const sink = new SegmentWriter()
    const fixation = sink.internCategory('Fixation')
    const recording = sink.beginRecording('P1', '', 0, 'screen')
    sink.addSection(recording, 'A', 0, 1_000_000)
    sink.addSection(recording, 'B', 900_000, 2_000_000)
    sink.addRecordingSegment(recording, 0, 100_000, fixation, 1, 1)
    const data = sink.buildFinalData()
    expect(data.evidence.recordings[0].sections).toHaveLength(1)
    expect(sink.warnings).toContain('B overlaps the stimulus before it in a recording of P1, left out')
  })

  it('keeps the samples with their recording', async () => {
    const sink = new SegmentWriter()
    const buffers = new SampleBuffers()
    for (const participant of ['P1', 'P2']) {
      const recording = sink.beginRecording(participant, '', 0, 'screen')
      sink.addSection(recording, 'A', 0, 1_000_000)
      sink.addRecordingSegment(recording, 0, 100_000, sink.internCategory('Fixation'), 1, 1)
      buffers.begin(participant === 'P1' ? 3 : 5, 'both', false, false)
      buffers.timeUs.set([0, 3333, 6666])
      if (participant === 'P2') sink.addSamples(recording, buffers.pack(300, null))
    }
    await sink.samplesPacked()
    const data = sink.buildFinalData()
    expect(data.evidence.samples.map(s => [s.recording, s.rows, s.importRecord])).toEqual([[1, 5, 0]])
  })

  it('make the reader wait while the bound of recordings is encoding, failed encodes included', async () => {
    const sink = new SegmentWriter()
    const settle: { resolve: (packed: PackedSamples) => void; reject: (error: Error) => void }[] = []
    const encode = (recording: number) =>
      sink.addSamples(recording, new Promise<PackedSamples>((resolve, reject) => settle.push({ resolve, reject })))
    const empty = { nominalHz: 300, eyes: 'both', display: null, eyeDistanceMm: Number.NaN, rows: 0, bytes: new Blob([]), columns: [] } satisfies PackedSamples
    const roomed = () => {
      const state = { done: false }
      void sink.samplesRoom().then(() => (state.done = true))
      return state
    }
    const recordings = Array.from({ length: SAMPLE_ENCODES_IN_FLIGHT + 1 }, (_, i) => sink.beginRecording(`P${i}`, '', 0, 'screen'))
    for (let i = 0; i < SAMPLE_ENCODES_IN_FLIGHT - 1; i++) encode(recordings[i])
    await expect(sink.samplesRoom()).resolves.toBeUndefined()
    encode(recordings[SAMPLE_ENCODES_IN_FLIGHT - 1])
    const first = roomed()
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(first.done).toBe(false)
    settle[0].reject(new Error('deflate failed'))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(first.done).toBe(true)
    encode(recordings[SAMPLE_ENCODES_IN_FLIGHT])
    const second = roomed()
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(second.done).toBe(false)
    settle[1].resolve(empty)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(second.done).toBe(true)
    for (const s of settle.slice(2)) s.resolve(empty)
    await expect(sink.samplesPacked()).rejects.toThrow('deflate failed')
  })
})
