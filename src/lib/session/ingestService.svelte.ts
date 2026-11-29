// The engine's worker entry, bundled by the consumer's Vite (`?worker`).
import IngestWorker from '$lib/data/ingest/worker?worker'
import {
  addEventsModal,
  eventFileMappingModal,
  mediaAssignmentModal,
} from '$lib/modals/import/definitions'
import { describeEventFiles, listNames } from '$lib/modals/import/add-events/summary'
import {
  processAoiVisibilityFromText,
  buildEventChannelsFromParsed,
} from '$lib/modals/import/shared/aoiVisibilityServices'
import { mergeIntoStimulusMap, type StimulusMap } from '$lib/data/ingest/formats/csvEvent'
import {
  csvEventContributions,
  eventOnlyDataset,
  eventUpdatesMergedWithLoaded,
  partitionUploadFiles,
  resolveCsvEvents,
  seedStarterMetrics,
  type ClaimedEventFile,
} from '$lib/data/ingest/ingest'
import { foldMerges } from '$lib/data/merge/applyMerges'
import { blankDataset } from '$lib/data/ingest/kernel/sink'
import { getStimuliOptions, getParticipantOptions } from '$lib/plots/shared'
import {
  getStimulus,
  getStimuli,
  getStimulusHighestEndTime,
} from '$lib/data/engine'
import { matchMediaFilesToStimuli, mediaKindOf } from '$lib/data/media/stimulusMedia'
import { buildStimulusMediaFromFile } from './mediaUpload'
import { INGEST_PROMPTS } from './ingestPrompts'
import type { IngestResult } from '$lib/data/ingest/kernel/result'
import { defaultLayoutFor } from '$lib/workspace'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import type { OpenFiles } from './openFiles'
import type { ErrorService } from '$lib/errors'
import { formatDuration } from '$lib/shared/format'
import { formatFileSize } from '$lib/shared/format'
import type { DataType, ParsedData } from '$lib/data/types'
import { createDefaultMetricInstances } from '$lib/metrics/instances'
import type {
  DataLoader,
  LoadProgress,
  ParseSettings,
  FileInputType,
  FileMetadataFailureType,
  FileMetadataSuccessType,
  FileMetadataType,
} from '$lib/data/ingest/types'
import type { ModalState } from '$lib/modals/modalState.svelte'
import type { ToastState } from '$lib/toaster/toastState.svelte'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { GridState } from '$lib/workspace/grid/gridState.svelte'
import type { GridItemSnapshot } from '$lib/workspace/grid/types'
import type {
  StimulusMediaUpdate,
  WorkspaceCommand,
} from '$lib/workspace/commands'

export type IngestStatus = 'loading' | 'ready' | 'error'

type IngestUiServices = {
  errorService: Pick<ErrorService, 'report'>
  modalState: Pick<ModalState, 'open'>
  toastState: Pick<ToastState, 'addInfo' | 'addSuccess' | 'addWarning'>
}

type IngestDependencies = {
  engine: DataEngine
  errorService: ErrorService
  grid: GridState
  modalState: ModalState
  toastState: ToastState
  resetWorkspaceHistory: () => void
  /** The session's command bus, for uploads that edit an already-loaded
   *  workspace and must therefore be undoable (media-only uploads). */
  applyCommand: (command: WorkspaceCommand) => boolean
  /** Session-resolved embedding options (see PLANDESKTOP.md). */
  defaultLayout?: GridItemSnapshot[]
  openFiles: OpenFiles
  /** Asked before a user upload replaces the dataset; false keeps it. */
  confirmReplace?: () => boolean
  /** No success toast for the host's own load: the host announces it. */
  quietInitialLoad?: boolean
}

/** Fresh empty dataset per load. The engine takes ownership of what it loads
 *  (order vectors and metric instances are edited in place), so a shared
 *  singleton would leak edits from one empty session into the next. */
function createEmptyDataset(): DataType {
  return {
    ...blankDataset(),
    metricInstances: createDefaultMetricInstances(),
  }
}

/** "24 participants, 3 stimuli": the first sanity check on a load. Empty
 *  when the dataset carries no such tables. */
function formatEntityCounts(data: DataType): string {
  const participants = data.participants?.data?.length
  const stimuli = data.stimuli?.data?.length
  if (participants === undefined || stimuli === undefined) return ''
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  return `${plural(participants, 'participant', 'participants')}, ${plural(stimuli, 'stimulus', 'stimuli')}`
}

/**
 * Formats file information for display in success messages.
 */
function formatFileInfo(fileNames: string[], fileSizes: number[]): string {
  if (fileNames.length === 0) return ''

  if (fileNames.length === 1) {
    return `${fileNames[0]} (${formatFileSize(fileSizes[0])})`
  }

  const totalSize = fileSizes.reduce((sum, size) => sum + size, 0)
  const fileCount = fileNames.length
  let fileInfo = `${fileCount} files (${formatFileSize(totalSize)})`

  const maxNamesToShow = 3
  if (fileNames.length <= maxNamesToShow) {
    fileInfo += `: ${fileNames.join(', ')}`
  } else {
    const shownNames = fileNames.slice(0, maxNamesToShow).join(', ')
    const remainingCount = fileNames.length - maxNamesToShow
    fileInfo += `: ${shownNames} and ${remainingCount} more`
  }

  return fileInfo
}

