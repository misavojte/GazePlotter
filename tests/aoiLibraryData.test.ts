import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { AoiLibraryData } from '$lib/data/library/aoiLibraryData'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { AOIS_READ_ONLY } from '$lib/data/aois/plan'
import { DEFAULT_AOI_COLORS } from '$lib/color/palettes'
import type { DataType, OutlineShape } from '$lib/data/types'
import type { Track } from '$lib/data/hits/types'
import { stillTrack, trackOf } from '$lib/data/aois/outlines'
import type { LibraryCommand, OutlineEdit } from '$lib/prepare/aoi-library/libraryData'
import type { FixationTable } from '$lib/data/library/fixationTable'
import { OUTSIDE, RowHits } from '$lib/data/hits/rowHits'
import { US_PER_MS } from '$lib/data/evidence/store'
import { gazeToMediumX, gazeToMediumY } from '$lib/data/media/stimulusMedia'
import { SHARED, transformOf } from '$lib/data/media/table'
import { mediaTable } from './helpers/media'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { box as boxShape, key, plain } from './helpers/outlines'

/** A fixation table's rows as row, x, y, countsIn. */
const dotsOf = (t: FixationTable): number[][] => Array.from({ length: t.count }, (_, i) => [t.row[i], t.x[i], t.y[i], t.countsIn[i]])
import { noticeStudyOf } from '$lib/data/library/commands'
import { noticeOf } from '$lib/data/library/words'

// The AOI library's data contract on the new core. One stimulus with a
// 100 x 100 px picture, two participants: P0 on A at (10, 10) for 100 ms,
// then in no AOI at (50, 50) for 200 ms; P1 off the picture at (500, 500)
// for 100 ms.

const box = (x: number, y: number, width: number, height: number): OutlineShape => boxShape(x + width / 2, y + height / 2, width, height)

function dataset(): DataType {
  return makeDataType([], {
    stimuli: tableOfRows([['S0', 'Scene']]),
    participants: tableOfRows([['P0'], ['P1']]),
    ...aoisFromRows(
      [[['a-file', 'A', '#ff0000'], ['b-file', 'B', '#00ff00']]],
      [],
      evidenceOf([[[[0, 100, 0, 0], [100, 300, 0]], [[0, 100, 0]]]], [[[[10, 10], [50, 50]], [[500, 500]]]])
    ),
    media: mediaTable([{ stimulus: 0, width: 100, height: 100 }]),
  })
}


/**
 * The same study, with A made from two imported names: P0's first fixation
 * is marked 'a-file', the second 'logo'; the export came from Tobii Pro Lab.
 */
function gathered(): DataType {
  const data = makeDataType([], {
    stimuli: tableOfRows([['S0', 'Scene']]),
    participants: tableOfRows([['P0'], ['P1']]),
    ...aoisFromRows(
      [[['a-file', 'A', '#ff0000'], ['logo', 'A'], ['b-file', 'B', '#00ff00']]],
      [],
      evidenceOf([[[[0, 100, 0, 0], [100, 300, 0, 1]], [[0, 100, 0]]]], [[[[10, 10], [50, 50]], [[500, 500]]]])
    ),
    media: mediaTable([{ stimulus: 0, width: 100, height: 100 }]),
  })
  // The import that holds the file's strings came from Tobii Pro Lab.
  data.evidence.importRecords = data.evidence.importRecords.map(record => ({ ...record, files: [{ name: 'a.tsv', bytes: 0 }], format: 'tobii', software: 'Tobii Pro Lab' }))
  return data
}

function setup(data: DataType = dataset()) {
  const engine = new DataEngine()
  engine.loadDataset(data)
  const toasts = { addSuccess: vi.fn(), remove: vi.fn() }
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: toasts })
  return { engine, bus, toasts, library: new AoiLibraryData(engine, bus) }
}


/**
 * What a command says once applied: its notice (the NOTICE table, read from
 * the study before it, as the library reads it), "shown: <Undo verb>" when
 * the change shows itself and raises none, or the reason it was refused.
 */
function run(library: AoiLibraryData, command: LibraryCommand): string {
  const study = noticeStudyOf({ aois: library.items(), stimuli: library.stimuli() })
  const notice = noticeOf(library.named(command), study)
  const outcome = library.apply(command)
  if (!outcome.ok) return `refused: ${outcome.reason}`
  return notice ?? `shown: ${outcome.undoLabel}`
}

/** The row id of an AOI name. */
function id(library: AoiLibraryData, name: string): number {
  const found = library.items().find(a => a.name === name)
  if (!found) throw new Error(`no AOI ${name}`)
  return found.id
}

/** A new outline of `aoi` on stimulus 0, after the ones it has there. */
const add = (aoi: string, part: Track): LibraryCommand => ({ kind: 'addOutline', aoi, stimulus: 0, part })

/** An edit of outline `part` of `aoi` on stimulus 0. */
const edit = (aoi: string, outlineEdit: OutlineEdit, part = 0): LibraryCommand => ({ kind: 'editOutline', aoi, stimulus: 0, part, edit: outlineEdit })

