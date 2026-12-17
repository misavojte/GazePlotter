/**
 * Engine-level contract for the event occurrences: loadDataset keeps the
 * binary store out of reactive `metadata` (as the evidence), the event view
 * reads channel items over stimulus and participant items as views into the
 * store (a cell gathered from several rows or parts is copied once, in time
 * order), `applyLibrary` on the channels derives the interval channels from
 * their recipes, rebuilds the view and bumps `eventVersion`, and the reader holds what counts, nested by part.
 */

import { NO_COLUMNS } from '$lib/data/variables/column'
import { describe, expect, test } from 'vitest'
import { AoiTable } from '$lib/data/aois/table'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getEventBuffer, getEventChannels, hasEventsForStimulus } from '$lib/data/engine/selectors/eventDataSelectors'
import { CHANNEL_INTERVAL } from '$lib/data/libraries'
import { joinPatch } from '$lib/data/parts/library'
import type { DataType } from '$lib/data/types'
import { emptyEvidence } from '$lib/data/evidence/store'
import { MediaTable } from '$lib/data/media/table'
import { channelsOfRows, nestedOccurrences, tableOfNames, tableOfRows } from './helpers/libraryTables'

function datasetWithEvents(participants = tableOfNames(['P0', 'P1'])): DataType {
  const { channels, intervalRecipes, events } = channelsOfRows(
    [[['Click', 'Click', '#888']], []],
    [
      [
        [
          [10, 0, 20, 0],
          [30, 0],
        ],
      ],
      [],
    ])
  return {
    isOrdinalOnly: false,
    stimuli: tableOfNames(['S0', 'S1']),
    participants,
    participantsVariables: NO_COLUMNS,
    participantsSelections: [],
    metricInstances: [],
    categories: tableOfNames([]),
    channels,
    intervalRecipes,
    classification: null,
    noAoiTreatment: { color: '#cccccc', displayedName: 'No AOI' },
    aois: AoiTable.empty(),
    evidence: emptyEvidence(),
    events,
    media: MediaTable.empty(),
  }
}

function loaded(data: DataType = datasetWithEvents()): DataEngine {
  const engine = new DataEngine()
  engine.loadDataset(data)
  return engine
}

const values = (buf: Float32Array | null) => (buf ? Array.from(buf) : null)

