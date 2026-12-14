/**
 * Choices a question no longer offers: a saved read that named one keeps its
 * data as it was, and the import record says, from the stored answer each
 * time it is shown, what the read holds now. Nothing is saved for it.
 * Synthetic workspaces only.
 */
import { describe, expect, it, test } from 'vitest'
import { ingest } from '$lib/data/ingest/ingest'
import { QUESTIONS, TOBII_STIMULI, BEGAZE_EYE } from '$lib/data/ingest/formats/questions'
import { readAnswer, refusal, savedAnswer } from '$lib/data/ingest/kernel/question'
import { buildImportRecord } from '$lib/modals/import/import/importRecord'
import { OPTIONS, promptProblems, type Values } from '../src/cli/options'
import type { FileMetadataType } from '$lib/data/ingest/types'
import { nestedOf } from './helpers/evidenceFixtures'
import { saveAndOpen } from './helpers/workspaceFile'
import { workspaceEntries } from '$lib/data/export/mappers/workspace'

const INTERVALS_NOTE =
  'Stimuli were made from start and end events (IntervalStart, IntervalEnd) in GazePlotter 1.x and stay as they were. ' +
  'Importing the export again gives a stimulus per media shown, such as a screen recording, and lists them under Events as events that last, usable as a time range. ' +
  'AOIs, backgrounds and plots made on these stimuli do not carry over to a new import.'
const markersNote = (start: string, end: string) =>
  `Stimuli were made from your own start and end events (${start} and ${end}) in GazePlotter 1.x and stay as they were. ` +
  'Importing the export again gives a stimulus per media shown, such as a screen recording; pair these events under Events (Pair start and end events) to use them as a time range. ' +
  'AOIs, backgrounds and plots made on these stimuli do not carry over to a new import.'

const INTERVALS_LABEL = 'Start and end events (IntervalStart, IntervalEnd): glasses experiments'
const MARKERS_LABEL = 'Your own events: names ending in a start and an end suffix'

describe('a saved answer', () => {
  test.each([
    // As 1.11 and 1-12-0 saved it.
    ['tobii-stimuli=intervals', 'intervals', []],
    ['tobii-stimuli=markers -0;-1', 'markers', ['-0', '-1']],
    ['tobii-stimuli=web', 'web', []],
    ['begaze-eye=left', 'left', []],
    // As 1.9 and 1.10 saved it: the parser config as JSON.
    ['{"stimulusStartSuffix":"IntervalStart","stimulusEndSuffix":"IntervalEnd"}', 'intervals', []],
    ['{"stimulusStartSuffix":"_start","stimulusEndSuffix":"_end"}', 'markers', ['_start', '_end']],
    ['{"stimulusWeb":true}', 'web', []],
    // As 1.7 and 1.8 saved it: the suffixes, or the web word.
    [' IntervalStart; IntervalEnd', 'intervals', []],
    ['-0;-1', 'markers', ['-0', '-1']],
    ['WebStimulus', 'web', []],
  ])('%s names %s', (saved, word, params) => {
    const read = savedAnswer(QUESTIONS, saved)
    expect(read?.choice.word).toBe(word)
    expect(read?.params).toEqual(params)
  })

  test('that no question reads is none', () => {
    for (const saved of ['legacy', 'tobii-stimuli=both', 'tobii-stimuli=markers -0', '{"stimulusStartSuffix":"-0"}', '{oops', 'a;b;c', 'null', '[1,2]'])
      expect(savedAnswer(QUESTIONS, saved), saved).toBeNull()
  })

  test('a retired choice is never a live answer', () => {
    for (const text of ['intervals', 'markers -0;-1']) expect(readAnswer(TOBII_STIMULI, text), text).toBeNull()
  })

  test('a retired choice is refused by name; other text as written', () => {
    expect(refusal(TOBII_STIMULI, 'intervals')).toBe('media or web; intervals was a 1.x choice')
    expect(refusal(TOBII_STIMULI, 'markers -0;-1')).toBe('media or web; markers was a 1.x choice')
    expect(refusal(TOBII_STIMULI, 'both')).toBe('media or web, not both')
    expect(refusal(BEGAZE_EYE, '')).toBe('left or right, not nothing')
  })

  test('the command line says the same', () => {
    const values = (prompt: string[]): Values => ({ ...defaults(), prompt })
    expect(promptProblems(values(['tobii-stimuli=intervals']))).toEqual(['--prompt tobii-stimuli= takes media or web; intervals was a 1.x choice.'])
    expect(promptProblems(values(['tobii-stimuli=web']))).toEqual([])
  })
})

