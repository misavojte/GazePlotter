import { describe, it, expect } from 'vitest'
import { DataEngine } from '../src/lib/data/engine/dataEngine.svelte'
import { getAois } from '../src/lib/data/engine'
import {
  exportMetrics,
  deduplicateMetricLabels,
  METRIC_EXPORT_CONTRACT_LONG,
  METRIC_EXPORT_CONTRACT_WIDE,
  KEY_COLUMNS,
  wideFormatColumnPatterns,
  type MetricDataExportOptions,
} from '../src/lib/data/export/mappers/metrics'
import { instanceMatchesContract, type MetricInstance } from '../src/lib/metrics'
import type { DataType } from '../src/lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { aoiChecklistItems, tickedAoiNames } from '../src/lib/modals/export/shared/aois'

function createTestData(): DataType {
  // Segment rows are [startTime, endTime, categoryId, ...aoiIds], nested as
  // [stimulus][participant][segment].
  const segments = [
    // Stimulus S1 (index 0)
    [
      // Participant P1 (index 0)
      [
        [0, 1000, 0, 1], // Nav
        [1000, 2000, 0, 2], // CTA
      ],
      // Participant P2 (index 1)
      [
        [0, 500, 0, 1], // Nav
        [500, 1500, 0], // Outside (no AOI)
      ],
    ],
    // Stimulus S2 (index 1)
    [
      // Participant P1 (index 0)
      [
        [0, 1000, 0, 1], // Logo
      ],
      // Participant P2 (index 1)
      [
        [0, 1500, 0, 1], // Logo
      ],
    ],
  ]
  return makeDataType(segments, {
    stimuli: {
      data: [
        ['S1', 'StimulusOne'],
        ['S2', 'StimulusTwo'],
      ],
      orderVector: [0, 1],
    },
    participants: {
      data: [
        ['P1', 'ParticipantOne'],
        ['P2', 'ParticipantTwo'],
      ],
      orderVector: [0, 1],
    },
    participantsSelections: [
      {
        id: 1,
        name: 'Group 1',
        participantsIds: [0, 1],
      },
    ],
    metricInstances: [
      {
        id: 'absoluteTime-inst',
        baseId: 'absoluteTime',
        params: {},
        label: 'Absolute Dwell Time',
        projection: { kind: 'identity-aoi-vector' as const },
      },
      {
        id: 'timeToFirstFixation-inst',
        baseId: 'timeToFirstFixation',
        params: {},
        label: 'Time To First Fixation',
        projection: { kind: 'identity-aoi-vector' as const },
      },
      {
        id: 'absoluteTime-windowed-inst',
        baseId: 'absoluteTime',
        params: {},
        label: 'Time on AOI Windowed',
        projection: {
          kind: 'windowed' as const,
          window: { windowSize: 1000, stepSize: 1000 },
          inner: { kind: 'identity-aoi-vector' as const },
        },
      },
      {
        id: 'participantPairSimilarity-inst',
        baseId: 'scanpathLevenshteinSimilarity',
        params: { collapsed: false },
        label: 'Levenshtein similarity',
        projection: { kind: 'identity-participant-pair-matrix' as const },
      },
    ],
    aois: {
      data: [
        // S1 AOIs: index 0 dummy, index 1 Nav, index 2 CTA
        [
          ['dummy', 'dummy', 'gray'],
          ['Nav', 'Nav', 'red'],
          ['CTA', 'CTA', 'blue'],
        ],
        // S2 AOIs: index 0 dummy, index 1 Logo
        [
          ['dummy', 'dummy', 'gray'],
          ['Logo', 'Logo', 'green'],
        ],
      ],
      orderVector: [
        [1, 2],
        [1],
      ],
      selections: [{ id: 1, name: 'Nav only', names: ['Nav'] }],
    },
  })
}

// One freshly loaded engine per case; the cases never share state.
function loadedEngine(data: DataType = createTestData()): DataEngine {
  const engine = new DataEngine()
  engine.loadDataset(data)
  return engine
}

