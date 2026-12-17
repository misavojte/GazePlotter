import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois } from '$lib/data/engine'
import { EventStore } from '$lib/data/events/store'
import { RowHits } from '$lib/data/hits/rowHits'
import { stillTrack, trackOf } from '$lib/data/aois/outlines'
import type { Track } from '$lib/data/hits/types'
import { query } from '$lib/metrics'
import { AoiLibraryData } from '$lib/data/library/aoiLibraryData'
import { EventLibraryData, EyeMovementLibraryData } from '$lib/data/library/partLibraryData'
import { ParticipantLibraryData } from '$lib/data/library/participantLibraryData'
import { StimulusLibraryData } from '$lib/data/library/stimulusLibraryData'
import { AoiLibraryUi } from '$lib/prepare/aoi-library/ui.svelte'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { joinIntents, planAoi, type AoiIntent } from '$lib/data/aois/plan'
import { keepsProblem, type AoiTable } from '$lib/data/aois/table'
import type { DataType, EngineMetadata } from '$lib/data/types'
import type { MediaTable } from '$lib/data/media/table'
import { mediaTable } from './helpers/media'
import { makeDataType } from './helpers/dataTypeFixtures'
import { box as boxShape, key } from './helpers/outlines'
import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows, catalogOf } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { testInstance } from './helpers/testEngine'
import { editedWorkspaceFile, openWorkspace, saveAndOpen } from './helpers/workspaceFile'
import { wholeRecording } from '../src/lib/data/engine/timeRange'

// Join with "Keep them as AOIs too": an AOI that keeps others (a category)
// keeps them by AOI id (by position in the file); renames need no rewrite,
// joins and deletes take them out, the planner and the file reader refuse
// what cannot stand.
// One stimulus, A, B and D marked in the file; P0's first fixation is on A
// and B, its second on D.

function dataset(): DataType {
  return makeDataType([], {
    stimuli: tableOfRows([['S0', 'Scene']]),
    participants: tableOfRows([['P0']]),
    ...aoisFromRows(
      [[['a-file', 'A', '#ff0000'], ['b-file', 'B', '#00ff00'], ['d-file', 'D', '#0000ff']]],
      [],
      evidenceOf([[[[0, 100, 0, 0, 1], [100, 300, 0, 2]]]], [[[[10, 10], [50, 50]]]])
    ),
    media: mediaTable([{ stimulus: 0, width: 100, height: 100 }]),
  })
}

function setup(data: DataType = dataset()) {
  const engine = new DataEngine()
  engine.loadDataset(data)
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  return { engine, bus, library: new AoiLibraryData(engine, bus) }
}

function metaOf(engine: DataEngine): EngineMetadata {
  const meta = engine.metadata
  if (!meta) throw new Error('no data')
  return meta
}

/** The metadata after `intents`, planned on the loaded dataset. */
const after = (meta: EngineMetadata, intents: AoiIntent[]): EngineMetadata => planAoi(meta, intents).after

/** The AOIs as catalog entries (name, colour, counting source, kept names). */
const copy = (aois: AoiTable) => catalogOf(aois)

const entry = (aois: AoiTable, name: string) => catalogOf(aois).find(e => e.name === name)

/** The intents that join the AOI `from` into `into`, as the library's Join makes them. */
const join = (meta: EngineMetadata, from: string, into: string): AoiIntent[] => joinIntents(meta.aois, [meta.aois.parts.itemNamed(from)], into)

/** The intent that renames `from` to `to`, its look kept. */
const rename = (meta: EngineMetadata, from: string, to: string): AoiIntent => {
  const e = meta.aois.list.find(x => x.name === from)
  if (!e) throw new Error(`no AOI ${from}`)
  return { type: 'aoi.put', put: [{ name: to, color: e.color, countBy: e.countBy, keeps: e.keeps, was: from }], remove: [] }
}

/** The dataset with C counting A and B. */
function withCategory(): EngineMetadata {
  const { engine } = setup()
  return after(metaOf(engine), [{ type: 'aoi.put', put: [{ name: 'C', color: '#123456', countBy: 'given', keeps: ['A', 'B'] }], remove: [] }])
}

