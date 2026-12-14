/**
 * CHARACTERIZATION TESTS — ingest, end to end.
 *
 * Phase 0 of the ingest v2 refactor. Runs the REAL `IngestJob` in-process
 * (no worker) over small synthetic files and pins the produced `DataType`
 * as a JSON digest: names, categories, gaze point columns, and the exact decoded
 * segment tuples per (stimulus, participant). These digests were pinned
 * against the pre-refactor `EyePipeline` and must never drift.
 *
 * Inline snapshots are auto-filled by vitest on first run and reviewed by
 * hand — they ARE the spec; do not regenerate them casually.
 */

import { describe, expect, test } from 'vitest'
import { IngestJob } from '$lib/data/ingest/kernel/job'
import { streamSource } from '$lib/data/ingest/kernel/source'
import type { IngestResult } from '$lib/data/ingest/kernel/result'
import { FORMAT_REGISTRY } from '$lib/data/ingest/formats/registry'
import { TestRows, stimulusRows } from './helpers/evidenceFixtures'
import type { DataType } from '$lib/data/types'
import type { ParseSettings } from '$lib/data/ingest/types'
import { testMobileTsvData, unclosedMobileTsvData } from './TobiiRowParser.test.data'
import { DEFAULT_AOI_COLORS } from '$lib/color'

function streamFromString(content: string, chunkSize = 64 * 1024) {
  const bytes = new TextEncoder().encode(content)
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += chunkSize) {
        controller.enqueue(
          bytes.subarray(i, Math.min(i + chunkSize, bytes.length))
        )
      }
      controller.close()
    },
  })
}

async function runPipeline(
  files: Array<{ name: string; content: string }>,
  options: { userInput?: string; chunkSize?: number } = {}
): Promise<{ data: DataType; settings: ParseSettings; warnings: string[] }> {
  const job = new IngestJob(
    files.map(f => f.name),
    FORMAT_REGISTRY,
    {
      prompt: async () => options.userInput ?? '',
      reportBytes: () => {}, skipBytes: () => {},
    }
  )
  let result: IngestResult | null = null
  for (const file of files) {
    result = await job.add(
      streamSource(file.name, streamFromString(file.content, options.chunkSize))
    )
  }
  if (!result) throw new Error('job did not produce a final result')
  if (result.kind !== 'dataset') throw new Error('expected a dataset result')
  return {
    data: result.data,
    settings: result.settings,
    warnings: result.warnings ?? [],
  }
}

/**
 * Digest of a DataType for snapshot pinning: everything semantically
 * observable, nothing incidental. Segment tuples are
 * [start, end, categoryId, aoiIds[]] in storage order.
 */
function digest(data: DataType) {
  const reader = new TestRows(data)
  const segments: Record<string, Array<[number, number, number, number[]]>> = {}
  for (let s = 0; s < data.stimuli.partIds; s++) {
    for (let p = 0; p < data.participants.partIds; p++) {
      const tuples: Array<[number, number, number, number[]]> = []
      reader.forEachSegment(s, p, i => {
        tuples.push([
          Number(reader.getSegmentStart(i).toFixed(3)),
          Number(reader.getSegmentEnd(i).toFixed(3)),
          reader.getSegmentCategory(i),
          Array.from(reader.getRawAois(i)),
        ])
      })
      if (tuples.length > 0) {
        segments[`${data.stimuli.partName[s]}/${data.participants.partName[p]}`] = tuples
      }
    }
  }
  return {
    // The names in the file, one per row (part ids are the rows' ids).
    stimuli: data.stimuli.partName,
    participants: data.participants.partName,
    categories: data.categories.partName,
    // Names only: colors are OWNED by the 'AOI default colors' test below, and
    // digesting them here made a pure palette edit rewrite four decoding
    // snapshots.
    aois: data.stimuli.partName.map((_, s) => stimulusRows(data, s)),
    isOrdinalOnly: data.isOrdinalOnly,
    hasSpatialData: data.evidence.segments.x !== null,
    segments,
  }
}

