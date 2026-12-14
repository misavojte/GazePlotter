import { describe, expect, it } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { ingest } from '$lib/data/ingest/ingest'
import { writeBlobZip } from '$lib/data/zip/blobZip'
import { query } from '$lib/metrics'
import { nestedOf, nestedPointsOf } from './helpers/evidenceFixtures'
import { openWorkspace } from './helpers/workspaceFile'
import { testInstance } from './helpers/testEngine'
import { buildImportRecord } from '$lib/modals/import/import/importRecord'
import { MediaTable } from '$lib/data/media/table'
import { planMediaChanges } from '$lib/data/media/mediaChange'
import { getDefaultCategoryColor } from '$lib/data/engine/utils/interpreters'
import { createGridItem } from '$lib/workspace/grid/itemFactory'
import { wholeRecording } from '../src/lib/data/engine/timeRange'

// Version 6 workspaces open: the `.gazeplotter` whose segments are entries
// of Float32 rows with a pool of AOI labels, and the plain workspace.json
// with nested segment lists. Their AOI labels become given spans; the
// report names what now counts differently.
//
// Documented difference: on a stimulus with a picture, a fixation off the
// picture is Outside, no longer No AOI.

// One participant on a 100 x 100 px picture (gaze = picture pixels):
// a fixation on A at (10, 10), one on the picture in no AOI at (50, 50), one
// off the picture at (500, 500).
const ROWS: [number, number, number, number, number][] = [
  // start, end, category, x, y
  [0, 100, 0, 10, 10],
  [100, 200, 0, 50, 50],
  [200, 300, 0, 500, 500],
]
const LABELS = [[0], [], []]

const PICTURE = { kind: 'image', mimeType: 'image/png', fileName: 'p.png', naturalWidth: 100, naturalHeight: 100 }

const v6Data = <T,>(segments: T) => ({
  stimuli: { data: [['S1', 'S1']], orderVector: [0] },
  participants: { data: [['P1', 'P1']], orderVector: [0] },
  participantsSelections: [],
  categories: { data: [['Fixation', 'Fixation', '#000000']], orderVector: [0] },
  noAoiTreatment: { color: '#cbd5e1', displayedName: 'No AOI' },
  isOrdinalOnly: false,
  metricInstances: [],
  aois: { data: [[['A', 'A', '#ff0000'], ['B', 'B', '#00ff00']]], orderVector: [[0, 1]] },
  stimuliMedia: { 0: PICTURE },
  segments,
})

/** A version 6 `.gazeplotter`: the marker in workspace.json, the buffers as entries. */
async function v6Archive(): Promise<File> {
  const segmentBuffer = new Float32Array(ROWS.length * 5)
  const spatialBuffer = new Float32Array(ROWS.length * 2)
  const pool: number[] = []
  ROWS.forEach(([start, end, category, x, y], i) => {
    segmentBuffer.set([start, end, category, LABELS[i].length, pool.length], i * 5)
    spatialBuffer.set([x, y], i * 2)
    pool.push(...LABELS[i])
  })
  const marker = { stored: 'entries', maxParticipants: 1, stimuliCount: 1, hasSpatialData: true }
  const workspace = { version: 6, data: v6Data(marker), gridItems: [], fileMetadata: null }
  const { blob } = await writeBlobZip([
    { name: 'workspace.json', content: JSON.stringify(workspace), compress: true },
    { name: 'segments/segmentBuffer', content: new Blob([segmentBuffer]) },
    { name: 'segments/indexTable', content: new Blob([Uint32Array.from([0, ROWS.length])]) },
    { name: 'segments/aoiPool', content: new Blob([Uint16Array.from(pool)]) },
    { name: 'segments/spatialBuffer', content: new Blob([spatialBuffer]) },
  ])
  return new File([blob], 'old.gazeplotter')
}

/** A version 6 plain workspace.json with nested segments and points. */
function v6Json(): File {
  const segments = [[ROWS.map(([start, end, category], i) => [start, end, category, ...LABELS[i]])]]
  const spatialData = [[ROWS.map(([, , , x, y]) => [x, y])]]
  const workspace = { version: 6, data: { ...v6Data(segments), spatialData }, gridItems: [], fileMetadata: null }
  return new File([JSON.stringify(workspace)], 'old.json')
}

const EXPECTED_ROWS = [[[[0, 100, 0, 0], [100, 200, 0], [200, 300, 0]]]]
const EXPECTED_POINTS = [[[[10, 10], [50, 50], [500, 500]]]]

