/**
 * Tobii AOI hit headers: `AOI hit [<media> - <AOI>]`, where either name may
 * itself contain " - ". Each column is split by evidence (the media shown on
 * the row of its first hit or an open frame, the media the rows showed, the media parts other
 * AOI headers can have); a split that stays ambiguous keeps the whole bracket
 * text and is reported once. Every AOI hit column is also declared on its
 * media's stimulus, so an AOI nobody looked at imports with zero hits.
 *
 * Every header form is its own row of the matrix below.
 *
 * @see $lib/data/ingest/formats/lib/rows/TobiiRowParser.ts
 */
import { describe, it, expect } from 'vitest'
import { TobiiRowParser } from '$lib/data/ingest/formats/lib/rows/TobiiRowParser'
import { IngestJob } from '$lib/data/ingest/kernel/job'
import { streamSource } from '$lib/data/ingest/kernel/source'
import { FORMAT_REGISTRY } from '$lib/data/ingest/formats/registry'
import { TestRows, stimulusRows } from './helpers/evidenceFixtures'
import type { DataType } from '$lib/data/types'
import { SegmentWriter } from '$lib/data/ingest/kernel/segmentWriter'
import type { ParseSettings } from '$lib/data/ingest/types'
import { TOBII_HEADER, processAdapterRows, tobiiRow } from './helpers/ingestAdapterHarness'
import { tobiiConfig } from '$lib/data/ingest/formats/lib/rows/tobiiParsingConfig'

const SETTINGS: ParseSettings = { type: 'tobii', rowDelimiter: '\n', columnDelimiter: '\t', encoding: 'utf-8', userInputSetting: '', headerRowId: 0 }

const PRESENTED = 'Presented Stimulus name'
/** The scene the frames are mapped from, in frame mode. */
const SCENE = 'Scene'

/** One stimulus shown: by media name (media mode) or as a frame, by interval markers and mapped gaze over the scene. */
type Show = { stimulus: string; hits: string[] }

type Case = {
  form: string
  /** Bracket texts of the AOI hit columns. */
  aois: string[]
  /** media: stimuli come from the presented-stimulus column; frame: snapshots mapped from one scene. */
  mode: 'media' | 'frame'
  shows: Show[]
  /** AOI names carried by segments, per stimulus. */
  hits: Record<string, string[]>
  /** AOI names declared, per media. */
  declared: Record<string, string[]>
  /** Header texts kept whole (reported in one warning). */
  keptWhole: string[]
}

function parse({ aois, mode, shows }: Pick<Case, 'aois' | 'mode' | 'shows'>) {
  const mapped = mode === 'frame' ? shows.flatMap(show => [`Mapped fixation X [${show.stimulus}]`, `Mapped fixation Y [${show.stimulus}]`]) : []
  const header = [...TOBII_HEADER, PRESENTED, ...mapped, ...aois.map(text => `AOI hit [${text}]`)]
  const rows: string[] = []
  let ts = 1_000_000
  let index = 1
  for (const show of shows) {
    const media: Record<string, string> =
      mode === 'media' ? { [PRESENTED]: show.stimulus } : { [PRESENTED]: SCENE, [`Mapped fixation X [${show.stimulus}]`]: '10', [`Mapped fixation Y [${show.stimulus}]`]: '20' }
    if (mode === 'frame') {
      // The scene is shown before the frame opens, so its markers are events of the scene.
      rows.push(tobiiRow({ ts, gaze: true, catIdx: index++, cells: { [PRESENTED]: SCENE } }, header))
      ts += 5_000
      rows.push(tobiiRow({ ts, event: `${show.stimulus} IntervalStart` }, header))
      ts += 5_000
    }
    // One fixation per hit (each hit twice, on two rows), then one without hits.
    for (const hit of [...show.hits, null]) {
      const cells = { ...media, ...(hit === null ? {} : { [`AOI hit [${hit}]`]: '1' }) }
      for (let k = 0; k < 2; k++) {
        rows.push(tobiiRow({ ts, gaze: true, catIdx: index, cells }, header))
        ts += 5_000
      }
      index++
    }
    if (mode === 'frame') {
      rows.push(tobiiRow({ ts, event: `${show.stimulus} IntervalEnd` }, header))
      ts += 5_000
      rows.push(tobiiRow({ ts, gaze: true, catIdx: index++, cells: { [PRESENTED]: SCENE } }, header))
      ts += 5_000
    }
  }

  const sink = new SegmentWriter()
  sink.beginFile(SETTINGS)
  const declared: Record<string, string[]> = {}
  const declare = sink.declareAoi.bind(sink)
  sink.declareAoi = (stimulus, aoi) => {
    declared[stimulus] = [...(declared[stimulus] ?? []), aoi]
    declare(stimulus, aoi)
  }
  const parser = new TobiiRowParser(header, tobiiConfig(null), sink, '\t')
  processAdapterRows(parser, rows, { finalize: true })
  const data = sink.buildFinalData()
  const reader = new TestRows(data)
  const hits: Record<string, string[]> = {}
  for (let s = 0; s < data.stimuli.partIds; s++) {
    for (let p = 0; p < data.participants.partIds; p++) {
      reader.forEachSegment(s, p, row => {
        for (const aoi of reader.getLabelNames(row)) {
          const list = (hits[data.stimuli.partName[s]] ??= [])
          if (!list.includes(aoi)) list.push(aoi)
        }
      })
    }
  }
  // A frame recording says once where fixation detection runs.
  const frames = sink.warnings.filter(line => line.startsWith('Frame recordings carry'))
  expect(frames).toHaveLength(mode === 'frame' ? 1 : 0)
  const warnings = sink.warnings.filter(line => !frames.includes(line))
  return { hits, declared, warnings }
}