describe('DataEngine event ownership', () => {
  test('loadDataset keeps the occurrence buffers out of reactive metadata', () => {
    const engine = loaded()
    expect(engine.metadata && 'occurrences' in engine.metadata).toBe(false)
    expect(engine.metadata?.channels.itemName[0]).toBe('Click')
  })

  test('getEventBuffer returns a Float32Array view into the store', () => {
    const engine = loaded()
    const buf = getEventBuffer(engine, 0, 0, 0)
    expect(buf).toBeInstanceOf(Float32Array)
    expect(buf?.buffer).toBe(engine.getEventReader().buffers.occurrenceBuffer.buffer)
    expect(values(buf)).toEqual([10, 0, 20, 0])
    expect(getEventBuffer(engine, 0, 0, 1)).not.toBeNull()
    expect(getEventBuffer(engine, 1, 0, 0)).toBeNull() // S1 has no channels
  })

  test('which stimuli have an occurrence reflects the store', () => {
    const engine = loaded()
    expect([0, 1].map(s => hasEventsForStimulus(engine, s))).toEqual([true, false])
  })

  test('what counts, nested, each channel by its part', () => {
    const engine = loaded()
    expect(nestedOccurrences(engine.eventStore, 2, 2)).toEqual([
      [
        [
          0,
          [
            [10, 0, 20, 0],
            [30, 0],
          ],
        ],
      ],
      [],
    ])
  })

  test('applyLibrary with a recipe derives the interval channel, outside the store, and bumps eventVersion', () => {
    const engine = loaded()
    const before = engine.eventVersion
    // Click as both start and end: each Click opens and closes at once, a zero-length interval.
    engine.applyLibrary(
      'channels',
      { items: [{ id: 1, rec: { name: 'Span', color: '#999' } }], order: Uint32Array.of(0, 1), parts: [{ id: 1, rec: { kind: CHANNEL_INTERVAL, name: 'Span', item: 1 } }] },
      [{ part: 1, recipe: { start: 'Click', end: 'Click' } }]
    )
    expect(engine.eventVersion).toBeGreaterThan(before)
    expect(values(getEventBuffer(engine, 0, 1, 0))).toEqual([10, 0, 20, 0])
    // The imports are untouched, and the store holds no interval occurrence.
    expect(values(getEventBuffer(engine, 0, 0, 0))).toEqual([10, 0, 20, 0])
    expect(engine.eventStore.entries.every(e => !e.part.includes(1))).toBe(true)
    expect([0, 1].map(s => hasEventsForStimulus(engine, s))).toEqual([true, false])
  })

  test('taking an interval channel away leaves the imports', () => {
    const engine = loaded()
    const add = { items: [{ id: 1, rec: { name: 'Span', color: '#999' } }], order: Uint32Array.of(0, 1), parts: [{ id: 1, rec: { kind: CHANNEL_INTERVAL, name: 'Span', item: 1 } }] }
    engine.applyLibrary('channels', add, [{ part: 1, recipe: { start: 'Click', end: 'Click' } }])
    engine.applyLibrary('channels', { parts: [{ id: 1, rec: null }], items: [{ id: 1, rec: null }], order: Uint32Array.of(0) }, [{ part: 1, recipe: null }])
    expect(engine.getEventReader().channelOf(0, 1)).toBe(-1)
    expect(engine.intervals.byPart.size).toBe(0)
    expect(values(getEventBuffer(engine, 0, 0, 0))).toEqual([10, 0, 20, 0])
  })
})

describe('the event view gathers items', () => {
  test('a joined participant reads both rows on a stimulus, in time order', () => {
    // P1 counts for P0: the item P0 holds rows 0 and 1.
    const engine = loaded(datasetWithEvents(tableOfRows([['P0'], ['P1', 'P0']])))
    expect(values(getEventBuffer(engine, 0, 0, 0))).toEqual([10, 0, 20, 0, 30, 0])
    // Row 1 addresses its item's cell.
    expect(values(getEventBuffer(engine, 0, 0, 1))).toEqual([10, 0, 20, 0, 30, 0])
  })

  test('two channel parts joined into one item read as one channel, merged by onset', () => {
    const { channels, events } = channelsOfRows([[['A'], ['B']]], [[[[30, 0, 10, 5]], [[20, 0]]]])
    const engine = loaded({ ...datasetWithEvents(tableOfNames(['P0'])), stimuli: tableOfNames(['S0']), channels, events })
    expect(getEventChannels(engine, 0).map(c => c.name)).toEqual(['A', 'B'])
    engine.applyLibrary('channels', joinPatch(channels, [1], 0, 'free'))
    expect(getEventChannels(engine, 0).map(c => c.name)).toEqual(['A'])
    // The gathered cell is sorted by start across both parts (the source run itself keeps its stored order).
    expect(values(getEventBuffer(engine, 0, 0, 0))).toEqual([10, 5, 20, 0, 30, 0])
  })

  test('a joined stimulus shows the channels of both rows', () => {
    const { channels, events } = channelsOfRows([[['A']], [['B']]], [[[[1, 0]]], [[[2, 0]]]])
    const engine = loaded({ ...datasetWithEvents(tableOfNames(['P0'])), stimuli: tableOfRows([['S0'], ['S1', 'S0']]), channels, events })
    expect(getEventChannels(engine, 0).map(c => c.name)).toEqual(['A', 'B'])
    expect(getEventChannels(engine, 1).map(c => c.name)).toEqual(['A', 'B'])
    expect([0, 1].map(s => hasEventsForStimulus(engine, s))).toEqual([true, true])
  })
})
