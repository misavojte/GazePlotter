import { describe, expect, it } from 'vitest'
import { exportAnalysis } from '../src/lib/data/analysis'
import { listMetrics } from '../src/lib/metrics/core/defineMetric'
import { analysisToOperations, applyOperation, operationLines, words } from '../src/lib/data/analysis/operations'
import { ingest } from '../src/lib/data/ingest/ingest'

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

describe('operation words', () => {
  it('splits on spaces, with quotes holding them', () => {
    expect(words('rename aois "Logo *" Logo')).toEqual(['rename', 'aois', 'Logo *', 'Logo'])
    expect(words("select participants 'Old people' P1")).toEqual(['select', 'participants', 'Old people', 'P1'])
    expect(words('a "say \\"hi\\"" b')).toEqual(['a', 'say "hi"', 'b'])
    expect(words('a ""')).toEqual(['a', ''])
    expect(() => words('a "b')).toThrow('a " is not closed')
  })

  it('drops blank lines and comments', () => {
    expect(operationLines('# one\n\n  rename stimuli a b  \r\n#two\ndesign stimulus {x}\n')).toEqual([
      'rename stimuli a b',
      'design stimulus {x}',
    ])
  })
})

describe('applyOperation', () => {
  it('renames, and says how many rows in how many stimuli', async () => {
    const { data, said, failed } = await play(['rename aois "Region_*" Region'])
    expect(failed).toEqual([])
    expect(said).toEqual(['4 AOIs in 2 stimuli'])
    expect(data.aois.data.flat().map(row => row[1])).toEqual(['Region', 'Region', 'Region', 'Region'])
    expect((await play(['rename aois Region_2 Face in Map_A'])).said).toEqual(['1 AOI in 1 stimulus'])
    expect((await play(['rename stimuli Map_A A'])).said).toEqual(['1 stimulus'])
  })

  it('lists a rename that matches nothing, and a line that is not one', async () => {
    expect((await play(['rename aois Nope X'])).failed[0]).toContain('Nope')
    expect((await play(['rename colours a b'])).failed[0]).toContain('no axis colours.')
    expect((await play(['rename aois a'])).failed[0]).toContain('usage: rename <axis>')
    expect((await play(['rename stimuli a b in Map'])).failed[0]).toContain('in only for aois and events')
    expect((await play(['selct participants X'])).failed[0]).toContain('Did you mean select?')
    expect((await play(['rename aois "a b'])).failed).toEqual(['a " is not closed'])
  })

  it('makes, replaces and removes a selection by its name, on every axis', async () => {
    const made = await play(['select participants Experts P1', 'select aois Both Region_1 Region_2', 'select stimuli Maps "Map_*"'])
    expect(made.failed).toEqual([])
    expect(made.said).toEqual(['made, 1 participant', 'made, 2 AOIs', 'made, 2 stimuli'])
    expect(made.data.participantsSelections.find(s => s.name === 'Experts')?.participantsIds).toHaveLength(1)
    expect(made.data.aois.selections?.map(s => s.name)).toEqual(['Both'])

    const again = await play(['select participants Experts P1', 'select participants Experts P1 P2'])
    expect(again.said).toEqual(['made, 1 participant', 'replaced, 2 participants'])
    expect(again.data.participantsSelections.filter(s => s.name === 'Experts')).toHaveLength(1)

    const gone = await play(['select aois Both Region_1', 'unselect aois Both'])
    expect(gone.said).toEqual(['made, 1 AOI', 'removed'])
    expect(gone.data.aois.selections).toEqual([])
    expect((await play(['unselect aois Nope'])).failed[0]).toContain('no aois selection Nope.')
    expect((await play(['select participants Ghosts P9'])).failed[0]).toContain('no participant P9')
  })

  it('takes a design as the rest of the line, quoted or not', async () => {
    expect((await play(['design stimulus {task}_{difficulty}'])).data.design).toEqual({ stimulus: '{task}_{difficulty}' })
    expect((await play(['design stimulus {task} k{k}'])).data.design).toEqual({ stimulus: '{task} k{k}' })
    expect((await play(['design stimulus "{task} k{k}"'])).data.design).toEqual({ stimulus: '{task} k{k}' })
    expect((await play(['design stimulus'])).failed[0]).toContain('usage: design stimulus')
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
    const { data, said } = await play(['noaoi "Elsewhere" #cccccc'])
    expect(said).toEqual(['set'])
    expect(data.noAoiTreatment).toMatchObject({ displayedName: 'Elsewhere', color: '#cccccc' })
  })
})

describe('analysisToOperations', () => {
  it('writes what the app made as lines that replay to the same analysis', async () => {
    const made = await play([
      'design stimulus {map}_{part}',
      'rename aois "Region_*" Region',
      'rename aois Region_2 "Face and \\"name\\"" in Map_A',
      'rename stimuli Map_A "First map"',
      'select participants Experts P1',
      'select aois Faces "Face*"',
      'select stimuli Empty',
      'noaoi Elsewhere #cccccc',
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