const csvContent = `Time,Participant,Stimulus,AOI
0,P1,Map_A,Region_1
1,P1,Map_A,Region_1
2,P1,Map_A,Region_2
3,P1,Map_A,
4,P2,Map_A,Region_1
5,P2,Map_A,Region_1
6,P1,Map_B,Region_1
7,P1,Map_B,Region_2`

describe('AOI default colors', () => {
  test('are assigned in name (display) order, not encounter order', async () => {
    // AOIs are ENCOUNTERED reverse-alphabetically (Zone_B before Zone_A) but
    // DISPLAYED name-sorted (Zone_A first). The default color must follow the
    // displayed name order — the alphabetically-first AOI gets the first
    // palette color — regardless of the order the rows were seen in the data.
    const { data } = await runPipeline([
      {
        name: 'data.csv',
        content: [
          'Time,Participant,Stimulus,AOI',
          '0,P1,S1,Zone_B',
          '1,P1,S1,Zone_A',
        ].join('\n'),
      },
    ])
    // data.aois.data[0] is indexed by encounter-order id: [Zone_B, Zone_A];
    // the catalog is in name order, and colours follow it.
    expect(stimulusRows(data, 0).map(r => r[0])).toEqual(['Zone_B', 'Zone_A'])
    const byName = Object.fromEntries(data.aois.list.map(e => [e.name, e.color]))
    expect(byName['Zone_A']).toBe(DEFAULT_AOI_COLORS[0])
    expect(byName['Zone_B']).toBe(DEFAULT_AOI_COLORS[1])
  })
})

describe('pipeline end-to-end: csv', () => {
  test('single file produces the pinned dataset', async () => {
    const { data, settings } = await runPipeline([
      { name: 'data.csv', content: csvContent },
    ])
    expect(settings).toEqual({
      type: 'csv',
      rowDelimiter: '\n',
      columnDelimiter: ',',
      encoding: 'utf-8',
      userInputSetting: '',
      headerRowId: 0,
    })
    expect(digest(data)).toMatchInlineSnapshot(`
      {
        "aois": [
          [
            [
              "Region_1",
              "Region_1",
            ],
            [
              "Region_2",
              "Region_2",
            ],
          ],
          [
            [
              "Region_1",
              "Region_1",
            ],
            [
              "Region_2",
              "Region_2",
            ],
          ],
        ],
        "categories": [
          "Fixation",
        ],
        "hasSpatialData": false,
        "isOrdinalOnly": false,
        "participants": [
          "P1",
          "P2",
        ],
        "segments": {
          "Map_A/P1": [
            [
              0,
              1,
              0,
              [
                0,
              ],
            ],
            [
              2,
              2,
              0,
              [
                1,
              ],
            ],
            [
              3,
              3,
              0,
              [],
            ],
          ],
          "Map_A/P2": [
            [
              0,
              1,
              0,
              [
                0,
              ],
            ],
          ],
          "Map_B/P1": [
            [
              0,
              0,
              0,
              [
                0,
              ],
            ],
            [
              1,
              1,
              0,
              [
                1,
              ],
            ],
          ],
        },
        "stimuli": [
          "Map_A",
          "Map_B",
        ],
      }
    `)
  })

  test('chunk boundaries inside data rows do not change the result', async () => {
    // 31 bytes: the header line fits in the first chunk; every following
    // row is split across chunk boundaries.
    const whole = await runPipeline([{ name: 'data.csv', content: csvContent }])
    const chunked = await runPipeline(
      [{ name: 'data.csv', content: csvContent }],
      { chunkSize: 31 }
    )
    expect(digest(chunked.data)).toEqual(digest(whole.data))
  })

  test('CHARACTERIZED CONSTRAINT: the header row must fit in the first chunk', () => {
    // Detection sees only the source's first chunk (the probe). If the header
    // is split across chunks (never the case with real File streams, which
    // deliver ≥64KB chunks), detection fails. Inherited from the v1 pipeline,
    // kept knowingly.
    return expect(
      runPipeline([{ name: 'data.csv', content: csvContent }], { chunkSize: 3 })
    ).rejects.toThrow('Unknown file type')
  })

  test('multi-file upload accumulates into one dataset; result only on last file', async () => {
    const second = `Time,Participant,Stimulus,AOI
0,P3,Map_A,Region_2
1,P3,Map_A,Region_2`
    const job = new IngestJob(['a.csv', 'b.csv'], FORMAT_REGISTRY, {
      prompt: async () => '',
      reportBytes: () => {}, skipBytes: () => {},
    })
    const first = await job.add(
      streamSource('a.csv', streamFromString(csvContent))
    )
    expect(first).toBeNull()
    const final = await job.add(streamSource('b.csv', streamFromString(second)))
    expect(final).not.toBeNull()
    const d = digest(final!.data)
    expect(d.participants).toEqual(['P1', 'P2', 'P3'])
    expect(d.segments['Map_A/P3']).toEqual([[0, 1, 0, [1]]])
  })
})

