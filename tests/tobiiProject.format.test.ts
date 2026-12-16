/**
 * A synthetic Pro Lab project end to end through the upload path: the
 * folder claimed, one recording on its device clock with two stimuli, its
 * gaze samples kept, fixations from GazePlotter's I-VT with the project's
 * filter, the picture placed as Pro Lab showed it with its AOIs, and the
 * refusals. Keyboard data is never opened. No real project data.
 */
import { describe, expect, it } from 'vitest'
import type { DatabaseSync } from 'node:sqlite'
import { ingest, type UploadFolder } from '$lib/data/ingest/ingest'
import { IVT_PRESETS } from '$lib/data/eyeMovements/ivt/ivt'
import { readSamples } from '$lib/data/evidence/samples'
import { tobiiProjectFormat } from '$lib/data/ingest/formats/tobiiProject/format'
import { ivtParamsOfFilter } from '$lib/data/ingest/formats/tobiiProject/filter'
import { database } from './begazeFolder.fixtures'
import { tobiiOutlines } from '$lib/data/aois/aoiFiles'
import {
  IVT_SETTINGS,
  KEYS,
  PROLAB_SCHEMA,
  compositeData,
  indexOf,
  mediaXml,
  participantXml,
  presentationData,
  projectXml,
  recXml,
  stimulusXml,
  stream,
} from './tobiiProject.fixtures'
import type { TobiiGazeFilter } from '$lib/data/ingest/formats/tobiiProject/database'

const T0 = 7_740_175_941
const N = 3000
const STEP = 1e6 / 300
const IMAGE = 'b68829de-0000-4000-8000-000000000001'
const DISPLAY = { widthPx: 1920, heightPx: 1080 }

/** A file no import may read. */
class Untouchable extends File {
  override slice(): Blob {
    throw new Error('read a file never to be read')
  }
  override text(): Promise<string> {
    throw new Error('read a file never to be read')
  }
  override arrayBuffer(): Promise<ArrayBuffer> {
    throw new Error('read a file never to be read')
  }
}

/** Where both eyes look at sample r: (500, 400) px for three seconds, a 10-sample saccade, then (1400, 700). */
function gazeAt(r: number): [number, number] {
  const f = Math.min(Math.max((r - 900) / 10, 0), 1)
  return [500 + 900 * f, 400 + 300 * f]
}

/** 300 Hz samples from the recording's start, both eyes valid but the left eye for 10 samples at 1500. */
const gaze = () =>
  stream(
    N,
    124,
    2,
    r => T0 + Math.round(r * STEP),
    (v, at, r) => {
      const [x, y] = gazeAt(r)
      for (let e = 0; e < 2; e++) {
        const base = at + 20 + e * 48
        const invalid = e === 0 && r >= 1500 && r < 1510
        const origin = [-32 + 64 * e, 150, 650]
        const values = invalid ? Array<number>(9).fill(NaN) : [0, 0, 0, ...origin, 3.5 + e, x / DISPLAY.widthPx, y / DISPLAY.heightPx]
        values.forEach((value, k) => v.setFloat32(base + 4 * k, value, true))
        v.setUint32(at + 116 + 4 * e, invalid ? 4 : 0, true)
      }
    }
  )

const recorder = () => stream(2, 16, 1, r => T0 + r * 10_000_000, (v, at, r) => v.setUint32(at + 12, r === 0 ? 0 : 2, true))

const keyFrames = (points: number[], active = true) =>
  `<aoi><keyframe time="0" isActive="${active ? 'True' : 'False'}" canBeDeleted="False">${points
    .reduce<string[]>((out, v, i) => (i % 2 ? out : [...out, `<vertex x="${v}" y="${points[i + 1]}" id="00000000-0000-0000-0000-000000000000"/>`]), [])
    .join('')}</keyframe></aoi>`