describe('reading', () => {
  it('lists stimuli and AOIs with what is known about them', () => {
    const { library } = setup()
    expect(library.stimuli()).toEqual([{ id: 0, name: 'Scene', media: { kind: 'image', width: 100, height: 100 }, hasGazePositions: true }])
    expect(library.items()).toMatchObject([
      { name: 'A', color: '#ff0000', countBy: 'given', stimuli: [0], outlined: [], hasFileHits: true },
      { name: 'B', color: '#00ff00', countBy: 'given', stimuli: [0], outlined: [], hasFileHits: false },
    ])
    expect(library.fileNames('A')).toEqual(new Map([[0, ['a-file']]]))
  })

  it('counts fixations: AOIs, No AOI and Outside add up to the stimulus', () => {
    const { library } = setup()
    const n = library.numbers(null)
    expect(n.aois.get('A')).toEqual({ fixations: 1, participants: 1, stimuli: 1, shares: [] })
    expect(n.noAoi).toEqual({ fixations: 1, participants: 1, stimuli: 1 })
    expect(n.outside).toEqual({ fixations: 1, participants: 1, stimuli: 1 })
    expect(n.noGaze).toBeNull()
    // All but the one stimulus: nothing here.
    expect(library.numbers({ except: 0 }).aois.get('A')?.fixations).toBe(0)
  })

  it('a fixation off the picture partly in an AOI counts in that AOI, though the rest is longer', () => {
    const data = dataset()
    // P1's fixation off the picture is marked A by the file for its first 20 of 100 ms.
    const evidence = evidenceOf([[[[0, 100, 0, 0], [100, 300, 0]], [[0, 100, 0, 0]]]], [[[[10, 10], [50, 50]], [[500, 500]]]])
    evidence.given.endUs[1] = evidence.given.startUs[1] + 20 * US_PER_MS
    const { library } = setup({ ...data, ...aoisFromRows([[['a-file', 'A', '#ff0000'], ['b-file', 'B', '#00ff00']]], [], evidence) })
    const n = library.numbers(null)
    expect(n.aois.get('A')).toMatchObject({ fixations: 2, participants: 2 })
    expect(n.outside).toEqual({ fixations: 0, participants: 0, stimuli: 0 })
    expect(n.noAoi.fixations).toBe(1)
  })

  it('a fixation before its video starts counts as Outside, wherever its gaze is', () => {
    const data = dataset()
    const video = mediaTable([{ stimulus: 0, kind: 'video', name: 'scene.mp4', width: 100, height: 100, startUs: 1_000_000, frameUs: 10000, frameSource: 'measured' }])
    // P0 fixates on the frame at (50, 50) before the video starts, then after it starts.
    const evidence = evidenceOf([[[[500, 600, 0], [1500, 1600, 0]]]], [[[[50, 50], [50, 50]]]])
    const { library } = setup({ ...data, participants: tableOfRows([['P0']]), media: video, ...aoisFromRows([[['a-file', 'A', '#ff0000']]], [], evidence) })
    const n = library.numbers(null)
    expect(n.outside).toEqual({ fixations: 1, participants: 1, stimuli: 1 })
    expect(n.noAoi.fixations).toBe(1)
  })

  it('names the AOIs an AOI shares fixations with, and how many', () => {
    const data = dataset()
    // P0's first fixation is marked both A and B.
    const shared = { ...data, ...aoisFromRows(
      [[['a-file', 'A', '#ff0000'], ['b-file', 'B', '#00ff00']]],
      [],
      evidenceOf([[[[0, 100, 0, 0, 1], [100, 300, 0]], [[0, 100, 0]]]], [[[[10, 10], [50, 50]], [[500, 500]]]])
    ) }
    const n = setup(shared).library.numbers(0)
    expect(n.aois.get('A')?.shares).toEqual([{ name: 'B', fixations: 1 }])
    expect(n.aois.get('B')?.shares).toEqual([{ name: 'A', fixations: 1 }])
  })

  it('draws a fixation two AOIs share as the one in front, else as the first', () => {
    const { library } = setup({ ...dataset(), ...aoisFromRows(
      [[['a-file', 'A', '#ff0000'], ['b-file', 'B', '#00ff00']]],
      [],
      evidenceOf([[[[0, 100, 0, 0, 1], [100, 300, 0]], [[0, 100, 0]]]], [[[[10, 10], [50, 50]], [[500, 500]]]])
    ) })
    const inFront = (front?: number) => dotsOf(library.fixations(0, undefined, undefined, front)).map(dot => dot[3])
    expect(inFront()).toEqual([0, -1, -2])
    expect(inFront(1)).toEqual([1, -1, -2])
    expect(inFront(0)).toEqual([0, -1, -2])
  })

  it('draws fixations in picture pixels, each in its AOI, No AOI or Outside', () => {
    const { library } = setup()
    expect(dotsOf(library.fixations(0)).map(([, x, y, countsIn]) => [x, y, countsIn])).toEqual([
      [10, 10, 0],
      [50, 50, -1],
      [500, 500, -2],
    ])
  })

  it('finds an AOI by its name in any case and spacing, never by another name', () => {
    const { library } = setup()
    library.apply(add('B', stillTrack(box(0, 0, 20, 20))))
    expect(library.outlines(0, 'B')).toHaveLength(1)
    expect(library.outlines(0, ' b ')).toHaveLength(1)
    expect(library.outlines(0, 'B2')).toHaveLength(0)
  })

  it('a joined stimulus is one stimulus: file AOIs and their hits are on its item, each fixation counted once', () => {
    // Rows S0 and S1 are one stimulus, Scene: P0 saw S0, P1 saw S1, each marked A once.
    const data = makeDataType([], {
      stimuli: tableOfRows([['S0', 'Scene'], ['S1', 'Scene']]),
      participants: tableOfRows([['P0'], ['P1']]),
      ...aoisFromRows(
        [[['a-file', 'A', '#ff0000']], [['a-file', 'A', '#ff0000']]],
        [],
        evidenceOf([[[[0, 100, 0, 0]], []], [[], [[0, 100, 0, 0]]]], [[[[10, 10]], []], [[], [[10, 10]]]])
      ),
      media: mediaTable([{ stimulus: 0, width: 100, height: 100 }]),
    })
    const { library } = setup(data)
    expect(library.items()).toMatchObject([{ name: 'A', stimuli: [0], hasFileHits: true }])
    expect([...library.hitsOn('A').keys()]).toEqual([0])
    expect([...library.fileNames('A').keys()]).toEqual([0])
    expect(library.parts('A')).toMatchObject([{ name: 'a-file', stimuli: 1, fixations: 2 }])
    const outcome = library.preview({ kind: 'deleteAoi', aoi: 'A' })
    if (!outcome.ok) throw new Error('refused')
    expect(outcome.effect.flow?.goes).toEqual({ total: 2, rows: [{ kind: 'no-aoi', name: 'No AOI', fixations: 2 }], overlap: false })
  })
})

