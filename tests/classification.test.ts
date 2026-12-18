import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { SegmentWriter } from '$lib/data/ingest/kernel/segmentWriter'
import { SampleBuffers } from '$lib/data/evidence/samples'
import { readRows } from '$lib/data/evidence/store'
import { derivedRecordings, movementRows, replaceDerivedRows } from '$lib/data/evidence/derivedRows'
import { IVT_PRESETS } from '$lib/data/eyeMovements/ivt/ivt'
import { I2MC_DEFAULTS, i2mcAuthorsAt } from '$lib/data/eyeMovements/i2mc/i2mc'
import { CLASSIFIERS, classifierLabel, movementCategories, readClassifier, recordingRefusal, runClassifier, startingValues, ClassifyBuffers } from '$lib/data/eyeMovements/methods'
import { gazeInputs } from '$lib/data/eyeMovements/gaze'
import { EVERY } from '$lib/data/media/screens'
import type { Classifier } from '$lib/data/eyeMovements/setting'
import { classifyAll, inlineClassify, type ClassifyReply, type ClassifyRunner } from '$lib/data/eyeMovements/runner'
import { handleClassifyRequest } from '$lib/data/eyeMovements/classify.worker'
import { classificationSources, classifiedByRecording, sourceCounts } from '$lib/data/eyeMovements/provenance'
import { segmentTable } from '$lib/data/export/mappers/segments'
import { unifiedCsv } from '$lib/data/export/mappers/utils'
import { exportMetrics } from '$lib/data/export/mappers/metrics'
import { classificationLine, parseClassification, parseClassificationText } from '$lib/data/analysis/classificationWords'
import { analysisToOperations, applyOperation } from '$lib/data/analysis/operations'
import { exportAnalysis } from '$lib/data/analysis/analysis'
import { inspect } from '$lib/data/analysis/inspect'
import { combineWorkspaces } from '$lib/data/ingest/workspace/combine'
import { processAndValidateData } from '$lib/data/ingest/workspace/validator'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { EyeMovementLibraryData } from '$lib/data/library/partLibraryData'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { sourcesOf } from './helpers/gazeSources'
import { tableOfRows } from './helpers/libraryTables'
import { SHARED } from '$lib/data/media/table'
import { openWorkspace, workspaceFile } from './helpers/workspaceFile'
import { joinPatch } from '$lib/data/parts/library'
import { inversePatch } from '$lib/data/parts/table'
import type { DataType, RawIngestPayload } from '$lib/data/types'

// A synthetic study on a device clock: one recording per participant, two
// sections, the file's fixations (unless raw only), and 300 Hz samples of
// both eyes looking at a 1000 x 1000 mm display (1 px = 1 mm) from 600 mm.
// The gaze holds still with a little deterministic noise, jumps 10 degrees,
// holds still again: both methods find two fixations.

const HZ = 300
const DT = 3333
const T0 = 1_000_000
const N = 300
const DISPLAY = { corners: [0, 0, 0, 1000, 0, 0, 0, 1000, 0], widthPx: 1000, heightPx: 1000 }
const xOf = (deg: number) => 600 * Math.tan((deg * Math.PI) / 180)
/** The gaze angle of sample k: 2 degrees, a 5-sample jump to 12, then 12. */
const degOf = (k: number) => (k < 140 ? 2 : k < 145 ? 2 + (k - 139) * 2 : 12)
/** Noise well under a pixel, so a fixation's mean rounds to its true position. */
const jitter = (k: number) => 0.2 * Math.sin(k * 2.3)

interface Person {
  name: string
  samples: boolean
  /** Without the file's own fixations: a raw-only recording. */
  raw?: boolean
  /** Samples without eye positions: no visual angle. */
  angle?: boolean
}

async function build(people: Person[], setting?: Classifier): Promise<{ data: DataType; warnings: string[] }> {
  const sink = new SegmentWriter()
  if (setting) sink.useClassification(setting)
  const fixation = sink.internCategory('Fixation')
  const buffers = new SampleBuffers()
  for (const { name, samples, raw, angle = true } of people) {
    const recording = sink.beginRecording(name, '', 0, 'screen')
    sink.addSection(recording, 'A', T0, T0 + 500_000)
    sink.addSection(recording, 'B', T0 + 500_000, T0 + N * DT)
    if (!raw) {
      // The file's own fixations: one a section.
      sink.addRecordingSegment(recording, T0 + 10_000, T0 + 400_000, fixation, 1, 1)
      sink.addRecordingSegment(recording, T0 + 600_000, T0 + 900_000, fixation, 2, 2)
    }
    if (!samples) continue
    buffers.begin(N, 'both', angle, false)
    for (let k = 0; k < N; k++) {
      buffers.timeUs[k] = T0 + k * DT
      buffers.lx[k] = buffers.rx[k] = xOf(degOf(k)) + jitter(k)
      buffers.ly[k] = buffers.ry[k] = jitter(k + 7)
      if (!angle) continue
      buffers.lox[k] = buffers.rox[k] = 0
      buffers.loy[k] = buffers.roy[k] = 0
      buffers.loz[k] = buffers.roz[k] = 600
    }
    sink.addSamples(recording, buffers.pack(HZ, DISPLAY))
  }
  await sink.samplesPacked()
  return { data: sink.buildFinalData(), warnings: sink.warnings }
}

async function study(people: Person[], setting?: Classifier): Promise<DataType> {
  return (await build(people, setting)).data
}

const IVT: Classifier = { method: 'ivt', params: IVT_PRESETS.fixation, version: CLASSIFIERS.ivt.version }
const ATTENTION: Classifier = { method: 'ivt', params: IVT_PRESETS.attention, version: CLASSIFIERS.ivt.version }
const I2MC: Classifier = { method: 'i2mc', params: I2MC_DEFAULTS, version: CLASSIFIERS.i2mc.version }

function harness(data: DataType, runner: ClassifyRunner = inlineClassify) {
  const engine = new DataEngine(undefined, { runner, landed: () => {} })
  engine.loadDataset(data)
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  return { engine, bus }
}

const put = (classification: Classifier | null) => ({ type: 'classification.put' as const, classification, source: 'test' })

const meta = (engine: DataEngine) => {
  if (!engine.metadata) throw new Error('no dataset')
  return engine.metadata
}

