/**
 * The metrics table over time ranges: several ranges, ranges during a
 * lasting event (with the Time_Range column), rows per occurrence (numbered by
 * onset before any join, each the range over that occurrence alone), the
 * codebook's rules for every occurrence, and a metric that compares one
 * stretch of gaze, which has an empty column over every occurrence. And the
 * intervals `inspect` lists per stimulus, with the markers pairing skipped.
 */
import { describe, expect, it, vi } from 'vitest'
import { makeTestEngine } from './helpers/testEngine'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { EventLibraryData } from '$lib/data/library/partLibraryData'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { inspect } from '../src/lib/data/analysis/inspect'
import { exportMetrics, longFormatMetricColumns, rangeColumns, TABLE_COLUMNS, type MetricDataExportOptions } from '../src/lib/data/export/mappers/metrics'
import { duringRange, type TimeRange } from '../src/lib/data/engine/timeRange'
import { parseNamePattern } from '../src/lib/shared/namePattern'
import type { DataEngine } from '../src/lib/data/engine/dataEngine.svelte'
import type { MetricInstance } from '../src/lib/metrics'

const STIM = 1
// P0: AOI1 [0, 100], AOI2 [100, 200], AOI1 [200, 300], no AOI [340, 400]. P1: AOI1 [0, 100], AOI2 [100, 200].
const SEGMENTS = [
  [[0, 100, 0, 1], [100, 200, 0, 2], [200, 300, 0, 1], [340, 400, 0]],
  [[0, 100, 0, 1], [100, 200, 0, 2]],
]
const INSTANCES: MetricInstance[] = [
  { id: 'dwell', baseId: 'absoluteTime', params: {}, label: 'Dwell', projection: { kind: 'pick-any-fixation' } },
  { id: 'count', baseId: 'fixationCount', params: {}, label: 'Count', projection: { kind: 'pick-any-fixation' } },
]
const SIMILARITY: MetricInstance = {
  id: 'similarity',
  baseId: 'scanpathLevenshteinSimilarity',
  params: {},
  label: 'Similarity',
  projection: { kind: 'identity-participant-pair-matrix' },
}

/** Task occurs twice for P0 (disjoint, or overlapping), once for P1; Block once for each. */
function engine(task0: number[] = [0, 150, 250, 150]): DataEngine {
  const e = makeTestEngine([[], SEGMENTS], {
    eventData: [[], [['Task', 'Task', '#000000'], ['Block', 'Block', '#000001']]],
    events: [[], [[task0, [50, 100]], [[0, 400], [0, 200]]]],
  })
  if (!e.metadata) throw new Error('no metadata')
  e.metadata.metricInstances = [...INSTANCES, SIMILARITY]
  return e
}

const exportWith = (e: DataEngine, over: Partial<MetricDataExportOptions>) =>
  exportMetrics(e, {
    fileName: 'm',
    participantIds: [0, 1],
    stimulusIds: [STIM],
    metricInstanceIds: ['dwell', 'count'],
    format: 'long',
    ...over,
  })

/** The long table as objects by header. */
function table(csv: string): Record<string, string>[] {
  const [header, ...rows] = csv.trim().split(/\r?\n/)
  const names = header.split(',')
  return rows.map(row => Object.fromEntries(row.split(',').map((v, i) => [names[i], v])))
}
const value = (rows: Record<string, string>[], where: Record<string, string>) =>
  Number(rows.find(r => Object.entries(where).every(([k, v]) => r[k] === v))?.Value)

describe('the default table', () => {
  it('is the same with no range, the whole recording and one row per recording, and names no range', async () => {
    const plain = await exportWith(engine(), {})
    for (const over of [{ ranges: [] }, { ranges: [{}] }, { rowsPer: 'recording' as const }]) {
      expect((await exportWith(engine(), over)).dataContent).toBe(plain.dataContent)
    }
    expect(plain.dataContent.split(/\r?\n/)[0]).toBe('Participant_ID,Participant,Stimulus,Classified_By,Metric,Unit,Value')
    // A range from Start and End names no range either.
    const bounded = await exportWith(engine(), { ranges: [{ start: 50 }] })
    expect(bounded.dataContent).not.toContain('Time_Range')
  })

  it('keeps a range that starts before the recording from time 0', async () => {
    // Task's first onset: 0 for P0, 50 for P1; 30 ms before it is before P0's recording only.
    const cut = await exportWith(engine(), { ranges: [{ startEvent: 'Task', startOccurrence: 1, start: -30 }] })
    expect(cut.leftOut).toEqual([])
    expect(cut.rows).toBe((await exportWith(engine(), { ranges: [{ startEvent: 'Task', startOccurrence: 1 }] })).rows)
  })
})