// The suite's export defaults; each case passes only what it is about.
const exportWith = (engine: DataEngine, over: Partial<MetricDataExportOptions>) =>
  exportMetrics(engine, {
    fileName: 'test-export',
    participantIds: [0, 1],
    stimulusIds: [0],
    metricInstanceIds: [],
    format: 'long',
    includeCodebook: false,
    ...over,
  })

describe('Metric Data Export Mapping', () => {
  it('verifies export contract matching rules', () => {
    const engine = loadedEngine()

    const plain = engine.metadata!.metricInstances.find(i => i.id === 'absoluteTime-inst')!
    const windowed = engine.metadata!.metricInstances.find(i => i.id === 'absoluteTime-windowed-inst')!
    const relational = engine.metadata!.metricInstances.find(i => i.id === 'participantPairSimilarity-inst')!

    const caps = engine.capabilities

    // Long contract allows all shapes and windowed
    expect(instanceMatchesContract(plain, METRIC_EXPORT_CONTRACT_LONG, caps)).toBe(true)
    expect(instanceMatchesContract(windowed, METRIC_EXPORT_CONTRACT_LONG, caps)).toBe(true)
    expect(instanceMatchesContract(relational, METRIC_EXPORT_CONTRACT_LONG, caps)).toBe(true)

    // Wide contract forbids windowed; relational exports as the matrix grid
    expect(instanceMatchesContract(plain, METRIC_EXPORT_CONTRACT_WIDE, caps)).toBe(true)
    expect(instanceMatchesContract(windowed, METRIC_EXPORT_CONTRACT_WIDE, caps)).toBe(false)
    expect(instanceMatchesContract(relational, METRIC_EXPORT_CONTRACT_WIDE, caps)).toBe(true)
  })

  it('exports long format with plain instances, omitting window/relational headers', async () => {
    const engine = loadedEngine()

    // S1 only (the default stimulusIds)
    const res = await exportWith(engine, { metricInstanceIds: ['absoluteTime-inst'] })

    const lines = res.dataContent.split('\n')
    const header = lines[0]
    expect(header).toBe('Participant_ID,Participant,Stimulus,AOI,Metric,Unit,Value')

    expect(lines).toContain('0,ParticipantOne,StimulusOne,Nav,Absolute Dwell Time,ms,1000')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,CTA,Absolute Dwell Time,ms,1000')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,No_AOI,Absolute Dwell Time,ms,0')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,Any_Fixation,Absolute Dwell Time,ms,2000')

    expect(lines).toContain('1,ParticipantTwo,StimulusOne,Nav,Absolute Dwell Time,ms,500')
    expect(lines).toContain('1,ParticipantTwo,StimulusOne,CTA,Absolute Dwell Time,ms,0')
  })

  it('writes Any_Fixation only for metrics with a whole-stimulus value', async () => {
    // `fixated` never fills the slot (it printed 0 for a participant with
    // fixations), `relativeTime` fills it with its own denominator (100 %).
    const data = createTestData()
    data.metricInstances.push(
      { id: 'fixated-inst', baseId: 'fixated', params: {}, label: 'Fixated', projection: { kind: 'identity-aoi-vector' } },
      { id: 'share-inst', baseId: 'relativeTime', params: {}, label: 'Share', projection: { kind: 'identity-aoi-vector' } }
    )
    const ids = ['absoluteTime-inst', 'fixated-inst', 'share-inst']

    const long = (await exportWith(loadedEngine(data), { metricInstanceIds: ids })).dataContent.split('\n')
    const anyFixation = long.filter(l => l.split(',')[3] === 'Any_Fixation').map(l => l.split(',')[4])
    expect(new Set(anyFixation)).toEqual(new Set(['Absolute Dwell Time']))
    expect(long).toContain('0,ParticipantOne,StimulusOne,Nav,Fixated,%,100')

    const wide = (await exportWith(loadedEngine(data), { metricInstanceIds: ids, format: 'wide' })).dataContent
    const header = wide.split('\n')[0].split(',')
    expect(header.filter(h => h.endsWith('_Any_Fixation'))).toEqual(['Absolute_Dwell_Time_Any_Fixation'])
    expect(header).toContain('Fixated_No_AOI')
  })

  it('grouped export: SD is about the mean even when the group value is a sum', async () => {
    const data = createTestData()
    data.metricInstances.find(i => i.id === 'absoluteTime-inst')!.reduction = 'sum'

    const res = await exportWith(loadedEngine(data), {
      metricInstanceIds: ['absoluteTime-inst'],
      groups: [{ name: 'All', participantIds: [0, 1] }],
    })

    // Nav dwell is 1000 and 500: sum 1500, mean 750, sample SD = sqrt(2 * 250^2) = 250 * sqrt(2)
    const nav = res.dataContent.split('\n').find(l => l.split(',')[2] === 'Nav')!.split(',')
    expect(nav.slice(5, 8)).toEqual(['sum', '1500', '2'])
    // Written to 7 significant digits.
    expect(nav[8]).toBe('353.5534')
  })

  it('exports long format with windowed instances, adding Window_Start and Window_End columns', async () => {
    const engine = loadedEngine()

    const res = await exportWith(engine, { metricInstanceIds: ['absoluteTime-windowed-inst'] })

    const lines = res.dataContent.split('\n')
    const header = lines[0]
    expect(header).toBe('Participant_ID,Participant,Stimulus,Window_Start,Window_End,AOI,Metric,Unit,Value')

    expect(lines).toContain('0,ParticipantOne,StimulusOne,0,1000,Nav,Time on AOI Windowed,ms,1000')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,1000,2000,CTA,Time on AOI Windowed,ms,1000')
  })

  it('exports long format with relational instance, adding Participant_B column', async () => {
    const engine = loadedEngine()

    const res = await exportWith(engine, { metricInstanceIds: ['participantPairSimilarity-inst'] })

    const lines = res.dataContent.split('\n')
    const header = lines[0]
    expect(header).toBe('Participant_ID,Participant,Stimulus,Participant_B,Metric,Unit,Value')

    // P1 vs P2 exactly once (i < j)
    expect(lines.find(l => l.startsWith('0,ParticipantOne,StimulusOne,ParticipantTwo'))).toBeDefined()
  })

  it('exports wide format with case-per-row, sanitizing and de-duplicating column names', async () => {
    const engine = loadedEngine()

    // Both S1 and S2
    const res = await exportWith(engine, { stimulusIds: [0, 1], metricInstanceIds: ['absoluteTime-inst'], format: 'wide' })

    const lines = res.dataContent.split('\n')
    const header = lines[0].split(',')

    expect(header.slice(0, 3)).toEqual(['Participant_ID', 'Participant', 'Stimulus'])

    expect(header).toContain('Absolute_Dwell_Time_Nav')
    expect(header).toContain('Absolute_Dwell_Time_CTA')
    expect(header).toContain('Absolute_Dwell_Time_Logo')
    expect(header).toContain('Absolute_Dwell_Time_No_AOI')
    expect(header).toContain('Absolute_Dwell_Time_Any_Fixation')

    const p1s1Row = lines.find(l => l.includes('0,ParticipantOne,StimulusOne'))!
    const p1s1Fields = p1s1Row.split(',')
    const navIdx = header.indexOf('Absolute_Dwell_Time_Nav')
    const ctaIdx = header.indexOf('Absolute_Dwell_Time_CTA')
    const logoIdx = header.indexOf('Absolute_Dwell_Time_Logo')
    const noAoiIdx = header.indexOf('Absolute_Dwell_Time_No_AOI')
    const anyFixIdx = header.indexOf('Absolute_Dwell_Time_Any_Fixation')

    expect(p1s1Fields[navIdx]).toBe('1000')
    expect(p1s1Fields[ctaIdx]).toBe('1000')
    expect(p1s1Fields[logoIdx]).toBe('')
    expect(p1s1Fields[noAoiIdx]).toBe('0')
    expect(p1s1Fields[anyFixIdx]).toBe('2000')
  })

  it('verifies never-fixated AOIs in TTFF export as empty cells (never -1)', async () => {
    const engine = loadedEngine()

    const res = await exportWith(engine, { metricInstanceIds: ['timeToFirstFixation-inst'] })

    const lines = res.dataContent.split('\n')
    expect(lines).toContain('1,ParticipantTwo,StimulusOne,CTA,Time To First Fixation,ms,')
    expect(lines).not.toContain('1,ParticipantTwo,StimulusOne,CTA,Time To First Fixation,ms,-1')
  })

  it('computes ticked AOIs as a plot selection does: other AOIs count as No AOI', async () => {
    const engine = loadedEngine()
    const res = await exportWith(engine, {
      metricInstanceIds: ['absoluteTime-inst'],
      aoiNames: new Set(['Nav']),
      includeCodebook: true,
    })
    // CTA is not ticked: no row of its own, its 1000 ms joins No_AOI.
    expect(res.dataContent.split('\n')).toEqual([
      'Participant_ID,Participant,Stimulus,AOI,Metric,Unit,Value',
      '0,ParticipantOne,StimulusOne,Nav,Absolute Dwell Time,ms,1000',
      '0,ParticipantOne,StimulusOne,No_AOI,Absolute Dwell Time,ms,1000',
      '0,ParticipantOne,StimulusOne,Any_Fixation,Absolute Dwell Time,ms,2000',
      '1,ParticipantTwo,StimulusOne,Nav,Absolute Dwell Time,ms,500',
      '1,ParticipantTwo,StimulusOne,No_AOI,Absolute Dwell Time,ms,1000',
      '1,ParticipantTwo,StimulusOne,Any_Fixation,Absolute Dwell Time,ms,1500',
    ])
    expect(res.codebookContent).toContain(',full,Nav,')

    const wide = await exportWith(engine, {
      metricInstanceIds: ['absoluteTime-inst'],
      format: 'wide',
      aoiNames: new Set(['Nav']),
    })
    const header = wide.dataContent.split('\n')[0]
    expect(header).toContain('Absolute_Dwell_Time_Nav')
    expect(header).not.toContain('CTA')
  })

  it('leaves out No_AOI rows and columns as a plot hiding No AOI does, values unchanged', async () => {
    const engine = loadedEngine()
    const res = await exportWith(engine, {
      metricInstanceIds: ['absoluteTime-inst'],
      aoiNames: new Set(['Nav']),
      hideNoAoi: true,
      includeCodebook: true,
    })
    expect(res.dataContent.split('\n')).toEqual([
      'Participant_ID,Participant,Stimulus,AOI,Metric,Unit,Value',
      '0,ParticipantOne,StimulusOne,Nav,Absolute Dwell Time,ms,1000',
      '0,ParticipantOne,StimulusOne,Any_Fixation,Absolute Dwell Time,ms,2000',
      '1,ParticipantTwo,StimulusOne,Nav,Absolute Dwell Time,ms,500',
      '1,ParticipantTwo,StimulusOne,Any_Fixation,Absolute Dwell Time,ms,1500',
    ])
    expect(res.codebookContent).toContain(',full,Nav (No_AOI left out),')

    const wide = await exportWith(engine, {
      metricInstanceIds: ['absoluteTime-inst'],
      format: 'wide',
      hideNoAoi: true,
    })
    const [header, p1] = wide.dataContent.split('\n')
    expect(header).toBe(
      'Participant_ID,Participant,Stimulus,Absolute_Dwell_Time_Nav,Absolute_Dwell_Time_CTA,Absolute_Dwell_Time_Any_Fixation'
    )
    expect(p1).toBe('0,ParticipantOne,StimulusOne,1000,1000,2000')
  })

  it('generates a descriptive sidecar codebook CSV', async () => {
    const engine = loadedEngine()

    const res = await exportWith(engine, {
      stimulusIds: [0, 1],
      metricInstanceIds: ['absoluteTime-inst', 'absoluteTime-windowed-inst'],
      includeCodebook: true,
    })

    expect(res.codebookContent).not.toBeNull()
    const cbLines = res.codebookContent!.split('\n')
    const cbHeader = cbLines[0]
    expect(cbHeader).toBe(
      'Metric,Metric_ID,Base_Metric,Base_Id,Unit,Measurement_Class,Parameters,Projection,Window,Output_Shape,Empty_When,Time_Range,AOIs,Participants,Stimuli,AOI_Missing'
    )

    expect(cbLines).toContain(
      'Absolute Dwell Time,absoluteTime-inst,Absolute dwell time,absoluteTime,ms,extensive,,,,aoi-vector,Never: what was not observed counts as 0.,full,All,"ParticipantOne, ParticipantTwo","StimulusOne, StimulusTwo",false'
    )
  })

  it('verifies CSV escaping and options like delimiter/decimal comma', async () => {
    const engine = loadedEngine()

    const res = await exportWith(engine, {
      metricInstanceIds: ['absoluteTime-inst'],
      csvOptions: { delimiter: ';', decimalSeparator: ',' },
    })

    const lines = res.dataContent.split('\n')
    // A BOM, so Excel reads the names as UTF-8.
    expect(lines[0]).toBe('﻿Participant_ID;Participant;Stimulus;AOI;Metric;Unit;Value')
    expect(lines).toContain('0;ParticipantOne;StimulusOne;Nav;Absolute Dwell Time;ms;1000')
  })

  it('clamps windowed timelines to each participant own recording end (ragged, no fabricated rows)', async () => {
    const engine = loadedEngine()

    const res = await exportWith(engine, { metricInstanceIds: ['absoluteTime-windowed-inst'] })

    const lines = res.dataContent.split('\n')
    // P1 recorded to 2000 ms → windows [0,1000) and [1000,2000)
    expect(lines.some(l => l.startsWith('0,ParticipantOne,StimulusOne,1000,2000'))).toBe(true)
    // P2 recorded to 1500 ms → only [0,1000) fits; the second window must NOT
    // be fabricated from the stimulus-global end time
    expect(lines.some(l => l.startsWith('1,ParticipantTwo,StimulusOne,0,1000'))).toBe(true)
    expect(lines.some(l => l.startsWith('1,ParticipantTwo,StimulusOne,1000,'))).toBe(false)
  })

  it('rejects contract-incompatible instances at the mapper, not only in the modal UI', async () => {
    const engine = loadedEngine()

    await expect(
      exportWith(engine, { format: 'wide', metricInstanceIds: ['absoluteTime-windowed-inst'] })
    ).rejects.toThrow(/Not exportable in wide format: Time on AOI Windowed/)
  })

  it('exports a relational metric in wide format as the full matrix grid', async () => {
    const engine = loadedEngine()

    const res = await exportWith(engine, { metricInstanceIds: ['participantPairSimilarity-inst'], format: 'wide' })

    const lines = res.dataContent.split('\n')
    const header = lines[0].split(',')
    expect(new Set(header).size).toBe(header.length)

    const colP1 = header.indexOf('Levenshtein_similarity_ParticipantOne')
    const colP2 = header.indexOf('Levenshtein_similarity_ParticipantTwo')
    expect(colP1).toBeGreaterThan(-1)
    expect(colP2).toBeGreaterThan(-1)

    const rowP1 = lines.find(l => l.startsWith('0,ParticipantOne,StimulusOne'))!.split(',')
    const rowP2 = lines.find(l => l.startsWith('1,ParticipantTwo,StimulusOne'))!.split(',')

    // The off-diagonal cells carry the pair value symmetrically; emitted
    // verbatim from the group result (diagonal included).
    expect(rowP1[colP2]).not.toBe('')
    expect(rowP1[colP2]).toBe(rowP2[colP1])
  })

  it('exports exactly the selected participants, in both formats', async () => {
    const engine = loadedEngine()

    const long = await exportWith(engine, { participantIds: [1], metricInstanceIds: ['absoluteTime-inst'] })
    const longLines = long.dataContent.split('\n')
    expect(longLines.some(l => l.startsWith('1,ParticipantTwo,'))).toBe(true)
    expect(longLines.some(l => l.startsWith('0,ParticipantOne,'))).toBe(false)

    const wide = await exportWith(engine, { participantIds: [1], metricInstanceIds: ['participantPairSimilarity-inst'], format: 'wide' })
    const wideHeader = wide.dataContent.split('\n')[0].split(',')
    // Relational columns cover only the selected participants
    expect(wideHeader).toContain('Levenshtein_similarity_ParticipantTwo')
    expect(wideHeader).not.toContain('Levenshtein_similarity_ParticipantOne')
  })

  it('gives a participant with no fixation on a stimulus no rows, and lists the trial', async () => {
    // The same rule for the app and the CLI: unrecorded is not zero.
    const data = makeDataType([[[[0, 1000, 0, 1]], []]], {
      stimuli: { data: [['S1', 'StimulusTwo']], orderVector: [0] },
      participants: {
        data: [
          ['P1', 'ParticipantOne'],
          ['P2', 'ParticipantTwo'],
        ],
        orderVector: [0, 1],
      },
      metricInstances: [
        {
          id: 'absoluteTime-inst',
          baseId: 'absoluteTime',
          params: {},
          label: 'Absolute Dwell Time',
          projection: { kind: 'identity-aoi-vector' as const },
        },
      ],
      aois: { data: [[['dummy', 'dummy', 'gray'], ['Logo', 'Logo', 'green']]], orderVector: [[1]] },
    })
    const res = await exportWith(loadedEngine(data), { metricInstanceIds: ['absoluteTime-inst'] })
    const lines = res.dataContent.split('\n')
    expect(lines.some(l => l.includes(',ParticipantOne,StimulusTwo,'))).toBe(true)
    expect(lines.some(l => l.includes(',ParticipantTwo,'))).toBe(false)
    expect(res.noFixation).toEqual([{ participant: 'ParticipantTwo', stimulus: 'StimulusTwo' }])
  })

  it('rejects a non-finite or inverted time range', async () => {
    const engine = loadedEngine()

    const base = { metricInstanceIds: ['absoluteTime-inst'] }
    await expect(
      exportWith(engine, { ...base, timeStart: Number.NaN })
    ).rejects.toThrow(/Time range/)
    await expect(
      exportWith(engine, { ...base, timeStart: -5 })
    ).rejects.toThrow(/Time range/)
    await expect(
      exportWith(engine, { ...base, timeStart: 1000, timeEnd: 500 })
    ).rejects.toThrow(/Time end/)
  })

  it('assigns collision-proof labels even when a base label already carries a suffix', () => {
    const mk = (id: string, label: string) =>
      ({ id, baseId: 'absoluteTime', params: {}, label, projection: { kind: 'identity-aoi-vector' } }) as MetricInstance
    const labels = deduplicateMetricLabels([
      mk('a', 'Dwell'),
      mk('b', 'Dwell'),
      mk('c', 'Dwell (2)'),
    ])
    expect(labels.get('a')).toBe('Dwell')
    expect(labels.get('b')).toBe('Dwell (2)')
    expect(labels.get('c')).toBe('Dwell (2) (2)')
    expect(new Set(labels.values()).size).toBe(3)
  })

  it('keeps a real AOI displayed-named No_AOI distinct from the synthetic column in wide format', async () => {
    const data = createTestData()
    // Rename S1's "Nav" so its displayed name collides with the synthetic slot.
    data.aois.data[0][1] = ['Nav', 'No_AOI', 'red']
    const engine = loadedEngine(data)

    const res = await exportWith(engine, { metricInstanceIds: ['absoluteTime-inst'], format: 'wide' })

    const lines = res.dataContent.split('\n')
    const header = lines[0].split(',')
    expect(new Set(header).size).toBe(header.length)

    const realIdx = header.indexOf('Absolute_Dwell_Time_No_AOI')
    const syntheticIdx = header.indexOf('Absolute_Dwell_Time_No_AOI_2')
    expect(realIdx).toBeGreaterThan(-1)
    expect(syntheticIdx).toBeGreaterThan(-1)

    // P1: 1000 ms on the renamed AOI, and no fixation outside any AOI.
    const p1Row = lines.find(l => l.startsWith('0,ParticipantOne,StimulusOne'))!.split(',')
    expect(p1Row[realIdx]).toBe('1000')
    expect(p1Row[syntheticIdx]).toBe('0')
  })
})

