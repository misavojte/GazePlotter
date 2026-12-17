import { windowRows } from './helpers/results'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { EventStore } from '$lib/data/events/store'
import { RowHits } from '$lib/data/hits/rowHits'
import { query, queryGroup, queryPooledIndividuals } from '$lib/metrics'
import { extractFixationSequence } from '$lib/metrics/core/fixations'
import { changeOf, keyShape, setShapeAt, stillTrack, trackOf } from '$lib/data/aois/outlines'
import type { Track } from '$lib/data/hits/types'
import { joinIntents, planAoi, type AoiIntent } from '$lib/data/aois/plan'
import { reachOf } from '$lib/data/aois/reach'
import { writeAoiFile } from '$lib/data/aois/aoiFile'
import { AoiTable, PART_DRAWN, type AoiCountBy } from '$lib/data/aois/table'
import { packRows, pairOutlines, sortedRows } from '$lib/data/aois/tracks'
import { runMigrations } from '$lib/data/ingest/workspace/migrations'
import { processAndValidateData } from '$lib/data/ingest/workspace/validator'
import type { DataType, OutlineShape, RawIngestPayload } from '$lib/data/types'
import { planMediaChanges, type ReadMediaFile } from '$lib/data/media/mediaChange'
import { stimulusMedium } from '$lib/data/engine'
import { SHARED } from '$lib/data/media/table'
import { NONE } from '$lib/data/parts/table'
import { blankScreens, mediaTable } from './helpers/media'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows } from './helpers/aoiTable'
import { evidenceOf, nestedOf } from './helpers/evidenceFixtures'
import { testInstance } from './helpers/testEngine'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { box as boxShape, key, plain } from './helpers/outlines'
import { sharedRanges, wholeRecording } from '../src/lib/data/engine/timeRange'

// AOI hits from outlines, per AOI: an AOI counted by its outline counts from
// it on every stimulus (none where it has no outline), one counted by the
// export's hits keeps them whatever is drawn. Outlines are tracks in medium
// pixels, each of a drawn part (the name it was drawn under); `track.put`
// edits them, one undo step each. A fixation is in an AOI when its hit
// interval there is not empty; dwell is that interval.

type Plain = ReturnType<typeof plain>

/** The outlines of a table as plain values, per stimulus and the name of the AOI each counts for there; null for none. */
function outlinesByAoi(aois: AoiTable): Record<number, Record<string, Plain[]>> | null {
  if (aois.tracks.length === 0) return null
  const out: Record<number, Record<string, Plain[]>> = {}
  for (const { medium, part, outline } of aois.tracks) {
    const id = aois.parts.itemOf(medium, part)
    const name = aois.parts.isItem(id) ? aois.parts.itemName[id] : ''
    const own = (out[medium] ??= {})
    own[name] = [...(own[name] ?? []), plain(outline)]
  }
  return out
}

/** A still box from its top-left corner, in medium pixels. */
const box = (x: number, y: number, width: number, height: number): Track =>
  stillTrack(boxShape(x + width / 2, y + height / 2, width, height))

// Two stimuli whose fixations carry gaze points, at (5, 5) and (80, 80). S0
// has AOIs 'A' and 'B', and the export says both fixations hit 'A'. S1 has
// AOI 'D', and the export holds no hits there at all.
function datasetWithGaze(): DataType {
  const evidence = evidenceOf(
    [[[[0, 100, 0, 0], [100, 200, 0, 0]]], [[[0, 100, 0], [100, 200, 0]]]],
    [[[[5, 5], [80, 80]]], [[[5, 5], [80, 80]]]]
  )
  return makeDataType([], {
    stimuli: tableOfRows([['S0', 'S0'], ['S1', 'S1']]),
    participants: tableOfRows([['P0', 'P0']]),
    ...aoisFromRows([[['A', 'A', '#ff0000'], ['B', 'B', '#0000ff']], [['D', 'D', '#ff00ff']]], [], evidence),
    events: EventStore.empty(),
    media: blankScreens(2),
  })
}

function setup(dataset: DataType = datasetWithGaze()) {
  const engine = new DataEngine()
  engine.loadDataset(dataset)
  const bus = new WorkspaceCommandBus({
    engine,
    errorService: { report: vi.fn() },
    grid: createMockGridStore([]),
    toastState: { addSuccess: vi.fn(), remove: vi.fn() },
  })
  /** Sets where an AOI's hits come from, as one command. */
  const countBy = (name: string, by: AoiCountBy) => {
    const entry = engine.metadata?.aois.list.find(e => e.name === name)
    if (!entry) throw new Error(`no AOI ${name}`)
    return bus.apply({ type: 'aoi.put', put: [{ ...entry, countBy: by }], remove: [], source: 'test' })
  }
  /** The outlines of the AOI's drawn part named like it, on one stimulus (the part made when it has none). */
  const put = (stimulus: number, aoi: string, outlines: Track[]) => {
    const table = engine.metadata?.aois
    const id = table?.parts.itemNamed(aoi)
    const part = table && id !== undefined ? table.parts.partsOf(id).find(p => table.parts.partKind[p] === PART_DRAWN && table.parts.partName[p] === aoi) : undefined
    return bus.apply({ type: 'track.put', tracks: [{ medium: stimulus, part: part ?? { drawn: aoi, aoi }, outlines }], source: 'test' })
  }
  /** The stored outlines, by the AOI they count for, as plain data. */
  const stored = () => JSON.parse(JSON.stringify(engine.metadata ? outlinesByAoi(engine.metadata.aois) : null))
  return { engine, bus, countBy, put, stored }
}

