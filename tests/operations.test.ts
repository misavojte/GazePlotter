import { stimulusRows } from './helpers/evidenceFixtures'
import { rowsPatch } from '../src/lib/data/parts/library'
import type { DataType } from '../src/lib/data/types'
import { describe, expect, it } from 'vitest'
import { exportAnalysis, renamesLeftOut } from '../src/lib/data/analysis'
import { listMetrics } from '../src/lib/metrics/core/defineMetric'
import { analysisToOperations, applyOperation, operationLines, words } from '../src/lib/data/analysis/operations'
import { ingest } from '../src/lib/data/ingest/ingest'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { workspaceFile } from './helpers/workspaceFile'
import { valuesOf } from './helpers/variables'
import { takenWords } from '../src/lib/data/library/words'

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

const fresh = async () => (await ingest([new File([GAZE], 'rec.csv')])).engine.toDataType()!

/** Applies lines in order, as the command line does; returns the data, what was said and what failed. */
async function play(lines: string[]) {
  let data = await fresh()
  const said: string[] = []
  const failed: string[] = []
  for (const line of lines) {
    const done = applyOperation(data, line)
    data = done.data
    if (done.said) said.push(done.said)
    failed.push(...done.unmatched)
  }
  return { data, said, failed }
}

/** The vendor strings each stimulus declares, as `[string, AOI name]` rows. */
const rowsOf = (data: DataType) => Array.from({ length: data.stimuli.partIds }, (_, s) => stimulusRows(data, s))

describe('operation words', () => {
  it('splits on spaces, with quotes holding them', () => {
    expect(words('rename aois "Logo *" Logo')).toEqual(['rename', 'aois', 'Logo *', 'Logo'])
    expect(words("selection participants 'Old people' = P1")).toEqual(['selection', 'participants', 'Old people', '=', 'P1'])
    expect(words('a "say \\"hi\\"" b')).toEqual(['a', 'say "hi"', 'b'])
    expect(words('a ""')).toEqual(['a', ''])
    expect(() => words('a "b')).toThrow('a " is not closed')
  })

  it('drops blank lines and comments', () => {
    expect(operationLines('# one\n\n  rename stimuli a b  \r\n#two\ndesign stimuli = {x}\n')).toEqual([
      'rename stimuli a b',
      'design stimuli = {x}',
    ])
  })
})

