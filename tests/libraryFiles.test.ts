import { describe, expect, it } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { ingest } from '$lib/data/ingest/ingest'
import { processJsonFileWithGrid } from '$lib/data/ingest/workspace/parser'
import { processAndValidateData } from '$lib/data/ingest/workspace/validator'
import { readLibraryOf, writeLibraryOf, CHANNEL_IMPORTED, CHANNEL_INTERVAL, type LibraryKey } from '$lib/data/libraries'
import type { PartTable } from '$lib/data/parts/table'
import type { DataType, RawIngestPayload } from '$lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { channelsOfRows, tableOfNames, tableOfRows } from './helpers/libraryTables'
import { editedWorkspaceFile, openWorkspace, savedWorkspaceJson, workspaceFile } from './helpers/workspaceFile'
import { valuesOf, variablesOf } from './helpers/variables'

// The four named libraries in files (slice 10c): items by position, parts as
// [item position, name] (bare when named like their item), each string
// once; the channels' interval recipes beside them; the event store's import
// entries as columns, channel parts by position (interval occurrences are
// derived, never written). Combining two
// saved workspaces matches items by name and parts by (kind, name). A
// version 6 file's display-name groups and merge log become stored
// membership.

/** A library as the lists read it: each item with the names of its parts, in order. */
const membership = (table: PartTable) =>
  Array.from(table.order, id => [table.itemName[id], table.partsOf(id).map(p => table.partName[p])])

/** A coloured library's items with their colours, in order. */
const colours = (table: PartTable) => Array.from(table.order, id => [table.itemName[id], table.itemColor[id]])

/** Occurrences per (stimulus item, channel item name, participant item), as plots read them. */
function occurrencesOf(data: DataType): Record<string, number[]> {
  const engine = new DataEngine()
  engine.loadDataset(data)
  const view = engine.events
  if (!view || !engine.metadata) throw new Error('no dataset')
  const { stimuli, participants, channels } = engine.metadata
  const out: Record<string, number[]> = {}
  for (const s of stimuli.order)
    for (const c of view.channelsOn(s))
      for (const p of participants.order) {
        const buffer = view.occurrences(s, c, p)
        if (buffer.length > 0) out[`${stimuli.itemName[s]} ${channels.itemName[c]} ${participants.itemName[p]}`] = Array.from(buffer)
      }
  return out
}

/**
 * Two stimuli exported under three names and three participants recorded
 * under four: P01 and P01_b are one person (Anna), S1 and S1 copy one
 * stimulus. Saccade is renamed; Task is an interval channel made from
 * Task-0 to Task-1.
 */
function study(): DataType {
  // segments[stimulus row][participant row]
  const segments = [
    [[[0, 100, 0, 0]], [], [[0, 50, 0, 0]], []],
    [[], [], [], [[0, 80, 0, 0]]],
    [[], [[0, 60, 1, 0]], [], []],
  ]
  const { channels, intervalRecipes, events } = channelsOfRows(
    [
      [['Click', 'Click', '#111111'], ['Task', 'Task', '#333333', 'interval', 'Task-0', 'Task-1'], ['Task-0', 'Task-0', '#444444'], ['Task-1', 'Task-1', '#555555']],
      [['click_raw', 'Click', '#111111']],
      [['Key', 'Key', '#222222']],
    ],
    [
      [[[10, 0], [], [20, 0]], [], [[10, 0]], [[40, 0]]],
      [[[], [], [], [40, 0]]],
      [[[], [5, 0]]],
    ])
  return makeDataType(
    segments,
    {
      stimuli: tableOfRows([['S1'], ['S1 copy', 'S1'], ['S2']]),
      participants: tableOfRows([['P01', 'Anna'], ['P01_b', 'Anna'], ['P02'], ['P03']]),
      categories: tableOfRows([['Fixation', 'Fixation', '#000000'], ['Saccade', 'Saccades', '#888888']]),
      channels,
      intervalRecipes,
      events,
    },
    { rows: [[['A', 'A', '#ff0000']], [], []] }
  )
}

