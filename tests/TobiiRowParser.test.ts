/**
 * TobiiRowParser on a real Tobii Glasses export (trimmed): one recording,
 * one snapshot interval with mapped gaze, no media column. The snapshot is a
 * frame recording of its own, with the units, AOI hits and mapped points
 * the 1.x interval reader gave its interval stimulus.
 *
 * @see $lib/data/ingest/formats/lib/rows/TobiiRowParser.ts
 */
import { describe, it, expect } from 'vitest'
import { testMobileTsvData } from './TobiiRowParser.test.data'
import { runTobiiParser } from './helpers/ingestAdapterHarness'
import { tobiiConfig } from '$lib/data/ingest/formats/lib/rows/tobiiParsingConfig'

describe('TobiiRowParser', () => {
  it('first unit has its category, duration, AOI and frame, timed from the interval start', () => {
    const [head, ...rows] = testMobileTsvData.split('\n')
    const header = head.split('\t')
    const { outputs } = runTobiiParser(rows, tobiiConfig(null), header)
    const first = outputs[0]
    expect(first.categoryId).toBe(0)
    expect(first.aoi).toEqual(['Kameny'])
    expect(first.stimulus).toBe('geostul_snap')
    expect(first.participant).toBe('Y1')
    expect(first.recording).toBe('Recording 16, geostul_snap')
    expect(first.start).toBe(0)
    expect(first.end - first.start).toBeCloseTo(460.8345, 1)
  })

  it('reads the mapped fixation point of the snapshot frame', () => {
    const [head, ...rows] = testMobileTsvData.split('\n')
    const header = head.split('\t')
    const { outputs } = runTobiiParser(rows, tobiiConfig(null), header)
    const points = outputs.filter(unit => unit.spatial !== undefined)
    expect(points.length).toBeGreaterThan(0)
    expect(points[0].spatial).toEqual({ x: 1213, y: 735 })
  })
})