describe('version 6 workspaces open', () => {
  it('a .gazeplotter with segment entries', async () => {
    const opened = await openWorkspace(await v6Archive())
    expect(nestedOf(opened.data.evidence, opened.data.stimuli, opened.data.participants)).toEqual(EXPECTED_ROWS)
    expect(nestedPointsOf(opened.data.evidence, opened.data.stimuli, opened.data.participants)).toEqual(EXPECTED_POINTS)
    expect(opened.data.aois.list.map(e => e.name)).toEqual(['A', 'B'])
  })

  it('a plain workspace.json with nested segments', async () => {
    const { engine, warnings } = await ingest([v6Json()])
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    expect(nestedOf(data.evidence, data.stimuli, data.participants)).toEqual(EXPECTED_ROWS)
    expect(nestedPointsOf(data.evidence, data.stimuli, data.participants)).toEqual(EXPECTED_POINTS)
  })
  it('an eye-movement type saved without a colour takes its default by row, as 1.11 read it', async () => {
    const workspace = JSON.parse(await v6Json().text())
    workspace.data.categories = { data: [['Fixation'], ['Saccade', 'Saccade', '#123456'], ['Blink']], orderVector: [] }
    const { engine } = await ingest([new File([JSON.stringify(workspace)], 'old.json')])
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    expect(data.categories.itemColor.slice(0, 3)).toEqual([getDefaultCategoryColor(0), '#123456', getDefaultCategoryColor(2)])
  })
})

describe('No AOI splits into No AOI and Outside', () => {
  const values = async (baseId: string) => {
    const opened = await openWorkspace(await v6Archive())
    const engine = new DataEngine()
    engine.loadDataset(opened.data)
    const result = query(testInstance(baseId, { kind: 'identity-aoi-vector' }), {
      engine,
      stimulusId: 0,
      participantId: 0,
      spans: wholeRecording(),
    })
    if (result.shape !== 'aoi-vector') throw new Error(`unexpected shape ${result.shape}`)
    return result.values
  }

  // Slots: A, B, No AOI, Outside, any fixation. Version 6 counted the
  // fixation off the picture as No AOI (No AOI was 200 ms, 2 fixations).
  it('dwell', async () => {
    expect(await values('absoluteTime')).toEqual([100, 0, 100, 100, 300])
  })

  it('fixation count', async () => {
    expect(await values('fixationCount')).toEqual([1, 0, 1, 1, 3])
  })

  /** Dwell with the picture's file taken away (its medium stays), or with no medium at all. */
  const dwellWith = async (without: 'file' | 'medium') => {
    const opened = await openWorkspace(await v6Archive())
    const engine = new DataEngine()
    engine.loadDataset(without === 'medium' ? { ...opened.data, media: MediaTable.empty() } : opened.data)
    const meta = engine.metadata
    const cells = engine.cells
    if (!meta || !cells) throw new Error('no data')
    if (without === 'file') {
      const [command] = planMediaChanges(meta, cells, [{ stimulus: 0, participant: null, file: null }], 'test')
      if (command?.type !== 'media.put') throw new Error('nothing removed')
      engine.applyMedia(command)
    }
    const result = query(testInstance('absoluteTime', { kind: 'identity-aoi-vector' }), {
      engine,
      stimulusId: 0,
      participantId: 0,
      spans: wholeRecording(),
    })
    return result.shape === 'aoi-vector' && result.values
  }

  it('the picture file taken away keeps Outside: the space is the stimulus\'s', async () => {
    expect(await dwellWith('file')).toEqual([100, 0, 100, 100, 300])
  })

  it('a stimulus that never had a picture has no Outside: everything off the AOIs is No AOI', async () => {
    // Outside has no value there: absent, not 0.
    expect(await dwellWith('medium')).toEqual([100, 0, 200, Number.NaN, 300])
  })
})

