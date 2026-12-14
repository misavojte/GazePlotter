import { describe, expect, it, vi } from 'vitest'
import { DataEngine, type EngineHits } from '$lib/data/engine/dataEngine.svelte'
import { WorkerHits } from '$lib/data/hits/runner'
import { EventStore } from '$lib/data/events/store'
import { RowHits } from '$lib/data/hits/rowHits'
import { SOURCE_ACCEPTED_UNSEEN, SOURCE_ACCEPTED_VIEWED, SOURCE_DRAWN, SOURCE_FILE, UNTIL_END_US, keyShape, retimed, stillTrack, trackOf } from '$lib/data/aois/outlines'
import { frameShape } from '$lib/data/aois/shape'
import type { Track } from '$lib/data/hits/types'
import { planMediaChanges, planStart, type MediaChange, type ScreenChange } from '$lib/data/media/mediaChange'
import { SHARED } from '$lib/data/media/table'
import type { AoiFileRead } from '$lib/data/aois/aoiFiles'
import { stimulusMedium, uncheckedCopies } from '$lib/data/engine'
import { NONE } from '$lib/data/parts/table'
import type { Rect } from '$lib/data/media/mediaAlignment'
import type { ReadMediaFile } from '$lib/data/media/mediaChange'
import type { DataType, OutlineShape } from '$lib/data/types'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows } from './helpers/aoiTable'
import { fixationHeatmapInput } from '$lib/plots/fixation-heatmap/core/view'
import { fixationHeatmapDefinition } from '$lib/plots/fixation-heatmap/definition'
import { plotMedium } from '$lib/plots/shared/stimulusBackground'
import { evidenceOf } from './helpers/evidenceFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { box, key } from './helpers/outlines'
import { mediaTable, type TestMedium } from './helpers/media'
import { FakeHitPort } from './helpers/fakeHitPort'
import { AxisLibraryData, type AxisMediaCommand } from '$lib/data/library/partLibraryData'
import { LibraryUi } from '$lib/prepare/kit/libraryUi.svelte'
import { AoiLibraryData } from '$lib/data/library/aoiLibraryData'
import { matchedGroups } from '$lib/session/screenFileCheck'
import { ownVideos } from '$lib/data/library/ownScreens'
import { stimulusFixations } from '$lib/prepare/aoiOutlines'
import { AoiLibraryUi } from '$lib/prepare/aoi-library/ui.svelte'
import type { Notices } from '$lib/prepare/kit/libraryUi.svelte'
import type { ToWorker } from '$lib/media/source/protocol'

// A stimulus's file is its backdrop only. Outlines and hits live in the
// stimulus's own space and time, filled once by its first file: replacing or
// removing the file moves no outline and changes no hit. Checked by the
// hits, fixation by fixation.

/** Fixations on a 4 px grid over gaze x 80..330, y 30..180, 10 ms each. */
function grid(): { rows: number[][]; points: number[][] } {
  const rows: number[][] = []
  const points: number[][] = []
  for (let y = 30; y < 180; y += 4)
    for (let x = 80; x < 330; x += 4) {
      rows.push([rows.length * 10, rows.length * 10 + 10, 0])
      points.push([x + 0.5, y + 0.5])
    }
  return { rows, points }
}

const turned = (cx: number, cy: number, width: number, height: number, rotation: number): OutlineShape => frameShape('ellipse', cx, cy, width, height, rotation)

/** A box of this centre and size turned by `rotation` (clockwise, y down). */
const turnedBox = (cx: number, cy: number, width: number, height: number, rotation: number): OutlineShape => frameShape('box', cx, cy, width, height, rotation)

/** Outlines in medium pixels of a 400 x 200 picture: a box, a turned box, a turned ellipse, a polygon. */
const OUTLINES: Record<string, Track[]> = {
  Box: [stillTrack(box(60, 50, 80, 60))],
  Tilted: [stillTrack(turnedBox(200, 100, 120, 40, 0.5))],
  Oval: [stillTrack(turned(300, 140, 90, 40, -0.7))],
  Shard: [stillTrack({ kind: 'polygon', angle: 0, points: [20, 150, 140, 120, 100, 195] })],
}

