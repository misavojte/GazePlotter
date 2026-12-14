/**
 * The AOI part table (decision 10, slice 10b), end to end: for every intent
 * the preview (`reachOf`, from the plan) equals what committing it does;
 * the file round-trips parts, exceptions, outlines and groups by name and
 * position; a combine merges AOIs by name and parts by kind and name, with
 * exceptions where the files disagree, so no number changes unasked.
 */
import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { RowHits } from '$lib/data/hits/rowHits'
import { stillTrack } from '$lib/data/aois/outlines'
import { box as boxShape } from './helpers/outlines'
import type { Track } from '$lib/data/hits/types'
import { joinIntents, planAoi, type AoiIntent } from '$lib/data/aois/plan'
import { reachOf } from '$lib/data/aois/reach'
import { writeAoiFile } from '$lib/data/aois/aoiFile'
import { PART_DRAWN, PART_FILE } from '$lib/data/aois/table'
import { ingest } from '$lib/data/ingest/ingest'
import type { DataType } from '$lib/data/types'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows, rowsOf } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { saveAndOpen, workspaceFile } from './helpers/workspaceFile'
import { mediaTable } from './helpers/media'

const box = (x: number, y: number, width: number, height: number): Track =>
  stillTrack(boxShape(x + width / 2, y + height / 2, width, height))

// Two stimuli with a picture each. S0 declares 'a' (AOI A) and 'b' (AOI B),
// S1 declares 'a' and 'd' (AOI D). P0's fixations: on S0 at (5, 5) marked
// a, at (80, 80) marked b, at (50, 50) unmarked; on S1 at (5, 5) marked a.
function study(): DataType {
  return makeDataType([], {
    stimuli: tableOfRows([['S0', 'S0'], ['S1', 'S1']]),
    participants: tableOfRows([['P0', 'P0']]),
    ...aoisFromRows(
      [
        [['a', 'A', '#ff0000'], ['b', 'B', '#00ff00']],
        [['a', 'A', '#ff0000'], ['d', 'D', '#0000ff']],
      ],
      [],
      evidenceOf([[[[0, 100, 0, 0], [100, 200, 0, 1], [200, 300, 0]]], [[[0, 100, 0, 0]]]], [[[[5, 5], [80, 80], [50, 50]]], [[[5, 5]]]])
    ),
    media: mediaTable([
      { stimulus: 0, width: 100, height: 100 },
      { stimulus: 1, width: 100, height: 100 },
    ]),
  })
}

function setup(data: DataType = study()) {
  const engine = new DataEngine()
  engine.loadDataset(data)
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const meta = () => {
    const m = engine.metadata
    if (!m) throw new Error('no data')
    return m
  }
  return { engine, bus, meta }
}

/** Per AOI name, the evidence rows counted in it (every stimulus, P0). */
function membership(engine: DataEngine): Map<string, number[]> {
  const { cells, hits, metadata } = engine
  const out = new Map<string, number[]>()
  if (!cells || !hits || !metadata) return out
  const names = metadata.aois.list.map(e => e.name)
  const rowHits = new RowHits()
  for (let s = 0; s < cells.stimuliCount; s++) {
    const block = hits.block(s, 0)
    const r0 = cells.rowStart(s, 0)
    for (let row = r0; row < cells.rowEnd(s, 0); row++) {
      rowHits.resolve(block, row - r0, hits.remap(s), cells.startMs[row], cells.endMs[row], cells.startMs[row], cells.endMs[row])
      for (let k = 0; k < rowHits.count; k++) {
        const name = names[rowHits.slots[k]]
        out.set(name, [...(out.get(name) ?? []), row])
      }
    }
  }
  return out
}

/** What committing `intents` does to each AOI, as gained and lost rows. */
function committed(intents: AoiIntent[], prepare: (s: ReturnType<typeof setup>) => void = () => {}) {
  const s = setup()
  prepare(s)
  const before = membership(s.engine)
  const { cells, hits, evidence } = s.engine
  if (!cells || !hits || !evidence) throw new Error('no data')
  const meta = s.meta()
  const reach = reachOf({ cells, hits, evidence, media: meta.media }, meta, planAoi(meta, intents))
  if (intents.length > 0) expect(s.bus.apply({ type: 'applyAxisEdits', axis: 'aoi', steps: intents.map(i => ({ ...i, source: 'test' })), source: 'test' })).toBe(true)
  const after = membership(s.engine)
  const result = new Map<string, { gained: number[]; lost: number[] }>()
  // An AOI that goes is named as before; one that stays, as after (a rename keeps the AOI).
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const was = new Set(before.get(name) ?? [])
    const now = new Set(after.get(name) ?? [])
    const gained = [...now].filter(r => !was.has(r)).sort((a, b) => a - b)
    const lost = [...was].filter(r => !now.has(r)).sort((a, b) => a - b)
    if (gained.length > 0 || lost.length > 0) result.set(name, { gained, lost })
  }
  const previewed = new Map([...reach.aois].map(([name, change]) => [name, { gained: [...change.gained], lost: [...change.lost] }]))
  return { previewed, result, undo: () => s.bus.undo(), engine: s.engine }
}