const evidenceOf = (engine: DataEngine) => {
  if (!engine.evidence) throw new Error('no evidence')
  return engine.evidence
}

/** A cell's rows as [start ms, end ms, category name, x]. */
function cell(engine: DataEngine, stimulus: number, participant = 0): [number, number, string, number][] {
  const cells = engine.cells
  if (!cells) throw new Error('no cells')
  const categories = meta(engine).categories
  const out: [number, number, string, number][] = []
  for (let i = cells.rowStart(stimulus, participant); i < cells.rowEnd(stimulus, participant); i++) {
    out.push([cells.startMs[i], cells.endMs[i], categories.partName[cells.category[i]], Math.round(cells.x?.[i] ?? Number.NaN)])
  }
  return out
}

const fixations = (rows: [number, number, string, number][]) => rows.filter(r => r[2] === 'Fixation')
const typeNames = (engine: DataEngine) => Array.from(meta(engine).categories.order, item => meta(engine).categories.itemName[item])

describe('the classification setting', () => {
  it('reads from a file, and refuses a damaged one and a 2.0 test build', async () => {
    expect(readClassifier(JSON.parse(JSON.stringify(IVT)))).toEqual(IVT)
    expect(readClassifier(JSON.parse(JSON.stringify(I2MC)))).toEqual(I2MC)
    expect(readClassifier({ ...IVT, params: { ...IVT.params, eye: 'both' } })).toMatchObject({ problem: expect.any(String) })
    expect(readClassifier({ ...IVT, method: 'nslr' })).toMatchObject({ problem: expect.any(String) })
    expect(readClassifier({ ...IVT, version: 0 })).toMatchObject({ problem: expect.any(String) })
    const data = await study([{ name: 'P1', samples: true }])
    expect(() => processAndValidateData({ ...data, classification: { ...IVT, params: { ...IVT.params, eye: 'both' } } })).toThrow('the classification setting is damaged')
    const test: RawIngestPayload = { ...data, ivt: { params: IVT_PRESETS.fixation, version: 1, preferred: true } }
    expect(() => processAndValidateData(test)).toThrow('Saved by a 2.0 test build. Import the source files again.')
  })

  it("opens a file with a setting, adding the types its method writes; refuses GazePlotter's rows without one", async () => {
    const data = await study([{ name: 'P1', samples: true }])
    const opened = processAndValidateData({ ...data, classification: I2MC })
    expect(opened.classification).toEqual(I2MC)
    expect(() => movementCategories(opened.categories, I2MC)).not.toThrow()
    const { engine, bus } = harness(data)
    bus.apply(put(IVT))
    await engine.classified()
    const saved = engine.toDataType()
    if (!saved) throw new Error('no study')
    expect(() => processAndValidateData({ ...saved, classification: null })).toThrow("GazePlotter's eye movements without the classification setting")
  })

  it('saves the setting and the rows, and opens them with no classifying', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }]))
    bus.apply(put(IVT))
    await engine.classified()
    const saved = engine.toDataType()
    if (!saved) throw new Error('no study')
    const opened = await openWorkspace(await workspaceFile(saved))
    expect(opened.data.classification).toEqual(IVT)
    const run = vi.fn(inlineClassify.run)
    const reopened = harness(opened.data, { ...inlineClassify, run })
    await reopened.engine.classified()
    expect(run).not.toHaveBeenCalled()
    expect([cell(reopened.engine, 0), cell(reopened.engine, 1)]).toEqual([cell(engine, 0), cell(engine, 1)])
  })
})

describe('the read rule', () => {
  it("reads a recording's derived rows when it has them, else its import's", async () => {
    const data = await study([{ name: 'P1', samples: true }, { name: 'P2', samples: true }])
    const input = await gazeInputs(sourcesOf(data)[0])
    const result = runClassifier(IVT, input, new ClassifyBuffers())
    const types = processAndValidateData({ ...data, classification: IVT }).categories
    const rows = new Map([[0, movementRows(result, data.evidence.recordings[0].sections)]])
    const mixed = replaceDerivedRows(data.evidence, rows, movementCategories(types, IVT), 'GazePlotter I-VT')
    expect(Array.from(derivedRecordings(mixed))).toEqual([1, 0])
    const read = readRows(mixed)
    const setOf = (r: number) => {
      const { unitSetRuns: runs } = mixed.segments
      for (let i = 0; i + 2 < runs.length; i += 3) if (runs[i] === read[r * 2]) return mixed.unitSets[runs[i + 2]].name
      return null
    }
    expect([setOf(0), setOf(1)]).toEqual(['GazePlotter I-VT', 'import'])
  })
})

