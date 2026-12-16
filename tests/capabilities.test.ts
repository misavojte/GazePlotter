/**
 * Capabilities: one bit per fact of the data, derived and never saved. Pins
 * the mask algebra, the document of a mixed study (design section 6 at small
 * scale), the coverage of an event import, the implications between keys,
 * that a save writes no capabilities and an older file opens with the same
 * bits, the plot masks, the metric filter against the rule it replaced, and
 * the words every surface reads.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  bitOf,
  CAPABILITIES,
  capability,
  keysOf,
  lacking,
  maskOf,
  meets,
  needsWords,
} from '$lib/data/capabilities'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { EventStore } from '$lib/data/events/store'
import { SampleBuffers } from '$lib/data/evidence/samples'
import type { SampleRecord } from '$lib/data/evidence/types'
import { remedyOf } from '$lib/data/ingest/formats/registry'
import { ingest } from '$lib/data/ingest/ingest'
import { buildDataTypeFromCsvEvents } from '$lib/data/ingest/formats/csvEvent'
import type { DataType } from '$lib/data/types'
import { datasetCanFeed, metricIsCreatableInContract, query } from '$lib/metrics'
import { createDefaultMetricInstances } from '$lib/metrics/instances'
import { getRecipe, listMetrics } from '$lib/metrics/core/defineMetric'
import { METRIC_EXPORT_CONTRACT_LONG, METRIC_EXPORT_CONTRACT_WIDE } from '$lib/data/export/mappers/metrics'
import { plotRegistry } from '$lib/plots/registry'
import { wholeRecording } from '$lib/data/engine/timeRange'
import { writeBlobZip } from '$lib/data/zip/blobZip'
import { makeDataType } from './helpers/dataTypeFixtures'
import { evidenceOf } from './helpers/evidenceFixtures'
import { channelsOfRows, tableOfNames } from './helpers/libraryTables'
import { mediaTable } from './helpers/media'
import { editedWorkspaceFile, savedWorkspaceJson, workspaceFile } from './helpers/workspaceFile'

const DISPLAY = { corners: [0, 0, 0, 510, 0, 0, 0, 290, 0], widthPx: 1920, heightPx: 1080 }

/** Ten samples of both eyes at 300 Hz; with eye origins and a display plane, or neither. */
function samples(recording: number, geometry: boolean): Promise<SampleRecord> {
  const buffers = new SampleBuffers()
  buffers.begin(10, 'both', geometry, false)
  for (let i = 0; i < 10; i++) {
    buffers.timeUs[i] = i * 3333
    buffers.lx[i] = buffers.rx[i] = 100 + i
    buffers.ly[i] = buffers.ry[i] = 200 + i
    if (geometry) {
      buffers.lox[i] = -30
      buffers.rox[i] = 30
      buffers.loy[i] = buffers.roy[i] = 0
      buffers.loz[i] = buffers.roz[i] = 600
    }
  }
  return buffers.pack(300, geometry ? DISPLAY : null).then(packed => ({ recording, importRecord: null, ...packed }))
}

const STIMULI = ['Instructions', 'Shelf A', 'Shelf B']
/** P: Pro Lab project with samples (P03 without the screen's position), T01: a Tobii export with samples, B: BeGaze fixations only. */
const PARTICIPANTS = ['P01', 'P02', 'P03', 'T01', 'B01', 'B02']
const WITH_SAMPLES = new Set([0, 1, 2, 3])
const WITH_GEOMETRY = new Set([0, 1, 3])

/**
 * The mixed study: one fixation on the picture in every trial, P01 not
 * recorded on Shelf B, a picture on both shelves and none on Instructions,
 * one event import that read P01 to T01 and holds one click of P01.
 */
async function mixedStudy(): Promise<DataType> {
  const segments = STIMULI.map((_, s) => PARTICIPANTS.map((_, p) => (s === 2 && p === 0 ? [] : [[0, 100, 0]])))
  const points = STIMULI.map((_, s) => PARTICIPANTS.map((_, p) => (s === 2 && p === 0 ? [] : [[50, 50]])))
  const built = evidenceOf(segments, points)
  const recordings = built.recordings.map(r => ({ ...r, name: `${PARTICIPANTS[r.participant]} ${STIMULI[r.sections[0].stimulus]}` }))
  const records = await Promise.all(recordings.filter(r => WITH_SAMPLES.has(r.participant)).map(r => samples(r.id, WITH_GEOMETRY.has(r.participant))))
  const { channels, events } = channelsOfRows([[['Click']], [], []], [[[[10, 0], [], [], [], [], []]], [], []])
  const covers = Uint32Array.of(0, 1, 2, 3)
  return makeDataType(segments, {
    stimuli: tableOfNames(STIMULI),
    participants: tableOfNames(PARTICIPANTS),
    evidence: { ...built, recordings, samples: records },
    channels,
    events: new EventStore(events.entries.map(e => ({ ...e, covers }))),
    media: mediaTable([
      { stimulus: 1, width: 1000, height: 1000 },
      { stimulus: 2, width: 1000, height: 1000 },
    ]),
  })
}