describe('reading, more', () => {
  it('names the imported names an AOI gathers, with their fixations, and the software', () => {
    const { library } = setup(gathered())
    expect(library.parts('A')).toEqual([
      { name: 'a-file', file: true, drawn: false, stimuli: 1, fixations: 1, outlines: 0 },
      { name: 'logo', file: true, drawn: false, stimuli: 1, fixations: 1, outlines: 0 },
    ])
    expect(library.importedFrom()).toBe('Tobii Pro Lab')
    expect(setup().library.importedFrom()).toBeNull()
  })

  it('names No AOI and the new colour: the AOI palette colour least used in the study', () => {
    const { library } = setup()
    expect(library.noAoi().name).toBe('No AOI')
    expect(library.newColor()).toBe(DEFAULT_AOI_COLORS[0])
    expect(DEFAULT_AOI_COLORS).not.toContain('#7f7f7f')
  })

  it('hands over the media bytes while they are stored, the same Blob each time', () => {
    const { library, engine } = setup()
    expect(library.media(0)).toBeNull()
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
    engine.files.setBlob(0, blob)
    expect(library.media(0)).toBe(blob)
    expect(library.media(0)).toBe(library.media(0))
  })

  it('counts the fixations inside each outline, by outline, whatever the AOI counts', () => {
    const { library } = setup()
    library.apply(add('B', stillTrack(box(0, 0, 20, 20))))
    library.apply(add('B', stillTrack(box(40, 40, 20, 20))))
    expect(library.insideCounts(0, 'B')).toEqual([1, 1])
    library.apply({ kind: 'setCountBy', aoi: 'B', countBy: 'outline' })
    expect(library.insideCounts(0, 'B')).toEqual([1, 1])
  })
})

describe('hits per stimulus', () => {
  /** The AOI's one outline on stimulus 0 drawn as `shape`: added, or its first outline redrawn. */
  const draw = (library: AoiLibraryData, aoi: string, shape: OutlineShape) =>
    library.apply(library.outlines(0, aoi).length > 0 ? edit(aoi, { kind: 'redraw', outline: stillTrack(shape) }) : add(aoi, stillTrack(shape)))
  const hitsOf = (library: AoiLibraryData, aoi: string) => [...library.hitsOn(aoi)]

  it('says per stimulus whether the file marks and the outlines hit the AOI, whatever it counts', () => {
    const { library } = setup()
    // File only: P0's first fixation is marked A.
    expect(hitsOf(library, 'A')).toEqual([[0, { file: true, outline: false }]])
    // Neither: B has no marks and no outline.
    expect(hitsOf(library, 'B')).toEqual([])
    // An outline over no fixation hits nothing.
    draw(library, 'B', box(80, 80, 10, 10))
    expect(hitsOf(library, 'B')).toEqual([])
    // Outline only: B's outline covers P0's second fixation.
    draw(library, 'B', box(40, 40, 20, 20))
    expect(hitsOf(library, 'B')).toEqual([[0, { file: false, outline: true }]])
    // Both: A's outline covers its marked fixation.
    draw(library, 'A', box(0, 0, 20, 20))
    expect(hitsOf(library, 'A')).toEqual([[0, { file: true, outline: true }]])
    // The counting rule does not change what hits.
    library.apply({ kind: 'setCountBy', aoi: 'A', countBy: 'outline' })
    expect(hitsOf(library, 'A')).toEqual([[0, { file: true, outline: true }]])
    // hasFileHits is "a file hit on some stimulus".
    for (const aoi of library.items()) expect(aoi.hasFileHits).toBe([...library.hitsOn(aoi.name).values()].some(h => h.file))
  })

  it('without gaze X and Y only the file marks can hit', () => {
    const data = dataset()
    Object.assign(data, aoisFromRows([[['a-file', 'A', '#ff0000'], ['b-file', 'B', '#00ff00']]], [], evidenceOf([[[[0, 100, 0, 0], [100, 300, 0]], [[0, 100, 0]]]], null)))
    const { library } = setup(data)
    draw(library, 'A', box(0, 0, 100, 100))
    expect(hitsOf(library, 'A')).toEqual([[0, { file: true, outline: false }]])
  })
})