describe('pipeline end-to-end: begaze', () => {
  test('stores fixation positions when the export has them', async () => {
    const content = `Event Start Trial Time [ms]\tEvent End Trial Time [ms]\tStimulus\tParticipant\tCategory\tAOI Name\tFixation Position X [px]\tFixation Position Y [px]
0\t100\tMap_A\tP1\tFixation\tRegion_1\t100.5\t200
100\t150\tMap_A\tP1\tSaccade\t-\t-\t-
150\t300\tMap_A\tP1\tFixation\t-\t640\t360`
    const { data, settings } = await runPipeline([
      { name: 'data.txt', content },
    ])
    expect(settings.type).toBe('begaze')
    expect(data.evidence.segments.x?.some(x => !Number.isNaN(x))).toBe(true)
    const reader = new TestRows(data)
    const positions: Array<{ x: number; y: number } | null> = []
    reader.forEachSegment(0, 0, i => {
      positions.push(reader.getSegmentSpatial(i))
    })
    expect(positions).toEqual([{ x: 100.5, y: 200 }, null, { x: 640, y: 360 }])
  })

  test('produces the pinned dataset', async () => {
    const content = `Event Start Trial Time [ms]\tEvent End Trial Time [ms]\tStimulus\tParticipant\tCategory\tAOI Name
0\t100\tMap_A\tP1\tFixation\tRegion_1
100\t150\tMap_A\tP1\tSaccade\t-
150\t300\tMap_A\tP1\tFixation\tRegion_2
0\t80\tMap_A\tP2\tFixation\tRegion_1`
    const { data, settings } = await runPipeline([
      { name: 'data.txt', content },
    ])
    expect(settings.type).toBe('begaze')
    expect(digest(data)).toMatchInlineSnapshot(`
      {
        "aois": [
          [
            [
              "Region_1",
              "Region_1",
            ],
            [
              "Region_2",
              "Region_2",
            ],
          ],
        ],
        "categories": [
          "Fixation",
          "Saccade",
        ],
        "hasSpatialData": false,
        "isOrdinalOnly": false,
        "participants": [
          "P1",
          "P2",
        ],
        "segments": {
          "Map_A/P1": [
            [
              0,
              100,
              0,
              [
                0,
              ],
            ],
            [
              100,
              150,
              1,
              [],
            ],
            [
              150,
              300,
              0,
              [
                1,
              ],
            ],
          ],
          "Map_A/P2": [
            [
              0,
              80,
              0,
              [
                0,
              ],
            ],
          ],
        },
        "stimuli": [
          "Map_A",
        ],
      }
    `)
  })
})