function analysisDb(settings: Record<string, string> = IVT_SETTINGS) {
  return database((db: DatabaseSync) => {
    db.exec(PROLAB_SCHEMA)
    db.prepare('INSERT INTO Media (Id, Name, MediaKey, Height, Width) VALUES (?, ?, ?, ?, ?)').run(IMAGE, 'shelf', KEYS.mediaA, 2630, 2740)
    db.prepare('INSERT INTO ImageMedia (Id, RecordingMetadata_Id) VALUES (?, NULL)').run(IMAGE)
    db.prepare(
      'INSERT INTO RecordingMetadata (Id, AnalysisName, Width, Height, DurationMicroseconds, Info, OriginalName, ParticipantKey, RecordingBriefKey, ExternalRecordingId, GazeSamples, ValidGazeSamples, IsBroken, StartDateUtc, PresentationLatencyMicroseconds) VALUES (?, ?, 1920, 1080, 10000000, ?, ?, ?, ?, ?, ?, ?, 0, ?, 10000)'
    ).run('515ece43-0000-4000-8000-000000000003', 'Anna Novak', 'note', 'Anna Novak', KEYS.participant, KEYS.recording, KEYS.external, N, N - 1, '2026-01-01 10:00:00')
    db.prepare('INSERT INTO Aoi (Id, Name, KeyFrameData, Color, Media_Id) VALUES (?, ?, ?, ?, ?)').run('a0000000-0000-4000-8000-000000000001', 'Logo', keyFrames([1000, 800, 1400, 800, 1400, 1200, 1000, 1200]), -4194560, IMAGE)
    const setting = db.prepare('INSERT INTO StoredSetting (Id, Name, Value) VALUES (?, ?, ?)')
    let n = 0
    const put = (name: string, value: string) => setting.run(`s${n++}`, name, value)
    put('Global.SelectedFilterSetting', KEYS.filter)
    for (const [key, value] of Object.entries(settings)) put(`Filter.${KEYS.filter}.${key}`, value)
  })
}

/** The project folder: A, a fitted picture, from 1 s to 5 s; B, instructions, from 5 s to 9 s. */
function project(change: (files: Map<string, Blob>) => void = () => {}): UploadFolder {
  const A = KEYS.stimulusA
  const B = KEYS.stimulusB
  const data = (name: string, bytes: Uint8Array<ArrayBuffer>, size: number) => {
    files.set(`Data/Recordings/LTxLWg8eG0qcLT5PWmt8jQ/${name}.data`, new Blob([bytes]))
    files.set(`Data/Recordings/LTxLWg8eG0qcLT5PWmt8jQ/${name}.index`, new Blob([new Uint8Array(indexOf(bytes, size))]))
  }
  const files = new Map<string, Blob>([
    ['tobii.project', new Blob([projectXml()])],
    ['Data/AnalysisData/AnalysisData.db', new Blob([analysisDb()])],
    ['Data/Stimulus/a.exp', new Blob([stimulusXml()])],
    ['Data/Stimulus/b.exp', new Blob([stimulusXml({ key: B, name: 'Instructions', type: 'InstructionsStimulusTransport', media: false })])],
    ['Data/Participants/p.exp', new Blob([participantXml()])],
    ['Data/Media/shelf.xml', new Blob([mediaXml({ width: 2740, height: 2630 })])],
    ['Data/Media/shelf_1.png', new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])])],
    ['Data/Recordings/LTxLWg8eG0qcLT5PWmt8jQ.rec', new Blob([recXml({ samples: N, presented: true })])],
  ])
  data('Recorder', recorder(), 16)
  data('Eyetracker', gaze(), 124)
  data(
    'ElementPresentation',
    presentationData([
      [T0 + 1_000_000, true, A],
      [T0 + 5_000_000, false, A],
      [T0 + 5_000_200, true, B],
      [T0 + 9_000_000, false, B],
    ]),
    48
  )
  data(
    'Composite',
    compositeData([
      [T0 + 1_005_000, A, 0, T0 + 1_016_667],
      [T0 + 5_001_000, B, 0, T0 + 5_016_667],
    ]),
    189
  )
  files.set('Data/Recordings/LTxLWg8eG0qcLT5PWmt8jQ/Keyboard.data', new Untouchable(['typed text'], 'Keyboard.data'))
  change(files)
  return { name: 'Shelf study', files: [...files].map(([path, blob]) => ({ path, file: blob instanceof File ? blob : new File([blob], path.split('/').pop() ?? path) })) }
}

