import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows } from './helpers/aoiTable'
import { describe, expect, it } from 'vitest'
import type { DataType } from '../src/lib/data/types'
import { evidenceOf } from './helpers/evidenceFixtures'
import type { Evidence } from '../src/lib/data/evidence/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { segmentTable } from '../src/lib/data/export/mappers/segments'
import { batchCsvs, unifiedCsv } from '../src/lib/data/export/mappers/utils'

const texts = (files: { fileName: string; content: Blob }[]) =>
  Promise.all(files.map(async f => ({ fileName: f.fileName, content: await f.content.text() })))

// Takes PREBUILT evidence (the spatial cases build it directly), so the
// override wins over makeDataType's nested-array wrap.
function createData(evidence: Evidence): DataType {
  return makeDataType([[]], {
    stimuli: tableOfRows([['Stimulus A', 'Stimulus A']], [0]),
    participants: tableOfRows([['Participant A', 'Participant A']], [0]),
    metricInstances: [],
    ...aoisFromRows([[['AOI 1', 'AOI 1', '#ff0000']]], [], evidence),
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
    const data = createData(evidenceOf(segmentsJson))
    data.participants = tableOfRows([['Participant A'], ['Participant B']])

    const csv = (await unifiedCsv(segmentTable(data, { participantIds: new Set(['1']) })).text())
    const lines = csv.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[1]).toBe('Stimulus A,Participant B,0,200,Fixation,AOI 1,The file')

    // Undefined filter keeps every participant (backward-compatible default).
    const all = (await unifiedCsv(segmentTable(data)).text())
    expect(all.split('\n')).toHaveLength(3)
  })
})

describe('segmented export spatial columns', () => {
  it('exports legacy segmented CSV columns when no spatial data is available', async () => {
    const segmentsJson: number[][][][] = [[[[0, 100, 0, 0]]]]
    const data = createData(evidenceOf(segmentsJson))

    const csv = (await unifiedCsv(segmentTable(data)).text())
    const lines = csv.split('\n')

    expect(lines[0]).toBe(
      'stimulus,participant,timestamp,duration,eyemovementtype,AOI,classifiedby'
    )
    expect(lines[1]).toBe('Stimulus A,Participant A,0,100,Fixation,AOI 1,The file')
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
    const data = createData(evidenceOf(segmentsJson, spatialData))

    const csv = (await unifiedCsv(segmentTable(data)).text())
    const lines = csv.split('\n')

    expect(lines[0]).toBe(
      'stimulus,participant,timestamp,duration,eyemovementtype,AOI,x,y,classifiedby'
    )
    expect(lines[1]).toBe('Stimulus A,Participant A,0,100,Fixation,AOI 1,10,20,The file')
    expect(lines[2]).toBe('Stimulus A,Participant A,100,100,Fixation,,,,The file')
  })

  it('exports batch CSV with x/y columns when spatial data exists', async () => {
    const segmentsJson: number[][][][] = [[[[0, 100, 0, 0]]]]
    const spatialData: (number[] | null)[][][] = [[[[15, 25]]]]
    const data = createData(evidenceOf(segmentsJson, spatialData))

    const batch = (await texts(batchCsvs(segmentTable(data))))

    expect(batch).toHaveLength(1)
    const lines = batch[0].content.split('\n')

    expect(lines[0]).toBe('timestamp,duration,eyemovementtype,AOI,x,y,classifiedby')
    expect(lines[1]).toBe('0,100,Fixation,AOI 1,15,25,The file')
  })
})