describe('wide-format header dedup', () => {
  it('suffixes metric labels that collide with key columns or with each other', async () => {
    const data = createTestData()
    const labels = ['Participant', 'Stimulus', 'Mean dwell', 'Mean_dwell']
    data.metricInstances.push(
      ...labels.map((label, i) => ({
        id: `scalar-${i}`,
        baseId: 'absoluteTime',
        params: {},
        label,
        projection: { kind: 'aggregate-aoi' as const, reducer: 'max' as const },
      }))
    )
    const res = await exportWith(loadedEngine(data), {
      metricInstanceIds: labels.map((_, i) => `scalar-${i}`),
      format: 'wide',
    })
    expect(res.dataContent.split('\n')[0].split(',')).toEqual([
      'Participant_ID',
      'Participant',
      'Stimulus',
      'Participant_2',
      'Stimulus_2',
      'Mean_dwell',
      'Mean_dwell_2',
    ])
  })
})

describe('wide-format column preview', () => {
  const inst = (label: string, kind: string): MetricInstance =>
    ({ id: label, baseId: 'x', params: {}, label, projection: { kind } }) as unknown as MetricInstance

  it('gives one pattern per output shape, with whitespace sanitised', () => {
    const patterns = wideFormatColumnPatterns(
      [
        inst('Plain Scalar', 'identity-scalar'),
        inst('Per AOI', 'identity-aoi-vector'),
        inst('AOI Pair', 'identity-aoi-pair-matrix'),
        inst('Pair Sim', 'identity-participant-pair-matrix'),
      ],
      i => i.label
    )
    expect(patterns).toEqual([
      'Plain_Scalar',
      'Per_AOI_<AOI>',
      'AOI_Pair_<From>_to_<To>',
      'Pair_Sim_<Participant>',
    ])
  })

  it('previews the exact prefix of a real wide export header', async () => {
    const engine = loadedEngine()
    const res = await exportWith(engine, { metricInstanceIds: ['absoluteTime-inst'], format: 'wide' })
    const [pattern] = wideFormatColumnPatterns(
      engine.metadata!.metricInstances.filter(i => i.id === 'absoluteTime-inst'),
      i => i.label
    )
    const header = res.dataContent.split('\n')[0].split(',')
    expect(header.slice(0, KEY_COLUMNS.length)).toEqual([...KEY_COLUMNS])
    expect(pattern).toBe('Absolute_Dwell_Time_<AOI>')
    expect(header[KEY_COLUMNS.length].startsWith(pattern.replace('<AOI>', ''))).toBe(true)
  })
})