describe('ranges during an interval', () => {
  it('adds Time_Range for one interval, and gives each of several its own rows', async () => {
    const one = table((await exportWith(engine(), { ranges: [duringRange('Task', 0)] })).dataContent)
    expect(Object.keys(one[0])).toEqual(['Participant_ID', 'Participant', 'Stimulus', 'Time_Range', 'Classified_By', 'Metric', 'Unit', 'Value'])
    expect(one.every(r => r.Time_Range === 'During Task')).toBe(true)
    // P0 over [0, 150) and [250, 400): AOI1 100 + 50, AOI2 50, the no-AOI fixation 60.
    expect(value(one, { Participant: 'P0', Metric: 'Dwell' })).toBe(260)

    const two = table((await exportWith(engine(), { ranges: [duringRange('Task', 0), duringRange('Block', 1)] })).dataContent)
    expect([...new Set(two.map(r => r.Time_Range))]).toEqual(['During Task', 'During 1st Block'])
    expect(value(two, { Participant: 'P0', Metric: 'Dwell', Time_Range: 'During 1st Block' })).toBe(360)
    // No one has a 2nd Block: left out of that range, once per trial, and kept in the other.
    const result = await exportWith(engine(), { ranges: [duringRange('Task', 0), duringRange('Block', 2)] })
    expect(result.leftOut.map(l => l.reason)).toEqual(['no 2nd Block', 'no 2nd Block'])
    expect([...new Set(table(result.dataContent).map(r => r.Time_Range))]).toEqual(['During Task'])
  })

  it('wide: a row per trial and range', async () => {
    const wide = table((await exportWith(engine(), { format: 'wide', ranges: [duringRange('Task', 0), duringRange('Block', 1)] })).dataContent)
    expect(wide.map(r => `${r.Participant} ${r.Time_Range}`)).toEqual(['P0 During Task', 'P0 During 1st Block', 'P1 During Task', 'P1 During 1st Block'])
  })
})

describe('rows per occurrence', () => {
  it('numbers occurrences by onset, each equal to the range over that occurrence alone, summing to the trial', async () => {
    const rows = table((await exportWith(engine(), { ranges: [duringRange('Task', 0)], rowsPer: 'occurrence' })).dataContent)
    expect(Object.keys(rows[0]).slice(3, 7)).toEqual(['Time_Range', 'Occurrence', 'Occurrence_Start', 'Occurrence_End'])
    const p0 = rows.filter(r => r.Participant === 'P0' && r.Metric === 'Dwell')
    expect(p0.map(r => [r.Occurrence, r.Occurrence_Start, r.Occurrence_End])).toEqual([['1', '0', '150'], ['2', '250', '400']])
    // P1 has one Task: one row.
    expect(rows.filter(r => r.Participant === 'P1' && r.Metric === 'Dwell').map(r => r.Occurrence)).toEqual(['1'])

    const trial = table((await exportWith(engine(), { ranges: [duringRange('Task', 0)] })).dataContent)
    for (const metric of ['Dwell', 'Count']) {
      const single = await Promise.all(
        [1, 2].map(async n => value(table((await exportWith(engine(), { ranges: [duringRange('Task', n)] })).dataContent), { Participant: 'P0', Metric: metric }))
      )
      const perRow = [1, 2].map(n => value(rows, { Participant: 'P0', Metric: metric, Occurrence: String(n) }))
      expect(perRow, metric).toEqual(single)
      // Disjoint occurrences: an extensive measure's rows sum to the trial's.
      expect(perRow[0] + perRow[1], metric).toBe(value(trial, { Participant: 'P0', Metric: metric }))
    }
  })

  it('does not join overlapping occurrences, and the codebook says the overlap counts in each', async () => {
    const overlap = (over: Partial<MetricDataExportOptions>) =>
      exportWith(engine([0, 200, 100, 200]), { ranges: [duringRange('Task', 0)], includeCodebook: true, ...over })
    const rows = table((await overlap({ rowsPer: 'occurrence' })).dataContent)
    const dwell = [1, 2].map(n => value(rows, { Participant: 'P0', Metric: 'Dwell', Occurrence: String(n) }))
    const trial = value(table((await overlap({})).dataContent), { Participant: 'P0', Metric: 'Dwell' })
    // [0, 200) and [100, 300): 200 each, the union 300.
    expect(dwell).toEqual([200, 200])
    expect(trial).toBe(300)
    const codebook = (await overlap({ rowsPer: 'occurrence' })).codebookContent ?? ''
    expect(codebook).toContain('t ∈ every Task')
    expect(codebook).toContain('overlapping occurrences are joined and the time between occurrences is left out')
    expect(codebook).toContain('the overlap counts in each of their rows')
    expect((await overlap({})).codebookContent).not.toContain('Each row is one occurrence')
  })

  it('numbers the one occurrence of a range that takes one, the last by its count', async () => {
    const rows = table((await exportWith(engine(), { ranges: [duringRange('Task', -1)], rowsPer: 'occurrence' })).dataContent)
    expect(rows.filter(r => r.Metric === 'Dwell').map(r => `${r.Participant} ${r.Occurrence} ${r.Occurrence_Start}`)).toEqual(['P0 2 250', 'P1 1 50'])
  })
})

