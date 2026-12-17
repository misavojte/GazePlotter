import { describe, expect, it } from 'vitest'
import { ingest } from '../src/lib/data/ingest/ingest'
import { IngestJob } from '../src/lib/data/ingest/kernel/job'
import type { IngestResult } from '../src/lib/data/ingest/kernel/result'
import { blobSource } from '../src/lib/data/ingest/kernel/source'
import { FORMAT_REGISTRY } from '../src/lib/data/ingest/formats/registry'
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
import { valuesOf, variablesOf } from './helpers/variables'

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
    expect(warnings).toEqual(['P0 here and Q in b.gazeplotter are one participant: both are named P0.'])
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

  it('gives selections of one name in other capitals a number, and keeps an equal one once', async () => {
    const a = people(['A'], [{ id: 1, name: 'Group', members: [0] }])
    const b = makeDataType([[[[0, 100, 0, 0]], []]], {
      participants: tableOfRows([['new', 'B'], ['id0', 'A']]),
      participantsSelections: [{ id: 1, name: 'group', members: [0] }, { id: 2, name: 'GROUP', members: [1] }],
    })
    const { data } = await combine(a, b)
    expect(selections(data)).toEqual([['Group', [0]], ['group (2)', [1]]])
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

describe('names given in the files', () => {
  /** One recording per [participant row, stimulus row, length]; rows as `[name in the file, name shown]`. */
  const study = (stimuli: string[][], participants: string[][], recordings: [p: number, s: number, ms: number][]) =>
    makeDataType(
      stimuli.map((_, s) => participants.map((_, p) => recordings.filter(r => r[0] === p && r[1] === s).map(r => [0, r[2], 0, 0]))),
      { stimuli: tableOfRows(stimuli), participants: tableOfRows(participants) }
    )
  type Study = ReturnType<typeof study>
  /** Combined in the order given: each file is a day later than the one before it. */
  const combine = async (...files: Study[]) => {
    const { engine, warnings } = await ingest(await Promise.all(files.map((data, i) => workspace(`${'abc'[i]}.gazeplotter`, data, [], `2026-01-0${i + 1}T00:00:00.000Z`))))
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    return { data, warnings }
  }
  /** Who is recorded on what, by the names shown, with each recording's length. */
  const seen = ({ evidence, stimuli, participants }: Study) =>
    evidence.recordings
      .map(r => `${participants.itemName[participants.partItem[r.participant]]} on ${stimuli.itemName[stimuli.partItem[r.sections[0].stimulus]]}: ${evidence.segments.endUs[evidence.segments.rowStart[r.id]] / 1000}`)
      .sort()

  it.each([
    { who: 'the same person', p: 'P01' },
    { who: 'another person', p: 'P02' },
  ])('keeps stimuli renamed apart, recorded by $who', async ({ p }) => {
    const { data, warnings } = await combine(study([['map.png', 'Pre']], [['P01']], [[0, 0, 100]]), study([['map.png', 'Post']], [[p]], [[0, 0, 200]]))
    expect(itemsOf(data.stimuli)).toEqual(['Pre', 'Post'])
    expect(seen(data)).toEqual(['P01 on Pre: 100', `${p} on Post: 200`].sort())
    expect(warnings).toEqual(['map.png is Pre here and Post in b.gazeplotter: kept as two stimuli.'])
  })

  it('gives a recording to the one of two stimuli that has its name', async () => {
    const base = study([['map.png', 'Pre'], ['map.png', 'Post']], [['P01']], [[0, 0, 100], [0, 1, 200]])
    const { data, warnings } = await combine(base, study([['map.png', 'Post']], [['P02']], [[0, 0, 300]]))
    expect(seen(data)).toEqual(['P01 on Post: 200', 'P01 on Pre: 100', 'P02 on Post: 300'])
    expect(warnings).toEqual([])
  })

  it.each([
    { order: 'Pre first', rows: [['map.png', 'Pre'], ['map.png', 'Post']] },
    { order: 'Post first', rows: [['map.png', 'Post'], ['map.png', 'Pre']] },
  ])('keeps a stimulus never renamed apart from two that were, $order', async ({ rows }) => {
    const { data, warnings } = await combine(study([['map.png']], [['P01']], [[0, 0, 100]]), study(rows, [['P02']], [[0, 0, 200], [0, 1, 300]]))
    expect(seen(data)).toEqual(['P01 on map.png: 100', `P02 on ${rows[0][1]}: 200`, `P02 on ${rows[1][1]}: 300`].sort())
    expect(warnings).toEqual([`map.png is map.png here and ${rows[0][1]} and ${rows[1][1]} in b.gazeplotter: kept as three stimuli.`])
  })

  it.each([[[0, 1, 2]], [[0, 2, 1]], [[1, 0, 2]], [[1, 2, 0]], [[2, 0, 1]], [[2, 1, 0]]])('keeps Pre, map.png and Post apart whatever their dates: %j', async order => {
    const files = () => [
      study([['map.png', 'Pre']], [['P01']], [[0, 0, 100]]),
      study([['map.png']], [['P02']], [[0, 0, 200]]),
      study([['map.png', 'Post']], [['P03']], [[0, 0, 300]]),
    ]
    const { data, warnings } = await combine(...order.map(i => files()[i]))
    expect(seen(data)).toEqual(['P01 on Pre: 100', 'P02 on map.png: 200', 'P03 on Post: 300'])
    expect(warnings).toHaveLength(2)
  })

  it('one stimulus where one side renamed it: the base names it, a name lost is said', async () => {
    const plain = () => study([['map.png']], [['P01']], [[0, 0, 100]])
    const named = () => study([['map.png', 'Post']], [['P02']], [[0, 0, 200]])
    const a = await combine(plain(), named())
    expect(seen(a.data)).toEqual(['P01 on map.png: 100', 'P02 on map.png: 200'])
    expect(a.warnings).toEqual(['map.png is named Post in b.gazeplotter. It stays map.png.'])
    const b = await combine(named(), plain())
    expect(seen(b.data)).toEqual(['P01 on Post: 100', 'P02 on Post: 200'])
    expect(b.warnings).toEqual([])
  })

  it('refuses the same person on a stimulus one side renamed, and says what to do', async () => {
    const plain = study([['map.png']], [['P01']], [[0, 0, 100]])
    await expect(combine(plain, study([['map.png', 'Post']], [['P01']], [[0, 0, 200]]))).rejects.toThrow(
      'never twice. If these are two stimuli, rename the stimulus in both files first.'
    )
  })

  it('refuses one study given twice, a stimulus or a person renamed differently', async () => {
    await expect(
      combine(study([['map.png', 'Map']], [['P01']], [[0, 0, 100]]), study([['map.png', 'Map A']], [['P01']], [[0, 0, 100]]))
    ).rejects.toThrow('a.gazeplotter and b.gazeplotter both hold the same recording of P01, on Map and on Map A: a recording is joined to a study once, never twice.')
    await expect(
      combine(study([['map.png']], [['1', 'P01']], [[0, 0, 100]]), study([['map.png']], [['1', 'P1']], [[0, 0, 100]]))
    ).rejects.toThrow('both hold the same recording of P01 and of P1, on map.png: ')
  })

  it('joins a participant joined under another of their names in each file', async () => {
    const one = study([['a'], ['b']], [['P01_pre', 'P01'], ['P01_post', 'P01']], [[0, 0, 100], [1, 1, 200]])
    const other = study([['c'], ['d']], [['P01_pre', 'P01_pre'], ['P01_post', 'P01_pre']], [[0, 0, 300], [1, 1, 400]])
    const { data, warnings } = await combine(one, other)
    expect(itemsOf(data.participants)).toEqual(['P01'])
    expect(seen(data)).toEqual(['P01 on a: 100', 'P01 on b: 200', 'P01 on c: 300', 'P01 on d: 400'])
    expect(warnings).toEqual([])
  })

  it('gives a second recording alone in one file to the person it was joined into', async () => {
    const base = study([['a'], ['b']], [['P07'], ['P07 retake', 'P07']], [[0, 0, 100], [1, 1, 200]])
    const { data, warnings } = await combine(base, study([['c']], [['P07 retake']], [[0, 0, 300]]))
    expect(rowsOf(data.participants)).toEqual([['P07', 'P07'], ['P07 retake', 'P07']])
    expect(seen(data)).toEqual(['P07 on a: 100', 'P07 on b: 200', 'P07 on c: 300'])
    expect(warnings).toEqual([])
  })

  it('keeps two people apart who have one name in the files and two given', async () => {
    const { data, warnings } = await combine(study([['a']], [['1', 'P01']], [[0, 0, 100]]), study([['a']], [['1', 'P1']], [[0, 0, 200]]))
    expect(seen(data)).toEqual(['P01 on a: 100', 'P1 on a: 200'])
    expect(warnings).toEqual(['1 is P01 here and P1 in b.gazeplotter: kept as two participants.'])
  })

  it('makes one of two stimuli where one was given the other’s name, and says so, whichever file is the base', async () => {
    const given = () => study([['other.png', 'map.png']], [['P01']], [[0, 0, 100]])
    const plain = () => study([['map.png']], [['P02']], [[0, 0, 200]])
    const a = await combine(given(), plain())
    const b = await combine(plain(), given())
    for (const { data } of [a, b]) expect(itemsOf(data.stimuli)).toEqual(['map.png'])
    expect(a.warnings).toEqual(['other.png here and map.png in b.gazeplotter are one stimulus: both are named map.png.'])
    expect(b.warnings).toEqual(['map.png here and other.png in b.gazeplotter are one stimulus: both are named map.png.'])
  })

  it('says it too where both were given the one name', async () => {
    const { data, warnings } = await combine(study([['a.png', 'Map']], [['P01']], [[0, 0, 100]]), study([['b.png', 'Map']], [['P02']], [[0, 0, 200]]))
    expect([itemsOf(data.stimuli), warnings]).toEqual([['Map'], ['a.png here and b.png in b.gazeplotter are one stimulus: both are named Map.']])
  })

  it('keeps the picture and the saved selections of each stimulus kept apart', async () => {
    const one = (name: string, person: string, ms: number) => {
      const data = study([['map.png', name]], [[person]], [[0, 0, ms]])
      data.media = mediaTable([{ stimulus: 0, name: `${name}.png`, width: 100, height: ms }])
      data.stimuliSelections = [{ id: 1, name: `Only ${name}`, members: [0] }]
      return data
    }
    const { data } = await combine(one('Pre', 'P01', 100), one('Post', 'P01', 200))
    expect(writeMedia(data.media).form.media?.map(([row, , , , , height]) => [data.stimuli.itemName[data.stimuli.partItem[row]], height])).toEqual([['Pre', 100], ['Post', 200]])
    expect(data.stimuliSelections?.map(s => [s.name, s.members.map(row => data.stimuli.itemName[data.stimuli.partItem[row]])])).toEqual([['Only Pre', ['Pre']], ['Only Post', ['Post']]])
  })

  it('counts the participants recordings add, and keeps what combining said', async () => {
    const files = [
      await workspace('a.gazeplotter', study([['map.png', 'Pre']], [['P01']], [[0, 0, 100]]), [], '2026-01-01T00:00:00.000Z'),
      await workspace('b.gazeplotter', study([['map.png', 'Post']], [['P02']], [[0, 0, 200]]), [], '2026-01-02T00:00:00.000Z'),
      new File(['Time,Participant,Stimulus,AOI\n0,Q,map.png,A\n1,Q,map.png,A\n2,P01,other.png,A\n3,P01,other.png,A\n'], 'wave2.csv'),
    ]
    const job = new IngestJob(files.map(f => f.name), FORMAT_REGISTRY, { prompt: async () => '', reportBytes: () => {}, skipBytes: () => {} })
    let result: IngestResult | null = null
    for (const file of files) result = await job.add(blobSource(file.name, file))
    if (result?.kind !== 'workspace') throw new Error('no workspace')
    expect(result.appended?.participants).toBe(1)
    expect(itemsOf(result.data.stimuli)).toEqual(['Pre', 'Post', 'map.png', 'other.png'])
    expect(result.warnings).toEqual([
      'map.png is Pre here and Post in b.gazeplotter: kept as two stimuli.',
      'map.png could be Pre or Post: kept as its own stimulus, map.png.',
    ])
  })
})

describe('variables of the participants', () => {
  type Values = Record<string, Record<string, string>>
  /** People on a stimulus of the file's own, so that one person may be in several files. */
  const file = (name: string, people: string[], values: Values, selections: string[] = []) => {
    const participants = tableOfRows(people.map((person): [string] => [person]))
    const data = makeDataType([people.map(() => [[0, 100, 0, 0]])], {
      stimuli: tableOfRows([[`on ${name}`]]),
      participants,
      participantsSelections: selections.map((selection, i) => ({ id: i + 1, name: selection, members: [0] })),
    })
    return workspace(`${name}.gazeplotter`, { ...data, participantsVariables: variablesOf(participants, values) })
  }
  const combine = async (...files: Promise<File>[]) => {
    const { engine, warnings } = await ingest(await Promise.all(files))
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    return { values: valuesOf(data.participantsVariables, data.participants), data, warnings }
  }

  it('match by name, values too; what the base lacks is filled in, with ids of its own', async () => {
    const { values, data, warnings } = await combine(
      file('a', ['P1', 'P2'], { Group: { P1: 'control' }, Age: { P1: '24' } }),
      file('b', ['P2', 'P3'], { group: { P2: 'Control', P3: 'ASD' }, AGE: { P2: '24.0' }, Sex: { P3: 'f' } })
    )
    expect(values).toEqual({ Group: { P1: 'control', P2: 'control', P3: 'ASD' }, Age: { P1: '24', P2: '24' }, Sex: { P3: 'f' } })
    expect(warnings).toEqual([])
    const ids = data.participantsVariables.columns.flatMap(c => [c.id, ...c.levels.map(l => l.id)])
    expect(new Set(ids).size).toBe(ids.length)
    expect(Math.max(...ids)).toBeLessThan(data.participantsVariables.next)
  })

  it('a file without variables changes none, on either side', async () => {
    const some = { Group: { P1: 'A' } }
    expect((await combine(file('a', ['P1'], some), file('b', ['P1', 'P2'], {}))).values).toEqual(some)
    expect((await combine(file('a', ['P1', 'P2'], {}), file('b', ['P1'], some))).values).toEqual(some)
  })

  it('the first file\'s value stays, and what differs is named, three at most', async () => {
    const people = Array.from({ length: 7 }, (_, i) => `P0${i + 1}`)
    const all = (value: string, of: string[]) => ({ Group: Object.fromEntries(of.map(person => [person, value])) })
    const seven = await combine(file('a', people, all('A', people)), file('b', people, all('B', people)))
    expect(seven.values).toEqual(all('A', people))
    expect(seven.warnings).toEqual([
      'Group of P01 is A here and B in b.gazeplotter. It stays A.',
      'Group of P02 is A here and B in b.gazeplotter. It stays A.',
      'Group of P03 is A here and B in b.gazeplotter. It stays A.',
      'and 4 more values differ.',
    ])
    const four = people.slice(0, 4)
    expect((await combine(file('a', four, all('A', four)), file('b', four, all('B', four)))).warnings.at(-1)).toBe('and 1 more value differs.')
  })

  it('says when numbers become words, whichever file has the word', async () => {
    const numbers = { Age: { P1: '24' } }
    const words = { Age: { P2: '5 let' } }
    expect((await combine(file('a', ['P1'], numbers), file('b', ['P2'], words))).warnings).toEqual(['Age counts as words now: 5 let in b.gazeplotter is not a number.'])
    expect((await combine(file('a', ['P2'], words), file('b', ['P1'], numbers))).warnings).toEqual(['Age counts as words now: 5 let here is not a number.'])
    expect((await combine(file('a', ['P2'], words), file('b', ['P3'], { Age: { P3: 'old' } }))).warnings).toEqual([])
  })

  it('a variable named like a selection of either file takes a free name, the same in all files', async () => {
    const said = 'Group is also a selection: the variable is named Group (2).'
    const expected = { 'Group (2)': { P1: 'A', P2: 'B' } }
    for (const [inA, inB] of [[['group'], []], [[], ['Group']]]) {
      const { values, warnings, data } = await combine(file('a', ['P1'], { Group: { P1: 'A' } }, inA), file('b', ['P2'], { Group: { P2: 'B' } }, inB))
      expect(values).toEqual(expected)
      expect(warnings).toEqual([said])
      expect(data.participantsSelections.map(s => s.name)).toEqual([...inA, ...inB])
    }
  })

  it('a selection that takes a number passes over a variable\'s name', async () => {
    const { data } = await combine(file('a', ['P1'], { 'Old (2)': { P1: 'A' } }, ['Old']), file('b', ['P2'], {}, ['Old']))
    expect(data.participantsSelections.map(s => s.name)).toEqual(['Old', 'Old (3)'])
    expect(data.participantsVariables.columns.map(c => c.name)).toEqual(['Old (2)'])
  })

  it('people one file joined and the other has apart, with different values: both are named, the first stays', async () => {
    // Each person on a stimulus of their own, so that the two can be one.
    const two = (name: string, participants: PartTable, values: Values) =>
      workspace(`${name}.gazeplotter`, {
        ...makeDataType([[[[0, 100, 0, 0]], []], [[], [[0, 100, 0, 0]]]], { stimuli: tableOfRows([[`${name} 1`], [`${name} 2`]]), participants }),
        participantsVariables: variablesOf(participants, values),
      })
    const { values, warnings } = await combine(
      two('a', tableOfRows([['P1_a', 'P1'], ['P1_b', 'P1']]), {}),
      two('b', tableOfRows([['P1_a'], ['P1_b']]), { Group: { P1_a: 'A', P1_b: 'B' } })
    )
    expect(values).toEqual({ Group: { P1: 'A' } })
    expect(warnings).toEqual(['Group of P1 is A and B in b.gazeplotter. It stays A.'])
  })

  it('recordings added to a study leave every value as it was', async () => {
    const { values, data } = await combine(
      file('a', ['P1', 'P2'], { Group: { P1: 'A', P2: 'B' } }),
      Promise.resolve(new File(['Time,Participant,Stimulus,AOI\n0,P1,new.png,A\n1,P1,new.png,A\n2,P0,new.png,A\n3,P0,new.png,A\n'], 'wave2.csv'))
    )
    expect(values).toEqual({ Group: { P1: 'A', P2: 'B' } })
    expect(itemsOf(data.participants)).toEqual(['P1', 'P2', 'P0'])
  })
})