/** Per row of stimulus `s`, participant 0: catalog name to hit time (ms), from the hit index. */
function hitTimes(engine: DataEngine, s: number): Map<string, number>[] {
  const { cells, hits, metadata } = engine
  if (!cells || !hits || !metadata) return []
  const catalog = metadata.aois.list
  const remap = hits.remap(s)
  const block = hits.block(s, 0)
  const rowHits = new RowHits()
  const r0 = cells.rowStart(s, 0)
  const out: Map<string, number>[] = []
  for (let row = r0; row < cells.rowEnd(s, 0); row++) {
    const t0 = cells.startMs[row]
    const t1 = cells.endMs[row]
    rowHits.resolve(block, row - r0, remap, t0, t1, t0, t1)
    const own = new Map<string, number>()
    for (let k = 0; k < rowHits.count; k++) own.set(catalog[rowHits.slots[k]].name, rowHits.ms[k])
    out.push(own)
  }
  return out
}

/** The AOIs (names) each segment of stimulus `s`, participant 0, counts in. */
function named(engine: DataEngine, s: number): string[][] {
  return hitTimes(engine, s).map(own => [...own.keys()].sort())
}

/** Per stimulus, the evidence rows counted in `name`. */
function members(engine: DataEngine, name: string): Map<number, Set<number>> {
  const cells = engine.cells
  const out = new Map<number, Set<number>>()
  if (!cells) return out
  for (let s = 0; s < 2; s++) {
    const r0 = cells.rowStart(s, 0)
    const own = new Set<number>()
    named(engine, s).forEach((list, k) => list.includes(name) && own.add(r0 + k))
    out.set(s, own)
  }
  return out
}

/** The change between two memberships, as a preview reports it. */
function difference(before: Map<number, Set<number>>, after: Map<number, Set<number>>) {
  const out = new Map<number, { gained: number[]; lost: number[] }>()
  for (const [s, now] of after) {
    const was = before.get(s) ?? new Set<number>()
    const gained = [...now].filter(i => !was.has(i)).sort((a, b) => a - b)
    const lost = [...was].filter(i => !now.has(i)).sort((a, b) => a - b)
    if (gained.length > 0 || lost.length > 0) out.set(s, { gained, lost })
  }
  return out
}

/** A membership change over every stimulus, as one list each. */
const flat = (change: Map<number, { gained: number[]; lost: number[] }>) => ({
  gained: [...change.values()].flatMap(c => c.gained).sort((a, b) => a - b),
  lost: [...change.values()].flatMap(c => c.lost).sort((a, b) => a - b),
})

/** What planning `intents` says `aoi` gains and loses, and the stimuli it reaches. */
function previewOf(engine: DataEngine, intents: AoiIntent[], aoi: string) {
  const { cells, hits, evidence, metadata } = engine
  if (!cells || !hits || !evidence || !metadata) throw new Error('no data')
  const reach = reachOf({ cells, hits, evidence, media: metadata.media }, metadata, planAoi(metadata, intents))
  const own = reach.aois.get(aoi)
  return { gained: [...(own?.gained ?? [])], lost: [...(own?.lost ?? [])], stimuli: reach.stimuli }
}

/** A counting switch as an intent. */
function switchTo(engine: DataEngine, name: string, countBy: AoiCountBy): AoiIntent {
  const entry = engine.metadata?.aois.list.find(e => e.name === name)
  if (!entry) throw new Error(`no AOI ${name}`)
  return { type: 'aoi.put', put: [{ ...entry, countBy }], remove: [] }
}