describe('applyOperation', () => {
  it('makes AOI changes through the planner: a whole AOI renamed takes its selections along; part of one moves its rows', async () => {
    const whole = await play(['selection aois G = Region_1', 'rename aois Region_1 Face'])
    expect(whole.failed).toEqual([])
    expect(whole.data.aois.list.map(e => e.name)).toEqual(['Face', 'Region_2'])
    expect(whole.data.aois.selections?.map(g => g.members)).toEqual([['Face']])
    const part = await play(['rename aois Region_2 Face in Map_A'])
    expect(part.data.aois.list.map(e => e.name)).toEqual(['Region_1', 'Region_2', 'Face'])
    expect(rowsOf(part.data).map(rows => rows.map(row => row[1]))).toEqual([['Region_1', 'Face'], ['Region_1', 'Region_2']])
    // A file that requires a feature this build does not know: AOI lines are refused, the No AOI bucket is not.
    const locked = { ...(await fresh()), flags: { features: ['x'], requires: ['x'] } }
    expect(applyOperation(locked, 'rename aois Region_1 Face').unmatched).toEqual(['This file needs a newer GazePlotter to edit AOIs.'])
    expect(applyOperation(locked, 'selection aois G = Region_1').unmatched).toEqual(['This file needs a newer GazePlotter to edit AOIs.'])
    expect(applyOperation(locked, 'noaoi = Elsewhere').unmatched).toEqual([])
    // What is left of one, renamed: the AOI renamed, in its place.
    const split = await play(['rename aois Region_2 Face in Map_A', 'rename aois Region_2 Hand in Map_B'])
    expect(split.data.aois.list.map(e => e.name)).toEqual(['Region_1', 'Hand', 'Face'])
  })

  it('renames, and says how many rows in how many stimuli', async () => {
    const { data, said, failed } = await play(['rename aois "Region_*" Region'])
    expect(failed).toEqual([])
    expect(said).toEqual(['4 AOIs in 2 stimuli, joined into Region'])
    expect(rowsOf(data).flat().map(row => row[1])).toEqual(['Region', 'Region', 'Region', 'Region'])
    expect((await play(['rename aois Region_2 Face in Map_A'])).said).toEqual(['1 AOI in 1 stimulus'])
    expect((await play(['rename stimuli Map_A A'])).said).toEqual(['1 stimulus'])
  })

  it('renames a name shown, so renames chain; file: asks for the name in the file', async () => {
    // What was one AOI before is not said to be merged again.
    expect((await play(['rename aois "Region_*" Region', 'rename aois Region R'])).said).toEqual(['4 AOIs in 2 stimuli, joined into Region', '4 AOIs in 2 stimuli'])
    const chain = await play(['rename aois Region_1 Face', 'rename aois Face Head'])
    expect(chain.failed).toEqual([])
    expect(chain.said).toEqual(['2 AOIs in 2 stimuli', '2 AOIs in 2 stimuli'])
    expect(rowsOf(chain.data).flat().map(row => row[1] || row[0])).toEqual(['Head', 'Region_2', 'Head', 'Region_2'])
    // Per stimulus: a name shown in one stimulus only renames there.
    const one = await play(['rename aois Region_1 Face in Map_A', 'rename aois Face Head'])
    expect(rowsOf(one.data).map(rows => rows.map(row => row[1] || row[0]))).toEqual([['Head', 'Region_2'], ['Region_1', 'Region_2']])
    // The name in the file of a row renamed away, while another row is shown under it: unclear, said with both ways out.
    const both = await play(['rename aois Region_2 Region_1x', 'rename aois Region_1 Region_2', 'rename aois Region_2 X'])
    expect(both.failed).toEqual([
      "Region_2 is the name shown for Region_1 and the name in the file of Region_2 (shown Region_1x): write file:Region_1 for the first, file:Region_2 for the second",
    ])
    // The way out it offers for the first works.
    const first = await play(['rename aois Region_2 Region_1x', 'rename aois Region_1 Region_2', 'rename aois file:Region_1 X'])
    expect(first.failed).toEqual([])
    expect(rowsOf(first.data)[0].map(row => row[1] || row[0])).toEqual(['X', 'Region_1x'])
    const file = await play(['rename aois Region_2 Region_1x', 'rename aois Region_1 Region_2', 'rename aois file:Region_2 X'])
    expect(file.failed).toEqual([])
    expect(rowsOf(file.data)[0].map(row => row[1] || row[0])).toEqual(['Region_2', 'X'])
  })

  it('lists a rename that matches nothing, and a line that is not one', async () => {
    expect((await play(['rename aois Nope X'])).failed[0]).toContain('Nope')
    expect((await play(['rename colours a b'])).failed[0]).toContain('no axis colours.')
    expect((await play(['rename aois a'])).failed[0]).toContain('usage: rename <axis>')
    expect((await play(['rename stimuli a b in Map'])).failed[0]).toContain('in only for aois')
    // Event channels are study-wide: a rename of one is not limited to some stimuli.
    expect((await play(['rename events a b in Map'])).failed[0]).toContain('event channels are named across every stimulus')
    expect((await play(['selectin participants X = P1'])).failed[0]).toContain('Did you mean selection?')
    expect((await play(['rename aois "a b'])).failed).toEqual(['a " is not closed'])
  })

  it('makes, replaces and removes a selection by its name, on every axis', async () => {
    const made = await play(['selection participants Experts = P1', 'selection aois Both = Region_1 Region_2', "selection stimuli Maps = 'Map_*'"])
    expect(made.failed).toEqual([])
    expect(made.said).toEqual(['made, 1 participant', 'made, 2 AOIs', 'made, 2 stimuli'])
    expect(made.data.participantsSelections.find(s => s.name === 'Experts')?.members).toHaveLength(1)
    expect(made.data.aois.selections?.map(s => s.name)).toEqual(['Both'])

    const again = await play(['selection participants Experts = P1', 'selection participants Experts = P1 P2'])
    expect(again.said).toEqual(['made, 1 participant', 'replaced, 2 participants'])
    expect(again.data.participantsSelections.filter(s => s.name === 'Experts')).toHaveLength(1)

    const gone = await play(['selection aois Both = Region_1', 'remove selection aois Both'])
    expect(gone.said).toEqual(['made, 1 AOI', 'removed'])
    expect(gone.data.aois.selections).toEqual([])
    expect((await play(['remove selection aois Nope'])).failed[0]).toContain('no aois selection Nope.')
    expect((await play(['selection participants Ghosts = P9'])).failed[0]).toContain('no participant P9')
    // The key ends at a = of its own.
    expect((await play(['selection participants Experts P1'])).failed[0]).toContain('usage: selection <axis> <name> = [members...]')
  })

  it('says how many members plots use and how many are not in this study; only the selection of the line changes', async () => {
    const base = await fresh()
    // P2 left the study; G and H still hold its row, as the app keeps it.
    const P2 = base.participants.itemNamed('P2')
    const data: DataType = {
      ...base,
      participants: base.participants.apply({ items: [{ id: P2, rec: null }], parts: [{ id: P2, rec: null }], order: Uint32Array.of(base.participants.itemNamed('P1')) }),
      participantsSelections: [
        { id: 1, name: 'G', members: [0, P2] },
        { id: 2, name: 'H', members: [P2] },
      ],
    }
    const step = (before: DataType, line: string) => applyOperation(before, line)
    const kept = step(data, 'selection participants G = P1 P2')
    expect(kept.unmatched).toEqual([])
    expect(kept.said).toBe('replaced, 1 participant, 1 not in this study')
    expect(kept.data.participantsSelections).toEqual(data.participantsSelections)
    const dropped = step(data, 'selection participants G = P1')
    expect(dropped.said).toBe('replaced, 1 participant')
    expect(dropped.data.participantsSelections).toEqual([{ id: 1, name: 'G', members: [0] }, { id: 2, name: 'H', members: [P2] }])
    const empty = step(data, 'selection participants G =')
    expect(empty.said).toBe('replaced, 0 participants')
    expect(empty.data.participantsSelections[0].members).toEqual([])
    expect(step(data, 'selection participants H = P2').said).toBe('replaced, 0 participants, 1 not in this study')
    // A selection that does not hold the name cannot take it.
    expect(step(data, 'selection participants K = P2').unmatched).toEqual(['selection K: no participant P2'])
    const removed = step(data, 'remove selection participants G')
    expect(removed.said).toBe('removed')
    expect(removed.data.participantsSelections).toEqual([{ id: 2, name: 'H', members: [P2] }])
    // Made: what plots use, nothing about names not in the study when there are none.
    expect(step(data, 'selection participants K = P1').said).toBe('made, 1 participant')
    expect(step(data, "selection stimuli K = 'Map_*'").said).toBe('made, 2 stimuli')
    expect(step(data, 'selection aois K = Region_1').said).toBe('made, 1 AOI')
    expect(step(data, 'selection categories K =').said).toBe('made, 0 eye-movement types')
  })

  it('keeps event channel names not in this study by name, and leaves the other selections as stored', async () => {
    const data: DataType = {
      ...(await fresh()),
      eventsSelections: [
        { id: 1, name: 'E', members: ['Gone', 'Left'] },
        { id: 2, name: 'F', members: ['Gone'] },
      ],
    }
    const one = applyOperation(data, 'selection events E = gone')
    expect(one.unmatched).toEqual([])
    expect(one.said).toBe('replaced, 0 event channels, 1 not in this study')
    expect(one.data.eventsSelections).toEqual([{ id: 1, name: 'E', members: ['Gone'] }, { id: 2, name: 'F', members: ['Gone'] }])
    const none = applyOperation(data, 'selection events E =')
    expect(none.said).toBe('replaced, 0 event channels')
    expect(none.data.eventsSelections).toEqual([{ id: 1, name: 'E', members: [] }, { id: 2, name: 'F', members: ['Gone'] }])
  })

  it('keeps the id of a selection, so a plot showing it keeps showing it', async () => {
    const { data } = await play([
      'selection participants A = P1',
      'selection participants B = P2',
      'selection aois X = Region_1',
      'selection aois Y = Region_2',
      'remove selection participants A',
      'remove selection aois X',
      'selection participants C = P1',
    ])
    expect(data.participantsSelections.map(s => [s.name, s.id])).toEqual([['B', 2], ['C', 3]])
    expect(data.aois.selections?.map(s => [s.name, s.id])).toEqual([['Y', 2]])
  })

  it('never hands on the id of a removed selection a plot still points at', async () => {
    const { data } = await play(['selection participants A = P1', 'selection participants B = P2', 'remove selection participants B'])
    // A plot still shows B (id 2): the next selection takes 3, as the app's dialogs do.
    const next = applyOperation(data, 'selection participants C = P1', { participants: [2] }).data
    expect(next.participantsSelections.map(s => [s.name, s.id])).toEqual([['A', 1], ['C', 3]])
  })

  it('does a line whole or not at all, so the history replays what the study holds', async () => {
    const part = await play(['selection participants E = P1 P99'])
    expect(part.failed[0]).toContain('no participant P99')
    expect(part.said).toEqual([])
    expect(part.data.participantsSelections.some(s => s.name === 'E')).toBe(false)
    const fresh0 = await fresh()
    expect(applyOperation(fresh0, 'selection participants E = P1 P99').data).toBe(fresh0)
  })

  it('refuses a line of the form before 1.11.0, with the line it is now', async () => {
    expect((await play(['select participants Experts P1 "P 2"'])).failed).toEqual(["select is now written: selection participants Experts = P1 'P 2'"])
    expect((await play(['unselect aois Both'])).failed).toEqual(['unselect is now written: remove selection aois Both'])
    expect((await play(['design stimulus {task}_{difficulty}'])).failed).toEqual(['a design is now written with =: design stimuli = {task}_{difficulty}'])
    expect((await play(['noaoi Elsewhere #cccccc'])).failed).toEqual(['noaoi is now written with =: noaoi = Elsewhere #cccccc'])
  })

  it('removes a metric and a design; the recordings stay', async () => {
    const metric = await play(['metric dwell = absoluteTime across mean', 'remove metric dwell'])
    expect(metric.said).toEqual(['added', 'removed'])
    expect(metric.data.metricInstances.some(m => m.id === 'dwell')).toBe(false)
    expect((await play(['remove metric dwel'])).failed[0]).toContain('no metric dwel in the library.')
    const design = await play(['design stimuli = Map_{x}', 'remove design stimuli'])
    expect(design.said).toEqual(['set', 'removed'])
    expect(design.data.design?.stimulus).toBeUndefined()
    expect((await play(['remove participants P1'])).failed[0]).toContain('the recordings stay as they are: leave participants out of a table with run --participants')
  })

  it('takes a design as the words after =, quoted or not, with a comment after', async () => {
    expect((await play(['design stimuli = {task}_{difficulty}'])).data.design).toEqual({ stimulus: '{task}_{difficulty}' })
    expect((await play(['design stimuli = {task} k{k}'])).data.design).toEqual({ stimulus: '{task} k{k}' })
    expect((await play(["design stimuli = '{task} k{k}'"])).data.design).toEqual({ stimulus: '{task} k{k}' })
    expect((await play(['design stimuli = {task}_{n} # the second part is a number'])).data.design).toEqual({ stimulus: '{task}_{n}' })
    expect((await play(['design stimuli ='])).failed[0]).toContain('usage: design stimuli = <pattern>')
    expect((await play(['design participants = {group}_{n}'])).failed[0]).toContain('no design of participants')
  })

  it('adds a metric, replaces the one of its id, and lists a flawed one', async () => {
    const entry = (more = '') => `metric dwell = absoluteTime across mean${more}`
    const first = await play([entry()])
    expect(first.said).toEqual(['added'])
    expect(first.data.metricInstances.some(m => m.id === 'dwell')).toBe(true)
    const kept = first.data.metricInstances.length
    const second = await play([entry(), entry(' label Dwell')])
    expect(second.said).toEqual(['added', 'replaced'])
    expect(second.data.metricInstances).toHaveLength(kept)
    expect((await play(['metric'])).failed[0]).toContain('usage: metric <id> = <base>')
    expect((await play(['metric {"baseId": "visitCount"}'])).failed[0]).toContain('a metric is words now, not JSON')
    expect((await play(['metric m = nope'])).failed[0]).toContain('no metric nope.')
    expect((await play(['metric m = visitCount mode=1'])).failed[0]).toContain('no parameter mode (it has none)')
    expect((await play(['metric m = fixationDuration across sum'])).failed[0]).toContain('can only be averaged across participants')
    // A line not in normal form is said back as it will be kept.
    expect((await play(['metric m = fixationDuration of any fixation'])).said).toEqual(['added: metric m = fixationDuration of any fixation stat mean across mean'])
  })

  it('sets how fixations on no AOI are shown', async () => {
    const { data, said } = await play(["noaoi = 'Elsewhere' #cccccc"])
    expect(said).toEqual(['set'])
    expect(data.noAoiTreatment).toMatchObject({ displayedName: 'Elsewhere', color: '#cccccc' })
  })
})

