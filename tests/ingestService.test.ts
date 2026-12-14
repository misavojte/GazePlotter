import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createFileList,
  createIngestDeps,
  stubWorkerGlobals,
  type PostedMessage,
} from './helpers/ingestServiceHarness'
import type { ParseSettings } from '$lib/data/ingest/types'

async function loadHarness(
  workerPostMessage: (message: PostedMessage) => void
) {
  vi.resetModules()

  const { workerInstances } = stubWorkerGlobals(workerPostMessage)

  const { IngestService } = await import('$lib/session/ingestService.svelte')
  const { deps, report } = createIngestDeps()

  return {
    service: new IngestService(deps as any),
    deps,
    report,
    workerInstances,
  }
}

describe('IngestService', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('reports worker postMessage dispatch failures during file dispatch', async () => {
    const dispatchError = new Error('file dispatch failed')
    const { service, report, workerInstances } = await loadHarness(message => {
      if (message.type === 'file') {
        throw dispatchError
      }
    })

    const file = {
      name: 'dispatch.csv',
      size: 24,
      stream: vi.fn(() => new ReadableStream()),
      arrayBuffer: vi.fn(),
    }

    const resultPromise = service.loadFiles(createFileList([file]))

    await vi.waitFor(() => {
      expect(report).toHaveBeenCalledTimes(1)
    })

    const result = await resultPromise

    expect(result).toBe(false)
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: 'ingest',
        severity: 'fatal-load',
        userMessage: 'Could not process the file: file dispatch failed',
        cause: dispatchError,
        context: expect.objectContaining({
          fileNames: ['dispatch.csv'],
          fileSizes: [24],
          workerMessageType: 'file',
          stage: 'dispatch-file',
          fileIndex: 0,
          fileName: 'dispatch.csv',
        }),
      })
    )
    // The worker reads the file; the main thread never touches its bytes.
    expect(file.arrayBuffer).not.toHaveBeenCalled()
    expect(file.stream).not.toHaveBeenCalled()
    expect(workerInstances[0]?.terminate).toHaveBeenCalledTimes(1)
    // First test in the file: pays the cold service-module import.
  }, 30000)

  it('applyEmpty resets state to ready and clears the fatal error', async () => {
    const { service, deps } = await loadHarness(() => {})

    service.applyEmpty()

    expect(service.status).toBe('ready')
    expect(service.isLoading).toBe(false)
    expect(service.reads).toEqual([])
    expect(service.input).toBeNull()
    expect(service.reading).toBeNull()
    expect(deps.errorService.clearFatalLoad).toHaveBeenCalledTimes(1)
    expect(deps.engine.loadDataset).toHaveBeenCalledTimes(1)
    expect(deps.grid.reset).toHaveBeenCalledTimes(1)
    expect(deps.resetWorkspaceHistory).toHaveBeenCalledTimes(1)
  })

  it('derived status reflects errorService.fatalLoad regardless of explicitStatus', async () => {
    vi.resetModules()
    stubWorkerGlobals()

    const { IngestService } = await import('$lib/session/ingestService.svelte')
    const { ErrorService } = await import('$lib/errors')

    const toastState = {
      addError: vi.fn(),
      addInfo: vi.fn(),
      addSuccess: vi.fn(),
      copy: vi.fn(),
      details: vi.fn((text: () => string) => ({ label: 'Copy details', onAction: () => void text() })),
    }

    function makeService(errorService: any) {
      return new IngestService({
        engine: { loadDataset: vi.fn(), setMediaBlobs: vi.fn(() => []) },
        errorService,
        grid: { reset: vi.fn(), clearSelection: vi.fn() },
        modalState: { push: vi.fn(), close: vi.fn() },
        toastState,
        resetWorkspaceHistory: vi.fn(),
      } as any)
    }

    // We construct a fresh IngestService per observation point rather than
    // mutating one in place. Cross-instance `$derived` invalidation isn't
    // reliable outside a Svelte component scope, but each fresh derivation
    // reads `errorService.fatalLoad` correctly on its first evaluation, which
    // is what we want to assert: the truth table of the derivation.

    // Case 1: no fatalLoad → status follows explicitStatus.
    const cleanErrors = new ErrorService(toastState)
    const readyService = makeService(cleanErrors)
    readyService.applyEmpty() // explicitStatus = 'ready'
    expect(readyService.status).toBe('ready')

    // Case 2: fatalLoad set on errorService, observed by a fresh service whose
    //         explicitStatus is still the initial 'loading' → 'error' wins.
    const dirtyErrors = new ErrorService(toastState)
    dirtyErrors.report({
      origin: 'plot',
      severity: 'fatal-load',
      userMessage: 'plot stage exploded',
      cause: new Error('boom'),
    })
    const erroredService = makeService(dirtyErrors)
    expect(erroredService.status).toBe('error')

    // Case 3: explicit = 'ready' AND fatalLoad set → 'error' wins (load-bearing
    //         claim). Ordering matters: we must call applyEmpty FIRST (it calls
    //         clearAll → fatalLoad := null), THEN report a fatal-load from
    //         elsewhere, THEN read `status` for the first time so the lazy
    //         derivation captures both inputs in one evaluation.
    const errors3 = new ErrorService(toastState)
    const service3 = makeService(errors3)
    service3.applyEmpty()
    errors3.report({
      origin: 'plot',
      severity: 'fatal-load',
      userMessage: 'plot stage exploded after ingest went ready',
      cause: new Error('boom'),
    })
    expect(service3.status).toBe('error')

    // Case 4: fatalLoad cleared on the same errorService → fresh service sees
    //         explicit again.
    dirtyErrors.clearFatalLoad()
    const recoveredService = makeService(dirtyErrors)
    recoveredService.applyEmpty()
    expect(recoveredService.status).toBe('ready')
  })

  it('clears the grid selection before the worker starts parsing', async () => {
    // Snapshot at the moment the worker first receives anything: an
    // implementation that cleared at commit (in applyParsedData / applyFailure,
    // after the worker replies) would leave the pane, the off-screen arrow and
    // the mobile plot rail on plots the loading screen has already hidden.
    let clearedBeforeWorkerSaw: boolean | null = null
    let harness: Awaited<ReturnType<typeof loadHarness>>

    harness = await loadHarness(message => {
      clearedBeforeWorkerSaw ??=
        harness.deps.grid.clearSelection.mock.calls.length > 0
      if (message.type === 'file') {
        throw new Error('file dispatch failed')
      }
    })

    const file = {
      name: 'selection.csv',
      size: 3,
      stream: vi.fn(() => new ReadableStream()),
      arrayBuffer: vi.fn().mockRejectedValue(new Error('arrayBuffer failed')),
    } as unknown as File

    await harness.service.loadFiles([file])

    expect(clearedBeforeWorkerSaw).toBe(true)
    expect(harness.deps.grid.clearSelection).toHaveBeenCalledTimes(1)
  }, 15000)

  it('a user upload during the host download supersedes it', async () => {
    const { service, report, workerInstances } = await loadHarness(message => {
      if (message.type === 'file') throw new Error('file dispatch failed')
    })
    service.applyEmpty()

    // Ignores its signal and resolves late: the worst case for the race.
    let hostSignal!: AbortSignal
    let resolveHost!: (files: File[]) => void
    const host = service.loadFrom((signal, onProgress) => {
      hostSignal = signal
      onProgress({ loaded: 1, total: 10, waiting: null })
      return new Promise(resolve => (resolveHost = resolve))
    }, 'initial')
    expect(service.isLoading).toBe(true)
    expect(service.download).toEqual({ loaded: 1, total: 10, waiting: null })

    const userFile = {
      name: 'user.csv',
      size: 4,
      stream: vi.fn(() => new ReadableStream()),
      arrayBuffer: vi.fn(),
    } as unknown as File
    await service.loadFiles([userFile])

    expect(hostSignal.aborted).toBe(true)
    expect(service.download).toBeNull()
    resolveHost([{ name: 'demo.gazeplotter', size: 9 } as File])
    await host
    // Only the user's parse ever started; the demo never replaced it.
    expect(workerInstances).toHaveLength(1)
    expect(report).not.toHaveBeenCalledWith(
      expect.objectContaining({ origin: 'bootstrap' })
    )
  }, 15000)

  it('reports a failed host load and retries it with the same loader', async () => {
    const { service, report } = await loadHarness(() => {})
    const loader = vi
      .fn()
      .mockRejectedValueOnce(new Error('The download stopped at 3 MB of 70 MB.'))
      .mockResolvedValueOnce([])

    await service.loadFrom(loader, 'initial')
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: 'bootstrap',
        severity: 'fatal-load',
        userMessage: 'The download stopped at 3 MB of 70 MB.',
      })
    )
    expect(service.download).toBeNull()

    expect(service.canRetry).toBe(true)
    service.retryLoad()
    await vi.waitFor(() => expect(service.status).toBe('ready'))
    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('a failed link over loaded data keeps that data on screen', async () => {
    const { service, report, deps } = await loadHarness(() => {})
    Object.assign(deps.engine, { hasValidData: true })
    const loader = vi.fn().mockRejectedValueOnce(new Error('Could not download study.csv.'))

    await service.loadFrom(loader, 'link')
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'recoverable', userMessage: 'Could not download study.csv.' })
    )
    expect(service.status).toBe('ready')
    expect(service.canRetry).toBe(false)
  })

  it('an example or a link asks before replacing the data, before downloading', async () => {
    const { service, deps } = await loadHarness(() => {})
    const confirmReplace = vi.fn(() => false)
    Object.assign(deps, { confirmReplace })
    const loader = vi.fn(async () => [])

    await service.loadFrom(loader, 'example')
    await service.loadFrom(loader, 'link')
    expect(confirmReplace).toHaveBeenCalledTimes(2)
    expect(loader).not.toHaveBeenCalled()
  })

  it('reports a parse over the total the worker posts: no total before it, then the bytes read of it', async () => {
    const { service, workerInstances } = await loadHarness(() => {})
    const data = {
      name: 'study.tsv',
      size: 10,
      stream: vi.fn(() => new ReadableStream()),
      arrayBuffer: vi.fn(),
    } as unknown as File
    const image = { name: 'map.png', type: 'image/png', size: 90 } as unknown as File

    const result = service.loadFiles([data, image])
    const source = 'study.tsv and 1 more'
    // No total until the worker knows what the formats read: the image is attached, not parsed.
    expect(service.reading).toEqual({ source, loaded: 0, total: null, waiting: null })
    await vi.waitFor(() => expect(workerInstances).toHaveLength(1))
    const worker = workerInstances[0]
    expect(service.reading).toEqual({ source, loaded: 0, total: null, waiting: null })
    worker.onmessage?.({ data: { type: 'progress', processedBytes: 4, totalBytes: 10 } })
    expect(service.reading).toEqual({ source, loaded: 4, total: 10, waiting: null })
    // Never past the total, whatever the parser counts.
    worker.onmessage?.({ data: { type: 'progress', processedBytes: 40, totalBytes: 10 } })
    expect(service.reading?.loaded).toBe(10)

    worker.onmessage?.({ data: { type: 'fail', data: new Error('bad row') } })
    await result
    expect(service.reading).toBeNull()
  }, 15000)

  it('refuses an upload during a parse before asking to replace anything', async () => {
    const { service, deps } = await loadHarness(() => {})
    const confirmReplace = vi.fn(() => true)
    Object.assign(deps, { confirmReplace })
    const file = (name: string) =>
      ({ name, size: 3, stream: vi.fn(() => new ReadableStream()), arrayBuffer: vi.fn() }) as unknown as File

    void service.loadFiles([file('first.csv')])
    confirmReplace.mockClear()

    expect(await service.loadFiles([file('second.csv')])).toBe(false)
    expect(confirmReplace).not.toHaveBeenCalled()
    expect(deps.toastState.addWarning).toHaveBeenCalledWith('Wait until the data has loaded.')
  }, 15000)

  it('a media-only upload never passes through loading, so the plots stay up', async () => {
    const { service, deps } = await loadHarness(() => {})
    service.applyEmpty()
    const image = { name: 'map.png', type: 'image/png', size: 9 } as unknown as File

    const result = service.loadFiles([image])
    expect(service.status).toBe('ready')
    await result
    expect(deps.grid.clearSelection).not.toHaveBeenCalled()
    expect(service.status).toBe('ready')
  }, 15000)

  it('a file that cannot be read over a loaded study is a refusal: the study, its layout and history stay', async () => {
    const { service, deps, report, workerInstances } = await loadHarness(() => {})
    Object.assign(deps.engine, { hasValidData: true })
    const file = { name: 'notes.docx', size: 5, stream: vi.fn(), arrayBuffer: vi.fn() } as unknown as File

    const result = service.loadFiles([file])
    await vi.waitFor(() => expect(workerInstances).toHaveLength(1))
    workerInstances[0].onmessage?.({ data: { type: 'fail', data: new Error('Unknown file type') } })

    expect(await result).toBe(false)
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'recoverable', userMessage: 'Could not process the file: Unknown file type' })
    )
    expect(service.status).toBe('ready')
    expect(service.reads).toEqual([])
    expect(deps.engine.loadDataset).not.toHaveBeenCalled()
    expect(deps.grid.reset).not.toHaveBeenCalled()
    expect(deps.resetWorkspaceHistory).not.toHaveBeenCalled()
  }, 15000)

  it('a file that cannot be read with nothing loaded shows the error screen', async () => {
    const { service, deps, report, workerInstances } = await loadHarness(() => {})
    const file = { name: 'notes.docx', size: 5, stream: vi.fn(), arrayBuffer: vi.fn() } as unknown as File

    const result = service.loadFiles([file])
    await vi.waitFor(() => expect(workerInstances).toHaveLength(1))
    workerInstances[0].onmessage?.({ data: { type: 'fail', data: new Error('Unknown file type') } })

    expect(await result).toBe(false)
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ severity: 'fatal-load' }))
    expect(service.reads).toEqual([
      expect.objectContaining({ status: 'failure', fileNames: ['notes.docx'], userMessage: 'Could not process the file: Unknown file type' }),
    ])
    expect(deps.engine.loadDataset).toHaveBeenCalledTimes(1)
  }, 15000)

  it('loadFiles accepts a plain File[] (not just FileList)', async () => {
    const { service, report, workerInstances } = await loadHarness(message => {
      if (message.type === 'file') {
        throw new Error('file dispatch failed')
      }
    })

    const file = {
      name: 'plain-array.csv',
      size: 7,
      stream: vi.fn(() => new ReadableStream()),
      arrayBuffer: vi.fn().mockRejectedValue(new Error('arrayBuffer failed')),
    } as unknown as File

    const result = await service.loadFiles([file])

    expect(result).toBe(false)
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.objectContaining({
          fileNames: ['plain-array.csv'],
          fileSizes: [7],
        }),
      })
    )
    expect(workerInstances[0]?.terminate).toHaveBeenCalledTimes(1)
  }, 15000)

  it('recordings added to a study are a read of their own after its record, and long notes are one short toast', async () => {
    const { service, deps, workerInstances } = await loadHarness(() => {})
    const { toWire } = await import('$lib/data/ingest/kernel/wire')
    const { makeDataType } = await import('./helpers/dataTypeFixtures')
    const fileOf = (name: string, size: number) =>
      ({ name, size, stream: vi.fn(() => new ReadableStream()), arrayBuffer: vi.fn() }) as unknown as File
    const result = service.loadFiles([fileOf('study.gazeplotter', 50), fileOf('p2.tsv', 30)])
    await vi.waitFor(() => expect(workerInstances).toHaveLength(1))
    const settings: ParseSettings = { rowDelimiter: '\n', columnDelimiter: '\t', encoding: 'utf-8', type: 'tobii', userInputSetting: '', headerRowId: 0 }
    const kept = {
      status: 'success' as const, fileNames: ['old.tsv'], fileSizes: [20], parseSettings: settings, parseDuration: 1,
      parseDate: '2026-01-01 00:00:00', warnings: ['Read as Tobii'], gazePlotterVersion: '1.11.0', clientUserAgent: 'vitest',
    }
    const notes = ['Counts changed: 3 fixations off the picture or video now count as Outside the stimulus, no longer No AOI: S1 (3)', 'Look only: A has one colour now, #ff0000, no longer also #0000ff.']
    workerInstances[0].onmessage?.({
      data: {
        type: 'done',
        result: toWire({
          kind: 'workspace',
          version: 7,
          data: makeDataType([[[[0, 100, 0, 0]]]]),
          reads: [kept],
          warnings: notes,
          appended: { files: [{ name: 'p2.tsv', bytes: 30 }], settings, formats: ['tobii'], bytesRead: 30, participants: 1, report: ['Joined p02 into P02'] },
        }),
      },
    })
    expect(await result).toBe(true)
    // The study's record stays as it was; the added recordings have their own, with their notes.
    expect(service.reads).toEqual([
      kept,
      expect.objectContaining({
        status: 'success',
        fileNames: ['p2.tsv'],
        fileSizes: [30],
        parseSettings: settings,
        parseDuration: expect.any(Number),
        warnings: ['Joined p02 into P02'],
        clientUserAgent: 'vitest',
      }),
    ])
    // The bytes read are the added read's own, measured as the command line measures them.
    expect(service.reads[1]).toMatchObject({ bytesRead: 30 })
    // Import names the workspace alone as opened: the recordings are the read after its record.
    expect(service.input).toMatchObject({ fileNames: ['study.gazeplotter'], fileSizes: [50] })
    expect(deps.toastState.addSuccess).toHaveBeenCalledWith('Opened study.gazeplotter, added 1 participant')
    expect(deps.toastState.addWarning).toHaveBeenCalledTimes(1)
    expect(deps.toastState.addWarning).toHaveBeenCalledWith('2 notes on this file', expect.objectContaining({ label: 'Copy details' }))
  }, 15000)
})