describe('the named libraries in a saved workspace', () => {
  it('write each string once: items by position, parts named like their item bare', async () => {
    const { data } = await savedWorkspaceJson(study())
    expect(data.participants).toEqual({ items: ['Anna', 'P02', 'P03'], parts: [[[0, 'P01'], [0, 'P01_b'], 1, 2]] })
    expect(data.stimuli).toEqual({ items: ['S1', 'S2'], parts: [[0, [0, 'S1 copy'], 1]] })
    expect(data.categories).toEqual({ items: [['Fixation', '#000000'], ['Saccades', '#888888']], parts: [[0, [1, 'Saccade']]] })
    // Imported channels first, then the interval channels with their recipes; Click is made of two names.
    expect(data.channels).toEqual({
      items: [['Click', '#111111'], ['Task', '#333333'], ['Task-0', '#444444'], ['Task-1', '#555555'], ['Key', '#222222']],
      parts: [[0, 2, 3, [0, 'click_raw'], 4], [1]],
      recipes: [[5, 'Task-0', 'Task-1']],
    })
    // Each cell's channel by its part's position: the imports one entry; the interval channel's occurrences are never written.
    expect(data.events.entries.map(e => Array.from(e.part))).toEqual([[0, 0, 1, 2, 3, 4]])
    expect(Object.keys(data.events)).toEqual(['entries'])
  })

  it('open as they were saved: membership, names, colours, part kinds and occurrences', async () => {
    const before = study()
    const opened = (await openWorkspace(await workspaceFile(before))).data
    for (const key of ['participants', 'stimuli', 'categories', 'channels'] as const) expect(membership(opened[key]), key).toEqual(membership(before[key]))
    expect(colours(opened.categories)).toEqual([['Fixation', '#000000'], ['Saccades', '#888888']])
    expect(colours(opened.channels)).toEqual(colours(before.channels))
    const task = opened.channels.itemNamed('Task')
    expect(opened.channels.partsOf(task).map(p => opened.channels.partKind[p])).toEqual([CHANNEL_INTERVAL])
    // Lead ids: an item's id is its lowest row, so ids held outside a library survive the file.
    expect(Array.from(opened.participants.order)).toEqual(Array.from(before.participants.order))
    expect(Array.from(opened.stimuli.order)).toEqual([0, 2])
    expect(occurrencesOf(opened)).toEqual(occurrencesOf(before))
    expect(occurrencesOf(opened)).toEqual({
      'S1 Click Anna': [10, 0],
      'S1 Click P02': [20, 0],
      'S1 Click P03': [40, 0],
      'S1 Task Anna': [10, 30],
      'S1 Task-0 Anna': [10, 0],
      'S1 Task-1 Anna': [40, 0],
      'S2 Key Anna': [5, 0],
    })
    expect(opened.intervalRecipes).toEqual(new Map([[opened.channels.partsOf(task)[0], { start: 'Task-0', end: 'Task-1' }]]))
  })

  it('round-trip every library through its file form unchanged', () => {
    const data = study()
    for (const key of ['participants', 'stimuli', 'categories', 'channels'] as const satisfies readonly LibraryKey[]) {
      const read = readLibraryOf(key, JSON.parse(JSON.stringify(writeLibraryOf(key, data[key]).file)))
      expect(membership(read), key).toEqual(membership(data[key]))
      expect(writeLibraryOf(key, read).file, key).toEqual(writeLibraryOf(key, data[key]).file)
    }
  })

  it('refuse a file whose joined items would give one participant two recordings of one stimulus', () => {
    const data = study()
    const payload: RawIngestPayload = {
      ...data,
      // P02 recorded S1 and P01 recorded it too: joining them under Anna cannot stand.
      participants: writeLibraryOf('participants', tableOfRows([['P01', 'Anna'], ['P01_b', 'Anna'], ['P02', 'Anna'], ['P03']])).file,
    }
    expect(() => processAndValidateData(payload)).toThrow('Invalid workspace file: Anna has two recordings on S1')
  })
})

