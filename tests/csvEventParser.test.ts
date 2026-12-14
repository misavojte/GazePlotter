import { aoisFromRows } from './helpers/aoiTable'
import { tableOfNames, tableOfRows } from './helpers/libraryTables'
import { describe, it, expect } from 'vitest'
import { parseCsvEventText } from '$lib/data/ingest/formats/csvEvent'
import { ChannelChange, describeUnmatchedEvents, resolveEvents, type EventContribution } from '$lib/data/ingest/kernel/sink'
import { PartTable } from '$lib/data/parts/table'
import type { AoiTable } from '$lib/data/aois/table'
import { csvDelimiterOfHeader } from '$lib/data/ingest/formats/lib/rows/csvDelimiter'

// --- delimiter rule ---

describe('csvDelimiterOfHeader (shared with stream formats)', () => {
  it('resolves a comma/semicolon tie to ";" — the one CSV rule everywhere', () => {
    // The event path previously resolved ties to ',' — unified 2026-07-08 to
    // the stream-format rule pinned in ingestCharacterization.detection.
    expect(csvDelimiterOfHeader('a,b;c')).toBe(';')
    expect(csvDelimiterOfHeader('a,b,c;d')).toBe(',')
    expect(csvDelimiterOfHeader('a;b;c,d')).toBe(';')
  })
})

// --- parseCsvEventText ---

describe('parseCsvEventText', () => {
  it('parses basic comma-delimited CSV', () => {
    const csv = [
      'stimulus,participant,eventName,start,duration',
      'Image1,P01,AOI_Face,0,500',
      'Image1,P01,AOI_Face,1200,300',
    ].join('\n')

    const { contributions: rows, warnings } = parseCsvEventText(csv)
    expect(warnings).toHaveLength(0)
    expect(rows).toEqual([
      { stimulus: 'Image1', participant: 'P01', channel: 'AOI_Face', start: 0, duration: 500 },
      { stimulus: 'Image1', participant: 'P01', channel: 'AOI_Face', start: 1200, duration: 300 },
    ])
  })

  it('parses semicolon-delimited CSV', () => {
    const csv = [
      'stimulus;participant;eventName;start;duration',
      'Image1;P01;AOI_Face;0;500',
    ].join('\n')

    const { contributions: rows, warnings } = parseCsvEventText(csv)
    expect(warnings).toHaveLength(0)
    expect(rows).toHaveLength(1)
    expect(rows[0].stimulus).toBe('Image1')
  })

  it('handles columns in arbitrary order', () => {
    const csv = [
      'duration,eventName,start,participant,stimulus',
      '500,AOI_Face,0,P01,Image1',
    ].join('\n')

    const { contributions: rows, warnings } = parseCsvEventText(csv)
    expect(warnings).toHaveLength(0)
    expect(rows[0]).toEqual({
      stimulus: 'Image1', participant: 'P01', channel: 'AOI_Face', start: 0, duration: 500,
    })
  })

  it('handles CRLF line endings', () => {
    const csv = 'stimulus,participant,eventName,start,duration\r\nImage1,P01,AOI_Face,0,500\r\n'

    const { contributions: rows, warnings } = parseCsvEventText(csv)
    expect(warnings).toHaveLength(0)
    expect(rows).toHaveLength(1)
  })

  it('skips empty lines', () => {
    const csv = [
      'stimulus,participant,eventName,start,duration',
      '',
      'Image1,P01,AOI_Face,0,500',
      '',
      'Image1,P01,AOI_Face,100,200',
      '',
    ].join('\n')

    const { contributions: rows, warnings } = parseCsvEventText(csv)
    expect(warnings).toHaveLength(0)
    expect(rows).toHaveLength(2)
  })

  it('warns on missing required column', () => {
    const csv = 'stimulus,participant,start,duration\nImage1,P01,0,500'

    const { contributions: rows, warnings } = parseCsvEventText(csv)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('eventName')
    expect(rows).toHaveLength(0)
  })

  it('warns and skips rows with invalid numbers', () => {
    const csv = [
      'stimulus,participant,eventName,start,duration',
      'Image1,P01,AOI_Face,abc,500',
      'Image1,P01,AOI_Face,0,xyz',
      'Image1,P01,AOI_Face,100,200',
    ].join('\n')

    const { contributions: rows, warnings } = parseCsvEventText(csv)
    expect(warnings).toHaveLength(2)
    expect(rows).toHaveLength(1)
    expect(rows[0].start).toBe(100)
  })

  it('warns and skips rows with empty stimulus or eventName', () => {
    const csv = [
      'stimulus,participant,eventName,start,duration',
      ',P01,AOI_Face,0,500',
      'Image1,P01,,0,500',
    ].join('\n')

    const { contributions: rows, warnings } = parseCsvEventText(csv)
    expect(warnings).toHaveLength(2)
    expect(rows).toHaveLength(0)
  })

  it('warns and skips rows with a negative duration', () => {
    const csv = [
      'stimulus,participant,eventName,start,duration',
      'Image1,P01,AOI_Face,0,-500',
      'Image1,P01,AOI_Face,100,200',
    ].join('\n')

    const { contributions: rows, warnings } = parseCsvEventText(csv)
    expect(warnings).toEqual(['Row 2: negative duration, skipped'])
    expect(rows).toHaveLength(1)
    expect(rows[0].start).toBe(100)
  })

  it('handles zero duration (instant events)', () => {
    const csv = [
      'stimulus,participant,eventName,start,duration',
      'Image1,P01,Marker,2000,0',
    ].join('\n')

    const { contributions: rows } = parseCsvEventText(csv)
    expect(rows[0].duration).toBe(0)
  })

  it('returns empty result for empty file', () => {
    const { contributions: rows, warnings } = parseCsvEventText('')
    expect(rows).toHaveLength(0)
    expect(warnings.length).toBeGreaterThan(0)
  })
})

