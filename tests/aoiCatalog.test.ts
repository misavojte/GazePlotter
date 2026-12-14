import { tableOfNames } from './helpers/libraryTables'
/**
 * The study-wide AOIs (workspace v7): the v6 to v7 migration into the part
 * table, the AOI commands through the registry (rename, join, delete, each
 * one undo step; a rename rewrites no part), and the AOI an import or a
 * combine gives one colour on every stimulus.
 */
import { describe, expect, it, vi } from 'vitest'
import { DataEngine, getAois } from '$lib/data/engine'
import { workspaceFile } from './helpers/workspaceFile'
import { runMigrations } from '$lib/data/ingest/workspace/migrations'
import { highlightRef } from '$lib/data/highlightRef'

const aoi = (id: number) => highlightRef('aoi', id)
import { processAndValidateData } from '$lib/data/ingest/workspace/validator'
import { SegmentWriter } from '$lib/data/ingest/kernel/segmentWriter'
import { encodeString } from '$lib/data/ingest/utils/byteUtils'
import { ingest } from '$lib/data/ingest/ingest'
import { CURRENT_SCHEMA_VERSION, type DataType } from '$lib/data/types'
import { DEFAULT_AOI_COLORS } from '$lib/color'
import { query, type MetricInstance } from '$lib/metrics'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import type { WorkspaceCommand } from '$lib/workspace/commands'
import { GridState } from '$lib/workspace/grid'
import { makeDataType, normalizeSegments } from './helpers/dataTypeFixtures'
import { catalogOf, rowsOf } from './helpers/aoiTable'
import { writeAoiFile } from '$lib/data/aois/aoiFile'
import { AoiTable } from '$lib/data/aois/table'

/** The migrated AOIs: a part table once the evidence exists. */
const tableOf = (value: unknown): AoiTable => {
  if (!(value instanceof AoiTable)) throw new Error('not a part table')
  return value
}
import { createScarfGridItem } from './helpers/workspaceCommandFixtures'
import { wholeRecording } from '../src/lib/data/engine/timeRange'

// ── Migration ────────────────────────────────────────────────────────────────

/** A v6 file: AOI rows `[original, displayed, colour]`, a display order per stimulus. */
const v6File = () => ({
  version: 6,
  data: {
    // Stimulus 1 is shown first.
    stimuli: { data: [['S1', 'S1'], ['S2', 'S2']], orderVector: [1, 0] },
    participants: { data: [['P1', 'P1']], orderVector: [0] },
    participantsSelections: [],
    categories: { data: [['Fixation', 'Fixation', '#000000']], orderVector: [0] },
    noAoiTreatment: { color: '#cbd5e1', displayedName: 'No AOI' },
    isOrdinalOnly: false,
    metricInstances: [],
    aois: {
      data: [
        [
          ['Face', 'Face', '#ff0000'],
          ['Hand', 'Hand', '#00ff00'],
          ['Logo', '', '#0000ff'],
          ['Tie', 'Tie', '#111111'],
        ],
        [
          ['Face', 'Face', '#0000ff'],
          ['Face2', ' Face ', '#0000ff'],
          ['Cup', 'Cup'],
          ['Tie', 'Tie', '#222222'],
        ],
      ],
      // S1 shows Hand first; S2 shows Cup, Tie, Face, Face2.
      orderVector: [[1, 0, 2, 3], [2, 3, 0, 1]],
    },
    segments: [[[[0, 100, 0, 0]]], [[[0, 100, 0, 1, 2]]]],
  },
  gridItems: [
    // Scarf on S2: raw 1 (Face2, part of Face) and raw 2 (Cup), plus a category.
    { id: 1, type: 'scarf', x: 0, y: 0, w: 4, h: 4, settings: { stimulusId: 1, highlights: ['a0', 'a1', 'a2', 'ac3'] } },
    // AOI Timeline on S1: raw 0 (Face) and No AOI.
    { id: 2, type: 'aoiStreamPlot', x: 4, y: 0, w: 4, h: 4, settings: { stimulusId: 0, highlights: ['0', '-1', '9'] } },
  ],
  fileMetadata: null,
})

