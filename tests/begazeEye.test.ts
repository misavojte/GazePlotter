/**
 * A BeGaze export with events of both eyes: the eye question is asked from
 * the first chunk, once per upload, and only the chosen eye is read, with a
 * report of how far the eyes agree.
 */
import { describe, expect, it } from 'vitest'
import { IngestJob } from '$lib/data/ingest/kernel/job'
import { streamSource } from '$lib/data/ingest/kernel/source'
import { FORMAT_REGISTRY } from '$lib/data/ingest/formats/registry'
import { TestRows } from './helpers/evidenceFixtures'
import { BeGazeRowParser, hasBothEyes } from '$lib/data/ingest/formats/lib/rows/BeGazeRowParser'
import { createAdapterHarness } from './helpers/ingestAdapterHarness'
import type { EventContribution } from '$lib/data/ingest/kernel/sink'

const HEADER = [
  'Stimulus',
  'Participant',
  'Category',
  'Eye L/R',
  'Event Start Trial Time [ms]',
  'Event End Trial Time [ms]',
  'AOI Name',
  'Fixation Position X [px]',
  'Fixation Position Y [px]',
]

// Interleaved in time order, as BeGaze writes it. One fixation the eyes
// share; one they start apart; one each eye has alone.
const ROWS = [
  'Map_A\tP1\tSeparator\t-\t0\t-\t-\t-\t-',
  'Map_A\tP1\tFixation\tRight\t0\t100\t-\t10\t20',
  'Map_A\tP1\tFixation\tLeft\t0\t100\t-\t10\t20',
  'Map_A\tP1\tSaccade\tRight\t100\t150\t-\t-\t-',
  'Map_A\tP1\tSaccade\tLeft\t100\t150\t-\t-\t-',
  'Map_A\tP1\tFixation\tRight\t150\t300\t-\t30\t40',
  'Map_A\tP1\tFixation\tLeft\t160\t300\t-\t31\t41',
  'Map_A\tP1\tFixation\tLeft\t310\t400\t-\t50\t60',
  'Map_A\tP1\tFixation\tRight\t320\t400\t-\t52\t61',
  'Map_A\tP1\tLeft Click\t-\t350\t-\t-\t-\t-',
]


/** A row without length (BeGaze writes `-` for its end) is a point event in a channel named by its category. */
const CLICK: EventContribution = { stimulus: 'Map_A', participant: 'P1', channel: 'Left Click', start: 350, duration: 0 }

const file = (rows: string[], header = HEADER) => [header.join('\t'), ...rows].join('\n')
const rightOnly = ROWS.filter(row => !row.includes('\tLeft\t'))

describe('BeGaze eye question: asked from the first chunk', () => {
  it('asks when the rows hold both eyes', () => {
    expect(hasBothEyes(file(ROWS), '\n', '\t')).toBe(true)
  })

  it('does not ask for one eye, for binocular events, or without the column', () => {
    expect(hasBothEyes(file(rightOnly), '\n', '\t')).toBe(false)
    const binocular = ROWS.map(row => row.replace(/\t(Left|Right)\t/, '\tBinocular\t'))
    expect(hasBothEyes(file(binocular), '\n', '\t')).toBe(false)
    const noEye = ROWS.map(row => row.split('\t').filter((_, i) => i !== 3).join('\t'))
    expect(hasBothEyes(file(noEye, HEADER.filter(h => h !== 'Eye L/R')), '\n', '\t')).toBe(false)
  })

  it('finds the column whatever its spacing', () => {
    const header = HEADER.map(h => (h === 'Eye L/R' ? 'Eye  L/R ' : h))
    expect(hasBothEyes(file(ROWS, header), '\n', '\t')).toBe(true)
  })
})

