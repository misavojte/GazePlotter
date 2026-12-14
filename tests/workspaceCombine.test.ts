import { describe, expect, it } from 'vitest'
import { ingest } from '../src/lib/data/ingest/ingest'
import { workspaceFile } from './helpers/workspaceFile'
import { evidenceOf, nestedPointsOf, stimulusRows } from './helpers/evidenceFixtures'
import type { FileMetadataType } from '../src/lib/data/ingest/types'
import type { StoredSelection } from '../src/lib/data/types'
import { makeDataType, nestedSegments } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import type { PartTable } from '../src/lib/data/parts/table'
import { writeMedia } from '../src/lib/data/media/table'
import { mediaTable } from './helpers/media'
import { aoisFromRows } from './helpers/aoiTable'
import { trackOf } from '../src/lib/data/aois/outlines'
import { box, key } from './helpers/outlines'
import { maskOf } from '$lib/data/capabilities'

/** Each part's name, and the name of the item it counts for. */
const rowsOf = (table: PartTable) => Array.from({ length: table.partIds }, (_, p) => [table.partName[p], table.itemName[table.partItem[p]]])
/** The item names in order. */
const itemsOf = (table: PartTable) => Array.from(table.order, id => table.itemName[id])

const workspace = (name: string, data: ReturnType<typeof makeDataType>, gridItems: object[] = [], parseDate?: string) => {
  const reads = parseDate ? [{ status: 'success', fileNames: [`${name}.tsv`], fileSizes: [1], parseDate } as FileMetadataType] : []
  return workspaceFile(data, gridItems, reads, name)
}

// First collection: P0 on S0, looking at AOI 'A'.
const first = () =>
  makeDataType([[[[0, 100, 0, 0]]]], {
    participantsSelections: [{ id: 1, name: 'Group', members: [0] }],
  })

// Second collection: S0 again (AOIs 'B', 'A' in its own order) plus a new T,
// recorded by a new participant Q who also saccades.
const second = () => {
  const segments = [[[[0, 100, 0, 1], [100, 200, 1, 0]]], [[[0, 50, 0]]]]
  return makeDataType(segments, {
    stimuli: tableOfRows([['S0'], ['T']]),
    participants: tableOfRows([['Q']]),
    categories: tableOfRows([['Fixation', 'Fixation', '#000000'], ['Saccade', 'Saccade', '#888888']]),
    participantsSelections: [{ id: 1, name: 'Group', members: [0] }],
  }, { rows: [[['B', 'B', '#00ff00'], ['A', 'A', '#ff0000']], [['C', 'C', '#0000ff']]] })
}