const CASES: Case[] = [
  {
    form: 'one separator',
    aois: ['Map - Region'],
    mode: 'media',
    shows: [{ stimulus: 'Map', hits: ['Map - Region'] }],
    hits: { Map: ['Region'] },
    declared: { Map: ['Region'] },
    keptWhole: [],
  },
  {
    form: 'no separator: the whole text is the AOI, its media unknown',
    aois: ['Region'],
    mode: 'media',
    shows: [{ stimulus: 'Map', hits: ['Region'] }],
    hits: { Map: ['Region'] },
    declared: {},
    keptWhole: [],
  },
  {
    form: 'AOI names with a separator, split by the hit row media',
    aois: ['Shelf 3 - Price - small', 'Shelf 3 - Logo - small'],
    mode: 'media',
    shows: [
      { stimulus: 'Shelf 3', hits: ['Shelf 3 - Price - small', 'Shelf 3 - Logo - small'] },
    ],
    hits: { 'Shelf 3': ['Price - small', 'Logo - small'] },
    declared: { 'Shelf 3': ['Price - small', 'Logo - small'] },
    keptWhole: [],
  },
  {
    form: 'AOI names with a separator, never hit, split by the media the rows showed',
    aois: ['Shelf 3 - Price - small', 'Shelf 3 - Logo - small'],
    mode: 'media',
    shows: [{ stimulus: 'Shelf 3', hits: [] }],
    hits: {},
    declared: { 'Shelf 3': ['Price - small', 'Logo - small'] },
    keptWhole: [],
  },
  {
    form: 'AOI names with a separator, split by the open frame and hit on it',
    aois: ['Shelf 3 - Price - small', 'Shelf 3 - Logo - small'],
    mode: 'frame',
    shows: [{ stimulus: 'Shelf 3', hits: ['Shelf 3 - Price - small'] }],
    hits: { 'Shelf 3': ['Price - small'] },
    declared: { 'Shelf 3': ['Price - small', 'Logo - small'] },
    keptWhole: [],
  },
  {
    form: 'media name with a separator, split by the hit row media',
    aois: ['Ad - v2 - Logo'],
    mode: 'media',
    shows: [{ stimulus: 'Ad - v2', hits: ['Ad - v2 - Logo'] }],
    hits: { 'Ad - v2': ['Logo'] },
    declared: { 'Ad - v2': ['Logo'] },
    keptWhole: [],
  },
  {
    form: 'media name with a separator, never hit, split by the media the rows showed',
    aois: ['Ad - v2 - Logo'],
    mode: 'media',
    shows: [{ stimulus: 'Ad - v2', hits: [] }],
    hits: {},
    declared: { 'Ad - v2': ['Logo'] },
    keptWhole: [],
  },
  {
    form: 'ambiguous without evidence: kept whole and reported',
    aois: ['Ad - v2 - Logo'],
    mode: 'media',
    shows: [{ stimulus: SCENE, hits: ['Ad - v2 - Logo', 'Ad - v2 - Logo'] }],
    hits: { [SCENE]: ['Ad - v2 - Logo'] },
    declared: {},
    keptWhole: ['Ad - v2 - Logo'],
  },
  {
    form: 'ambiguous between two media the rows showed: kept whole and reported',
    aois: ['Ad - v2 - Logo'],
    mode: 'media',
    shows: [
      { stimulus: 'Ad', hits: [] },
      { stimulus: 'Ad - v2', hits: [] },
    ],
    hits: {},
    declared: {},
    keptWhole: ['Ad - v2 - Logo'],
  },
]

