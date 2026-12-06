import { describe, expect, it } from 'vitest'
import type { DataType } from '../src/lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { generateUnifiedCsv } from '../src/lib/data/export/mappers/segments'

/**
 * One segment referencing three AOIs:
 * - AOI 0 "Left" and AOI 1 "Right" share the displayed name "Region" (grouped)
 * - AOI 2 "Top" is displayed as "Top Area"
 * Category 0 is imported as "Fixation" but renamed (displayed) to "Gaze".
 */
function createData(): DataType {
  return makeDataType([[[[0, 100, 0, 0, 1, 2]]]], {
    stimuli: { data: [['S1', 'StimulusOne']], orderVector: [0] },
    participants: { data: [['P1', 'ParticipantOne']], orderVector: [0] },
    metricInstances: [],
    categories: { data: [['Fixation', 'Gaze', '#000000']], orderVector: [0] },
    aois: {
      data: [
        [
          ['Left', 'Region', '#ff0000'],
          ['Right', 'Region', '#00ff00'],
          ['Top', 'Top Area', '#0000ff'],
        ],
      ],
      orderVector: [[0, 1, 2]],
    },
  })
}

describe('segment export naming', () => {
  it('displayed (default): renamed category, grouped+deduped AOIs, displayed stimulus/participant', async () => {
    const lines = (await generateUnifiedCsv(createData()).text()).split('\n')
    expect(lines[1]).toBe('StimulusOne,ParticipantOne,0,100,Gaze,Region|Top Area')
  })

  it('raw: original category name, every AOI listed, no grouping, raw stimulus/participant', async () => {
    const lines = (await generateUnifiedCsv(
      createData(),
      undefined,
      undefined,
      false,
      undefined,
      undefined,
      'raw'
    ).text()).split('\n')
    expect(lines[1]).toBe('S1,P1,0,100,Fixation,Left|Right|Top')
  })
})

describe('segment export AOI narrowing', () => {
  it('keeps the row and lists only the kept AOIs, by displayed name', async () => {
    const lines = (await generateUnifiedCsv(createData(), undefined, undefined, false, new Set(['Top Area'])).text())
      .split('\n')
    expect(lines[1]).toBe('StimulusOne,ParticipantOne,0,100,Gaze,Top Area')
  })

  it('raw naming keeps every original AOI behind a kept displayed name', async () => {
    const lines = (await generateUnifiedCsv(
      createData(),
      undefined,
      undefined,
      false,
      new Set(['Region']),
      undefined,
      'raw'
    ).text()).split('\n')
    expect(lines[1]).toBe('S1,P1,0,100,Fixation,Left|Right')
  })

  it('a segment with no kept AOI stays, with an empty AOI cell', async () => {
    const lines = (await generateUnifiedCsv(createData(), undefined, undefined, false, new Set(['Elsewhere'])).text())
      .split('\n')
    expect(lines[1]).toBe('StimulusOne,ParticipantOne,0,100,Gaze,')
  })
})

describe('individual CSV zip entry names', () => {
  it('replaces path separators and reserved characters, leaves clean names alone', async () => {
    const { buildTabularExport } = await import('../src/lib/data/export/controller')
    const { readBlobZip } = await import('../src/lib/data/zip/blobZip')
    const payload = await buildTabularExport(
      'individual-csv',
      'export',
      '',
      () => '',
      () => [
        { fileName: 'Task 1/2:a', content: 'x' },
        { fileName: 'Plain', content: 'y' },
      ]
    )
    const entries = await readBlobZip(payload.content as Blob)
    expect([...entries.keys()].sort()).toEqual(['Plain_export.csv', 'Task 1 2 a_export.csv'])
  })

  it('suffixes names that collide after sanitising instead of dropping one', async () => {
    const { buildTabularExport } = await import('../src/lib/data/export/controller')
    const { readBlobZip } = await import('../src/lib/data/zip/blobZip')
    const payload = await buildTabularExport(
      'individual-csv',
      'export',
      '',
      () => '',
      () => [
        { fileName: 'A/B', content: '1' },
        { fileName: 'A:B', content: '2' },
        { fileName: 'A*B', content: '3' },
      ]
    )
    const entries = await readBlobZip(payload.content as Blob)
    expect([...entries.keys()].sort()).toEqual([
      'A B_export (2).csv',
      'A B_export (3).csv',
      'A B_export.csv',
    ])
  })

  it('treats names differing only by case as collisions, keeping original casing', async () => {
    const { buildTabularExport } = await import('../src/lib/data/export/controller')
    const { readBlobZip } = await import('../src/lib/data/zip/blobZip')
    const payload = await buildTabularExport(
      'individual-csv',
      'export',
      '',
      () => '',
      () => [
        { fileName: 'a', content: '1' },
        { fileName: 'A', content: '2' },
      ]
    )
    const entries = await readBlobZip(payload.content as Blob)
    expect([...entries.keys()].sort()).toEqual(['A_export (2).csv', 'a_export.csv'])
  })

  it('treats precomposed and combining-accent forms of a name as collisions, keeping emitted names', async () => {
    const { buildTabularExport } = await import('../src/lib/data/export/controller')
    const { readBlobZip } = await import('../src/lib/data/zip/blobZip')
    const precomposed = 'é'
    const decomposed = 'é'
    const payload = await buildTabularExport(
      'individual-csv',
      'export',
      '',
      () => '',
      () => [
        { fileName: precomposed, content: '1' },
        { fileName: decomposed, content: '2' },
      ]
    )
    const entries = await readBlobZip(payload.content as Blob)
    expect([...entries.keys()].sort()).toEqual([
      `${decomposed}_export (2).csv`,
      `${precomposed}_export.csv`,
    ])
  })
})

describe('segment export round trip', () => {
  it('re-imports a multi-AOI segment as separate AOIs', async () => {
    const { ingest } = await import('../src/lib/data/ingest/ingest')
    const { getAois } = await import('../src/lib/data/engine')
    const csv = (await generateUnifiedCsv(createData(), undefined, undefined, false, undefined, undefined, 'raw').text())
    const { engine } = await ingest([new File([csv], 'segments.csv')])
    const names = getAois(engine, 0).map(a => a.displayedName).sort()
    expect(names).toEqual(['Left', 'Right', 'Top'])
  }, 30000)
})