describe('the engine', () => {
  it('classifies on a pick, puts the files back on Undo, and gives equal rows on Redo', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }]))
    const file = [cell(engine, 0), cell(engine, 1)]
    expect(fixations(file[0])).toEqual([[10, 400, 'Fixation', 1]])

    expect(bus.apply(put(IVT))).toBe(true)
    expect(engine.classifyProgress).toEqual({ done: 0, total: 1 })
    await engine.classified()
    expect(engine.classifyProgress).toBeNull()
    // The types I-VT writes were added by a child of the one undo step.
    expect(typeNames(engine)).toEqual(['Fixation', 'Saccade', 'Unclassified', 'EyesNotFound'])
    const classified = [cell(engine, 0), cell(engine, 1)]
    // Two fixations: before the jump at 2 degrees, after it at 12; the second crosses into B and is cut there.
    expect(fixations(classified[0]).map(r => r[3])).toEqual([Math.round(xOf(2)), Math.round(xOf(12))])
    expect(fixations(classified[0])[1][1]).toBe(500)
    expect(fixations(classified[1])).toHaveLength(1)
    expect(fixations(classified[1])[0][0]).toBe(0)
    expect(classified[0].some(r => r[2] === 'Saccade')).toBe(true)

    expect(bus.undo()).toBe(true)
    await engine.classified()
    expect(meta(engine).classification).toBeNull()
    expect([cell(engine, 0), cell(engine, 1)]).toEqual(file)
    expect(typeNames(engine)).toEqual(['Fixation'])
    expect(evidenceOf(engine).unitSets.map(s => s.name)).toEqual(['import'])

    expect(bus.redo()).toBe(true)
    await engine.classified()
    expect([cell(engine, 0), cell(engine, 1)]).toEqual(classified)
  })

  it('classifies with I2MC end to end: rows named GazePlotter I2MC, no saccades', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }]))
    expect(bus.apply(put(I2MC))).toBe(true)
    await engine.classified()
    expect(engine.classifyFailure).toBeNull()
    expect(evidenceOf(engine).unitSets.filter(s => s.importRecord === null).map(s => s.name)).toEqual(['GazePlotter I2MC'])
    const rows = [...cell(engine, 0), ...cell(engine, 1)]
    expect(rows.some(r => r[2] === 'Saccade')).toBe(false)
    const found = fixations(cell(engine, 0))
    expect(found.map(r => r[3])).toEqual([Math.round(xOf(2)), Math.round(xOf(12))])
    expect(sourceCounts(classificationSources(evidenceOf(engine), engine.gazeSources, I2MC).recordings).derived).toBe(1)
  })

  it('installs held rows on a pick and on Undo without classifying, and classifies again on replay', async () => {
    const run = vi.fn(inlineClassify.run)
    const data = await study([{ name: 'P1', samples: true }])
    const { engine, bus } = harness(data, { ...inlineClassify, run })
    // Rows classified to compare (the pane's Compare with, inspect --classification): picking that setting installs them.
    await engine.compareClassification(I2MC)
    expect(engine.heldClassification).toEqual(I2MC)
    bus.apply(put(I2MC))
    await engine.classified()
    expect(run).not.toHaveBeenCalled()
    const i2mc = cell(engine, 0)
    expect(fixations(i2mc)).toHaveLength(2)

    bus.apply(put(IVT))
    await engine.classified()
    expect(run).toHaveBeenCalledTimes(1)
    // The switch held I2MC's rows: Undo installs them again without classifying.
    bus.undo()
    await engine.classified()
    expect(run).toHaveBeenCalledTimes(1)
    expect(cell(engine, 0)).toEqual(i2mc)

    // A replay of the history has no held rows: it classifies.
    const now = engine.toDataType()
    if (!now) throw new Error('no study')
    const lines = analysisToOperations(exportAnalysis(now), now).filter(line => line.startsWith('classification'))
    expect(lines).toEqual([classificationLine(I2MC)])
    let replay = await study([{ name: 'P1', samples: true }])
    for (const line of lines) replay = applyOperation(replay, line).data
    const replayed = harness(replay, { ...inlineClassify, run })
    await replayed.engine.classified()
    expect(run).toHaveBeenCalledTimes(2)
    expect(cell(replayed.engine, 0)).toEqual(i2mc)
  })

  it('classifies again with other values, and Undo installs the ones before', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }]))
    bus.apply(put(IVT))
    await engine.classified()
    const before = cell(engine, 0)
    // A minimum above both fixations: none is left.
    bus.apply(put({ ...IVT, params: { ...IVT_PRESETS.fixation, minFixationUs: 600_000 } }))
    await engine.classified()
    expect(fixations(cell(engine, 0))).toEqual([])
    bus.undo()
    await engine.classified()
    expect(cell(engine, 0)).toEqual(before)
  })

  it('keeps the rows of another algorithm version, says so, and classifies nothing until run again', async () => {
    const made = harness(await study([{ name: 'P1', samples: true }, { name: 'P2', samples: true }]))
    made.bus.apply(put(IVT))
    await made.engine.classified()
    const data = made.engine.toDataType()
    if (!data) throw new Error('no study')
    const older = { ...data, classification: { ...IVT, version: IVT.version + 1 }, evidence: replaceDerivedRows(data.evidence, new Map([[1, null]]), new Uint32Array(0), 'GazePlotter I-VT') }
    const run = vi.fn(inlineClassify.run)
    const { engine, bus } = harness(older, { ...inlineClassify, run })
    await engine.classified()
    expect(run).not.toHaveBeenCalled()
    const sources = classificationSources(evidenceOf(engine), engine.gazeSources, meta(engine).classification)
    expect(sources.recordings.map(r => [r.from, r.refusal])).toEqual([
      ['derived', null],
      ['file', { kind: 'older' }],
    ])
    const kept = cell(engine, 0)
    // Run again: the same values with this build's version.
    bus.apply(put(IVT))
    await engine.classified()
    expect(run).toHaveBeenCalledTimes(1)
    expect(meta(engine).classification?.version).toBe(IVT.version)
    expect(cell(engine, 0)).toEqual(kept)
  })

  it('saved during a run reopens with what landed and classifies the rest', async () => {
    let release = () => {}
    const gate = new Promise<void>(resolve => (release = resolve))
    const slow: ClassifyRunner = { ...inlineClassify, run: async (records, setting, progress) => (await gate, inlineClassify.run(records, setting, progress)) }
    const data = await study([{ name: 'P1', samples: true }, { name: 'P2', samples: true }])
    const { engine, bus } = harness(data, slow)
    bus.apply(put(IVT))
    expect(engine.classifyProgress).not.toBeNull()
    const saved = engine.toDataType()
    if (!saved) throw new Error('no study')
    expect(saved.classification).toEqual(IVT)
    expect(Array.from(derivedRecordings(saved.evidence))).toEqual([0, 0])
    release()
    await engine.classified()
    const run = vi.fn(inlineClassify.run)
    const reopened = harness(processAndValidateData(saved), { ...inlineClassify, run })
    await reopened.engine.classified()
    expect(run.mock.calls[0][0].map(r => r.record.recording)).toEqual([0, 1])
    expect([cell(reopened.engine, 0, 0), cell(reopened.engine, 0, 1)]).toEqual([cell(engine, 0, 0), cell(engine, 0, 1)])
  })

  it('reports mixed provenance: a recording without samples keeps its file’s eye movements', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }, { name: 'P2', samples: false }]))
    bus.apply(put(IVT))
    await engine.classified()
    const sources = classificationSources(evidenceOf(engine), engine.gazeSources, IVT)
    expect(sources.recordings).toEqual([
      { from: 'derived', software: 'The file', lacking: null, refusal: null },
      { from: 'file', software: 'The file', lacking: 'gazeSamples', refusal: null },
    ])
    expect(sourceCounts(sources.recordings)).toEqual({ derived: 1, file: [{ software: 'The file', recordings: 1 }], lacking: [{ key: 'gazeSamples', recordings: 1 }], refused: [], none: 0 })
    expect(sources.methods).toContain('GazePlotter 2.0.0')
    expect(sources.methods).toContain("1 recording had no gaze samples with visual angle; its eye movements are those classified by the eye tracker's software, as exported.")
    expect(fixations(cell(engine, 0, 1))).toEqual([[10, 400, 'Fixation', 1]])
    // Compared, each side counts only its own choice's rows: the file's fixations are no I-VT side.
    const compared = await engine.compareClassification(ATTENTION)
    expect(compared?.map(c => [c.current, c.compared])).toEqual([
      [true, true],
      [false, false],
    ])
  })

  it('exports say per recording who classified it: GazePlotter I-VT, the file, empty for a recording left out', async () => {
    const made = await study([{ name: 'P1', samples: true }, { name: 'P2', samples: false }, { name: 'P3', samples: false, raw: true }])
    made.metricInstances.push({ id: 'dwell', baseId: 'absoluteTime', params: {}, label: 'Dwell', projection: { kind: 'aggregate-aoi', reducer: 'max' } })
    const { engine, bus } = harness(made)
    bus.apply(put(IVT))
    await engine.classified()
    expect(classifiedByRecording(evidenceOf(engine), IVT)).toEqual(['GazePlotter I-VT', 'The file', ''])
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    const rows = (await unifiedCsv(segmentTable(data)).text()).trim().split(/\r?\n/)
    expect(rows[0].split(',').at(-1)).toBe('classifiedby')
    const byParticipant = new Map(rows.slice(1).map(row => [row.split(',')[1], row.split(',').at(-1)]))
    expect([...byParticipant]).toEqual([
      ['P1', 'GazePlotter I-VT'],
      ['P2', 'The file'],
    ])
    const table = await exportMetrics(engine, { fileName: 'm', participantIds: [0, 1, 2], stimulusIds: [0], metricInstanceIds: ['dwell'], format: 'long', includeCodebook: false })
    const [header, ...lines] = table.dataContent.trim().split(/\r?\n/)
    const at = header.split(',').indexOf('Classified_By')
    expect(new Set(lines.map(line => `${line.split(',')[1]} ${line.split(',')[at]}`))).toEqual(new Set(['P1 GazePlotter I-VT', 'P2 The file']))
    // P3 has no fixation: no row, said in the result.
    expect(table.notRecorded.map(r => r.participant)).toEqual(['P3'])
  })

  it('the methods text per state: the files; a method with a file kept and a recording left out', async () => {
    const files = harness(await study([{ name: 'P1', samples: false }, { name: 'P2', samples: false }]))
    expect(classificationSources(evidenceOf(files.engine), files.engine.gazeSources, null).methods).toMatchInlineSnapshot(`"Eye movements are those classified by the eye tracker's software, as exported."`)
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }, { name: 'P2', samples: false }, { name: 'P3', samples: false, raw: true }]))
    bus.apply(put(IVT))
    await engine.classified()
    expect(classificationSources(evidenceOf(engine), engine.gazeSources, IVT).methods).toMatchInlineSnapshot(`"Eye movements were classified with GazePlotter 2.0.0's implementation of the Tobii I-VT filter (Olsen, 2012) with the values of Tobii Pro Lab's I-VT Fixation filter, from the raw gaze samples (300 Hz): gaze averaged over both eyes, or the one valid eye; no gap fill-in; moving median over 3 samples; velocity over 20 ms windows (7 samples), with recordings split at gaps over 75 ms; threshold 30 degrees per second; adjacent fixations merged when less than 75 ms and at most 0.5 degrees apart; fixations shorter than 60 ms left unclassified. Fixation positions are the mean of their samples' gaze points after eye selection and noise reduction. 1 recording had no gaze samples with visual angle; its eye movements are those classified by the eye tracker's software, as exported. 1 recording had no fixations and was left out. For 1 recording, angles were measured from the eye positions the tracker recorded at every sample, on a screen of 1000 by 1000 mm at 1000 by 1000 px, as the tracker recorded it; the eyes were a median 600 mm from the screen."`)
  })

  it('refuses a study none of whose recordings the method can classify', async () => {
    const { engine } = harness(await study([{ name: 'P1', samples: false }]))
    const report = vi.fn()
    const quiet = new WorkspaceCommandBus({ engine, errorService: { report }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
    expect(quiet.apply(put(IVT))).toBe(false)
    expect(String(report.mock.calls[0][0].cause)).toContain('gaze samples')
    expect(meta(engine).classification).toBeNull()
  })

  it('hands the runner plain values a worker can clone', async () => {
    // A worker message is a structured clone: a reactive proxy of the setting would throw there.
    const run = vi.fn<ClassifyRunner['run']>((records, setting, progress) => inlineClassify.run(structuredClone(records), structuredClone(setting), progress))
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }]), { ...inlineClassify, run })
    bus.apply(put(IVT))
    await engine.classified()
    expect(engine.classifyFailure).toBeNull()
    expect(fixations(cell(engine, 0))).toHaveLength(2)
  })

  it('stops a run that a newer setting replaced: only the newer rows land', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }]))
    bus.apply(put(IVT))
    bus.apply(put(I2MC))
    await engine.classified()
    expect(meta(engine).classification?.method).toBe('i2mc')
    expect(evidenceOf(engine).unitSets.filter(s => s.importRecord === null).map(s => s.name)).toEqual(['GazePlotter I2MC'])
  })
})