describe('TobiiRowParser: AOI hit header split', () => {
  it.each(CASES)('$form', testCase => {
    const { hits, declared, warnings } = parse(testCase)
    expect(hits).toEqual(testCase.hits)
    expect(declared).toEqual(testCase.declared)
    if (testCase.keptWhole.length === 0) {
      expect(warnings).toEqual([])
    } else {
      expect(warnings).toHaveLength(1)
      for (const text of testCase.keptWhole) expect(warnings[0]).toContain(`"${text}"`)
    }
  })
})

/* ── Through the real import: declared AOIs with zero hits ──────── */

function streamOf(content: string) {
  const bytes = new TextEncoder().encode(content)
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
}

async function importTobii(content: string): Promise<DataType> {
  const job = new IngestJob(['tobii.tsv'], FORMAT_REGISTRY, {
    prompt: async () => '',
    reportBytes: () => {}, skipBytes: () => {},
  })
  const result = await job.add(streamSource('tobii.tsv', streamOf(content)))
  if (result === null || result.kind !== 'dataset') throw new Error('expected a dataset result')
  return result.data
}

describe('Tobii import: declared AOIs nobody fixated', () => {
  it('keeps every AOI hit column on its media stimulus with zero hits', async () => {
    // No Event column: plain media mode, no question asked.
    const columns = [
      'Recording timestamp',
      'Sensor',
      'Participant name',
      'Recording name',
      PRESENTED,
      'Eye movement type',
      'Eye movement type index',
      'AOI hit [Shelf 3 - Price - small]',
      'AOI hit [Shelf 3 - Logo - small]',
      'AOI hit [Ad - v2 - Logo]',
      'AOI hit [Ad - v2 - Price]',
    ]
    const row = (ts: number, media: string, index: number, hit: string | null) =>
      columns
        .map(column => {
          if (column === 'Recording timestamp') return String(ts)
          if (column === 'Sensor') return 'Eye Tracker'
          if (column === 'Participant name') return 'P1'
          if (column === 'Recording name') return 'R1'
          if (column === PRESENTED) return media
          if (column === 'Eye movement type') return 'Fixation'
          if (column === 'Eye movement type index') return String(index)
          if (!column.startsWith('AOI hit [')) return ''
          // Columns of the shown media read 0/1, the others stay empty.
          if (!column.startsWith(`AOI hit [${media} - `)) return ''
          return column === `AOI hit [${hit}]` ? '1' : '0'
        })
        .join('\t')
    const content = [
      columns.join('\t'),
      row(1_000_000, 'Shelf 3', 1, 'Shelf 3 - Price - small'),
      row(1_005_000, 'Shelf 3', 1, 'Shelf 3 - Price - small'),
      row(1_010_000, 'Shelf 3', 2, null),
      row(1_015_000, 'Ad - v2', 3, 'Ad - v2 - Logo'),
      row(1_020_000, 'Ad - v2', 3, 'Ad - v2 - Logo'),
      row(1_025_000, 'Ad - v2', 4, null),
      '',
    ].join('\n')

    const data = await importTobii(content)
    const names = (stimulus: string): string[] => {
      const s = data.stimuli.partName.indexOf(stimulus)
      return stimulusRows(data, s).map(a => a[0])
    }
    const hitCounts = (stimulus: string): Record<string, number> => {
      const s = data.stimuli.partName.indexOf(stimulus)
      const counts: Record<string, number> = {}
      for (const [name] of stimulusRows(data, s)) counts[name] = 0
      const reader = new TestRows(data)
      reader.forEachSegment(s, 0, i => {
        for (const name of reader.getLabelNames(i)) counts[name]++
      })
      return counts
    }

    expect(names('Shelf 3').sort()).toEqual(['Logo - small', 'Price - small'])
    expect(names('Ad - v2').sort()).toEqual(['Logo', 'Price'])
    expect(hitCounts('Shelf 3')).toEqual({ 'Price - small': 1, 'Logo - small': 0 })
    expect(hitCounts('Ad - v2')).toEqual({ Logo: 1, Price: 0 })
    // Each AOI keeps the color of its name-sorted rank, declared ones included.
    expect(new Set(data.aois.list.map(e => e.color)).size).toBe(data.aois.parts.order.length)
  })
})
