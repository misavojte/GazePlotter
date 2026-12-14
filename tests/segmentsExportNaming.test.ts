import { tableOfRows } from './helpers/libraryTables'
import { describe, expect, it, vi } from 'vitest'
import { HitIndex } from '../src/lib/data/hits/hitIndex'
import type { DataType } from '../src/lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { segmentTable } from '../src/lib/data/export/mappers/segments'
import { unifiedCsv, type ExportTable } from '../src/lib/data/export/mappers/utils'
import { buildTabularExport } from '../src/lib/data/export/controller'
import { readBlobZip } from '../src/lib/data/zip/blobZip'

/**
 * One segment referencing three AOIs:
 * - AOI 0 "Left" and AOI 1 "Right" share the displayed name "Region" (grouped)
 * - AOI 2 "Top" is displayed as "Top Area"
 * Category 0 is imported as "Fixation" but renamed (displayed) to "Gaze".
 */
function createData(): DataType {
  return makeDataType([[[[0, 100, 0, 0, 1, 2]]]], {
    stimuli: tableOfRows([['S1', 'StimulusOne']], [0]),
    participants: tableOfRows([['P1', 'ParticipantOne']], [0]),
    metricInstances: [],
    categories: tableOfRows([['Fixation', 'Gaze', '#000000']], [0]),
  }, {
    rows: [
      [
        ['Left', 'Region', '#ff0000'],
        ['Right', 'Region', '#00ff00'],
        ['Top', 'Top Area', '#0000ff'],
      ],
    ],
  })
}

describe('segment export naming', () => {
  it('displayed (default): renamed category, grouped+deduped AOIs, displayed stimulus/participant', async () => {
    const lines = (await unifiedCsv(segmentTable(createData())).text()).split('\n')
    expect(lines[1]).toBe('StimulusOne,ParticipantOne,0,100,Gaze,Region|Top Area,The file')
  })

  it('raw: original category name, every AOI listed, no grouping, raw stimulus/participant', async () => {
    const lines = (await unifiedCsv(segmentTable(createData(), { naming: 'raw' })).text()).split('\n')
    expect(lines[1]).toBe('S1,P1,0,100,Fixation,Left|Right|Top,The file')
  })
})

describe('segment export AOI narrowing', () => {
  it('keeps the row and lists only the kept AOIs, by displayed name', async () => {
    const lines = (await unifiedCsv(segmentTable(createData(), { keepAoiNames: new Set(['Top Area']) })).text())
      .split('\n')
    expect(lines[1]).toBe('StimulusOne,ParticipantOne,0,100,Gaze,Top Area,The file')
  })

  it('raw naming keeps every original AOI behind a kept displayed name', async () => {
    const lines = (await unifiedCsv(segmentTable(createData(), { keepAoiNames: new Set(['Region']), naming: 'raw' })).text()).split('\n')
    expect(lines[1]).toBe('S1,P1,0,100,Fixation,Left|Right,The file')
  })

  it('a segment with no kept AOI stays, with an empty AOI cell', async () => {
    const lines = (await unifiedCsv(segmentTable(createData(), { keepAoiNames: new Set(['Elsewhere']) })).text())
      .split('\n')
    expect(lines[1]).toBe('StimulusOne,ParticipantOne,0,100,Gaze,,The file')
  })
})

describe('individual CSV zip entry names', () => {
  /** A table of one row per recording, the stimuli given, all of participant "x". */
  const recordings = (...stimuli: string[]): ExportTable => ({
    header: ['n'],
    rows: sink => stimuli.forEach((stimulus, n) => (sink.recording(stimulus, 'x'), sink.row([n]))),
  })
  const entryNames = async (table: ExportTable) => {
    const payload = await buildTabularExport('individual-csv', 'export', '', () => table)
    return [...(await readBlobZip(payload.content as Blob)).keys()].sort()
  }

  it('replaces path separators and reserved characters, leaves clean names alone', async () => {
    expect(await entryNames(recordings('Task 1/2:a', 'Plain'))).toEqual(['Plain_x_export.csv', 'Task 1 2 a_x_export.csv'])
  })

  it('suffixes names that collide after sanitising instead of dropping one', async () => {
    expect(await entryNames(recordings('A/B', 'A:B', 'A*B'))).toEqual([
      'A B_x_export (2).csv',
      'A B_x_export (3).csv',
      'A B_x_export.csv',
    ])
  })

  it('treats names differing only by case as collisions, keeping original casing', async () => {
    expect(await entryNames(recordings('a', 'A'))).toEqual(['A_x_export (2).csv', 'a_x_export.csv'])
  })

  it('treats precomposed and combining-accent forms of a name as collisions, keeping emitted names', async () => {
    const precomposed = '\u00e9'
    const decomposed = 'e\u0301'
    expect(await entryNames(recordings(precomposed, decomposed))).toEqual([
      `${decomposed}_x_export (2).csv`,
      `${precomposed}_x_export.csv`,
    ])
  })
})

describe('segment export round trip', () => {
  it('re-imports a multi-AOI segment as separate AOIs', async () => {
    const { ingest } = await import('../src/lib/data/ingest/ingest')
    const { getAois } = await import('../src/lib/data/engine')
    const csv = (await unifiedCsv(segmentTable(createData(), { naming: 'raw' })).text())
    const { engine } = await ingest([new File([csv], 'segments.csv')])
    const names = getAois(engine, 0).map(a => a.name).sort()
    expect(names).toEqual(['Left', 'Right', 'Top'])
  }, 30000)
})

describe('segment export memory', () => {
  it('builds each cell block without keeping it, rows unchanged', async () => {
    const block = vi.spyOn(HitIndex.prototype, 'block')
    try {
      const lines = (await unifiedCsv(segmentTable(createData())).text()).split('\n')
      expect(lines[1]).toBe('StimulusOne,ParticipantOne,0,100,Gaze,Region|Top Area,The file')
      expect(block).toHaveBeenCalled()
      for (const call of block.mock.calls) expect(call[2]).toBe(false)
      // Not kept: a second unkept read builds afresh, the same block by value.
      const first = block.mock.results[0].value
      expect(first).not.toBeNull()
      const index = block.mock.contexts[0] as HitIndex
      const again = index.block(0, 0, false)
      expect(again).not.toBe(first)
      expect(again).toEqual(first)
    } finally {
      block.mockRestore()
    }
  })
})