describe('refusals', () => {
  it('leave samples without visual angle to the capability, for every method', async () => {
    const data = await study([{ name: 'P1', samples: true, angle: false }])
    for (const setting of [IVT, I2MC]) expect(recordingRefusal(setting, sourcesOf(data)[0])).toEqual({ lacking: 'visualAngle', refusal: null })
    expect(applyOperation(data, 'classification = i2mc').unmatched[0]).toContain('visual angle')
  })

  it('classify samples without eye positions once a viewing distance is typed, the eye before the screen centre', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true, angle: false }]))
    expect(engine.gazeSources[0].stretches).toBeNull()
    const typed = { stimulus: EVERY, recording: SHARED, widthPx: Number.NaN, heightPx: Number.NaN, widthMm: Number.NaN, heightMm: Number.NaN, distanceMm: 600 }
    expect(bus.apply({ type: 'media.put', screens: [{ id: 0, row: typed }], stimuli: 0, source: 'test' })).toBe(true)
    expect(engine.gazeSources[0].stretches?.[0].geometry.eye).toEqual([500, 500, 600])
    expect(recordingRefusal(IVT, engine.gazeSources[0])).toEqual({ lacking: null, refusal: null })
    bus.apply(put(IVT))
    await engine.classified()
    expect(fixations(cell(engine, 0))).toHaveLength(2)
  })
})