describe('preview equals the result', () => {
  it('a preview says what apply then does, and changes nothing', () => {
    const { library } = setup()
    library.apply(add('B', stillTrack(box(0, 0, 20, 20))))
    const before = library.version
    const command: LibraryCommand = { kind: 'setCountBy', aoi: 'B', countBy: 'outline' }
    const preview = library.preview(command)
    expect(library.version).toBe(before)
    expect(library.items().find(a => a.name === 'B')?.countBy).toBe('given')
    const done = library.apply(command)
    expect(preview).toEqual(done)
    if (!done.ok) throw new Error('refused')
    expect(done.effect.perStimulus).toEqual([{ stimulus: 0, before: 0, after: 1 }])
    expect(done.effect.keys.gained).toHaveLength(1)
    expect(library.items().find(a => a.name === 'B')?.countBy).toBe('outline')
    expect(library.numbers(0).aois.get('B')?.fixations).toBe(1)
  })

  it('a delete says where its fixations go', () => {
    const { library } = setup()
    const outcome = library.preview({ kind: 'deleteAoi', aoi: 'A' })
    if (!outcome.ok) throw new Error('refused')
    expect(outcome.effect.flow?.goes).toEqual({ total: 1, rows: [{ kind: 'no-aoi', name: 'No AOI', fixations: 1 }], overlap: false })
    expect(outcome.focus.screen).toEqual({ kind: 'list' })
  })
})