describe('BeGaze eye question: the chosen eye is read', () => {
  const read = (eye: 'left' | 'right' | null, rows = ROWS) => {
    const sut = new BeGazeRowParser(HEADER, '\t', 'utf-8', eye, 'data.txt')
    const warnings: string[] = []
    sut.onWarning = message => warnings.push(message)
    const events: EventContribution[] = []
    sut.onEvent = event => events.push(event)
    const { outputs, processRow } = createAdapterHarness(sut)
    for (const row of rows) processRow(row)
    sut.finalize()
    return { segments: outputs.map(o => [o.start, o.end, o.spatial ?? null]), warnings, events }
  }

  // Each answer, with what it keeps and what it reports.
  const cases = [
    {
      eye: 'right' as const,
      segments: [
        [0, 100, { x: 10, y: 20 }],
        [100, 150, null],
        [150, 300, { x: 30, y: 40 }],
        [320, 400, { x: 52, y: 61 }],
      ],
      warning: 'data.txt: right eye used. Fixations: left 3, right 3; 1 identical in both (same start and end).',
    },
    {
      eye: 'left' as const,
      segments: [
        [0, 100, { x: 10, y: 20 }],
        [100, 150, null],
        [160, 300, { x: 31, y: 41 }],
        [310, 400, { x: 50, y: 60 }],
      ],
      warning: 'data.txt: left eye used. Fixations: left 3, right 3; 1 identical in both (same start and end).',
    },
  ]
  for (const { eye, segments, warning } of cases) {
    it(`keeps the ${eye} eye and reports the agreement`, () => {
      const result = read(eye)
      expect(result.segments).toEqual(segments)
      expect(result.warnings).toEqual([warning])
      expect(result.events).toEqual([CLICK])
    })
  }

  it('reads a one-eye file without an eye report', () => {
    expect(read(null, rightOnly).warnings).toEqual([])
  })

  it('says so when both eyes turn up without a chosen eye', () => {
    expect(read(null).warnings).toEqual([
      'data.txt: both eyes are in the file, but its first rows hold only one, so no eye was asked for and both were read: where the eyes differ, a fixation is counted twice.',
    ])
  })
})

describe('BeGaze rows with times that are not numbers', () => {
  // A spreadsheet saved the export and read small decimals as dates (Czech: 3.IX is 3 September).
  const damaged = [
    'Map_A\tP1\tFixation\tRight\t3.IX\t100\t-\t10\t20',
    'Map_A\tP1\tFixation\tLeft\t3.IX\t100\t-\t10\t20',
    'Map_A\tP1\tSaccade\tRight\t100\t4.IX\t-\t-\t-',
    'Map_A\tP1\tFixation\tRight\t150\t300\t-\t30\t40',
    'Map_A\tP1\tFixation\tLeft\t150\t300\t-\t30\t40',
  ]

  it('skips them, guesses nothing, and reports them for the eye read', () => {
    const sut = new BeGazeRowParser(HEADER, '\t', 'utf-8', 'right', 'data.txt')
    const warnings: string[] = []
    sut.onWarning = message => warnings.push(message)
    const { outputs, processRow } = createAdapterHarness(sut)
    for (const row of damaged) processRow(row)
    sut.finalize()
    expect(outputs.map(o => [o.start, o.end])).toEqual([[150, 300]])
    expect(warnings[0]).toBe(
      'data.txt: 2 rows not read (1 Fixation, 1 Saccade): a start or end time is not a number, such as "3.IX". A spreadsheet may have turned decimals into dates; export the file from BeGaze again.'
    )
  })
})

describe('BeGaze eye question: one answer per upload', () => {
  const upload = async (files: Array<{ name: string; content: string }>, answer: string) => {
    const asked: string[] = []
    const job = new IngestJob(
      files.map(f => f.name),
      FORMAT_REGISTRY,
      {
        prompt: async id => {
          asked.push(id)
          return answer
        },
        reportBytes: () => {}, skipBytes: () => {},
      }
    )
    let result = null
    for (const f of files) {
      const bytes = new TextEncoder().encode(f.content)
      result = await job.add(
        streamSource(
          f.name,
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(bytes)
              controller.close()
            },
          })
        )
      )
    }
    return { result: result!, asked }
  }

  it('asks once for two binocular files and reads the chosen eye of each', async () => {
    const second = ROWS.map(row => row.replace('\tP1\t', '\tP2\t'))
    const { result, asked } = await upload(
      [
        { name: 'a.txt', content: file(ROWS) },
        { name: 'b.txt', content: file(second) },
      ],
      'right'
    )
    expect(asked).toEqual(['begaze-eye'])
    expect(result.kind).toBe('dataset')
    if (result.kind !== 'dataset') return
    expect(result.settings.userInputSetting).toBe('begaze-eye=right')
    const reader = new TestRows(result.data)
    for (const p of [0, 1]) {
      const fixations: number[][] = []
      reader.forEachSegment(0, p, i => {
        if (reader.getSegmentCategory(i) === 0) fixations.push([reader.getSegmentStart(i), reader.getSegmentEnd(i)])
      })
      expect(fixations).toEqual([
        [0, 100],
        [150, 300],
        [320, 400],
      ])
    }
    expect(result.warnings?.filter(w => w.includes('right eye used'))).toHaveLength(2)
  })

  it('does not ask for a one-eye file', async () => {
    const { asked } = await upload([{ name: 'a.txt', content: file(rightOnly) }], 'right')
    expect(asked).toEqual([])
  })

  it('refuses an answer that is not an eye', async () => {
    await expect(upload([{ name: 'a.txt', content: file(ROWS) }], 'both')).rejects.toThrow(
      'a.txt: begaze-eye is left or right, not both'
    )
  })
})