function engineOf(data: DataType): DataEngine {
  const engine = new DataEngine()
  engine.loadDataset(data)
  return engine
}

/** Every trial's bits, [stimulus][participant]. */
function trialBits(engine: DataEngine): number[][] {
  const meta = engine.metadata
  if (!meta) throw new Error('no dataset')
  return Array.from(meta.stimuli.order, s => Array.from(meta.participants.order, p => engine.bitsOf(s, p)))
}

/** The implications every derivation keeps: positions are of eye movements, angles of samples. */
function implicationsHold(engine: DataEngine): void {
  for (const bits of trialBits(engine).flat()) {
    if (meets(bits, bitOf('gazePositions'))) expect(meets(bits, bitOf('eyeMovements'))).toBe(true)
    if (meets(bits, bitOf('visualAngle'))) expect(meets(bits, bitOf('gazeSamples'))).toBe(true)
  }
}

const SAMPLES_REMEDY = 'Import the recordings again from a Tobii Pro Lab project, or Tobii Pro Lab exports with the gaze point of each eye.'
const ANGLE_REMEDY =
  "Type the screen's size in pixels and millimetres and the viewing distance on the Screen page of Stimuli. Or import the recordings again from a Tobii Pro Lab project, or Tobii Pro Lab exports with each eye's position and gaze point in millimetres, and the recording resolution."

describe('masks', () => {
  it('a key is one bit in registry order; a requirement is the OR of its keys', () => {
    expect(CAPABILITIES.map(c => bitOf(c.key))).toEqual([1, 2, 4, 8, 16, 32])
    expect(maskOf([])).toBe(0)
    expect(maskOf(['eyeMovements', 'gazePositions'])).toBe(3)
    expect(keysOf(maskOf(['stimulusSize', 'events']))).toEqual(['events', 'stimulusSize'])
  })

  it('meets every bit of the mask; lacking names the first missing key in registry order', () => {
    const mask = maskOf(['eyeMovements', 'gazePositions', 'stimulusSize'])
    expect(meets(maskOf(['eyeMovements', 'gazePositions', 'stimulusSize', 'events']), mask)).toBe(true)
    expect(meets(maskOf(['eyeMovements', 'stimulusSize']), mask)).toBe(false)
    expect(meets(0, 0)).toBe(true)
    expect(lacking(maskOf(['eyeMovements']), mask)?.key).toBe('gazePositions')
    expect(lacking(0, mask)?.key).toBe('eyeMovements')
    expect(lacking(maskOf(['eyeMovements', 'gazePositions']), mask)?.key).toBe('stimulusSize')
    expect(lacking(mask, mask)).toBeNull()
  })
})

describe('the words', () => {
  it('one phrase per key, for menus and for what a unit lacks', () => {
    expect(CAPABILITIES.map(c => `${needsWords(c)} | no ${c.what}`)).toMatchInlineSnapshot(`
      [
        "Needs eye movements | no eye movements",
        "Needs gaze positions | no gaze positions",
        "Needs events | no events",
        "Needs gaze samples | no gaze samples",
        "Needs visual angle | no visual angle",
        "Needs known stimulus size | no known stimulus size",
      ]
    `)
  })

  it('a remedy is the written one, else generated from the formats that bring the key', () => {
    expect(CAPABILITIES.map(c => [c.key, remedyOf(c)])).toEqual([
      ['eyeMovements', { text: 'Classify eye movements on the Classification page.', needs: 'gazeSamples' }],
      ['gazePositions', null],
      ['events', { text: 'Import the event files in Prepare, Events.' }],
      ['gazeSamples', { text: SAMPLES_REMEDY }],
      ['visualAngle', { text: ANGLE_REMEDY, needs: 'gazeSamples' }],
      ['stimulusSize', { text: 'Set the picture or video in Prepare, Media.' }],
    ])
  })
})