describe('hits from outlines', () => {
  it("countBy 'given' ignores outlines and 'outline' uses them", () => {
    const { engine, countBy, put } = setup()
    put(0, 'B', [box(70, 70, 20, 20)])
    expect(named(engine, 0)).toEqual([['A'], ['A']])
    countBy('B', 'outline')
    expect(named(engine, 0)).toEqual([['A'], ['A', 'B']])
    // A around (5, 5) only: the second fixation leaves A.
    put(0, 'A', [box(0, 0, 10, 10)])
    countBy('A', 'outline')
    expect(named(engine, 0)).toEqual([['A'], ['B']])
    countBy('A', 'given')
    expect(named(engine, 0)).toEqual([['A'], ['A', 'B']])
  })

  it('edges are half-open: the right and bottom edges are outside', () => {
    const { engine, countBy, put } = setup()
    countBy('D', 'outline')
    put(1, 'D', [box(5, 5, 75, 75)])
    expect(named(engine, 1)).toEqual([['D'], []])
    put(1, 'D', [box(0, 0, 80.5, 80.5)])
    expect(named(engine, 1)).toEqual([['D'], ['D']])
  })

  it('an AOI counted by its outline hits nothing where it has none', () => {
    const { engine, countBy, put, stored } = setup()
    put(0, 'A', [box(0, 0, 10, 10)])
    countBy('A', 'outline')
    expect(named(engine, 0)).toEqual([['A'], []])
    put(0, 'A', [])
    expect(stored()).toBeNull()
    expect(named(engine, 0)).toEqual([[], []])
  })

  it('a drawn AOI is a drawn part named like it, its outline a track of that part; undo takes both away', () => {
    const { engine, bus } = setup()
    const slots = () => Array.from(engine.hits?.slotsOn(0) ?? []).map(slot => engine.metadata?.aois.list[slot].name)
    bus.apply({
      type: 'applyAxisEdits',
      axis: 'aoi',
      steps: [
        { type: 'aoi.put', put: [{ name: 'C', color: '#00ff00', countBy: 'outline' }], remove: [], source: 'test' },
        { type: 'track.put', tracks: [{ medium: 0, part: { drawn: 'C', aoi: 'C' }, outlines: [box(70, 70, 20, 20)] }], source: 'test' },
      ],
      source: 'test',
    })
    expect(slots()).toEqual(['A', 'B', 'C'])
    // File parts A, B, D, then the drawn part C: the block's item is its part id.
    expect(engine.metadata?.aois.parts.partName).toEqual(['A', 'B', 'D', 'C'])
    expect(engine.metadata?.aois.tracks.map(row => row.part)).toEqual([3])
    expect(named(engine, 0)).toEqual([['A'], ['A', 'C']])
    bus.undo()
    expect(engine.metadata?.aois.list.map(e => e.name)).toEqual(['A', 'B', 'D'])
    expect(engine.metadata?.aois.parts.isPart(3)).toBe(false)
    expect(slots()).toEqual(['A', 'B'])
    expect(named(engine, 0)).toEqual([['A'], ['A']])
  })

  it('the AOIs on a stimulus follow an outline drawn there for an AOI already drawn elsewhere', () => {
    const { engine, countBy, put } = setup()
    const slots = () => Array.from(engine.hits?.slotsOn(1) ?? []).map(slot => engine.metadata?.aois.list[slot].name)
    countBy('D', 'outline')
    put(1, 'D', [box(0, 0, 50, 50)])
    countBy('A', 'outline')
    put(0, 'A', [box(0, 0, 10, 10)])
    expect(slots()).toEqual(['D'])
    // A's remap on S1 stays the same: only its outlines there change.
    put(1, 'A', [box(60, 60, 30, 30)])
    expect(slots()).toEqual(['A', 'D'])
    put(1, 'A', [])
    expect(slots()).toEqual(['D'])
  })

  it('saves the export segments with the outlines, so a reload counts the same', () => {
    const { engine, countBy, put } = setup()
    put(1, 'D', [box(0, 0, 10, 10)])
    countBy('D', 'outline')
    const saved = engine.toDataType()
    if (!saved) throw new Error('no data')
    expect(nestedOf(saved.evidence, saved.stimuli, saved.participants)[1][0].map(s => s.slice(3))).toEqual([[], []])
    const reloaded = new DataEngine()
    reloaded.loadDataset(saved)
    expect(named(reloaded, 1)).toEqual([['D'], []])
  })
})

describe('gaze to medium', () => {
  // A 400 x 200 px picture over gaze x 100..300, y 50..150: medium = (gaze - (100, 50)) * 2.
  const placed = mediaTable([{ stimulus: 0, name: 'scene.png', width: 400, height: 200, region: { x: 100, y: 50, width: 200, height: 100 } }])

  it('maps gaze through an offset and scaled region; outside the picture counts nowhere', () => {
    const evidence = evidenceOf([[[[0, 100, 0], [100, 200, 0], [200, 300, 0]]]], [[[[150, 75], [105, 55], [90, 75]]]])
    const dataset = makeDataType([], {
      stimuli: tableOfRows([['S0', 'S0']]),
      participants: tableOfRows([['P0', 'P0']]),
      ...aoisFromRows([[]], [], evidence, { catalog: [{ name: 'Cup', color: '#ff0000', countBy: 'outline' }] }),
      events: EventStore.empty(),
      media: placed,
    })
    const { engine, put } = setup(dataset)
    // Gaze (150, 75) is medium (100, 50); gaze (105, 55) is medium (10, 10).
    put(0, 'Cup', [box(95, 45, 10, 10)])
    expect(named(engine, 0)).toEqual([['Cup'], [], []])
    // In gaze units the box would hold the second fixation, not the first.
    put(0, 'Cup', [box(0, 0, 20, 20)])
    expect(named(engine, 0)).toEqual([[], ['Cup'], []])
    // Gaze x 90 is medium x -20: left of the picture, even under a box reaching there.
    put(0, 'Cup', [box(-100, 0, 400, 200)])
    expect(named(engine, 0)).toEqual([['Cup'], ['Cup'], []])
  })

  it('a picture whose place nobody knows leaves the hits of its outlines missing, never zero, and nothing outside', () => {
    const evidence = evidenceOf([[[[0, 100, 0], [100, 200, 0]]]], [[[[150, 75], [105, 55]]]])
    const { engine, put } = setup(
      makeDataType([], {
        stimuli: tableOfRows([['S0', 'S0']]),
        participants: tableOfRows([['P0', 'P0']]),
        ...aoisFromRows([[]], [], evidence, { catalog: [{ name: 'Cup', color: '#ff0000', countBy: 'outline' }] }),
        events: EventStore.empty(),
        media: placed,
      })
    )
    put(0, 'Cup', [box(95, 45, 10, 10)])
    const read = (baseId: string) => {
      const r = query(testInstance(baseId, { kind: 'identity-aoi-vector' }), { engine, stimulusId: 0, participantId: 0, spans: wholeRecording() })
      return r.shape === 'aoi-vector' ? r.values : null
    }
    const fixated = () => {
      const r = query(testInstance('fixatedAoiCount', { kind: 'identity-scalar' }), { engine, stimulusId: 0, participantId: 0, spans: wholeRecording() })
      return r.shape === 'scalar' ? r.value : null
    }
    expect(fixated()).toBe(1)
    // Cup, No AOI, Outside, every fixation.
    expect(read('fixationCount')).toEqual([1, 1, 0, 2])
    engine.applyMedia({ mappings: [{ id: engine.metadata?.media.mappingAt(0, SHARED) ?? 0, row: { stimulus: 0, recording: SHARED, x: Number.NaN, y: Number.NaN, width: Number.NaN, height: Number.NaN, fit: 'unknown' } }] })
    expect(read('fixationCount')).toEqual([Number.NaN, Number.NaN, Number.NaN, 2])
    expect(read('absoluteTime')).toEqual([Number.NaN, Number.NaN, Number.NaN, 200])
    expect(read('relativeTime')).toEqual([Number.NaN, Number.NaN, Number.NaN, 100])
    // Visits and the number of AOIs fixated are made of the AOIs hit, all of them together too.
    for (const id of ['visitCount', 'visitDuration']) expect(read(id)).toEqual([Number.NaN, Number.NaN, Number.NaN, Number.NaN])
    expect(fixated()).toBeNaN()
    expect(extractFixationSequence(engine, 0, 0, { noAoi: 'keep', spans: wholeRecording() }).seq).toEqual([])
    // Nor do the single values a distribution draws, or a scanpath made of AOIs.
    const dots = (id: string) => queryPooledIndividuals(testInstance(id, { kind: 'identity-aoi-vector' }), [{ engine, stimulusId: 0, participantId: 0, spans: wholeRecording() }], ['P0'], [0, 1, 2, 3]).values.map(v => Array.from(v))
    expect(dots('fixationDuration')).toEqual([[], [], [], [100, 100]])
    expect(dots('visitDuration')).toEqual([[], [], [], []])
    const pair = queryGroup(testInstance('scanpathLevenshteinSimilarity', { kind: 'identity-participant-pair-matrix' }), { engine, stimulusId: 0, ranges: sharedRanges([0]), range: {} })
    expect(pair.shape === 'participant-pair-matrix' && pair.matrix).toEqual([Number.NaN])
  })
})