describe('the planner', () => {
  it('stores kept AOIs as the catalog spells them, and leaves an empty list out', () => {
    const { engine } = setup()
    const meta = after(metaOf(engine), [
      { type: 'aoi.put', put: [{ name: 'C', color: '#123456', countBy: 'given', keeps: [' A ', 'B', 'A'] }, { name: 'E', color: '#654321', countBy: 'given', keeps: [] }], remove: [] },
    ])
    expect(entry(meta.aois, 'C')?.keeps).toEqual(['A', 'B'])
    expect(entry(meta.aois, 'E')).not.toHaveProperty('keeps')
  })

  it('refuses an AOI that counts itself, an unknown AOI, or nesting', () => {
    const { engine } = setup()
    const meta = metaOf(engine)
    expect(() => planAoi(meta, [{ type: 'aoi.put', put: [{ name: 'C', color: '#123456', countBy: 'given', keeps: ['C'] }], remove: [] }])).toThrow(/itself/)
    expect(() => planAoi(meta, [{ type: 'aoi.put', put: [{ name: 'C', color: '#123456', countBy: 'given', keeps: ['Z'] }], remove: [] }])).toThrow(/no AOI Z/)
    const category = withCategory()
    // A category kept by another, and a category keeping a category.
    expect(() => planAoi(category, [{ type: 'aoi.put', put: [{ name: 'F', color: '#123456', countBy: 'given', keeps: ['C'] }], remove: [] }])).toThrow(/counted in F/)
    expect(() => planAoi(category, [{ type: 'aoi.put', put: [{ name: 'D', color: '#0000ff', countBy: 'given', keeps: ['C'] }], remove: [] }])).toThrow(/counted in D/)
    // A part may sit in several categories.
    const twice = after(category, [{ type: 'aoi.put', put: [{ name: 'F', color: '#123456', countBy: 'given', keeps: ['A'] }], remove: [] }])
    expect(entry(twice.aois, 'F')?.keeps).toEqual(['A'])
  })

  it('refuses a plain join that would nest a category', () => {
    const category = withCategory()
    // D joins C: fine, C keeps its parts. C joins D, which F keeps: nesting.
    const kept = after(category, [{ type: 'aoi.put', put: [{ name: 'F', color: '#123456', countBy: 'given', keeps: ['D'] }], remove: [] }])
    expect(() => planAoi(kept, join(kept, 'C', 'D'))).toThrow(/counted in F/)
  })

  it('a rename of a part renames it in the list (kept by id, nothing rewritten)', () => {
    const category = withCategory()
    const meta = after(category, [rename(category, 'A', 'A2')])
    expect(entry(meta.aois, 'C')?.keeps).toEqual(['A2', 'B'])
  })

  it('a deleted part leaves the list; the last one takes the field with it', () => {
    const one = after(withCategory(), [{ type: 'aoi.put', put: [], remove: ['A'] }])
    expect(entry(one.aois, 'C')?.keeps).toEqual(['B'])
    const none = after(one, [{ type: 'aoi.put', put: [], remove: ['B'] }])
    expect(entry(none.aois, 'C')).toEqual({ name: 'C', color: '#123456', countBy: 'given' })
  })

  it('a part joined into its category leaves the list; parts joined together are listed once', () => {
    const category = withCategory()
    const intoCategory = after(category, join(category, 'A', 'C'))
    expect(entry(intoCategory.aois, 'C')?.keeps).toEqual(['B'])
    const together = after(category, join(category, 'A', 'B'))
    expect(entry(together.aois, 'C')?.keeps).toEqual(['B'])
  })

  it('a deleted category leaves its parts as they are', () => {
    const meta = after(withCategory(), [{ type: 'aoi.put', put: [], remove: ['C'] }])
    expect(meta.aois.list.map(e => e.name)).toEqual(['A', 'B', 'D'])
    expect(keepsProblem(meta.aois)).toBeNull()
  })
})