describe('analysisToOperations', () => {
  it('writes what the app made as lines that replay to the same analysis', async () => {
    const made = await play([
      'design stimuli = {map}_{part}',
      'rename aois "Region_*" Region',
      'rename aois Region_2 "Face and \\"name\\" \'n\'" in Map_A',
      'rename stimuli Map_A "First map"',
      'rename participants P1 P2x',
      'rename participants P2 P1',
      'selection participants Experts = P1',
      'selection aois Faces = "Face*"',
      'selection stimuli Empty =',
      'noaoi = Elsewhere #cccccc',
      'metric dwell = absoluteTime across mean',
      'metric med = fixationDuration of any fixation stat median across mean',
      'metric sw = transitionCount mode=visit of total sum excluding self-transitions across sum',
      'metric early = fixationCount of any fixation window 1000ms step 500ms across sum label Early',
    ])
    expect(made.failed).toEqual([])
    const analysis = exportAnalysis(made.data)
    const lines = analysisToOperations(analysis)
    expect(lines.every(line => !line.includes('\n'))).toBe(true)

    // Replayed onto the same recordings, they give the same analysis back.
    const replay = await play(lines)
    expect(replay.failed).toEqual([])
    expect(exportAnalysis(replay.data)).toEqual(analysis)
  })
})