describe('Tobii Pro Lab project folder', () => {
  it('claims the folder by its project file and database, and nothing else', async () => {
    const files = project().files.map(f => ({ path: `Shelf study/${f.path}`, file: f.file }))
    expect(await tobiiProjectFormat.claim(files)).toHaveLength(files.length)
    expect(await tobiiProjectFormat.claim(files.filter(f => !f.path.endsWith('.db')))).toEqual([])
    expect(await tobiiProjectFormat.claim(files.map(f => ({ path: f.path.replace('Shelf study/', ''), file: f.file })))).toEqual([])
  })

  it('lists the files it read, each whole: the project, its database and descriptions, the four streams; never pictures or keyboard', async () => {
    const folder = project()
    const { parsed } = await ingest([folder])
    expect(parsed?.settings).toEqual({ type: 'tobii-project', rowDelimiter: '\n', columnDelimiter: '\t', encoding: 'utf-8', userInputSetting: '', headerRowId: 0 })
    const files = parsed?.files ?? []
    const names = files.map(f => f.name)
    expect(names).toContain('Shelf study/tobii.project')
    expect(names).toContain('Shelf study/Data/AnalysisData/AnalysisData.db')
    expect(names.filter(n => n.startsWith('Shelf study/Data/Recordings/LTxLWg8eG0qcLT5PWmt8jQ/'))).toHaveLength(8)
    expect(names.filter(n => /\.png$|Keyboard/.test(n))).toEqual([])
    for (const f of files) expect(f.bytes).toBe(folder.files.find(g => `Shelf study/${g.path}` === f.name)?.file.size)
    expect(parsed?.bytesRead).toBe(files.reduce((n, f) => n + f.bytes, 0))
  })

  it('reads a recording on its clock: sections, samples, I-VT fixations cut at the stimulus edge, the placed picture and its AOIs', async () => {
    const { engine, warnings } = await ingest([project()])
    expect(warnings).toEqual([])
    // The import writes the project's setting; the engine classifies the samples after the load.
    await engine.classified()
    const data = engine.toDataType()
    const meta = engine.metadata
    const cells = engine.cells
    if (!data || !meta || !cells) throw new Error('nothing loaded')
    expect(Array.from(meta.stimuli.order, s => meta.stimuli.itemName[s])).toEqual(['Instructions', 'Shelf & aisle'])
    expect(Array.from(meta.participants.order, p => meta.participants.itemName[p])).toEqual(['P01'])
    expect(data.classification).toEqual({ method: 'ivt', params: IVT_PRESETS.fixation, version: 1 })
    const [recording] = data.evidence.recordings
    expect(recording).toMatchObject({ clock: 'device', originUs: T0 })
    // First frame plus 10 ms latency; A ends where B shows, B at its hidden record plus the latency.
    expect(recording.sections.map(s => [s.startUs - T0, s.endUs - T0])).toEqual([
      [1_026_667, 5_026_667],
      [5_026_667, 9_010_000],
    ])
    expect(data.evidence.unitSets).toEqual([{ id: 0, name: 'GazePlotter I-VT', kind: 'fixation', importRecord: null }])

    const [samples] = data.evidence.samples
    expect(samples).toMatchObject({ recording: 0, nominalHz: 300, eyes: 'both', rows: N })
    expect(samples.display?.corners).toEqual([-264, 289.895, 105.513, 264, 289.895, 105.513, -264, 10.8065, 3.93323])
    const { timeUs, columns } = await readSamples(samples, ['lx', 'ry', 'lp', 'roz'])
    expect(timeUs[0]).toBe(T0)
    expect(columns[0][0]).toBeCloseTo(500, 3)
    expect(columns[1][2000]).toBeCloseTo(700, 3)
    expect(Number.isNaN(columns[0][1505])).toBe(true)
    expect(columns[2][0]).toBe(3.5)
    expect(columns[3][0]).toBe(650)

    const shelf = meta.stimuli.itemNamed('Shelf & aisle')
    const instructions = meta.stimuli.itemNamed('Instructions')
    const fixations = (s: number) => {
      const out: number[][] = []
      for (let r = cells.rowStart(s, 0); r < cells.rowEnd(s, 0); r++) if (data.categories.partName[cells.category[r]] === 'Fixation') out.push([cells.startMs[r], cells.endMs[r], cells.x?.[r] ?? NaN, cells.y?.[r] ?? NaN])
      return out
    }
    const onShelf = fixations(shelf)
    expect(onShelf).toHaveLength(2)
    expect(onShelf[0][0]).toBe(0)
    expect(onShelf[0][2]).toBeCloseTo(500, 2)
    expect(onShelf[1][1]).toBeCloseTo(4000, 6)
    expect(onShelf[1][2]).toBeCloseTo(1400, 2)
    // The second fixation runs on into B: its part there starts at B's start, same point.
    const onInstructions = fixations(instructions)
    expect(onInstructions[0][0]).toBe(0)
    expect(onInstructions[0].slice(2).map(v => Math.round(v))).toEqual([1400, 700])

    // The fitted picture sits as Pro Lab showed it, its AOI on its own pixels.
    const medium = cells.mediumOf(shelf, 0)
    expect(meta.media.width[medium]).toBe(2740)
    // Fitted is a rule, read on the recording's 1920 x 1080 screen.
    expect(meta.media.mappingRecord(cells.mappingOf(shelf, 0))?.fit).toBe('fit')
    const region = cells.shown(meta.media, shelf, 0)?.region
    expect(region?.x).toBeCloseTo(397.414, 3)
    expect(region?.width).toBeCloseTo(1125.171, 3)
    expect(region?.height).toBe(1080)
    expect(meta.aois.tracks).toHaveLength(1)
    expect(meta.aois.parts.itemName[meta.aois.parts.partItem[meta.aois.tracks[0].part]]).toBe('Logo')
    expect(Array.from(meta.aois.tracks[0].outline.keyTimeUs)).toEqual([Number.NaN])
  })

  it('refuses a database with changes still in its write-ahead log, and an unknown version', async () => {
    const wal = project(files => files.set('Data/AnalysisData/AnalysisData.db-wal', new Blob([new Uint8Array(32 + 24 + 4096)])))
    await expect(ingest([wal])).rejects.toThrow(/Close Pro Lab, then load the folder again/)
    const header = project(files => files.set('Data/AnalysisData/AnalysisData.db-wal', new Blob([new Uint8Array(32)])))
    await expect(ingest([header])).resolves.toBeTruthy()
    const newer = project(files => files.set('tobii.project', new Blob([projectXml({ database: 7 })])))
    await expect(ingest([newer])).rejects.toThrow(/database version 7.*Export the data from Pro Lab as TSV instead/)
  })
})