class IngestWorkerClient {
  private worker: Worker
  private parsingSumTime = 0
  private parsingAnchorTime = 0
  private fileNames: string[] = []
  private fileSizes: number[] = []
  private totalFileSize = 0
  private isSettled = false

  constructor(
    private readonly onData: (data: ParsedData) => void,
    private readonly onFail: (failureMetadata: FileMetadataFailureType) => void,
    private readonly onProgress: (loaded: number, total: number) => void,
    private readonly ui: IngestUiServices,
    private readonly quiet = false
  ) {
    this.worker = new IngestWorker()
    this.worker.onmessage = this.handleMessage.bind(this)
    this.worker.onmessageerror = () =>
      this.handleError(
        new Error('File processing worker sent an unreadable message'),
        {
          stage: 'worker-messageerror',
        }
      )
    this.worker.onerror = (event: ErrorEvent) =>
      this.handleError(
        event.error ??
          new Error(event.message || 'File processing worker failed')
      )
  }

  sendFiles(files: File[]): void {
    const fileArray = files
    this.fileNames = fileArray.map(file => file.name)
    this.fileSizes = fileArray.map(file => file.size)
    this.totalFileSize = this.fileSizes.reduce((sum, size) => sum + size, 0)
    this.parsingSumTime = 0
    this.parsingAnchorTime = Date.now()
    this.onProgress(0, this.totalFileSize)

    if (
      !this.postWorkerMessage(
        { type: 'file-names', data: this.fileNames },
        { stage: 'initialize-worker' }
      )
    ) {
      return
    }

    // Every file goes over whole: a cloned File is a reference, not a copy,
    // and the worker reads it in large slices itself. (Transferring
    // file.stream() relayed every chunk through this thread.)
    for (let index = 0; index < fileArray.length; index++) {
      const file = fileArray[index]
      if (
        !this.postWorkerMessage({ type: 'file', data: file }, {
          stage: 'dispatch-file',
          fileIndex: index,
          fileName: file.name,
        })
      ) {
        return
      }
    }
  }

  private markSettled(): boolean {
    if (this.isSettled) return false
    this.isSettled = true
    this.worker.terminate()
    return true
  }

  private postWorkerMessage(
    message: { type: string; data: unknown },
    extraContext?: Record<string, unknown>
  ): boolean {
    if (this.isSettled) return false

    try {
      this.worker.postMessage(message)
      return true
    } catch (error) {
      this.handleError(error, {
        workerMessageType: message.type,
        ...(extraContext ?? {}),
      })
      return false
    }
  }

  private handleDone(result: IngestResult): void {
    if (result.kind === 'workspace') {
      this.handleWorkspaceDone(result)
      return
    }
    if (result.warnings?.length) {
      for (const warning of result.warnings) {
        this.ui.toastState.addWarning(warning)
      }
    }
    const excluded = result.data.dataExclusions
    if (excluded?.length) {
      this.ui.toastState.addWarning(
        `${excluded.length} participant-stimulus group${excluded.length > 1 ? 's were' : ' was'} excluded for malformed interval markers. Open Metadata for the full report.`
      )
    }
    // Seeded HERE, on the main thread: the worker's segment writer emits an
    // empty list so it never bundles the metric registry.
    seedStarterMetrics(result.data)
    this.handleData({ data: result.data, classified: result.settings })
  }

  private handleWorkspaceDone(
    result: Extract<IngestResult, { kind: 'workspace' }>
  ): void {
    if (this.settleWithSuccess('Opened') === null) return
    for (const warning of result.warnings ?? []) this.ui.toastState.addWarning(warning)
    this.onData({
      version: result.version as ParsedData['version'],
      data: result.data,
      gridItems: result.gridItems,
      fileMetadata: result.fileMetadata,
      mediaBlobs: result.mediaBlobs,
      current: this.currentFiles(),
    })
  }

  private handleData({
    data,
    classified,
  }: {
    data: DataType
    classified: ParseSettings
  }): void {
    const parseDuration = this.settleWithSuccess('Read', formatEntityCounts(data))
    if (parseDuration === null) return
    const fileMetadata: FileMetadataSuccessType = {
      status: 'success',
      fileNames: this.fileNames,
      fileSizes: this.fileSizes,
      parseSettings: classified,
      parseDate: new Date().toISOString(),
      parseDuration,
      gazePlotterVersion: GAZEPLOTTER_VERSION,
      clientUserAgent: navigator.userAgent,
    }
    this.onData({
      data,
      fileMetadata,
      version: 4,
      current: this.currentFiles(),
      freshDataset: true,
    } as ParsedData)
  }

  /** Settle, then report success; null when already settled (a cancelled
   *  upload whose 'done' message was already queued must not toast success). */
  private settleWithSuccess(verb: 'Opened' | 'Read', counts = ''): number | null {
    if (!this.markSettled()) return null
    const duration = Date.now() - this.parsingAnchorTime + this.parsingSumTime
    const fileInfo = formatFileInfo(this.fileNames, this.fileSizes)
    this.onProgress(this.totalFileSize, this.totalFileSize)
    // The duration is the reading only, never the download before it.
    if (!this.quiet) {
      this.ui.toastState.addSuccess(
        `${verb} ${fileInfo} in ${formatDuration(duration)}${counts ? `: ${counts}` : ''}`
      )
    }
    return duration
  }