describe('analysisToOperations, a swap', () => {
  it('replays a swap of participants and of stimuli without two sharing a name on the way', async () => {
    const swapped = await play([
      'rename participants P1 T',
      'rename participants P2 P1',
      'rename participants T P2',
      'rename stimuli Map_A S',
      'rename stimuli Map_B Map_A',
      'rename stimuli S Map_B',
    ])
    expect(swapped.failed).toEqual([])
    const analysis = exportAnalysis(swapped.data)
    const lines = analysisToOperations(analysis)
    // One steps aside to a spare name, so none is joined or refused on the way.
    expect(lines.filter(l => l.startsWith('rename participants'))).toEqual([
      "rename participants file:P1 'P1 (swap)'",
      'rename participants P2 P1',
      'rename participants file:P1 P2',
    ])
    const replay = await play(lines)
    expect(replay.failed).toEqual([])
    expect(exportAnalysis(replay.data)).toEqual(analysis)
    // A spare never takes a name a row of the study has, shown or in the file.
    const taken = { ...swapped.data, participants: swapped.data.participants.apply(rowsPatch(swapped.data.participants, ['P1 (swap)'])) }
    expect(analysisToOperations(analysis, taken).find(l => l.startsWith('rename participants'))).toBe("rename participants file:P1 'P1 (swap)~'")
  })
})

