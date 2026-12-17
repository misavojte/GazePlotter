import { fileRows } from '$lib/data/aois/catalog'
import { planAoi, relabelRows } from '$lib/data/aois/plan'
import { rowsOf, setRows } from './helpers/aoiTable'
import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  applyAnalysis,
  exportAnalysis,
  partRows,
  inspect,
  metricInstances,
  metricCatalog,
  metricDetail,
  type Analysis,
} from '$lib/data/analysis'
import { analysisToOperations, applyOperation } from '$lib/data/analysis/operations'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { exportMetrics } from '$lib/data/export/mappers/metrics'
import { ingest } from '$lib/data/ingest/ingest'
import { workspaceFile } from './helpers/workspaceFile'
import { joinPatch, renamePatch } from '$lib/data/parts/library'
import type { PartTable } from '$lib/data/parts/table'
import { CellView } from '$lib/data/engine/cellView'
import { detectJoinOverlap } from '$lib/data/library/overlap'
import type { DataType } from '$lib/data/types'
import { PROJECTION_LEAVES } from '$lib/metrics/core/projection'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfNames, tableOfRows } from './helpers/libraryTables'
import { mediaTable } from './helpers/media'
import { variablesOf } from './helpers/variables'
import { valueConflicts } from '$lib/data/variables/edit'

/** `ids` joined into `into` on one axis, as the app's Join does it. */
const join = (data: DataType, key: 'participants' | 'stimuli', into: number, ids: number[]): DataType => ({
  ...data,
  [key]: data[key].apply(joinPatch(data[key], ids, into, 'lead')),
})
/** An Analysis replayed as its lines, as a study's history and the CLI do it. */
const replay = (data: DataType, analysis: Analysis) => {
  const unmatched: string[] = []
  for (const line of analysisToOperations(analysis)) {
    const done = applyOperation(data, line)
    data = done.data
    unmatched.push(...done.unmatched)
  }
  return { data, unmatched }
}
/** An item renamed, as the app's Rename does it. */
const renamed = (data: DataType, key: 'participants' | 'stimuli', item: number, to: string): DataType => ({
  ...data,
  [key]: data[key].apply(renamePatch(data[key], item, to)),
})
const order = (table: PartTable) => Array.from(table.order)
/** The name each row shows: the name of the item it counts for. */
const shownNames = (table: PartTable) => partRows(table).map(row => row && row[1])

// The headless core runs in this Node environment, which has no DOM: every
// test here is also proof that the path needs none.
expect(typeof document).toBe('undefined')

const GAZE = `Time,Participant,Stimulus,AOI
0,P1,Map_A,Region_1
1,P1,Map_A,Region_1
2,P1,Map_A,Region_2
3,P1,Map_A,
4,P2,Map_A,Region_1
5,P2,Map_A,Region_1
6,P1,Map_B,Region_1
7,P1,Map_B,Region_2
`
const EVENTS = `stimulus,participant,eventName,start,duration
Map_A,P1,click,1,0
Map_A,P2,click,4.5,0.5
`
const file = (name: string, text: string) => new File([text], name)
const DEMO = resolve(__dirname, '../static/data/demo.json')
const demoFile = async () => new File([await readFile(DEMO)], 'demo.json')

// A merge must be disjoint: P0 records on S0 only, P2 on S1 only.
const segments = [
  [[[0, 100, 0, 0]], [[0, 100, 0, 0]], []],
  [[], [[0, 100, 0, 0]], [[0, 100, 0, 0]]],
]
const named = () =>
  makeDataType(segments, {
    participants: tableOfRows([['p01', 'Alice'], ['p02', 'Bob'], ['p03', 'Cara']]),
  })