  private currentFiles(): ParsedData['current'] {
    const { fileNames, fileSizes } = this
    return { fileNames, fileSizes, parseDate: new Date().toISOString() }
  }

  private handleMessage(event: MessageEvent): void {
    switch (event.data.type) {
      case 'progress':
        this.handleProgress(event.data.processedBytes)
        break
      case 'done':
        this.handleDone(event.data.result)
        break
      case 'fail':
        this.handleError(event.data.data)
        break
      case 'prompt':
        this.handlePromptRequest(event.data.promptId)
        break
      default: {
        const workerMessageType =
          typeof event.data?.type === 'string'
            ? event.data.type
            : String(event.data?.type ?? 'unknown')
        this.handleError(
          new Error(
            `Ingest worker sent unsupported message type: ${workerMessageType}`
          ),
          {
            workerMessageType,
          }
        )
        break
      }
    }
  }

  private handleProgress(processedBytes: number): void {
    if (this.isSettled || typeof processedBytes !== 'number') return
    this.onProgress(Math.min(processedBytes, this.totalFileSize), this.totalFileSize)
  }

  private handleError(
    error: unknown,
    extraContext?: Record<string, unknown>
  ): void {
    if (!this.markSettled()) return

    const fallbackMessage = 'Unknown error'
    const message =
      error instanceof Error && error.message.trim().length > 0
        ? error.message
        : fallbackMessage
    const record = this.ui.errorService.report({
      origin: 'ingest',
      severity: 'fatal-load',
      userMessage: `Could not process the file: ${message}`,
      cause: error,
      context: {
        fileNames: this.fileNames,
        fileSizes: this.fileSizes,
        ...(extraContext ?? {}),
      },
    })

    const attemptedParseDuration =
      this.parsingAnchorTime > 0
        ? Date.now() - this.parsingAnchorTime + this.parsingSumTime
        : undefined

    const failureMetadata = {
      status: 'failure',
      fileNames: this.fileNames.length > 0 ? this.fileNames : ['Unknown file'],
      fileSizes: this.fileSizes,
      parseDate: new Date().toISOString(),
      errorId: record.id,
      errorCreatedAt: record.createdAt,
      userMessage: record.userMessage,
      debugMessage: record.debugMessage,
      stack: record.stack,
      attemptedParseDuration,
      gazePlotterVersion: GAZEPLOTTER_VERSION,
      clientUserAgent: navigator.userAgent,
    } satisfies FileMetadataFailureType

    this.onFail(failureMetadata)
  }

  private handlePromptRequest(promptId: string): void {
    this.parsingSumTime += Date.now() - this.parsingAnchorTime
    this.openPrompt(promptId)
      .then(userInput => {
        this.parsingAnchorTime = Date.now()
        // The prompt modal is already popped by the time `open` resolves
        // (finish/close pop before resolving) — closing here again would
        // pop whatever unrelated modal happens to be active.
        this.postWorkerMessage(
          { type: 'prompt-response', data: userInput },
          { stage: 'dispatch-prompt-response', promptId }
        )
      })
      .catch(error => {
        this.handleError(error, { stage: 'ingest-prompt', promptId })
      })
  }

  private openPrompt(promptId: string): Promise<string> {
    const spec = INGEST_PROMPTS[promptId]
    if (!spec) {
      return Promise.reject(
        new Error(`Unknown ingest prompt requested by worker: ${promptId}`)
      )
    }
    return this.ui.modalState.open(spec.modal, {}).then(value => {
      if (value !== null) {
        return value
      }

      if (spec.cancelToast) this.ui.toastState.addInfo(spec.cancelToast)
      return spec.cancelValue
    })
  }
}

export class IngestService {
  // Declared first: the derived fields below read it, and native class
  // fields initialize in declaration order.
  private readonly deps: IngestDependencies
  private explicitStatus = $state<IngestStatus>('loading')
  metadata = $state<FileMetadataType | null>(null)
  input = $state<FileInputType | null>(null)
  /** The host loader's download while it reports one; null otherwise. */
  download = $state<LoadProgress | null>(null)
  /** The files a running parse reads; its total narrows once they are sorted. */
  reading = $state<LoadProgress | null>(null)
  /** The layout the visible dataset opened with: what Reset Layout returns to. */
  loadedLayout = $state<GridItemSnapshot[] | null>(null)

  /** The visible dataset came from the user (an upload), not the host's
   *  initial load (a demo, a shared link). */
  isUserDataset = $state(false)

  private nextLoadFromUser = true
  /** Set while event files are read and asked about, before any parse:
   *  a second upload then is refused like one during a parse. */
  private addingEvents = false
  private hostLoader: DataLoader | null = null
  /** Set while the host loader runs, so a newer load can supersede it. */
  private hostAbort: AbortController | null = null