function setup(media: TestMedium | null, outlines: Record<string, Track[]> = OUTLINES, engineHits?: EngineHits) {
  const { rows, points } = grid()
  const evidence = evidenceOf([[rows]], [[points]])
  const dataset: DataType = makeDataType([], {
    stimuli: tableOfRows([['S0', 'S0']]),
    participants: tableOfRows([['P0', 'P0']]),
    ...aoisFromRows([[]], [], evidence, {
      catalog: Object.keys(outlines).map((name, i) => ({ name, color: `#00000${i}`, countBy: 'outline' as const })),
      outlines: { 0: outlines },
    }),
    events: EventStore.empty(),
    media: mediaTable(media ? [media] : []),
  })
  const engine = new DataEngine(engineHits)
  engine.loadDataset(dataset)
  if (media) engine.files.setBlob(0, new Blob(['old']))
  const bus = new WorkspaceCommandBus({
    engine,
    errorService: { report: vi.fn() },
    grid: createMockGridStore([]),
    toastState: { addSuccess: vi.fn(), remove: vi.fn() },
  })
  const plan = (changes: MediaChange[]) => {
    const meta = engine.metadata
    if (!meta || !engine.cells) throw new Error('no data')
    return planMediaChanges(meta, engine.cells, changes, 'test')
  }
  /** Plans and applies `changes` as one step. */
  const change = (changes: MediaChange[]) => {
    const steps = plan(changes)
    if (steps.length > 0) expect(bus.apply(steps.length === 1 ? steps[0] : { type: 'applyAxisEdits', axis: 'stimulus', steps, source: 'test' })).toBe(true)
  }
  return { engine, bus, plan, change }
}

/** Per AOI, the fixations (row index) it counts and the dwell (ms). */
function hits(engine: DataEngine): Record<string, string> {
  const { cells, hits, metadata } = engine
  if (!cells || !hits || !metadata) throw new Error('no hits')
  const catalog = metadata.aois.list
  const remap = hits.remap(0)
  const block = hits.block(0, 0)
  const rowHits = new RowHits()
  const r0 = cells.rowStart(0, 0)
  const out: Record<string, number[]> = {}
  for (let row = r0; row < cells.rowEnd(0, 0); row++) {
    rowHits.resolve(block, row - r0, remap, cells.startMs[row], cells.endMs[row], cells.startMs[row], cells.endMs[row])
    for (let k = 0; k < rowHits.count; k++) (out[catalog[rowHits.slots[k]].name] ??= []).push(row - r0, rowHits.ms[k])
  }
  return Object.fromEntries(Object.entries(out).map(([name, list]) => [name, list.join(',')]))
}

/** A 400 x 200 px picture medium placed over gaze `region`. */
const picture = (region: Rect): TestMedium => ({ stimulus: 0, name: 'scene.png', width: 400, height: 200, region })
const PLACED = { x: 100, y: 50, width: 200, height: 100 }

/** A file read for a stimulus: a picture, or a video of `lengthUs` (undefined: unknown) and frame time. */
const image = (name: string, width: number, height: number): ReadMediaFile => ({
  file: { name, mime: 'image/png', lengthUs: Number.NaN, frames: null },
  kind: 'image',
  width,
  height,
  blob: new Blob([name]),
  timing: null,
})
const video = (name: string, lengthUs?: number, frameUs = 40000): ReadMediaFile => ({
  file: { name, mime: 'video/mp4', lengthUs: lengthUs ?? Number.NaN, frames: null },
  kind: 'video',
  width: 400,
  height: 200,
  blob: new Blob([name]),
  timing: { frameUs, frameSource: 'measured', frames: null, ...(lengthUs === undefined ? {} : { lengthUs }) },
})

/** What the stimulus shows: its medium as plots read it. */
const shown = (engine: DataEngine) => stimulusMedium(engine, 0)

/** The geometry of the first key of each outline on stimulus 0. */
const shapes = (engine: DataEngine) => {
  const t = engine.metadata?.aois.tracks
  if (!t) return []
  return t.map(row => keyShape(row.outline, 0))
}

describe('replacing a picture', () => {
  it('a 2x version keeps the space, every outline and every hit; Undo puts the file back', () => {
    const { engine, bus, change } = setup(picture(PLACED))
    const before = hits(engine)
    const was = shapes(engine)
    const medium = shown(engine)
    expect(Object.keys(before).sort()).toEqual(['Box', 'Oval', 'Shard', 'Tilted'])

    change([{ stimulus: 0, participant: null, file: image('scene@2x.png', 800, 400) }])
    expect(shown(engine)).toMatchObject({ medium: medium?.medium, name: 'scene@2x.png', width: 400, height: 200, region: PLACED })
    expect(shapes(engine)).toEqual(was)
    expect(hits(engine)).toEqual(before)

    expect(bus.undo()).toBe(true)
    expect(shown(engine)).toEqual(medium)
    expect(engine.files.getBlob(0)).not.toBeNull()
    expect(shapes(engine)).toEqual(was)
    expect(hits(engine)).toEqual(before)
  })

  it('a picture of other proportions is drawn into the same space, every hit kept', () => {
    const { engine, change } = setup(picture({ x: 100, y: 50, width: 200, height: 50 }))
    const before = hits(engine)
    change([{ stimulus: 0, participant: null, file: image('square.png', 600, 600) }])
    expect(shown(engine)).toMatchObject({ name: 'square.png', width: 400, height: 200, region: { x: 100, y: 50, width: 200, height: 50 } })
    expect(hits(engine)).toEqual(before)
  })

  it('a first picture fills the space in its own pixels at the gaze origin', () => {
    const { engine, change } = setup(null)
    const was = shapes(engine)
    change([{ stimulus: 0, participant: null, file: image('other.png', 640, 480) }])
    expect(shown(engine)).toMatchObject({ mapping: NONE, width: 640, height: 480, region: { x: 0, y: 0, width: 640, height: 480 } })
    expect(shapes(engine)).toEqual(was)
  })
})