describe('ingest', () => {
  it('loads a recording with the starter metric library', async () => {
    const { engine, kind, warnings } = await ingest([file('rec.csv', GAZE)])
    expect(kind).toBe('dataset')
    expect(warnings).toEqual([])
    const seen = await inspect(engine)
    expect(seen.participants).toEqual(['P1', 'P2'])
    expect(seen.stimuli.map(s => s.name)).toEqual(['Map_A', 'Map_B'])
    expect(seen.aois).toEqual(['Region_1', 'Region_2'])
    expect(seen.stimuli[1].missing).toEqual(['P2'])
    // No picture or video: no stimulus tells Outside the stimulus apart.
    expect(seen.stimuli.some(s => 'outside' in s)).toBe(false)
    // Nothing these files cannot feed: no event metric without events.
    const instances = metricInstances(engine)
    expect(instances.map(m => m.baseId)).not.toContain('eventCount')
    expect(instances.length).toBeGreaterThan(0)
  })

  it('says which stimuli tell Outside the stimulus apart', async () => {
    // A video of known size on the first stimulus; the recordings have no gaze positions, so a picture would not.
    const engine = new DataEngine()
    engine.loadDataset({ ...named(), media: mediaTable([{ stimulus: 0, kind: 'video', width: 1920, height: 1080 }, { stimulus: 1, width: 1920, height: 1080 }]) })
    expect((await inspect(engine)).stimuli.map(s => s.outside)).toEqual([true, undefined])
  })

  it('annotates the recording with a CSV event file', async () => {
    const { engine } = await ingest([file('rec.csv', GAZE), file('events.csv', EVENTS)])
    const seen = await inspect(engine)
    expect(seen.capabilities.keys.find(k => k.key === 'events')).toMatchObject({ trials: seen.capabilities.of.trials })
    expect(seen.stimuli[0].events).toEqual(['click'])
  })

  it('keeps the events the gaze files bring, a newer file superseding per recording and channel', async () => {
    // A saved workspace that carries its own 'click' channel stands for any
    // gaze file with events (Tobii's Event column, for one).
    const first = await ingest([file('rec.csv', GAZE), file('events.csv', EVENTS)])
    const saved = first.engine.toDataType()
    if (!saved) throw new Error('no data')
    const { engine } = await ingest([
      await workspaceFile(saved),
      file('more.csv', 'stimulus,participant,eventName,start,duration\nMap_A,P1,click,2,0\nMap_A,P2,task,4,2\n'),
    ])
    expect((await inspect(engine)).stimuli[0].events).toEqual(['click', 'task'])
    const [[, click], [, task]] = engine.getEventReader().stimulusJson(0)
    // P1's clicks are the newer file's; P2's stay as the workspace had them.
    expect(click).toEqual([[2, 0], [4.5, 0.5]])
    expect(task).toEqual([[], [4, 2]])
  })

  it('opens a saved workspace with its joins, as the app does', async () => {
    // The file stores which item each row counts for.
    const merged = join(named(), 'participants', 0, [2])
    const { engine, kind } = await ingest([await workspaceFile(merged)])
    expect(kind).toBe('workspace')
    expect((await inspect(engine)).participants).toEqual(['Alice', 'Bob'])
  })

  it('lists the variables of the participants, many values by their range or number', async () => {
    const people = Array.from({ length: 25 }, (_, i) => `P${i + 1}`)
    const data = makeDataType([people.map(() => [[0, 100, 0, 0]])], { participants: tableOfNames(people) })
    const engine = new DataEngine()
    engine.loadDataset(data)
    expect('variables' in (await inspect(engine))).toBe(false)
    const each = (value: (i: number) => string) => Object.fromEntries(people.map((person, i) => [person, value(i)]))
    engine.loadDataset({
      ...data,
      participantsVariables: variablesOf(data.participants, { Group: each(i => (i < 10 ? 'A' : i < 24 ? 'B' : '')), Age: each(i => `${60 - i}`), Code: each(i => `c${i}x`) }),
    })
    expect((await inspect(engine)).variables).toEqual([
      { name: 'Group', type: 'words', values: [{ value: 'A', participants: 10 }, { value: 'B', participants: 14 }], without: 1 },
      { name: 'Age', type: 'number', range: [36, 60], without: 0 },
      { name: 'Code', type: 'words', different: 25, without: 0 },
    ])
  })

  it('exports the metrics table the app exports', async () => {
    const { engine } = await ingest([file('rec.csv', GAZE)])
    const result = await exportMetrics(engine, {
      fileName: 'm',
      participantIds: [0, 1],
      stimulusIds: [0, 1],
      metricInstanceIds: metricInstances(engine).filter(m => m.shape === 'aoi-vector').map(m => m.id).slice(0, 1),
      format: 'long',
    })
    expect(result.rows).toBeGreaterThan(0)
    expect(result.dataContent.split('\n')[0]).toContain('Participant_ID')
  })

  it('lists the metric library', () => {
    expect(metricCatalog().map(m => m.id)).toContain('absoluteTime')
  })

  it('details a metric with an entry that applies as written', () => {
    expect(metricDetail('noSuchMetric')).toBeUndefined()
    for (const { id } of metricCatalog()) {
      const detail = metricDetail(id)!
      // The example is a line that applies as written, and is said back as it is.
      const applied = applyOperation(named(), detail.example)
      expect(applied.unmatched, detail.example).toEqual([])
      expect(applied.normal).toBe(detail.example)
      // Every listed scope, its placeholders filled and its first alternative taken, reads.
      for (const scope of detail.scopes) {
        const words = scope.of
          .split(' | ')[0]
          .replace(/<aoi>|<name>/g, 'A')
          .replace(/(\w+)(?:\|\w+)+/, '$1')
        // It reads; a name it points at (the placeholder A) may be absent from these data, which is said and is not a misreading.
        const unmatched = applyOperation(named(), `metric p = ${id} of ${words}`).unmatched
        expect(unmatched.filter(why => !/^no (AOI|eye-movement type|event channel) A\./.test(why)), `${id} of ${words}`).toEqual([])
      }
    }
    const duration = metricDetail('fixationDuration')!
    expect(duration.statistics).toEqual(['mean', 'median', 'max', 'min'])
    expect(duration.scopes.map(s => s.of)).toEqual(['aoi <aoi>', 'any fixation'])
    expect(metricDetail('timeToFirstFixation')!.windowed).toBe(false)
    expect(metricDetail('fixationCount')!.windowed).toBe('window 1000ms [step 500ms]')
    expect(metricDetail('transitionProbability')!.params[1]).toEqual({
      id: 'step',
      label: 'Step',
      type: 'integer',
      default: 1,
      min: 1,
      max: 10,
    })
  })
})