describe('the project gaze filter as I-VT parameters', () => {
  const filter = (o: Partial<TobiiGazeFilter> = {}, ivt: Partial<NonNullable<TobiiGazeFilter['ivt']>> = {}): TobiiGazeFilter => ({
    id: KEYS.filter,
    type: 'Ivt',
    eyeSelection: 'Average',
    gapFillIn: { enabled: false, maxGapMs: 75 },
    noiseReduction: { kind: 'MovingMedian', windowSamples: 3, allowSmallerWindowNearEndpoints: true },
    ivt: {
      velocityWindowMs: 20,
      thresholdDegPerS: 30,
      mergeAdjacent: { enabled: true, maxTimeMs: 75, maxAngleDeg: 0.5 },
      discardShort: { enabled: true, minDurationMs: 60 },
      reclassifyAsSaccade: false,
      snapshotBasedGazeDirection: false,
      ...ivt,
    },
    ...o,
  })

  it('takes built-in and custom I-VT filters as they are', () => {
    expect(ivtParamsOfFilter(filter())).toEqual({ params: IVT_PRESETS.fixation, note: null })
    expect(ivtParamsOfFilter(filter({}, { thresholdDegPerS: 100 }))).toEqual({ params: IVT_PRESETS.attention, note: null })
    const custom = ivtParamsOfFilter(
      filter(
        { eyeSelection: 'Left', gapFillIn: { enabled: true, maxGapMs: 50 }, noiseReduction: { kind: 'MovingAverage', windowSamples: 5, allowSmallerWindowNearEndpoints: true } },
        { mergeAdjacent: { enabled: false, maxTimeMs: 75, maxAngleDeg: 0.5 }, discardShort: { enabled: false, minDurationMs: 60 } }
      )
    )
    expect(custom).toEqual({
      params: { eye: 'left', gapFillMaxUs: 50_000, noise: { kind: 'mean', samples: 5 }, windowUs: 20_000, thresholdDegPerS: 30, merge: null, minFixationUs: null },
      note: null,
    })
    expect(ivtParamsOfFilter(filter({ noiseReduction: { kind: 'None', windowSamples: 3, allowSmallerWindowNearEndpoints: false } })).params.noise).toBeNull()
    expect(ivtParamsOfFilter(filter({ eyeSelection: 'StrictAverage' })).params.eye).toBe('strictAverage')
  })

  it('gives the Fixation preset, saying why, for a Raw filter or one using what GazePlotter lacks', () => {
    const preset = (f: TobiiGazeFilter) => {
      const { params, note } = ivtParamsOfFilter(f)
      expect(params).toEqual(IVT_PRESETS.fixation)
      return note
    }
    expect(preset(filter({ type: 'Raw', ivt: null }))).toMatch(/keeps raw gaze/)
    expect(preset(filter({}, { reclassifyAsSaccade: true, snapshotBasedGazeDirection: true }))).toMatch(/reclassifies short fixations as saccades and takes gaze direction from snapshots/)
    expect(preset(filter({ noiseReduction: { kind: 'MovingMedian', windowSamples: 3, allowSmallerWindowNearEndpoints: false } }))).toMatch(/full noise window/)
    expect(preset(filter({ noiseReduction: { kind: 'MovingMedian', windowSamples: 4, allowSmallerWindowNearEndpoints: true } }))).toMatch(/odd number of samples/)
    expect(preset(filter({ eyeSelection: 'Strictest' }))).toMatch(/selects eyes as Strictest/)
  })
})