describe('combining saved workspaces merges the libraries by name', () => {
  it('matches items by name and parts by kind and name', async () => {
    const base = makeDataType([[[[0, 100, 0, 0]]]], {
      categories: tableOfNames(['Fixation', 'Saccade'], ['#000000', '#888888']),
      ...channelsOfRows([[['Click', 'Click', '#111111']]], [[[[10, 0]]]]),
    })
    // Another collection of the same study: Q on S0, a saccade type exported as "sacc" shown as Saccade, Click
    // exported under a second name joined into it, and a Key channel.
    const incoming = makeDataType([[[[0, 50, 1, 0]]]], {
      participants: tableOfNames(['Q']),
      categories: tableOfRows([['Fixation', 'Fixation', '#000000'], ['sacc', 'Saccade', '#ff00ff']]),
      ...channelsOfRows([[['Click', 'Click', '#999999'], ['click_raw', 'Click', '#999999'], ['Key', 'Key', '#222222']]], [[[[20, 0]], [[30, 0]], [[40, 0]]]]),
    })
    const { engine } = await ingest([await workspaceFile(base, [], [], 'a.gazeplotter'), await workspaceFile(incoming, [], [], 'b.gazeplotter')])
    const data = engine.toDataType()
    if (!data) throw new Error('no dataset')
    expect(membership(data.participants)).toEqual([['P0', ['P0']], ['Q', ['Q']]])
    // Saccade is one item: the base's colour wins, the incoming name joins it.
    expect(membership(data.categories)).toEqual([['Fixation', ['Fixation']], ['Saccade', ['Saccade', 'sacc']]])
    expect(colours(data.categories)).toEqual([['Fixation', '#000000'], ['Saccade', '#888888']])
    // The incoming saccade row is the combined part of its name.
    expect(Array.from(data.evidence.segments.category)).toEqual([0, data.categories.partNamed(0, 'sacc')])
    // Click is the base's part; click_raw is new and keeps counting for Click; Key appends.
    expect(membership(data.channels)).toEqual([['Click', ['Click', 'click_raw']], ['Key', ['Key']]])
    expect(colours(data.channels)).toEqual([['Click', '#111111'], ['Key', '#222222']])
    expect(occurrencesOf(data)).toEqual({ 'S0 Click P0': [10, 0], 'S0 Click Q': [20, 0, 30, 0], 'S0 Key Q': [40, 0] })
  })
})

describe('a version 6 workspace converts its rows to stored membership', () => {
  const v6 = {
    version: 6,
    data: {
      stimuli: { data: [['S1', 'S1'], ['S1 copy', 'S1 copy'], ['S2', 'S2']], orderVector: [0, 2] },
      participants: { data: [['P01', 'Anna'], ['P02', 'Anna'], ['P03', 'P03']], orderVector: [2, 0, 1] },
      participantsSelections: [],
      categories: { data: [['Fixation', 'Fixation', '#000000'], ['Blink', 'Fixation', '#ff0000'], ['Saccade', 'Saccade', '#888888']], orderVector: [0, 1, 2] },
      noAoiTreatment: { color: '#cbd5e1', displayedName: 'No AOI' },
      isOrdinalOnly: false,
      metricInstances: [],
      aois: { data: [[['A', 'A', '#ff0000']], [], []], orderVector: [[0], [], []] },
      // P01 on S1, P02 on S2, P03 on S1 copy.
      segments: [
        [[[0, 100, 0, 0]], [], []],
        [[], [], [[0, 80, 0]]],
        [[], [[0, 60, 0]], []],
      ],
      eventData: {
        data: [
          [['Click', 'Click', '#111111'], ['Task', 'Task', '#333333', 'interval']],
          [['click', 'Click', '#999999']],
          [['Click', 'Press', '#444444']],
        ],
        orderVector: [[1, 0], [0], [0]],
        events: [[[[10, 0]], [[10, 30]]], [[[], [], [40, 0]]], [[[], [5, 0]]]],
      },
      // S1 copy was merged into S1 (the file holds the rows unfolded, with the log).
      merges: [
        { op: 'merge', axis: 'stimulus', representativeId: 0, members: [{ id: 1, displayedName: 'S1 copy', orderIndex: 1, contributedCounterparts: [2] }], at: 1 },
      ],
    },
    gridItems: [],
    fileMetadata: null,
  }

  it('joins display-name groups and merged members, and folds event channels study-wide', () => {
    const opened = processJsonFileWithGrid(JSON.stringify(v6))
    const data = opened.data
    expect('merges' in data).toBe(false)
    expect('eventData' in data).toBe(false)
    // Rows sharing a shown name are one participant, in the stored order.
    expect(membership(data.participants)).toEqual([['P03', ['P03']], ['Anna', ['P01', 'P02']]])
    // The merged member counts for its representative's stimulus.
    expect(membership(data.stimuli)).toEqual([['S1', ['S1', 'S1 copy']], ['S2', ['S2']]])
    // Fixation never joins: a type shown under its name gets a free one.
    expect(membership(data.categories)).toEqual([['Fixation', ['Fixation']], ['Fixation (2)', ['Blink']], ['Saccade', ['Saccade']]])
    // One part per (kind, original name); a part shown under two names keeps the first, and says so.
    expect(membership(data.channels)).toEqual([['Task', ['Task']], ['Click', ['Click', 'click']]])
    expect(opened.warnings ?? []).toEqual(expect.arrayContaining([expect.stringContaining('Click was shown under different names')]))
    // Task's intervals are remade by no start and end pair: it keeps them as imported durations, and says so.
    expect(data.channels.partKind[data.channels.partsOf(data.channels.itemNamed('Task'))[0]]).toBe(CHANNEL_IMPORTED)
    expect(opened.warnings ?? []).toEqual(expect.arrayContaining([expect.stringContaining('Task keeps its saved occurrences')]))
    expect(occurrencesOf(data)).toEqual({
      'S1 Task Anna': [10, 30],
      'S1 Click Anna': [10, 0],
      'S1 Click P03': [40, 0],
      'S2 Click Anna': [5, 0],
    })
  })
})