describe('stimuli of one name in the file shown apart', () => {
  /** map.png named Pre in one study and Post in the other, combined, one person each. */
  const combined = async () => {
    const study = (name: string, person: string, ms: number) =>
      makeDataType([[[[0, ms, 0, 0]]]], { stimuli: tableOfRows([['map.png', name]]), participants: tableOfRows([[person, `${person} named`]]) })
    const files = [await workspaceFile(study('Pre', 'a', 100), [], [], 'a.gazeplotter'), await workspaceFile(study('Post', 'b', 200), [], [], 'b.gazeplotter')]
    const data = (await ingest(files)).engine.toDataType()
    if (!data) throw new Error('no data')
    return data
  }
  const stimuli = (data: DataType) => Array.from(data.stimuli.order, id => data.stimuli.itemName[id])

  it('writes no rename that would make them one, says so, and replays without pooling them', async () => {
    const data = await combined()
    expect(renamesLeftOut(data)).toEqual(['map.png is shown as Pre and Post: a rename line cannot tell them apart, so none is written.'])
    const analysis = exportAnalysis(data)
    expect(analysis.renames.stimuli).toEqual([])
    expect(analysis.renames.participants).toEqual([{ from: 'a', to: 'a named' }, { from: 'b', to: 'b named' }])
    let again = data
    for (const line of analysisToOperations(analysis, data)) {
      const done = applyOperation(again, line)
      expect(done.unmatched).toEqual([])
      again = done.data
    }
    expect(stimuli(again)).toEqual(['Pre', 'Post'])
    expect(exportAnalysis(again)).toEqual(analysis)
  })

  it('writes a name two rows of one stimulus share once', () => {
    const data = makeDataType([[[[0, 100, 0, 0]], []], [[], [[0, 100, 0, 0]]]], { stimuli: tableOfRows([['map.png', 'Map'], ['map.png', 'Map']]) })
    expect(exportAnalysis(data).renames.stimuli).toEqual([{ from: 'map.png', to: 'Map' }])
    expect(renamesLeftOut(data)).toEqual([])
  })

  it('refuses a line that renames one of them, which would rename both', async () => {
    const data = await combined()
    const done = applyOperation(data, 'rename stimuli Pre Before')
    expect(done.unmatched).toEqual(['Pre and Post are both map.png in the file: a rename line cannot tell them apart. Rename them in the app.'])
    expect(stimuli(done.data)).toEqual(['Pre', 'Post'])
  })
})