describe('a metric comparing one stretch of gaze', () => {
  it('has an empty column over every occurrence, with its reason, and values per occurrence', async () => {
    const every = await exportWith(engine(), {
      format: 'wide',
      metricInstanceIds: ['dwell', 'similarity'],
      ranges: [duringRange('Task', 0)],
      includeCodebook: true,
    })
    const rows = table(every.dataContent)
    expect(Object.keys(rows[0])).toContain('Similarity_P0')
    expect(rows.every(r => r.Similarity_P0 === '' && r.Similarity_P1 === '')).toBe(true)
    expect(every.notComputed).toEqual([
      { metric: 'Similarity', stimulus: expect.any(String), reason: expect.stringContaining('compares one stretch of gaze'), cause: 'over every occurrence' },
    ])
    expect(every.codebookContent).toContain('Choose one occurrence.')
    // One occurrence, or a row per occurrence: computed.
    for (const over of [{ ranges: [duringRange('Task', 1)] }, { ranges: [duringRange('Task', 0)], rowsPer: 'occurrence' as const }]) {
      const one = await exportWith(engine(), { format: 'wide', metricInstanceIds: ['similarity'], ...over })
      expect(one.notComputed).toEqual([])
      expect(table(one.dataContent).some(r => r.Similarity_P1 !== '')).toBe(true)
    }
  })
})

describe('columns', () => {
  it('are table columns, so no factor may take their names', () => {
    for (const name of ['Time_Range', 'Occurrence', 'Occurrence_Start', 'Occurrence_End']) {
      expect(TABLE_COLUMNS).toContain(name)
      expect(() => parseNamePattern(`{${name}}_x`, TABLE_COLUMNS)).toThrow()
    }
  })

  it('come after the factors in the long header the modal previews', () => {
    const ranges: TimeRange[] = [duringRange('Task', 0)]
    expect(rangeColumns(ranges, 'occurrence')).toEqual(['Time_Range', 'Occurrence', 'Occurrence_Start', 'Occurrence_End'])
    expect(rangeColumns([{ start: 5 }], 'recording')).toEqual([])
    expect(longFormatMetricColumns(INSTANCES, ['task'], rangeColumns(ranges)).header).toEqual([
      'Participant_ID', 'Participant', 'Stimulus', 'task', 'Time_Range', 'Classified_By', 'Metric', 'Unit', 'Value',
    ])
  })

  it('refuses every occurrence at the end of a range', async () => {
    await expect(exportWith(engine(), { ranges: [{ startEvent: 'Task', endEvent: 'Block', endOccurrence: 0 }] })).rejects.toThrow(
      'Every occurrence is for the start of a range'
    )
  })
})

describe('inspect', () => {
  it('lists the lasting events of a stimulus, who has a range during each, and the markers pairing skipped', async () => {
    const engine = makeTestEngine([[[[0, 1000, 0, 1]], [[0, 1000, 0, 1]]]], {
      eventData: [[['Video-0', 'Video-0', '#111111'], ['Video-1', 'Video-1', '#222222'], ['Task', 'Task', '#333333']]],
      // P0: starts 10 and 100, one end 20. P1: start 200, ends 50 and 210. Task lasts for P0 only.
      events: [[[[10, 0, 100, 0], [200, 0]], [[20, 0], [50, 0, 210, 0]], [[300, 100], []]]],
      stimuli: [['S0']],
      participants: [['P0'], ['P1']],
    })
    const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
    new EventLibraryData(engine, bus).apply({ kind: 'create-intervals', drafts: [{ name: 'Video', startName: 'Video-0', endName: 'Video-1' }] })
    const seen = await inspect(engine)
    expect(seen.stimuli[0].lastingEvents).toEqual(['Video: 0 of 2, 2 markers skipped (P0, P1)', 'Task: 1 of 2'])
  })
})