describe('project AOIs as outlines', () => {
  const box = (x: number) => [x, 10, x + 100, 10, x + 100, 60, x, 60]
  it('hides a video AOI from an inactive key to the next active one, moves it linearly while active, and holds a picture AOI of one key', () => {
    const { outlines, left } = tobiiOutlines(
      [
        { name: 'Car', keys: [{ timeUs: 0, points: box(0), active: false }, { timeUs: 1_000_000, points: box(0), active: true }, { timeUs: 3_000_000, points: box(200), active: true }, { timeUs: 4_000_000, points: box(200), active: false }] },
        { name: 'Broken', keys: [{ timeUs: 0, points: [0, 0, Number.NaN, 1, 2, 2], active: true }] },
      ],
      false
    )
    expect(left).toEqual([{ name: 'Broken', why: 'a key frame that cannot be read' }])
    const [car] = outlines
    expect(Array.from(car.track.keyTimeUs)).toEqual([0, 1_000_000, 3_000_000, 4_000_000])
    expect(Array.from(car.track.hidden)).toEqual([0, 1_000_000, 4_000_000, Number.MAX_SAFE_INTEGER])
    expect(Array.from(car.track.flags.subarray(1, 3))).toEqual([0, 0])
    const still = tobiiOutlines([{ name: 'Logo', keys: [{ timeUs: 0, points: box(0), active: true }] }], true).outlines[0].track
    expect(Array.from(still.keyTimeUs)).toEqual([Number.NaN])
    expect(still.hidden).toHaveLength(0)
  })
})