describe('preview equals the result, per intent', () => {
  const drawA = (s: ReturnType<typeof setup>) => {
    s.bus.apply({ type: 'aoi.put', put: [{ name: 'A', color: '#ff0000', countBy: 'outline' }], remove: [], source: 'test' })
    s.bus.apply({ type: 'track.put', tracks: [{ medium: 0, part: { drawn: 'A', aoi: 'A' }, outlines: [box(0, 0, 10, 10)] }], source: 'test' })
  }
  const cases: [string, (s: ReturnType<typeof setup>) => AoiIntent[], ((s: ReturnType<typeof setup>) => void)?][] = [
    ['aoi.put (a counting switch)', () => [{ type: 'aoi.put', put: [{ name: 'B', color: '#00ff00', countBy: 'outline' }], remove: [] }]],
    ['aoi.put (a delete)', () => [{ type: 'aoi.put', put: [], remove: ['A'] }]],
    ['aoi.order', () => [{ type: 'aoi.order', names: ['D', 'B', 'A'] }]],
    ['part.put (study-wide)', s => [{ type: 'part.put', moves: [{ part: s.meta().aois.parts.partNamed(PART_FILE, 'a'), stimulus: null, aoi: 'B' }] }]],
    ['part.put (one stimulus)', s => [{ type: 'part.put', moves: [{ part: s.meta().aois.parts.partNamed(PART_FILE, 'a'), stimulus: 1, aoi: 'D' }] }]],
    ['part.put (to none)', s => [{ type: 'part.put', moves: [{ part: s.meta().aois.parts.partNamed(PART_FILE, 'b'), stimulus: null, aoi: null }] }]],
    ['a join', s => joinIntents(s.meta().aois, [s.meta().aois.parts.itemNamed('B')], 'A')],
    ['track.put (an outline that counts)', s => [{ type: 'track.put', tracks: [{ medium: 0, part: s.meta().aois.parts.partNamed(PART_DRAWN, 'A'), outlines: [box(40, 40, 20, 20)] }] }], drawA],
    ['track.put (an outline that does not count)', () => [{ type: 'track.put', tracks: [{ medium: 0, part: { drawn: 'B', aoi: 'B' }, outlines: [box(0, 0, 100, 100)] }] }]],
    ['group.put', () => [{ type: 'group.put', put: [{ id: 1, name: 'Pair', members: ['A', 'B'] }], remove: [] }]],
  ]
  it.each(cases)('%s', (label, intents, prepare) => {
    // The intents as they read on a study made the same way (ids are the same on every load).
    const probe = setup()
    prepare?.(probe)
    const run = committed(intents(probe), prepare)
    expect(run.previewed).toEqual(run.result)
    // Order, groups and an outline that does not count move nothing; the rest move fixations.
    expect(run.result.size > 0).toBe(!/order|group|does not count/.test(label))
  })
})

describe('the file', () => {
  it('saves and opens parts, exceptions, drawn parts, outlines and groups exactly, by name and position', async () => {
    const { bus, meta, engine } = setup()
    const a = meta().aois.parts.partNamed(PART_FILE, 'a')
    bus.apply({ type: 'part.put', moves: [{ part: a, stimulus: 1, aoi: 'D' }], source: 'test' })
    bus.apply({ type: 'aoi.put', put: [{ name: 'Cup', color: '#123456', countBy: 'outline' }], remove: [], source: 'test' })
    bus.apply({ type: 'track.put', tracks: [{ medium: 1, part: { drawn: 'Cup', aoi: 'Cup' }, outlines: [box(0, 0, 10, 10), box(20, 20, 5, 5)] }], source: 'test' })
    bus.apply({ type: 'group.put', put: [{ id: 3, name: 'Some', members: ['Cup', 'D'] }], remove: [], source: 'test' })
    const saved = engine.toDataType()
    if (!saved) throw new Error('no data')
    const opened = await saveAndOpen(saved)
    expect(writeAoiFile(opened.data.aois, medium => medium)).toEqual(writeAoiFile(saved.aois, medium => medium))
    expect(rowsOf(opened.data)).toEqual(rowsOf(saved))
    const json = writeAoiFile(saved.aois, medium => medium).json
    // Each string once: the drawn part named like its AOI is a bare position; the exception names its part by position.
    expect(json.file).toEqual([[0, 'a'], [1, 'b'], [2, 'd']])
    expect(json.drawn).toEqual([3])
    expect(json.except).toEqual([[1, 0, 2]])
    expect(json.groups).toEqual([{ id: 3, name: 'Some', members: [3, 2] }])
    // The same numbers after the round trip.
    const reloaded = new DataEngine()
    reloaded.loadDataset(opened.data)
    expect(membership(reloaded)).toEqual(membership(engine))
  })
})

describe('merge', () => {
  it('joins AOIs by name and parts by kind and name; a string the other file maps elsewhere gets exceptions there', async () => {
    const first = study()
    // The second collection: a new participant on S0, whose file says 'a' is B.
    const second = makeDataType([], {
      stimuli: tableOfRows([['S0', 'S0']]),
      participants: tableOfRows([['Q', 'Q']]),
      ...aoisFromRows([[['a', 'B', '#00ff00']]], [], evidenceOf([[[[0, 100, 0, 0]]]], [[[[5, 5]]]])),
    })
    const { engine } = await ingest([await workspaceFile(first, [], [], 'a.gazeplotter'), await workspaceFile(second, [], [], 'b.gazeplotter')])
    const meta = engine.metadata
    if (!meta) throw new Error('no data')
    expect(meta.aois.list.map(e => [e.name, e.color])).toEqual([['A', '#ff0000'], ['B', '#00ff00'], ['D', '#0000ff']])
    // One file part 'a', counting for A study-wide and for B on the stimulus the second file has.
    const a = meta.aois.parts.partNamed(PART_FILE, 'a')
    expect(meta.aois.parts.partName.filter(n => n === 'a')).toHaveLength(1)
    expect(meta.aois.parts.itemName[meta.aois.parts.partItem[a]]).toBe('A')
    expect(meta.aois.parts.itemName[meta.aois.parts.itemOf(0, a)]).toBe('B')
  })
})