describe('the participants\' variables in a saved workspace', () => {
  const VALUES = { Group: { Anna: 'A', P02: 'B' }, Age: { P02: '24', P03: '9,5' } }
  const withValues = (): DataType => {
    const data = study()
    return { ...data, participantsVariables: variablesOf(data.participants, VALUES) }
  }
  const FILE = {
    next: 7,
    columns: [
      { id: 1, name: 'Group', levels: [[2, 'A'], [3, 'B']], codes: [2, 2, 3, 0] },
      { id: 4, name: 'Age', levels: [[6, '9,5'], [5, '24']], codes: [0, 0, 5, 6] },
    ],
  }

  it('stand in the participants library by row, and nowhere without one', async () => {
    const { data } = await savedWorkspaceJson(withValues())
    expect(data.participants).toEqual({ items: ['Anna', 'P02', 'P03'], parts: [[[0, 'P01'], [0, 'P01_b'], 1, 2]], variables: FILE })
    expect('participantsVariables' in data).toBe(false)
    const bare = (await savedWorkspaceJson(study())).data
    expect(Object.keys(bare.participants)).toEqual(['items', 'parts'])
    expect('participantsVariables' in bare).toBe(false)
  })

  it('open as they were saved, and save the same again', async () => {
    const opened = (await openWorkspace(await workspaceFile(withValues()))).data
    expect(valuesOf(opened.participantsVariables, opened.participants)).toEqual(VALUES)
    expect(opened.participantsVariables).toEqual(withValues().participantsVariables)
    expect((await savedWorkspaceJson(opened)).data.participants).toEqual((await savedWorkspaceJson(withValues())).data.participants)
  })

  it('open without the values nobody has, names on one line', async () => {
    const variables = { next: 9, columns: [{ id: 1, name: 'Test\ngroup', levels: [[2, 'A'], [3, 'B']], codes: [2] }] }
    const file = await editedWorkspaceFile(study(), ({ workspace }) => Object.assign(workspace.data.participants, { variables }))
    const { participantsVariables } = (await openWorkspace(file)).data
    expect(participantsVariables.columns.map(c => [c.name, c.levels])).toEqual([['Test group', [{ id: 2, name: 'A' }]]])
  })

  it('refuse a damaged file, each with what is wrong', async () => {
    type Damage = (file: typeof FILE) => unknown
    const cases: [Damage, string][] = [
      [() => ({ next: 7 }), 'the variables are not a list'],
      [f => ({ ...f, next: 'x' }), 'the variables have no next id'],
      // Id 0 is no value, and one past 32 bits fits no row: what is added next would be lost.
      [() => ({ next: 0, columns: [] }), 'the variables have no next id'],
      [f => ({ ...f, next: 2 ** 32 }), 'the variables have no next id'],
      [f => { f.columns[0].levels[0][1] = 'n/a' }, 'n/a in Group means no value'],
      [f => { f.columns[1].name = 'group' }, 'two variables are named group'],
      [f => { f.columns[1].name = ' ' }, 'a variable or a value has no name'],
      [f => { f.columns[1].id = 1 }, 'a variable or a value has no id of its own'],
      [f => { f.columns[1].levels[0][0] = 2 }, 'a variable or a value has no id of its own'],
      [f => { f.columns[0].id = 0 }, 'a variable or a value has no id of its own'],
      [f => { f.next = 6 }, 'a variable or a value has no id of its own'],
      [f => { f.columns[1].levels[0][1] = '24.0' }, 'two values of Age are the same'],
      [f => { f.columns[0].codes = [2, 2, 4, 0] }, 'Group has a value that is not in its list'],
      [f => { f.columns[0].codes = [2, 2, 3, 0, 0] }, 'Group has values of participants the workspace does not have'],
      [f => { f.columns[0].codes = [2, 3, 3, 0] }, 'Anna has two values of Group'],
    ]
    for (const [damage, why] of cases) {
      const form = structuredClone(FILE)
      const damaged = damage(form) ?? form
      const file = await editedWorkspaceFile(study(), ({ workspace }) => Object.assign(workspace.data.participants, { variables: damaged }))
      await expect(openWorkspace(file), why).rejects.toThrow(`Invalid workspace file: ${why}`)
    }
  })
})
