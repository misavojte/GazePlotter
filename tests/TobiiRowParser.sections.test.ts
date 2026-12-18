/**
 * Tobii TSV recordings on the device clock: each (Recording name,
 * Participant name) block is one recording, and its stimuli are sections.
 * Media mode: a run of the media column, its edges halfway between the
 * last row before and the first row in it (the true start lies between
 * them: on the Pro Lab project the demo comes from, the first drawn frame
 * plus the presentation latency fell between the two in 52 of 52 cells).
 * Web mode: the page markers' own times. Units are cut there.
 *
 * @see $lib/data/ingest/formats/lib/rows/TobiiRowParser.ts
 */
import { describe, it, expect } from 'vitest'
import { TOBII_HEADER, tobiiRow, runTobiiParser } from './helpers/ingestAdapterHarness'

const MEDIA = 'Presented Stimulus name'
const HEADER = [...TOBII_HEADER, MEDIA, 'Event value']

const gaze = (ts: number, index: number, media = '', cells: Record<string, string> = {}): string =>
  tobiiRow({ ts, gaze: true, catIdx: index, cells: media ? { [MEDIA]: media, ...cells } : cells }, HEADER)
const event = (ts: number, name: string, value = ''): string => tobiiRow({ ts, event: name, cells: value ? { 'Event value': value } : {} }, HEADER)

describe('Tobii TSV: media sections', () => {
  it('starts and ends a stimulus halfway between samples, and cuts the unit across its edge there', () => {
    // 1000 µs steps; fixation 1 runs over the stimulus start at 2500.
    const { outputs, data } = runTobiiParser([gaze(1000, 1), gaze(2000, 1), gaze(3000, 1, 'Pic'), gaze(4000, 2, 'Pic'), gaze(5000, 3)], {}, HEADER)
    expect(data.evidence.recordings[0].sections).toEqual([{ stimulus: 0, startUs: 2500, endUs: 4500 }])
    expect(outputs.map(u => [u.stimulus, u.start, u.end])).toEqual([
      ['Pic', 0, 1],
      ['Pic', 1, 2],
    ])
  })

  it('a stimulus shown again in one recording is a row of its own, an item named apart', () => {
    const { outputs, data } = runTobiiParser([gaze(1000, 1, 'Pic'), gaze(2000, 2, 'Cross'), gaze(3000, 3, 'Pic')], {}, HEADER)
    expect(data.stimuli.partName).toEqual(['Pic', 'Cross', 'Pic'])
    expect(data.stimuli.itemName.filter(name => name !== '').sort()).toEqual(['Cross', 'Pic', 'Pic (2)'])
    expect(outputs.map(u => u.stimulus)).toEqual(['Pic', 'Cross', 'Pic'])
    // Each show is timed from its own start.
    expect(outputs.map(u => u.start)).toEqual([0, 0, 0])
  })

  it('across a gap, a unit ends and the next starts half a sample interval out', () => {
    const { outputs } = runTobiiParser([gaze(1000, 1, 'Pic'), gaze(2000, 1, 'Pic'), gaze(9000, 2, 'Pic'), gaze(10000, 2, 'Pic')], {}, HEADER)
    expect(outputs.map(u => [u.start, u.end])).toEqual([
      [0, 1.5],
      [7.5, 9.5],
    ])
  })

  it('a participant whose second recording shows other stimuli is one participant', () => {
    const rows = [gaze(1000, 1, 'A'), gaze(2000, 1, 'A'), tobiiRow({ ts: 1000, gaze: true, recording: 'R2', cells: { [MEDIA]: 'B' } }, HEADER)]
    const { data } = runTobiiParser(rows, {}, HEADER)
    expect(data.evidence.recordings.map(r => r.name)).toEqual(['R1', 'R2'])
    expect(new Set(data.participants.partItem).size).toBe(1)
  })
})

describe('Tobii TSV: without a Sensor column', () => {
  it('reads the rows and says that times can differ from Pro Lab', () => {
    const header = HEADER.filter(name => name !== 'Sensor')
    const rows = [1000, 2000, 3000].map(ts => tobiiRow({ ts, gaze: true, catIdx: 1, cells: { [MEDIA]: 'Pic' } }, header))
    const without = runTobiiParser(rows, {}, header)
    expect(without.outputs).toHaveLength(1)
    expect(without.warnings).toContain(
      'The export has no Sensor column, so rows of events and of other sensors are read as eye-tracker rows. The eye movements can come out shorter than in Pro Lab: in one checked glasses recording, saccades by 6 %. Export again with Sensor for exact times.'
    )
    const withSensor = runTobiiParser([1000, 2000, 3000].map(ts => tobiiRow({ ts, gaze: true, catIdx: 1, cells: { [MEDIA]: 'Pic' } }, HEADER)), {}, HEADER)
    expect(withSensor.warnings.some(w => w.includes('no Sensor column'))).toBe(false)
  })
})

describe('Tobii TSV: web sections', () => {
  it('web mode: a page from URLStart to URLEnd, named by its URL', () => {
    const { outputs, data } = runTobiiParser(
      [event(1000, 'URLStart', 'https://a.example'), gaze(1500, 1), gaze(2500, 1), event(3000, 'URLEnd', 'https://a.example')],
      { web: true },
      HEADER
    )
    expect(data.stimuli.partName).toEqual(['https://a.example'])
    expect(data.evidence.recordings[0].sections).toEqual([{ stimulus: 0, startUs: 1000, endUs: 3000 }])
    expect(outputs.map(u => [u.start, u.end])).toEqual([[0.5, 2]])
  })
})