/** Every option at its default, as `parseArgs` gives them. */
function defaults(): Values {
  const entries = Object.entries(OPTIONS).map(([name, option]) => [name, 'default' in option ? option.default : undefined])
  return Object.fromEntries(entries)
}

// --- Workspaces ---------------------------------------------------------

/** A Tobii read as a saved workspace records it. */
const read = (userInputSetting: string, gazePlotterVersion: string): FileMetadataType => ({
  status: 'success',
  fileNames: ['study.tsv'],
  fileSizes: [1000],
  parseDate: '2025-05-01T10:00:00.000Z',
  parseDuration: 900,
  gazePlotterVersion,
  clientUserAgent: 'Agent/1.0',
  parseSettings: { type: 'tobii-with-event', columnDelimiter: '\t', rowDelimiter: '\r\n', encoding: 'utf-16le', userInputSetting, headerRowId: 0 },
  warnings: ['Events of the right eye were dropped.'],
})

// A 1.x interval workspace: each task a stimulus, AOIs drawn per task, and
// P2's Task 3 left out because its markers did not pair.
const TASKS = ['Task 1', 'Task 2', 'Task 3']
const EXCLUSIONS = [{ stimulus: 'Task 3', participant: 'P2', issues: [{ kind: 'unmatched-end', timeSeconds: 4.2 }] }]
const v6Data = {
  stimuli: { data: TASKS.map(t => [t, t]), orderVector: [0, 1, 2] },
  participants: { data: [['P1', 'P1'], ['P2', 'P2']], orderVector: [0, 1] },
  participantsSelections: [],
  categories: { data: [['Fixation', 'Fixation', '#000000']], orderVector: [0] },
  noAoiTreatment: { color: '#cbd5e1', displayedName: 'No AOI' },
  isOrdinalOnly: false,
  metricInstances: [],
  aois: { data: [[['Shelf', 'Shelf', '#ff0000']], [['Price', 'Price', '#00ff00']], [['Logo', 'Logo', '#0000ff']]], orderVector: [[0], [0], [0]] },
  stimuliMedia: {},
  // [stimulus][participant][row]: start, end, category, AOI labels.
  segments: [
    [[[0, 100, 0, 0], [100, 200, 0]], [[0, 80, 0]]],
    [[[0, 50, 0, 0]], [[0, 60, 0], [60, 90, 0, 0], [90, 120, 0]]],
    [[[0, 300, 0, 0]], []],
  ],
  spatialData: [
    [[[10, 10], [50, 50]], [[20, 20]]],
    [[[1, 1]], [[2, 2], [3, 3], [4, 4]]],
    [[[5, 5]], []],
  ],
  dataExclusions: EXCLUSIONS,
}
// The same rows, each AOI by its study-wide id: Shelf 0, Price 1, Logo 2.
const EXPECTED_ROWS = [
  [[[0, 100, 0, 0], [100, 200, 0]], [[0, 80, 0]]],
  [[[0, 50, 0, 1]], [[0, 60, 0], [60, 90, 0, 1], [90, 120, 0]]],
  [[[0, 300, 0, 2]], []],
]

const v6Workspace = (saved: FileMetadataType) =>
  new File([JSON.stringify({ version: 6, data: v6Data, gridItems: [], fileMetadata: saved })], 'study.json')

async function open(file: File) {
  const result = await ingest([file])
  const data = result.engine.toDataType()
  if (!data) throw new Error('no data')
  return { data, reads: result.reads ?? [] }
}

