/**
 * Vitest tests for GazePointRowParser
 *
 * @module GazePointRowParser
 * @see $lib/data/ingest/formats/lib/rows/GazePointRowParser.ts
 */

import { describe, it, expect } from 'vitest'
import { GazePointRowParser } from '../src/lib/data/ingest/formats/lib/rows/GazePointRowParser'
import { createAdapterHarness } from './helpers/ingestAdapterHarness'

const separator = ','
const header =
  'MEDIA_ID,MEDIA_NAME,TIME(2021/07/13 09:21:09.801),FPOGS,FPOGD,FPOGID,BKID,BKDUR,AOI,'.split(
    separator
  )

const fixRow1 = '0,Slide0,0.06689,0.00000,0.06689,1,0,0.00000,,'
const fixRow2 = '0,Slide0,0.13378,0.06689,0.06689,2,0,0.00000,,'

const rawRow1 = '2,Slide01,1.52063,1.38635,0.13428,6,0,0.00000,Right-AOI 4,'
const rawRow2 = '2,Slide01,1.54968,1.38635,0.16333,6,0,0.00000,Right-AOI 4,'
const rawRow3 = '2,Slide01,1.57410,1.38635,0.16333,6,157,0.00000,,'
const rawRow4 = '2,Slide01,1.71008,1.38635,0.16333,6,0,0.13605,,' // with blink dur info
const rawRow5 = '2,Slide01,1.74805,1.72827,0.01978,7,0,0.00000,Right-AOI 4,'
const rawRow6 = '2,Slide01,1.91528,1.72827,0.18701,7,0,0.00000,Right-AOI 4,'
const rawRow7 = '2,Slide01,1.92200,1.72827,0.18701,7,0,0.00000,,'
const rawRow8 = '2,Slide01,1.93200,1.72827,0.18701,7,0,0.00000,,'
const rawRow9 = '2,Slide01,1.94200,1.93200,0.10000,8,0,0.00000,,'

