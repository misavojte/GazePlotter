import { vi, type Mock } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'

// ---- IngestService harness (main-thread side) ----

export type PostedMessage = { type: string; data?: unknown }

export function createFileList(files: unknown[]): FileList {
  return Object.assign(files, {
    item: (index: number) => files[index] ?? null,
  }) as unknown as FileList
}

/** Stubs Worker + navigator + self; logs every postMessage and registers
    instances. `self` is needed because modules compile for the CLIENT (see
    tests/env/nodeClient.js): Vite rewrites `new Worker(new URL(..., import.meta.url))`
    to resolve the script against `self.location`, which node lacks. */
export function stubWorkerGlobals(
  onPostMessage?: (message: PostedMessage) => void
) {
  const posted: PostedMessage[] = []
  const workerInstances: FakeWorker[] = []

  class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null
    onerror: ((event: unknown) => void) | null = null
    onmessageerror: ((event: unknown) => void) | null = null
    postMessage = vi.fn((message: PostedMessage) => {
      posted.push(message)
      onPostMessage?.(message)
    })
    terminate = vi.fn()

    constructor(_url: URL, _options: { type: string }) {
      workerInstances.push(this)
    }
  }

  vi.stubGlobal('Worker', FakeWorker as unknown as typeof Worker)
  vi.stubGlobal('navigator', { userAgent: 'vitest' })
  vi.stubGlobal(
    'self',
    Object.assign(Object.create(globalThis), { location: 'http://localhost/' })
  )

  return { posted, workerInstances }
}

/** Mocked IngestService deps; `report` echoes its input as an ErrorRecord. */
export function createIngestDeps() {
  const report = vi.fn(
    (input: {
      origin: string
      severity: string
      userMessage: string
      cause: unknown
      context?: Record<string, unknown>
    }) => ({
      id: 1,
      createdAt: '2026-03-13T00:00:00.000Z',
      origin: input.origin,
      severity: input.severity,
      userMessage: input.userMessage,
      debugMessage:
        input.cause instanceof Error
          ? input.cause.message
          : String(input.cause),
      stack: input.cause instanceof Error ? input.cause.stack : undefined,
      context: input.context,
    })
  )

  // A real engine, watched: what a load leaves (its capability bits) picks the default layout.
  const engine = new DataEngine()
  vi.spyOn(engine, 'loadDataset')
  vi.spyOn(engine, 'setMediaBlobs')
  const deps = {
    engine: engine as DataEngine & { loadDataset: Mock<DataEngine['loadDataset']>; setMediaBlobs: Mock<DataEngine['setMediaBlobs']> },
    errorService: { clearFatalLoad: vi.fn(), report },
    grid: { reset: vi.fn(), clearSelection: vi.fn() },
    modalState: { push: vi.fn(), close: vi.fn() },
    toastState: {
      addInfo: vi.fn(),
      addSuccess: vi.fn(),
      addWarning: vi.fn(),
      details: vi.fn((text: () => string) => ({ label: 'Copy details', onAction: () => void text() })),
    },
    resetWorkspaceHistory: vi.fn(),
    applyCommand: vi.fn(() => true),
    surface: vi.fn(() => 'workspace' as const),
    defaultLayout: [{ type: 'scarf', x: 0, y: 0 }],
    openFiles: vi.fn(async () => []),
    addTable: vi.fn(),
  }

  return { deps, report }
}

// ---- Worker-boot harness (drives the REAL worker module) ----

type Posted = { message: any; options?: { transfer?: unknown[] } }

export const posted: Posted[] = []

let workerSelf: {
  postMessage: (message: unknown, options?: { transfer?: unknown[] }) => void
  onmessage: ((event: { data: unknown }) => Promise<void>) | null
}

export async function bootWorker() {
  posted.length = 0
  // Inherit from globalThis so transitive deps that environment-sniff via
  // `self` (jszip -> setimmediate) still find node's scheduling primitives.
  workerSelf = Object.assign(Object.create(globalThis), {
    postMessage: (message: unknown, options?: { transfer?: unknown[] }) => {
      posted.push({ message, options })
    },
    onmessage: null,
  })
  vi.stubGlobal('self', workerSelf)
  vi.resetModules()
  await import('$lib/data/ingest/worker')
}

export const send = (type: string, data?: unknown) =>
  workerSelf.onmessage!({ data: { type, data } })

export function resetWorkerGlobals() {
  vi.unstubAllGlobals()
  vi.resetModules()
}
