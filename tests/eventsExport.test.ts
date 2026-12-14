import { AoiTable } from '$lib/data/aois/table'
import { describe, expect, it } from 'vitest'
import type { DataType } from '../src/lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { channelsOfRows, tableOfRows } from './helpers/libraryTables'
import { eventTable } from '../src/lib/data/export/mappers/events'
import { batchCsvs, unifiedCsv } from '../src/lib/data/export/mappers/utils'
import {
  detectCsvEventHeader,
  parseCsvEventText,
} from '../src/lib/data/ingest/formats/csvEvent'

const texts = (files: { fileName: string; content: Blob }[]) =>
  Promise.all(files.map(async f => ({ fileName: f.fileName, content: await f.content.text() })))

/**
 * Dataset with:
 * - Two channel parts joined into one item (Click + Tap -> "Action")
 * - A standalone channel (Blink)
 * - A derived interval channel (TaskInterval -> displayed "Task")
 * Two participants, one stimulus.
 */
function createEventData(): DataType {
  return makeDataType([[[], []]], {
    stimuli: tableOfRows([['S1', 'StimulusOne']]),
    participants: tableOfRows([
      ['Alice', 'AliceDisplay'],
      ['Bob', 'BobDisplay'],
    ]),
    metricInstances: [],
    aois: AoiTable.empty(),
    ...channelsOfRows(
      [
        [
          ['Click', 'Action', '#111'],
          ['Tap', 'Action', '#222'],
          ['Blink', 'Blink', '#333'],
          // Task is made from Blink to Action: Alice's Blink at 5 to her Action at 10.
          ['TaskInterval', 'Task', '#444', 'interval', 'Blink', 'Action'],
        ],
      ],
      [
        [
          [[10, 0, 50, 0], [30, 0]], // ch0 Click: Alice, Bob
          [[20, 0], []], // ch1 Tap: Alice, Bob
          [[5, 0], []], // ch2 Blink: Alice, Bob
          [], // ch3 Task: derived from its recipe
        ],
      ]),
  })
}

describe('event export — displayed naming', () => {
  it('reads channel items (parts joined), includes intervals, names stimuli and participants by their items', async () => {
    const csv = (await unifiedCsv(eventTable(createEventData())).text())

    expect(csv).toBe(
      [
        'stimulus,participant,eventName,start,duration',
        'StimulusOne,AliceDisplay,Blink,5,0',
        'StimulusOne,AliceDisplay,Task,5,5',
        'StimulusOne,AliceDisplay,Action,10,0',
        'StimulusOne,AliceDisplay,Action,20,0',
        'StimulusOne,AliceDisplay,Action,50,0',
        'StimulusOne,BobDisplay,Action,30,0',
      ].join('\n')
    )
  })

  it('exports only the selected participants', async () => {
    const csv = (await unifiedCsv(eventTable(createEventData(), { participantIds: new Set(['1']) })).text())
    expect(csv).toContain('BobDisplay')
    expect(csv).not.toContain('AliceDisplay')
  })

  it('honours delimiter formatting', async () => {
    const csv = (await unifiedCsv(eventTable(createEventData()), { delimiter: ';' }).text())
    expect(csv.split('\n')[0]).toBe(
      'stimulus;participant;eventName;start;duration'
    )
    expect(csv.split('\n')[1]).toBe('StimulusOne;AliceDisplay;Blink;5;0')
  })
})

describe('event export — tie-break', () => {
  it('orders same-start events naturally', async () => {
    const data = makeDataType([[[], []]], {
      stimuli: tableOfRows([['S1']]),
      participants: tableOfRows([['P1']]),
      metricInstances: [],
      aois: AoiTable.empty(),
      ...channelsOfRows([[['E10', 'E10', '#111'], ['E2', 'E2', '#222']]], [[[[5, 0]], [[5, 0]]]]),
    })
    expect((await unifiedCsv(eventTable(data)).text()).split('\n').slice(1)).toEqual([
      'S1,P1,E2,5,0',
      'S1,P1,E10,5,0',
    ])
  })
})

describe('event export — raw naming', () => {
  it('uses the names in the file, excludes derived interval channels, reads rows', async () => {
    const csv = (await unifiedCsv(eventTable(createEventData(), { naming: 'raw' })).text())

    expect(csv).toBe(
      [
        'stimulus,participant,eventName,start,duration',
        'S1,Alice,Blink,5,0',
        'S1,Alice,Click,10,0',
        'S1,Alice,Tap,20,0',
        'S1,Alice,Click,50,0',
        'S1,Bob,Click,30,0',
      ].join('\n')
    )
  })
})

describe('event export — batch and selection', () => {
  it('emits one CSV per participant/stimulus', async () => {
    const batch = (await texts(batchCsvs(eventTable(createEventData()))))

    expect(batch.map(b => b.fileName)).toEqual(['StimulusOne_AliceDisplay', 'StimulusOne_BobDisplay'])

    const alice = batch.find(b => b.fileName === 'StimulusOne_AliceDisplay')
    expect(alice?.content).toBe(
      [
        'eventName,start,duration',
        'Blink,5,0',
        'Task,5,5',
        'Action,10,0',
        'Action,20,0',
        'Action,50,0',
      ].join('\n')
    )
  })

  it('respects the stimulus selection set', async () => {
    const csv = (await unifiedCsv(eventTable(createEventData(), { stimulusIds: new Set(['1']) })).text())
    expect(csv).toBe('stimulus,participant,eventName,start,duration')
  })
})

describe('event export — re-import round trip', () => {
  it('is detected and parsed by the CSV event-enrichment importer', async () => {
    const csv = (await unifiedCsv(eventTable(createEventData())).text())

    // The exported header must be recognised as an event file on upload.
    expect(detectCsvEventHeader(csv.split('\n')[0])).toBe(true)

    const { contributions, warnings } = parseCsvEventText(csv)
    expect(warnings).toEqual([])
    // Displayed export bakes in grouping/renames: Click+Tap -> "Action",
    // the interval channel -> "Task".
    expect(contributions).toEqual([
      { stimulus: 'StimulusOne', participant: 'AliceDisplay', channel: 'Blink', start: 5, duration: 0 },
      { stimulus: 'StimulusOne', participant: 'AliceDisplay', channel: 'Task', start: 5, duration: 5 },
      { stimulus: 'StimulusOne', participant: 'AliceDisplay', channel: 'Action', start: 10, duration: 0 },
      { stimulus: 'StimulusOne', participant: 'AliceDisplay', channel: 'Action', start: 20, duration: 0 },
      { stimulus: 'StimulusOne', participant: 'AliceDisplay', channel: 'Action', start: 50, duration: 0 },
      { stimulus: 'StimulusOne', participant: 'BobDisplay', channel: 'Action', start: 30, duration: 0 },
    ])
  })
})

describe('event export: channel filter', () => {
  const rows = (csv: string) => csv.split('\n').slice(1)

  it('keeps only the ticked channels', async () => {
    const csv = (await unifiedCsv(eventTable(createEventData(), { channelNames: new Set(['Action']) })).text())
    expect(rows(csv).length).toBeGreaterThan(0)
    expect(rows(csv).every(row => row.split(',')[2] === 'Action')).toBe(true)
  })

  it('filters raw rows by their item name, keeping every joined part', async () => {
    const csv = (await unifiedCsv(eventTable(createEventData(), { channelNames: new Set(['Action']), naming: 'raw' })).text())
    const events = new Set(rows(csv).map(row => row.split(',')[2]))
    expect(events).toEqual(new Set(['Click', 'Tap']))
  })
})