describe('pipeline end-to-end: csv-segmented (From/To)', () => {
  test('produces the pinned dataset', async () => {
    const content = `From,To,Participant,Stimulus,AOI
0,100,P1,Map_A,Region_1
100,250,P1,Map_A,Region_2
0,90,P2,Map_A,Region_1`
    const { data, settings } = await runPipeline([
      { name: 'data.csv', content },
    ])
    expect(settings.type).toBe('csv-segmented')
    expect(digest(data)).toMatchInlineSnapshot(`
      {
        "aois": [
          [
            [
              "Region_1",
              "Region_1",
            ],
            [
              "Region_2",
              "Region_2",
            ],
          ],
        ],
        "categories": [
          "Fixation",
        ],
        "hasSpatialData": false,
        "isOrdinalOnly": false,
        "participants": [
          "P1",
          "P2",
        ],
        "segments": {
          "Map_A/P1": [
            [
              0,
              100,
              0,
              [
                0,
              ],
            ],
            [
              100,
              250,
              0,
              [
                1,
              ],
            ],
          ],
          "Map_A/P2": [
            [
              0,
              90,
              0,
              [
                0,
              ],
            ],
          ],
        },
        "stimuli": [
          "Map_A",
        ],
      }
    `)
  })
})

describe('pipeline end-to-end: csv-segmented-duration', () => {
  test('produces the pinned dataset', async () => {
    const content = `stimulus,participant,timestamp,duration,eyemovementtype,AOI
Map_A,P1,0,100,0,Region_1
Map_A,P1,100,50,1,
Map_A,P1,150,150,0,Region_2`
    const { data, settings } = await runPipeline([
      { name: 'data.csv', content },
    ])
    expect(settings.type).toBe('csv-segmented-duration')
    expect(digest(data)).toMatchInlineSnapshot(`
      {
        "aois": [
          [
            [
              "Region_1",
              "Region_1",
            ],
            [
              "Region_2",
              "Region_2",
            ],
          ],
        ],
        "categories": [
          "Fixation",
          "Saccade",
        ],
        "hasSpatialData": false,
        "isOrdinalOnly": false,
        "participants": [
          "P1",
        ],
        "segments": {
          "Map_A/P1": [
            [
              0,
              100,
              0,
              [
                0,
              ],
            ],
            [
              100,
              150,
              1,
              [],
            ],
            [
              150,
              300,
              0,
              [
                1,
              ],
            ],
          ],
        },
        "stimuli": [
          "Map_A",
        ],
      }
    `)
  })
})

describe('pipeline end-to-end: tobii glasses export with a snapshot', () => {
  test('a snapshot interval that opens but never closes makes no frame, and the export has no other stimulus', async () => {
    // The fixture has no media column, and its only interval marker is a
    // `geostul_snap IntervalStart` with no matching `IntervalEnd`: the
    // snapshot's extent is undefined, so its frame is not made.
    await expect(runPipeline([{ name: 'tobii.tsv', content: unclosedMobileTsvData }], { userInput: 'media' })).rejects.toThrow(
      'Parsing unsuccessful: No stimuli found. Please check your data file.'
    )
  })

  test('a closed snapshot interval is a frame recording of the participant, its gaze mapped', async () => {
    const { data, settings } = await runPipeline([{ name: 'tobii.tsv', content: testMobileTsvData }], { userInput: 'media' })
    expect(settings.type).toBe('tobii-with-event')
    const d = digest(data)
    expect(d.stimuli).toEqual(['geostul_snap'])
    // The frame recording is a second row of the participant, joined to it.
    expect(data.participants.itemName.filter(name => name !== '')).toEqual(['Y1'])
    expect(data.evidence.recordings.map(r => [r.name, r.clock])).toEqual([
      ['Recording 16', 'device'],
      ['Recording 16, geostul_snap', 'device'],
    ])
    expect(data.dataExclusions).toBeUndefined()
  })
})

describe('pipeline error strings (user-facing, must not change)', () => {
  test('file with no data rows fails with the generic no-stimuli message', async () => {
    await expect(
      runPipeline([
        { name: 'empty.csv', content: 'Time,Participant,Stimulus,AOI' },
      ])
    ).rejects.toThrow(
      'Parsing unsuccessful: No stimuli found. Please check your data file.'
    )
  })
})
