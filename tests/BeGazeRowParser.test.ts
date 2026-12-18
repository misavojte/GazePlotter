/**
 * Vitest tests for BeGazeRowParser
 *
 * @module BeGazeRowParser
 * @see $lib/data/ingest/formats/lib/rows/BeGazeRowParser.ts
 */

import { BeGazeRowParser } from '$lib/data/ingest/formats/lib/rows/BeGazeRowParser'
import { it, expect, describe } from 'vitest'
import { createAdapterHarness } from './helpers/ingestAdapterHarness'

const begazeMockData = `Event Start Trial Time [ms],Event End Trial Time [ms],Stimulus,Participant,Category,AOI Name
0,100,Map_A,Participant_1,Fixation,Region_1
100,200,Map_A,Participant_1,Fixation,Region_1
200,300,Map_A,Participant_1,Fixation,Region_1
300,400,Map_A,Participant_1,Fixation,Region_2
400,500,Map_A,Participant_1,Fixation,Region_3`

describe('BeGaze Deserializer - Single data', () => {
  const begazeRows = begazeMockData.split('\n')
  const header = begazeRows[0].split(',')
  const delim = ','
  it('Process first row', () => {
    const sut = new BeGazeRowParser(header, delim)
    const { outputs, processRow } = createAdapterHarness(sut)
    processRow(begazeRows[1])
    const result = outputs[0]
    expect(result).toEqual({
      aoi: ['Region_1'],
      categoryId: 0,
      end: 100,
      participant: 'Participant_1',
      start: 0,
      stimulus: 'Map_A',
    })
  })

  it('Process last row', () => {
    const sut = new BeGazeRowParser(header, delim)
    const { outputs, processRow } = createAdapterHarness(sut)
    processRow(begazeRows[5])
    const result = outputs[0]
    expect(result).toEqual({
      aoi: ['Region_3'],
      categoryId: 0,
      end: 500,
      participant: 'Participant_1',
      start: 400,
      stimulus: 'Map_A',
    })
  })

  it('Process row with invalid category', () => {
    const sut = new BeGazeRowParser(header, delim)
    const { outputs, processRow } = createAdapterHarness(sut)
    processRow('0,100,Map_A,Participant_1,Separator,Region_1')
    expect(outputs).toHaveLength(0)
  })

  it('Process row with invalid start or end', () => {
    const sut = new BeGazeRowParser(header, delim)
    const { outputs, processRow } = createAdapterHarness(sut)
    processRow('a,100,Map_A,Participant_1,Fixation,Region_1')
    expect(outputs).toHaveLength(0)
  })
})

describe('BeGaze Deserializer - categories', () => {
  const header = begazeMockData.split('\n')[0].split(',')

  it('preserves distinct event types as distinct categories', () => {
    const sut = new BeGazeRowParser(header, ',')
    const { outputs, processRow } = createAdapterHarness(sut)
    processRow('0,100,Map_A,P1,Fixation,Region_1')
    processRow('100,150,Map_A,P1,Saccade,Region_1')
    processRow('150,200,Map_A,P1,Blink,Region_1')
    // Fixation reserved at 0; Saccade and Blink stay distinct (not collapsed).
    expect(outputs.map(o => o.categoryId)).toEqual([0, 1, 2])
  })

  it('folds an empty category cell into Saccade (no blank-named category)', () => {
    const sut = new BeGazeRowParser(header, ',')
    const { outputs, processRow } = createAdapterHarness(sut)
    processRow('0,100,Map_A,P1,,Region_1') // empty category
    processRow('100,150,Map_A,P1,Saccade,Region_1')
    expect(outputs.map(o => o.categoryId)).toEqual([1, 1])
  })
})