describe('a screen video', () => {
  // A square 100 px wide moving right 1 px per ms; frames every 10 ms, and
  // the video starts 1000 ms into the recording. At frame i it covers
  // x [10 i, 10 i + 100). Keys and spans are on the cell clock: the first
  // key sits where the video starts, and it is hidden from 1400 to 1600 ms.
  const space = () => mediaTable([{ stimulus: 0, kind: 'video', name: 'screen.mp4', width: 2000, height: 100, startUs: 1_000_000, frameUs: 10000, lengthUs: 2e6 }])
  /** The same video read again, of `lengthUs`. */
  const reread = (lengthUs: number): ReadMediaFile => ({
    file: { name: 'screen.mp4', mime: 'video/mp4', lengthUs, frames: null },
    kind: 'video',
    width: 2000,
    height: 100,
    blob: new Blob(['v']),
    timing: { frameUs: 10000, frameSource: 'measured', lengthUs, frames: null },
  })
  const square = (cx: number) => boxShape(cx, 50, 100, 100)
  const track = trackOf([key(1e6, square(50)), key(2e6, square(1050))], [1_400_000, 1_600_000])

  function dataset(parts: Track[]): DataType {
    const evidence = evidenceOf(
      [
        [
          [
            [1000, 1100, 0], // frames 0-9 at x 95: inside throughout
            [1200, 1300, 0], // frames 20-29 at x 230: inside for 40 ms of 100
            [1300, 1400, 0], // frames 30-39 at x 375: inside for 80 ms of 100
            [1450, 1550, 0], // frames 45-54 at x 545: inside, but hidden
            [1650, 1750, 0], // frames 65-74 at x 745: inside, shown again
          ],
        ],
      ],
      [[[[95, 50], [230, 50], [375, 50], [545, 50], [745, 50]]]]
    )
    return makeDataType([], {
      stimuli: tableOfRows([['Screen', 'Screen']]),
      participants: tableOfRows([['P0', 'P0']]),
      ...aoisFromRows([[]], [], evidence, { catalog: [{ name: 'Square', color: '#ff0000', countBy: 'outline' }], outlines: { 0: { Square: parts } } }),
      events: EventStore.empty(),
      media: space(),
    })
  }

  it('counts a fixation by the time the outline covers it, none where a span hides it', () => {
    const { engine } = setup(dataset([track]))
    // Every fixation the moving square covers for any time is in it; the hidden one is not.
    expect(named(engine, 0)).toEqual([['Square'], ['Square'], ['Square'], [], ['Square']])
    // Dwell is the covered interval: 40 ms of the second fixation, 80 ms of the third.
    expect(hitTimes(engine, 0).map(own => own.get('Square') ?? 0)).toEqual([100, 40, 80, 0, 100])
    const block = engine.hits?.block(0, 0)
    // The partial intervals stay available.
    expect(block && block.entryT0.some(t => !Number.isNaN(t))).toBe(true)
  })

  it('sums dwell on a moving outline by interval, and the rest of each fixation counts as No AOI', () => {
    const { engine } = setup(dataset([track]))
    const result = query(testInstance('absoluteTime', { kind: 'identity-aoi-vector' }), {
      engine,
      stimulusId: 0,
      participantId: 0,
      spans: wholeRecording(),
    })
    if (result.shape !== 'aoi-vector') throw new Error(`unexpected shape ${result.shape}`)
    // Slots: Square, No AOI, Outside, any fixation. The video is on screen
    // for every fixation, so none is Outside.
    expect(result.values).toEqual([320, 180, 0, 500])
  })

  it('a sliding window over a moving outline counts each window as its own scope does', () => {
    const { engine } = setup(dataset([track]))
    const scopeOf = (spans: Float64Array) => ({ engine, stimulusId: 0, participantId: 0, spans })
    // 60 ms windows on a 20 ms step: most cut a fixation, and its partial hit, at both ends.
    for (const baseId of ['absoluteTime', 'relativeTime', 'fixationCount', 'visitCount', 'visitDuration']) {
      const windowed = query(
        testInstance(baseId, { kind: 'windowed', window: { windowSize: 60, stepSize: 20 }, inner: { kind: 'identity-aoi-vector' } }),
        scopeOf(Float64Array.of(1000, 1800))
      )
      if (windowed.shape !== 'aoi-vector-timeseries') throw new Error(`unexpected shape ${windowed.shape}`)
      const rows = windowRows(windowed)
      expect(rows.length).toBeGreaterThan(30)
      windowed.timeline.forEach((start, w) => {
        const own = query(testInstance(baseId, { kind: 'identity-aoi-vector' }), scopeOf(Float64Array.of(start, start + 60)))
        if (own.shape !== 'aoi-vector') throw new Error(`unexpected shape ${own.shape}`)
        expect(rows[w], `${baseId} window ${start}`).toEqual([...own.values])
      })
    }
  })

  it('a still part on a video holds over every frame', () => {
    const { engine } = setup(dataset([stillTrack(square(50))]))
    expect(named(engine, 0)).toEqual([['Square'], [], [], [], []])
  })

  it('a measured frame duration recounts on its grid', () => {
    const { engine } = setup(dataset([track]))
    // One frame of a second: the square is at frame 0 for the whole first second.
    expect(engine.setMeasuredTiming(0, { frameUs: 1e6, frameSource: 'measured', lengthUs: 2e6, frames: null })).toBe(true)
    expect(named(engine, 0)).toEqual([['Square'], [], [], [], []])
    // A measured frame time stays: a later reading changes nothing.
    expect(engine.setMeasuredTiming(0, { frameUs: 1e5, frameSource: 'measured', lengthUs: 2e6, frames: null })).toBe(false)
  })

  it('removing, restoring and replacing the video leaves every hit list identical', () => {
    const { engine, bus } = setup(dataset([track]))
    const before = hitTimes(engine, 0)
    const medium = stimulusMedium(engine, 0)
    const apply = (file: ReadMediaFile | null) => {
      const meta = engine.metadata
      const cells = engine.cells
      if (!meta || !cells) throw new Error('no data')
      const [command] = planMediaChanges(meta, cells, [{ stimulus: 0, participant: null, file }], 'test')
      if (command) bus.apply(command)
    }
    // Removed, the medium stays: its space, start and frame time.
    apply(null)
    expect(stimulusMedium(engine, 0)).toMatchObject({ medium: medium?.medium, file: NONE, width: 2000, height: 100, startUs: 1_000_000, frameUs: 10000 })
    expect(hitTimes(engine, 0)).toEqual(before)
    bus.undo()
    expect(stimulusMedium(engine, 0)).toEqual(medium)
    // A file as long takes its place; the frame time stays while outlines follow it.
    apply(reread(2e6))
    expect(stimulusMedium(engine, 0)).toMatchObject({ medium: medium?.medium, name: 'screen.mp4', frameUs: 10000, startUs: 1_000_000 })
    expect(hitTimes(engine, 0)).toEqual(before)
  })

  it('a replacement of another length moves no key and changes no hit', () => {
    const { engine, bus } = setup(dataset([track]))
    const before = hitTimes(engine, 0)
    const meta = engine.metadata
    const cells = engine.cells
    if (!meta || !cells) throw new Error('no data')
    const [command] = planMediaChanges(meta, cells, [{ stimulus: 0, participant: null, file: reread(5e6) }], 'test')
    if (command) bus.apply(command)
    expect(stimulusMedium(engine, 0)).toMatchObject({ lengthUs: 5e6, startUs: 1_000_000 })
    expect(engine.metadata?.aois.tracks.map(row => [...row.outline.keyTimeUs])).toEqual([[1e6, 2e6]])
    expect(hitTimes(engine, 0)).toEqual(before)
  })
})