  // Any `errorService.fatalLoad` — regardless of `origin` — implies the dataset
  // is unusable, so ingest reflects 'error' without each fatal-load reporter
  // having to mark ingest separately. Today all `fatal-load` reports come from
  // bootstrap/ingest; a future caller reporting one from another origin
  // (plot/export/…) will also flip ingest into error state via this derivation.
  get status(): IngestStatus {
    return this.deps.errorService.fatalLoad ? 'error' : this.explicitStatus
  }
  get isLoading(): boolean {
    return this.status === 'loading'
  }

  constructor(deps: IngestDependencies) {
    this.deps = deps
  }

  /**
   * Run the host's load (a demo, a shared link) through the normal ingest.
   * A newer host load or a user upload supersedes it while it downloads.
   */
  async loadFromHost(loader: DataLoader): Promise<void> {
    this.cancelHostLoad()
    const controller = new AbortController()
    const { signal } = controller
    this.hostLoader = loader
    this.hostAbort = controller
    this.deps.errorService.clearFatalLoad()
    this.explicitStatus = 'loading'

    let files: File[]
    try {
      // Only while this load is current: a late report must not revive the bar.
      files = await loader(signal, progress => {
        if (this.hostAbort === controller) this.download = progress
      })
    } catch (cause) {
      if (signal.aborted) return
      this.deps.errorService.report({
        origin: 'bootstrap',
        severity: 'fatal-load',
        userMessage:
          cause instanceof Error && cause.message
            ? cause.message
            : 'Could not load initial workspace data.',
        cause,
      })
      return
    } finally {
      if (this.hostAbort === controller) {
        this.hostAbort = null
        this.download = null
      }
    }
    // A loader that ignores its signal still resolves after being superseded.
    if (signal.aborted) return

    if (files.length === 0) {
      this.applyEmpty()
    } else {
      await this.loadFiles(files, { fromHost: true })
    }
  }

  /** The "Data load failed" screen's Try again; a resumable loader resumes. */
  retryHostLoad(): void {
    if (this.hostLoader) void this.loadFromHost(this.hostLoader)
  }

  cancelHostLoad(): void {
    this.hostAbort?.abort()
    this.hostAbort = null
    this.download = null
  }

  /** Open the host's file source and load the pick; `[]` means cancelled. */
  async openAndLoadFiles(): Promise<boolean> {
    const files = await this.deps.openFiles()
    return files.length > 0 ? this.loadFiles(files) : false
  }