describe('removing a picture', () => {
  it('keeps the space and every outline; hits stay the same, also after Undo', () => {
    const { engine, bus, change } = setup(picture({ x: 100, y: 50, width: 200, height: 50 }))
    const before = hits(engine)
    const was = shapes(engine)
    change([{ stimulus: 0, participant: null, file: null }])
    expect(shown(engine)).toMatchObject({ file: NONE, kind: null, width: 400, height: 200, region: { x: 100, y: 50, width: 200, height: 50 } })
    expect(engine.metadata?.media.isFile(0)).toBe(false)
    expect(engine.files.getBlob(0)).toBeNull()
    expect(shapes(engine)).toEqual(was)
    expect(hits(engine)).toEqual(before)
    expect(bus.undo()).toBe(true)
    expect(shown(engine)?.name).toBe('scene.png')
    expect(engine.files.getBlob(0)).not.toBeNull()
    expect(hits(engine)).toEqual(before)
  })

  it('a picture attached again after removal lands in the same space, every hit kept', () => {
    const { engine, change } = setup(picture(PLACED))
    const before = hits(engine)
    change([{ stimulus: 0, participant: null, file: null }])
    change([{ stimulus: 0, participant: null, file: image('scene.png', 400, 200) }])
    expect(shown(engine)).toMatchObject({ name: 'scene.png', width: 400, height: 200, region: PLACED })
    expect(hits(engine)).toEqual(before)
  })
})

describe('replacing a video', () => {
  /** A 10 s video starting 250 ms into the recording, frames every 40 ms, measured. */
  const clocked: TestMedium = { stimulus: 0, kind: 'video', name: 'a.mp4', width: 400, height: 200, startUs: 250_000, frameUs: 40000, frameSource: 'measured', lengthUs: 10e6 }
  const still = box(60, 50, 80, 60)
  const keyed = { Box: [trackOf([key(0, still), key(2e6, box(300, 50, 80, 60))])] }

  /** The key times of every outline, in µs on the cell clock. */
  const keyTimes = (engine: DataEngine) => engine.metadata?.aois.tracks.map(row => [...row.outline.keyTimeUs])

  it('a file of any length takes the place of a keyframed video: no key moves, the start stays, the frame time is the new one', () => {
    const { engine, change } = setup(clocked, keyed)
    const before = hits(engine)
    change([{ stimulus: 0, participant: null, file: video('b.mp4', 10.1e6, 60000) }])
    expect(shown(engine)).toMatchObject({ name: 'b.mp4', startUs: 250_000, frameUs: 60000, frameSource: 'measured', lengthUs: 10.1e6 })
    expect(keyTimes(engine)).toEqual([[0, 2e6]])
    change([{ stimulus: 0, participant: null, file: video('c.mp4') }])
    expect(shown(engine)).toMatchObject({ name: 'c.mp4', startUs: 250_000, frameUs: 40000 })
    expect(keyTimes(engine)).toEqual([[0, 2e6]])
    expect(hits(engine)).toEqual(before)
  })

  it('after removal a file attached again keeps every key and the start', () => {
    const { engine, change } = setup(clocked, keyed)
    change([{ stimulus: 0, participant: null, file: null }])
    change([{ stimulus: 0, participant: null, file: video('b.mp4', 10e6) }])
    expect(shown(engine)).toMatchObject({ name: 'b.mp4', startUs: 250_000, lengthUs: 10e6 })
    expect(keyTimes(engine)).toEqual([[0, 2e6]])
  })

  it('with only still outlines, any length goes and the frame time is refilled, its start kept', () => {
    const { engine, change } = setup(clocked, { Box: [stillTrack(still)] })
    change([{ stimulus: 0, participant: null, file: video('b.mp4', 30e6, 33333) }])
    expect(shown(engine)).toMatchObject({ startUs: 250_000, frameUs: 33333, frameSource: 'measured', lengthUs: 30e6 })
  })
})