describe('metric operations: what the reviewers found', () => {
  it('a replaced metric keeps its place in the library', async () => {
    const before = (await fresh()).metricInstances.map(m => m.id)
    const target = before[3]
    const base = (await fresh()).metricInstances[3].baseId
    const { data, said } = await play([`metric ${target} = ${base} label Renamed`])
    expect(said[0]).toMatch(/^replaced/)
    expect(data.metricInstances.map(m => m.id)).toEqual(before)
    expect(data.metricInstances[3].label).toBe('Renamed')
    // A new one goes last.
    expect((await play(['metric brand = fixationCount across mean'])).data.metricInstances.map(m => m.id)).toEqual([...before, 'brand'])
  })

  it('does not let an id change what asking for it means', async () => {
    const starter = (await fresh()).metricInstances.find(m => m.baseId === 'fixationCount')!
    // The id of another base's instance, and a base metric's own name, are not for another base.
    expect((await play([`metric ${starter.id} = fixationDuration of any fixation stat mean across mean`])).failed[0]).toContain(`is already the id of a fixationCount metric`)
    // A base metric's own name, when no instance holds it, is not for another base either.
    const taken = new Set((await fresh()).metricInstances.map(m => m.id))
    const free = listMetrics().map(m => m.meta.id).find(id => !taken.has(id) && id !== 'fixationDuration')!
    expect((await play([`metric ${free} = fixationDuration of any fixation stat mean across mean`])).failed[0]).toContain(`is the name of the base metric ${free}`)
    // The same base may replace it, and a base may carry its own name.
    expect((await play([`metric ${starter.id} = fixationCount of any fixation across mean`])).failed).toEqual([])
    expect((await play(['metric visitCount = visitCount of aoi Region_1 across mean'])).failed).toEqual([])
  })

  it('refuses an AOI, a type or a channel that no stimulus has, with what is near', async () => {
    expect((await play(['metric m = visitCount of aoi Region_9 across mean'])).failed).toEqual([
      'no AOI Region_9. Did you mean Region_1, Region_2?',
    ])
    expect((await play(['metric m = transitionCount of from Region_1 to Nowhere'])).failed[0]).toMatch(/^no AOI Nowhere\./)
    expect((await play(['metric m = movementCount of type Saccadee across mean'])).failed[0]).toMatch(/^no eye-movement type Saccadee\./)
    expect((await play(['metric m = eventCount of channel Ghost across mean'])).failed[0]).toMatch(/^no event channel Ghost\./)
    expect((await play(['metric m = movementCount of type Zzzzzzzz across mean'])).failed[0]).toMatch(/^no eye-movement type Zzzzzzzz\. There is /)
    // A name that is there is fine, after a rename too.
    expect((await play(['metric a = visitCount of aoi Region_1 across mean'])).failed).toEqual([])
    expect((await play(['rename aois Region_1 Face', 'metric a = visitCount of aoi Face across mean'])).failed).toEqual([])
    expect((await play(['metric a = visitCount of aoi Region_1 across mean', 'rename aois Region_1 Face'])).failed).toEqual([])
  })

  it('a line is not in the library or the history when it was refused', async () => {
    const { data, said } = await play(['metric m = visitCount of aoi Region_9 across mean'])
    expect(said).toEqual([])
    expect(data.metricInstances.some(m => m.id === 'm')).toBe(false)
  })
})