describe('track.put', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('round-trips undo and redo; the reverse is the patch of the part on that stimulus', () => {
    const { bus, put, stored } = setup()
    put(1, 'D', [box(0, 0, 10, 10)])
    const first = stored()
    put(1, 'D', [box(0, 0, 10, 10), box(70, 70, 20, 20)])
    const second = stored()
    expect(second[1].D).toHaveLength(2)
    bus.undo()
    expect(stored()).toEqual(first)
    bus.undo()
    expect(stored()).toBeNull()
    bus.redo()
    expect(stored()).toEqual(first)
    bus.redo()
    expect(stored()).toEqual(second)
  })

  it('refuses an AOI the study does not have, and a part that breaks the rules', () => {
    const { put, stored } = setup()
    expect(put(0, 'Nope', [box(0, 0, 1, 1)])).toBe(false)
    const broken = box(0, 0, 1, 1)
    expect(put(0, 'A', [{ ...broken, hidden: Float64Array.of(5, 1) }])).toBe(false)
    expect(stored()).toBeNull()
  })

  it('track.edit changes one outline by key; its reverse holds only the key it touched', () => {
    vi.useFakeTimers()
    const { bus, engine, put, stored } = setup()
    const sq = (cx: number) => boxShape(cx, 5, 10, 10)
    put(1, 'D', [trackOf([key(0, sq(5)), key(100000, sq(15)), key(200000, sq(25))])])
    const before = stored()
    const meta = engine.metadata
    if (!meta) throw new Error('no data')
    const part = meta.aois.parts.partNamed(PART_DRAWN, 'D')
    const outline = pairOutlines(meta.aois.tracks, 1, part)[0]
    vi.advanceTimersByTime(1500)
    expect(bus.apply({ type: 'track.edit', edits: [{ medium: 1, part, index: 0, change: setShapeAt(outline, 100000, sq(18)) }], source: 'test' })).toBe(true)
    expect(stored()[1].D[0].keys.map((k: { shape: unknown }) => k.shape)).toEqual([sq(5), sq(18), sq(25)])
    const reverse = bus.history.undoStack.at(-1)?.commands[0].reverse
    if (reverse?.type !== 'aoi.restore') throw new Error('expected an aoi.restore reverse')
    expect(reverse.edit.tracks).toBeUndefined()
    expect(reverse.edit.changes).toHaveLength(1)
    const back = reverse.edit.changes?.[0].change ?? []
    expect(back).toHaveLength(1)
    expect(back.flatMap(step => ('keys' in step ? step.keys.put.map(k => [k.timeUs, k.shape]) : []))).toEqual([[100000, sq(15)]])
    // A second edit of the same key within 1 s is a step of its own.
    vi.advanceTimersByTime(300)
    const once = stored()
    const edited = pairOutlines(engine.metadata?.aois.tracks ?? [], 1, part)[0]
    bus.apply({ type: 'track.edit', edits: [{ medium: 1, part, index: 0, change: setShapeAt(edited, 100000, sq(20)) }], source: 'test' })
    expect(bus.history.undoStack).toHaveLength(3)
    const after = stored()
    bus.undo()
    expect(stored()).toEqual(once)
    bus.undo()
    expect(stored()).toEqual(before)
    bus.redo()
    bus.redo()
    expect(stored()).toEqual(after)
  })

  it('a corner edit is a step of its own, even within 1 s; Undo takes back each exactly', () => {
    vi.useFakeTimers()
    const { bus, engine, put, stored } = setup()
    const square = (x: number): OutlineShape => ({ kind: 'polygon', angle: 0, points: [x, 0, x + 10, 0, x + 10, 10, x, 10] })
    put(1, 'D', [trackOf([key(0, square(0)), key(100000, square(10))])])
    const before = stored()
    const part = engine.metadata?.aois.parts.partNamed(PART_DRAWN, 'D') ?? -1
    const outline = () => pairOutlines(engine.metadata?.aois.tracks ?? [], 1, part)[0]
    const corner = (index: number) => changeOf(outline(), { kind: 'add-corner', timeUs: 0, index, along: 0.5, shape: null })
    vi.advanceTimersByTime(1500)
    const first = corner(1)
    if (!first) throw new Error('no change')
    expect(bus.apply({ type: 'track.edit', edits: [{ medium: 1, part, index: 0, change: first }], source: 'test' })).toBe(true)
    const once = stored()
    vi.advanceTimersByTime(300)
    const second = corner(1)
    if (!second) throw new Error('no change')
    expect(bus.apply({ type: 'track.edit', edits: [{ medium: 1, part, index: 0, change: second }], source: 'test' })).toBe(true)
    expect(bus.history.undoStack).toHaveLength(3)
    expect(stored()[1].D[0].keys.map((k: { shape: { points: number[] } }) => k.shape.points.length)).toEqual([12, 12])
    bus.undo()
    expect(stored()).toEqual(once)
    bus.undo()
    expect(stored()).toEqual(before)
  })

  it('track.edit refuses an outline the part does not have, and a change that breaks the rules', () => {
    const { bus, engine, put, stored } = setup()
    put(1, 'D', [box(0, 0, 10, 10)])
    const before = stored()
    const part = engine.metadata?.aois.parts.partNamed(PART_DRAWN, 'D') ?? -1
    expect(bus.apply({ type: 'track.edit', edits: [{ medium: 1, part, index: 1, change: [{ hidden: [0, 10] }] }], source: 'test' })).toBe(false)
    expect(bus.apply({ type: 'track.edit', edits: [{ medium: 1, part, index: 0, change: [{ hidden: [5, 1] }] }], source: 'test' })).toBe(false)
    expect(stored()).toEqual(before)
  })

  it('each outline edit is a step of its own, however quick (the stage merges its own nudge runs)', () => {
    vi.useFakeTimers()
    const { bus, engine, put, stored } = setup()
    /** One outline edit of the AOI's drawn part on stimulus 0: the still outline moved to `shape`. */
    const move = (aoi: string, x: number) => {
      const meta = engine.metadata
      if (!meta) throw new Error('no data')
      const part = meta.aois.parts.partNamed(PART_DRAWN, aoi)
      const outline = pairOutlines(meta.aois.tracks, 0, part)[0]
      const shape = keyShape(box(x, 0, 10, 10), 0)
      return bus.apply({ type: 'track.edit', edits: [{ medium: 0, part, index: 0, change: setShapeAt(outline, 0, shape) }], source: 'test' })
    }
    put(0, 'A', [box(0, 0, 10, 10)])
    const placed = stored()
    move('A', 1)
    const once = stored()
    vi.advanceTimersByTime(100)
    move('A', 2)
    expect(bus.history.undoStack).toHaveLength(3)
    bus.undo()
    expect(stored()).toEqual(once)
    bus.undo()
    expect(stored()).toEqual(placed)
  })
})