  /** `fromHost`: the host's own load (initial data), never a user upload. */
  async loadFiles(
    files: FileList | readonly File[],
    { fromHost = false }: { fromHost?: boolean } = {}
  ): Promise<boolean> {
    if (files.length === 0) return false
    // One upload at a time: a second drop mid-parse would spawn a competing
    // worker committing into the same session. A started load deliberately has
    // no cancel, and a refused one is never asked the replace question.
    if (this.reading || this.addingEvents) {
      this.deps.toastState.addInfo(
        'Data is still loading. Try again when it has finished.'
      )
      return false
    }
    const allFiles = Array.from(files)

    // Event files alone, onto loaded gaze data: asked whether they join it
    // rather than replace it. Decided by content, so a lone .json is a
    // workspace or Tobii events by what it holds.
    let partition: Awaited<ReturnType<typeof partitionUploadFiles>> | null = null
    if (!fromHost && this.deps.engine.metadata?.capabilities.segmented === true) {
      this.addingEvents = true
      try {
        partition = await partitionUploadFiles(allFiles, { loneJsonMayBeEvents: true })
        const { eyeFiles, eventFiles, mediaFiles } = partition
        if (eyeFiles.length === 0 && mediaFiles.length === 0 && eventFiles.length > 0) {
          const added = await this.addEventFilesToLoaded(eventFiles)
          if (added !== 'new') return added
        }
      } catch (error) {
        this.deps.errorService.report({
          origin: 'ingest',
          severity: 'recoverable',
          userMessage: 'The event files could not be added. The loaded data is unchanged.',
          cause: error,
          context: { fileNames: allFiles.map(f => f.name) },
        })
        return false
      } finally {
        this.addingEvents = false
      }
    }

    const replacesDataset = allFiles.some(file => mediaKindOf(file) === null)
    if (!fromHost && replacesDataset && this.deps.confirmReplace?.() === false) return false

    // The user's own data wins over a host download still in progress.
    if (!fromHost) this.cancelHostLoad()
    const first = allFiles[0].name
    const source = allFiles.length === 1 ? first : `${first} and ${allFiles.length - 1} more`
    const total = allFiles.reduce((sum, file) => sum + file.size, 0)
    this.reading = { source, loaded: 0, total, waiting: null }
    this.nextLoadFromUser = !fromHost
    const quiet = fromHost && this.deps.quietInitialLoad === true

    try {
      const { eyeFiles, eventFiles, mediaFiles } =
        partition ?? (await partitionUploadFiles(allFiles))

      // Media-only upload: attach to the ALREADY-LOADED dataset (stimuli must
      // exist to match against) — never a dataset replacement, so the grid,
      // history, and metadata all stay put. It never passes through
      // 'loading', which would take the grid down and replay its entrance.
      if (eyeFiles.length === 0 && eventFiles.length === 0) {
        // Ready BEFORE the attach (a cancelled host download left 'loading'):
        // it may open the assignment modal, which must not sit under the overlay.
        this.explicitStatus = 'ready'
        if (!this.deps.engine.hasValidData) {
          this.deps.toastState.addWarning(
            'Reference images/videos attach to stimuli. Upload eye-tracking data first, or include it in the same upload.'
          )
          return false
        }
        await this.attachMediaFiles(mediaFiles, { undoable: true })
        return true
      }

      this.deps.errorService.clearAll()
      this.explicitStatus = 'loading'

      if (eyeFiles.length === 0 && eventFiles.length > 0) {
        // CSV event files carry their own stimulus/participant names, so they
        // can stand alone as an event-only dataset (Event Comparison is its
        // native plot; gaze analysis hides off `segmented: false`). XML/JSON
        // event files map onto EXISTING stimuli via a modal, so those still
        // require eye-tracking data.
        const loaded = await this.processStandaloneEventFiles(eventFiles, quiet)
        if (loaded) await this.attachMediaFiles(mediaFiles)
        return loaded
      }

      // The parse is now committed, so the selection into the grid it replaces
      // dies here: the pane, the off-screen arrow and the mobile plot rail
      // follow it. Not earlier — the refusals above leave the grid standing.
      this.deps.grid.clearSelection()

      return await new Promise<boolean>(resolve => {
        const client = new IngestWorkerClient(
          async data => {
            // Pass 1: load eye-tracking data into engine
            this.applyParsedData(data)

            // Pass 2: if event files exist, process them using the now-loaded engine
            if (eventFiles.length > 0) {
              try {
                await this.processEventFilesPostLoad(eventFiles)
              } catch (error) {
                this.deps.errorService.report({
                  origin: 'ingest',
                  severity: 'recoverable',
                  userMessage:
                    'Event files could not be processed. Eye-tracking data was loaded without events.',
                  cause: error,
                  context: {
                    eventFileNames: eventFiles.map(e => e.file.name),
                  },
                })
              }
            }

            // Pass 3: reference media, matched against the loaded stimuli.
            await this.attachMediaFiles(mediaFiles)

            resolve(true)
          },
          failureMetadata => {
            this.applyFailure(failureMetadata)
            resolve(false)
          },
          (loaded, total) => {
            this.reading = { source, loaded, total, waiting: null }
          },
          {
            errorService: this.deps.errorService,
            modalState: this.deps.modalState,
            toastState: this.deps.toastState,
          },
          quiet
        )
        client.sendFiles(eyeFiles)
      })
    } catch (error) {
      this.deps.errorService.report({
        origin: 'ingest',
        severity: 'fatal-load',
        userMessage: 'Could not start file processing. Reload the page and try again.',
        cause: error,
        context: {
          fileCount: files.length,
        },
      })
      this.explicitStatus = 'error'
      return false
    } finally {
      this.reading = null
    }
  }

  private openLayout(layout: GridItemSnapshot[]): void {
    this.loadedLayout = layout
    this.deps.grid.reset(layout)
  }

  /**
   * Reset the workspace to an empty, ready state — no dataset, no grid,
   * no error, no in-flight loading. Used when a {@link DataLoader} resolves
   * with `[]` (host signals "open with no preloaded data, upload UI ready").
   * Also valid as a public "clear data" entry point for hosts.
   */
  applyEmpty(): void {
    this.deps.errorService.clearAll()
    this.metadata = null
    this.input = null
    const empty = createEmptyDataset()
    this.deps.engine.loadDataset(empty)
    this.deps.engine.setStimulusMediaBlobs(undefined)
    this.openLayout(defaultLayoutFor(empty.capabilities, this.deps.defaultLayout))
    this.isUserDataset = false
    this.deps.resetWorkspaceHistory()
    this.explicitStatus = 'ready'
  }

  applyParsedData(parsedData: ParsedData): void {
    this.deps.errorService.clearFatalLoad()
    this.metadata =
      parsedData.version >= 3 ? (parsedData.fileMetadata ?? null) : null
    this.input = parsedData.current
    // Original-on-disk (PLANMERGE §4): the file holds the pristine data + the
    // merge log; re-derive the merged working view here. No-op (same object)
    // when nothing was merged, so fresh imports are unaffected.
    this.deps.engine.loadDataset(foldMerges(parsedData.data))
    // Media bytes ride outside the dataset: seed the store and strip any
    // metadata entry whose archive bytes were missing/corrupt.
    const droppedMedia = this.deps.engine.setStimulusMediaBlobs(
      parsedData.mediaBlobs
    )
    if (droppedMedia.length > 0) {
      const names = droppedMedia
        .slice(0, 3)
        .map(id => getStimulus(this.deps.engine, id).displayedName)
        .join(', ')
      const more = droppedMedia.length > 3 ? ` and ${droppedMedia.length - 3} more` : ''
      this.deps.toastState.addWarning(
        `Reference media for ${names}${more} was missing from the workspace file. Reattach it in Edit stimuli & selections.`
      )
    }
    // The file carries the layout as plain items; the migrations validated
    // their types against this registry, so the UI narrows them here.
    this.openLayout(
      (parsedData.gridItems as GridItemSnapshot[] | undefined) ??
        defaultLayoutFor(parsedData.data.capabilities, this.deps.defaultLayout)
    )
    this.isUserDataset = this.nextLoadFromUser
    this.deps.resetWorkspaceHistory()
    this.explicitStatus = 'ready'
  }