describe('v6 to v7 migration', () => {
  const migrated = () => {
    const out = runMigrations(v6File())
    if (!out.data) throw new Error('no data')
    return out
  }

  it('builds the catalog from first sightings in the study order, one colour per AOI', () => {
    const { data } = migrated()
    expect(catalogOf(tableOf(data.aois))).toEqual([
      // S2 first, in its display order: Cup, Tie, Face (and Face2, part of Face).
      { name: 'Cup', color: DEFAULT_AOI_COLORS[2], countBy: 'given' },
      // Tie: #222222 on S2, #111111 on S1, once each: the first seen wins.
      { name: 'Tie', color: '#222222', countBy: 'given' },
      // Face: #0000ff twice, #ff0000 once: the most common wins.
      { name: 'Face', color: '#0000ff', countBy: 'given' },
      // Then S1: Hand. Logo's displayed name is empty: no AOI.
      { name: 'Hand', color: '#00ff00', countBy: 'given' },
    ])
  })

  it('keeps each vendor string as a file part of its AOI, declared on its stimuli, and drops the per-stimulus order', () => {
    const data = processAndValidateData(migrated().data)
    expect(rowsOf(data)).toEqual([
      [['Face', 'Face'], ['Hand', 'Hand'], ['Logo', ''], ['Tie', 'Tie']],
      [['Face', 'Face'], ['Face2', 'Face'], ['Cup', 'Cup'], ['Tie', 'Tie']],
    ])
    // Each string once, in one import record; the given spans point into it.
    expect(data.evidence.importRecords.map(r => r.labels)).toEqual([['Face', 'Hand', 'Logo', 'Tie', 'Face2', 'Cup']])
    // One file part per string; an older workspace has no drawn parts.
    expect(data.aois.parts.partName).toEqual(['Face', 'Hand', 'Logo', 'Tie', 'Face2', 'Cup'])
  })

  it('reports the AOIs whose rows had more than one colour, as a change of look only', () => {
    expect(migrated().migrationReport).toEqual(
      expect.arrayContaining([
        'Look only: Tie has one colour now, #222222, no longer also #111111.',
        'Look only: Face has one colour now, #0000ff, no longer also #ff0000.',
      ])
    )
  })

  it('stamps v7 and points highlights at catalog slots, once per AOI', () => {
    const out = migrated()
    expect(out.version).toBe(CURRENT_SCHEMA_VERSION)
    expect(CURRENT_SCHEMA_VERSION).toBe(7)
    const settings = (id: number): unknown => {
      const item = out.gridItems?.find(i => typeof i === 'object' && i !== null && Reflect.get(i, 'id') === id)
      return typeof item === 'object' && item !== null ? Reflect.get(item, 'settings') : undefined
    }
    // a0 and a1 (Face, Face2) are Face, slot 2; a2 (Cup) slot 0; the category stays.
    expect(settings(1)).toMatchObject({ highlights: [aoi(2), aoi(0), highlightRef('category', 3)] })
    // 0 (Face) is slot 2; No AOI stays; a raw id with no row goes.
    expect(settings(2)).toMatchObject({ highlights: [aoi(2), aoi(-1)] })
  })

  it('loads: the validator takes the migrated file', () => {
    const data = processAndValidateData(migrated().data)
    expect(data.aois.list.map(e => e.name)).toEqual(['Cup', 'Tie', 'Face', 'Hand'])
  })

  it('refuses an AOI file that names one AOI twice', () => {
    const file = migrated().data
    const json = writeAoiFile(processAndValidateData(migrated().data).aois, medium => medium).json
    expect(() =>
      processAndValidateData({ ...file, aois: { ...json, catalog: [...json.catalog, { name: 'Cup', color: '#000000', countBy: 'given' }] } })
    ).toThrow(/Invalid workspace file/)
  })
})

// ── Commands ─────────────────────────────────────────────────────────────────

// Two stimuli: S0 has A and B, S1 has A and C. P0 is on S0 (A, A, B, none),
// P1 on S1 (C, A).
const study = (): DataType =>
  makeDataType(
    [
      [[[0, 100, 0, 0], [100, 200, 0, 0], [200, 300, 0, 1], [300, 400, 0]], []],
      [[], [[0, 100, 0, 1], [100, 200, 0, 0]]],
    ],
    {
      metricInstances: [
        { id: 'pick-a', baseId: 'fixationCount', params: {}, label: 'On A', projection: { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'A' } } },
        { id: 'pick-b', baseId: 'fixationCount', params: {}, label: 'On B', projection: { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'B' } } },
        { id: 'pick-c', baseId: 'fixationCount', params: {}, label: 'On C', projection: { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'C' } } },
        { id: 'vector', baseId: 'fixationCount', params: {}, label: 'All AOIs', projection: { kind: 'identity-aoi-vector' } },
      ],
    },
    {
      rows: [
        [['A', 'A', '#ff0000'], ['B', 'B', '#00ff00']],
        [['A', 'A', '#ff0000'], ['C', 'C', '#0000ff']],
      ],
      selections: [
        { id: 1, name: 'AB', members: ['A', 'B'] },
        { id: 2, name: 'Just C', members: ['C'] },
      ],
    }
  )

