import { describe, expect, it } from 'vitest'
import type { DataType } from '../src/lib/data/types'
import { jsonSegmentsToBinary } from '../src/lib/data/binary'
import { makeDataType } from './helpers/dataTypeFixtures'
import {
  generateMetadataForBatchCsv,
  generateUnifiedCsv,
} from '../src/lib/data/export/mappers/segments'

const texts = (files: { fileName: string; content: Blob }[]) =>
  Promise.all(files.map(async f => ({ fileName: f.fileName, content: await f.content.text() })))

// Takes PREBUILT binary segments (the spatial cases build them directly), so
// the override wins over makeDataType's nested-array wrap.
function createData(segments: DataType['segments']): DataType {
  return makeDataType([[]], {
    capabilities: {
      segmented: segments.segmentBuffer.length / 6 > 0,
      spatial: segments.hasSpatialData,
      event: false,
    },
    stimuli: {
      data: [['Stimulus A', 'Stimulus A']],
      orderVector: [0],
    },
    participants: {
      data: [['Participant A', 'Participant A']],
      orderVector: [0],
    },
    metricInstances: [],
    aois: {
      data: [[['AOI 1', 'AOI 1', '#ff0000']]],
      orderVector: [[0]],
    },
    segments,
  })
}

describe('segmented export participant filter', () => {
  it('exports only the selected participants', async () => {
    const segmentsJson: number[][][][] = [
      [
        [[0, 100, 0, 0]], // Participant A (index 0)
        [[0, 200, 0, 0]], // Participant B (index 1)
      ],
    ]
    const data = createData(jsonSegmentsToBinary(segmentsJson))
    data.participants = {
      data: [
        ['Participant A', 'Participant A'],
        ['Participant B', 'Participant B'],
      ],
      orderVector: [0, 1],
    }

    const csv = (await generateUnifiedCsv(data, undefined, new Set(['1'])).text())
    const lines = csv.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toBe('Stimulus A,Participant B,0,200,Fixation,AOI 1')

    // Undefined filter keeps every participant (backward-compatible default).
    const all = (await generateUnifiedCsv(data).text())
    expect(all.split('\n')).toHaveLength(3)
  })
})

describe('segmented export spatial columns', () => {
  it('exports legacy segmented CSV columns when no spatial data is available', async () => {
    const segmentsJson: number[][][][] = [[[[0, 100, 0, 0]]]]
    const data = createData(jsonSegmentsToBinary(segmentsJson))

    const csv = (await generateUnifiedCsv(data).text())
    const lines = csv.split('\n')

    expect(lines[0]).toBe(
      'stimulus,participant,timestamp,duration,eyemovementtype,AOI'
    )
    expect(lines[1]).toBe('Stimulus A,Participant A,0,100,Fixation,AOI 1')
  })

  it('exports x and y columns for segmented CSV when spatial data exists', async () => {
    const segmentsJson: number[][][][] = [
      [
        [
          [0, 100, 0, 0],
          [100, 200, 0],
        ],
      ],
    ]
    const spatialData: (number[] | null)[][][] = [[[[10, 20], null]]]
    const data = createData(jsonSegmentsToBinary(segmentsJson, spatialData))

    const csv = (await generateUnifiedCsv(data).text())
    const lines = csv.split('\n')

    expect(lines[0]).toBe(
      'stimulus,participant,timestamp,duration,eyemovementtype,AOI,x,y'
    )
    expect(lines[1]).toBe('Stimulus A,Participant A,0,100,Fixation,AOI 1,10,20')
    expect(lines[2]).toBe('Stimulus A,Participant A,100,100,Fixation,,,')
  })

  it('exports batch CSV with x/y columns when spatial data exists', async () => {
    const segmentsJson: number[][][][] = [[[[0, 100, 0, 0]]]]
    const spatialData: (number[] | null)[][][] = [[[[15, 25]]]]
    const data = createData(jsonSegmentsToBinary(segmentsJson, spatialData))

    const batch = (await texts(generateMetadataForBatchCsv(data)))

    expect(batch).toHaveLength(1)
    const lines = batch[0].content.split('\n')

    expect(lines[0]).toBe('timestamp,duration,eyemovementtype,AOI,x,y')
    expect(lines[1]).toBe('0,100,Fixation,AOI 1,15,25')
  })
})