  /**
   * Failure commits the failure state: the workspace shows the persistent
   * error screen (not a transient toast), so a user who stepped away during
   * a long parse sees what happened. Simple rule — `metadata` always
   * describes the VISIBLE dataset, and after a failed parse the visible
   * dataset is the failed (empty) one, never a silently-restored old one.
   */
  applyFailure(failureMetadata: FileMetadataFailureType): void {
    this.loadedLayout = null
    this.deps.grid.reset([])
    this.metadata = failureMetadata
    this.input = {
      fileNames: failureMetadata.fileNames,
      fileSizes: failureMetadata.fileSizes,
      parseDate: failureMetadata.parseDate,
    }
    this.deps.engine.loadDataset(createEmptyDataset())
    this.deps.engine.setStimulusMediaBlobs(undefined)
    this.isUserDataset = false
    this.deps.resetWorkspaceHistory()
    this.explicitStatus = 'error'
  }

  /**
   * Attach uploaded reference media (images/videos) to stimuli: first by file
   * name (see matchMediaFilesToStimuli), then a mapping modal for whatever
   * didn't match — the same interactive fallback as the legacy event-file
   * import. Undecodable files warn; they never fail the upload.
   *
   * `undoable`: a media-only upload edits the workspace the user already has,
   * so it goes through the command bus as ONE undo step (and replacing a
   * stimulus's media is recoverable). Media riding along with a data load is
   * part of that load, whose history starts fresh, so it is set directly.
   */
  private async attachMediaFiles(
    mediaFiles: File[],
    { undoable = false }: { undoable?: boolean } = {}
  ): Promise<void> {
    const meta = this.deps.engine.metadata
    if (!meta || mediaFiles.length === 0) return

    const { matches, unmatched } = matchMediaFilesToStimuli(
      mediaFiles,
      getStimuli(this.deps.engine)
    )

    // Unmatched files go to the assignment modal (skip stays available;
    // cancelling the modal skips them all).
    if (unmatched.length > 0) {
      const assignments = await this.deps.modalState.open(
        mediaAssignmentModal,
        {
          fileNames: unmatched.map(f => f.name),
          stimuliOptions: getStimuliOptions(this.deps.engine),
          nameMatched: Object.fromEntries(
            [...matches].map(([id, file]) => [String(id), file.name])
          ),
          withMedia: Object.keys(meta.stimuliMedia ?? {}),
        }
      )
      if (assignments) {
        for (let i = 0; i < unmatched.length; i++) {
          const a = assignments[i]
          if (a && !a.skip) matches.set(a.stimulusId, unmatched[i])
        }
      } else {
        this.deps.toastState.addInfo(
          'Media assignment was cancelled. The unassigned files were skipped.'
        )
      }
    }

    const failed: string[] = []
    const updates: StimulusMediaUpdate[] = []
    for (const [stimulusId, file] of matches) {
      try {
        const media = await buildStimulusMediaFromFile(file)
        updates.push({ stimulusId, media, blob: file })
      } catch {
        failed.push(file.name)
      }
    }

    if (updates.length > 0) {
      // Read before applying: afterwards every target has media.
      const replaced = updates
        .filter(u => meta.stimuliMedia?.[u.stimulusId] !== undefined)
        .map(u => getStimulus(this.deps.engine, u.stimulusId).displayedName)
      if (undoable) {
        if (
          !this.deps.applyCommand({
            type: 'updateStimulusMedia',
            updates,
            source: 'ingest.mediaUpload',
          })
        ) {
          return
        }
      } else {
        for (const u of updates) {
          this.deps.engine.setStimulusMedia(u.stimulusId, u.media, u.blob)
        }
        // Outside the command bus, so plots need the epoch bump (same reason
        // as the event import above).
        this.deps.grid.triggerRedraw()
      }
      const n = updates.length
      const attachedMsg = `Attached ${n} image or video file${n > 1 ? 's' : ''} to stimuli.`
      if (replaced.length > 0) {
        const names = replaced.slice(0, 3).join(', ') + (replaced.length > 3 ? '…' : '')
        this.deps.toastState.addSuccess(
          `${attachedMsg} Replaced the previous media on ${names}.${undoable ? ' Undo restores it.' : ''}`
        )
      } else {
        this.deps.toastState.addSuccess(attachedMsg)
      }
    }
    if (failed.length > 0) {
      this.deps.toastState.addWarning(
        `${failed.length} media file${failed.length > 1 ? 's' : ''} could not be decoded (${failed
          .slice(0, 3)
          .join(', ')}${failed.length > 3 ? '…' : ''}).`
      )
    }
  }