describe('GazePoint Reducer', () => {
  it('Construct Reducer', () => {
    const reducer = new GazePointRowParser(header, 'P1', separator)
    expect(reducer).toBeInstanceOf(GazePointRowParser)
  })
  it('reads the seconds of the file as ms', () => {
    const reducer = new GazePointRowParser(header, 'P1', separator)
    const { outputs, processRow, finalize } = createAdapterHarness(reducer)
    processRow(fixRow1)
    expect(outputs).toHaveLength(0)
    processRow(fixRow2)
    const result2 = outputs[0]
    expect(result2.aoi).toBeNull()
    expect(result2.categoryId).toBe(0)
    // The file opens on a fixation that began at 0 of its clock: time 0 is there.
    expect(result2.start).toBeCloseTo(0, 5)
    expect(result2.end).toBeCloseTo(66.89, 5)
    expect(result2.participant).toBe('P1')
    expect(result2.stimulus).toBe('Slide0')
    finalize()
    const result3 = outputs[1]
    expect(result3.aoi).toBeNull()
    expect(result3.categoryId).toBe(0)
    expect(result3.start).toBeCloseTo(66.89, 5)
    expect(result3.end).toBeCloseTo(133.78, 5)
    expect(result3.participant).toBe('P1')
    expect(result3.stimulus).toBe('Slide0')
  })
  it('reads fixations and blinks, from the start of the fixation that opens the file', () => {
    const reducer = new GazePointRowParser(header, 'P1', separator)
    const { outputs, processRow } = createAdapterHarness(reducer)
    // Time 0 is the start of the fixation running on the first row: 1386.35 ms on the file's clock.
    processRow(rawRow1)
    processRow(rawRow2)
    processRow(rawRow3)
    const result1 = outputs[0]
    expect(result1.aoi?.[0]).toBe('Right-AOI 4')
    expect(result1.categoryId).toBe(0)
    expect(result1.start).toBeCloseTo(0, 5)
    expect(result1.end).toBeCloseTo(1549.68 - 1386.35, 5)
    expect(result1.participant).toBe('P1')
    processRow(rawRow4)
    processRow(rawRow5)
    const blinkResult = outputs[1]
    expect(blinkResult.aoi).toBeNull()
    expect(blinkResult.categoryId).toBe(1)
    expect(blinkResult.start).toBeCloseTo(1574.1 - 1386.35, 5)
    expect(blinkResult.end).toBeCloseTo(1710.08 - 1386.35, 5)
    processRow(rawRow6)
    processRow(rawRow7)
    const result2 = outputs[2]
    expect(result2.aoi?.[0]).toBe('Right-AOI 4')
    expect(result2.categoryId).toBe(0)
    expect(result2.start).toBeCloseTo(1728.27 - 1386.35, 5)
    expect(result2.end).toBeCloseTo(1915.28 - 1386.35, 5)
  })

  it('starts each stimulus at its onset, and a stimulus shown again on its first clock', () => {
    const reducer = new GazePointRowParser(header, 'P1', separator)
    const { outputs, processRow, finalize } = createAdapterHarness(reducer)
    // MEDIA_ID,MEDIA_NAME,TIME,FPOGS,FPOGD,FPOGID,BKID,BKDUR,AOI
    processRow('0,A,0.100,0.100,0.010,1,0,0,,')
    processRow('0,A,0.200,0.100,0.100,1,0,0,,')
    // B appears between the rows at 0.200 and 0.220 s: time 0 at 210 ms. The fixation running across the change starts there on B.
    processRow('1,B,0.220,0.150,0.070,1,0,0,,')
    processRow('1,B,0.300,0.150,0.150,1,0,0,,')
    processRow('1,B,0.400,0.350,0.050,2,0,0,,')
    processRow('1,B,0.500,0.350,0.150,2,0,0,,')
    // A again: on A's clock, after its first showing, so the two do not lie over each other.
    processRow('0,A,0.600,0.550,0.050,3,0,0,,')
    processRow('0,A,0.700,0.550,0.150,3,0,0,,')
    finalize()
    const fixations = outputs.map(o => [o.stimulus, Math.round(o.start * 100) / 100, Math.round(o.end * 100) / 100])
    expect(fixations).toEqual([
      ['A', 0, 100],
      ['B', 0, 90],
      ['B', 140, 290],
      ['A', 450, 600],
    ])
  })

  it('reclassifies FPOGV=0 (lost-track) runs as a distinct Invalid segment, not a fixation', () => {
    // Header WITH the FPOGV validity flag (1 = valid, 0 = lost track).
    const headerV =
      'MEDIA_ID,MEDIA_NAME,TIME,FPOGS,FPOGD,FPOGID,BKID,BKDUR,AOI,FPOGV'.split(
        separator
      )
    const reducer = new GazePointRowParser(headerV, 'P1', separator)
    const { outputs, processRow, finalize } = createAdapterHarness(reducer)
    // valid fixation, then two lost-track samples (FPOGD>0 so they would have
    // polluted a fixation if validity were ignored), then a valid fixation.
    processRow('0,Slide0,0.10,0.00,0.10,1,0,0.0,,1')
    processRow('0,Slide0,0.20,0.00,0.10,1,0,0.0,,0')
    processRow('0,Slide0,0.30,0.00,0.10,1,0,0.0,,0')
    processRow('0,Slide0,0.40,0.40,0.05,2,0,0.0,,1')
    finalize()

    // The lost-track run becomes its own segment, distinct from Fixation.
    const invalid = outputs[1]
    expect(invalid.categoryId).not.toBe(0) // not a fixation
    expect(invalid.start).toBeCloseTo(200, 5)
    expect(invalid.end).toBeCloseTo(300, 5)
    // The surrounding fixations are still fixations.
    expect(outputs[0].categoryId).toBe(0)
    expect(outputs[2].categoryId).toBe(0)
  })

  it('ignores validity when no FPOGV column is present (unchanged behaviour)', () => {
    const reducer = new GazePointRowParser(header, 'P1', separator)
    const { outputs, processRow, finalize } = createAdapterHarness(reducer)
    processRow(fixRow1)
    processRow(fixRow2)
    finalize()
    // Same two fixations as the original test — no Invalid category introduced.
    expect(outputs.every(o => o.categoryId === 0)).toBe(true)
  })
})