describe('the document of a mixed study', () => {
  it('counts who has each key, names who lacks it, and gives the way to get it when that can work', async () => {
    const engine = engineOf(await mixedStudy())
    const doc = engine.capabilities
    expect(doc.of).toEqual({ participants: 6, stimuli: 3, recordings: 17, trials: 17, notRecorded: 1, withoutFixation: 0 })
    const names = (participants: string[]) =>
      STIMULI.flatMap(s => participants.filter(p => !(s === 'Shelf B' && p === 'P01')).map(p => `${p} ${s}`))
    const meaning = (key: Parameters<typeof capability>[0]) => capability(key).meaning
    expect(doc.keys).toEqual([
      { key: 'eyeMovements', scope: 'recording', meaning: meaning('eyeMovements'), remedy: null, trials: 17, recordings: 17 },
      { key: 'gazePositions', scope: 'recording', meaning: meaning('gazePositions'), remedy: null, trials: 17, recordings: 17 },
      { key: 'events', scope: 'recording', meaning: meaning('events'), remedy: 'Import the event files in Prepare, Events.', trials: 11, recordings: 11, lacking: names(['B01', 'B02']) },
      { key: 'gazeSamples', scope: 'recording', meaning: meaning('gazeSamples'), remedy: SAMPLES_REMEDY, trials: 11, recordings: 11, lacking: names(['B01', 'B02']) },
      { key: 'visualAngle', scope: 'recording', meaning: meaning('visualAngle'), remedy: ANGLE_REMEDY, trials: 8, recordings: 8, lacking: names(['P03', 'B01', 'B02']) },
      { key: 'stimulusSize', scope: 'trial', meaning: meaning('stimulusSize'), remedy: 'Set the picture or video in Prepare, Media.', trials: 11, recordings: 11, lacking: ['Instructions'] },
    ])
    implicationsHold(engine)
  })

  it('counts and capable agree with the document; studyBits is the OR over trials', async () => {
    const engine = engineOf(await mixedStudy())
    expect(engine.count(maskOf(['visualAngle', 'stimulusSize']))).toEqual({ trials: 5, recordings: 5 })
    expect(engine.count(maskOf(['events']), 0)).toEqual({ trials: 4, recordings: 4 })
    expect(engine.capable(maskOf(['events', 'gazeSamples']))).toBe(true)
    expect(keysOf(engine.studyBits)).toEqual(CAPABILITIES.map(c => c.key))
    expect(engine.bitsOf(2, 0)).toBe(0)
    expect(keysOf(engine.bitsOf(0, 4))).toEqual(['eyeMovements', 'gazePositions'])
  })

  it('a participant the event import read without an occurrence has events, and counts 0', async () => {
    const engine = engineOf(await mixedStudy())
    expect(meets(engine.bitsOf(0, 1), bitOf('events'))).toBe(true)
    expect(meets(engine.bitsOf(0, 4), bitOf('events'))).toBe(false)
    const count = (participantId: number) => {
      const r = query({ id: 'c', baseId: 'eventCount', params: {}, label: '', projection: { kind: 'identity-event-vector' } }, { engine, stimulusId: 0, participantId, spans: wholeRecording() })
      if (r.shape !== 'event-vector') throw new Error(r.shape)
      return r.values
    }
    expect(count(0)).toEqual([1])
    expect(count(1)).toEqual([0])
  })

  it('the remedy of eye movements shows only when the study has gaze samples to classify', () => {
    const events = buildDataTypeFromCsvEvents([{ stimulus: 'S', participant: 'P', channel: 'Click', start: 10, duration: 0 }]).data
    const engine = engineOf(events)
    const eye = engine.capabilities.keys.find(k => k.key === 'eyeMovements')
    expect(eye).toMatchObject({ trials: 0, lacking: [expect.any(String)], remedy: null })
    expect(keysOf(engine.studyBits)).toEqual(['events'])
    implicationsHold(engine)
  })
})