function setup() {
  const engine = new DataEngine()
  engine.loadDataset(study())
  const grid = new GridState({ getAvailableColumns: () => 24 })
  // Scarf on S0 with B (slot 1) highlighted.
  grid.items = [createScarfGridItem({ id: 5, settings: { stimulusId: 0, highlights: [aoi(1)] } })]
  const report = vi.fn()
  const bus = new WorkspaceCommandBus({ engine, errorService: { report }, grid, toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const snapshot = () => {
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    return JSON.parse(JSON.stringify({ data: normalizeSegments(data), items: grid.items.map(({ redrawTimestamp: _t, ...rest }) => rest) }))
  }
  const meta = () => {
    const m = engine.metadata
    if (!m) throw new Error('no metadata')
    return m
  }
  const rows = () => {
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    return rowsOf(data)
  }
  const instance = (id: string): MetricInstance => {
    const found = meta().metricInstances.find(i => i.id === id)
    if (!found) throw new Error(`no metric ${id}`)
    return found
  }
  const pickOf = (id: string) => {
    const p = instance(id).projection
    return p.kind === 'pick-aoi' && p.aoiRef.by === 'name' ? p.aoiRef.name : null
  }
  const valueOf = (id: string, stimulusId: number, participantId: number) => {
    const result = query(instance(id), { engine, stimulusId, participantId, spans: wholeRecording() })
    if (result.shape !== 'scalar') throw new Error(`unexpected shape ${result.shape}`)
    return result.value
  }
  const vectorOf = (stimulusId: number, participantId: number) => {
    const result = query(instance('vector'), { engine, stimulusId, participantId, spans: wholeRecording() })
    if (result.shape !== 'aoi-vector') throw new Error(`unexpected shape ${result.shape}`)
    return [...result.values]
  }
  /** Applies one command, checks one undo step brings back exactly what was there, then redoes it. */
  const applyAndUndo = (command: WorkspaceCommand) => {
    const before = snapshot()
    expect(bus.apply(command)).toBe(true)
    const after = snapshot()
    expect(bus.history.undoStack.length).toBe(1)
    expect(bus.undo()).toBe(true)
    expect(snapshot()).toEqual(before)
    expect(bus.redo()).toBe(true)
    expect(snapshot()).toEqual(after)
    expect(report).not.toHaveBeenCalled()
  }
  return { engine, grid, bus, meta, rows, pickOf, valueOf, vectorOf, applyAndUndo }
}

const names = (rows: readonly string[][]) => rows.map(row => row[1])

describe('AOI commands through the registry', () => {
  it('renames an AOI: its name, groups and metric picks follow, no part is rewritten, one undo step', () => {
    const { meta, rows, pickOf, applyAndUndo } = setup()
    applyAndUndo({ type: 'aoi.put', put: [{ name: 'Face', color: '#ff0000', countBy: 'given', was: 'A' }], remove: [], source: 'test' })
    expect(meta().aois.list.map(e => [e.name, e.color])).toEqual([['Face', '#ff0000'], ['B', '#00ff00'], ['C', '#0000ff']])
    expect(rows().map(names)).toEqual([['Face', 'B'], ['Face', 'C']])
    expect(meta().aois.parts.partName).toEqual(['A', 'B', 'C'])
    expect(meta().aois.selections[0].members).toEqual(['Face', 'B'])
    expect(pickOf('pick-a')).toBe('Face')
  })

  it('joins an AOI into another: its parts move, it goes; groups list the AOI once', () => {
    const { meta, grid, rows, applyAndUndo } = setup()
    applyAndUndo({
      type: 'applyAxisEdits',
      axis: 'aoi',
      steps: [
        { type: 'part.put', moves: [{ part: 1, stimulus: null, aoi: 'A' }], source: 'test' },
        { type: 'aoi.put', put: [], remove: ['B'], source: 'test' },
      ],
      source: 'test',
    })
    expect(meta().aois.list.map(e => [e.name, e.color])).toEqual([['A', '#ff0000'], ['C', '#0000ff']])
    expect(rows().map(names)).toEqual([['A', 'A'], ['A', 'C']])
    expect(meta().aois.selections[0].members).toEqual(['A'])
    // B is gone: the scarf's highlight of it goes.
    expect(grid.items[0].settings).toMatchObject({ highlights: [] })
  })

  it('deletes an AOI: its file parts count for none, groups drop it, its pick keeps the name, highlights go', () => {
    const { meta, grid, rows, pickOf, applyAndUndo } = setup()
    applyAndUndo({ type: 'aoi.put', put: [], remove: ['B'], source: 'test' })
    expect(meta().aois.list.map(e => e.name)).toEqual(['A', 'C'])
    expect(rows().map(names)).toEqual([['A', ''], ['A', 'C']])
    expect(meta().aois.selections.map(s => s.members)).toEqual([['A'], ['C']])
    expect(pickOf('pick-b')).toBe('B')
    expect(grid.items[0].settings).toMatchObject({ highlights: [] })
  })

  it('counts the hits of a deleted AOI as No AOI', () => {
    const { bus, engine, vectorOf } = setup()
    // S0, P0: A twice, B once, none once. Slots A, B, then No AOI.
    expect(vectorOf(0, 0).slice(0, 3)).toEqual([2, 1, 1])
    bus.apply({ type: 'aoi.put', put: [], remove: ['A'], source: 'test' })
    expect(getAois(engine, 0).map(a => a.name)).toEqual(['B'])
    // Now B, then No AOI: the fixations on A are outside every AOI.
    expect(vectorOf(0, 0).slice(0, 2)).toEqual([1, 3])
  })

  it('leaves metric results as they were after a rename', () => {
    const { bus, valueOf, vectorOf } = setup()
    const before = [valueOf('pick-a', 0, 0), valueOf('pick-c', 1, 1), vectorOf(0, 0), vectorOf(1, 1)]
    bus.apply({
      type: 'aoi.put',
      put: [
        { name: 'Face', color: '#ff0000', countBy: 'given', was: 'A' },
        { name: 'Cup', color: '#0000ff', countBy: 'given', was: 'C' },
      ],
      remove: [],
      source: 'test',
    })
    expect([valueOf('pick-a', 0, 0), valueOf('pick-c', 1, 1), vectorOf(0, 0), vectorOf(1, 1)]).toEqual(before)
  })

  it('reorders the study as one undo step, highlights kept on their AOIs', () => {
    const { meta, grid, applyAndUndo } = setup()
    applyAndUndo({ type: 'aoi.order', names: ['C', 'B', 'A'], source: 'test' })
    expect(meta().aois.list.map(e => e.name)).toEqual(['C', 'B', 'A'])
    // B moved to slot 1 from 1: the highlight stays.
    expect(grid.items[0].settings).toMatchObject({ highlights: [aoi(1)] })
  })

  it('refuses a command that names no AOI, and changes nothing', () => {
    const { bus, meta } = setup()
    const before = meta().aois
    expect(bus.apply({ type: 'aoi.put', put: [{ name: 'X', color: '#000', countBy: 'given', was: 'Nobody' }], remove: [], source: 'test' })).toBe(false)
    expect(bus.apply({ type: 'aoi.order', names: ['A', 'B'], source: 'test' })).toBe(false)
    expect(meta().aois).toBe(before)
  })
})

// ── One colour per AOI ───────────────────────────────────────────────────────

describe('one colour per AOI on every stimulus', () => {
  it('after a fresh import', () => {
    const b = (s: string) => encodeString(s, 'utf-8')
    const writer = new SegmentWriter()
    writer.setEncoding('utf-8')
    writer.addSegmentBytes(0, 100, 0, b('S1'), b('P1'), [b('Zed')])
    writer.addSegmentBytes(100, 200, 0, b('S1'), b('P1'), [b('Arm')])
    writer.addSegmentBytes(0, 100, 0, b('S2'), b('P1'), [b('Zed')])
    const engine = new DataEngine()
    engine.loadDataset(writer.buildFinalData())
    const colourOf = (s: number) => getAois(engine, s).find(a => a.name === 'Zed')?.color
    expect(colourOf(0)).toBe(DEFAULT_AOI_COLORS[1])
    expect(colourOf(1)).toBe(colourOf(0))
  })

  it('after a combine: the first dataset’s colour wins', async () => {
    const first = makeDataType([[[[0, 100, 0, 0]]]], {}, { rows: [[['A', 'A', '#ff0000']]] })
    const segments = [[[[0, 100, 0, 0]]], [[[0, 100, 0, 0]]]]
    const second = makeDataType(segments, {
      stimuli: tableOfNames(['S0', 'T']),
      participants: tableOfNames(['Q']),
    }, { rows: [[['A', 'A', '#00ff00']], [['A', 'A', '#00ff00']]] })
    const { engine } = await ingest([await workspaceFile(first, [], [], 'a.gazeplotter'), await workspaceFile(second, [], [], 'b.gazeplotter')])
    expect(catalogOf(engine.metadata?.aois ?? AoiTable.empty())).toEqual([{ name: 'A', color: '#ff0000', countBy: 'given' }])
    expect(getAois(engine, 0)[0].color).toBe('#ff0000')
    expect(getAois(engine, 1)[0].color).toBe('#ff0000')
  })
})