describe('combining workspaces', () => {
  it('joins two collections: parts match by name, ids remap into the first file', async () => {
    const layout = [{ id: 1, type: 'scarf', x: 0, y: 0, w: 4, h: 4, settings: { stimulusId: 0, hideNoAoi: false } }]
    const { engine, kind, warnings, gridItems } = await ingest([
      await workspace('a.gazeplotter', first(), layout),
      await workspace('b.gazeplotter', second()),
    ])
    const data = engine.toDataType()!

    expect(kind).toBe('workspace')
    expect(warnings).toEqual([])
    expect(gridItems).toEqual(layout)
    expect(rowsOf(data.stimuli)).toEqual([['S0', 'S0'], ['T', 'T']])
    expect(rowsOf(data.participants)).toEqual([['P0', 'P0'], ['Q', 'Q']])
    expect(rowsOf(data.categories)).toEqual([['Fixation', 'Fixation'], ['Saccade', 'Saccade']])
    expect([0, 1].map(s => stimulusRows(data, s).map(r => r[0]))).toEqual([['A', 'B'], ['C']])
    // Each import record keeps its own strings: Q's spans point into the second file's (B, A, C), unchanged.
    expect(nestedSegments(data)).toEqual([
      [[[0, 100, 0, 0]], [[0, 100, 0, 1], [100, 200, 1, 0]]],
      [[], [[0, 50, 0]]],
    ])
    expect(data.evidence.importRecords.map(r => r.labels)).toEqual([['A'], ['B', 'A', 'C']])
    expect(data.aois.list.map(e => e.name)).toEqual(['A', 'B', 'C'])
    // The second 'Group' is a different set of people, so it stays, renamed.
    expect(data.participantsSelections.filter(s => s.name.startsWith('Group'))).toEqual([
      { id: 1, name: 'Group', members: [0] },
      expect.objectContaining({ name: 'Group (2)', members: [1] }),
    ])
  })

  it('places the media: the base keeps its own, a new stimulus brings its own, own screens follow their recording', async () => {
    const base = first()
    base.media = mediaTable([{ stimulus: 0, name: 'base.png', width: 100, height: 100 }])
    const incoming = second()
    // Q's recording on S0 is the second file's recording 0.
    const q = incoming.evidence.recordings.find(r => r.sections.some(s => s.stimulus === 0))
    if (!q) throw new Error('no recording')
    incoming.media = mediaTable([
      { stimulus: 0, name: 'other.png', width: 50, height: 50, region: { x: 1, y: 1, width: 5, height: 5 } },
      { stimulus: 1, name: 'tee.png', width: 20, height: 10 },
      { stimulus: 0, recording: q.id, name: 'own.png', width: 30, height: 30 },
    ])
    const { engine } = await ingest([await workspace('a.gazeplotter', base), await workspace('b.gazeplotter', incoming)])
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    const combinedQ = data.evidence.recordings.find(r => r.participant === 1 && r.sections.some(s => s.stimulus === 0))
    if (!combinedQ) throw new Error('no recording')
    // The base's S0 stays; the incoming S0 picture and its placement are dropped, its file with them.
    expect(writeMedia(data.media).form).toEqual({
      mediaFiles: [['base.png', 'image/png', null], ['tee.png', 'image/png', null], ['own.png', 'image/png', null]],
      media: [
        [0, -1, 0, 0, 100, 100, null, null],
        [1, -1, 1, 0, 20, 10, null, null],
        [0, combinedQ.id, 2, 0, 30, 30, null, null],
      ],
    })
  })

  it('carries each video file\'s frame runs to its combined file', async () => {
    const runs = (stepUs: number) => ({ startUs: Float64Array.of(0, 5 * stepUs), stepUs: Float64Array.of(stepUs, stepUs), count: Uint32Array.of(4, 9) })
    const base = first()
    base.media = mediaTable([{ stimulus: 0, kind: 'video', name: 'base.mp4', width: 100, height: 100, frames: runs(1000) }])
    const incoming = second()
    const q = incoming.evidence.recordings.find(r => r.sections.some(s => s.stimulus === 0))
    if (!q) throw new Error('no recording')
    incoming.media = mediaTable([
      { stimulus: 0, recording: q.id, kind: 'video', name: 'own.mp4', width: 30, height: 30, frames: runs(3000) },
      { stimulus: 1, kind: 'video', name: 'tee.mp4', width: 20, height: 10, frames: runs(2000) },
    ])
    const { engine } = await ingest([await workspace('a.gazeplotter', base), await workspace('b.gazeplotter', incoming)])
    const media = engine.toDataType()?.media
    if (!media) throw new Error('no data')
    const steps = Array.from({ length: media.fileIds }, (_, f) => [media.fileName[f], media.fileFrames[f]?.stepUs[0]])
    expect(steps).toEqual([['base.mp4', 1000], ['own.mp4', 3000], ['tee.mp4', 2000]])
  })

  it('refuses outlines drawn on a picture the base shows at another size', async () => {
    const base = () => ({ ...first(), media: mediaTable([{ stimulus: 0, name: 'base.png', width: 100, height: 100 }]) })
    const drawnOn = (width: number) => {
      const incoming = second()
      incoming.media = mediaTable([{ stimulus: 0, name: 'other.png', width, height: width }])
      const rows = [[['B', 'B', '#00ff00'], ['A', 'A', '#ff0000']], [['C', 'C', '#0000ff']]]
      return { ...incoming, ...aoisFromRows(rows, [], incoming.evidence, { outlines: { 0: { B: [trackOf([key(null, box(10, 10, 10, 10))])] } } }) }
    }
    await expect(ingest([await workspace('a.gazeplotter', base()), await workspace('b.gazeplotter', drawnOn(50))])).rejects.toThrow(
      'a.gazeplotter and b.gazeplotter cannot combine: S0 shows a picture or video of another size or start in each'
    )
    // The same size combines, outlines and all.
    const { engine } = await ingest([await workspace('a.gazeplotter', base()), await workspace('b.gazeplotter', drawnOn(100))])
    expect(engine.toDataType()?.aois.tracks).toHaveLength(1)
  })

  it('keeps coordinates when one file has them: recordings of the other read as none', async () => {
    const withCoordinates = second()
    const segments = [[[[0, 100, 0, 1], [100, 200, 1, 0]]], [[[0, 50, 0]]]]
    withCoordinates.evidence = evidenceOf(segments, [[[[10, 20], null]], [[[30, 40]]]])
    const { engine } = await ingest([await workspace('a.gazeplotter', first()), await workspace('b.gazeplotter', withCoordinates)])
    const { evidence, stimuli, participants } = engine.toDataType()!
    // The recordings of the file with coordinates have gaze positions; the other file's do not.
    const positions = maskOf(['gazePositions'])
    expect(engine.capable(positions)).toBe(true)
    expect(engine.count(positions).trials).toBeLessThan(engine.capabilities.of.trials)
    expect(nestedPointsOf(evidence, stimuli, participants)).toEqual([
      [[null], [[10, 20], null]],
      [[], [[30, 40]]],
    ])
  })

  it('takes the earliest collection as the base, whatever the upload order', async () => {
    const b = second()
    b.participants = tableOfRows([['Q', 'Anna']])
    const { engine } = await ingest([
      await workspace('later.gazeplotter', b, [], '2026-05-30T09:50:10.415Z'),
      await workspace('earlier.gazeplotter', first(), [], '2025-11-03T14:30:44.483Z'),
    ])
    const participants = engine.toDataType()!.participants
    expect(rowsOf(participants)).toEqual([['P0', 'P0'], ['Q', 'Anna']])
    expect(itemsOf(participants)).toEqual(['P0', 'Anna'])
  })

  it('keeps the record of each workspace\'s read, the earliest first, each whole', async () => {
    const later = { status: 'success', fileNames: ['later.tsv'], fileSizes: [7], parseDate: '2026-05-30T09:50:10.415Z', parseDuration: 40, gazePlotterVersion: '1.11.0', clientUserAgent: 'B', warnings: ['Joined q into Q'], parseSettings: { type: 'tobii', encoding: 'utf-8', columnDelimiter: '\t', rowDelimiter: '\n', userInputSetting: '', headerRowId: 0 } } as FileMetadataType
    const earlier = { ...later, fileNames: ['earlier.tsv'], fileSizes: [3], parseDate: '2025-11-03T14:30:44.483Z', parseDuration: 12, clientUserAgent: 'A', warnings: undefined } as FileMetadataType
    const { reads } = await ingest([
      await workspaceFile(second(), [], [later], 'later.gazeplotter'),
      await workspaceFile(first(), [], [earlier], 'earlier.gazeplotter'),
    ])
    expect(reads).toEqual([earlier, later].map(read => JSON.parse(JSON.stringify(read))))
  })

  it('refuses a recording both files hold', async () => {
    await expect(ingest([await workspace('a.gazeplotter', first()), await workspace('b.gazeplotter', first())])).rejects.toThrow(
      'b.gazeplotter and a.gazeplotter both hold P0 on S0'
    )
  })

  it('joins an incoming participant named like a loaded one: items match by name', async () => {
    // Q is shown as P0 and recorded only T, which P0 never saw.
    const b = makeDataType([[], [[[0, 50, 0]]]], { stimuli: tableOfRows([['S0'], ['T']]), participants: tableOfRows([['Q', 'P0']]) })
    const { engine, warnings } = await ingest([await workspace('a.gazeplotter', first()), await workspace('b.gazeplotter', b)])
    const data = engine.toDataType()!
    expect(warnings).toEqual([])
    expect(rowsOf(data.participants)).toEqual([['P0', 'P0'], ['Q', 'P0']])
    expect(itemsOf(data.participants)).toEqual(['P0'])
    // One participant, gathered from both rows.
    expect(engine.cells!.count(0, 0)).toBe(1)
    expect(engine.cells!.count(1, 1)).toBe(1)
    expect(engine.cells!.count(1, 0)).toBe(1)
  })

  it('refuses a join by name that would give one participant two recordings of a stimulus', async () => {
    const b = second()
    b.participants = tableOfRows([['Q', 'P0']])
    await expect(ingest([await workspace('a.gazeplotter', first()), await workspace('b.gazeplotter', b)])).rejects.toThrow(
      'P0 has two recordings of S0 once the files are combined'
    )
  })

  // Recordings uploaded with a study follow the study's name map: its vendor
  // string A counts for Face, so the new recording's A does too, and no AOI A
  // appears. A study is the study wherever it sits in the upload.
  it.each([
    { form: 'a .gazeplotter study first', name: 'a.gazeplotter', studyFirst: true },
    { form: 'a .gazeplotter study last', name: 'a.gazeplotter', studyFirst: false },
  ])('adds recordings to $form, its name map applied first', async ({ name, studyFirst }) => {
    const study = await workspace(name, makeDataType([[[[0, 100, 0, 0]]]], {}, { rows: [[['A', 'Face', '#ff0000']]] }))
    const csv = new File(['Time,Participant,Stimulus,AOI\n0,Q,S0,A\n1,Q,S0,B\n2,Q,S0,B\n'], 'wave2.csv')
    const { engine, kind, appended } = await ingest(studyFirst ? [study, csv] : [csv, study])
    const data = engine.toDataType()!

    expect(kind).toBe('workspace')
    expect(appended?.files.map(f => f.name)).toEqual(['wave2.csv'])
    expect(appended?.bytesRead).toBe(csv.size)
    expect(rowsOf(data.participants)).toEqual([['P0', 'P0'], ['Q', 'Q']])
    expect(data.aois.list.map(e => e.name)).toEqual(['Face', 'B'])
    expect(rowsOf(data.aois.parts)).toEqual([['A', 'Face'], ['B', 'B']])
  })
})

