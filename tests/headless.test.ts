import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  applyAnalysis,
  survivor,
  exportAnalysis,
  inspect,
  metricInstances,
  metricCatalog,
  metricDetail,
} from '$lib/data/analysis'
import { applyOperation } from '$lib/data/analysis/operations'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { exportMetrics } from '$lib/data/export/mappers/metrics'
import { ingest } from '$lib/data/ingest/ingest'
import { generateWorkspaceJson } from '$lib/data/export/mappers/workspace'
import { unfoldMerges } from '$lib/data/merge/applyMerges'
import { mergeParticipants } from '$lib/data/merge/mergeParticipants'
import { mergeStimuli } from '$lib/data/merge/mergeStimuli'
import { PROJECTION_LEAVES } from '$lib/metrics/core/projection'
import { makeDataType } from './helpers/dataTypeFixtures'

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
    participants: {
      data: [['p01', 'Alice'], ['p02', 'Bob'], ['p03', 'Cara']],
      orderVector: [0, 1, 2],
    },
  })

describe('ingest', () => {
  it('loads a recording with the starter metric library', async () => {
    const { engine, kind, warnings } = await ingest([file('rec.csv', GAZE)])
    expect(kind).toBe('dataset')
    expect(warnings).toEqual([])
    const seen = inspect(engine)
    expect(seen.participants).toEqual(['P1', 'P2'])
    expect(seen.stimuli.map(s => s.name)).toEqual(['Map_A', 'Map_B'])
    expect(seen.aois).toEqual(['Region_1', 'Region_2'])
    expect(seen.stimuli[1].missing).toEqual(['P2'])
    // Nothing these files cannot feed: no event metric without events.
    const instances = metricInstances(engine)
    expect(instances.map(m => m.baseId)).not.toContain('eventCount')
    expect(instances.length).toBeGreaterThan(0)
  })

  it('annotates the recording with a CSV event file', async () => {
    const { engine } = await ingest([file('rec.csv', GAZE), file('events.csv', EVENTS)])
    const seen = inspect(engine)
    expect(seen.capabilities.event).toBe(true)
    expect(seen.stimuli[0].events).toEqual(['click'])
  })

  it('keeps the events the gaze files bring when event files come with them', async () => {
    // A saved workspace that carries its own 'click' channel stands for any
    // gaze file with events (Tobii's Event column, for one).
    const first = await ingest([file('rec.csv', GAZE), file('events.csv', EVENTS)])
    const json = generateWorkspaceJson(first.engine.toDataType()!, [], null)
    const { engine } = await ingest([
      file('study.json', json),
      file('more.csv', 'stimulus,participant,eventName,start,duration\nMap_A,P1,click,2,0\nMap_A,P2,task,4,2\n'),
    ])
    expect(inspect(engine).stimuli[0].events).toEqual(['click', 'task'])
    const [click, task] = engine.getEventReader().getStimulusJson(0)
    expect(click).toEqual([[1, 0, 2, 0], [4.5, 0.5]])
    expect(task).toEqual([[], [4, 2]])
  })

  it('folds a saved workspace\'s merges, as the app does', async () => {
    // The file is original-on-disk: pristine rows plus the merge log.
    const merged = mergeParticipants(named(), 0, [2], 1)
    const json = generateWorkspaceJson(unfoldMerges(merged), [], null)
    const { engine, kind } = await ingest([file('study.json', json)])
    expect(kind).toBe('workspace')
    expect(inspect(engine).participants).toEqual(['Alice', 'Bob'])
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
  it('round-trips renames and selections by displayed name: those of one name are one', () => {
    let source = named()
    source.aois.data[0] = [['A', 'Face', '#ff0000']]
    // As the app merges: Cara is given Alice's name, and the two are one.
    source.participants.data[2][1] = 'Alice'
    source = mergeParticipants(source, 0, [2], 1)
    source.participantsSelections = [{ id: 7, name: 'Pair', participantsIds: [0, 1] }]
    source.stimuliSelections = [{ id: 3, name: 'First', memberIds: [0] }]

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
      participants: { data: [['p01'], ['p02'], ['p03']], orderVector: [0, 1, 2] },
    })
    const { data, unmatched } = applyAnalysis(fresh, analysis)
    expect(unmatched).toEqual([])
    expect(exportAnalysis(data)).toEqual(analysis)
    expect(data.participants.orderVector).toEqual([0, 1])
    const engine = new DataEngine()
    engine.loadDataset(data)
    expect(inspect(engine).participants).toEqual(['Alice', 'Bob'])
  })

  it('replays the shipped demo workspace onto itself without a miss', async () => {
    // The demo stores empty order vectors, which the engine reads as identity.
    const { engine } = await ingest([await demoFile()])
    const data = engine.toDataType()!
    const analysis = exportAnalysis(data)
    expect(analysis.selections.categories).toEqual([{ name: 'Just fixations', members: ['Fixation'] }])
    const applied = applyAnalysis(data, analysis)
    expect(applied.unmatched).toEqual([])
    const again = exportAnalysis(applied.data)
    expect({ ...again, metrics: again.metrics.map(m => m.id) }).toEqual({
      ...analysis,
      metrics: analysis.metrics.map(m => m.id),
    })
  })

  it('reports every name it cannot find, and guesses none', () => {
    const analysis = exportAnalysis(named())
    analysis.renames.participants.push({ from: 'p09', to: 'Zed' })
    analysis.selections.stimuli.push({ name: 'Odd', members: ['S9'] })
    analysis.metrics.push({ ...analysis.metrics[0], id: 'x', baseId: 'noSuchMetric' })
    const { data, unmatched } = applyAnalysis(named(), analysis)
    expect(unmatched).toEqual([
      'no participant p09',
      'metric x: no base metric noSuchMetric',
      'selection Odd: no stimulus S9',
    ])
    expect(data.participants.orderVector).toEqual([0, 1, 2])
    expect(data.stimuliSelections).toEqual([{ id: 1, name: 'Odd', memberIds: [] }])
    expect(data.metricInstances.map(m => m.id)).not.toContain('x')
  })

  it('reads an Analysis that states only what it changes', () => {
    const source = named()
    source.aois.data = [
      [['Logo left'], ['Logo right'], ['Text']],
      [['Logo left'], ['Text']],
    ]
    const { data, unmatched } = applyAnalysis(source, {
      schema: 1,
      renames: { aois: { '*': [{ from: 'Logo *', to: 'Logo' }], S1: [{ from: 'Text', to: 'Body' }] } },
      metrics: [{ baseId: 'transitionCount', id: 'switches', params: { mode: 'visit' } }],
    })
    expect(unmatched).toEqual([])
    expect(data.aois.data[0].map(row => row[1] || row[0])).toEqual(['Logo', 'Logo', 'Text'])
    expect(data.aois.data[1].map(row => row[1] || row[0])).toEqual(['Logo', 'Body'])
    expect(data.metricInstances).toEqual([
      {
        id: 'switches',
        baseId: 'transitionCount',
        params: { mode: 'visit', skip_no_aoi: false },
        projection: { kind: 'identity-aoi-pair-matrix' },
        label: 'switches',
      },
    ])
    expect(data.participants).toEqual(source.participants)

    // Without `metrics` the dataset keeps its library.
    expect(applyAnalysis(source, { schema: 1 }).data.metricInstances).toBe(source.metricInstances)
  })

  it('says why a field, a name, or a metric was not applied', () => {
    const { data, unmatched } = applyAnalysis(named(), {
      schema: 1,
      rename: {},
      renames: { aoi: {}, aois: { '*': [{ from: 'Nothing *', to: 'N' }], Nowhere: [] } },
      metrics: [
        { baseId: 'fixationCount', id: 'a', projection: { kind: 'aggregate-aoi', reducer: 'sum' } },
        { baseId: 'transitionCount', id: 'b', params: { mode: 'visits' } },
        { baseId: 'transitionCount', id: 'c', params: { stepp: 2 } },
        { baseId: 'transitionProbability', id: 'd', projection: { kind: 'matrix-agregate' } },
        { baseId: 'visitCount' },
        { baseId: 'visitCount' },
      ],
    } as never)
    expect(unmatched).toEqual([
      'unknown field rename',
      'unknown field renames.aoi',
      'no AOI Nothing * in any stimulus',
      'no stimulus Nowhere',
      'metric a: Reducer "sum" across AOIs is biased by the AOI segmentation; only the extremes (max/min) are offered; ' +
        'fixationCount accepts identity-aoi-vector, pick-aoi, pick-any-fixation, aggregate-aoi (max, min)',
      'metric b: mode is fixation or visit, not visits',
      'metric c: no parameter stepp (it has mode, skip_no_aoi)',
      'metric d: no projection matrix-agregate; transitionProbability accepts identity-aoi-pair-matrix, ' +
        'matrix-diagonal, matrix-row, matrix-col, matrix-cell, matrix-aggregate (max, min)',
      'metric visitCount: the id is used twice',
    ])
    expect(data.metricInstances.map(m => m.id)).toEqual(['visitCount'])
  })

  it('refuses a value it would otherwise compute something else for', () => {
    const problems = (metric: object) =>
      applyAnalysis(named(), { schema: 1, metrics: [{ id: 'm', ...metric }] } as never).unmatched
    const any = { kind: 'pick-any-fixation' }
    expect(problems({ baseId: 'fixationDuration', projection: { ...any, statistic: 'medain' } })).toEqual([
      'metric m: statistic is mean, median, max, min, not medain',
    ])
    expect(problems({ baseId: 'fixationDuration', projection: { ...any, statistic: 'median' } })).toEqual([])
    expect(problems({ baseId: 'fixationDuration', projection: { kind: 'identity-aoi-vector', statistic: 'median' } })).toEqual([
      'metric m: a identity-aoi-vector projection has no statistic.',
    ])
    expect(problems({ baseId: 'transitionProbability', params: { step: 20 } })).toEqual([
      'metric m: step is a whole number from 1 to 10, not 20',
    ])
    expect(problems({ baseId: 'transitionProbability', params: { step: 1.5 } })).toEqual([
      'metric m: step is a whole number from 1 to 10, not 1.5',
    ])
    expect(problems({ baseId: 'transitionProbability', params: { step: '2' } })).toEqual([
      'metric m: step is a whole number from 1 to 10, not "2"',
    ])
    const sum = { kind: 'matrix-aggregate', reducer: 'sum' }
    expect(problems({ baseId: 'transitionCount', projection: { ...sum, exclude: 'diagonal' } })).toEqual([])
    expect(problems({ baseId: 'transitionCount', projection: { ...sum, exclude: 'diag' } })).toEqual([
      'metric m: exclude is diagonal, not diag',
    ])
    expect(problems({ baseId: 'transitionCounts' })).toEqual([
      'metric m: no base metric transitionCounts. Did you mean transitionCount?',
    ])
    expect(problems({ baseId: 'fixated', projection: { kind: 'windowed', window: { windowSize: 0, stepSize: 5 }, inner: any } })).toEqual([
      'metric m: a window needs windowSize and stepSize, numbers of 1 or more',
    ])
  })

  it('keeps what a hand-written Analysis does not mention', () => {
    const source = named()
    source.participantsSelections = [{ id: 7, name: 'Pair', participantsIds: [0, 1] }]
    source.stimuliSelections = [{ id: 3, name: 'First', memberIds: [0] }]
    const { data } = applyAnalysis(source, {
      schema: 1,
      selections: { stimuli: [{ name: 'Second', members: ['S1'] }] },
      noAoi: { displayedName: 'Outside' },
    })
    expect(data.participantsSelections).toEqual(source.participantsSelections)
    // A new selection takes the next free id: a plot that showed First (3) never shows another.
    expect(data.stimuliSelections).toEqual([{ id: 4, name: 'Second', memberIds: [1] }])
    expect(data.noAoiTreatment).toEqual({ ...source.noAoiTreatment, displayedName: 'Outside' })
  })

  it('takes a name that holds a * as that name, and lets a named row win over a pattern', () => {
    const source = named()
    source.aois.data = [[['Logo*'], ['Logo big'], ['Logo small']], []]
    const aois = (renames: { from: string; to: string }[]) =>
      applyAnalysis(source, { schema: 1, renames: { aois: { S0: renames } } }).data.aois.data[0].map(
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
    source.aois.data = [[['A'], ['B']], [['A'], ['B']]]
    const { data, unmatched } = applyAnalysis(source, {
      schema: 1,
      renames: { aois: { S1: [{ from: 'A', to: 'One' }], 'S*': [{ from: 'A', to: 'Any' }], 'T*': [] } },
    })
    expect(data.aois.data.map(rows => rows.map(row => row[1] || row[0]))).toEqual([
      ['Any', 'B'],
      ['One', 'B'],
    ])
    expect(unmatched).toEqual(['no stimulus T*'])
  })

  it('names the place where a file is not an Analysis', () => {
    const apply = (analysis: object) => () => applyAnalysis(named(), { schema: 1, ...analysis } as never)
    expect(apply({ renames: { stimuli: {} } })).toThrow('Analysis: renames.stimuli must be a list, not {}')
    expect(apply({ renames: { aois: { S0: [{ from: 'A' }] } } })).toThrow('Analysis: renames.aois.S0[0] needs to')
    expect(apply({ selections: { participants: [{ name: 'X', member: [] }] } })).toThrow(
      'Analysis: selections.participants[0] needs members'
    )
    expect(apply({ metrics: [null] })).toThrow('Analysis: metrics[0] must be an object, not null')
    expect(apply({ metrics: [{ baseId: 'fixated', projection: null }] })).toThrow(
      'Analysis: metrics[0].projection must be an object, not null'
    )
    const problems = (metric: object) =>
      applyAnalysis(named(), { schema: 1, metrics: [{ id: 'm', ...metric }] } as never).unmatched
    expect(problems({ baseId: 'visitCount', param: { x: 1 } })).toEqual(['unknown field metrics[0].param'])
    expect(problems({ baseId: 'visitCount', projection: { kind: 'pick-aoi', aoi: 'A' } })).toEqual([
      'metric m: a pick-aoi projection has no aoi. Did you mean aoiRef?',
    ])
    expect(problems({ baseId: 'visitCount', projection: { kind: 'pick-aoi' } })).toEqual([
      'metric m: a pick-aoi projection needs aoiRef: {"by": "name", "name": "<AOI>"}',
    ])
    expect(problems({ baseId: 'visitCount', projection: {} })[0]).toMatch(/^metric m: a projection needs kind; visitCount accepts /)
    const windowOf = (inner: unknown) => ({ kind: 'windowed', window: { windowSize: 500, stepSize: 500 }, inner })
    for (const inner of [undefined, 'pick-any-fixation', {}, []])
      expect(problems({ baseId: 'fixationCount', projection: windowOf(inner) })[0]).toMatch(
        /^metric m: a windowed projection needs inner, the projection it cuts into windows/
      )
    expect(problems({ baseId: 'visitCount', projection: { kind: 'constructor' } })[0]).toMatch(
      /^metric m: no projection constructor; visitCount accepts /
    )
    expect(problems({ baseId: 'movementCount', projection: { kind: 'pick-category' } })).toEqual([
      'metric m: a pick-category projection needs categoryName',
    ])
    expect(apply({ metrics: [{ id: 'x' }] })).toThrow('Analysis: metrics[0] needs baseId')
    // A rename to nothing would leave a row without a name.
    expect(apply({ renames: { stimuli: [{ from: 'S0', to: '' }] } })).toThrow(
      'Analysis: renames.stimuli[0].to must be a name, not ""'
    )
    const twice = { name: 'Pair', members: ['Alice'] }
    // A member may be a pattern, as a name may be wherever one is asked for.
    const starred = applyAnalysis(named(), {
      schema: 1,
      selections: { participants: [{ name: 'All three', members: ['*'] }], aois: [{ name: 'Every', members: ['*'] }] },
    })
    expect(starred.unmatched).toEqual([])
    expect(starred.data.participantsSelections[0].participantsIds.length).toBe(named().participants.data.length)
    expect(starred.data.aois.selections?.[0].names.length).toBeGreaterThan(0)
    // Two selections of one name are both kept, as the app keeps them: asking by that name is what cannot be answered.
    const pairs = applyAnalysis(named(), { schema: 1, selections: { participants: [twice, twice] } })
    expect(pairs.unmatched).toEqual([])
    expect(pairs.data.participantsSelections.map(s => s.name)).toEqual(['Pair', 'Pair'])
    expect(apply({ renames: { stimuli: {} }, selections: 'none', metrics: [null] })).toThrow(
      'Analysis: renames.stimuli must be a list, not {}\n' +
        'Analysis: selections must be an object, not "none"\n' +
        'Analysis: metrics[0] must be an object, not null'
    )
    expect(problems({ baseId: 'fixationDuration', params: { statistic: 'medain' } })).toEqual([
      'metric m: statistic is mean, median, max, min, not medain',
    ])
    expect(problems({ baseId: 'fixationDuration', params: { statistic: 'median' } })).toEqual([])
    expect(problems({ baseId: 'visitCount', reduction: 'bogus' })).toEqual(['metric m: reduction is mean or sum, not bogus (for another statistic, take the table per participant)'])
    expect(applyAnalysis(named(), { schema: 1, metrics: [{ id: '', baseId: 'visitCount' }] }).data.metricInstances[0].id).toBe('visitCount')
    const any = { kind: 'pick-any-fixation' }
    const window = { windowSize: 500, stepSize: 500 }
    expect(problems({ baseId: 'fixationCount', projection: { kind: 'windowed', window, inner: any } })).toEqual([])
    expect(
      problems({ baseId: 'fixationCount', projection: { kind: 'windowed', window: { ...window, unit: 's' }, inner: any } })
    ).toEqual(['metric m: a windowed projection has no unit.'])
    expect(
      problems({ baseId: 'visitCount', projection: { kind: 'pick-aoi', aoiRef: { by: 'slot', slot: 1.5 } } })
    ).toEqual(['metric m: a pick-aoi projection needs aoiRef: {"by": "name", "name": "<AOI>"}'])
    // Every kind of projection is one this check knows.
    for (const kind of Object.keys(PROJECTION_LEAVES))
      expect(problems({ baseId: 'visitCount', projection: { kind } }).join()).not.toMatch(/no projection/)
  })

  it('replays the Analysis of a workspace that has a merge onto that workspace', () => {
    const merged = mergeParticipants(named(), 0, [2], 1)
    expect(applyAnalysis(merged, exportAnalysis(merged)).unmatched).toEqual([])
  })

  it('replays an Analysis with merged stimuli, onto the recordings and onto the workspace', () => {
    // One participant per stimulus, so the two stimuli can be one; each has an AOI of its own, renamed.
    const split = () => {
      const data = makeDataType([[[[0, 100, 0, 0]], []], [[], [[0, 100, 0, 0]]]])
      data.aois.data = [[['A', 'Ay']], [['B', 'Bee']]]
      return data
    }
    const asOne = (data: ReturnType<typeof split>) => {
      data.stimuli.data[1][1] = data.stimuli.data[0][1]
      return mergeStimuli(data, 0, [1], 1)
    }
    const merged = asOne(split())
    const analysis = exportAnalysis(merged)
    expect(analysis.renames.stimuli).toEqual([{ from: 'S1', to: 'S0' }])
    // Each of the two lists its own AOIs under its name in the file (`file:` where a stimulus is shown under it).
    expect(analysis.renames.aois).toEqual({ 'file:S0': [{ from: 'A', to: 'Ay' }], S1: [{ from: 'B', to: 'Bee' }] })
    const fresh = split()
    fresh.aois.data = [[['A']], [['B']]]
    const replayed = applyAnalysis(fresh, analysis)
    expect(replayed.unmatched).toEqual([])
    expect(replayed.data.stimuli.orderVector).toEqual([0])
    expect(exportAnalysis(replayed.data)).toEqual(analysis)
    expect(applyAnalysis(merged, analysis).unmatched).toEqual([])
    // Written by hand, one list under the shared name covers all that share it.
    const under = applyAnalysis(fresh, {
      schema: 1,
      renames: { stimuli: [{ from: 'S1', to: 'S0' }], aois: { S0: [{ from: 'B', to: 'Bee' }, { from: 'A', to: 'Ay' }] } },
    })
    expect(under.unmatched).toEqual([])
    expect(under.data.aois.data[0].map(row => row[1])).toEqual(['Ay', 'Bee'])
    // Two stimuli with an AOI of one name, renamed apart, stay apart through export and replay.
    const same = () => {
      const data = split()
      data.aois.data = [[['A', 'Foo']], [['A', 'Bar']]]
      return data
    }
    const apart = exportAnalysis(asOne(same()))
    expect(apart.renames.aois).toEqual({ 'file:S0': [{ from: 'A', to: 'Foo' }], S1: [{ from: 'A', to: 'Bar' }] })
    const bare = same()
    bare.aois.data = [[['A']], [['A']]]
    const again = applyAnalysis(bare, apart)
    expect(again.unmatched).toEqual([])
    expect(exportAnalysis(again.data)).toEqual(apart)
    // An AOI the merged stimulus brought, renamed in the workspace and given its file name back by an Analysis:
    // the Analysis written against that workspace says so, and replays onto it.
    const backToFile = applyAnalysis(merged, { schema: 1, renames: { aois: { S1: [{ from: 'B', to: 'B' }] } } })
    expect(backToFile.unmatched).toEqual([])
    expect(backToFile.data.aois.data[0].map(row => row[1])).toEqual(['Ay', 'B'])
    const beside = exportAnalysis(backToFile.data, merged)
    expect(beside.renames.aois.S1).toEqual([{ from: 'B', to: 'B' }])
    expect(applyAnalysis(merged, beside).data.aois.data).toEqual(backToFile.data.aois.data)
    // The same on the merged workspace: the shared name covers what was merged into it too.
    const onWorkspace = applyAnalysis(asOne(fresh), { schema: 1, renames: { aois: { S0: [{ from: 'B', to: 'Bee' }, { from: 'A', to: 'Ay' }] } } })
    expect(onWorkspace.unmatched).toEqual([])
    expect(onWorkspace.data.aois.data[0].map(row => row[1])).toEqual(['Ay', 'Bee'])
    // A list under a name in the file has the last word over one under the shared name, in whatever order they stand.
    for (const keys of [['S0', 'S1'], ['S1', 'S0']]) {
      const lists = { S0: [{ from: 'B', to: 'Wide' }], S1: [{ from: 'B', to: 'Narrow' }] }
      const both = applyAnalysis(split(), {
        schema: 1,
        renames: { stimuli: [{ from: 'S1', to: 'S0' }], aois: Object.fromEntries(keys.map(k => [k, lists[k as 'S0']])) },
      })
      expect(both.data.aois.data[0].map(row => row[1])).toEqual(['Ay', 'Narrow'])
    }
    // A name that no stimulus under the key has is still reported.
    analysis.renames.aois['file:S0'].push({ from: 'Zed', to: 'Z' })
    expect(applyAnalysis(fresh, analysis).unmatched).toEqual(['no AOI Zed in file:S0'])
  })

  it('reports what would do nothing, or leave two things with one name', () => {
    const source = named()
    source.aois.data = [[['A'], ['B']], [['A']]]
    const { unmatched, data } = applyAnalysis(source, {
      schema: 1,
      renames: {
        stimuli: [{ from: 'S0', to: 'S1' }],
        participants: [{ from: 'p01', to: 'X' }, { from: 'p01', to: 'Y' }],
        aois: { '*': [{ from: 'A', to: 'No_AOI' }, { from: 'B', to: 'Both' }, { from: 'A', to: 'Both' }] },
      },
      selections: { aois: [{ name: 'Faces', members: ['Both', 'Nose'] }] },
    })
    expect(new Set(unmatched)).toEqual(
      new Set([
        'participant p01 is renamed twice',
        'stimuli S0, S1 are not made one stimulus named S1: a participant records on more than one of them ' +
          '(one name joins what was split across files, never repeated sessions); they keep the names they had',
        'AOI in *: A is renamed twice',
        'an AOI cannot be named No_AOI: the table uses that name',
        'selection Faces: no AOI Nose',
      ])
    )
    // What is reported is not applied: going on leniently computes over the names as they were.
    const names = (rows: (string[] | null)[]) => rows.map(row => row && (row[1] || row[0]))
    expect(names(data.stimuli.data)).toEqual(names(source.stimuli.data))
    expect(names(data.participants.data)).toEqual(names(source.participants.data))
    expect(data.aois.data.map(names)).toEqual([['A', 'Both'], ['A']])
    // Grouping AOIs by a shared name is what renames are for.
    expect(applyAnalysis(source, { schema: 1, renames: { aois: { S0: [{ from: 'A', to: 'AB' }, { from: 'B', to: 'AB' }] } } }).unmatched).toEqual([])
  })

  it('exports renames under a stimulus named like an object member', () => {
    const source = makeDataType(segments, { stimuli: { data: [['constructor'], ['S1']], orderVector: [0, 1] } })
    source.aois.data[0] = [['A', 'Face']]
    expect(exportAnalysis(source).renames.aois.constructor).toEqual([{ from: 'A', to: 'Face' }])
  })

  it('exports and replays merges to the same dataset, whatever the names share', () => {
    // Many small studies: four stimuli and four participants, each participant
    // on a stimulus of their own, so that any two can be merged. AOIs overlap in
    // source and displayed names at random. Stimuli and participants are merged
    // as the app merges them (those given one name are one), in one step or
    // several, in any order; and AOIs are renamed after the merge. The exported Analysis must replay onto the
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
    for (let round = 0; round < 1500; round++) {
      const sources = four.map(() => ['A', 'B', 'C'].filter(() => random(3) > 0)).map(l => (l.length ? l : ['A']))
      const study = (named: boolean) => {
        const data = makeDataType(four.map(s => four.map(p => (p === s ? [[0, 100, 0, 0]] : []))))
        data.aois.data = sources.map(list => list.map(name => (named ? [name, pick(['', 'A', 'B', 'X', 'Y'])] : [name])))
        return data
      }
      let merged = study(true)
      const bare = study(false)
      if (random(3) === 0) merged.stimuli.data[0][1] = 'Map'
      if (random(3) === 0) merged.participants.data[0][1] = 'Ann'
      const fold = (axis: 'stimuli' | 'participants', into: number, members: number[]) => {
        const table = merged[axis]
        if (!members.every(id => table.orderVector.includes(id)) || !table.orderVector.includes(into)) return
        // Not a stimulus that others were already merged into: merges of merges are not covered.
        const survivors = (merged.merges ?? []).filter(e => e.axis === 'stimulus').map(e => e.representativeId)
        if (axis === 'stimuli' && members.some(id => survivors.includes(id))) return
        const before = merged
        // As the app does it: the same name first, then the merge of what shares it.
        const names = members.map(id => table.data[id][1])
        for (const id of members) table.data[id][1] = table.data[into][1]
        try {
          merged = (axis === 'stimuli' ? mergeStimuli : mergeParticipants)(merged, into, members, 1)
          if (axis === 'stimuli') stimulusMerges++
          sameName++
        } catch {
          merged = before // the two record on the same stimulus (or participant): no merge
          members.forEach((id, i) => (table.data[id][1] = names[i]))
        }
      }
      // What was merged away carries the name of what it is part of, as every member of a group does in the app.
      const sameNames = () => {
        for (const [axis, one] of [['stimuli', 'stimulus'], ['participants', 'participant']] as const)
          merged[axis].data.forEach((row, id) => (row[1] = merged[axis].data[survivor(merged.merges, one)(id)][1]))
      }
      for (let op = random(4); op > 0; op--) {
        const axis = pick(['stimuli', 'stimuli', 'participants'] as const)
        const into = random(3)
        const members = pick([[into + 1], [3, into + 1], [into + 1, 3]]).filter((id, i, all) => id !== into && all.indexOf(id) === i)
        fold(axis, into, members)
      }
      // A name reused: something still shown takes the name a merged member has in the file.
      for (const axis of ['stimuli', 'participants'] as const) {
        const table = merged[axis]
        const gone = four.filter(id => !table.orderVector.includes(id))
        if (gone.length === 0 || random(3) > 0) continue
        const name = table.data[pick(gone)][0]
        if (table.orderVector.some(id => table.data[id][1] === name)) continue
        table.data[pick(table.orderVector)][1] = name
        reused++
      }
      sameNames()
      // A rename made after the merges, on any row of any stimulus still shown.
      for (const id of merged.stimuli.orderVector) if (random(2)) pick(merged.aois.data[id])[1] = pick(['A', 'X', 'Z'])

      const analysis = exportAnalysis(merged)
      const onMerged = applyAnalysis(merged, analysis)
      expect(onMerged.unmatched, `round ${round}, on the merged dataset`).toEqual([])
      for (const part of ['aois', 'stimuli', 'participants'] as const)
        expect([onMerged.data[part].data, onMerged.data[part].orderVector], `round ${round}, ${part} on the merged dataset`).toEqual([merged[part].data, merged[part].orderVector])
      const onBare = applyAnalysis(bare, analysis)
      expect(onBare.unmatched, `round ${round}, on the recordings`).toEqual([])
      expect(exportAnalysis(onBare.data), `round ${round}, on the recordings`).toEqual(analysis)
    }
    // The generator does reach what it is for.
    expect(stimulusMerges).toBeGreaterThan(500)
    expect(sameName).toBeGreaterThan(250)
    expect(reused).toBeGreaterThan(150)
  }, 30_000)

  it('makes one of those the renames give one name, and of no others', () => {
    // p01 and p03 never record on one stimulus. As the app has it: both are Alice.
    const merged = mergeParticipants(named(), 0, [2], 1)
    merged.participants.data[2][1] = 'Alice'
    // Bob takes the name the merged participant has in the file.
    merged.participants.data[1][1] = 'p03'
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
    expect(onRecordings.data.participants.orderVector).toEqual([0, 1])

    const apply = (input: Record<string, unknown>) => applyAnalysis(named(), { schema: 1, ...input } as never)
    // Written by hand: one rename is the whole of it. The first in display order takes the other in.
    const byHand = apply({ renames: { participants: [{ from: 'p03', to: 'Alice' }] } })
    expect(byHand.unmatched).toEqual([])
    expect(byHand.data.participants.orderVector).toEqual([0, 1])
    // `merges` was a field once: an empty one says nothing, any other is said to be gone.
    expect(apply({ merges: [] }).unmatched).toEqual([])
    expect(apply({ merges: [{ axis: 'participant', into: 'p01', members: ['p03'] }] }).unmatched).toEqual([
      'merges is no longer a field: rename each one to be merged to the name of the one it joins',
    ])
    // Three given one name, two of whom record on one stimulus: not one, and each keeps the name it had.
    const three = apply({ renames: { participants: ['p01', 'p02', 'p03'].map(from => ({ from, to: 'M' })) } })
    expect(three.unmatched).toEqual([
      'participants p01, p02, p03 are not made one participant named M: they record on the same stimulus ' +
        '(one name joins what was split across files, never repeated sessions); they keep the names they had',
    ])
    expect(three.data.participants.data.map(row => row[1])).toEqual(named().participants.data.map(row => row[1]))
    expect(three.data.participants.orderVector).toEqual([0, 1, 2])
    // Two that share a name in the data as it comes are not this Analysis's to join.
    const twins = named()
    twins.participants.data[2][1] = 'Alice'
    const left = applyAnalysis(twins, { schema: 1 })
    expect(left.unmatched).toEqual([])
    expect(left.data.participants.orderVector).toEqual([0, 1, 2])
    // And a third cannot join them by that name: which of the two would it be?
    const third = applyAnalysis(twins, { schema: 1, renames: { participants: [{ from: 'p02', to: 'Alice' }] } })
    expect(third.unmatched).toEqual([
      'participants p02 cannot join Alice: more than one participant has that name already; they keep the names they had',
    ])
    expect(third.data.participants.data.map(row => row[1])).toEqual(twins.participants.data.map(row => row[1]))
    expect(third.data.participants.orderVector).toEqual([0, 1, 2])

    // In a workspace where p03 is already part of Alice, a rename cannot call it anything else: said, not skipped.
    for (const to of ['Bob', 'Zed']) {
      const out = applyAnalysis(merged, { schema: 1, renames: { participants: [{ from: 'p03', to }] } })
      expect(out.unmatched).toEqual([`participant p03 is merged into Alice in this workspace, and cannot be renamed ${to} apart from it`])
      expect(out.data.participants).toEqual(merged.participants)
    }
    // Also where the name asked for is one the row already stores, or the one it is part of is renamed beside it.
    const swap = applyAnalysis(merged, { schema: 1, renames: { participants: [{ from: 'p01', to: 'Bea' }, { from: 'p03', to: 'Alice' }] } })
    expect(swap.unmatched).toEqual(['participant p03 is merged into Bea in this workspace, and cannot be renamed Alice apart from it'])
    expect(applyAnalysis(merged, { schema: 1, renames: { participants: [{ from: 'p03', to: 'Alice' }] } }).unmatched).toEqual([])
    // Of two patterns covering it, the later is the one that counts, as when renaming.
    const later = (list: { from: string; to: string }[]) => applyAnalysis(merged, { schema: 1, renames: { participants: list } }).unmatched
    expect(later([{ from: 'p0*', to: 'Q' }, { from: 'p*3', to: 'Alice' }, { from: 'p01', to: 'Alice' }, { from: 'p02', to: 'B' }])).toEqual([])
    expect(later([{ from: 'p*3', to: 'Alice' }, { from: 'p0*', to: 'Q' }, { from: 'p01', to: 'Alice' }, { from: 'p02', to: 'B' }])).toEqual([
      'participant p03 is merged into Alice in this workspace, and cannot be renamed Q apart from it',
    ])
    // A name given back as it is in the file is a rename like any other: exported against what it was applied to, it replays.
    const back = applyAnalysis(merged, { schema: 1, renames: { participants: [{ from: 'p02', to: 'p02' }] } })
    expect(exportAnalysis(back.data).renames.participants).not.toContainEqual({ from: 'p02', to: 'p02' })
    const sidecar = exportAnalysis(back.data, merged)
    expect(sidecar.renames.participants).toContainEqual({ from: 'p02', to: 'p02' })
    expect(applyAnalysis(merged, sidecar).data.participants).toEqual(back.data.participants)
    // Renaming the whole of it is a rename of the one it is part of; the one merged away follows.
    const whole = applyAnalysis(merged, { schema: 1, renames: { participants: [{ from: 'p01', to: 'Ally' }] } })
    expect(whole.unmatched).toEqual([])
    expect(whole.data.participants.data.map(row => row[1])).toEqual(['Ally', 'p03', 'Ally'])
  })

  it('joins several under one name at once, undoes names it could not join, reads a selection through merges', () => {
    const four = [0, 1, 2, 3]
    // Each participant on a stimulus of their own: any of them can be one.
    const study = () => makeDataType(four.map(s => four.map(p => (p === s ? [[0, 100, 0, 0]] : []))))
    const p = study().participants.data.map(row => row[0])
    // In whatever order the renames stand, three of one name are one.
    for (const order of [[0, 1, 2], [2, 0, 1]]) {
      const joined = applyAnalysis(study(), { schema: 1, renames: { participants: order.map(i => ({ from: p[i], to: 'One' })) } })
      expect(joined.unmatched).toEqual([])
      expect(joined.data.participants.orderVector).toEqual([0, 3])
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
    expect(refused.data.participants.data.map(row => row[1])).toEqual(named().participants.data.map(row => row[1]))

    // Two names that cannot be joined, and one renamed to a name that comes back: every one is undone.
    const fourOnOne = () => makeDataType([four.map(() => [[0, 100, 0, 0]])])
    const q = fourOnOne().participants.data.map(row => row[0])
    const both = applyAnalysis(fourOnOne(), {
      schema: 1,
      renames: { participants: [{ from: q[0], to: 'J' }, { from: q[1], to: 'J' }, { from: q[2], to: 'K' }, { from: q[3], to: 'K' }] },
    })
    expect(both.unmatched.map(line => line.slice(0, 60))).toEqual([
      `participants ${q[0]}, ${q[1]} are not made one participant named J: they record`.slice(0, 60),
      `participants ${q[2]}, ${q[3]} are not made one participant named K: they record`.slice(0, 60),
    ])
    expect(both.data.participants.data.map(row => row[1])).toEqual(q)
    const comesBack = applyAnalysis(fourOnOne(), {
      schema: 1,
      renames: { participants: [{ from: q[0], to: 'J' }, { from: q[1], to: 'J' }, { from: q[2], to: q[0] }] },
    })
    expect(comesBack.data.participants.data.map(row => row[1])).toEqual(q)
    expect(comesBack.unmatched.length).toBe(2)
    expect(comesBack.unmatched[1]).toBe(`two participants are left with the name ${q[0]}, not made one: they keep the names they had`)

    // A selection of AOIs that still lists a name no AOI has any more is exported without it, and replays.
    const stale = study()
    stale.aois.selections = [{ id: 1, name: 'Faces', names: ['A', 'Gone'] }]
    expect(exportAnalysis(stale).selections.aois).toEqual([{ name: 'Faces', members: ['A'] }])
    expect(applyAnalysis(stale, exportAnalysis(stale)).unmatched).toEqual([])

    // A selection made before a merge still holds the member: it stands for what the member is now.
    let merged = study()
    const stimulus = merged.stimuli.data.map(row => row[0])
    merged.stimuliSelections = [{ id: 1, name: 'Sel', memberIds: [1, 3] }]
    merged.aois.data = [[['A', 'A']], [['A', 'M']], [['A', 'V']], [['A', 'A']]]
    merged.stimuli.data[1][1] = merged.stimuli.data[0][1]
    merged = mergeStimuli(merged, 0, [1], 1)
    expect(exportAnalysis(merged).selections.stimuli).toEqual([{ name: 'Sel', members: [stimulus[0], stimulus[3]] }])

    // Another stimulus takes the name the merged one has in the file: that one's list is told apart by `file:`.
    merged.stimuli.data[2][1] = stimulus[1]
    const analysis = exportAnalysis(merged)
    expect(analysis.renames.aois).toEqual({
      [`file:${stimulus[1]}`]: [{ from: 'A', to: 'M' }],
      [stimulus[1]]: [{ from: 'A', to: 'V' }],
    })
    const replayed = applyAnalysis(merged, analysis)
    expect(replayed.unmatched).toEqual([])
    expect(replayed.data.aois.data).toEqual(merged.aois.data)
    const bare = study()
    bare.aois.data = four.map(() => [['A', 'A']])
    const onRecordings = applyAnalysis(bare, { ...analysis, selections: {} })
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
    expect(data.participants.orderVector).toEqual([0, 1])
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
    analysis.renames.participants.find(r => r.from === 'p02')!.to = 'Alice'
    const { data, unmatched } = applyAnalysis(named(), analysis)
    expect(unmatched).toEqual([
      'no participant p09',
      'participants p01, p02 are not made one participant named Alice: they record on the same stimulus ' +
        '(one name joins what was split across files, never repeated sessions); they keep the names they had',
    ])
    expect(data.participants.orderVector).toEqual([0, 1, 2])
  })
})