describe('a typed screen that changes', () => {
  const typed = (distanceMm: number) => ({ stimulus: EVERY, recording: SHARED, widthPx: Number.NaN, heightPx: Number.NaN, widthMm: Number.NaN, heightMm: Number.NaN, distanceMm })

  it('classifies again on the new geometry, and the methods say the typed distance', async () => {
    const run = vi.fn<ClassifyRunner['run']>((records, setting, progress) => inlineClassify.run(records, setting, progress))
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true, angle: false }]), { ...inlineClassify, run })
    bus.apply({ type: 'media.put', screens: [{ id: 0, row: typed(600) }], stimuli: 0, source: 'test' })
    bus.apply(put(IVT))
    await engine.classified()
    const methods = () => classificationSources(evidenceOf(engine), engine.gazeSources, IVT).methods
    expect(methods()).toContain("For 1 recording, without recorded eye positions, angles assumed the eye 600 mm straight in front of the screen's centre, as typed in GazePlotter, on a screen of")
    expect(methods()).toContain('head movement was not followed')
    const runs = run.mock.calls.length
    bus.apply({ type: 'media.put', screens: [{ id: 0, row: typed(1200) }], stimuli: 0, source: 'test' })
    await engine.classified()
    expect(run.mock.calls.length).toBe(runs + 1)
    expect(engine.gazeSources[0].stretches?.[0].geometry.eye).toEqual([500, 500, 1200])
    expect(Array.from(derivedRecordings(evidenceOf(engine)))).toEqual([1])
    expect(methods()).toContain('the eye 1200 mm')
  })

  it('measures each stimulus of one recording on its own screen, and no fixation spans two', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true, angle: false }]))
    const onB = { stimulus: 1, recording: SHARED, widthPx: 2000, heightPx: 2000, widthMm: 300, heightMm: 300, distanceMm: 400 }
    // One stimulus without a distance leaves the recording without visual angle: it is classified whole or not at all.
    bus.apply({ type: 'media.put', screens: [{ id: 0, row: onB }], stimuli: 1, source: 'test' })
    expect(engine.gazeSources[0].stretches).toBeNull()
    bus.apply({ type: 'media.put', screens: [{ id: 1, row: typed(600) }], stimuli: 0, source: 'test' })
    expect(engine.gazeSources[0].stretches?.map(s => s.geometry.eye?.[2])).toEqual([600, 400])
    bus.apply(put(IVT))
    await engine.classified()
    expect(Array.from(derivedRecordings(evidenceOf(engine)))).toEqual([1])
    expect(classificationSources(evidenceOf(engine), engine.gazeSources, IVT).methods).toContain('screen by screen')
    const gaze = await gazeInputs(engine.gazeSources[0])
    expect(gaze).toHaveLength(2)
    expect(gaze[0].timeUs[gaze[0].timeUs.length - 1]).toBeLessThan(gaze[1].timeUs[0])
  })

  it('drops the rows an operation makes stale, so the study classifies them again', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true, angle: false }]))
    bus.apply({ type: 'media.put', screens: [{ id: 0, row: typed(600) }], stimuli: 0, source: 'test' })
    bus.apply(put(IVT))
    await engine.classified()
    const data = engine.toDataType()
    if (!data) throw new Error('no study')
    const done = applyOperation(data, 'screen = 120 cm')
    expect(done.unmatched).toEqual([])
    expect(Array.from(derivedRecordings(done.data.evidence))).toEqual([0])
    expect(Array.from(derivedRecordings(applyOperation(data, 'screen = 60 cm').data.evidence))).toEqual([1])
  })

  it('leaves each recording on its own screen when stimuli are joined, and its classification with it', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true, angle: false }]))
    bus.apply({ type: 'media.put', screens: [{ id: 0, row: { ...typed(600) } }, { id: 1, row: { ...typed(400), stimulus: 0, widthPx: 2000, heightPx: 2000, widthMm: 300, heightMm: 300 } }], stimuli: 0, source: 'test' })
    bus.apply(put(IVT))
    await engine.classified()
    const eyes = () => engine.gazeSources[0].stretches?.map(s => s.geometry.eye?.[2])
    const run = vi.spyOn(inlineClassify, 'run')
    expect(eyes()).toEqual([400, 600])
    const { stimuli } = meta(engine)
    const join = joinPatch(stimuli, [1], 0, 'lead')
    const back = inversePatch(stimuli, join)
    engine.applyLibrary('stimuli', join)
    await engine.classified()
    expect(eyes()).toEqual([400, 600])
    expect(Array.from(derivedRecordings(evidenceOf(engine)))).toEqual([1])
    engine.applyLibrary('stimuli', back)
    await engine.classified()
    expect(eyes()).toEqual([400, 600])
    expect(run).not.toHaveBeenCalled()
    run.mockRestore()
  })

  it('leaves the classification alone when the change moves no angle', async () => {
    const run = vi.fn<ClassifyRunner['run']>((records, setting, progress) => inlineClassify.run(records, setting, progress))
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }]), { ...inlineClassify, run })
    bus.apply(put(IVT))
    await engine.classified()
    const runs = run.mock.calls.length
    // The tracker's own geometry wins over a typed distance: nothing moves.
    bus.apply({ type: 'media.put', screens: [{ id: 0, row: typed(900) }], stimuli: 0, source: 'test' })
    await engine.classified()
    expect(run.mock.calls.length).toBe(runs)
  })
})

