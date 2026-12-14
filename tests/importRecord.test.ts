import { describe, expect, it } from 'vitest'
import { buildImportRecord, headline } from '$lib/modals/import/import/importRecord'
import type { FileInputType, FileMetadataSuccessType, FileMetadataFailureType, ParseSettings } from '$lib/data/ingest/types'

const settings = (overrides: Partial<ParseSettings> = {}): ParseSettings => ({
  rowDelimiter: '\r\n',
  columnDelimiter: '\t',
  encoding: 'utf-16le',
  type: 'tobii-with-event',
  userInputSetting: '',
  headerRowId: 0,
  ...overrides,
})

const source = (overrides: Partial<FileMetadataSuccessType> = {}): FileMetadataSuccessType => ({
  status: 'success',
  fileNames: ['gaze.tsv', 'events.csv'],
  fileSizes: [4000, 100],
  parseDate: '2026-12-06T10:00:00.000Z',
  parseSettings: settings(),
  parseDuration: 4200,
  gazePlotterVersion: '1.11.1',
  clientUserAgent: 'Agent/1.0',
  ...overrides,
})

const inputOf = (metadata: FileInputType): FileInputType => ({
  fileNames: [...metadata.fileNames],
  fileSizes: [...metadata.fileSizes],
  parseDate: metadata.parseDate,
})