// The open report says each change: counts first, then look only.
describe('the version 6 report', () => {
  const OUTSIDE = 'Counts changed: 1 fixation off the picture or video now counts as Outside the stimulus, no longer No AOI: S1 (1).'
  const plain = (data: Record<string, unknown>, fileMetadata: unknown = null) =>
    new File([JSON.stringify({ version: 6, data, gridItems: [], fileMetadata })], 'old.json')
  const nested = { ...v6Data([[ROWS.map(([start, end, category], i) => [start, end, category, ...LABELS[i]])]]), spatialData: [[ROWS.map(([, , , x, y]) => [x, y])]] }

  it('a saved Recurrence Plot takes Skip, the default, with no line of its own', async () => {
    // As 1.11 saved it: no Fixations in no AOI setting.
    const settings = { stimulusId: 0, participantId: 0, recurrenceMethod: 'aoi', radius: 50, gridSize: 10, showDuration: false, minLineLength: 2, highlight: 'none', masking: 'none' }
    const saved = new File([JSON.stringify({ version: 6, data: nested, gridItems: [{ id: 5, type: 'recurrencePlot', settings }], fileMetadata: null })], 'old.json')
    const opened = await ingest([saved])
    expect(opened.warnings).toEqual((await ingest([plain(nested)])).warnings)
    const layout = opened.gridItems?.[0]
    expect(layout?.settings).toEqual(settings)
    expect(createGridItem('recurrencePlot', { type: 'recurrencePlot', id: layout?.id, settings: { ...settings, recurrenceMethod: 'aoi', highlight: 'none', masking: 'none' } }).settings).toMatchObject({
      ...settings,
      noAoi: 'skip',
    })
  })

  it('names the fixations that move from No AOI to Outside, in both v6 forms', async () => {
    expect((await ingest([await v6Archive()])).warnings).toContain(OUTSIDE)
    expect((await ingest([v6Json()])).warnings).toContain(OUTSIDE)
  })

  it('uses the name No AOI was shown under', async () => {
    const { warnings } = await ingest([plain({ ...nested, noAoiTreatment: { color: '#cbd5e1', displayedName: 'Elsewhere' } })])
    expect(warnings).toContain(OUTSIDE.replace('no longer No AOI', 'no longer Elsewhere'))
  })

  it('leaves out a fixation off the picture that an AOI of the file holds', async () => {
    const labels = [[0], [], [1]]
    const segments = [[ROWS.map(([start, end, category], i) => [start, end, category, ...labels[i]])]]
    const { warnings } = await ingest([plain({ ...nested, segments })])
    expect(warnings.some(w => w.startsWith('Counts changed'))).toBe(false)
  })

  it('says nothing of Outside on a stimulus without a picture', async () => {
    const { warnings } = await ingest([plain({ ...nested, stimuliMedia: {} })])
    expect(warnings.some(w => w.startsWith('Counts changed'))).toBe(false)
  })

  it('says when the AOIs on a video were on screen is not known', async () => {
    const video = { ...PICTURE, kind: 'video', mimeType: 'video/mp4', fileName: 'v.mp4' }
    const { warnings } = await ingest([plain({ ...nested, stimuliMedia: { 0: video } })])
    expect(warnings).toContain('Not known: when the AOIs on the video S1 were on screen. The file has no record of it.')
    // A video's extent is its frame: the fixation off it is Outside too.
    expect(warnings).toContain(OUTSIDE)
  })

  it('puts look-only changes after count changes', async () => {
    const aois = { data: [[['A', 'A', '#ff0000'], ['B', 'B', '#00ff00']], [['A', 'A', '#0000ff']]], orderVector: [[0, 1], [0]] }
    const data = {
      ...nested,
      stimuli: { data: [['S1', 'S1'], ['S2', 'S2']], orderVector: [0, 1] },
      aois,
      segments: [...nested.segments, [[]]],
      spatialData: [...nested.spatialData, [[]]],
    }
    const { warnings } = await ingest([plain(data)])
    const counts = warnings.indexOf(OUTSIDE)
    const look = warnings.indexOf('Look only: A has one colour now, #ff0000, no longer also #0000ff.')
    expect(counts).toBeGreaterThanOrEqual(0)
    expect(look).toBeGreaterThan(counts)
  })

  it('shows its lines as notes of the import report when the file keeps a record of its read', async () => {
    const record = {
      status: 'success',
      fileNames: ['rec.tsv'],
      fileSizes: [10],
      parseDate: '2026-01-01T00:00:00.000Z',
      parseDuration: 5,
      gazePlotterVersion: '1.11.0',
      parseSettings: { type: 'tobii', columnDelimiter: '\t', rowDelimiter: '\n', encoding: 'utf-8', userInputSetting: '' },
    }
    const { reads } = await ingest([plain(nested, { ...record, warnings: ['Events of the right eye were dropped.'] })])
    // The one record becomes a list of one, whole, with the open report after its own notes.
    expect(reads).toEqual([expect.objectContaining({ ...record, warnings: ['Events of the right eye were dropped.', expect.any(String)] })])
    const sources = buildImportRecord(null, reads ?? [], [], []).sources
    expect(sources).toHaveLength(1)
    const notes = sources[0].details.filter(d => d.label === 'Note').map(d => d.value)
    expect(notes[0]).toBe('Events of the right eye were dropped.')
    expect(notes).toContain(OUTSIDE)
  })

  it('opens a file with no record of its read as no reads, its lines among the load notes', async () => {
    const opened = await ingest([plain(nested)])
    expect(opened.reads).toEqual([])
    expect(opened.warnings).toContain(OUTSIDE)
  })
})