describe('the library', () => {
  it('Join with the switch on is one undo step: a new AOI above its first part counting the rest', () => {
    const { engine, library } = setup()
    const before = copy(metaOf(engine).aois)
    const ids = ['B', 'A'].map(name => library.items().find(a => a.name === name)?.id ?? -1)
    const outcome = library.apply({ kind: 'join', ids, into: 'All', keep: true })
    expect(outcome.ok).toBe(true)
    const joined = copy(metaOf(engine).aois)
    expect(joined.map(e => e.name)).toEqual(['All', 'A', 'B', 'D'])
    expect(joined.find(e => e.name === 'All')?.keeps).toEqual(['A', 'B'])
    expect(library.items().find(a => a.name === 'All')).toMatchObject({ keeps: ['A', 'B'], stimuli: [0] })
    library.history.undo()
    expect(copy(metaOf(engine).aois)).toEqual(before)
    library.history.redo()
    expect(copy(metaOf(engine).aois)).toEqual(joined)
  })

  it('joins into an existing AOI, refuses what would nest, and a part can be made its own', () => {
    const { engine, library } = setup()
    const idOf = (name: string) => library.items().find(a => a.name === name)?.id ?? -1
    expect(library.apply({ kind: 'join', ids: [idOf('A'), idOf('B')], into: idOf('D'), keep: true }).ok).toBe(true)
    expect(entry(metaOf(engine).aois, 'D')?.keeps).toEqual(['A', 'B'])
    // D already counts A; D itself cannot be counted in another.
    expect(library.preview({ kind: 'join', ids: [idOf('A')], into: idOf('D'), keep: true })).toEqual({ ok: false, reason: 'A is in D already.' })
    expect(library.preview({ kind: 'join', ids: [idOf('D')], into: 'Top', keep: true })).toEqual({ ok: false, reason: 'D counts other AOIs already.' })
    expect(library.preview({ kind: 'join', ids: [idOf('B')], into: idOf('A'), keep: true })).toEqual({ ok: false, reason: 'A is counted in D.' })
    expect(library.apply({ kind: 'unkeep', aoi: 'D', part: 'A' }).ok).toBe(true)
    expect(entry(metaOf(engine).aois, 'D')?.keeps).toEqual(['B'])
    expect(library.apply({ kind: 'unkeep', aoi: 'D', part: 'B' }).ok).toBe(true)
    expect(entry(metaOf(engine).aois, 'D')).not.toHaveProperty('keeps')
  })

  it('refuses a plain join that would take an AOI out of the one that counts it', () => {
    const { engine, library } = setup()
    const idOf = (name: string) => library.items().find(a => a.name === name)?.id ?? -1
    expect(library.apply({ kind: 'join', ids: [idOf('A'), idOf('B')], into: 'C', keep: true }).ok).toBe(true)
    // D is not in C: joining A into D would change what C counts.
    expect(library.preview({ kind: 'join', ids: [idOf('A')], into: idOf('D'), keep: false })).toEqual({ ok: false, reason: 'A is counted in C.' })
    expect(entry(metaOf(engine).aois, 'C')?.keeps).toEqual(['A', 'B'])
    // The other way: joining D into A would add D's fixations to C.
    expect(library.preview({ kind: 'join', ids: [idOf('D')], into: idOf('A'), keep: false })).toEqual({ ok: false, reason: 'A is counted in C.' })
    // B is in C too: C counts the same fixations after the join.
    expect(library.apply({ kind: 'join', ids: [idOf('A')], into: idOf('B'), keep: false }).ok).toBe(true)
    expect(entry(metaOf(engine).aois, 'C')?.keeps).toEqual(['B'])
  })
})

describe('the kit', () => {
  it('offers the switch only where the data keeps parts: AOIs', () => {
    const { engine, bus, library } = setup()
    const others = [new ParticipantLibraryData(engine, bus), new StimulusLibraryData(engine, bus), new EventLibraryData(engine, bus), new EyeMovementLibraryData(engine, bus)]
    expect(others.map(d => d.keepsParts)).toEqual([false, false, false, false])
    expect(library.keepsParts).toBe(true)
  })

  it('Join with the switch on lands on the new AOI, the parts stay, and one Undo takes it back', () => {
    const { library } = setup()
    const ui = new AoiLibraryUi(library, null, { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null })
    const idOf = (name: string) => ui.items.find(a => a.name === name)?.id ?? -1
    const names = () => ui.items.map(a => a.name)
    expect(ui.run({ kind: 'join', ids: [idOf('A'), idOf('B')], into: 'All logos', keep: true }).ok).toBe(true)
    expect(names()).toEqual(['All logos', 'A', 'B', 'D'])
    expect(ui.shownId).toBe(idOf('All logos'))
    expect(ui.items.find(a => a.name === 'All logos')?.keeps).toEqual(['A', 'B'])
    ui.history.undo()
    expect(names()).toEqual(['A', 'B', 'D'])
  })
})

