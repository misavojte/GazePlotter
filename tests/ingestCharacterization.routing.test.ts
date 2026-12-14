import { writeAoiFile } from '$lib/data/aois/aoiFile'
import { AoiTable } from '$lib/data/aois/table'
import { MediaTable } from '$lib/data/media/table'
/**
 * CHARACTERIZATION TESTS — IngestService file routing.
 *
 * Phase 0 of the ingest v2 refactor. Pins how the main-thread service
 * decides WHERE each uploaded file goes:
 *   - .xml / event-CSV files are separated from eye-tracking files,
 *   - everything else (workspace JSON included, since Phase 4) is dispatched
 *     to the worker; the first-file-wins JSON rule became the explicit
 *     workspace-precedence policy inside IngestJob (pinned at the worker
 *     protocol level in ingestCharacterization.protocol.test.ts),
 *   - event-only CSV uploads build a standalone event-only dataset on the
 *     main thread (never via the worker); event-only XML/JSON uploads fail
 *     fast, since those map onto existing stimuli via the mapping modal,
 *   - a worker 'done' IngestResult envelope becomes a version-4 ParsedData
 *     envelope.
 *
 * User-facing outcomes (toasts, error envelopes, metadata) are unchanged
 * from the Phase 0 pins.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { IngestService } from '$lib/session/ingestService.svelte'
import { buildImportRecord } from '$lib/modals/import/import/importRecord'
import {
  createFileList,
  createIngestDeps,
  stubWorkerGlobals,
} from './helpers/ingestServiceHarness'
import { PartTable } from '$lib/data/parts/table'
import { LIBRARY_KEYS, writeLibraryOf } from '$lib/data/libraries'
import { keysOf } from '$lib/data/capabilities'

/** The four libraries, empty, in their file form, with no events and no interval recipes (as the worker posts them). */
const emptyLibraries = () => {
  const files = Object.fromEntries(LIBRARY_KEYS.map(key => [key, writeLibraryOf(key, PartTable.empty()).file]))
  return { ...files, channels: { ...files.channels, recipes: [] }, events: { entries: [] } }
}

/** Minimal File stand-in covering every member the service touches. */
function fakeFile(name: string, content: string) {
  const bytes = new TextEncoder().encode(content)
  return {
    name,
    size: bytes.byteLength,
    text: vi.fn(async () => content),
    slice: (start: number, end: number) => ({
      text: async () => content.slice(start, end),
    }),
    stream: vi.fn(
      () =>
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes)
            controller.close()
          },
        })
    ),
    arrayBuffer: vi.fn(async () => bytes.buffer),
  }
}

class FakeFileReader {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  result: string | null = null
  readAsText(file: { text(): Promise<string> }) {
    void file.text().then(
      t => {
        this.result = t
        this.onload?.()
      },
      () => this.onerror?.()
    )
  }
}

function loadHarness() {
  const { posted, workerInstances } = stubWorkerGlobals()
  vi.stubGlobal('FileReader', FakeFileReader as unknown as typeof FileReader)

  const { deps, report } = createIngestDeps()

  return {
    service: new IngestService(deps as never),
    deps,
    report,
    posted,
    workerInstances,
  }
}

const gazeCsv = `Time,Participant,Stimulus,AOI
0,P1,Map_A,Region_1
1,P1,Map_A,Region_1`

/** A BeGaze AOI file: what makes an .xml an AOI file is its content. */
const begazeAoiXml = `<?xml version="1.0"?>
<ArrayOfDynamicAOI><DynamicAOI><Name>Menu</Name><Type>Rectangle</Type><KeyFrames></KeyFrames></DynamicAOI></ArrayOfDynamicAOI>`

const eventCsv = `stimulus,participant,eventName,start,duration
Stim1,P1,Blink,100,50
Stim1,P2,Blink,200,0`