describe('doing', () => {
  it('creates an AOI from a drawn shape as one undo step, and undo names it and returns to it', () => {
    const { library } = setup()
    const before = library.version
    const color = library.newColor()
    expect(run(library, { kind: 'create', name: 'Logo', stimulus: 0, part: stillTrack(box(40, 40, 20, 20)) })).toBe('shown: New AOI')
    expect(library.version).toBeGreaterThan(before)
    expect(library.items().map(a => [a.name, a.color, a.countBy])).toEqual([
      ['A', '#ff0000', 'given'],
      ['B', '#00ff00', 'given'],
      ['Logo', color, 'outline'],
    ])
    expect(library.numbers(0).aois.get('Logo')?.fixations).toBe(1)
    expect(library.history.undoHead() !== null).toBe(true)
    expect(library.history.undo()).toMatchObject({ label: 'New AOI', library: 'aois', focus: { screen: { kind: 'list' }, stimulus: null, selected: null, time: null, flash: null } })
    expect(library.items().map(a => a.name)).toEqual(['A', 'B'])
    const redone = library.history.redo()?.focus ?? null
    expect(redone === null ? null : library.focusOf(redone)?.screen).toEqual({ kind: 'aoi', name: 'Logo' })
    expect(library.items().map(a => a.name)).toEqual(['A', 'B', 'Logo'])
    // A taken name is refused: the outline goes to that AOI by Add outline.
    expect(run(library, { kind: 'create', name: 'Logo', stimulus: 0, part: stillTrack(box(0, 0, 5, 5)) })).toBe('refused: Logo is taken.')
    expect(library.outlines(0, 'Logo')).toHaveLength(1)
  })

  it('has nothing to undo or redo on a fresh study', () => {
    const { library } = setup()
    expect(library.history.undoHead() !== null).toBe(false)
    expect(library.history.redoHead() !== null).toBe(false)
    expect(library.history.undo()).toBeNull()
    expect(library.history.redo()).toBeNull()
  })

  it('says what each outline edit was, with its time, and undoes it', () => {
    const { library } = setup()
    library.apply({ kind: 'setCountBy', aoi: 'B', countBy: 'outline' })
    library.apply(add('B', stillTrack(box(0, 0, 20, 20))))
    expect(run(library, edit('B', { kind: 'keyframe', timeUs: 9_400_000, shape: null }))).toBe('shown: Add keyframe')
    expect(run(library, edit('B', { kind: 'hold', timeUs: 9_400_000, hold: true }))).toBe('shown: Hold')
    expect(run(library, edit('B', { kind: 'hide', timeUs: 5_000_000, toUs: 30_000_000 }))).toBe('shown: Hide')
    expect(library.numbers(0).aois.get('B')?.fixations).toBe(1)
    // An edit that changes nothing is refused and records nothing.
    expect(run(library, edit('B', { kind: 'hold', timeUs: 9_400_000, hold: true }))).toMatch(/^refused: /)
    expect(run(library, edit('B', { kind: 'remove' }))).toBe('Outline 1 deleted.')
    expect(library.outlines(0, 'B')).toEqual([])
    library.history.undo()
    expect(library.outlines(0, 'B')).toHaveLength(1)
  })

  it('an outline saved for an AOI that counts the file marks says what still counts', () => {
    const { library } = setup(gathered())
    expect(run(library, { kind: 'addOutline', aoi: 'A', stimulus: 0, part: stillTrack(box(0, 0, 20, 20)) })).toBe('shown: Add outline')
  })

  it('copies one outline as it is, keyframes and hidden times too, beside what is there; the same outline twice is skipped', () => {
    const data = dataset()
    data.stimuli = tableOfRows([['S0', 'Scene'], ['S1', 'Other']])
    // Outlines sit on media: Other has its own picture.
    data.media = mediaTable([{ stimulus: 0, width: 100, height: 100 }, { stimulus: 1, width: 100, height: 100 }])
    // The second stimulus declares no AOI: nothing to add.
    const { library } = setup(data)
    library.apply({ kind: 'create', name: 'Logo', stimulus: 0, part: stillTrack(box(0, 0, 20, 20)) })
    const moving = trackOf([key(0, box(0, 0, 10, 10)), key(1_000_000, box(50, 0, 10, 10))], [2_000_000, 3_000_000])
    library.apply(add('Logo', moving))
    expect(run(library, { kind: 'copyOutline', aoi: 'Logo', from: 0, part: 1, to: [1] })).toBe('Outline 2 copied to 1 stimulus.')
    expect(library.outlines(1, 'Logo').map(plain)).toEqual([plain(moving)])
    expect(library.items().find(a => a.name === 'Logo')?.outlined).toEqual([0, 1])
    // Copied again from Outline 1: the copy goes beside what Other had.
    expect(run(library, { kind: 'copyOutline', aoi: 'Logo', from: 0, part: 0, to: [1] })).toBe('Outline 1 copied to 1 stimulus.')
    expect(library.outlines(1, 'Logo').map(plain)).toEqual([plain(moving), plain(stillTrack(box(0, 0, 20, 20)))])
    // Other has both already: a copy would stack the same outline, so it is refused and records nothing (a tick always means a change).
    const steps = library.history.undoLabel()
    expect(run(library, { kind: 'copyOutline', aoi: 'Logo', from: 0, part: 1, to: [1] })).toBe('refused: That stimulus has this outline already.')
    expect(library.history.undoLabel()).toBe(steps)
    expect(library.outlines(1, 'Logo')).toHaveLength(2)
    // Undo takes back exactly what the copy added.
    library.history.undo()
    expect(library.outlines(1, 'Logo').map(plain)).toEqual([plain(moving)])
    expect(library.outlines(0, 'Logo')).toHaveLength(2)
    expect(run(library, { kind: 'copyOutline', aoi: 'Logo', from: 0, part: 5, to: [1] })).toBe('refused: Outline 6 is gone.')
  })

  it('moves one outline as it is, keyframes and hidden times too, to a new AOI or after the outlines of another; one undo step each', () => {
    const { library } = setup()
    const still = stillTrack(box(0, 0, 20, 20))
    library.apply({ kind: 'create', name: 'Logo', stimulus: 0, part: still })
    const moving = trackOf([key(0, box(0, 0, 10, 10)), key(1_000_000, box(50, 0, 10, 10))], [2_000_000, 3_000_000])
    library.apply(add('Logo', moving))
    expect(run(library, { kind: 'moveOutline', aoi: 'Logo', stimulus: 0, part: 1, to: 'Sign' })).toBe('shown: Move')
    expect(library.outlines(0, 'Logo').map(plain)).toEqual([plain(still)])
    expect(library.outlines(0, 'Sign').map(plain)).toEqual([plain(moving)])
    expect(library.items().find(a => a.name === 'Sign')?.countBy).toBe('outline')
    // Into an AOI that has outlines there: after them.
    expect(run(library, { kind: 'moveOutline', aoi: 'Logo', stimulus: 0, part: 0, to: 'Sign' })).toBe('shown: Move')
    expect(library.outlines(0, 'Sign').map(plain)).toEqual([plain(moving), plain(still)])
    expect(library.outlines(0, 'Logo')).toEqual([])
    expect(run(library, { kind: 'moveOutline', aoi: 'Sign', stimulus: 0, part: 0, to: 'sign' })).toBe('refused: Outline 1 is in Sign already.')
    library.history.undo()
    expect(library.outlines(0, 'Logo').map(plain)).toEqual([plain(still)])
    library.history.undo()
    expect(library.outlines(0, 'Logo').map(plain)).toEqual([plain(still), plain(moving)])
    expect(library.items().some(a => a.name === 'Sign')).toBe(false)
  })

  it('switches what an AOI counts, saying the reach', () => {
    const { library } = setup(gathered())
    library.apply(add('B', stillTrack(box(0, 0, 20, 20))))
    expect(run(library, { kind: 'setCountBy', aoi: 'B', countBy: 'outline' })).toBe('shown: Counting switch')
    expect(library.numbers(0).aois.get('B')?.fixations).toBe(1)
    expect(run(library, { kind: 'setCountBy', aoi: 'B', countBy: 'given' })).toBe('shown: Counting switch')
    expect(library.numbers(0).aois.get('B')?.fixations).toBe(0)
  })

  it('moves an imported name into an AOI of its own, previewed first, as one undo step', () => {
    const { library } = setup(gathered())
    const color = library.newColor()
    const preview = library.preview({ kind: 'movePart', part: 'logo', from: 'A', to: 'logo' })
    if (!preview.ok) throw new Error('refused')
    expect(preview.effect.keys.lost).toEqual([1])
    expect(library.numbers(0).aois.get('A')?.fixations).toBe(2)
    expect(run(library, { kind: 'movePart', part: 'logo', from: 'A', to: 'logo' })).toBe('Moved logo to logo.')
    // The new AOI sits right after the one it left.
    expect(library.items().map(a => [a.name, a.countBy])).toEqual([
      ['A', 'given'],
      ['logo', 'given'],
      ['B', 'given'],
    ])
    expect(library.items()[1].color).toBe(color)
    expect(library.numbers(0).aois.get('A')?.fixations).toBe(1)
    expect(library.numbers(0).aois.get('logo')?.fixations).toBe(1)
    library.history.undo()
    expect(library.items().map(a => a.name)).toEqual(['A', 'B'])
    expect(library.numbers(0).aois.get('A')?.fixations).toBe(2)
  })

  it('a deleted AOI leaves its imported names in No AOI, and Make it its own brings them back with their fixations', () => {
    const { library } = setup()
    expect(library.parts(null)).toEqual([])
    library.apply({ kind: 'deleteAoi', aoi: 'A' })
    expect(library.parts(null)).toEqual([{ name: 'a-file', file: true, drawn: false, stimuli: 1, fixations: 1, outlines: 0 }])
    expect(library.numbers(null).noAoi.fixations).toBe(2)
    expect(run(library, { kind: 'movePart', part: 'a-file', from: null, to: 'A' })).toBe('Moved a-file to A.')
    expect(library.numbers(null).aois.get('A')?.fixations).toBe(1)
    expect(library.numbers(null).noAoi.fixations).toBe(1)
    expect(library.parts(null)).toEqual([])
  })

  it('moves an imported name into another AOI; one already there is refused and records nothing', () => {
    const { library } = setup(gathered())
    expect(run(library, { kind: 'movePart', part: 'logo', from: 'A', to: 'B' })).toBe('Moved logo to B.')
    expect(library.numbers(0).aois.get('B')?.fixations).toBe(1)
    library.history.undo()
    expect(run(library, { kind: 'movePart', part: 'a-file', from: 'A', to: 'A' })).toBe('refused: a-file is in A already.')
    expect(library.history.redoHead() !== null).toBe(true)
  })

  it('renames everywhere, refuses a taken name, joins, and separates one stimulus', () => {
    const { library } = setup()
    expect(run(library, { kind: 'rename', id: id(library, 'A'), to: 'Head' })).toBe('shown: Rename')
    expect(run(library, { kind: 'rename', id: id(library, 'Head'), to: 'B' })).toBe('refused: B is taken.')
    // An imported name another AOI gathers is taken too.
    expect(run(library, { kind: 'rename', id: id(library, 'Head'), to: 'b-file' })).toBe('refused: b-file is taken.')
    expect(run(library, { kind: 'rename', id: id(library, 'Head'), to: 'HEAD' })).toBe('shown: Rename')
    expect(run(library, { kind: 'join', ids: [id(library, 'HEAD')], into: id(library, 'B') })).toBe('HEAD joined into B.')
    expect(library.items().map(a => a.name)).toEqual(['B'])
    expect(library.numbers(0).aois.get('B')?.fixations).toBe(1)
    library.history.undo()
    library.history.undo()
    expect(run(library, { kind: 'separate', aoi: 'Head', stimulus: 0, name: 'Face' })).toBe('Face created on Scene.')
    expect(library.items().find(a => a.name === 'Face')?.color).toBe(DEFAULT_AOI_COLORS[0])
    expect(library.fileNames('Face')).toEqual(new Map([[0, ['a-file']]]))
  })

  it('recolours, reorders, renames or joins by name and deletes', () => {
    const { library, bus, toasts } = setup()
    expect(run(library, { kind: 'recolor', aoi: 'A', color: '#123456' })).toBe('shown: Colour change')
    expect(run(library, { kind: 'reorder', ids: [id(library, 'B'), id(library, 'A')] })).toBe('shown: Change order')
    expect(run(library, { kind: 'reorder', ids: [id(library, 'A'), id(library, 'B')] })).toBe('shown: Change order')
    expect(library.history.undoLabel()).toBe('Undo change order')
    expect(run(library, { kind: 'reorder', ids: [id(library, 'A'), id(library, 'B')] })).toBe('refused: Already in this order.')
    expect(run(library, { kind: 'rename-names', find: 'a', to: 'Face' })).toBe('1 AOI renamed.')
    expect(library.items().map(a => a.name)).toEqual(['Face', 'B'])
    expect(run(library, { kind: 'rename-names', find: 'f*', to: 'B' })).toBe('1 AOI renamed into 1.')
    // The library's steps carry the prepare source: the bus raises no toast of its own for them.
    expect(bus.history.lastUndoCommand?.source).toMatch(/^((undo|redo)\.)?prepare\.aoiLibrary$/)
    library.history.undo()
    library.history.redo()
    expect(toasts.addSuccess).not.toHaveBeenCalled()
    expect(library.items().map(a => a.name)).toEqual(['B'])
    expect(run(library, { kind: 'deleteAoi', aoi: 'B' })).toBe('B deleted.')
    expect(library.items()).toEqual([])
    library.history.undo()
    expect(library.items().map(a => a.name)).toEqual(['B'])
  })

  it('a selection change edits that selection only; members of a deleted AOI stay for its Undo', () => {
    const { library, engine } = setup()
    const groups = () => engine.metadata?.aois.groups.map(g => ({ id: g.id, name: g.name, members: [...g.members] }))
    expect(run(library, { kind: 'selection', edit: { kind: 'create', id: 1, name: 'Kept', rows: [id(library, 'A'), id(library, 'B')] }, undoLabel: 'New selection' })).toBe('shown: New selection')
    const kept = groups()?.[0]
    expect(kept?.members).toHaveLength(2)
    const [a, b] = kept?.members ?? []
    expect(run(library, { kind: 'deleteAoi', aoi: 'B' })).toBe('B deleted.')
    expect(library.selections()).toEqual([{ id: 1, name: 'Kept', rows: [id(library, 'A')], absent: [] }])
    expect(run(library, { kind: 'selection', edit: { kind: 'create', id: 2, name: 'New', rows: [id(library, 'A')] }, undoLabel: 'New selection' })).toBe('shown: New selection')
    expect(run(library, { kind: 'selection', edit: { kind: 'rename', id: 2, name: 'Renamed' }, undoLabel: 'Rename selection' })).toBe('shown: Rename selection')
    expect(groups()).toEqual([
      { id: 1, name: 'Kept', members: [a, b] },
      { id: 2, name: 'Renamed', members: [a] },
    ])
    // Its own rename and new members keep the deleted AOI too, by id, for the delete's Undo: a group holds AOIs, not names.
    expect(run(library, { kind: 'selection', edit: { kind: 'rename', id: 1, name: 'Still' }, undoLabel: 'Rename selection' })).toBe('shown: Rename selection')
    expect(run(library, { kind: 'selection', edit: { kind: 'members', id: 1, rows: [], absent: [] }, undoLabel: 'Change members' })).toBe('shown: Change members')
    expect(groups()?.[0]).toEqual({ id: 1, name: 'Still', members: [b] })
  })

  it('keeps selections and No AOI; a taken name is refused', () => {
    const { library } = setup()
    const both = { id: 1, name: 'Both', rows: [id(library, 'A'), id(library, 'B')], absent: [] }
    expect(run(library, { kind: 'selection', edit: { kind: 'create', ...both }, undoLabel: 'New selection' })).toBe('shown: New selection')
    expect(library.selections()).toEqual([both])
    expect(run(library, { kind: 'selection', edit: { kind: 'create', id: 2, name: 'both', rows: [] }, undoLabel: 'New selection' })).toBe('refused: both is taken.')
    expect(run(library, { kind: 'selection', edit: { kind: 'members', id: 1, rows: [id(library, 'A')], absent: [] }, undoLabel: 'Change members' })).toBe('shown: Change members')
    expect(run(library, { kind: 'selection', edit: { kind: 'rename', id: 1, name: 'One' }, undoLabel: 'Rename selection' })).toBe('shown: Rename selection')
    expect(library.selections()).toEqual([{ id: 1, name: 'One', rows: [id(library, 'A')], absent: [] }])
    expect(run(library, { kind: 'selection', edit: { kind: 'delete', id: 1 }, undoLabel: 'Delete One' })).toBe('shown: Delete One')
    expect(library.selections()).toEqual([])
    expect(run(library, { kind: 'renameNoAoi', name: 'Elsewhere', color: '#000000' })).toBe('shown: Rename')
    expect(run(library, { kind: 'renameNoAoi', name: 'Elsewhere', color: '#111111' })).toBe('shown: Colour change')
    expect(run(library, { kind: 'renameNoAoi', name: 'A', color: '#111111' })).toBe('refused: A is taken.')
    expect(library.noAoi()).toEqual({ name: 'Elsewhere', color: '#111111' })
  })

  it('refuses every AOI change on a file that requires a newer GazePlotter', () => {
    const { library } = setup({ ...dataset(), flags: { features: ['x'], requires: ['x'] } })
    expect(run(library, { kind: 'recolor', aoi: 'A', color: '#000000' })).toBe(`refused: ${AOIS_READ_ONLY}`)
    expect(run(library, { kind: 'movePart', part: 'a-file', from: 'A', to: 'a-file' })).toBe(`refused: ${AOIS_READ_ONLY}`)
    expect(library.items()[0].color).toBe('#ff0000')
  })
})