describe('the Outside gate', () => {
  /** Whether Outside the stimulus can occur on stimulus 0, and on its one recording. */
  const gate = (engine: DataEngine) => [engine.hits?.outsideKnown(0), engine.hits?.outsideKnown(0, 0)]

  it('follows an attach and its Undo', () => {
    const { engine, bus, change } = setup(null)
    expect(gate(engine)).toEqual([false, false])
    change([{ stimulus: 0, participant: null, file: image('other.png', 640, 480) }])
    expect(gate(engine)).toEqual([true, true])
    expect(bus.undo()).toBe(true)
    expect(gate(engine)).toEqual([false, false])
  })

  it('stays after a removal: the stimulus keeps its space, so a point off it is still Outside', () => {
    const { engine, change } = setup(picture(PLACED))
    expect(gate(engine)).toEqual([true, true])
    change([{ stimulus: 0, participant: null, file: null }])
    expect(shown(engine)).toMatchObject({ kind: null, width: 400, height: 200 })
    expect(gate(engine)).toEqual([true, true])
  })

  it('during a recount answers for the medium the blocks are read on, then moves with them', () => {
    const port = new FakeHitPort()
    const { engine, change } = setup(null, OUTLINES, { runner: new WorkerHits(() => port), recounted: () => {} })
    hits(engine)
    change([{ stimulus: 0, participant: null, file: image('other.png', 640, 480) }])
    expect(port.queue).toHaveLength(1)
    expect(gate(engine)).toEqual([false, false])
    port.answer()
    expect(gate(engine)).toEqual([true, true])
  })

  it('by the media read now, it answers at once what the recount will land on', () => {
    const port = new FakeHitPort()
    const { engine, change } = setup(null, OUTLINES, { runner: new WorkerHits(() => port), recounted: () => {} })
    hits(engine)
    change([{ stimulus: 0, participant: null, file: image('other.png', 640, 480) }])
    expect(engine.hits?.outsideKnown(0)).toBe(false)
    expect(engine.hits?.outsideKnownOnMedia(0)).toBe(true)
  })
})

describe('the Stimuli library says when Outside the stimulus starts or stops counting', () => {
  /** The sentence a media change says once made, read as the library's run reads it. */
  function said(engine: DataEngine, bus: WorkspaceCommandBus, changes: MediaChange[]): string | null {
    const library = new AxisLibraryData(engine, bus, 'stimulus')
    const command = { kind: 'media', changes } as const
    const after = library.afterWords(command)
    expect(library.apply(command).ok).toBe(true)
    return after()
  }

  it('an attach that makes fixations off the picture tell apart says so, with the displayed No AOI name', () => {
    const { engine, bus } = setup(null)
    expect(said(engine, bus, [{ stimulus: 0, participant: null, file: image('other.png', 640, 480) }])).toBe(
      'Fixations off the picture or video now count as Outside the stimulus, not No AOI.'
    )
  })

  it('a removal that keeps the stimulus size says nothing: Outside still counts', () => {
    const { engine, bus } = setup(picture(PLACED))
    expect(said(engine, bus, [{ stimulus: 0, participant: null, file: null }])).toBeNull()
  })

  it('a Redo says the same sentence as the change did, never with an added again', () => {
    /** A Stimuli library whose redone results are out of view, so a Redo raises its notice again. */
    class OutOfView extends LibraryUi<ReturnType<AxisLibraryData['items']>[number], AxisMediaCommand> {
      protected override outOfView(): boolean {
        return true
      }
    }
    const { engine, bus } = setup(null)
    const toasts: string[] = []
    const ui = new OutOfView(new AxisLibraryData(engine, bus, 'stimulus'), {
      addWarning: () => 0,
      addSuccess: text => toasts.push(text),
      remove: () => {},
      lift: null,
    })
    expect(ui.run({ kind: 'media', changes: [{ stimulus: 0, participant: null, file: image('other.png', 640, 480) }] }).ok).toBe(true)
    ui.history.undo()
    ui.history.redo()
    const sentence = 'Fixations off the picture or video now count as Outside the stimulus, not No AOI.'
    expect(toasts).toEqual([sentence, sentence])
  })

  it('during a recount it says what the recount will land on', () => {
    const port = new FakeHitPort()
    const { engine, bus } = setup(null, OUTLINES, { runner: new WorkerHits(() => port), recounted: () => {} })
    hits(engine)
    expect(said(engine, bus, [{ stimulus: 0, participant: null, file: image('other.png', 640, 480) }])).toMatch(/^Fixations off the picture/)
  })
})