  /**
   * Event-only upload: build a dataset from CSV event contributions alone.
   * XML/JSON event files cannot stand alone (their import maps channels onto
   * EXISTING stimuli via a modal), so the upload must contain at least one
   * CSV event file; lone XML/JSON uploads stay a fatal refusal.
   */
  private async processStandaloneEventFiles(
    eventFiles: ClaimedEventFile[],
    quiet: boolean
  ): Promise<boolean> {
    const { csvFiles, legacyFiles } = splitEventFiles(eventFiles)

    if (csvFiles.length === 0) {
      this.deps.errorService.report({
        origin: 'ingest',
        severity: 'fatal-load',
        userMessage:
          'Only XML/JSON event files were uploaded. These annotate eye-tracking data and must be uploaded together with it. Standalone event uploads need CSV event files.',
        cause: new Error('No CSV event files found in event-only upload'),
        context: { eventFileNames: eventFiles.map(e => e.file.name) },
      })
      this.explicitStatus = 'error'
      return false
    }

    if (legacyFiles.length > 0) {
      const names =
        legacyFiles.slice(0, 3).map(f => f.name).join(', ') +
        (legacyFiles.length > 3 ? ', ...' : '')
      this.deps.toastState.addWarning(
        `${legacyFiles.length} XML/JSON event file${legacyFiles.length > 1 ? 's' : ''} ignored (${names}): they annotate eye-tracking data, so upload them together with it.`
      )
    }

    const events = await csvEventContributions(csvFiles)
    const warnings = events.warnings
    const contributions = events.byFile.flatMap(f => f.contributions)

    if (contributions.length === 0) {
      this.deps.errorService.report({
        origin: 'ingest',
        severity: 'fatal-load',
        userMessage:
          'No valid event data found in the uploaded CSV file(s). Check that the files contain rows with stimulus, participant, eventName, start, and duration columns.',
        cause: new Error('CSV event files produced zero valid rows'),
        context: { csvFileNames: csvFiles.map(f => f.name), warnings },
      })
      this.explicitStatus = 'error'
      return false
    }

    const built = eventOnlyDataset(contributions)
    warnings.push(...built.warnings)
    if (warnings.length > 0) {
      this.deps.toastState.addWarning(
        `Event CSV: ${warnings.length} warning${warnings.length > 1 ? 's' : ''} (${warnings.slice(0, 3).join('; ')}${warnings.length > 3 ? '...' : ''})`
      )
    }

    // The load is now committed, so the selection into the grid it replaces
    // dies here (parity with the eye-tracking path above).
    this.deps.grid.clearSelection()
    this.applyParsedData({
      version: 4,
      data: built.data,
      fileMetadata: null,
      current: {
        fileNames: csvFiles.map(f => f.name),
        fileSizes: csvFiles.map(f => f.size),
        parseDate: new Date().toISOString(),
      },
      freshDataset: true,
    })
    const counts = formatEntityCounts(built.data)
    if (!quiet) {
      this.deps.toastState.addSuccess(
        `Event data loaded: ${formatFileInfo(
          csvFiles.map(f => f.name),
          csvFiles.map(f => f.size)
        )}${counts ? `: ${counts}` : ''}`
      )
    }
    return true
  }


  /**
   * Event files onto a LOADED gaze dataset, asked first: added (one undo
   * step; everything else stays), opened as a new dataset (CSV only; the
   * caller goes on with the replacing load), or cancelled. CSV rows match
   * stimuli and participants by name before asking, so the dialog can say
   * which files match; rows that match nothing are reported, not dropped
   * silently. XML/JSON files are assigned in Map Event Files after Add.
   */
  private async addEventFilesToLoaded(
    eventFiles: ClaimedEventFile[]
  ): Promise<boolean | 'new'> {
    const engine = this.deps.engine
    const { csvFiles, legacyFiles } = splitEventFiles(eventFiles)
    const events = await csvEventContributions(csvFiles)
    const csv = resolveCsvEvents(engine, events.byFile)
    const matched = csvFiles
      .map(f => f.name)
      .filter(name => !csv.unmatchedFiles.includes(name))

    const choice = await this.deps.modalState.open(addEventsModal, {
      summary: describeEventFiles({
        matched,
        unmatched: csv.unmatchedFiles,
        toMap: legacyFiles.map(f => f.name),
      }),
      canAdd: matched.length > 0 || legacyFiles.length > 0,
      canOpenAsNew: legacyFiles.length === 0,
    })
    if (choice === null) return false
    if (choice === 'new') return 'new'

    const stimulusMap = csv.stimulusMap
    if (legacyFiles.length > 0) {
      const legacy = await this.mapLegacyEventFiles(legacyFiles)
      if (legacy) mergeIntoStimulusMap(stimulusMap, legacy)
      else if (stimulusMap.size === 0) {
        this.deps.toastState.addInfo('Event file mapping was cancelled. No events were added.')
        return false
      }
    }

    this.warnCsvParse(events.warnings)
    const { rows, stimuli, participants } = csv.unmatched
    if (rows > 0) {
      const named = [
        stimuli.length > 0 &&
          `stimulus ${listNames(stimuli.map(name => `"${name}"`))}`,
        participants.length > 0 &&
          `participant ${listNames(participants.map(name => `"${name}"`))}`,
      ].filter(Boolean)
      this.deps.toastState.addWarning(
        `Skipped ${rows} event row${rows === 1 ? '' : 's'} with no loaded ${named.join(' or ')}.`
      )
    }

    const merged = eventUpdatesMergedWithLoaded(engine, stimulusMap)
    if (merged.updates.length === 0) {
      this.deps.toastState.addInfo(
        'No events were added: every file was skipped or had no matching rows.'
      )
      return false
    }
    if (
      !this.deps.applyCommand({
        type: 'importEventData',
        updates: merged.updates,
        source: 'ingest.events',
      })
    ) {
      return false
    }
    const { channels, stimuli: stimulusCount } = merged
    this.deps.toastState.addSuccess(
      `Added ${channels} event channel${channels === 1 ? '' : 's'} to ${stimulusCount} ${stimulusCount === 1 ? 'stimulus' : 'stimuli'}.`
    )
    return true
  }