describe('outlines follow AOI names', () => {
  it('a rename keeps them on the AOI (its drawn part named like it follows); undo puts them back exactly', () => {
    const { bus, put, stored, countBy, engine } = setup()
    put(0, 'A', [box(0, 0, 10, 10)])
    countBy('A', 'outline')
    const before = stored()
    bus.apply({ type: 'aoi.put', put: [{ name: 'Z', color: '#ff0000', countBy: 'outline', was: 'A' }], remove: [], source: 'test' })
    expect(stored()).toEqual({ 0: { Z: before[0].A } })
    expect(engine.metadata?.aois.parts.partName).toEqual(['A', 'B', 'D', 'Z'])
    expect(named(engine, 0)).toEqual([['Z'], []])
    bus.undo()
    expect(stored()).toEqual(before)
    expect(named(engine, 0)).toEqual([['A'], []])
  })

  it('a join keeps the drawn parts of both under their names; Move takes one out again with its outlines', () => {
    const { bus, engine, put, stored } = setup()
    put(0, 'A', [box(0, 0, 10, 10)])
    put(0, 'B', [box(70, 70, 20, 20)])
    const before = stored()
    const meta = () => {
      const m = engine.metadata
      if (!m) throw new Error('no data')
      return m
    }
    const steps = joinIntents(meta().aois, [meta().aois.parts.itemNamed('A')], 'B').map(intent => ({ ...intent, source: 'test' }))
    expect(bus.apply({ type: 'applyAxisEdits', axis: 'aoi', steps, source: 'test' })).toBe(true)
    // Both drawn parts count for B, each by the order of its part id.
    expect(stored()).toEqual({ 0: { B: [...before[0].A, ...before[0].B] } })
    const drawnA = meta().aois.parts.partNamed(PART_DRAWN, 'A')
    expect(meta().aois.parts.itemName[meta().aois.parts.partItem[drawnA]]).toBe('B')
    // Make it its own: an AOI named after the part, and the part moves into it.
    expect(
      bus.apply({
        type: 'applyAxisEdits',
        axis: 'aoi',
        steps: [
          { type: 'aoi.put', put: [{ name: 'A', color: '#ff0000', countBy: 'outline' }], remove: [], source: 'test' },
          { type: 'part.put', moves: [{ part: drawnA, stimulus: null, aoi: 'A' }], source: 'test' },
        ],
        source: 'test',
      })
    ).toBe(true)
    expect(stored()).toEqual({ 0: { A: before[0].A, B: before[0].B } })
    bus.undo()
    bus.undo()
    expect(stored()).toEqual(before)
  })

  it('a delete drops them; undo restores them', () => {
    const { bus, put, stored } = setup()
    put(0, 'A', [box(0, 0, 10, 10)])
    put(1, 'D', [box(0, 0, 10, 10)])
    const before = stored()
    bus.apply({ type: 'aoi.put', put: [], remove: ['A'], source: 'test' })
    expect(stored()).toEqual({ 1: before[1] })
    bus.undo()
    expect(stored()).toEqual(before)
  })
})