describe('the classification worker job', () => {
  it('classifies one recording at a time, says how many are done, and transfers the results', async () => {
    const data = await study([{ name: 'P1', samples: true }, { name: 'P2', samples: true }])
    const replies: { reply: ClassifyReply; transfer: number }[] = []
    await handleClassifyRequest({ type: 'run', generation: 4, sources: sourcesOf(data), setting: I2MC }, (reply, transfer) => replies.push({ reply, transfer: transfer.length }))
    expect(replies.map(r => r.reply.type)).toEqual(['progress', 'progress', 'done'])
    const done = replies[2].reply
    if (done.type !== 'done') throw new Error(done.type)
    expect(done.generation).toBe(4)
    expect(replies[2].transfer).toBeGreaterThan(0)
    expect(done.results).toEqual(await classifyAll(sourcesOf(data), I2MC, () => {}))
  })

  it('says why it stopped', async () => {
    const data = await study([{ name: 'P1', samples: true }])
    const replies: ClassifyReply[] = []
    await handleClassifyRequest({ type: 'run', generation: 1, sources: sourcesOf(data), setting: { ...IVT, params: { ...IVT_PRESETS.fixation, windowUs: 1000 } } }, reply => replies.push(reply))
    expect(replies.at(-1)).toEqual({ type: 'fail', generation: 1, message: '300 Hz is too slow for a 1 ms velocity window: it holds 1 samples, I-VT needs 3.' })
  })
})

describe('import', () => {
  it('writes the setting a project names, and the engine classifies', async () => {
    const { data, warnings } = await build([{ name: 'P1', samples: true, raw: true }], ATTENTION)
    expect(data.classification).toEqual(ATTENTION)
    expect(warnings).toEqual([])
    const { engine } = harness(data)
    await engine.classified()
    expect(fixations(cell(engine, 0))).toHaveLength(2)
    expect(evidenceOf(engine).unitSets.map(s => s.name)).toContain('GazePlotter I-VT')
  })

  it('sets I-VT, Fixation preset for samples without fixations, with a note; files with fixations keep theirs', async () => {
    const raw = await build([{ name: 'P1', samples: true, raw: true }])
    expect(raw.data.classification).toEqual(IVT)
    expect(raw.warnings).toContain('The file has gaze samples and no fixations, so GazePlotter classified them with I-VT, Fixation preset. Change this on the Classification page.')
    expect((await build([{ name: 'P1', samples: true }])).data.classification).toBeNull()
  })

  it('inspect right after a load lists each recording with its source and the share of samples each eye was found in', async () => {
    const { engine } = harness((await build([{ name: 'P1', samples: true, raw: true }, { name: 'P2', samples: false, raw: true }])).data)
    await engine.classified()
    const { classification } = await inspect(engine)
    expect(classification.setting).toBe(classificationLine(IVT))
    expect(classification.preset).toBe('fixation')
    expect(classification.recordings).toEqual([
      { participant: 'P1', from: 'ivt', hz: HZ, eyes: 'both', leftFound: 1, rightFound: 1 },
      { participant: 'P2', from: null, lacking: 'gazeSamples' },
    ])
    expect(classification.methods).toContain('Eye movements were classified with GazePlotter')
  })

  it('inspect --classification compares another classification recording by recording, and its rows install without classifying', async () => {
    const run = vi.fn(inlineClassify.run)
    // P1: file fixations and samples from one import (one clock); P2: file fixations only.
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }, { name: 'P2', samples: false }]), { ...inlineClassify, run })
    const compared = parseClassificationText('classification = i2mc')
    expect(compared).toEqual(parseClassificationText('i2mc'))
    if (compared === null || 'error' in compared) throw new Error('no setting')
    const { classification } = await inspect(engine, { setting: compared })
    expect(classification.compared).toMatchInlineSnapshot(`
      {
        "all": {
          "fixations": [
            2,
            3,
          ],
          "kappa": 0.058,
          "lostAsFixation": [
            null,
            null,
          ],
          "meanDurationMs": [
            345,
            328.3,
          ],
          "timeInFixations": [
            0.6901,
            0.985,
          ],
        },
        "median": {
          "fixations": [
            2,
            3,
          ],
          "kappa": 0.058,
          "lostAsFixation": [
            null,
            null,
          ],
          "meanDurationMs": [
            345,
            328.3,
          ],
          "timeInFixations": [
            0.6901,
            0.985,
          ],
        },
        "note": "Pairs are [the study's classification, the compared one]. Recordings are cut at their stimulus sections; time in fixations is a share of recorded time. Kappa: Cohen's kappa of fixation or not over every recorded sample, given only where both sides lie on the samples' clock; null where not defined (every sample in one class). With most samples fixation on both sides kappa swings with small changes: read it beside the counts. lostAsFixation: the share of samples with no eye found that each side calls fixation (gap interpolation).",
        "recordings": [
          {
            "fixations": [
              2,
              3,
            ],
            "kappa": 0.058,
            "lostAsFixation": [
              null,
              null,
            ],
            "meanDurationMs": [
              345,
              328.3,
            ],
            "participant": "P1",
            "timeInFixations": [
              0.6901,
              0.985,
            ],
          },
          {
            "fixations": [
              2,
              null,
            ],
            "lacking": "gazeSamples",
            "meanDurationMs": [
              345,
              null,
            ],
            "participant": "P2",
            "timeInFixations": [
              0.6901,
              null,
            ],
          },
        ],
        "setting": "classification = i2mc preset=authors",
      }
    `)
    // Setting it next installs the held rows: nothing is classified again.
    bus.apply(put(compared))
    await engine.classified()
    expect(run).not.toHaveBeenCalled()
    expect(fixations(cell(engine, 0))).toHaveLength(2)
    expect(parseClassificationText('nslr')).toMatchObject({ error: expect.stringContaining('file, ivt or i2mc') })
    expect(parseClassificationText(' ')).toMatchObject({ error: expect.stringContaining('classification = file | ivt') })
  })
})