describe('import record', () => {
  it('data read from the export: its files, format and how it was read, no workspace', () => {
    const metadata = source({
      parseSettings: settings({ userInputSetting: 'tobii-stimuli=web' }),
      warnings: ['Events of the right eye were dropped.'],
    })
    const record = buildImportRecord(inputOf(metadata), [metadata], [], [])

    expect(record.opened).toBeNull()
    expect(record.sources).toEqual([{
      files: [
        { name: 'gaze.tsv', size: 4000, files: [] },
        { name: 'events.csv', size: 100, files: [] },
      ],
      format: 'Tobii Pro Lab',
      readAt: '2026-12-06T10:00:00.000Z',
      duration: 4200,
      gazePlotterVersion: '1.11.1',
      details: [
        {
          label: 'Tobii Pro Lab stimuli',
          value: 'Web stimulus events: each visited URL is a stimulus',
        },
        { label: 'Columns separated by', value: 'tab' },
        { label: 'Rows separated by', value: 'carriage return and line feed' },
        { label: 'Text encoding', value: 'UTF-16 (little-endian)' },
        { label: 'Note', value: 'Events of the right eye were dropped.' },
      ],
    }])
  })

  it('a folder is one row with the files read from it under it, and the headline names it alone', () => {
    const metadata = source({
      fileNames: ['BEGAZE/experiment.sql', 'BEGAZE/Events/P01', 'BEGAZE/Events/P02'],
      fileSizes: [300, 4000, 5000],
      bytesRead: 9300,
    })
    const record = buildImportRecord(inputOf(metadata), [metadata], [], [])
    expect(record.sources[0].files).toEqual([
      {
        name: 'BEGAZE',
        size: 9300,
        files: [
          { name: 'experiment.sql', size: 300 },
          { name: 'Events/P01', size: 4000 },
          { name: 'Events/P02', size: 5000 },
        ],
      },
    ])
    expect(headline(record.sources[0].files)).toBe('BEGAZE')
    // All of it read: no note.
    expect(record.sources[0].details.filter(d => d.label === 'Note')).toEqual([])
    expect(headline(buildImportRecord(null, [source()], [], []).sources[0].files)).toBe('gaze.tsv and 1 more')
  })

  it('a read that stopped short of its files says so, worked out when shown', () => {
    const metadata = source({ fileNames: ['gaze.tsv'], fileSizes: [8 * 2 ** 30], bytesRead: 4 * 2 ** 30 })
    const record = buildImportRecord(inputOf(metadata), [metadata], [], [])
    expect(record.sources[0].details.at(-1)).toEqual({ label: 'Note', value: 'read 4 GiB of 8 GiB in gaze.tsv: the files were not read to their end' })
  })

  it('an answer no question reads stays as written', () => {
    const metadata = source({ parseSettings: settings({ type: 'csv', userInputSetting: 'legacy' }) })
    const record = buildImportRecord(inputOf(metadata), [metadata], [], [])
    expect(record.sources[0].format).toBe('CSV (time series)')
    expect(record.sources[0].details[0]).toEqual({ label: 'Answer', value: 'legacy' })
  })

  it('a saved workspace lists its file apart from the original export', () => {
    const workspace: FileInputType = { fileNames: ['study.gazeplotter'], fileSizes: [900], parseDate: '2026-12-06T11:00:00.000Z' }
    const record = buildImportRecord(workspace, [source()], [], [])
    expect(record.opened).toEqual([{ name: 'study.gazeplotter', size: 900, files: [] }])
    expect(record.sources.map(s => s.files.map(f => f.name))).toEqual([['gaze.tsv', 'events.csv']])
  })

  it('each read of the study, oldest first, each with its own files and notes', () => {
    const added = source({ fileNames: ['wave2.tsv'], fileSizes: [700], parseDate: '2026-12-07T09:00:00.000Z', warnings: ['Joined p01 into P01'] })
    const workspace: FileInputType = { fileNames: ['study.gazeplotter'], fileSizes: [900], parseDate: '2026-12-07T10:00:00.000Z' }
    const record = buildImportRecord(workspace, [source(), added], [], [])
    expect(record.sources.map(s => [s.readAt, s.files.map(f => f.name), s.details.filter(d => d.label === 'Note').map(d => d.value)])).toEqual([
      ['2026-12-06T10:00:00.000Z', ['gaze.tsv', 'events.csv'], []],
      ['2026-12-07T09:00:00.000Z', ['wave2.tsv'], ['Joined p01 into P01']],
    ])
    // Recordings added in the load that is on screen: the last read is that load, no workspace apart.
    expect(buildImportRecord(inputOf(added), [source(), added], [], []).opened).toBeNull()
  })

  it('the AOI overlap lines as given, from the current AOIs', () => {
    const lines = ['On Map, A and B share 2 fixations.', 'Plots that need one AOI per fixation stop on these stimuli.']
    expect(buildImportRecord(null, [source()], lines, []).overlaps).toEqual(lines)
  })

  it('a workspace whose export predates 1.7.0 has no source; a failed read is no source either', () => {
    const workspace: FileInputType = { fileNames: ['old.json'], fileSizes: [50], parseDate: '2026-12-06T11:00:00.000Z' }
    expect(buildImportRecord(workspace, [], [], [])).toMatchObject({ opened: [{ name: 'old.json', size: 50, files: [] }], sources: [] })

    const failure: FileMetadataFailureType = {
      status: 'failure',
      fileNames: ['broken.csv'],
      fileSizes: [400],
      parseDate: '2026-12-06T10:00:00.000Z',
      errorId: 9,
      errorCreatedAt: '2026-12-06T10:00:01.000Z',
      userMessage: 'Could not parse file.',
      debugMessage: 'Column count mismatch',
      gazePlotterVersion: '1.11.1',
      clientUserAgent: 'Agent/1.0',
    }
    expect(buildImportRecord(null, [failure], [], []).sources).toEqual([])
  })

  it('left-out recordings, one row per issue, by stimulus then participant', () => {
    const metadata = source()
    const record = buildImportRecord(inputOf(metadata), [metadata], [], [
      { stimulus: 'S10', participant: 'P1', issues: [{ kind: 'unclosed-start', timeSeconds: 3.5 }] },
      {
        stimulus: 'S2',
        participant: 'P3',
        issues: [
          { kind: 'unclosed-start', timeSeconds: 1 },
          { kind: 'unclosed-start', timeSeconds: 2 },
        ],
      },
      { stimulus: 'S2', participant: 'P1', issues: [{ kind: 'unclosed-start', timeSeconds: 9 }] },
    ])
    expect(record.excluded.map(r => `${r.stimulus} ${r.participant} ${r.time}`)).toEqual([
      'S2 P1 9',
      'S2 P3 1',
      'S2 P3 2',
      'S10 P1 3.5',
    ])
    expect(record.excluded[0].issue).not.toBe('')
  })

  it('a left-out frame recording sits under the scene recording it comes from, after the scene own rows', () => {
    const issues = [{ kind: 'double-start' as const, timeSeconds: 1 }]
    const scenes: Record<string, string> = { 'Shelf B': 'Scene.mp4', 'Shelf A': 'Scene.mp4' }
    const record = buildImportRecord(null, [], [], [
      { stimulus: 'Shelf B', participant: 'P1', issues },
      { stimulus: 'Web page', participant: 'P1', issues },
      { stimulus: 'Scene.mp4', participant: 'P2', issues },
      { stimulus: 'Shelf A', participant: 'P2', issues },
      { stimulus: 'Apple', participant: 'P1', issues },
    ], stimulus => scenes[stimulus] ?? null)
    expect(record.excluded.map(r => `${r.scene ?? '-'} ${r.stimulus} ${r.participant}`)).toEqual([
      '- Apple P1',
      '- Scene.mp4 P2',
      'Scene.mp4 Shelf A P2',
      'Scene.mp4 Shelf B P1',
      '- Web page P1',
    ])
  })
})