// --- resolveEvents on a loaded dataset ---

describe('resolveEvents', () => {
  // A loaded dataset's axes.
  const stimuliData = tableOfNames(['Image1', 'Image2'])
  const participantsData = tableOfNames(['P01', 'P02', 'P03'])
  const participantCount = 3
  const aoiData = aoisFromRows([[['AOI_Face', 'AOI_Face', '#aabbcc'], ['AOI_Hand', 'AOI_Hand', '#ddeeff']], []]).aois

  /** The rows resolved: each channel's colour by name, occurrences as stimulus row, channel name, participant row and run. */
  function resolve(rows: EventContribution[], aois?: AoiTable, stimuli = stimuliData) {
    const { change, unmatched } = resolveEvents(stimuli, participantsData, PartTable.empty(), rows, { aois })
    const table = PartTable.empty().apply(change.patch)
    const nameOf = (part: number) => table.partName[part]
    const color = (name: string) => table.itemColor[table.itemNamed(name)]
    const cells = change.cells()
    const run = (stimulus: number, channel: string, participant: number): number[] => {
      for (let c = 0; c < cells.stimulus.length; c++) {
        if (cells.stimulus[c] === stimulus && nameOf(cells.part[c]) === channel && cells.participant[c] === participant) return Array.from(cells.occurrences.subarray(cells.start[c], cells.start[c + 1]))
      }
      return []
    }
    return { unmatched, color, run, stimuli: new Set(cells.stimulus), channels: [...table.partName] }
  }

  it('resolves stimulus and participant names to rows', () => {
    const { unmatched, run } = resolve(
      [
        { stimulus: 'Image1', participant: 'P01', channel: 'AOI_Face', start: 0, duration: 500 },
        { stimulus: 'Image1', participant: 'P02', channel: 'AOI_Face', start: 100, duration: 200 },
      ],
      aoiData
    )
    expect(unmatched.rows).toBe(0)
    expect(run(0, 'AOI_Face', 0)).toEqual([0, 500])
    expect(run(0, 'AOI_Face', 1)).toEqual([100, 200])
    expect(run(0, 'AOI_Face', 2)).toEqual([])
  })

  it('matches a stimulus by its item name when the item was renamed', () => {
    const { unmatched, run } = resolve([{ stimulus: 'Renamed', participant: 'P01', channel: 'Ch', start: 5, duration: 0 }], undefined, tableOfRows([['Image1', 'Renamed']]))
    expect(unmatched.rows).toBe(0)
    expect(run(0, 'Ch', 0)).toEqual([5, 0])
  })

  it('applies * participant to all participants', () => {
    const { unmatched, run } = resolve([{ stimulus: 'Image1', participant: '*', channel: 'Marker', start: 2000, duration: 0 }])
    expect(unmatched.rows).toBe(0)
    for (let p = 0; p < participantCount; p++) expect(run(0, 'Marker', p)).toEqual([2000, 0])
  })

  it('counts and names rows with an unmatched stimulus', () => {
    const { unmatched, channels } = resolve([{ stimulus: 'Unknown', participant: 'P01', channel: 'AOI_Face', start: 0, duration: 500 }])
    expect(unmatched).toEqual({ rows: 1, stimuli: ['Unknown'], participants: [] })
    expect(channels).toEqual([])
  })

  it('counts and names rows with an unmatched participant', () => {
    const { unmatched, channels } = resolve([{ stimulus: 'Image1', participant: 'P99', channel: 'AOI_Face', start: 0, duration: 500 }])
    expect(unmatched).toEqual({ rows: 1, stimuli: [], participants: ['P99'] })
    expect(channels).toEqual([])
  })

  it.each([
    [{ rows: 0, stimuli: [], participants: [] }, null],
    [{ rows: 1, stimuli: ['A'], participants: [] }, 'Skipped 1 event row with no loaded stimulus "A".'],
    [{ rows: 2, stimuli: [], participants: ['P9'] }, 'Skipped 2 event rows with no loaded participant "P9".'],
    [
      { rows: 7, stimuli: ['A', 'B', 'C', 'D'], participants: ['P9'] },
      'Skipped 7 event rows with no loaded stimulus "A", "B", "C" and 1 more or participant "P9".',
    ],
  ])('describes unmatched rows %#', (unmatched, expected) => {
    expect(describeUnmatchedEvents(unmatched)).toBe(expected)
  })

  it('inherits AOI color when channel name matches', () => {
    const { color } = resolve([{ stimulus: 'Image1', participant: 'P01', channel: 'AOI_Face', start: 0, duration: 500 }], aoiData)
    expect(color('AOI_Face')).toBe('#aabbcc')
  })

  it('takes the event colour, else #888888, when no AOI matches', () => {
    const { color } = resolve(
      [
        { stimulus: 'Image1', participant: 'P01', channel: 'Custom', start: 0, duration: 500 },
        { stimulus: 'Image1', participant: 'P01', channel: 'Red', start: 0, duration: 500, color: '#ff0000' },
      ],
      aoiData
    )
    expect(color('Custom')).toBe('#888888')
    expect(color('Red')).toBe('#ff0000')
  })

  it('accumulates multiple events for same channel and participant', () => {
    const { run } = resolve([
      { stimulus: 'Image1', participant: 'P01', channel: 'AOI_Face', start: 0, duration: 500 },
      { stimulus: 'Image1', participant: 'P01', channel: 'AOI_Face', start: 1200, duration: 300 },
    ])
    expect(run(0, 'AOI_Face', 0)).toEqual([0, 500, 1200, 300])
  })

  it('handles multiple stimuli in one file', () => {
    const { run, stimuli } = resolve([
      { stimulus: 'Image1', participant: 'P01', channel: 'Ch1', start: 0, duration: 100 },
      { stimulus: 'Image2', participant: 'P01', channel: 'Ch2', start: 50, duration: 200 },
    ])
    expect(stimuli).toEqual(new Set([0, 1]))
    expect(run(0, 'Ch1', 0)).toEqual([0, 100])
    expect(run(1, 'Ch2', 0)).toEqual([50, 200])
  })

  it('resolves several files into one change, occurrences of one cell joined', () => {
    const change = new ChannelChange(PartTable.empty(), participantsData.partIds)
    const unmatched = { rows: 0, stimuli: [], participants: [] }
    resolveEvents(stimuliData, participantsData, PartTable.empty(), [{ stimulus: 'Image1', participant: 'P01', channel: 'Ch1', start: 30, duration: 40 }], { change, unmatched })
    resolveEvents(stimuliData, participantsData, PartTable.empty(), [{ stimulus: 'Image1', participant: 'P01', channel: 'Ch1', start: 10, duration: 20 }, { stimulus: 'Nope', participant: 'P01', channel: 'Ch1', start: 0, duration: 0 }], { change, unmatched })
    const cells = change.cells()
    expect(cells.stimulus.length).toBe(1)
    expect(Array.from(cells.occurrences)).toEqual([10, 20, 30, 40])
    expect(change.patch.parts).toHaveLength(1)
    expect(unmatched).toEqual({ rows: 1, stimuli: ['Nope'], participants: [] })
  })
})