describe('combining studies', () => {
  const workspace = (data: DataType, date: string) => ({
    name: date,
    workspace: { kind: 'workspace' as const, version: 7, data, reads: [{ parseDate: date } as never] },
  })

  const classifiedStudy = async (name: string, setting: Classifier | null, raw = false) => {
    const made = harness(await study([{ name, samples: true, raw }]))
    made.bus.apply(put(setting))
    await made.engine.classified()
    const data = made.engine.toDataType()
    if (!data) throw new Error('no study')
    return data
  }

  it('keeps the earliest file’s setting and drops the rows other values made, with a report line', async () => {
    const base = await classifiedStudy('P1', IVT)
    const other = await classifiedStudy('P2', I2MC)
    const combined = await combineWorkspaces([workspace(base, '2026-01-01'), workspace(other, '2026-02-01')])
    expect(combined.data.classification).toEqual(IVT)
    expect(Array.from(derivedRecordings(combined.data.evidence))).toEqual([1, 0])
    expect(combined.warnings).toContain(`1 recording is classified again with this study's setting, ${classifierLabel(IVT)}.`)
    const joined = harness(combined.data)
    await joined.engine.classified()
    expect(Array.from(derivedRecordings(evidenceOf(joined.engine)))).toEqual([1, 1])
  })

  it.each([
    ['neither', null, null],
    ['both', IVT, IVT],
    ['one', null, IVT],
    ['each with its own values', IVT, I2MC],
  ])('refuses one recording given twice under two names, classified in %s', async (_, a, b) => {
    const named = async (name: string, setting: Classifier | null, raw: boolean) => {
      const data = await classifiedStudy('P1', setting, raw)
      data.participants = tableOfRows([['P1', name]])
      return data
    }
    for (const raw of [false, true])
      await expect(combineWorkspaces([workspace(await named('P01', a, raw), '2026-01-01'), workspace(await named('P001', b, raw), '2026-02-01')])).rejects.toThrow('both hold the same recording of P01 and of P001')
  })

  it("carries each file's typed screen to its own recordings, never to another file's", async () => {
    const typed = (distanceMm: number) => ({ stimulus: EVERY, recording: SHARED, widthPx: Number.NaN, heightPx: Number.NaN, widthMm: Number.NaN, heightMm: Number.NaN, distanceMm })
    const base = await study([{ name: 'P1', samples: true, angle: false }])
    base.media = base.media.apply({ screens: [{ id: 0, row: typed(600) }] })
    const other = await study([{ name: 'P2', samples: true, angle: false }])
    const combined = await combineWorkspaces([workspace(base, '2026-01-01'), workspace(other, '2026-02-01')])
    const { media, evidence, participants } = combined.data
    expect(media.screenRecord(media.screenAt(EVERY, SHARED))).toBeNull()
    const own = evidence.recordings.map((_, r) => media.screenRecord(media.screenAt(EVERY, r)))
    expect(own.filter(row => row !== null).map(row => row?.distanceMm)).toEqual([600])
    const angled = sourcesOf(combined.data).filter(g => g.stretches !== null)
    expect(angled.map(g => participants.itemName[evidence.recordings[g.record.recording].participant])).toEqual(['P1'])
  })

  it('takes a method setting over the files when a later file has samples and no fixations', async () => {
    const base = await study([{ name: 'P1', samples: true }])
    const other = await classifiedStudy('P2', I2MC, true)
    const combined = await combineWorkspaces([workspace(base, '2026-01-01'), workspace(other, '2026-02-01')])
    expect(combined.data.classification).toEqual(I2MC)
    expect(combined.warnings).toContain(
      'Fixations now come from GazePlotter I2MC for every recording with gaze samples, since 2026-02-01 has no fixations of its own.'
    )
  })
})

describe('the Eye movements library', () => {
  it('puts the classification as one undo step each, naming it, and refuses a change to nothing', async () => {
    const { engine, bus } = harness(await study([{ name: 'P1', samples: true }]))
    const library = new EyeMovementLibraryData(engine, bus)
    expect(library.apply({ kind: 'classification', classification: ATTENTION })).toEqual({ ok: true, undoLabel: 'Classification by I-VT, Attention preset' })
    await engine.classified()
    expect(meta(engine).classification).toEqual(ATTENTION)
    expect(library.preview({ kind: 'classification', classification: ATTENTION })).toEqual({ ok: false, reason: 'Eye movements come from there already.' })
    expect(library.apply({ kind: 'classification', classification: null })).toEqual({ ok: true, undoLabel: 'Classification by the files' })
    expect(library.preview({ kind: 'classification', classification: { ...ATTENTION, params: { ...IVT_PRESETS.attention, thresholdDegPerS: 50 } } })).toEqual({
      ok: true,
      undoLabel: 'Classification by I-VT, custom values',
    })
    expect(library.preview({ kind: 'classification', classification: { ...ATTENTION, params: { ...IVT_PRESETS.attention, windowUs: 1000 } } })).toMatchObject({
      ok: false,
      reason: expect.stringContaining('too slow'),
    })
    library.history.undo()
    expect(meta(engine).classification).toEqual(ATTENTION)
  })
})