describe('fixations on a playing video', () => {
  // A 100 x 100 px video starting 1 s into the recording. Fixations last up
  // to 8 s and overlap within a participant; some carry no gaze point. A is
  // marked in the file; B counts a moving outline, so a dot's AOI depends on
  // the window. Windows and keys are on the cell clock.
  const video = mediaTable([{ stimulus: 0, kind: 'video', name: 'scene.mp4', width: 100, height: 100, startUs: 1_000_000, frameUs: 10000, frameSource: 'measured' }])

  function playing() {
    const data = makeDataType([], {
      stimuli: tableOfRows([['S0', 'Scene']]),
      participants: tableOfRows([['P0'], ['P1'], ['P2']]),
      ...aoisFromRows(
        [[['a-file', 'A', '#ff0000'], ['b-file', 'B', '#00ff00']]],
        [],
        evidenceOf(
          [
            [
              [[900, 5000, 0], [1200, 1300, 0, 0], [1250, 1400, 0], [3000, 3100, 0], [6000, 6100, 0]],
              [[800, 1100, 0], [1100, 9100, 0], [9200, 9300, 0]],
              [[2000, 2400, 0], [2100, 2200, 0], [2150, 2600, 0, 0]],
            ],
          ],
          [
            [
              [[10, 10], [50, 50], null, [500, 500], [30, 10]],
              [[20, 10], [60, 10], [70, 20]],
              [[5, 5], null, [15, 15]],
            ],
          ]
        )
      ),
      media: video,
    })
    const made = setup(data)
    made.library.apply(add('B', trackOf([key(1_000_000, box(0, 0, 40, 40)), key(9_000_000, box(60, 0, 40, 40))])))
    made.library.apply({ kind: 'setCountBy', aoi: 'B', countBy: 'outline' })
    return made
  }

  /** The whole-stimulus scan the windowed read replaced, as the reference: row, x, y (single precision, as stored) and countsIn. */
  function scanned(engine: DataEngine, fromUs: number, toUs: number): number[][] {
    const meta = engine.metadata
    const cells = engine.cells
    const hits = engine.hits
    if (!meta || !cells?.x || !cells.y || !hits) return []
    const transform = transformOf(video.shown(video.mediumAt(0, SHARED), video.mappingAt(0, SHARED), null))
    const remap = hits.remap(0)
    const isCategory = meta.aois.list.map(entry => entry.keeps.length > 0)
    const rowHits = new RowHits()
    const out: number[][] = []
    for (let p = 0; p < cells.participantCount; p++) {
      const { startIndex, endIndex } = cells.fixationRange(0, p)
      const r0 = cells.rowStart(0, p)
      for (let k = startIndex; k < endIndex; k++) {
        const row = cells.fixationIndex[k]
        if (Number.isNaN(cells.x[row]) || Number.isNaN(cells.y[row])) continue
        const t0Us = cells.startMs[row] * US_PER_MS
        const t1Us = cells.endMs[row] * US_PER_MS
        if (t1Us <= fromUs || t0Us >= toUs) continue
        const midMs = (Math.max(t0Us, fromUs) + Math.min(t1Us, toUs)) / 2 / US_PER_MS
        rowHits.resolve(hits.block(0, p), row - r0, remap, midMs - 1e-6, midMs + 1e-6, cells.startMs[row], cells.endMs[row])
        let dot = rowHits.count === 0 && rowHits.label === OUTSIDE ? OUTSIDE : -1
        let category = -1
        for (let j = 0; j < rowHits.count; j++) {
          const slot = rowHits.slots[j]
          if (isCategory[slot]) {
            if (category < 0 || slot < category) category = slot
          } else if (dot < 0 || slot < dot) dot = slot
        }
        if (dot === -1) dot = category
        out.push([row, Math.fround(gazeToMediumX(transform, cells.x[row])), Math.fround(gazeToMediumY(transform, cells.y[row])), dot])
      }
    }
    return out
  }

  it('shows at each frame exactly what a scan of every fixation shows', () => {
    const { engine, library } = playing()
    const frameUs = 10_000
    let seen = 0
    const kinds = new Set<number>()
    for (let t = 500_000; t < 10_000_000; t += 37_000) {
      const shown = dotsOf(library.fixations(0, t, t + frameUs))
      expect(shown).toEqual(scanned(engine, t, t + frameUs))
      seen += shown.length
      for (const d of shown) kinds.add(d[3])
    }
    // Long and overlapping fixations, and every kind of dot, were shown.
    expect(seen).toBeGreaterThan(300)
    expect([...kinds].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1])
  })

  it('refills two tables in turn from frame to frame, growing their columns only when full', () => {
    const { library } = playing()
    const first = library.fixations(0, 1_000_000, 1_010_000)
    const columns = first.x
    const second = library.fixations(0, 1_010_000, 1_020_000)
    expect(second).not.toBe(first)
    expect(library.fixations(0, 1_020_000, 1_030_000)).toBe(first)
    expect(first.x).toBe(columns)
    expect(first.count).toBeGreaterThan(0)
  })

  it('keeps one table of every fixation for reads without a window', () => {
    const { library } = playing()
    const all = library.fixations(0)
    expect(all.count).toBe(9)
    library.fixations(0, 0, 10_000)
    expect(library.fixations(0)).toBe(all)
  })
})