  /** Map Event Files for XML/JSON event files; null when it was cancelled. */
  private async mapLegacyEventFiles(legacyFiles: File[]): Promise<StimulusMap | null> {
    const engine = this.deps.engine
    const meta = engine.metadata
    if (!meta) return null
    const mapping = await this.deps.modalState.open(eventFileMappingModal, {
      fileNames: legacyFiles.map(f => f.name),
      stimuliOptions: getStimuliOptions(engine),
      participantOptions: getParticipantOptions(engine),
    })
    if (!mapping) return null

    const participantCount = meta.participants.data.length
    const stimulusMap: StimulusMap = new Map()
    for (let i = 0; i < legacyFiles.length; i++) {
      if (mapping[i].skip) continue
      const { stimulusId, participantId } = mapping[i]
      const text = await legacyFiles[i].text()
      const highestEndTime = getStimulusHighestEndTime(engine, stimulusId)
      const parsed = processAoiVisibilityFromText(text, highestEndTime)
      const aoiData = meta.aois.data[stimulusId]
      const { channelDefs, eventBuffers } = buildEventChannelsFromParsed(
        parsed,
        participantId,
        participantCount,
        aoiData
      )

      const legacyMap = new Map<string, { def: string[]; perParticipant: number[][] }>()
      for (let ch = 0; ch < channelDefs.length; ch++) {
        legacyMap.set(channelDefs[ch][0], {
          def: channelDefs[ch],
          perParticipant: eventBuffers[ch].map(buf => [...buf]),
        })
      }

      mergeIntoStimulusMap(stimulusMap, new Map([[stimulusId, legacyMap]]))
    }
    return stimulusMap
  }

  private warnCsvParse(warnings: string[]): void {
    if (warnings.length === 0) return
    this.deps.toastState.addWarning(
      `Event CSV: ${warnings.length} warning${warnings.length > 1 ? 's' : ''} (${warnings.slice(0, 3).join('; ')}${warnings.length > 3 ? '...' : ''})`
    )
  }

  private async processEventFilesPostLoad(
    eventFiles: ClaimedEventFile[]
  ): Promise<void> {
    const engine = this.deps.engine
    if (!engine.metadata) return

    const { csvFiles, legacyFiles } = splitEventFiles(eventFiles)

    // Unified stimulus map for merging both sources
    const stimulusMap: StimulusMap = new Map()

    // --- Process legacy (XML/JSON) event files via mapping modal ---
    if (legacyFiles.length > 0) {
      const legacy = await this.mapLegacyEventFiles(legacyFiles)
      if (!legacy && csvFiles.length === 0) {
        this.deps.toastState.addInfo(
          'Event file mapping was cancelled. Data loaded without events.'
        )
        return
      }
      if (legacy) mergeIntoStimulusMap(stimulusMap, legacy)
    }

    // --- Process CSV event files (no modal needed) ---
    const events = await csvEventContributions(csvFiles)
    this.warnCsvParse([
      ...events.warnings,
      ...resolveCsvEvents(engine, events.byFile, stimulusMap).warnings,
    ])

    // Merged into the loaded channels, not replacing them: the gaze files may
    // have brought events of their own (Tobii's Event column, for one).
    const mergedUpdates = eventUpdatesMergedWithLoaded(engine, stimulusMap).updates

    if (mergedUpdates.length === 0) {
      this.deps.toastState.addInfo(
        'No event data was added: every file was skipped or had no matching rows.'
      )
      return
    }

    engine.updateEventDataBatch(mergedUpdates)
    // This mutation runs outside the command bus, after plots have already
    // derived from the freshly-reset grid — bump the redraw epoch or the
    // imported events stay invisible until an unrelated command fires.
    this.deps.grid.triggerRedraw()
    const totalProcessed = csvFiles.length + legacyFiles.length
    this.deps.toastState.addSuccess(
      `${totalProcessed} event file${totalProcessed > 1 ? 's' : ''} processed successfully`
    )
  }
}

/** CSV event files resolve by name; XML/JSON ones need Map Event Files. */
function splitEventFiles(eventFiles: ClaimedEventFile[]): {
  csvFiles: File[]
  legacyFiles: File[]
} {
  const csvFiles: File[] = []
  const legacyFiles: File[] = []
  for (const { file, format } of eventFiles) {
    if (format.consume === 'contributions') csvFiles.push(file)
    else legacyFiles.push(file)
  }
  return { csvFiles, legacyFiles }
}