describe('the file', () => {
  it('keeps the kept AOIs through save and open', async () => {
    const { engine, library } = setup()
    const ids = ['A', 'B'].map(name => library.items().find(a => a.name === name)?.id ?? -1)
    expect(library.apply({ kind: 'join', ids, into: 'All', keep: true }).ok).toBe(true)
    const data: DataType = { ...dataset(), aois: metaOf(engine).aois }
    const opened = await saveAndOpen(data)
    expect(entry(opened.data.aois, 'All')?.keeps).toEqual(['A', 'B'])
  })

  it('drops unknown, repeated and own positions, and refuses nesting or a value that is not a list', async () => {
    const data = dataset()
    const edited = (keeps: Record<string, unknown>) =>
      editedWorkspaceFile(data, ({ aois }) => {
        const catalog = aois.catalog
        if (!Array.isArray(catalog)) throw new Error('no catalog')
        for (const value of catalog) if (value.name in keeps) value.keeps = keeps[value.name]
      })
    // Kept AOIs are catalog positions: A 0, B 1, D 2.
    const cleaned = await openWorkspace(await edited({ A: [1, 'b', 1, 0, 9] }))
    expect(entry(cleaned.data.aois, 'A')?.keeps).toEqual(['B'])
    const empty = await openWorkspace(await edited({ A: [9] }))
    expect(entry(empty.data.aois, 'A')).not.toHaveProperty('keeps')
    await expect(openWorkspace(await edited({ A: [1], D: [0] }))).rejects.toThrow(/counted in D/)
    await expect(openWorkspace(await edited({ A: 'B' }))).rejects.toThrow(/not a list/)
  })
})