describe('combine selections', () => {
  // Participant i has the name id<i> and shows names[i]; `silent` ones have no recording.
  const people = (names: string[], selections: StoredSelection<number>[] = [], silent: number[] = []) =>
    makeDataType([names.map((_, i) => (silent.includes(i) ? [] : [[0, 100, 0, 0]]))], {
      participants: tableOfRows(names.map((n, i) => [`id${i}`, n])),
      participantsSelections: selections,
    })
  const combine = async (a: ReturnType<typeof people>, b: ReturnType<typeof people>) => {
    const { engine, warnings } = await ingest([await workspace('a.gazeplotter', a), await workspace('b.gazeplotter', b)])
    return { data: engine.toDataType()!, warnings }
  }
  const selections = (data: ReturnType<typeof makeDataType>) => data.participantsSelections.map(s => [s.name, s.members])

  it('suffixes a clashing selection name past a taken "(2)"', async () => {
    const a = people(['A'], [{ id: 1, name: 'Group', members: [0] }, { id: 2, name: 'Group (2)', members: [0] }])
    const b = makeDataType([[[[0, 100, 0, 0]]]], { participants: tableOfRows([['new', 'B']]), participantsSelections: [{ id: 1, name: 'Group', members: [0] }] })
    const { data } = await combine(a, b)
    expect(selections(data)).toEqual([['Group', [0]], ['Group (2)', [0]], ['Group (3)', [1]]])
  })

  it('skips a selection with the same name and members, and keeps a free name bare', async () => {
    const a = people(['A'], [{ id: 1, name: 'Group', members: [0] }])
    // id0 matches A without a recording; id1 is new.
    const b = people(['A', 'B'], [
      { id: 1, name: 'Group', members: [0] },
      { id: 2, name: 'Free', members: [1] },
    ], [0])
    const { data } = await combine(a, b)
    expect(selections(data)).toEqual([['Group', [0]], ['Free', [1]]])
  })
})
