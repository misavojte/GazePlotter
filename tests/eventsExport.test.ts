import { jsonEventsToBinary } from '$lib/data/binary'
import { describe, expect, it } from 'vitest'
import type { DataType } from '../src/lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { INTERVAL_CHANNEL_MARKER } from '../src/lib/data/engine/eventIntervals'
import {
  generateEventUnifiedCsv,
  generateEventBatchCsv,
} from '../src/lib/data/export/mappers/events'
import {
  detectCsvEventHeader,
  parseCsvEventText,
} from '../src/lib/data/ingest/formats/csvEvent'

const texts = (files: { fileName: string; content: Blob }[]) =>
  Promise.all(files.map(async f => ({ fileName: f.fileName, content: await f.content.text() })))

/**
 * Dataset with:
 * - Two channels grouped by displayed name (Click + Tap -> "Action")
 * - A standalone channel (Blink)
 * - A derived interval channel (TaskInterval -> displayed "Task")
 * Two participants, one stimulus.
 */
function createEventData(): DataType {
  return makeDataType([[[], []]], {
    capabilities: { segmented: false, spatial: false, event: true },
    stimuli: { data: [['S1', 'StimulusOne']], orderVector: [0] },
    participants: {
      data: [
        ['Alice', 'AliceDisplay'],
        ['Bob', 'BobDisplay'],
      ],
      orderVector: [0, 1],
    },
    metricInstances: [],
    aois: { data: [[]], orderVector: [[]] },
    eventData: {
      data: [
        [
          ['Click', 'Action', '#111'],
          ['Tap', 'Action', '#222'],
          ['Blink', 'Blink', '#333'],
          ['TaskInterval', 'Task', '#444', INTERVAL_CHANNEL_MARKER],
        ],
      ],
      orderVector: [[0, 1, 2, 3]],
      events: jsonEventsToBinary([
        [
          [[10, 0, 50, 0], [30, 0]], // ch0 Click: Alice, Bob
          [[20, 0], []], // ch1 Tap: Alice, Bob
          [[5, 0], []], // ch2 Blink: Alice, Bob
          [[0, 100], [200, 50]], // ch3 Task interval: Alice, Bob
        ],
      ]),
    },
  })
}

describe('event export — displayed naming', () => {
  it('groups channels by displayed name, includes intervals, uses displayed stimulus/participant', async () => {
    const csv = (await generateEventUnifiedCsv(createEventData()).text())

    expect(csv).toBe(
      [
        'stimulus,participant,eventName,start,duration',
        'StimulusOne,AliceDisplay,Task,0,100',
        'StimulusOne,AliceDisplay,Blink,5,0',
        'StimulusOne,AliceDisplay,Action,10,0',
        'StimulusOne,AliceDisplay,Action,20,0',
        'StimulusOne,AliceDisplay,Action,50,0',
        'StimulusOne,BobDisplay,Action,30,0',
        'StimulusOne,BobDisplay,Task,200,50',
      ].join('\n')
    )
  })

  it('preserves an explicitly cleared displayed name as an empty label', async () => {
    // Matches the on-screen render: a channel whose displayed name was cleared
    // shows an empty label, it does not fall back to the original name.
    const data = createEventData()
    data.eventData.data[0][0] = ['Click', '', '#111']

    const csv = (await generateEventUnifiedCsv(data, undefined, undefined, undefined, undefined, 'displayed').text())
    // ch0 ("Click") now stands alone with an empty label; its first occurrence
    // for Alice is at t=10. The empty event field is the on-screen result.
    expect(csv).toContain('StimulusOne,AliceDisplay,,10,0')
  })

  it('exports only the selected participants', async () => {
    const csv = (await generateEventUnifiedCsv(
      createEventData(),
      undefined,
      new Set(['1'])
    ).text())
    expect(csv).toContain('BobDisplay')
    expect(csv).not.toContain('AliceDisplay')
  })

  it('honours delimiter formatting', async () => {
    const csv = (await generateEventUnifiedCsv(createEventData(), undefined, undefined, undefined, {
      delimiter: ';',
    }).text())
    expect(csv.split('\n')[0]).toBe(
      'stimulus;participant;eventName;start;duration'
    )
    expect(csv.split('\n')[1]).toBe('StimulusOne;AliceDisplay;Task;0;100')
  })
})