describe('the counts', () => {
  // Overlapping outline AOIs A and B on one picture; C keeps both. P0's
  // first fixation (0 to 100 ms, at 5, 5) is inside both, its second (100
  // to 200 ms, at 80, 80) in neither.
  const picture = mediaTable([{ stimulus: 0, width: 100, height: 100 }])
  const box = (x: number, y: number, width: number, height: number): Track =>
    stillTrack(boxShape(x + width / 2, y + height / 2, width, height))

  function outlined(parts: { A: Track[]; B: Track[] }, media: MediaTable, rows: number[][], points: number[][]): DataType {
    return makeDataType([], {
      stimuli: tableOfRows([['S0']]),
      participants: tableOfRows([['P0']]),
      ...aoisFromRows([[]], [], evidenceOf([[rows]], [[points]]), {
        catalog: [
          { name: 'A', color: '#ff0000', countBy: 'outline' },
          { name: 'B', color: '#0000ff', countBy: 'outline' },
        ],
        outlines: { 0: parts },
      }),
      events: EventStore.empty(),
      media,
    })
  }

  const overlapping = () => outlined({ A: [box(0, 0, 50, 50)], B: [box(0, 0, 30, 30)] }, picture, [[0, 100, 0], [100, 200, 0]], [[5, 5], [80, 80]])

  /** C keeping A and B, as one command. */
  const keepBoth = (bus: WorkspaceCommandBus) =>
    bus.apply({ type: 'aoi.put', put: [{ name: 'C', color: '#123456', countBy: 'given', keeps: ['A', 'B'] }], remove: [], source: 'test' })

  /** Per fixation of P0: AOI name to hit time (ms), from the hit index. */
  function hitTimes(engine: DataEngine): Map<string, number>[] {
    const { cells, hits } = engine
    const catalog = metaOf(engine).aois.list
    if (!cells || !hits) return []
    const rowHits = new RowHits()
    const block = hits.block(0, 0)
    const r0 = cells.rowStart(0, 0)
    const out: Map<string, number>[] = []
    for (let row = r0; row < cells.rowEnd(0, 0); row++) {
      rowHits.resolve(block, row - r0, hits.remap(0), cells.startMs[row], cells.endMs[row], cells.startMs[row], cells.endMs[row])
      const own = new Map<string, number>()
      for (let k = 0; k < rowHits.count; k++) own.set(catalog[rowHits.slots[k]].name, rowHits.ms[k])
      out.push(own)
    }
    return out
  }

  /** A metric per AOI on the stimulus, by name, plus No AOI. */
  function perAoi(engine: DataEngine, metric: string): Record<string, number> {
    const result = query(testInstance(metric, { kind: 'identity-aoi-vector' }), { engine, stimulusId: 0, participantId: 0, spans: wholeRecording() })
    if (result.shape !== 'aoi-vector') throw new Error(`unexpected shape ${result.shape}`)
    const names = getAois(engine, 0).map(aoi => aoi.name)
    const out: Record<string, number> = { 'No AOI': result.values[names.length] }
    names.forEach((name, i) => (out[name] = result.values[i]))
    return out
  }

  /** The library's fixations per AOI over every stimulus. */
  function libraryFixations(library: AoiLibraryData): Record<string, number> {
    return Object.fromEntries([...library.numbers(null).aois].map(([name, n]) => [name, n.fixations]))
  }

  it('a fixation on two overlapping parts counts once in the category, its dwell not doubled', () => {
    const { engine, bus, library } = setup(overlapping())
    const countsBefore = perAoi(engine, 'fixationCount')
    const timeBefore = perAoi(engine, 'absoluteTime')
    const libraryBefore = libraryFixations(library)
    expect(keepBoth(bus)).toBe(true)
    // The category is on the stimulus although it has no rows or outlines of its own.
    expect(getAois(engine, 0).map(aoi => aoi.name)).toEqual(['A', 'B', 'C'])
    expect(hitTimes(engine)).toEqual([new Map([['A', 100], ['B', 100], ['C', 100]]), new Map()])
    const counts = perAoi(engine, 'fixationCount')
    const time = perAoi(engine, 'absoluteTime')
    expect(counts.C).toBe(1)
    expect(time.C).toBe(100)
    // The parts and No AOI count as before.
    for (const name of ['A', 'B', 'No AOI']) {
      expect(counts[name]).toBe(countsBefore[name])
      expect(time[name]).toBe(timeBefore[name])
    }
    const libraryAfter = libraryFixations(library)
    expect(libraryAfter.C).toBe(1)
    expect(libraryAfter.A).toBe(libraryBefore.A)
    expect(libraryAfter.B).toBe(libraryBefore.B)
  })

  it('on a video, the category counts the union of its parts\' overlapping intervals once', () => {
    // A square 100 px wide moving right 1 px per ms, frames every 10 ms; at
    // frame i, A covers x [10 i, 10 i + 100) and B covers x [10 i - 70, 10 i + 30).
    // The fixation (frames 20 to 29, at x 230) is in A for frames 20 to 23
    // and in B for frames 21 to 29: 40 and 90 ms, together the whole 100.
    // Keys are on the cell clock: the first sits where the video starts, at 1 s.
    const video = mediaTable([{ stimulus: 0, kind: 'video', width: 2000, height: 100, startUs: 1_000_000, frameUs: 10000, frameSource: 'measured' }])
    const square = (cx: number) => boxShape(cx, 50, 100, 100)
    const moving = (cx: number) => trackOf([key(1e6, square(cx)), key(2e6, square(cx + 1000))])
    const { engine, bus } = setup(outlined({ A: [moving(50)], B: [moving(-20)] }, video, [[1200, 1300, 0]], [[230, 50]]))
    expect(hitTimes(engine)).toEqual([new Map([['A', 40], ['B', 90]])])
    expect(keepBoth(bus)).toBe(true)
    expect(hitTimes(engine)).toEqual([new Map([['A', 40], ['B', 90], ['C', 100]])])
    expect(perAoi(engine, 'absoluteTime')).toMatchObject({ A: 40, B: 90, C: 100, 'No AOI': 0 })
  })

  it('with no kept AOIs every item counts in one AOI at most; a kept one also counts in its category', () => {
    const { engine, bus } = setup()
    const runs = () => {
      const { start } = engine.hits?.remap(0) ?? { start: Uint32Array.of(0) }
      return Array.from({ length: start.length - 1 }, (_, i) => start[i + 1] - start[i])
    }
    expect(runs().every(n => n <= 1)).toBe(true)
    expect(runs().some(n => n === 1)).toBe(true)
    const before = runs()
    expect(bus.apply({ type: 'aoi.put', put: [{ name: 'C', color: '#123456', countBy: 'given', keeps: ['A'] }], remove: [], source: 'test' })).toBe(true)
    // Only the items in A gain a slot: C.
    const catalog = metaOf(engine).aois.list
    const remap = engine.hits?.remap(0)
    const a = catalog.findIndex(e => e.name === 'A')
    const c = catalog.findIndex(e => e.name === 'C')
    runs().forEach((n, i) => {
      if (!remap) return
      const own = remap.slots[remap.start[i]]
      expect(n).toBe(before[i] + (before[i] === 1 && own === a ? 1 : 0))
      if (n === 2) expect(remap.slots[remap.start[i] + 1]).toBe(c)
    })
  })
})