describe('IngestService routing', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('separates AOI files: only eye-tracking files reach the worker', async () => {
    const { service, posted } = loadHarness()
    const csv = fakeFile('data.csv', gazeCsv)
    const xml = fakeFile('P1 (AOIs).xml', begazeAoiXml)

    void service.loadFiles(createFileList([csv, xml]))

    await vi.waitFor(() => {
      expect(posted.some(m => m.type === 'file-names')).toBe(true)
    })
    const fileNames = posted.find(m => m.type === 'file-names')
    expect(fileNames?.data).toEqual(['data.csv'])
  })

  it('first-file-wins: a leading .json upload streams to the worker; a worker fail surfaces as the pinned error', async () => {
    // Phase 4 moved workspace JSON parsing into the worker: the service now
    // streams EVERY file (json included) and the first-file-wins rule lives
    // in IngestJob as the explicit workspace-precedence policy (pinned at
    // the worker protocol level). What the service still owns — and what
    // this test pins — is dispatch (all files reach the worker) and the
    // unchanged user-facing failure envelope.
    const { service, report, posted, workerInstances } = loadHarness()
    const json = fakeFile('workspace.json', '{}')
    const csv = fakeFile('data.csv', gazeCsv)

    const resultPromise = service.loadFiles(createFileList([json, csv]))

    await vi.waitFor(() => {
      expect(posted.filter(m => m.type === 'file').length).toBe(2)
    })
    const fileNames = posted.find(m => m.type === 'file-names')
    expect(fileNames?.data).toEqual(['workspace.json', 'data.csv'])

    // The real worker rejects '{}' (not a valid workspace); simulate it.
    workerInstances[0].onmessage?.({
      data: { type: 'fail', data: new Error('Invalid workspace file') },
    })

    await expect(resultPromise).resolves.toBe(false)
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        userMessage: expect.stringMatching(/^Could not process the file: /),
      })
    )
    expect(service.status).toBe('error')
  })

  it('an AOI file alone, with no data loaded, asks for gaze data first and never reaches the worker', async () => {
    const { service, deps, posted } = loadHarness()
    const xml = fakeFile('P1 (AOIs).xml', begazeAoiXml)

    const result = await service.loadFiles(createFileList([xml]))

    expect(result).toBe(false)
    expect(posted).toEqual([])
    expect(deps.toastState.addWarning).toHaveBeenCalledWith('Load gaze data first.')
  })

  it('event-only CSV upload builds a standalone event-only dataset on the main thread', async () => {
    const { service, deps, posted } = loadHarness()
    const csv = fakeFile('events.csv', eventCsv)

    const result = await service.loadFiles(createFileList([csv]))

    expect(result).toBe(true)
    expect(posted).toEqual([]) // never went near the worker
    expect(deps.engine.loadDataset).toHaveBeenCalledTimes(1)
    const data = deps.engine.loadDataset.mock.calls[0][0]
    // No eye movements, so gaze analysis is not offered; every recording has events.
    expect(keysOf(deps.engine.studyBits)).toEqual(['events'])
    expect(data.evidence.recordings.map((r: { participant: number }) => r.participant)).toEqual([0, 1])
    expect(data.stimuli.partName).toEqual(['Stim1'])
    expect(data.participants.partName).toEqual(['P1', 'P2'])
    expect(data.channels.partName).toEqual(['Blink'])
    // Starter metric library seeded on the main thread, like handleDone.
    expect(data.metricInstances.length).toBeGreaterThan(0)
    // The default grid is the one plot event-only data can feed.
    expect(deps.grid.reset).toHaveBeenCalledWith([
      expect.objectContaining({ type: 'eventComparison' }),
    ])
    // The counts are the first check that every participant arrived.
    expect(deps.toastState.addSuccess).toHaveBeenCalledWith(
      expect.stringMatching(/: 2 participants, 1 stimulus$/)
    )
    expect(service.status).toBe('ready')
  })

  it("a worker 'done' message becomes a version-4 success envelope", async () => {
    const { service, deps, posted, workerInstances } = loadHarness()
    const csv = fakeFile('data.csv', gazeCsv)

    const resultPromise = service.loadFiles(createFileList([csv]))

    await vi.waitFor(() => {
      expect(posted.some(m => m.type === 'file')).toBe(true)
    })

    // The worker posts the AOI table in its file form.
    const sentinelData = {
      sentinel: true,
      ...emptyLibraries(),
      aois: writeAoiFile(AoiTable.empty(), medium => medium), media: MediaTable.empty(),
    }
    const classified = {
      type: 'csv',
      rowDelimiter: '\n',
      columnDelimiter: ',',
      encoding: 'utf-8',
      userInputSetting: '',
      headerRowId: 0,
    }
    workerInstances[0].onmessage?.({
      data: {
        type: 'done',
        result: { kind: 'dataset', data: sentinelData, settings: classified, screens: [], files: [{ name: 'data.csv', bytes: csv.size }], bytesRead: csv.size },
      },
    })

    await expect(resultPromise).resolves.toBe(true)
    expect(service.status).toBe('ready')
    expect(deps.engine.loadDataset).toHaveBeenCalledWith(expect.objectContaining({ sentinel: true, aois: expect.any(AoiTable) }))
    // What was read and the first sanity check; no size, no duration.
    expect(deps.toastState.addSuccess).toHaveBeenCalledWith('Read data.csv: 0 participants, 0 stimuli')
    expect(service.reads).toEqual([
      expect.objectContaining({
        status: 'success',
        fileNames: ['data.csv'],
        fileSizes: [csv.size],
        bytesRead: csv.size,
        parseSettings: classified,
        gazePlotterVersion: expect.any(String),
        clientUserAgent: 'vitest',
      }),
    ])
    // Grid resets to the default layout (not empty).
    const gridArg = deps.grid.reset.mock.calls.at(-1)?.[0]
    expect(Array.isArray(gridArg)).toBe(true)
    expect(gridArg.length).toBeGreaterThan(0)
    expect(workerInstances[0].terminate).toHaveBeenCalledTimes(1)
    // The current data is the record's own files and time: Import shows the read, never a workspace beside it.
    expect(buildImportRecord(service.input, service.reads, [], []).opened).toBeNull()
  })

  it('names a folder once, by its name, and several entries by their count', async () => {
    const { service, deps, posted, workerInstances } = loadHarness()
    const done = (files: { name: string; bytes: number }[]) => ({
      data: {
        type: 'done',
        result: {
          kind: 'dataset',
          data: { ...emptyLibraries(), aois: writeAoiFile(AoiTable.empty(), medium => medium), media: MediaTable.empty() },
          settings: { type: 'begaze-folder', rowDelimiter: '\n', columnDelimiter: '\t', encoding: 'utf-8', userInputSetting: '', headerRowId: 0 },
          screens: [],
          files,
          bytesRead: files.reduce((n, f) => n + f.bytes, 0),
        },
      },
    })
    const folder = service.loadFiles(createFileList([fakeFile('data.csv', gazeCsv)]))
    await vi.waitFor(() => expect(posted.some(m => m.type === 'file')).toBe(true))
    workerInstances[0].onmessage?.(done([{ name: 'BEGAZE/experiment.sql', bytes: 3 }, { name: 'BEGAZE/Events/P01', bytes: 4 }]))
    await folder
    expect(deps.toastState.addSuccess).toHaveBeenLastCalledWith('Read BEGAZE: 0 participants, 0 stimuli')
    expect(buildImportRecord(service.input, service.reads, [], []).opened).toBeNull()

    const several = service.loadFiles(createFileList([fakeFile('data.csv', gazeCsv)]))
    await vi.waitFor(() => expect(workerInstances).toHaveLength(2))
    await vi.waitFor(() => expect(posted.filter(m => m.type === 'file')).toHaveLength(2))
    workerInstances[1].onmessage?.(done([{ name: 'BEGAZE/experiment.sql', bytes: 3 }, { name: 'a.csv', bytes: 1 }, { name: 'b.csv', bytes: 1 }]))
    await several
    expect(deps.toastState.addSuccess).toHaveBeenLastCalledWith('Read 3 files: 0 participants, 0 stimuli')
  })

  it('a quiet host load ends without a success toast; a user upload keeps it', async () => {
    const { service, deps, posted, workerInstances } = loadHarness()
    Object.assign(deps, { quietInitialLoad: true })
    const finish = (worker: (typeof workerInstances)[number]) =>
      worker.onmessage?.({
        data: {
          type: 'done',
          result: {
            kind: 'dataset',
            data: { ...emptyLibraries(), aois: writeAoiFile(AoiTable.empty(), medium => medium), media: MediaTable.empty() },
            settings: { type: 'csv', rowDelimiter: '\n', columnDelimiter: ',', encoding: 'utf-8', userInputSetting: '', headerRowId: 0 },
            screens: [],
            files: [{ name: 'data.csv', bytes: 1 }],
            bytesRead: 1,
          },
        },
      })

    const host = service.loadFrom(async () => [fakeFile('data.csv', gazeCsv) as unknown as File], 'initial')
    await vi.waitFor(() => expect(posted.some(m => m.type === 'file')).toBe(true))
    finish(workerInstances[0])
    await host
    expect(service.status).toBe('ready')
    expect(deps.toastState.addSuccess).not.toHaveBeenCalled()

    const upload = service.loadFiles(createFileList([fakeFile('own.csv', gazeCsv)]))
    await vi.waitFor(() => expect(workerInstances).toHaveLength(2))
    await vi.waitFor(() => expect(posted.filter(m => m.type === 'file')).toHaveLength(2))
    finish(workerInstances[1])
    await upload
    expect(deps.toastState.addSuccess).toHaveBeenCalledTimes(1)
  })
})