describe('event export — tie-break', () => {
  it('orders same-start events naturally', async () => {
    const data = makeDataType([[[], []]], {
      capabilities: { segmented: false, spatial: false, event: true },
      stimuli: { data: [['S1', 'S1']], orderVector: [0] },
      participants: { data: [['P1', 'P1']], orderVector: [0] },
      metricInstances: [],
      aois: { data: [[]], orderVector: [[]] },
      eventData: {
        data: [[['E10', 'E10', '#111'], ['E2', 'E2', '#222']]],
        orderVector: [[0, 1]],
        events: jsonEventsToBinary([[[[5, 0]], [[5, 0]]]]),
      },
    })
    expect((await generateEventUnifiedCsv(data).text()).split('\n').slice(1)).toEqual([
      'S1,P1,E2,5,0',
      'S1,P1,E10,5,0',
    ])
  })
})

describe('event export — raw naming', () => {
  it('uses original names, excludes derived interval channels, uses raw stimulus/participant', async () => {
    const csv = (await generateEventUnifiedCsv(createEventData(), undefined, undefined, undefined, undefined, 'raw').text())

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
    const batch = (await texts(generateEventBatchCsv(createEventData())))

    expect(batch.map(b => b.fileName)).toEqual(['StimulusOne_AliceDisplay', 'StimulusOne_BobDisplay'])

    const alice = batch.find(b => b.fileName === 'StimulusOne_AliceDisplay')!
    expect(alice.content).toBe(
      [
        'eventName,start,duration',
        'Task,0,100',
        'Blink,5,0',
        'Action,10,0',
        'Action,20,0',
        'Action,50,0',
      ].join('\n')
    )
  })

  it('respects the stimulus selection set', async () => {
    const csv = (await generateEventUnifiedCsv(createEventData(), new Set(['1'])).text())
    expect(csv).toBe('stimulus,participant,eventName,start,duration')
  })
})

describe('event export — re-import round trip', () => {
  it('is detected and parsed by the CSV event-enrichment importer', async () => {
    const csv = (await generateEventUnifiedCsv(createEventData()).text())

    // The exported header must be recognised as an event file on upload.
    expect(detectCsvEventHeader(csv.split('\n')[0])).toBe(true)

    const { contributions, warnings } = parseCsvEventText(csv)
    expect(warnings).toEqual([])
    // Displayed export bakes in grouping/renames: Click+Tap -> "Action",
    // the interval channel -> "Task".
    expect(contributions).toEqual([
      { stimulus: 'StimulusOne', participant: 'AliceDisplay', channel: 'Task', start: 0, duration: 100 },
      { stimulus: 'StimulusOne', participant: 'AliceDisplay', channel: 'Blink', start: 5, duration: 0 },
      { stimulus: 'StimulusOne', participant: 'AliceDisplay', channel: 'Action', start: 10, duration: 0 },
      { stimulus: 'StimulusOne', participant: 'AliceDisplay', channel: 'Action', start: 20, duration: 0 },
      { stimulus: 'StimulusOne', participant: 'AliceDisplay', channel: 'Action', start: 50, duration: 0 },
      { stimulus: 'StimulusOne', participant: 'BobDisplay', channel: 'Action', start: 30, duration: 0 },
      { stimulus: 'StimulusOne', participant: 'BobDisplay', channel: 'Task', start: 200, duration: 50 },
    ])
  })
})

describe('event export: channel filter', () => {
  const rows = (csv: string) => csv.split('\n').slice(1)

  it('keeps only the ticked displayed channels', async () => {
    const csv = (await generateEventUnifiedCsv(createEventData(), undefined, undefined, new Set(['Action'])).text())
    expect(rows(csv).length).toBeGreaterThan(0)
    expect(rows(csv).every(row => row.split(',')[2] === 'Action')).toBe(true)
  })

  it('filters raw rows by displayed name, keeping every merged member', async () => {
    const csv = (await generateEventUnifiedCsv(
      createEventData(),
      undefined,
      undefined,
      new Set(['Action']),
      undefined,
      'raw'
    ).text())
    const events = new Set(rows(csv).map(row => row.split(',')[2]))
    expect(events).toEqual(new Set(['Click', 'Tap']))
  })
})