describe('previews', () => {
  it('an outline edit previews what committing it does', () => {
    const { engine, countBy, put } = setup()
    put(0, 'A', [box(0, 0, 10, 10)])
    countBy('A', 'outline')
    const next = [box(60, 60, 30, 30)]
    const drawn = engine.metadata?.aois.parts.partNamed(PART_DRAWN, 'A') ?? -1
    const preview = previewOf(engine, [{ type: 'track.put', tracks: [{ medium: 0, part: drawn, outlines: next }] }], 'A')
    const before = members(engine, 'A')
    put(0, 'A', next)
    expect({ gained: preview.gained, lost: preview.lost }).toEqual(flat(difference(before, members(engine, 'A'))))
    expect(preview.gained).toHaveLength(1)
    expect(preview.lost).toHaveLength(1)
    expect(preview.stimuli).toEqual([0])
    // An AOI counted by the export's hits: outlines change nothing.
    expect(previewOf(engine, [{ type: 'track.put', tracks: [{ medium: 0, part: { drawn: 'B', aoi: 'B' }, outlines: [box(0, 0, 100, 100)] }] }], 'B').stimuli).toEqual([])
  })

  it('a counting switch previews what committing it does', () => {
    const { engine, countBy, put } = setup()
    put(0, 'B', [box(70, 70, 20, 20)])
    put(0, 'A', [box(0, 0, 10, 10)])
    for (const [name, by] of [['B', 'outline'], ['A', 'outline'], ['A', 'given']] as const) {
      const preview = previewOf(engine, [switchTo(engine, name, by)], name)
      const before = members(engine, name)
      countBy(name, by)
      expect({ gained: preview.gained, lost: preview.lost }).toEqual(flat(difference(before, members(engine, name))))
    }
    // The same rule changes nothing.
    expect(previewOf(engine, [switchTo(engine, 'A', 'given')], 'A').stimuli).toEqual([])
  })

  it('a rename moves nothing; a join is gains of the AOI that stays and losses of the one joined', () => {
    const { engine } = setup()
    const rows = [...members(engine, 'A').get(0) ?? []]
    expect(previewOf(engine, [{ type: 'aoi.put', put: [{ name: 'Z', color: '#ff0000', countBy: 'given', was: 'A' }], remove: [] }], 'Z').stimuli).toEqual([])
    const meta = engine.metadata
    if (!meta) throw new Error('no data')
    const join: AoiIntent[] = joinIntents(meta.aois, [meta.aois.parts.itemNamed('A')], 'B')
    expect(previewOf(engine, join, 'B')).toEqual({ gained: rows, lost: [], stimuli: [0] })
    expect(previewOf(engine, join, 'A')).toEqual({ gained: [], lost: rows, stimuli: [0] })
    const remove = previewOf(engine, [{ type: 'aoi.put', put: [], remove: ['A'] }], 'A')
    expect(remove).toEqual({ gained: [], lost: rows, stimuli: [0] })
  })

  it('plans several intents as one edit, undone by its inverse; ids come back exactly and are never reused', () => {
    const { engine } = setup()
    const meta = engine.metadata
    if (!meta) throw new Error('no data')
    const snapshot = () => JSON.parse(JSON.stringify({ aois: writeAoiFile(meta.aois, medium => medium), noAoi: meta.noAoiTreatment }))
    const before = snapshot()
    const plan = planAoi(meta, [
      { type: 'aoi.put', put: [{ name: 'C', color: '#00ff00', countBy: 'outline' }], remove: [] },
      { type: 'track.put', tracks: [{ medium: 0, part: { drawn: 'C', aoi: 'C' }, outlines: [box(70, 70, 20, 20)] }] },
      { type: 'group.put', put: [{ id: 7, name: 'Pair', members: ['A', 'C'] }], remove: [] },
      { type: 'aoi.put', put: [{ name: 'Cup', color: '#00ff00', countBy: 'outline', was: 'C' }], remove: [] },
      { type: 'noAoi.put', name: 'Elsewhere', color: '#000000' },
    ])
    expect(plan.after.aois.list.map(e => e.name)).toEqual(['A', 'B', 'D', 'Cup'])
    expect(plan.after.aois.selections).toEqual([{ id: 7, name: 'Pair', members: ['A', 'Cup'] }])
    expect(Object.keys(outlinesByAoi(plan.after.aois)?.[0] ?? {})).toEqual(['Cup'])
    // The input stays as it was.
    expect(snapshot()).toEqual(before)
    engine.applyAoiEdit(plan.edit)
    expect(meta.noAoiTreatment.displayedName).toBe('Elsewhere')
    const cup = meta.aois.parts.itemNamed('Cup')
    const drawn = meta.aois.parts.partNamed(PART_DRAWN, 'Cup')
    engine.applyAoiEdit(plan.inverse)
    expect(snapshot()).toEqual(before)
    // Redone, the AOI and its part have the ids they had; a new AOI takes a fresh one.
    engine.applyAoiEdit(plan.edit)
    expect([meta.aois.parts.itemNamed('Cup'), meta.aois.parts.partNamed(PART_DRAWN, 'Cup')]).toEqual([cup, drawn])
    const more = planAoi(meta, [{ type: 'aoi.put', put: [{ name: 'E', color: '#000000', countBy: 'given' }], remove: [] }]).after.aois
    expect(more.parts.itemNamed('E')).toBe(cup + 1)
  })
})