describe('ticked AOI names', () => {
  it('resolve to the same AOI list as a saved selection holding them', () => {
    const engine = loadedEngine()
    const bySelection = getAois(engine, 0, 1)
    expect(getAois(engine, 0, new Set(['Nav']))).toBe(bySelection)
    expect(bySelection.map(aoi => aoi.displayedName)).toEqual(['Nav'])
  })

  it('work without any saved selection holding them', async () => {
    const res = await exportWith(loadedEngine(), {
      metricInstanceIds: ['absoluteTime-inst'],
      aoiNames: new Set(['CTA']),
    })
    const lines = res.dataContent.split('\n')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,CTA,Absolute Dwell Time,ms,1000')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,No_AOI,Absolute Dwell Time,ms,1000')
    expect(lines.some(line => line.includes(',Nav,'))).toBe(false)
  })
})

describe('export AOI checklist', () => {
  it("lists only the chosen stimuli's AOIs and sends only listed ticks", () => {
    const engine = loadedEngine()
    const names = (items: { value: string }[]) => items.map(item => item.value)
    expect(names(aoiChecklistItems(engine))).toEqual(['Nav', 'CTA', 'Logo'])
    const s1 = aoiChecklistItems(engine, new Set(['0']))
    expect(names(s1)).toEqual(['Nav', 'CTA'])
    // A tick on an AOI the chosen stimuli lack neither narrows nor leaks.
    expect(tickedAoiNames(s1, new Set(['Nav', 'CTA', 'Logo']))).toBeUndefined()
    expect([...tickedAoiNames(s1, new Set(['Nav', 'Logo']))!]).toEqual(['Nav'])
  })
})