describe('never saved', () => {
  it('a saved workspace holds no capabilities, and opens with the same bits', async () => {
    const data = await mixedStudy()
    const before = trialBits(engineOf(data))
    const json = await savedWorkspaceJson(data)
    expect(JSON.stringify(json)).not.toContain('capabilit')
    const { engine } = await ingest([await workspaceFile(data)])
    expect(trialBits(engine)).toEqual(before)
    implicationsHold(engine)
  })

  it('a file that saved capabilities opens with the bits of its data, the saved ones ignored', async () => {
    const data = await mixedStudy()
    const before = trialBits(engineOf(data))
    const file = await editedWorkspaceFile(data, ({ workspace }) => {
      Object.assign(workspace.data, { capabilities: { segmented: false, spatial: false, event: false } })
    })
    const { engine } = await ingest([file])
    expect(trialBits(engine)).toEqual(before)
  })

  it('a version 6 workspace opens with the bits of its data', async () => {
    const workspace = {
      version: 6,
      data: {
        stimuli: { data: [['S1', 'S1']], orderVector: [0] },
        participants: { data: [['P1', 'P1']], orderVector: [0] },
        participantsSelections: [],
        categories: { data: [['Fixation', 'Fixation', '#000000']], orderVector: [0] },
        noAoiTreatment: { color: '#cbd5e1', displayedName: 'No AOI' },
        isOrdinalOnly: false,
        metricInstances: [],
        aois: { data: [[['A', 'A', '#ff0000']]], orderVector: [[0]] },
        stimuliMedia: { 0: { kind: 'image', mimeType: 'image/png', fileName: 'p.png', naturalWidth: 100, naturalHeight: 100 } },
        segments: [[[[0, 100, 0, 0]]]],
        spatialData: [[[[10, 10]]]],
        capabilities: { segmented: true, spatial: false, event: true },
      },
      gridItems: [],
      fileMetadata: null,
    }
    const { blob } = await writeBlobZip([{ name: 'workspace.json', content: JSON.stringify(workspace), compress: true }])
    const { engine } = await ingest([new File([blob], 'old.gazeplotter')])
    expect(keysOf(engine.bitsOf(0, 0))).toEqual(['eyeMovements', 'gazePositions', 'stimulusSize'])
    implicationsHold(engine)
  })
})

describe('consumers compile their requirement once', () => {
  it('every plot has its mask, from keys of the registry', () => {
    const table = Object.entries(plotRegistry).map(([type, def]) => {
      expect(def.requiresMask).toBe(maskOf(def.requires ?? []))
      return `${type}: ${(def.requires ?? []).join(', ')}`
    })
    expect(table).toMatchInlineSnapshot(`
      [
        "fixationHeatmap: eyeMovements, gazePositions",
        "scanpath: eyeMovements, gazePositions",
        "scarf: eyeMovements",
        "transitionMatrix: eyeMovements",
        "recurrencePlot: eyeMovements",
        "scanpathSimilarity: eyeMovements",
        "aoiComparison: eyeMovements",
        "aoiStreamPlot: eyeMovements",
        "eyeMovementComparison: eyeMovements",
        "eventComparison: events",
        "stimulusComparison: eyeMovements",
        "evolvingMetrics: eyeMovements",
        "metricMatrix: eyeMovements",
        "metricCorrelation: eyeMovements",
      ]
    `)
  })

  it('the metric filter gives what the rule it replaced gave, on every study the old flags could describe', () => {
    const instances = createDefaultMetricInstances()
    const metrics = listMetrics()
    for (const segmented of [false, true])
      for (const spatial of segmented ? [false, true] : [false])
        for (const event of [false, true]) {
          const old = { segmented, spatial, event }
          const bits = (segmented ? bitOf('eyeMovements') : 0) | (spatial ? bitOf('gazePositions') : 0) | (event ? bitOf('events') : 0)
          const rule = (m: { rawShape: string; needsCoordinates?: boolean }) => old[m.rawShape === 'event-vector' ? 'event' : m.needsCoordinates ? 'spatial' : 'segmented']
          for (const inst of instances) {
            const recipe = getRecipe(inst.baseId)
            expect(datasetCanFeed(inst, bits)).toBe(!!recipe && rule(recipe))
          }
          for (const contract of [METRIC_EXPORT_CONTRACT_LONG, METRIC_EXPORT_CONTRACT_WIDE])
            for (const m of metrics) {
              const ignoringData = metricIsCreatableInContract(m, contract, -1)
              expect(metricIsCreatableInContract(m, contract, bits)).toBe(ignoringData && rule(m.meta))
            }
        }
  })
})

describe('the docs table', () => {
  it('Classifying eye movements gives each capability in the registry words', () => {
    const page = readFileSync(join(__dirname, '../docs/workspace/classification.md'), 'utf8')
    for (const c of CAPABILITIES.filter(c => ['eyeMovements', 'gazeSamples', 'visualAngle'].includes(c.key)))
      expect(page).toContain(`| ${c.what.charAt(0).toUpperCase()}${c.what.slice(1)} | ${c.meaning} | ${remedyOf(c)?.text} |`)
  })
})