describe('each participant own video', () => {
  /** One stimulus, two participants each recorded on it (recordings 0 and 1), with these media and outlines (per medium id). */
  function two(media: TestMedium[], outlines: Record<number, Record<string, Track[]>> = {}, names = ['Box']) {
    const { rows, points } = grid()
    const evidence = evidenceOf([[rows, rows]], [[points, points]])
    const engine = new DataEngine()
    engine.loadDataset(
      makeDataType([], {
        stimuli: tableOfRows([['S0', 'S0']]),
        participants: tableOfRows([['P0', 'P0'], ['P1', 'P1']]),
        ...aoisFromRows([[]], [], evidence, { catalog: names.map((name, i) => ({ name, color: `#00000${i}`, countBy: 'outline' as const })), outlines }),
        events: EventStore.empty(),
        media: mediaTable(media),
      })
    )
    const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
    const apply = (steps: ReturnType<typeof planMediaChanges>) => expect(bus.apply(steps.length === 1 ? steps[0] : { type: 'applyAxisEdits', axis: 'stimulus', steps, source: 'test' })).toBe(true)
    const change = (changes: ScreenChange[]) => {
      const meta = engine.metadata
      if (!meta || !engine.cells) throw new Error('no data')
      apply(planMediaChanges(meta, engine.cells, changes, 'test'))
    }
    const start = (medium: number, startUs: number) => {
      const meta = engine.metadata
      if (!meta) throw new Error('no data')
      apply(planStart(meta, medium, startUs, 'test'))
    }
    /** Per participant: the medium their cell reads and its file name. */
    const screens = () => [0, 1].map(p => {
      const m = engine.cells?.mediumOf(0, p) ?? NONE
      const media = engine.metadata?.media
      return m === NONE || !media ? null : { recording: media.recording[m], file: media.fileOf(m) === NONE ? null : media.fileName[media.fileOf(m)] }
    })
    /** Per medium, its outlines' key times and origins. */
    const outlinesOn = (medium: number) =>
      (engine.metadata?.aois.tracks ?? []).filter(r => r.medium === medium).map(r => ({ times: [...r.outline.keyTimeUs], sources: [...r.outline.source], hidden: [...r.outline.hidden] }))
    return { engine, bus, change, start, screens, outlinesOn }
  }

  it('a first own video gives that participant a screen; the other reads none', () => {
    const { change, screens, bus } = two([])
    change([{ stimulus: 0, participant: 1, file: video('P1.mp4', 5e6) }])
    expect(screens()).toEqual([null, { recording: 1, file: 'P1.mp4' }])
    expect(bus.undo()).toBe(true)
    expect(screens()).toEqual([null, null])
  })

  it('makes a stimulus with one picture for everyone each participant own: the outlines are copied to every screen, not checked, and the shared screen goes', () => {
    const { engine, change, screens, outlinesOn, bus } = two([{ stimulus: 0, width: 400, height: 200 }], { 0: { Box: [stillTrack(box(60, 50, 80, 60))] } })
    change([{ stimulus: 0, participant: 0, file: video('P0.mp4', 5e6) }])
    expect(screens()).toEqual([{ recording: 0, file: 'P0.mp4' }, { recording: 1, file: null }])
    const media = engine.metadata?.media
    expect(media?.isMedium(0)).toBe(false)
    const own = [0, 1].map(p => engine.cells?.mediumOf(0, p) ?? NONE)
    for (const m of own) expect(outlinesOn(m)).toEqual([{ times: [Number.NaN], sources: [SOURCE_ACCEPTED_UNSEEN], hidden: [] }])
    expect(outlinesOn(0)).toEqual([])
    expect(bus.undo()).toBe(true)
    expect(screens()).toEqual([{ recording: SHARED, file: 's0.png' }, { recording: SHARED, file: 's0.png' }])
    expect(outlinesOn(0)).toHaveLength(1)
  })

  it("a stimulus tile counts the people, the videos missing, and shows the first participant's own fixations", () => {
    expect(ownVideos(two([{ stimulus: 0, width: 400, height: 200 }]).engine, 0)).toBeNull()
    const { engine } = two([{ stimulus: 0, recording: 0, kind: 'video', width: 400, height: 200 }])
    // P0's video is named but its bytes are not held; P1 has none.
    expect(ownVideos(engine, 0)).toEqual({ people: 2, missing: 2, first: null })
    engine.files.setBlob(engine.metadata?.media.fileOf(0) ?? NONE, new Blob(['P0']))
    expect(ownVideos(engine, 0)).toEqual({ people: 2, missing: 1, first: 0 })
    const cells = engine.cells
    if (!cells) throw new Error('no data')
    const [p0, p1, all] = [0, 1, null].map(p => stimulusFixations(cells, 0, 20000, p).points.length)
    expect(p0).toBeGreaterThan(0)
    expect(p0 + p1).toBe(all)
  })

  it('counts inside an outline only the fixations of the participant whose video it is on', () => {
    const still = { 0: { Box: [stillTrack(box(60, 50, 80, 60))] } }
    const shared = two([{ stimulus: 0, width: 400, height: 200 }], still)
    const own = two([
      { stimulus: 0, recording: 0, kind: 'video', width: 400, height: 200 },
      { stimulus: 0, recording: 1, kind: 'video', width: 400, height: 200 },
    ], still)
    const [everyone] = new AoiLibraryData(shared.engine, shared.bus).insideCounts(0, 'Box')
    const [one] = new AoiLibraryData(own.engine, own.bus).insideCounts(0, 'Box')
    // Both participants have the same fixations: on the picture for everyone both count, on P0's video only P0.
    expect(one).toBeGreaterThan(0)
    expect(everyone).toBe(2 * one)
  })

  it("Undo names one participant's video, and the dialog says what the shared screen loses", () => {
    const { engine, bus } = two([{ stimulus: 0, width: 400, height: 200 }], { 0: { Box: [stillTrack(box(60, 50, 80, 60))] } })
    const library = new AxisLibraryData(engine, bus, 'stimulus')
    const meta = engine.metadata
    if (!meta) throw new Error('no data')
    const match = (name: string, participant: number) => ({ file: { name, kind: 'video' as const, own: null }, target: { stimulus: 0, participant }, look: null, options: [] })
    expect(matchedGroups(meta, [match('S0 P0.mp4', 0), match('S0 P1.mp4', 1)])).toEqual([
      {
        line: 'S0: 2 videos, one per participant.',
        note: 'The picture for everyone is removed. Its outlines are copied to each participant, not checked.',
        pairs: ['S0 P0.mp4 to P0', 'S0 P1.mp4 to P1'],
      },
    ])
    const attach = { kind: 'media', changes: [{ stimulus: 0, participant: 1, file: video('P1.mp4', 5e6) }] } as const
    expect(library.preview(attach)).toEqual({ ok: true, undoLabel: 'Attach video to P1 on S0' })
    expect(library.apply(attach).ok).toBe(true)
    // The picture for everyone went with the first own video: P1's own video is what goes now.
    const remove = { kind: 'media', changes: [{ stimulus: 0, participant: 1, file: null }] } as const
    expect(library.preview(remove)).toEqual({ ok: true, undoLabel: 'Remove video from P1 on S0' })
    expect(library.notice(remove)).toBe('Video removed.')
    expect(matchedGroups(meta, [match('S0 P0.mp4', 0)])[0].note).toBeNull()
  })

  it('removing an own video keeps the screen while it has outlines, and takes it with the file when it has none', () => {
    const { change, screens } = two([
      { stimulus: 0, recording: 0, kind: 'video', width: 400, height: 200 },
      { stimulus: 0, recording: 1, kind: 'video', width: 400, height: 200 },
    ], { 0: { Box: [stillTrack(box(60, 50, 80, 60))] } })
    change([{ stimulus: 0, participant: 0, file: null }, { stimulus: 0, participant: 1, file: null }])
    expect(screens()).toEqual([{ recording: 0, file: null }, null])
  })

  it('moving a video start moves the outlines a person placed on it, keys and hidden spans, and leaves file and unchecked ones', () => {
    const drawn = trackOf([key(1e6, box(0, 0, 10, 10)), key(2e6, box(5, 0, 10, 10))], [0, 500_000, 3e6, UNTIL_END_US])
    const copied = retimed(drawn, 0, SOURCE_ACCEPTED_UNSEEN)
    const { start, outlinesOn } = two([{ stimulus: 0, recording: 0, kind: 'video', width: 400, height: 200, startUs: 0 }], { 0: { Box: [drawn], Copy: [copied] } }, ['Box', 'Copy'])
    start(0, 120_000)
    expect(outlinesOn(0)).toEqual([
      { times: [1_120_000, 2_120_000], sources: [SOURCE_DRAWN, SOURCE_DRAWN], hidden: [0, 620_000, 3_120_000, UNTIL_END_US] },
      { times: [1e6, 2e6], sources: [SOURCE_ACCEPTED_UNSEEN, SOURCE_ACCEPTED_UNSEEN], hidden: [0, 500_000, 3e6, UNTIL_END_US] },
    ])
  })

  /** An AOI file of one still box per name, 1280 x 720 at 25 frames a second. */
  const aoiFile = (names: string[], own: boolean | null = true, startUs = Number.NaN): AoiFileRead => ({
    format: 'begaze',
    outlines: names.map(name => ({ name, track: retimed(trackOf([key(0, box(60, 50, 80, 60))]), 0, SOURCE_FILE) })),
    frameUs: 40000,
    startUs,
    width: 1280,
    height: 720,
    own,
    left: [],
  })

  it('an AOI file makes the participant screen it names, and the AOIs the study has not, in one step', () => {
    const { engine, change, screens, outlinesOn, bus } = two([], {}, ['Box'])
    change([{ stimulus: 0, participant: 1, aois: aoiFile(['Box', 'Menu']), keep: true }])
    expect(screens()).toEqual([null, { recording: 1, file: null }])
    const m = engine.cells?.mediumOf(0, 1) ?? NONE
    expect(engine.metadata?.media.mediumRecord(m)).toMatchObject({ width: 1280, height: 720, frameUs: 40000, frameSource: 'file' })
    expect(outlinesOn(m)).toHaveLength(2)
    expect(engine.metadata?.aois.list.map(a => [a.name, a.countBy])).toEqual([['Box', 'outline'], ['Menu', 'outline']])
    expect(bus.undo()).toBe(true)
    expect(screens()).toEqual([null, null])
    expect(engine.metadata?.aois.list.map(a => a.name)).toEqual(['Box'])
  })

  it('a video and its AOI file in one step land on one screen, the measured frame time kept', () => {
    const { engine, change, screens, outlinesOn } = two([])
    change([
      { stimulus: 0, participant: 0, aois: aoiFile(['Box']), keep: true },
      { stimulus: 0, participant: 0, file: video('P0.mp4', 5e6, 33333) },
    ])
    expect(screens()).toEqual([{ recording: 0, file: 'P0.mp4' }, null])
    const m = engine.cells?.mediumOf(0, 0) ?? NONE
    expect(engine.metadata?.media.mediumRecord(m)).toMatchObject({ frameUs: 33333, frameSource: 'measured' })
    expect(outlinesOn(m)).toHaveLength(1)
  })

  it("a screen begins where its AOI file says the video began, also a video's added in the same step", () => {
    const { engine, change } = two([])
    change([
      { stimulus: 0, participant: 1, aois: aoiFile(['Box'], true, 82_961), keep: true },
      { stimulus: 0, participant: 0, aois: aoiFile(['Box'], true, 82_853), keep: true },
      { stimulus: 0, participant: 0, file: video('P0.mp4', 5e6, 33333) },
    ])
    const startOf = (p: number) => engine.metadata?.media.mediumRecord(engine.cells?.mediumOf(0, p) ?? NONE)?.startUs
    expect([startOf(0), startOf(1)]).toEqual([82_853, 82_961])
    // A start already set stays.
    const set = two([{ stimulus: 0, recording: 0, kind: 'video', width: 1280, height: 720, startUs: 120_000 }])
    set.change([{ stimulus: 0, participant: 0, aois: aoiFile(['Box'], true, 82_853), keep: true }])
    expect(set.engine.metadata?.media.mediumRecord(set.engine.cells?.mediumOf(0, 0) ?? NONE)?.startUs).toBe(120_000)
  })

  it('outlines already on the screen are kept, or replaced, as asked', () => {
    const drawn = trackOf([key(0, box(0, 0, 10, 10))])
    const setup = () => two([{ stimulus: 0, recording: 0, kind: 'video', width: 1280, height: 720 }], { 0: { Box: [drawn] } })
    const kept = setup()
    kept.change([{ stimulus: 0, participant: 0, aois: aoiFile(['Box']), keep: true }])
    expect(kept.outlinesOn(0).map(o => o.sources)).toEqual([[SOURCE_DRAWN]])
    const replaced = setup()
    replaced.change([{ stimulus: 0, participant: 0, aois: aoiFile(['Box']), keep: false }])
    expect(replaced.outlinesOn(0).map(o => o.sources)).toEqual([[SOURCE_FILE]])
  })


  describe('outlines between participants', () => {
    /** P0's video starts at 0 and P1's at 300 ms; P0 has a moving Box, P1 has `p1` (none by default). */
    function copying(p1: Track[] = []) {
      const moving = trackOf([key(1e6, box(0, 0, 10, 10)), key(2e6, box(100, 0, 10, 10))], [0, 500_000])
      const h = two(
        [
          { stimulus: 0, recording: 0, kind: 'video', width: 400, height: 200, startUs: 0 },
          { stimulus: 0, recording: 1, kind: 'video', width: 400, height: 200, startUs: 300_000 },
        ],
        p1.length > 0 ? { 0: { Box: [moving] }, 1: { Box: p1 } } : { 0: { Box: [moving] } }
      )
      // Both videos are held: a look needs something to look at.
      const media = h.engine.metadata?.media
      for (const m of [0, 1]) if (media) h.engine.files.setBlob(media.fileOf(m), new Blob([`P${m}`]))
      const library = new AoiLibraryData(h.engine, h.bus)
      return { ...h, library }
    }

    it('listing the stimuli and their screens opens no video; showing one opens that one', () => {
      const opened: Blob[] = []
      vi.stubGlobal('Worker', class {
        onmessage = null
        postMessage(m: ToWorker) {
          if (m.type === 'open') opened.push(m.blob)
        }
      })
      try {
        const { library } = copying()
        const notices: Notices = { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null }
        const ui = new AoiLibraryUi(library, null, notices)
        expect(ui.stimuli.map(s => [s.id, s.media?.kind])).toEqual([[0, 'video']])
        expect(library.screens(0)).toHaveLength(2)
        expect(ui.player.picture).toBeNull()
        expect(opened).toEqual([])
        ui.follow(0)
        void ui.player.picture
        expect(opened).toEqual([library.media(0)])
        ui.dispose()
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('the stage reads the participant in view', () => {
      const { library } = copying()
      expect(library.screens(0)).toEqual([{ participant: 0, name: 'P0', video: true }, { participant: 1, name: 'P1', video: true }])
      expect(library.outlines(0, 'Box')).toHaveLength(1)
      library.viewing = () => 1
      expect(library.outlines(0, 'Box')).toHaveLength(0)
      expect(library.screenOutlines(0, 0, 'Box')).toHaveLength(1)
    })

    it('copies to a participant without the AOI as it is, its times through each video start, not checked', () => {
      const { library, outlinesOn, bus } = copying()
      expect(library.apply({ kind: 'copyToPeople', aoi: 'Box', stimulus: 0, from: 0, part: 0, to: [1] })).toMatchObject({ ok: true })
      expect(outlinesOn(1)).toEqual([{ times: [1_300_000, 2_300_000], sources: [SOURCE_ACCEPTED_UNSEEN, SOURCE_ACCEPTED_UNSEEN], hidden: [0, 800_000] }])
      expect(library.unchecked(0, 1)).toEqual(['Box'])
      expect(library.unchecked(0, 0)).toEqual([])
      expect(bus.undo()).toBe(true)
      expect(outlinesOn(1)).toEqual([])
    })

    it('a copy goes beside the outlines a participant has; one that has this outline already is refused', () => {
      const own = trackOf([key(1_800_000, box(0, 50, 20, 20))])
      const { library, outlinesOn } = copying([own])
      expect(library.peopleGains(0, 'Box', 0, 0, [1])).toEqual([1])
      expect(library.apply({ kind: 'copyToPeople', aoi: 'Box', stimulus: 0, from: 0, part: 0, to: [1] })).toMatchObject({ ok: true })
      expect(outlinesOn(1).map(o => o.times)).toEqual([[1_800_000], [1_300_000, 2_300_000]])
      expect(library.peopleGains(0, 'Box', 0, 0, [1])).toEqual([])
      expect(library.preview({ kind: 'copyToPeople', aoi: 'Box', stimulus: 0, from: 0, part: 0, to: [1] })).toMatchObject({ ok: false })
    })

    it('refuses a copy to the participant it comes from', () => {
      const { library } = copying()
      expect(library.preview({ kind: 'copyToPeople', aoi: 'Box', stimulus: 0, from: 0, part: 0, to: [0] })).toMatchObject({ ok: false })
    })

    it('a pooled heatmap over own videos shows an empty screen and says why', () => {
      const { engine } = copying()
      const settings = { ...fixationHeatmapDefinition.getDefaultSettings({ stimulusId: 0 }), stimulusId: 0 }
      const input = fixationHeatmapInput(engine, settings)
      expect(input.medium).toBeNull()
      expect(input.notes).toContain('Each participant saw their own video')
      expect(plotMedium(engine, { stimulusId: 0, participantId: 1 })?.startUs).toBe(300_000)
    })

    it('draws on the first screen with a video when nobody is picked', () => {
      const { library, engine } = copying()
      expect(library.viewedOn(0)).toBe(0)
      engine.files.remove(engine.metadata?.media.fileOf(0) ?? NONE)
      expect(library.viewedOn(0)).toBe(1)
      library.viewing = () => 0
      expect(library.viewedOn(0)).toBe(0)
    })

    it('Looks right needs the video to look at', () => {
      const { library, engine } = copying()
      library.apply({ kind: 'copyToPeople', aoi: 'Box', stimulus: 0, from: 0, part: 0, to: [1] })
      const file = engine.metadata?.media.fileOf(1) ?? NONE
      engine.files.remove(file)
      expect(library.preview({ kind: 'looksRight', stimulus: 0, participant: 1 })).toMatchObject({ ok: false, reason: 'Attach the video to check against it.' })
    })

    it('Looks right accepts the copied keys after viewing, in one step', () => {
      const { library, outlinesOn, bus, engine } = copying()
      library.apply({ kind: 'copyToPeople', aoi: 'Box', stimulus: 0, from: 0, part: 0, to: [1] })
      // A plot over both counts the copy and says it was not checked on one.
      expect(uncheckedCopies(engine, 0, [0, 1])).toBe(1)
      expect(library.apply({ kind: 'looksRight', stimulus: 0, participant: 1 })).toMatchObject({ ok: true })
      expect(uncheckedCopies(engine, 0, [0, 1])).toBe(0)
      expect(outlinesOn(1)[0].sources).toEqual([SOURCE_ACCEPTED_VIEWED, SOURCE_ACCEPTED_VIEWED])
      expect(library.unchecked(0, 1)).toEqual([])
      expect(library.preview({ kind: 'looksRight', stimulus: 0, participant: 1 })).toMatchObject({ ok: false, reason: 'Nothing here waits for a look.' })
      // Inside Prepare one step at a time: the check is taken back, the copy stays.
      expect(library.history.undo()).not.toBeNull()
      expect(library.unchecked(0, 1)).toEqual(['Box'])
      expect(bus.undo()).toBe(true)
      expect(outlinesOn(1)).toEqual([])
    })
  })
})
