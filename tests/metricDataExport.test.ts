import { tableOfRows } from './helpers/libraryTables'
import { describe, it, expect } from 'vitest'
import { DataEngine } from '../src/lib/data/engine/dataEngine.svelte'
import { getAois } from '../src/lib/data/engine'
import {
  exportMetrics,
  deduplicateMetricLabels,
  METRIC_EXPORT_CONTRACT_LONG,
  METRIC_EXPORT_CONTRACT_WIDE,
  KEY_COLUMNS,
  CLASSIFIED_BY_COLUMN,
  wideFormatColumnPatterns,
  type MetricDataExportOptions,
} from '../src/lib/data/export/mappers/metrics'
import { instanceMatchesContract, type MetricInstance } from '../src/lib/metrics'
import type { DataType } from '../src/lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { mediaTable } from './helpers/media'
import { aoiItems, tickedAoiNames } from '../src/lib/modals/export/shared/aois'

function createTestData(navName = 'Nav'): DataType {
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
    stimuli: tableOfRows([
        ['S1', 'StimulusOne'],
        ['S2', 'StimulusTwo'],
      ], [0, 1]),
    participants: tableOfRows([
        ['P1', 'ParticipantOne'],
        ['P2', 'ParticipantTwo'],
      ], [0, 1]),
    participantsSelections: [
      {
        id: 1,
        name: 'Group 1',
        members: [0, 1],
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
  }, {
    rows: [
      // S1 AOIs: index 0 points at no AOI, index 1 Nav, index 2 CTA
      [
        ['dummy', ''],
        ['Nav', navName, 'red'],
        ['CTA', 'CTA', 'blue'],
      ],
      // S2 AOIs: index 0 points at no AOI, index 1 Logo
      [
        ['dummy', ''],
        ['Logo', 'Logo', 'green'],
      ],
    ],
    selections: [{ id: 1, name: 'Nav only', members: ['Nav'] }],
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

    const caps = engine.studyBits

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
    expect(header).toBe('Participant_ID,Participant,Stimulus,Classified_By,AOI,Metric,Unit,Value')

    expect(lines).toContain('0,ParticipantOne,StimulusOne,The file,Nav,Absolute Dwell Time,ms,1000')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,The file,CTA,Absolute Dwell Time,ms,1000')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,The file,No_AOI,Absolute Dwell Time,ms,0')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,The file,Any_Fixation,Absolute Dwell Time,ms,2000')

    expect(lines).toContain('1,ParticipantTwo,StimulusOne,The file,Nav,Absolute Dwell Time,ms,500')
    expect(lines).toContain('1,ParticipantTwo,StimulusOne,The file,CTA,Absolute Dwell Time,ms,0')
  })

  it('keeps an AOI the user named Outside apart from the Outside_Stimulus slot', async () => {
    // A video of known size: Outside can occur without gaze positions (a fixation before or after it).
    const data = { ...createTestData('Outside'), media: mediaTable([{ stimulus: 0, kind: 'video', width: 1920, height: 1080 }]) }
    const lines = (await exportWith(loadedEngine(data), { metricInstanceIds: ['absoluteTime-inst'] })).dataContent.split('\n')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,The file,Outside,Absolute Dwell Time,ms,1000')
    expect(lines.filter(l => l.startsWith('0,ParticipantOne,StimulusOne,The file,Outside_Stimulus,'))).toHaveLength(1)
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
    const anyFixation = long.filter(l => l.split(',')[4] === 'Any_Fixation').map(l => l.split(',')[5])
    expect(new Set(anyFixation)).toEqual(new Set(['Absolute Dwell Time']))
    expect(long).toContain('0,ParticipantOne,StimulusOne,The file,Nav,Fixated,%,100')

    const wide = (await exportWith(loadedEngine(data), { metricInstanceIds: ids, format: 'wide' })).dataContent
    const header = wide.split('\n')[0].split(',')
    expect(header.filter(h => h.endsWith('_Any_Fixation'))).toEqual(['Absolute_Dwell_Time_Any_Fixation'])
    expect(header).toContain('Fixated_No_AOI')
  })

  it('exports long format with windowed instances, adding Window_Start and Window_End columns', async () => {
    const engine = loadedEngine()

    const res = await exportWith(engine, { metricInstanceIds: ['absoluteTime-windowed-inst'] })

    const lines = res.dataContent.split('\n')
    const header = lines[0]
    expect(header).toBe('Participant_ID,Participant,Stimulus,Classified_By,Window_Start,Window_End,AOI,Metric,Unit,Value')

    expect(lines).toContain('0,ParticipantOne,StimulusOne,The file,0,1000,Nav,Time on AOI Windowed,ms,1000')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,The file,1000,2000,CTA,Time on AOI Windowed,ms,1000')
  })

  it('exports long format with relational instance, adding Participant_B column', async () => {
    const engine = loadedEngine()

    const res = await exportWith(engine, { metricInstanceIds: ['participantPairSimilarity-inst'] })

    const lines = res.dataContent.split('\n')
    const header = lines[0]
    expect(header).toBe('Participant_ID,Participant,Stimulus,Classified_By,Participant_B,Metric,Unit,Value')

    // P1 vs P2 exactly once (i < j)
    expect(lines.find(l => l.startsWith('0,ParticipantOne,StimulusOne,The file,ParticipantTwo'))).toBeDefined()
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
    expect(lines).toContain('1,ParticipantTwo,StimulusOne,The file,CTA,Time To First Fixation,ms,')
    expect(lines).not.toContain('1,ParticipantTwo,StimulusOne,The file,CTA,Time To First Fixation,ms,-1')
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
      'Participant_ID,Participant,Stimulus,Classified_By,AOI,Metric,Unit,Value',
      '0,ParticipantOne,StimulusOne,The file,Nav,Absolute Dwell Time,ms,1000',
      '0,ParticipantOne,StimulusOne,The file,No_AOI,Absolute Dwell Time,ms,1000',
      '0,ParticipantOne,StimulusOne,The file,Any_Fixation,Absolute Dwell Time,ms,2000',
      '1,ParticipantTwo,StimulusOne,The file,Nav,Absolute Dwell Time,ms,500',
      '1,ParticipantTwo,StimulusOne,The file,No_AOI,Absolute Dwell Time,ms,1000',
      '1,ParticipantTwo,StimulusOne,The file,Any_Fixation,Absolute Dwell Time,ms,1500',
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
      'Participant_ID,Participant,Stimulus,Classified_By,AOI,Metric,Unit,Value',
      '0,ParticipantOne,StimulusOne,The file,Nav,Absolute Dwell Time,ms,1000',
      '0,ParticipantOne,StimulusOne,The file,Any_Fixation,Absolute Dwell Time,ms,2000',
      '1,ParticipantTwo,StimulusOne,The file,Nav,Absolute Dwell Time,ms,500',
      '1,ParticipantTwo,StimulusOne,The file,Any_Fixation,Absolute Dwell Time,ms,1500',
    ])
    expect(res.codebookContent).toContain(',full,Nav (No_AOI left out),')

    const wide = await exportWith(engine, {
      metricInstanceIds: ['absoluteTime-inst'],
      format: 'wide',
      hideNoAoi: true,
    })
    const [header, p1] = wide.dataContent.split('\n')
    expect(header).toBe(
      'Participant_ID,Participant,Stimulus,Classified_By,Absolute_Dwell_Time_Nav,Absolute_Dwell_Time_CTA,Absolute_Dwell_Time_Any_Fixation'
    )
    expect(p1).toBe('0,ParticipantOne,StimulusOne,The file,1000,1000,2000')
  })

  it('leaves out No_AOI and Outside_Stimulus alike under AOIs only', async () => {
    // A video of known size tells Outside apart: the stimulus carries the entry.
    const data = { ...createTestData(), media: mediaTable([{ stimulus: 0, kind: 'video', width: 1920, height: 1080 }]) }
    const engine = loadedEngine(data)
    const shown = await exportWith(engine, { metricInstanceIds: ['absoluteTime-inst'] })
    expect(shown.dataContent).toContain(',No_AOI,')
    expect(shown.dataContent).toContain(',Outside_Stimulus,')

    const res = await exportWith(engine, { metricInstanceIds: ['absoluteTime-inst'], hideNoAoi: true, includeCodebook: true })
    const aois = res.dataContent.split('\n').slice(1).map(l => l.split(',')[4])
    expect(new Set(aois)).toEqual(new Set(['Nav', 'CTA', 'Any_Fixation']))
    expect(res.codebookContent).toContain(',full,All (No_AOI and Outside_Stimulus left out),')

    const wide = await exportWith(engine, { metricInstanceIds: ['absoluteTime-inst'], format: 'wide', hideNoAoi: true })
    expect(wide.dataContent.split('\n')[0]).toBe(
      'Participant_ID,Participant,Stimulus,Classified_By,Absolute_Dwell_Time_Nav,Absolute_Dwell_Time_CTA,Absolute_Dwell_Time_Any_Fixation'
    )
  })

  it('writes a transition matrix by slot, with Outside_Stimulus cells only where the result carries the entry', async () => {
    const withMatrix = (media: Parameters<typeof mediaTable>[0]) => {
      const data = { ...createTestData(), media: mediaTable(media) }
      data.metricInstances.push({
        id: 'transitionCount-inst',
        baseId: 'transitionCount',
        params: { mode: 'fixation' },
        label: 'Transitions',
        projection: { kind: 'identity-aoi-pair-matrix' as const },
      })
      return loadedEngine(data)
    }
    const rowsOf = async (engine: DataEngine) =>
      (await exportWith(engine, { metricInstanceIds: ['transitionCount-inst'], participantIds: [1] })).dataContent.split('\n').slice(1)

    // No picture or video: Nav, CTA and No AOI, 3 x 3 cells.
    const plain = await rowsOf(withMatrix([]))
    expect(plain).toHaveLength(9)
    expect(plain.some(l => l.includes('Outside_Stimulus'))).toBe(false)
    expect(plain.some(l => l.includes(',Nav,No_AOI,'))).toBe(true)

    // A video of known size: Outside_Stimulus is a row and a column too, 4 x 4.
    const video = await rowsOf(withMatrix([{ stimulus: 0, kind: 'video', width: 1920, height: 1080 }]))
    expect(video).toHaveLength(16)
    expect(video.filter(l => l.includes('Outside_Stimulus'))).toHaveLength(7)
    // P2 goes Nav then No AOI: the count sits in its (Nav, No_AOI) cell.
    expect(video.find(l => l.includes(',Nav,No_AOI,'))?.endsWith(',1')).toBe(true)
  })

  it('gives the wide table an Outside_Stimulus column only where a result carries the entry', async () => {
    const wideHeader = async (media: Parameters<typeof mediaTable>[0]) =>
      (
        await exportWith(loadedEngine({ ...createTestData(), media: mediaTable(media) }), {
          metricInstanceIds: ['absoluteTime-inst'],
          stimulusIds: [0, 1],
          format: 'wide',
        })
      ).dataContent.split('\n')
    // A picture of known size, but the recordings have no gaze positions: Outside cannot occur.
    const [pictureHeader] = await wideHeader([{ stimulus: 0, width: 1920, height: 1080 }])
    expect(pictureHeader).toContain('Absolute_Dwell_Time_No_AOI')
    expect(pictureHeader).not.toContain('Outside_Stimulus')

    // A video on the first stimulus: its rows fill the column, the second stimulus's stay empty.
    const [header, ...rows] = await wideHeader([{ stimulus: 0, kind: 'video', width: 1920, height: 1080 }])
    const col = header.split(',').indexOf('Absolute_Dwell_Time_Outside_Stimulus')
    expect(col).toBeGreaterThan(header.split(',').indexOf('Absolute_Dwell_Time_No_AOI'))
    expect(rows.find(l => l.startsWith('0,ParticipantOne,StimulusOne'))?.split(',')[col]).toBe('0')
    expect(rows.find(l => l.startsWith('0,ParticipantOne,StimulusTwo'))?.split(',')[col]).toBe('')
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
      'Metric,Metric_ID,Base_Metric,Base_Id,Unit,Measurement_Class,Parameters,Projection,Window,Output_Shape,Empty_When,Time_Range,AOIs,Participants,Stimuli,AOI_Missing,Precision,Classification'
    )

    expect(cbLines).toContain(
      `Absolute Dwell Time,absoluteTime-inst,Absolute dwell time,absoluteTime,ms,extensive,,,,aoi-vector,Never: what was not observed counts as 0.,full,All,"ParticipantOne, ParticipantTwo","StimulusOne, StimulusTwo",false,7 significant digits,"Eye movements are those classified by the eye tracker's software, as exported."`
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
    expect(lines[0]).toBe('﻿Participant_ID;Participant;Stimulus;Classified_By;AOI;Metric;Unit;Value')
    expect(lines).toContain('0;ParticipantOne;StimulusOne;The file;Nav;Absolute Dwell Time;ms;1000')
  })

  it('clamps windowed timelines to each participant own recording end (ragged, no fabricated rows)', async () => {
    const engine = loadedEngine()

    const res = await exportWith(engine, { metricInstanceIds: ['absoluteTime-windowed-inst'] })

    const lines = res.dataContent.split('\n')
    // P1 recorded to 2000 ms → windows [0,1000) and [1000,2000)
    expect(lines.some(l => l.startsWith('0,ParticipantOne,StimulusOne,The file,1000,2000'))).toBe(true)
    // P2 recorded to 1500 ms → only [0,1000) fits; the second window must NOT
    // be fabricated from the stimulus-global end time
    expect(lines.some(l => l.startsWith('1,ParticipantTwo,StimulusOne,The file,0,1000'))).toBe(true)
    expect(lines.some(l => l.startsWith('1,ParticipantTwo,StimulusOne,The file,1000,'))).toBe(false)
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

  it('gives a participant with no fixation on a stimulus no rows, and lists the recording', async () => {
    // The same rule for the app and the CLI: unrecorded is not zero.
    const data = makeDataType([[[[0, 1000, 0, 1]], []]], {
      stimuli: tableOfRows([['S1', 'StimulusTwo']], [0]),
      participants: tableOfRows([
          ['P1', 'ParticipantOne'],
          ['P2', 'ParticipantTwo'],
        ], [0, 1]),
      metricInstances: [
        {
          id: 'absoluteTime-inst',
          baseId: 'absoluteTime',
          params: {},
          label: 'Absolute Dwell Time',
          projection: { kind: 'identity-aoi-vector' as const },
        },
      ],
    }, { rows: [[['dummy', ''], ['Logo', 'Logo', 'green']]] })
    const res = await exportWith(loadedEngine(data), { metricInstanceIds: ['absoluteTime-inst'] })
    const lines = res.dataContent.split('\n')
    expect(lines.some(l => l.includes(',ParticipantOne,StimulusTwo,The file,'))).toBe(true)
    expect(lines.some(l => l.includes(',ParticipantTwo,'))).toBe(false)
    expect(res.notRecorded).toEqual([{ participant: 'ParticipantTwo', stimulus: 'StimulusTwo' }])
  })

  it('rejects a non-finite or inverted time range', async () => {
    const engine = loadedEngine()

    const base = { metricInstanceIds: ['absoluteTime-inst'] }
    await expect(
      exportWith(engine, { ...base, ranges: [{ start: Number.NaN }] })
    ).rejects.toThrow(/Time range/)
    await expect(
      exportWith(engine, { ...base, ranges: [{ start: -5 }] })
    ).rejects.toThrow(/Time range/)
    await expect(
      exportWith(engine, { ...base, ranges: [{ start: 1000, end: 500 }] })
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
    // "Nav" named so its name collides with the synthetic slot.
    const data = createTestData('No_AOI')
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
      'Classified_By',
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
    expect(header.slice(0, KEY_COLUMNS.length + 1)).toEqual([...KEY_COLUMNS, CLASSIFIED_BY_COLUMN])
    expect(pattern).toBe('Absolute_Dwell_Time_<AOI>')
    expect(header[KEY_COLUMNS.length + 1].startsWith(pattern.replace('<AOI>', ''))).toBe(true)
  })
})

describe('ticked AOI names', () => {
  it('resolve to the same AOI list as a saved selection holding them', () => {
    const engine = loadedEngine()
    const bySelection = getAois(engine, 0, 1)
    expect(getAois(engine, 0, new Set(['Nav']))).toBe(bySelection)
    expect(bySelection.map(aoi => aoi.name)).toEqual(['Nav'])
  })

  it('work without any saved selection holding them', async () => {
    const res = await exportWith(loadedEngine(), {
      metricInstanceIds: ['absoluteTime-inst'],
      aoiNames: new Set(['CTA']),
    })
    const lines = res.dataContent.split('\n')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,The file,CTA,Absolute Dwell Time,ms,1000')
    expect(lines).toContain('0,ParticipantOne,StimulusOne,The file,No_AOI,Absolute Dwell Time,ms,1000')
    expect(lines.some(line => line.includes(',Nav,'))).toBe(false)
  })
})

describe('export AOI pick', () => {
  it("lists only the chosen stimuli's AOIs and sends only listed picks", () => {
    const engine = loadedEngine()
    const names = (items: { key: string }[]) => items.map(item => item.key)
    expect(names(aoiItems(engine))).toEqual(['Nav', 'CTA', 'Logo'])
    const s1 = aoiItems(engine, ['0'])
    expect(names(s1)).toEqual(['Nav', 'CTA'])
    // A pick on an AOI the chosen stimuli lack neither narrows nor leaks.
    expect(tickedAoiNames(s1, ['Nav', 'CTA', 'Logo'])).toBeUndefined()
    expect([...(tickedAoiNames(s1, ['Nav', 'Logo']) ?? [])]).toEqual(['Nav'])
  })
})