describe('BeGaze Deserializer - fixation positions', () => {
  const base =
    'Event Start Trial Time [ms]\tEvent End Trial Time [ms]\tStimulus\tParticipant\tCategory\tAOI Name'

  // Each header spelling the parser accepts: BeGaze writes the unit with
  // and without a space before it.
  const headers = [
    ['spaced unit', 'Fixation Position X [px]', 'Fixation Position Y [px]'],
    ['unit without space', 'Fixation Position X[px]', 'Fixation Position Y[px]'],
  ] as const

  for (const [label, xName, yName] of headers) {
    it(`reads the position of a fixation (${label})`, () => {
      const header = `${base}\t${xName}\t${yName}`.split('\t')
      const sut = new BeGazeRowParser(header, '\t')
      const { outputs, processRow } = createAdapterHarness(sut)
      processRow('0\t100\tMap_A\tP1\tFixation\tRegion_1\t512.5\t384.25')
      expect(outputs[0].spatial).toEqual({ x: 512.5, y: 384.25 })
    })
  }

  it('gives a row with "-" in the position cells no position', () => {
    const header =
      `${base}\tFixation Position X [px]\tFixation Position Y [px]`.split('\t')
    const sut = new BeGazeRowParser(header, '\t')
    const { outputs, processRow } = createAdapterHarness(sut)
    processRow('100\t150\tMap_A\tP1\tSaccade\t-\t-\t-')
    expect(outputs[0].spatial).toBeUndefined()
  })

  it('reads the position columns wherever they stand in the header', () => {
    const header =
      'Fixation Position Y [px]\tEvent Start Trial Time [ms]\tEvent End Trial Time [ms]\tStimulus\tParticipant\tCategory\tFixation Position X [px]\tAOI Name'.split(
        '\t'
      )
    const sut = new BeGazeRowParser(header, '\t')
    const { outputs, processRow } = createAdapterHarness(sut)
    processRow('20\t0\t100\tMap_A\tP1\tFixation\t10\tRegion_1')
    expect(outputs[0].spatial).toEqual({ x: 10, y: 20 })
  })

  it('emits no position when the export has no position columns', () => {
    const sut = new BeGazeRowParser(base.split('\t'), '\t')
    const { outputs, processRow } = createAdapterHarness(sut)
    processRow('0\t100\tMap_A\tP1\tFixation\tRegion_1')
    expect(outputs[0]).not.toHaveProperty('spatial')
  })
})

describe('BeGaze export: a stimulus shown again', () => {
  const header = ['Trial', 'Stimulus', 'Participant', 'Category', 'Event Start Trial Time [ms]', 'Event End Trial Time [ms]', 'AOI Name']
  const run = (rows: string[]) => {
    const sut = new BeGazeRowParser(header, '\t')
    const warnings: string[] = []
    const events: string[] = []
    sut.onWarning = w => warnings.push(w)
    sut.onEvent = e => events.push(`${e.stimulus} ${e.participant} ${e.start}`)
    const { outputs, processRows } = createAdapterHarness(sut)
    processRows(rows, { finalize: true })
    return { outputs, warnings, events }
  }

  it('makes each later trial of a stimulus to a participant a stimulus of its own, named alike for everyone', () => {
    const { outputs, warnings, events } = run([
      'Trial001\tweb.png\tP1\tFixation\t0\t100\tA',
      'Trial001\tweb.png\tP1\tFixation\t100\t300\t-',
      'Trial002\tother.png\tP1\tFixation\t0\t100\t-',
      'Trial003\tweb.png\tP1\tFixation\t0\t200\tA',
      'Trial003\tweb.png\tP1\tLeft Click\t50\t-\t-',
      'Trial001\tweb.png\tP2\tFixation\t0\t100\t-',
      'Trial002\tweb.png\tP2\tFixation\t0\t100\t-',
    ])
    expect(outputs.map(o => `${o.participant} ${o.stimulus} ${o.start}-${o.end}`)).toEqual([
      'P1 web.png 0-100',
      'P1 web.png 100-300',
      'P1 other.png 0-100',
      'P1 web.png (2) 0-200',
      'P2 web.png 0-100',
      'P2 web.png (2) 0-100',
    ])
    expect(events).toEqual(['web.png (2) P1 50'])
    expect(warnings).toEqual(['web.png was shown again to P1 and P2, kept apart as web.png (2).'])
  })

  it('reads one showing per stimulus without a Trial column, as before', () => {
    const sut = new BeGazeRowParser(header.slice(1), '\t')
    const { outputs, processRows } = createAdapterHarness(sut)
    processRows(['web.png\tP1\tFixation\t0\t100\t-', 'web.png\tP1\tFixation\t0\t200\t-'], { finalize: true })
    expect(outputs.map(o => o.stimulus)).toEqual(['web.png', 'web.png'])
  })
})