describe('variables of the participants', () => {
  const values = (data: DataType) => valuesOf(data.participantsVariables, data.participants)
  const SETUP = ['variable Group control = P1 P2', "variable 'Years of study' 3 = 'P*'"]

  it('give, clear, rename, join and remove values', async () => {
    const given = await play(SETUP)
    expect(given.failed).toEqual([])
    expect(given.said).toEqual(['2 participants', '2 participants'])
    expect(values(given.data)).toEqual({ Group: { P1: 'control', P2: 'control' }, 'Years of study': { P1: '3', P2: '3' } })

    const after = await play([
      ...SETUP,
      'variable group ASD = P2',
      'rename value Group control ctrl',
      'rename variable group Skupina',
      "remove variable 'Years of study' for P1",
    ])
    expect(after.failed).toEqual([])
    expect(after.said.slice(2)).toEqual(['1 participant', 'renamed', 'renamed', 'cleared for 1 participant'])
    expect(values(after.data)).toEqual({ Skupina: { P1: 'ctrl', P2: 'ASD' }, 'Years of study': { P2: '3' } })

    const joined = await play([...SETUP, 'variable Group ASD = P2', 'rename value Group asd control', "remove variable 'years of study'"])
    expect(joined.said.slice(3)).toEqual(['1 joined control', 'removed'])
    expect(values(joined.data)).toEqual({ Group: { P1: 'control', P2: 'control' } })
  })

  it('refuse a line that cannot be made, and change nothing', async () => {
    const { data } = await play([...SETUP, 'selection participants Experts = P1'])
    const refusal = (line: string) => {
      const done = applyOperation(data, line)
      expect(done.data, line).toBe(data)
      expect(done.said, line).toBe('')
      return done.unmatched.join('; ')
    }
    expect(refusal('variable Group A = P1 P9')).toMatch(/^variable Group: no participant P9\./)
    expect(refusal('variable Group A =')).toContain('name at least one participant')
    expect(refusal('variable Group A P1')).toContain('usage: variable <name> <value> = <participants...>')
    expect(refusal('variable Group na = P1')).toBe('na means no value. To clear it: remove variable Group for <participants...>')
    expect(refusal('variable experts 1 = P1')).toBe(takenWords('experts'))
    expect(refusal('selection participants group = P1')).toContain(takenWords('group'))
    expect(refusal('rename variable Group Experts')).toBe(takenWords('Experts'))
    expect(refusal('rename variable Grop X')).toMatch(/^no variable Grop\..*Group/)
    expect(refusal('rename value Group contro X')).toMatch(/^no value contro of Group\..*control/)
    expect(refusal('rename value Group control NA')).toBe('NA means no value.')
    expect(refusal('rename value Group control')).toContain('usage: rename variable')
    expect(refusal('remove variable Grop')).toMatch(/^no variable Grop\./)
    expect(refusal('remove variable Group P1')).toContain('usage: remove variable')
  })

  it('refuse a join of different values by name, and take it once both have one', async () => {
    const study = makeDataType([[[[0, 100, 0, 0]], []], [[], [[0, 100, 0, 0]]]], { participants: tableOfRows([['P1'], ['P2']]) })
    const run = (lines: string[]) => lines.reduce<{ data: DataType; failed: string[] }>(({ data, failed }, line) => {
      const done = applyOperation(data, line)
      return { data: done.data, failed: [...failed, ...done.unmatched] }
    }, { data: study, failed: [] })
    const differing = ['variable Group A = P1', 'variable Group B = P2']
    const refused = run([...differing, 'rename participants P2 P1'])
    expect(refused.failed).toHaveLength(1)
    expect(refused.failed[0]).toContain('Group differs: P1 has A, P2 has B. Clear one first.')
    expect(Array.from(refused.data.participants.order)).toEqual([0, 1])
    const settled = run([...differing, 'variable Group B = P1 P2', 'rename participants P2 P1'])
    expect(settled.failed).toEqual([])
    expect(values(settled.data)).toEqual({ Group: { P1: 'B' } })
  })

  it('are written after the renames and before the selections, in the order of their values, and replay', async () => {
    const made = await play([
      'rename participants P1 "Anna = 1"',
      "variable Group 'z = \"x\"' = P2",
      'variable Group a = "Anna = 1"',
      'variable Empty 1 = P2',
      'remove variable Empty for P2',
      'variable Age 24 = P2',
      'variable Age 9 = "Anna = 1"',
      'selection participants Experts = P2',
    ])
    expect(made.failed).toEqual([])
    const analysis = exportAnalysis(made.data)
    expect(analysis.variables).toEqual([
      { name: 'Group', values: [{ value: 'z = "x"', members: ['P2'] }, { value: 'a', members: ['Anna = 1'] }] },
      { name: 'Age', values: [{ value: '9', members: ['Anna = 1'] }, { value: '24', members: ['P2'] }] },
    ])
    const lines = analysisToOperations(analysis)
    const kinds = lines.map(line => line.split(' ')[0]).filter(verb => ['rename', 'variable', 'selection'].includes(verb))
    expect(kinds.filter((verb, i) => verb !== kinds[i - 1])).toEqual(['rename', 'variable', 'selection'])
    const replay = await play(lines)
    expect(replay.failed).toEqual([])
    expect(exportAnalysis(replay.data)).toEqual(analysis)
  })
})
