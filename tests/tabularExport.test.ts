import { AoiTable } from '$lib/data/aois/table'
import { describe, expect, it } from 'vitest'
import type { DataType } from '../src/lib/data/types'
import { evidenceOf } from './helpers/evidenceFixtures'
import { aoisFromRows } from './helpers/aoiTable'
import { makeDataType } from './helpers/dataTypeFixtures'
import { channelsOfRows, tableOfRows } from './helpers/libraryTables'
import { buildTabularExport } from '../src/lib/data/export/controller'
import { readBlobZip, readZipEntry } from '../src/lib/data/zip/blobZip'
import { segmentTable } from '../src/lib/data/export/mappers/segments'
import { eventTable } from '../src/lib/data/export/mappers/events'
import type { ExportTable } from '../src/lib/data/export/mappers/utils'
import type { CsvFormatOptions } from '../src/lib/data/export/encoders/csv'

// Pins the delivered bytes of the segment and event exports, one CSV and a ZIP of per-recording CSVs.

function segmentData(): DataType {
  const evidence = evidenceOf(
    [
      [
        [[0.5, 100.25, 0, 0], [100.25, 250, 0]],
        [[10, 30.125, 0, 0]],
      ],
    ],
    [[[[10.5, 20], null], [[1, 2]]]]
  )
  return makeDataType([[]], {
    stimuli: tableOfRows([['Stim; A', 'Stim; A']], [0]),
    participants: tableOfRows([['P1', 'P1'], ['P "2"', 'P "2"']]),
    metricInstances: [],
    ...aoisFromRows([[['AOI 1', 'AOI 1', '#ff0000']]], [], evidence),
  })
}

function eventData(): DataType {
  return makeDataType([[[], []]], {
    stimuli: tableOfRows([['S1', 'StimulusOne']]),
    participants: tableOfRows([['Alice', 'Alice'], ['Bob', 'Bob']]),
    metricInstances: [],
    aois: AoiTable.empty(),
    ...channelsOfRows([[['Click', 'Action', '#111'], ['Blink', 'Blink', '#333']]], [[[[10.5, 0, 50, 2.25], [30, 0]], [[5, 0], []]]]),
  })
}

const comma: CsvFormatOptions = { decimalSeparator: ',' }

async function delivered(
  exportType: 'csv' | 'individual-csv',
  table: ExportTable,
  csvOptions?: CsvFormatOptions
): Promise<string> {
  const { content, extension } = await buildTabularExport(exportType, 'export', '', () => table, csvOptions)
  // The byte order mark is invisible in a snapshot: it is spelled out.
  const text = async (blob: Blob) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(await blob.arrayBuffer()).replace(/\uFEFF/g, '<BOM>')
  if (extension === '.csv') return `${extension}\n${await text(content as Blob)}`
  const entries = await readBlobZip(content as Blob)
  const files = await Promise.all([...entries.values()].map(async entry => `${entry.name}\n${await text(await readZipEntry(content as Blob, entry))}`))
  return `${extension}\n${files.join('\n---\n')}`
}

describe('tabular export bytes', () => {
  it('segments, one CSV, decimal comma', async () => {
    const data = segmentData()
    expect(
      await delivered('csv', segmentTable(data), comma)
    ).toMatchInlineSnapshot(`
      ".csv
      <BOM>stimulus;participant;timestamp;duration;eyemovementtype;AOI;x;y;classifiedby
      "Stim; A";P1;0,5;99,75;Fixation;AOI 1;10,5;20;The file
      "Stim; A";P1;100,25;149,75;Fixation;;;;The file
      "Stim; A";"P ""2""";10;20,125;Fixation;AOI 1;1;2;The file"
    `)
  })

  it('segments, ZIP of recordings, decimal point, raw naming', async () => {
    const data = segmentData()
    expect(
      await delivered('individual-csv', segmentTable(data, { naming: 'raw' }))
    ).toMatchInlineSnapshot(`
      ".zip
      Stim; A_P1_export.csv
      timestamp,duration,eyemovementtype,AOI,x,y,classifiedby
      0.5,99.75,Fixation,AOI 1,10.5,20,The file
      100.25,149.75,Fixation,,,,The file
      ---
      Stim; A_P 2 _export.csv
      timestamp,duration,eyemovementtype,AOI,x,y,classifiedby
      10,20.125,Fixation,AOI 1,1,2,The file"
    `)
  })

  it('events, one CSV, decimal point', async () => {
    const data = eventData()
    expect(await delivered('csv', eventTable(data))).toMatchInlineSnapshot(`
      ".csv
      stimulus,participant,eventName,start,duration
      StimulusOne,Alice,Blink,5,0
      StimulusOne,Alice,Action,10.5,0
      StimulusOne,Alice,Action,50,2.25
      StimulusOne,Bob,Action,30,0"
    `)
  })

  it('events, ZIP of recordings, decimal comma', async () => {
    const data = eventData()
    expect(
      await delivered('individual-csv', eventTable(data), comma)
    ).toMatchInlineSnapshot(`
      ".zip
      StimulusOne_Alice_export.csv
      <BOM>eventName;start;duration
      Blink;5;0
      Action;10,5;0
      Action;50;2,25
      ---
      StimulusOne_Bob_export.csv
      <BOM>eventName;start;duration
      Action;30;0"
    `)
  })
})