describe('analysis', () => {
  it('round-trips renames and selections by displayed name: those of one name are one', async () => {
    let source = named()
    setRows(source, rowsOf(source).map((rows, s) => (s === 0 ? [['A', 'Face', '#ff0000']] : rows)))
    // As the app joins: Cara joins Alice, and the two are one.
    source = join(source, 'participants', 0, [2])
    source.participantsSelections = [{ id: 7, name: 'Pair', members: [0, 1] }]
    source.stimuliSelections = [{ id: 3, name: 'First', members: [0] }]

    const analysis = exportAnalysis(source)
    // The whole of a merge is this: two of one name.
    expect(analysis.renames.participants).toEqual([
      { from: 'p01', to: 'Alice' },
      { from: 'p02', to: 'Bob' },
      { from: 'p03', to: 'Alice' },
    ])
    expect(analysis.renames.aois).toEqual({ S0: [{ from: 'A', to: 'Face' }] })
    expect(analysis).not.toHaveProperty('merges')
    expect(analysis.selections.participants).toEqual([{ name: 'Pair', members: ['Alice', 'Bob'] }])

    const fresh = makeDataType(segments, {
      participants: tableOfNames(['p01', 'p02', 'p03']),
    })
    const { data, unmatched } = replay(fresh, analysis)
    expect(unmatched).toEqual([])
    expect(exportAnalysis(data)).toEqual(analysis)
    expect(order(data.participants)).toEqual([0, 1])
    const engine = new DataEngine()
    engine.loadDataset(data)
    expect((await inspect(engine)).participants).toEqual(['Alice', 'Bob'])
  })

  it('replays the shipped demo workspace onto itself without a miss', async () => {
    // The demo stores empty order vectors, which the engine reads as identity.
    const { engine } = await ingest([await demoFile()])
    const data = engine.toDataType()!
    const analysis = exportAnalysis(data)
    expect(analysis.selections.categories).toEqual([{ name: 'Just fixations', members: ['Fixation'] }])
    const applied = replay(data, analysis)
    expect(applied.unmatched).toEqual([])
    // A selection is a set: a line writes its members in the library's order.
    const told = (a: Analysis) => ({
      ...a,
      metrics: a.metrics.map(m => m.id),
      selections: Object.values(a.selections).map(list => list.map(s => [s.name, [...s.members].sort()])),
    })
    expect(told(exportAnalysis(applied.data))).toEqual(told(analysis))
  })

  it('reports every name it cannot find, and guesses none', () => {
    const analysis = exportAnalysis(named())
    analysis.renames.participants.push({ from: 'p09', to: 'Zed' })
    analysis.metrics.push({ ...analysis.metrics[0], id: 'x', baseId: 'noSuchMetric' })
    const { data, unmatched } = applyAnalysis(named(), analysis)
    expect(unmatched).toEqual([
      'no participant p09',
      'metric x: no base metric noSuchMetric',
    ])
    expect(order(data.participants)).toEqual([0, 1, 2])
    expect(data.metricInstances.map(m => m.id)).not.toContain('x')
  })

  it('reads an Analysis that states only what it changes', () => {
    const source = named()
    setRows(source, [
      [['Logo left'], ['Logo right'], ['Text']],
      [['Logo left'], ['Text']],
    ])
    const { data, unmatched } = applyAnalysis(source, {
      schema: 1,
      renames: { aois: { '*': [{ from: 'Logo *', to: 'Logo' }], S1: [{ from: 'Text', to: 'Body' }] } },
      metrics: [{ baseId: 'transitionCount', id: 'switches', params: { mode: 'visit' } }],
    })
    expect(unmatched).toEqual([])
    expect(rowsOf(data)[0].map(row => row[1] || row[0])).toEqual(['Logo', 'Logo', 'Text'])
    expect(rowsOf(data)[1].map(row => row[1] || row[0])).toEqual(['Logo', 'Body'])
    expect(data.metricInstances).toEqual([
      {
        id: 'switches',
        baseId: 'transitionCount',
        params: { mode: 'visit' },
        projection: { kind: 'identity-aoi-pair-matrix' },
        label: 'switches',
      },
    ])
    expect(data.participants).toEqual(source.participants)

    // Without `metrics` the dataset keeps its library.
    expect(applyAnalysis(source, { schema: 1 }).data.metricInstances).toBe(source.metricInstances)
  })

  it('says why a name or a metric was not applied', () => {
    const { data, unmatched } = applyAnalysis(named(), {
      schema: 1,
      renames: { aois: { '*': [{ from: 'Nothing *', to: 'N' }], Nowhere: [] } },
      metrics: [{ baseId: 'visitCount' }, { baseId: 'visitCount' }],
    })
    expect(unmatched).toEqual([
      'no AOI Nothing * in any stimulus',
      'no stimulus Nowhere',
      'metric visitCount: the id is used twice',
    ])
    expect(data.metricInstances.map(m => m.id)).toEqual(['visitCount'])
  })

  it('keeps the selections and the No AOI colour a line does not mention', () => {
    const source = named()
    source.participantsSelections = [{ id: 7, name: 'Pair', members: [0, 1] }]
    source.stimuliSelections = [{ id: 3, name: 'First', members: [0] }]
    const data = ['selection stimuli Second = S1', 'noaoi = Outside'].reduce((d, line) => applyOperation(d, line).data, source)
    expect(data.participantsSelections).toEqual(source.participantsSelections)
    // A new selection takes the next free id: a plot that showed First (3) never shows another.
    expect(data.stimuliSelections).toEqual([...source.stimuliSelections, { id: 4, name: 'Second', members: [1] }])
    expect(data.noAoiTreatment).toEqual({ ...source.noAoiTreatment, displayedName: 'Outside' })
  })

  it('takes a name that holds a * as that name, and lets a named row win over a pattern', () => {
    const source = named()
    setRows(source, [[['Logo*'], ['Logo big'], ['Logo small']], []])
    const aois = (renames: { from: string; to: string }[]) =>
      rowsOf(applyAnalysis(source, { schema: 1, renames: { aois: { S0: renames } } }).data)[0].map(
        row => row[1] || row[0]
      )
    // What the app exports for renaming the one AOI named `Logo*`.
    expect(aois([{ from: 'Logo*', to: 'Star' }])).toEqual(['Star', 'Logo big', 'Logo small'])
    expect(aois([{ from: 'Logo big', to: 'Big' }, { from: 'Logo ?*', to: 'Logo' }])).toEqual([
      'Logo*',
      'Big',
      'Logo small',
    ])
    expect(aois([{ from: 'Logo big', to: 'Big' }, { from: 'Logo *', to: 'Logo' }])).toEqual(['Logo*', 'Big', 'Logo'])
  })

  it('takes patterns as stimulus keys, the stimulus named in full last', () => {
    const source = named()
    setRows(source, [[['A'], ['B']], [['A'], ['B']]])
    const { data, unmatched } = applyAnalysis(source, {
      schema: 1,
      renames: { aois: { S1: [{ from: 'A', to: 'One' }], 'S*': [{ from: 'A', to: 'Any' }], 'T*': [] } },
    })
    expect(rowsOf(data).map(rows => rows.map(row => row[1] || row[0]))).toEqual([
      ['Any', 'B'],
      ['One', 'B'],
    ])
    expect(unmatched).toEqual(['no stimulus T*'])
  })

  it('replays the Analysis of a workspace that has a merge onto that workspace', () => {
    const merged = join(named(), 'participants', 0, [2])
    expect(applyAnalysis(merged, exportAnalysis(merged)).unmatched).toEqual([])
  })

  it('replays an Analysis with merged stimuli, onto the recordings and onto the workspace', () => {
    // One participant per stimulus, so the two stimuli can be one; each has an AOI of its own, renamed.
    const split = () => {
      const data = makeDataType([[[[0, 100, 0, 0]], []], [[], [[0, 100, 0, 0]]]])
      setRows(data, [[['A', 'Ay']], [['B', 'Bee']]])
      return data
    }
    const asOne = (data: ReturnType<typeof split>) => join(data, 'stimuli', 0, [1])
    const merged = asOne(split())
    const analysis = exportAnalysis(merged)
    expect(analysis.renames.stimuli).toEqual([{ from: 'S1', to: 'S0' }])
    // Each of the two lists its own AOIs under its name in the file (`file:` where a stimulus is shown under it).
    expect(analysis.renames.aois).toEqual({ 'file:S0': [{ from: 'A', to: 'Ay' }], S1: [{ from: 'B', to: 'Bee' }] })
    const fresh = split()
    setRows(fresh, [[['A']], [['B']]])
    const replayed = applyAnalysis(fresh, analysis)
    expect(replayed.unmatched).toEqual([])
    expect(order(replayed.data.stimuli)).toEqual([0])
    expect(exportAnalysis(replayed.data)).toEqual(analysis)
    expect(applyAnalysis(merged, analysis).unmatched).toEqual([])
    // Written by hand, one list under the shared name covers all that share it.
    const under = applyAnalysis(fresh, {
      schema: 1,
      renames: { stimuli: [{ from: 'S1', to: 'S0' }], aois: { S0: [{ from: 'B', to: 'Bee' }, { from: 'A', to: 'Ay' }] } },
    })
    expect(under.unmatched).toEqual([])
    // The merged stimulus is S0 and S1: each declares its own strings.
    expect(rowsOf(under.data).flat().map(row => row[1])).toEqual(['Ay', 'Bee'])
    // Two stimuli with an AOI of one name, renamed apart, stay apart through export and replay.
    const same = () => {
      const data = split()
      setRows(data, [[['A', 'Foo']], [['A', 'Bar']]])
      return data
    }
    const apart = exportAnalysis(asOne(same()))
    expect(apart.renames.aois).toEqual({ 'file:S0': [{ from: 'A', to: 'Foo' }], S1: [{ from: 'A', to: 'Bar' }] })
    const bare = same()
    setRows(bare, [[['A']], [['A']]])
    const again = applyAnalysis(bare, apart)
    expect(again.unmatched).toEqual([])
    expect(exportAnalysis(again.data)).toEqual(apart)
    // An AOI the merged stimulus brought, renamed in the workspace and given its file name back by an Analysis.
    const backToFile = applyAnalysis(merged, { schema: 1, renames: { aois: { S1: [{ from: 'B', to: 'B' }] } } })
    expect(backToFile.unmatched).toEqual([])
    expect(rowsOf(backToFile.data).flat().map(row => row[1])).toEqual(['Ay', 'B'])
    // The same on the merged workspace: the shared name covers what was merged into it too.
    const onWorkspace = applyAnalysis(asOne(fresh), { schema: 1, renames: { aois: { S0: [{ from: 'B', to: 'Bee' }, { from: 'A', to: 'Ay' }] } } })
    expect(onWorkspace.unmatched).toEqual([])
    expect(rowsOf(onWorkspace.data).flat().map(row => row[1])).toEqual(['Ay', 'Bee'])
    // A list under a name in the file has the last word over one under the shared name, in whatever order they stand.
    for (const keys of [['S0', 'S1'], ['S1', 'S0']]) {
      const lists = { S0: [{ from: 'B', to: 'Wide' }], S1: [{ from: 'B', to: 'Narrow' }] }
      const both = applyAnalysis(split(), {
        schema: 1,
        renames: { stimuli: [{ from: 'S1', to: 'S0' }], aois: Object.fromEntries(keys.map(k => [k, lists[k as 'S0']])) },
      })
      expect(rowsOf(both.data).flat().map(row => row[1])).toEqual(['Ay', 'Narrow'])
    }
    // A name that no stimulus under the key has is still reported.
    analysis.renames.aois['file:S0'].push({ from: 'Zed', to: 'Z' })
    expect(applyAnalysis(fresh, analysis).unmatched).toEqual(['no AOI Zed in file:S0'])
  })

  it('reports what would do nothing, or leave two things with one name', () => {
    const source = named()
    setRows(source, [[['A'], ['B']], [['A']]])
    const { unmatched, data } = applyAnalysis(source, {
      schema: 1,
      renames: {
        stimuli: [{ from: 'S0', to: 'S1' }],
        participants: [{ from: 'p01', to: 'X' }, { from: 'p01', to: 'Y' }],
        aois: { '*': [{ from: 'A', to: 'No_AOI' }, { from: 'B', to: 'Both' }, { from: 'A', to: 'Both' }] },
      },
    })
    expect(new Set(unmatched)).toEqual(
      new Set([
        'participant p01 is renamed twice',
        'stimuli S0, S1 are not made one stimulus named S1: a participant records on more than one of them ' +
          '(one name joins what was split across files, never repeated sessions); they keep the names they had',
        'AOI in *: A is renamed twice',
        'an AOI cannot be named No_AOI: the table uses that name',
      ])
    )
    // What is reported is not applied: going on leniently computes over the names as they were.
    const names = (rows: (string[] | null)[]) => rows.map(row => row && (row[1] || row[0]))
    expect(shownNames(data.stimuli)).toEqual(shownNames(source.stimuli))
    expect(shownNames(data.participants)).toEqual(shownNames(source.participants))
    expect(rowsOf(data).map(names)).toEqual([['A', 'Both'], ['A']])
    // Grouping AOIs by a shared name is what renames are for.
    expect(applyAnalysis(source, { schema: 1, renames: { aois: { S0: [{ from: 'A', to: 'AB' }, { from: 'B', to: 'AB' }] } } }).unmatched).toEqual([])
  })

  it('exports renames under a stimulus named like an object member', () => {
    const source = makeDataType(segments, { stimuli: tableOfNames(['constructor', 'S1']) })
    setRows(source, rowsOf(source).map((rows, s) => (s === 0 ? [['A', 'Face']] : rows)))
    expect(exportAnalysis(source).renames.aois.constructor).toEqual([{ from: 'A', to: 'Face' }])
  })

  it('exports and replays merges to the same dataset, whatever the names share', () => {
    // Many small studies: four stimuli and four participants, each participant
    // on a stimulus of their own, so that any two can be merged. AOIs overlap in
    // source and displayed names at random. Stimuli and participants are joined
    // as the app joins them, in one step or several, in any order, joins of
    // joins too; and AOIs are renamed after the joins. The exported Analysis must replay onto the
    // merged dataset without changing it, and onto the bare recordings to the
    // same Analysis.
    // A seeded generator in 32-bit arithmetic (mulberry32): the same studies on every run.
    let seed = 20261128
    const random = (n: number) => {
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) % n
    }
    const pick = <T,>(items: T[]) => items[random(items.length)]
    const four = [0, 1, 2, 3]
    let stimulusMerges = 0
    let sameName = 0
    let reused = 0
    let differing = 0
    for (let round = 0; round < 1500; round++) {
      const sources = four.map(() => ['A', 'B', 'C'].filter(() => random(3) > 0)).map(l => (l.length ? l : ['A']))
      // What is known of each participant, the same in the recordings and the merged study.
      const groups = four.map(() => pick(['', '', 'x', 'y']))
      const study = (named: boolean) => {
        const data = makeDataType(four.map(s => four.map(p => (p === s ? [[0, 100, 0, 0]] : []))))
        data.participantsVariables = variablesOf(data.participants, { Group: Object.fromEntries(groups.map((group, p) => [data.participants.itemName[p], group])) })
        const rows = sources.map(list => list.map(name => [name, named ? pick(['', 'A', 'B', 'X', 'Y']) : name]))
        setRows(data, rows)
        return data
      }
      let merged = study(true)
      const bare = study(false)
      if (random(3) === 0) merged = renamed(merged, 'stimuli', 0, 'Map')
      if (random(3) === 0) merged = renamed(merged, 'participants', 0, 'Ann')
      const fold = (axis: 'stimuli' | 'participants', into: number, members: number[]) => {
        const table = merged[axis]
        if (!members.every(id => table.isItem(id)) || !table.isItem(into)) return
        // As the app does it: a Join, refused when two would record on one cell.
        const cells = new CellView(merged.evidence, merged.stimuli, merged.participants, merged.media)
        if (detectJoinOverlap(cells, axis === 'stimuli' ? 'stimulus' : 'participant', into, members).length > 0) return
        if (axis === 'participants' && valueConflicts(merged.participantsVariables, table, [{ ids: members, into }]).length > 0) {
          differing++
          return
        }
        merged = join(merged, axis, into, members)
        if (axis === 'stimuli') stimulusMerges++
        sameName++
      }
      for (let op = random(4); op > 0; op--) {
        const axis = pick(['stimuli', 'stimuli', 'participants'] as const)
        const into = random(3)
        const members = pick([[into + 1], [3, into + 1], [into + 1, 3]]).filter((id, i, all) => id !== into && all.indexOf(id) === i)
        fold(axis, into, members)
      }
      // A name reused: an item takes the name a joined row has in the file.
      for (const axis of ['stimuli', 'participants'] as const) {
        const table = merged[axis]
        const gone = four.filter(id => !table.isItem(id))
        if (gone.length === 0 || random(3) > 0) continue
        const name = table.partName[pick(gone)]
        if (table.itemNamed(name) !== 0xffffffff) continue
        merged = renamed(merged, axis, pick(order(table)), name)
        reused++
      }
      // A rename made after the joins, on any row of any stimulus, through the planner.
      const view = fileRows(merged.aois, merged.evidence, merged.stimuli.partIds)
      const after = view.rows.map(rows => rows.map(row => [...row]))
      for (const id of order(merged.stimuli)) if (random(2) && after[id].length > 0) pick(after[id])[1] = pick(['A', 'X', 'Z'])
      const { aois, metricInstances } = planAoi(merged, relabelRows(merged, view.parts, after)).after
      merged = { ...merged, aois, metricInstances }

      const analysis = exportAnalysis(merged)
      const onMerged = applyAnalysis(merged, analysis)
      expect(onMerged.unmatched, `round ${round}, on the merged dataset`).toEqual([])
      expect([rowsOf(onMerged.data), onMerged.data.aois.list.map(e => e.name)], `round ${round}, aois on the merged dataset`).toEqual([rowsOf(merged), merged.aois.list.map(e => e.name)])
      for (const part of ['stimuli', 'participants'] as const)
        expect([partRows(onMerged.data[part]), order(onMerged.data[part])], `round ${round}, ${part} on the merged dataset`).toEqual([partRows(merged[part]), order(merged[part])])
      const onBare = applyAnalysis(bare, analysis)
      expect(onBare.unmatched, `round ${round}, on the recordings`).toEqual([])
      expect(exportAnalysis(onBare.data), `round ${round}, on the recordings`).toEqual(analysis)
    }
    // The generator does reach what it is for.
    expect(stimulusMerges).toBeGreaterThan(500)
    expect(sameName).toBeGreaterThan(250)
    expect(reused).toBeGreaterThan(150)
    expect(differing).toBeGreaterThan(20)
  }, 30_000)

  it('makes one of those the renames give one name, and of no others', () => {
    // p01 and p03 never record on one stimulus. As the app has it: both are Alice.
    // Bob takes the name the joined participant has in the file.
    const merged = renamed(join(named(), 'participants', 0, [2]), 'participants', 1, 'p03')
    const analysis = exportAnalysis(merged)
    expect(analysis.renames.participants).toEqual([
      { from: 'p01', to: 'Alice' },
      { from: 'p02', to: 'p03' },
      { from: 'p03', to: 'Alice' },
    ])
    const replayed = applyAnalysis(merged, analysis)
    expect(replayed.unmatched).toEqual([])
    expect(replayed.data.participants).toEqual(merged.participants)
    const onRecordings = applyAnalysis(named(), analysis)
    expect(onRecordings.unmatched).toEqual([])
    expect(exportAnalysis(onRecordings.data)).toEqual(analysis)
    expect(order(onRecordings.data.participants)).toEqual([0, 1])

    const apply = (input: Record<string, unknown>) => applyAnalysis(named(), { schema: 1, ...input } as never)
    // Written by hand: one rename is the whole of it. The first in display order takes the other in.
    const byHand = apply({ renames: { participants: [{ from: 'p03', to: 'Alice' }] } })
    expect(byHand.unmatched).toEqual([])
    expect(order(byHand.data.participants)).toEqual([0, 1])
    // Three given one name, two of whom record on one stimulus: not one, and each keeps the name it had.
    const three = apply({ renames: { participants: ['p01', 'p02', 'p03'].map(from => ({ from, to: 'M' })) } })
    expect(three.unmatched).toEqual([
      'participants p01, p02, p03 are not made one participant named M: they record on the same stimulus ' +
        '(one name joins what was split across files, never repeated sessions); they keep the names they had',
    ])
    expect(shownNames(three.data.participants)).toEqual(shownNames(named().participants))
    expect(order(three.data.participants)).toEqual([0, 1, 2])

    // In a workspace where p03 is part of Alice, a rename of p03 alone takes it out, as Make it its own does.
    const zed = applyAnalysis(merged, { schema: 1, renames: { participants: [{ from: 'p03', to: 'Zed' }] } })
    expect(zed.unmatched).toEqual([])
    expect(shownNames(zed.data.participants)).toEqual(['Alice', 'p03', 'Zed'])
    // Out of Alice and into Bob, who records on the same stimulus: refused, and p03 stays part of Alice.
    const bob = applyAnalysis(renamed(merged, 'participants', 1, 'Bob'), { schema: 1, renames: { participants: [{ from: 'p03', to: 'Bob' }] } })
    expect(bob.unmatched).toEqual([
      'participants p02, p03 are not made one participant named Bob: they record on the same stimulus ' +
        '(one name joins what was split across files, never repeated sessions); they keep the names they had',
    ])
    expect(shownNames(bob.data.participants)).toEqual(['Alice', 'Bob', 'Alice'])
    expect(order(bob.data.participants)).toEqual([0, 1])
    // The one it is part of renamed beside it: each goes its own way.
    const swap = applyAnalysis(merged, { schema: 1, renames: { participants: [{ from: 'p01', to: 'Bea' }, { from: 'p03', to: 'Alice' }] } })
    expect(swap.unmatched).toEqual([])
    expect(shownNames(swap.data.participants)).toEqual(['Bea', 'p03', 'Alice'])
    expect(applyAnalysis(merged, { schema: 1, renames: { participants: [{ from: 'p03', to: 'Alice' }] } }).data.participants).toBe(merged.participants)
    // Of two patterns covering it, the later is the one that counts, as when renaming.
    const later = (list: { from: string; to: string }[]) => shownNames(applyAnalysis(merged, { schema: 1, renames: { participants: list } }).data.participants)
    expect(later([{ from: 'p0*', to: 'Q' }, { from: 'p*3', to: 'Alice' }, { from: 'p01', to: 'Alice' }, { from: 'p02', to: 'B' }])).toEqual(['Alice', 'B', 'Alice'])
    expect(later([{ from: 'p*3', to: 'Alice' }, { from: 'p0*', to: 'Q' }, { from: 'p01', to: 'Alice' }, { from: 'p02', to: 'B' }])).toEqual(['Alice', 'B', 'Q'])
    // A name given back as it is in the file leaves no rename.
    const back = applyAnalysis(merged, { schema: 1, renames: { participants: [{ from: 'p02', to: 'p02' }] } })
    expect(exportAnalysis(back.data).renames.participants).not.toContainEqual({ from: 'p02', to: 'p02' })
    // Renaming every row of it is a rename of the one they are part of.
    const whole = applyAnalysis(merged, { schema: 1, renames: { participants: [{ from: 'p01', to: 'Ally' }, { from: 'p03', to: 'Ally' }] } })
    expect(whole.unmatched).toEqual([])
    expect(shownNames(whole.data.participants)).toEqual(['Ally', 'p03', 'Ally'])
    expect(order(whole.data.participants)).toEqual([0, 1])
  })

  it('joins several under one name at once, undoes names it could not join, reads a selection through merges', () => {
    const four = [0, 1, 2, 3]
    // Each participant on a stimulus of their own: any of them can be one.
    const study = () => makeDataType(four.map(s => four.map(p => (p === s ? [[0, 100, 0, 0]] : []))))
    const p = study().participants.partName
    // In whatever order the renames stand, three of one name are one.
    for (const sequence of [[0, 1, 2], [2, 0, 1]]) {
      const joined = applyAnalysis(study(), { schema: 1, renames: { participants: sequence.map(i => ({ from: p[i], to: 'One' })) } })
      expect(joined.unmatched).toEqual([])
      expect(order(joined.data.participants)).toEqual([0, 3])
    }

    // p01 and p02 record on one stimulus: not one, so the name they were to share is not given.
    const refused = applyAnalysis(named(), {
      schema: 1,
      renames: { participants: [{ from: 'p01', to: 'J' }, { from: 'p02', to: 'J' }] },
    })
    expect(refused.unmatched).toEqual([
      'participants p01, p02 are not made one participant named J: they record on the same stimulus ' +
        '(one name joins what was split across files, never repeated sessions); they keep the names they had',
    ])
    expect(shownNames(refused.data.participants)).toEqual(shownNames(named().participants))

    // Two names that cannot be joined, and one renamed to a name that comes back: every one is undone.
    const fourOnOne = () => makeDataType([four.map(() => [[0, 100, 0, 0]])])
    const q = fourOnOne().participants.partName
    const both = applyAnalysis(fourOnOne(), {
      schema: 1,
      renames: { participants: [{ from: q[0], to: 'J' }, { from: q[1], to: 'J' }, { from: q[2], to: 'K' }, { from: q[3], to: 'K' }] },
    })
    expect(both.unmatched.map(line => line.slice(0, 60))).toEqual([
      `participants ${q[0]}, ${q[1]} are not made one participant named J: they record`.slice(0, 60),
      `participants ${q[2]}, ${q[3]} are not made one participant named K: they record`.slice(0, 60),
    ])
    expect(shownNames(both.data.participants)).toEqual(q)
    const comesBack = applyAnalysis(fourOnOne(), {
      schema: 1,
      renames: { participants: [{ from: q[0], to: 'J' }, { from: q[1], to: 'J' }, { from: q[2], to: q[0] }] },
    })
    expect(shownNames(comesBack.data.participants)).toEqual(q)
    expect(comesBack.unmatched.length).toBe(2)
    expect(comesBack.unmatched[1]).toBe(`two participants are left with the name ${q[0]}, not made one: they keep the names they had`)

    // A selection of AOIs that still lists a name no AOI has any more is exported without it, and replays.
    const stale = study()
    stale.aois = planAoi(stale, [{ type: 'group.put', put: [{ id: 1, name: 'Faces', members: ['A', 'Gone'] }], remove: [] }]).after.aois
    expect(exportAnalysis(stale).selections.aois).toEqual([{ name: 'Faces', members: ['A'] }])
    expect(replay(stale, exportAnalysis(stale)).unmatched).toEqual([])

    // A selection made before a join still holds the row: it stands for the item the row counts for now.
    let merged = study()
    const stimulus = merged.stimuli.partName
    merged.stimuliSelections = [{ id: 1, name: 'Sel', members: [1, 3] }]
    setRows(merged, [[['A', 'A']], [['A', 'M']], [['A', 'V']], [['A', 'A']]])
    merged = join(merged, 'stimuli', 0, [1])
    expect(exportAnalysis(merged).selections.stimuli).toEqual([{ name: 'Sel', members: [stimulus[0], stimulus[3]] }])

    // Another stimulus takes the name the joined one has in the file: that one's list is told apart by `file:`.
    merged = renamed(merged, 'stimuli', 2, stimulus[1])
    const analysis = exportAnalysis(merged)
    expect(analysis.renames.aois).toEqual({
      [`file:${stimulus[1]}`]: [{ from: 'A', to: 'M' }],
      [stimulus[1]]: [{ from: 'A', to: 'V' }],
    })
    const replayed = applyAnalysis(merged, analysis)
    expect(replayed.unmatched).toEqual([])
    expect(rowsOf(replayed.data)).toEqual(rowsOf(merged))
    const bare = study()
    setRows(bare, four.map(() => [['A', 'A']]))
    const onRecordings = applyAnalysis(bare, analysis)
    expect(onRecordings.unmatched).toEqual([])
    expect(exportAnalysis(onRecordings.data).renames).toEqual(analysis.renames)
    expect(applyAnalysis(bare, { schema: 1, renames: { aois: { 'file:nothing': [{ from: 'A', to: 'B' }] } } }).unmatched).toEqual([
      'no stimulus file:nothing (file: is followed by a name in the file)',
    ])
  })

  it('reads an older Analysis, where two given one name came with a merge of that name, by the names alone', () => {
    // p01 and p03 never record on one stimulus: Cara is Alice under another name in the file.
    const older = { schema: 1 as const, renames: { participants: [{ from: 'p01', to: 'Alice' }, { from: 'p03', to: 'Alice' }] } }
    const { data, unmatched } = applyAnalysis(named(), older)
    expect(unmatched).toEqual([])
    expect(order(data.participants)).toEqual([0, 1])
    const now = exportAnalysis(data)
    expect(now.renames.participants).toEqual([
      { from: 'p01', to: 'Alice' },
      { from: 'p02', to: 'Bob' },
      { from: 'p03', to: 'Alice' },
    ])
    expect(applyAnalysis(data, now).unmatched).toEqual([])
    expect(applyAnalysis(data, older).unmatched).toEqual([])
    expect(exportAnalysis(applyAnalysis(named(), now).data)).toEqual(now)
  })

  it('does not make one of those who record together, naming them, and keeps the other reasons', () => {
    const analysis = exportAnalysis(named())
    analysis.renames.participants.push({ from: 'p09', to: 'Zed' })
    const bob = analysis.renames.participants.find(r => r.from === 'p02')
    if (bob) bob.to = 'Alice'
    const { data, unmatched } = applyAnalysis(named(), analysis)
    expect(unmatched).toEqual([
      'no participant p09',
      'participants p01, p02 are not made one participant named Alice: they record on the same stimulus ' +
        '(one name joins what was split across files, never repeated sessions); they keep the names they had',
    ])
    expect(order(data.participants)).toEqual([0, 1, 2])
  })
})