/** The import record's rows of the first read, by label. */
const detailsOf = (reads: readonly FileMetadataType[]) => buildImportRecord(null, reads, [], []).sources[0].details

describe('a 1.x interval workspace', () => {
  for (const [version, saved] of [
    ['1.10.6', '{"stimulusStartSuffix":"IntervalStart","stimulusEndSuffix":"IntervalEnd"}'],
    ['1.11.0', 'tobii-stimuli=intervals'],
  ])
    it(`saved by ${version} opens as it was, and the record says what it holds now`, async () => {
      const { data, reads } = await open(v6Workspace(read(saved, version)))
      expect(data.stimuli.itemName).toEqual(TASKS)
      expect(data.aois.list.map(a => a.name)).toEqual(['Shelf', 'Price', 'Logo'])
      expect(nestedOf(data.evidence, data.stimuli, data.participants)).toEqual(EXPECTED_ROWS)
      expect(data.dataExclusions).toEqual(EXCLUSIONS)
      // Nothing is added to the saved read: the note is said, not stored.
      expect(reads).toEqual([read(saved, version)])

      expect(detailsOf(reads).slice(0, 2)).toEqual([
        { label: 'Tobii Pro Lab stimuli', value: INTERVALS_LABEL },
        { label: 'Note', value: INTERVALS_NOTE },
      ])
      expect(detailsOf(reads).at(-1)).toEqual({ label: 'Note', value: 'Events of the right eye were dropped.' })
      expect(buildImportRecord(null, reads, [], data.dataExclusions ?? []).excluded).toHaveLength(1)
    })
})

describe('a 1.x markers workspace', () => {
  for (const [version, saved] of [
    ['1.8.6', '-0;-1'],
    ['1.10.6', '{"stimulusStartSuffix":"-0","stimulusEndSuffix":"-1"}'],
    ['1.11.0', 'tobii-stimuli=markers -0;-1'],
  ])
    it(`saved by ${version} shows its suffixes`, async () => {
      const { reads } = await open(v6Workspace(read(saved, version)))
      expect(detailsOf(reads).slice(0, 2)).toEqual([
        { label: 'Tobii Pro Lab stimuli', value: `${MARKERS_LABEL} (start -0, end -1)` },
        { label: 'Note', value: markersNote('-0', '-1') },
      ])
    })
})

describe('a version 7 workspace saved by 1-12-0 with interval stimuli', () => {
  it('shows the same note, and saving again stores none', async () => {
    const { data } = await open(v6Workspace(read('tobii-stimuli=intervals', '1.11.0')))
    const reads = [read('tobii-stimuli=intervals', '1.12.0')]
    const opened = await saveAndOpen(data, [], reads)
    expect(opened.version).toBe(7)
    expect(opened.data.stimuli.itemName).toEqual(TASKS)
    expect(nestedOf(opened.data.evidence, opened.data.stimuli, opened.data.participants)).toEqual(EXPECTED_ROWS)
    expect(opened.data.dataExclusions).toEqual(EXCLUSIONS)
    expect(opened.reads).toEqual(reads)
    expect(detailsOf(opened.reads).slice(0, 2)).toEqual([
      { label: 'Tobii Pro Lab stimuli', value: INTERVALS_LABEL },
      { label: 'Note', value: INTERVALS_NOTE },
    ])
    const { entries } = workspaceEntries(opened.data, [], opened.reads)
    const texts = await Promise.all(entries.map(e => (typeof e.content === 'string' ? e.content : e.content.text())))
    expect(texts.some(text => text.includes('tobii-stimuli=intervals'))).toBe(true)
    expect(texts.some(text => text.includes('GazePlotter 1.x and stay'))).toBe(false)
  })

  it('a live answer gets no note', () => {
    const details = detailsOf([read('tobii-stimuli=web', '1.12.0')])
    expect(details.filter(d => d.label === 'Note').map(d => d.value)).toEqual(['Events of the right eye were dropped.'])
  })
})