describe('workspace files', () => {
  /** A payload whose AOI file has A (a file part) and the drawn part A with `outlines` on `medium`. */
  const payload = (outlines: Track[], medium = 0): RawIngestPayload => {
    const base = aoisFromRows([[['A', 'A', '#ff0000']], [['A', 'A', '#ff0000']]], [], evidenceOf([[[[0, 100, 0, 0]]], [[[0, 100, 0, 0]]]]), {
      outlines: { 0: { A: [box(0, 0, 10, 10)] } },
    })
    const { json } = writeAoiFile(base.aois, medium => medium)
    // The drawn part is at position 1 (file parts first); the outline table is written as given.
    return {
      stimuli: { items: ['S0', 'S1'], parts: [[0, 1]] },
      participants: { items: ['P0'], parts: [[0]] },
      categories: { items: [['Fixation', '#000000']], parts: [[0]] },
      aois: { json, tracks: packRows(sortedRows(outlines.map(outline => ({ medium, part: 1, outline }))), part => part, row => row) },
      evidence: base.evidence,
      media: blankScreens(2),
    }
  }

  it('reads the outline table back on its drawn part', () => {
    const loaded = processAndValidateData(payload([box(0, 0, 10, 10)]))
    expect(outlinesByAoi(loaded.aois)).toEqual({ 0: { A: [plain(box(0, 0, 10, 10))] } })
  })

  const square = boxShape(0.5, 0.5, 1, 1)

  it.each([
    ['an ellipse of negative width', [stillTrack({ kind: 'ellipse', angle: 0, u0: 1, v0: 0, u1: 0, v1: 1 })]],
    ['a box key without width', [{ ...box(0, 0, 1, 1), geometry: Float32Array.of(0, 1, 0, 1, 1) }]],
    ['a box key of four numbers', [{ ...box(0, 0, 1, 1), keyOffsets: Uint32Array.of(0, 4), geometry: Float32Array.of(0, 0, 1, 1) }]],
    ['a polygon key of an even count of numbers', [{ ...stillTrack({ kind: 'polygon', angle: 0, points: [0, 0, 1, 0, 1, 1] }), keyOffsets: Uint32Array.of(0, 6), geometry: Float32Array.of(0, 0, 0, 1, 0, 1) }]],
    ['a key of an unknown source', [{ ...box(0, 0, 1, 1), source: Uint8Array.of(200) }]],
    ['a timeless key beside a timed one', [trackOf([key(null, square), key(5, square)])]],
    ['hidden spans out of order', [{ ...box(0, 0, 1, 1), hidden: Float64Array.of(5, 1) }]],
  ])('refuses %s', (_, outlines) => {
    expect(() => processAndValidateData(payload(outlines))).toThrow(/Invalid workspace file/)
  })

  it('refuses an outline on a stimulus the workspace does not have', () => {
    expect(() => processAndValidateData(payload([box(0, 0, 1, 1)], 7))).toThrow(/Invalid workspace file/)
  })
})