describe('the classification operation', () => {
  it('writes every value out and reads it back, for both methods', () => {
    const ivt = parseClassification(['ivt', 'preset=attention', 'eye=left', 'noise=mean:5', 'merge=off', 'min=100ms'])
    if (ivt === null || 'error' in ivt) throw new Error('no setting')
    expect(ivt.params).toEqual({ ...IVT_PRESETS.attention, eye: 'left', noise: { kind: 'mean', samples: 5 }, merge: null, minFixationUs: 100_000 })
    const ivtLine = classificationLine(ivt)
    expect(ivtLine).toBe('classification = ivt eye=left gap=off noise=mean:5 window=20ms threshold=100 merge=off min=100ms')
    expect(parseClassification(ivtLine.split(' ').slice(2))).toEqual(ivt)

    const i2mc = parseClassification(['i2mc', 'window=250ms', 'filter=off', 'min=60ms'])
    if (i2mc === null || 'error' in i2mc) throw new Error('no setting')
    expect(i2mc.params).toEqual({ ...I2MC_DEFAULTS, windowUs: 250_000, chebyshevOrder: null, minFixationUs: 60_000 })
    const i2mcLine = classificationLine(i2mc)
    expect(i2mcLine.startsWith('classification = i2mc ')).toBe(true)
    expect(parseClassification(i2mcLine.split(' ').slice(2))).toEqual(i2mc)
    expect(parseClassification(classificationLine(I2MC).split(' ').slice(2))).toEqual(I2MC)

    expect(classificationLine(null)).toBe('classification = file')
    expect(parseClassification(['file'])).toBeNull()
    expect(parseClassification(['ivt', 'window=20'])).toEqual({ error: 'window=20: a time such as 20ms' })
    expect(parseClassification(['ivt', 'eye=left', 'preset=fixation'])).toEqual({ error: 'preset= comes first: the values after it replace its own' })
    expect(parseClassification(['nslr'])).toMatchObject({ error: expect.stringContaining('file, ivt or i2mc') })
  })

  it('keeps each method’s line and errors byte for byte, and reads the line back', () => {
    const ivt = CLASSIFIERS.ivt.words
    const ivtParams = { eye: 'strictAverage', gapFillMaxUs: 75_000, noise: { kind: 'median', samples: 5 }, windowUs: 12_500, thresholdDegPerS: 45.5, merge: { maxTimeUs: 70_000, maxAngleDeg: 0.25 }, minFixationUs: null } as const
    const ivtLine = 'ivt eye=strictAverage gap=75ms noise=median:5 window=12.5ms threshold=45.5 merge=70ms:0.25 min=off'
    expect(ivt.line(ivtParams)).toBe(ivtLine)
    expect(ivt.parse(ivtLine.split(' ').slice(1))).toEqual(ivtParams)
    expect(ivt.line(IVT_PRESETS.fixation)).toBe('ivt eye=average gap=off noise=median:3 window=20ms threshold=30 merge=75ms:0.5 min=60ms')
    expect(ivt.parse(['preset=attention'])).toEqual(IVT_PRESETS.attention)
    expect([['eye=both'], ['noise=median'], ['merge=75ms'], ['gap=x'], ['threshold=fast'], ['min=1s'], ['speed=3'], ['preset=fast'], ['noise=median:4']].map(w => ivt.parse(w))).toEqual([
      { error: 'eye=both: the eye is left, right, average, strictAverage' },
      { error: 'noise=median: off, median:<samples> or mean:<samples>' },
      { error: 'merge=75ms: off or <time>:<degrees>, such as 75ms:0.5' },
      { error: 'gap=x: off or a time such as 75ms' },
      { error: 'threshold=fast: degrees per second, such as 30' },
      { error: 'min=1s: off or a time such as 60ms' },
      { error: 'speed=3 is no I-VT value: each is one of preset=, eye=, gap=, noise=, window=, threshold=, merge=, min=' },
      { error: 'preset=fast: a preset is fixation or attention' },
      { error: 'the noise reduction window is an odd number of samples, 3 or more' },
    ])

    const i2mc = CLASSIFIERS.i2mc.words
    const i2mcParams = {
      interpolation: { maxGapUs: 80_000, edgeSamples: 3, maxDisplacement: I2MC_DEFAULTS.interpolation.maxDisplacement },
      windowUs: 150_000,
      stepUs: 10_000,
      downsample: [2, 3],
      chebyshevOrder: null,
      cutoffSd: 1.5,
      edgeMad: null,
      merge: null,
      minFixationUs: 50_000,
    }
    const i2mcLine = 'i2mc interpolate=80ms:3 window=150ms step=10ms downsample=2,3 filter=off cutoff=1.5 edges=off merge=off min=50ms'
    expect(i2mc.line(i2mcParams)).toBe(i2mcLine)
    expect(i2mc.parse(i2mcLine.split(' ').slice(1))).toEqual(i2mcParams)
    expect(i2mc.line(I2MC_DEFAULTS)).toBe('i2mc preset=authors')
    expect(i2mc.parse(['preset=authors'])).toEqual(I2MC_DEFAULTS)
    expect(i2mc.line({ ...I2MC_DEFAULTS, interpolation: null, minFixationUs: null })).toBe(
      'i2mc interpolate=off window=200ms step=20ms downsample=2,5,10 filter=8 cutoff=2 edges=3 merge=40ms:0.7 min=off'
    )
    expect([['interpolate=100ms'], ['downsample=2,x'], ['filter=high'], ['cutoff=x'], ['edges=x'], ['step=1'], ['speed=3'], ['window=10ms', 'preset=authors'], ['downsample=1']].map(w => i2mc.parse(w))).toEqual([
      { error: 'interpolate=100ms: off or <time>:<samples>, such as 100ms:2' },
      { error: 'downsample=2,x: factors separated by commas, such as 2,5,10' },
      { error: 'filter=high: off or a filter order such as 8' },
      { error: 'cutoff=x: standard deviations above the mean weight, such as 2' },
      { error: 'edges=x: off or median absolute deviations, such as 3' },
      { error: 'step=1: a time such as 20ms' },
      { error: 'speed=3 is no I2MC value: each is one of preset=, interpolate=, window=, step=, downsample=, filter=, cutoff=, edges=, merge=, min=' },
      { error: 'preset= comes first: the values after it replace its own' },
      { error: 'down-sampling factors must be whole numbers, 2 or more' },
    ])
  })

  it('offers each preset and, for I2MC, the authors’ values of each slower rate to start from', () => {
    expect(startingValues('ivt', [300, 60]).map(s => s.label)).toEqual(['Fixation preset', 'Attention preset'])
    const i2mc = startingValues('i2mc', [300, 120, 60])
    expect(i2mc.map(s => [s.value, s.label])).toEqual([
      ['authors', "Authors' values"],
      ['rate:120', "Authors' values for 120 Hz"],
      ['rate:60', "Authors' values for 60 Hz"],
    ])
    expect(i2mc[2].params).toEqual(i2mcAuthorsAt(60))
    expect(CLASSIFIERS.ivt.windowSamples(IVT_PRESETS.fixation, 300)).toBe(7)
    expect(CLASSIFIERS.i2mc.windowSamples(I2MC_DEFAULTS, 300)).toBe(60)
  })

  it('sets the study’s classification and leaves the rows to the load; file switches back', async () => {
    const data = await study([{ name: 'P1', samples: true }])
    const applied = applyOperation(data, 'classification = i2mc')
    expect(applied.unmatched).toEqual([])
    expect(applied.normal).toBe(classificationLine(I2MC))
    expect(applied.said).toBe('classified with I2MC')
    expect(applied.data.classification).toEqual(I2MC)
    const { engine } = harness(applied.data)
    await engine.classified()
    expect(fixations(cell(engine, 0))).toHaveLength(2)
    const current = engine.toDataType()
    if (!current) throw new Error('no study')
    // The same rows: nothing changes, and the rows stay.
    const again = applyOperation(current, 'classification = i2mc preset=authors')
    expect(again.data).toBe(current)
    expect(again.said).toBe('from I2MC')
    const back = applyOperation(current, 'classification = file')
    expect(back.said).toBe('from the files')
    expect(back.data.classification).toBeNull()
    expect(back.data.evidence.unitSets.map(s => s.name)).toEqual(['import'])
    expect(applyOperation(data, 'classification = ivt threshold=-3').unmatched[0]).toContain('threshold=-3')
  })
})
