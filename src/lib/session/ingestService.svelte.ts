// The engine's worker entry, bundled by the consumer's Vite (`?worker`).
import IngestWorker from '$lib/data/ingest/worker?worker'
import { NOT_A_TABLE, readTable, tableText } from '$lib/data/variables/readTable'
import { tableFits } from '$lib/data/variables/tablePlan'
import { tableStudyOf } from '$lib/data/library/participantLibraryData'
import { fromWire } from '$lib/data/ingest/kernel/wire'
import {
  addEventsModal,
  ingestQuestionModal,
} from '$lib/modals/import/definitions'
import { describeEventFiles } from '$lib/modals/import/add-events/summary'
import { describeUnmatchedEvents } from '$lib/data/ingest/kernel/sink'
import {
  applyLoadSteps,
  csvEventContributions,
  eventOnlyDataset,
  eventChangeForLoaded,
  isRecordingText,
  partitionUploadFiles,
  readEntries,
  screenChangesOf,
  seedStarterMetrics,
  uploadBytes,
  type Upload,
  type UploadFile,
} from '$lib/data/ingest/ingest'
import { blankDataset } from '$lib/data/ingest/kernel/sink'
import { v6OverlapNote } from '$lib/data/ingest/overlapReport'
import { mediaKindOf } from '$lib/data/media/stimulusMedia'
import { planMediaChanges, type ScreenChange } from '$lib/data/media/mediaChange'
import type { ScreenTarget } from '$lib/data/ingest/screenFiles'
import { planScreenFiles, plainPlan, readScreenFiles, type ScreenFilePlan } from './screenFileCheck'
import { readMediaFile, readVideoTiming } from './mediaUpload'
import { QUESTIONS } from '$lib/data/ingest/formats/questions'
import type { IngestResult, ReadFile, ScreenRead } from '$lib/data/ingest/kernel/result'
import { defaultLayoutFor } from '$lib/workspace'
import { maskOf } from '$lib/data/capabilities'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import type { OpenFiles } from './openFiles'
import type { ErrorService } from '$lib/errors'
import {
  countText,
  sumFileSizes,
} from '$lib/shared/format'
import type { DataType, ParsedData } from '$lib/data/types'
import { createDefaultMetricInstances } from '$lib/metrics/instances'
import type {
  DataLoader,
  LoadProgress,
  FileInputType,
  FileMetadataFailureType,
  FileMetadataSuccessType,
  FileMetadataType,
  ParseSettings,
} from '$lib/data/ingest/types'
import type { ModalState } from '$lib/modals/modalState.svelte'
import type { ToastState } from '$lib/toaster/toastState.svelte'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { eventsPastEndText } from '$lib/data/engine/selectors/eventDataSelectors'
import type { GridState } from '$lib/workspace/grid/gridState.svelte'
import type { GridItemSnapshot } from '$lib/workspace/grid/types'
import type { WorkspaceCommand } from '$lib/workspace/commands'
import type { Surface } from '$lib/workspace/commands/undoRedoState.svelte'

export type IngestStatus = 'loading' | 'ready' | 'error'

/** A file that may hold a table about the participants. */
const TABLE_FILE = /\.(csv|txt|tsv)$/i
const MOST_TABLE_BYTES = 8 * 1024 * 1024

/** A load that read nothing usable: what went wrong, and in which files. */
type LoadFailure = {
  userMessage: string
  cause: unknown
  context?: Record<string, unknown>
  fileNames: readonly string[]
  fileSizes: readonly number[]
  attemptedParseDuration?: number
}

/**
 * Where a load comes from: the host's first data, an example the host
 * offers, a link the user typed, or files the user picked or dropped. The
 * last two are the user's own dataset.
 */
export type LoadOrigin = 'initial' | 'example' | 'link' | 'upload'

const isUserOrigin = (origin: LoadOrigin): boolean => origin === 'link' || origin === 'upload'

type IngestUiServices = {
  /** Questions are pushed over the dialog in front, so closing one returns there. */
  modalState: Pick<ModalState, 'push'>
  toastState: Pick<ToastState, 'addInfo' | 'addSuccess' | 'addWarning'>
  /** Opens Import, which lists what was left out and why. */
  openImport: () => void
}

type IngestDependencies = {
  /** Opens Import, which lists what was left out and why. */
  openImport: () => void
  engine: DataEngine
  errorService: ErrorService
  grid: GridState
  modalState: ModalState
  toastState: ToastState
  resetWorkspaceHistory: () => void
  /** The session's command bus, for uploads that edit an already-loaded
   *  workspace and must therefore be undoable (media-only uploads, added
   *  events), as a step of the surface the upload started on. */
  applyCommand: (command: WorkspaceCommand, surface: Surface) => boolean
  /** Where a step made now is made: an upload started in Prepare is a Prepare step. */
  surface: () => Surface
  /** Shows screen files that need a look before they attach: the Stimuli library's Attach task. */
  attachFiles: (plan: ScreenFilePlan) => void
  /** Gives a table about the participants (null: a file that holds no text) to their library's Add a table task. */
  addTable: (text: string | null, file: string) => void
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
  const participants = data.participants?.order.length
  const stimuli = data.stimuli?.order.length
  if (participants === undefined || stimuli === undefined) return ''
  return `${countText(participants, 'participant')}, ${countText(stimuli, 'stimulus', 'stimuli')}`
}

/** "Read gaze.csv", "Opened study.gazeplotter", "Read 3 files": what was loaded, a folder by its name. */
function loadedText(verb: 'Read' | 'Opened', names: readonly string[]): string {
  const entries = readEntries(names.map(name => ({ name })))
  return `${verb} ${entries.length === 1 ? entries[0].name : countText(entries.length, 'file')}`
}

/** The files of a read as a record lists them. */
const inputOf = (files: readonly ReadFile[], parseDate: string): FileInputType => ({
  fileNames: files.map(f => f.name),
  fileSizes: files.map(f => f.bytes),
  parseDate,
})

class IngestWorkerClient {
  private worker: Worker
  private parsingSumTime = 0
  private parsingAnchorTime = 0
  /** The files the reader was given: a failure's record lists them, a folder as one entry. */
  private given: ReadFile[] = []
  /** The uploaded files, by path: a workspace opened among them is named by its own. */
  private uploaded: readonly UploadFile[] = []
  private isSettled = false

  constructor(
    private readonly onData: (data: ParsedData) => void,
    private readonly onFail: (failure: LoadFailure) => void,
    private readonly onProgress: (loaded: number, total: number) => void,
    private readonly ui: IngestUiServices,
    private readonly quiet: boolean,
    /** A closed question stopped the upload: nothing was read. */
    private readonly onStopped: () => void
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

  sendFiles(files: readonly UploadFile[]): void {
    this.uploaded = files
    this.given = readEntries(files.map(f => ({ name: f.path, bytes: f.file.size }))).map(entry => ({
      name: entry.name,
      bytes: sumFileSizes(entry.files.map(f => f.bytes)),
    }))
    this.parsingSumTime = 0
    this.parsingAnchorTime = Date.now()

    if (
      !this.postWorkerMessage(
        { type: 'file-names', data: files.map(f => f.path) },
        { stage: 'initialize-worker' }
      )
    ) {
      return
    }

    // Every file goes over whole: a cloned File is a reference, not a copy,
    // and the worker reads it in large slices itself. (Transferring
    // file.stream() relayed every chunk through this thread.)
    for (let index = 0; index < files.length; index++) {
      const { path, file } = files[index]
      if (
        !this.postWorkerMessage({ type: 'file', data: file }, {
          stage: 'dispatch-file',
          fileIndex: index,
          fileName: path,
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
    this.warnExclusions(result.data)
    // Seeded HERE, on the main thread: the worker's segment writer emits an
    // empty list so it never bundles the metric registry.
    seedStarterMetrics(result.data)
    this.handleData(result)
  }

  private handleWorkspaceDone(
    result: Extract<IngestResult, { kind: 'workspace' }>
  ): void {
    const duration = this.settle()
    if (duration === null) return
    const { appended } = result
    const parseDate = new Date().toISOString()
    // The workspace files: a file in a folder is never one, and the recordings added are read files.
    const opened = this.uploaded
      .filter(f => !f.path.includes('/') && !appended?.files.some(read => read.name === f.path))
      .map(f => ({ name: f.path, bytes: f.file.size }))
    this.announce(
      `${loadedText('Opened', opened.map(f => f.name))}${appended ? `, added ${countText(appended.participants, 'participant')}` : ''}`
    )
    // Recordings added to the study are a read of their own, with the twin
    // rule's lines for them among its notes. The duration is the whole load's.
    const reads = appended
      ? [...result.reads, this.recordOf(appended.files, appended.settings, duration, appended.report, appended.bytesRead, parseDate)]
      : result.reads
    this.onData({
      version: result.version as ParsedData['version'],
      data: result.data,
      gridItems: result.gridItems,
      reads,
      mediaBlobs: result.mediaBlobs,
      current: inputOf(opened, parseDate),
      warnings: result.warnings,
      fromV6: result.fromV6,
    })
    // A saved workspace may leave recordings out: say so before anyone
    // compares numbers.
    this.warnExclusions(result.data)
  }

  /** Recordings left out of the dataset: said once, with the way to the list. */
  private warnExclusions(data: DataType): void {
    const excluded = data.dataExclusions?.length ?? 0
    if (excluded === 0) return
    this.ui.toastState.addWarning(`${countText(excluded, 'recording')} not imported`, {
      label: 'Show why',
      onAction: this.ui.openImport,
    })
  }

  private handleData({ data, settings, warnings, report, screens, files, bytesRead }: Extract<IngestResult, { kind: 'dataset' }>): void {
    const parseDuration = this.settle()
    if (parseDuration === null) return
    const counts = formatEntityCounts(data)
    this.announce(`${loadedText('Read', files.map(f => f.name))}${counts ? `: ${counts}` : ''}`)
    // The record keeps the twin rule's lines too; the notes toast does not.
    const record = this.recordOf(files, settings, parseDuration, [...(warnings ?? []), ...(report ?? [])], bytesRead, new Date().toISOString())
    const parsed: ParsedData = {
      data,
      reads: [record],
      version: 4,
      // The very files and time of the record: Import shows the read, not a workspace.
      current: inputOf(files, record.parseDate),
      freshDataset: true,
      warnings,
      screens,
    }
    this.onData(parsed)
  }

  /** Settle with success: the reading's duration, never the download before it; null when
   *  already settled (a cancelled upload whose 'done' message was already queued). */
  private settle(): number | null {
    if (!this.markSettled()) return null
    return Date.now() - this.parsingAnchorTime + this.parsingSumTime
  }

  private announce(text: string): void {
    if (!this.quiet) this.ui.toastState.addSuccess(text)
  }

  /** The record of one read: the files read, how, the bytes taken in, and its notes. */
  private recordOf(
    files: readonly ReadFile[],
    parseSettings: ParseSettings,
    parseDuration: number,
    notes: readonly string[],
    bytesRead: number,
    parseDate: string
  ): FileMetadataSuccessType {
    return {
      status: 'success',
      ...inputOf(files, parseDate),
      parseSettings,
      parseDuration,
      bytesRead,
      warnings: notes.length > 0 ? [...notes] : undefined,
      gazePlotterVersion: GAZEPLOTTER_VERSION,
      clientUserAgent: navigator.userAgent,
    }
  }

  private handleMessage(event: MessageEvent): void {
    switch (event.data.type) {
      case 'progress':
        this.handleProgress(event.data.processedBytes, event.data.totalBytes)
        break
      case 'done':
        this.handleDone(fromWire(event.data.result))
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

  /** Progress over the bytes the import reads, its total the worker's: what a format skips (a folder's videos) is not in it. */
  private handleProgress(processedBytes: number, totalBytes: number): void {
    if (this.isSettled || typeof processedBytes !== 'number' || typeof totalBytes !== 'number') return
    this.onProgress(Math.min(processedBytes, totalBytes), totalBytes)
  }

  private handleError(
    error: unknown,
    extraContext?: Record<string, unknown>
  ): void {
    if (!this.markSettled()) return
    const message =
      error instanceof Error && error.message.trim().length > 0
        ? error.message
        : 'Unknown error'
    this.onFail({
      userMessage: `Could not process the file: ${message}`,
      cause: error,
      context: { ...(extraContext ?? {}) },
      fileNames: this.given.map(f => f.name),
      fileSizes: this.given.map(f => f.bytes),
      attemptedParseDuration:
        this.parsingAnchorTime > 0
          ? Date.now() - this.parsingAnchorTime + this.parsingSumTime
          : undefined,
    })
  }

  /** Asks the question. Closing it stops the upload: nothing was read, the data stays. */
  private handlePromptRequest(id: string): void {
    this.parsingSumTime += Date.now() - this.parsingAnchorTime
    const question = QUESTIONS.find(q => q.id === id)!
    this.ui.modalState
      .push({ ...ingestQuestionModal, title: question.title }, { question })
      .then(answer => {
        if (answer === null) {
          // The user's own close: nothing was loaded, and nothing is said.
          if (!this.markSettled()) return
          this.onStopped()
          return
        }
        this.parsingAnchorTime = Date.now()
        // `push` resolves after the modal is popped: closing again would pop another.
        this.postWorkerMessage(
          { type: 'prompt-response', data: answer },
          { stage: 'dispatch-prompt-response', promptId: id }
        )
      })
      .catch(error => {
        this.handleError(error, { stage: 'ingest-prompt', promptId: id })
      })
  }

}

export class IngestService {
  // Declared first: the derived fields below read it, and native class
  // fields initialize in declaration order.
  private readonly deps: IngestDependencies
  private explicitStatus = $state<IngestStatus>('loading')
  /** The records of the reads the visible study was made from, oldest first. */
  reads = $state.raw<FileMetadataType[]>([])
  input = $state<FileInputType | null>(null)
  /** A loader's download while it reports one; null otherwise. */
  download = $state<LoadProgress | null>(null)
  /** Whose download that is, while one runs. */
  downloadOrigin = $state<LoadOrigin | null>(null)
  /** The files a running parse reads; its total comes once the formats have named what they read. */
  reading = $state<LoadProgress | null>(null)
  /** The layout the visible dataset opened with: what Reset Layout returns to. */
  loadedLayout = $state.raw<GridItemSnapshot[] | null>(null)

  /** The visible dataset is the user's own (an upload, a link they typed),
   *  not the host's (its initial data, an example). */
  isUserDataset = $state(false)

  private nextLoadFromUser = true
  /** Set while event files are read and asked about, or a table is read, before any parse:
   *  a second upload then is refused like one during a parse. */
  private beforeParse = false
  /** The loader whose failure the error screen shows: Try again runs it again. */
  private failedLoad = $state<{ loader: DataLoader; origin: Exclude<LoadOrigin, 'upload'> } | null>(null)
  /** Set while a loader runs, so a newer load can supersede it. */
  private loaderAbort: AbortController | null = null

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

  /** The error screen's Try again is offered: a loader failed, and may work again. */
  get canRetry(): boolean {
    return this.failedLoad !== null && this.deps.errorService.fatalLoad !== null
  }

  /**
   * Run a loader (the host's data, an example, a link) through the normal
   * ingest. A newer load or a user upload supersedes it while it downloads.
   * Over loaded data a failed download leaves that data on screen; with
   * nothing to fall back to it is the error screen, with Try again.
   */
  async loadFrom(loader: DataLoader, origin: Exclude<LoadOrigin, 'upload'>): Promise<void> {
    // The host's first load replaces nothing; the user's choices may.
    if (origin !== 'initial' && (this.refuseWhileReading() || this.deps.confirmReplace?.() === false)) return
    this.cancelDownload()
    const controller = new AbortController()
    const { signal } = controller
    this.loaderAbort = controller
    this.failedLoad = null
    this.deps.errorService.clearFatalLoad()
    this.explicitStatus = 'loading'
    this.downloadOrigin = origin

    let files: File[]
    try {
      // Only while this load is current: a late report must not revive the bar.
      files = await loader(signal, progress => {
        if (this.loaderAbort === controller) this.download = progress
      })
    } catch (cause) {
      if (signal.aborted) return
      const userMessage =
        cause instanceof Error && cause.message ? cause.message : 'Could not load the data.'
      if (origin !== 'initial' && this.deps.engine.hasValidData) {
        this.deps.errorService.report({ origin: 'ingest', severity: 'recoverable', userMessage, cause })
        this.explicitStatus = 'ready'
        return
      }
      this.failedLoad = { loader, origin }
      this.deps.errorService.report({
        origin: origin === 'initial' ? 'bootstrap' : 'ingest',
        severity: 'fatal-load',
        userMessage,
        cause,
      })
      return
    } finally {
      if (this.loaderAbort === controller) {
        this.loaderAbort = null
        this.download = null
        this.downloadOrigin = null
      }
    }
    // A loader that ignores its signal still resolves after being superseded.
    if (signal.aborted) return

    if (files.length === 0) {
      this.applyEmpty()
    } else {
      await this.loadFiles(files, { origin })
    }
  }

  /** The error screen's Try again; a resumable loader resumes. */
  retryLoad(): void {
    const failed = this.failedLoad
    if (failed) void this.loadFrom(failed.loader, failed.origin)
  }

  cancelDownload(): void {
    this.loaderAbort?.abort()
    this.loaderAbort = null
    this.download = null
    this.downloadOrigin = null
  }

  /** One load at a time: a second one mid-parse would spawn a competing
   *  worker committing into the same session. Says so, and refuses. */
  private refuseWhileReading(): boolean {
    if (!this.reading && !this.beforeParse) return false
    this.deps.toastState.addWarning('Wait until the data has loaded.')
    return true
  }

  /** Open the host's file source for files or a folder and load the pick; `[]` means cancelled. */
  async openAndLoadFiles(pick: 'files' | 'folder' = 'files'): Promise<boolean> {
    const picked = await this.deps.openFiles(pick)
    return picked.length > 0 ? this.loadFiles(picked) : false
  }

  /** `origin`: where the files come from; a loader's files were asked about
   *  replacing the dataset before their download. */
  async loadFiles(
    files: FileList | readonly Upload[],
    { origin = 'upload' }: { origin?: LoadOrigin } = {}
  ): Promise<boolean> {
    if (files.length === 0) return false
    // A started load deliberately has no cancel, and a refused one is never
    // asked the replace question.
    if (this.refuseWhileReading()) return false
    // An upload started in Prepare is a Prepare step, wherever it ends.
    const surface = this.deps.surface()
    const allFiles = Array.from(files)
    const fromUser = isUserOrigin(origin)

    // A table about the participants joins the loaded study; nothing is replaced, so nothing is asked.
    if (origin === 'upload' && this.mayBeTable(allFiles) && (await this.addTableFile(allFiles))) return true

    // Event files alone, onto loaded gaze data: asked whether they join it
    // rather than replace it. Decided by content, so a lone .json is a
    // workspace or Tobii AOIs by what it holds.
    let partition: Awaited<ReturnType<typeof partitionUploadFiles>> | null = null
    if (fromUser && this.deps.engine.capable(maskOf(['eyeMovements']))) {
      this.beforeParse = true
      try {
        partition = await partitionUploadFiles(allFiles, { loneJsonMayBeData: true })
        const { eyeFiles, eventFiles, screenFiles } = partition
        if (eyeFiles.length === 0 && screenFiles.length === 0 && eventFiles.length > 0) {
          const added = await this.addEventFilesToLoaded(eventFiles, surface)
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
        this.beforeParse = false
      }
    }

    // Screen files alone join the loaded data; AOI files are known only by content.
    const replacesDataset = partition ? partition.eyeFiles.length + partition.eventFiles.length > 0 : allFiles.some(item => !(item instanceof File) || mediaKindOf(item) === null)
    if (origin === 'upload' && replacesDataset && this.deps.confirmReplace?.() === false) return false

    // The user's own files win over a download still in progress.
    if (origin === 'upload') this.cancelDownload()
    const first = allFiles[0].name
    const source = allFiles.length === 1 ? first : `${first} and ${allFiles.length - 1} more`
    this.reading = { source, loaded: 0, total: null, waiting: null }
    this.nextLoadFromUser = fromUser
    const quiet = origin === 'initial' && this.deps.quietInitialLoad === true

    try {
      const { eyeFiles, eventFiles, screenFiles } =
        partition ?? (await partitionUploadFiles(allFiles))

      // Screen files alone (pictures, videos, AOI files): attach to the ALREADY-LOADED dataset (stimuli must
      // exist to match against) — never a dataset replacement, so the grid,
      // history, and metadata all stay put. It never passes through
      // 'loading', which would take the grid down and replay its entrance.
      if (eyeFiles.length === 0 && eventFiles.length === 0) {
        // Ready BEFORE the attach (a cancelled host download left 'loading'):
        // it opens the Attach task, which must not sit under the overlay.
        this.explicitStatus = 'ready'
        if (!this.deps.engine.hasValidData) {
          this.deps.toastState.addWarning('Load gaze data first.')
          return false
        }
        // Files alone edit the study the user already has: the Attach task shows where each goes first.
        const plan = await this.planScreenFiles(screenFiles)
        if (plan) this.deps.attachFiles(plan)
        return true
      }

      this.deps.errorService.clearFatalLoad()
      this.explicitStatus = 'loading'

      if (eyeFiles.length === 0 && eventFiles.length > 0) {
        // CSV event files carry their own stimulus/participant names, so they
        // can stand alone as an event-only dataset (Event Comparison is its
        // native plot; gaze analysis needs eye movements, which they lack).
        const loaded = await this.processStandaloneEventFiles(eventFiles, quiet)
        if (loaded) await this.attachScreenFiles(screenFiles, [])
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
                    eventFileNames: eventFiles.map(f => f.name),
                  },
                })
              }
            }

            // Pass 3: what the format read for the screens, then pictures, videos and AOI files matched against them.
            await this.attachScreenFiles(screenFiles, data.screens ?? [], eyeFiles)

            resolve(true)
          },
          failure => {
            this.refuseLoad(failure)
            resolve(false)
          },
          (loaded, total) => {
            this.reading = { source, loaded, total, waiting: null }
          },
          {
            modalState: this.deps.modalState,
            toastState: this.deps.toastState,
            openImport: this.deps.openImport,
          },
          quiet,
          () => {
            // Nothing was read: the previous dataset shows again.
            this.explicitStatus = 'ready'
            resolve(false)
          }
        )
        client.sendFiles(eyeFiles)
      })
    } catch (error) {
      this.refuseLoad({
        userMessage: 'Could not start file processing. Reload the page and try again.',
        cause: error,
        fileNames: allFiles.map(f => f.name),
        fileSizes: allFiles.map(uploadBytes),
      })
      return false
    } finally {
      this.reading = null
    }
  }

  /**
   * A lone text file that no recording or event format reads, over a loaded
   * study: a table about its participants goes to their library, and one
   * that is about nobody there, or cannot be read, is said to be no
   * recording either. `any`:
   * the Participants library is open, so every such file is for it. False:
   * the file is something else.
   */
  async addTableFile(files: readonly Upload[], { any = false }: { any?: boolean } = {}): Promise<boolean> {
    if (!this.mayBeTable(files)) return false
    const [file] = files
    this.beforeParse = true
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const text = tableText(bytes)
      // A recording's column names are told also where the text under them is in another encoding.
      if (isRecordingText(text ?? new TextDecoder().decode(bytes), file.name)) return false
      if (any || (text !== null && this.fitsStudy(text))) {
        this.deps.addTable(text, file.name)
        return true
      }
      const read = text === null ? null : readTable(text)
      // One line of words, or bytes that are no text at all: not a table in any reading.
      if (read ? !read.ok && read.reason === NOT_A_TABLE : bytes.includes(0)) return false
      this.deps.toastState.addWarning(
        `No recording format reads ${file.name}. ${read ? 'A table about participants: Participants, Add a table.' : 'A table about participants: it is not in UTF-8. Save it as CSV UTF-8, or paste its cells in Participants, Add a table.'}`
      )
      return true
    } finally {
      this.beforeParse = false
    }
  }

  private mayBeTable(files: readonly Upload[]): files is readonly [File] {
    const [file] = files
    return files.length === 1 && file instanceof File && TABLE_FILE.test(file.name) && file.size <= MOST_TABLE_BYTES && this.deps.engine.hasValidData
  }

  /** Whether a text is a table about the loaded study's participants. `stray`: pasted where no table was asked for. */
  fitsStudy(text: string, { stray = false }: { stray?: boolean } = {}): boolean {
    if (isRecordingText(text)) return false
    const study = tableStudyOf(this.deps.engine)
    const table = readTable(text)
    return study !== null && table.ok && tableFits(table, study, stray)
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
    this.deps.errorService.clearFatalLoad()
    this.reads = []
    this.input = null
    const empty = createEmptyDataset()
    this.deps.engine.loadDataset(empty)
    this.deps.engine.setMediaBlobs(undefined)
    this.openLayout(defaultLayoutFor(this.deps.engine.studyBits, this.deps.defaultLayout))
    this.isUserDataset = false
    this.deps.resetWorkspaceHistory()
    this.explicitStatus = 'ready'
  }

  applyParsedData(parsedData: ParsedData): void {
    this.deps.errorService.clearFatalLoad()
    this.reads = parsedData.reads
    this.input = parsedData.current
    this.deps.engine.loadDataset(parsedData.data)
    // A study opened from a version 6 file says once what its overlapping AOIs now do in plots.
    const v6Note = parsedData.fromV6 ? v6OverlapNote(this.deps.engine) : null
    // Media bytes ride outside the dataset: seed the store. A file whose
    // bytes are missing keeps its row; only its backdrop is missing.
    const missing = this.deps.engine.setMediaBlobs(parsedData.mediaBlobs)
    const missingMedia = missing.map(
      id => `${this.deps.engine.metadata?.media.fileName[id] ?? 'A picture or video'} is not in this file, so it is not shown. Attach it again in Prepare.`
    )
    // Notes are long sentences: a toast names how many, the full text is
    // a copy away.
    const notes = [...(parsedData.warnings ?? []), ...(v6Note ? [v6Note] : []), ...missingMedia]
    if (notes.length > 0) {
      this.deps.toastState.addWarning(
        `${countText(notes.length, 'note')} on this file`,
        this.deps.toastState.details(() => notes.join('\n'))
      )
    }
    void this.measureLoadedVideos(parsedData.mediaBlobs)
    // The file carries the layout as plain items; the migrations validated
    // their types against this registry, so the UI narrows them here.
    this.openLayout(
      (parsedData.gridItems as GridItemSnapshot[] | undefined) ??
        defaultLayoutFor(this.deps.engine.studyBits, this.deps.defaultLayout)
    )
    this.isUserDataset = this.nextLoadFromUser
    this.deps.resetWorkspaceHistory()
    this.explicitStatus = 'ready'
  }

  /**
   * Videos without frame runs, or shown by a medium whose frame time was only
   * assumed (older files, a file not read when attached), are read now, one
   * at a time. A stimulus whose AOIs count from outlines recounts on the
   * frame grid read, so plots redraw.
   */
  private async measureLoadedVideos(blobs: Record<number, Blob> | undefined): Promise<void> {
    const engine = this.deps.engine
    const meta = engine.metadata
    if (!meta || !blobs) return
    const media = meta.media
    const pending = new Set<number>()
    for (let m = 0; m < media.mediumIds; m++) {
      const f = media.fileOf(m)
      if (media.isMedium(m) && media.kindOfFile(f) === 'video' && (!media.fileFrames[f] || media.mediumRecord(m)?.frameSource === 'assumed')) pending.add(f)
    }
    for (const file of pending) {
      const blob = blobs[file]
      if (!blob) continue
      const name = media.fileName[file]
      const timing = await readVideoTiming(blob)
      if (!timing) return
      // A later load, or another file in its place, owns the row now.
      if (engine.metadata !== meta || !meta.media.isFile(file) || meta.media.fileName[file] !== name) return
      if (engine.setMeasuredTiming(file, timing)) this.deps.grid.triggerRedraw()
    }
  }

  /**
   * A load that read nothing usable is a refusal. Every read builds its
   * dataset apart from the engine, so the loaded study, its layout and its
   * history are still whole: they stay, and the error is named. Only with
   * nothing loaded is it the persistent error screen, so a user who stepped
   * away during a long parse sees what happened. `reads` always describes
   * the visible dataset.
   */
  private refuseLoad(failure: LoadFailure): void {
    const keep = this.deps.engine.hasValidData
    const record = this.deps.errorService.report({
      origin: 'ingest',
      severity: keep ? 'recoverable' : 'fatal-load',
      userMessage: failure.userMessage,
      cause: failure.cause,
      context: { fileNames: failure.fileNames, fileSizes: failure.fileSizes, ...failure.context },
    })
    if (keep) {
      this.explicitStatus = 'ready'
      return
    }
    this.showFailure({
      status: 'failure',
      fileNames: failure.fileNames.length > 0 ? [...failure.fileNames] : ['Unknown file'],
      fileSizes: [...failure.fileSizes],
      parseDate: new Date().toISOString(),
      errorId: record.id,
      errorCreatedAt: record.createdAt,
      userMessage: record.userMessage,
      debugMessage: record.debugMessage,
      stack: record.stack,
      attemptedParseDuration: failure.attemptedParseDuration,
      gazePlotterVersion: GAZEPLOTTER_VERSION,
      clientUserAgent: navigator.userAgent,
    })
  }

  /** The error screen over an empty app: nothing was loaded before either. */
  private showFailure(failureMetadata: FileMetadataFailureType): void {
    this.loadedLayout = null
    this.deps.grid.reset([])
    this.reads = [failureMetadata]
    this.input = {
      fileNames: failureMetadata.fileNames,
      fileSizes: failureMetadata.fileSizes,
      parseDate: failureMetadata.parseDate,
    }
    this.deps.engine.loadDataset(createEmptyDataset())
    this.deps.engine.setMediaBlobs(undefined)
    this.isUserDataset = false
    this.deps.resetWorkspaceHistory()
    this.explicitStatus = 'error'
  }

  /**
   * Screen files read and matched by name for the loaded study
   * (`matchScreenFiles`); with `only`, every file is for that stimulus.
   * Null without a study or files. Asks and applies nothing: the Stimuli
   * library's Attach task shows the plan and its commit reads the changes
   * (`screenChanges`).
   */
  async planScreenFiles(files: readonly File[], only: number | null = null): Promise<ScreenFilePlan | null> {
    const meta = this.deps.engine.metadata
    const cells = this.deps.engine.cells
    if (!meta || !cells || files.length === 0) return null
    const { read, unreadable } = await readScreenFiles(files)
    return planScreenFiles(meta, cells, read, unreadable, only)
  }

  /**
   * What a plan changes, each file read at its screen (`targets`, by file;
   * null leaves it out): pictures and videos opened for their size and
   * timing, AOI files with their outlines, kept beside those already there
   * or replacing them (`keep`). Files the browser cannot open, and AOIs a
   * file switched off, are left out and named in one warning each.
   * Applies nothing.
   */
  async screenChanges(plan: ScreenFilePlan, targets: readonly (ScreenTarget | null)[], keep: boolean): Promise<ScreenChange[]> {
    const failed: string[] = []
    const left: string[] = []
    const changes: ScreenChange[] = []
    for (let i = 0; i < plan.read.length; i++) {
      const target = targets[i]
      if (!target) continue
      const { aois, blob, name } = plan.read[i]
      if (aois) {
        changes.push({ ...target, aois, keep })
        left.push(...aois.left.map(l => `${name}: ${l.name}, ${l.why}`))
        continue
      }
      try {
        changes.push({ ...target, file: await readMediaFile(blob) })
      } catch {
        failed.push(name)
      }
    }
    if (failed.length === 1) this.deps.toastState.addWarning(`This browser cannot open ${failed[0]}.`)
    else if (failed.length > 1) this.deps.toastState.addWarning(`This browser cannot open ${countText(failed.length, 'file')}.`, this.deps.toastState.details(() => failed.join('\n')))
    if (left.length > 0) this.deps.toastState.addWarning(`${countText(left.length, 'AOI')} left out.`, this.deps.toastState.details(() => left.join('\n')))
    return changes
  }

  /**
   * What a format read for the screens (`read`, by names, its files by
   * their paths among the `uploaded` gaze files) and the screen files that
   * came with the data, set as part of the load (whose history starts
   * fresh), planned as one step (`planMediaChanges`). Screen files that
   * need a look (`plainPlan`) are not part of the load: once it is in, the
   * Attach task shows them, and its commit is the first step of the new
   * history.
   */
  private async attachScreenFiles(files: File[], read: readonly ScreenRead[], uploaded: readonly UploadFile[] = []): Promise<void> {
    const meta = this.deps.engine.metadata
    const cells = this.deps.engine.cells
    if (!meta || !cells) return
    const fromRead = screenChangesOf(meta, read, uploaded)
    if (fromRead.notes.length > 0) this.deps.toastState.addWarning(`${countText(fromRead.notes.length, 'note')} on the screens`, this.deps.toastState.details(() => fromRead.notes.join('\n')))
    const plan = await this.planScreenFiles(files)
    const plain = plan !== null && plainPlan(meta, cells, plan)
    const changes = [...fromRead.changes, ...(plan && plain ? await this.screenChanges(plan, plan.matches.map(m => m.target), true) : [])]
    const steps = changes.length > 0 ? planMediaChanges(meta, cells, changes, 'ingest.screenFiles') : []
    if (steps.length > 0) {
      applyLoadSteps(this.deps.engine, steps)
      // Outside the command bus, so plots need the epoch bump (same reason as the event import).
      this.deps.grid.triggerRedraw()
      // "24 videos and 24 AOI files added.": part of the load.
      const pictures = changes.filter(c => 'file' in c && c.file?.kind === 'image').length
      const videos = changes.filter(c => 'file' in c && c.file?.kind === 'video').length
      const aoiFiles = changes.filter(c => 'aois' in c).length
      const said = [pictures > 0 ? countText(pictures, 'picture') : '', videos > 0 ? countText(videos, 'video') : '', aoiFiles > 0 ? countText(aoiFiles, 'AOI file') : ''].filter(w => w !== '')
      if (said.length > 0) this.deps.toastState.addSuccess(`${said.join(' and ')} added.`)
    }
    if (plan && !plain) this.deps.attachFiles(plan)
  }

  /** Event-only upload: a dataset from CSV event contributions alone. */
  private async processStandaloneEventFiles(
    csvFiles: File[],
    quiet: boolean
  ): Promise<boolean> {
    const events = await csvEventContributions(csvFiles)
    const warnings = events.warnings
    const contributions = events.byFile.flatMap(f => f.contributions)

    if (contributions.length === 0) {
      this.refuseLoad({
        userMessage:
          'No valid event data found in the uploaded CSV file(s). Check that the files contain rows with stimulus, participant, eventName, start, and duration columns.',
        cause: new Error('CSV event files produced zero valid rows'),
        context: { warnings },
        fileNames: csvFiles.map(f => f.name),
        fileSizes: csvFiles.map(f => f.size),
      })
      return false
    }

    const built = eventOnlyDataset(contributions)

    // The load is now committed, so the selection into the grid it replaces
    // dies here (parity with the eye-tracking path above).
    this.deps.grid.clearSelection()
    this.applyParsedData({
      version: 4,
      data: built.data,
      reads: [],
      current: {
        fileNames: csvFiles.map(f => f.name),
        fileSizes: csvFiles.map(f => f.size),
        parseDate: new Date().toISOString(),
      },
      freshDataset: true,
      // Said in the one notes toast of the load.
      warnings: [...warnings, ...built.warnings],
    })
    const counts = formatEntityCounts(built.data)
    if (!quiet) this.deps.toastState.addSuccess(`${loadedText('Read', csvFiles.map(f => f.name))}${counts ? `: ${counts}` : ''}`)
    return true
  }


  /**
   * Event files onto a LOADED gaze dataset, asked first: added (one undo
   * step; everything else stays), opened as a new dataset (the caller goes
   * on with the replacing load), or cancelled. CSV rows match stimuli and
   * participants by name before asking, so the dialog can say which files
   * match; rows that match nothing are reported, not dropped silently.
   */
  private async addEventFilesToLoaded(
    csvFiles: File[],
    surface: Surface
  ): Promise<boolean | 'new'> {
    const engine = this.deps.engine
    const events = await csvEventContributions(csvFiles)
    const csv = eventChangeForLoaded(engine, events.byFile)
    const matched = csvFiles
      .map(f => f.name)
      .filter(name => !csv.unmatchedFiles.includes(name))

    const choice = await this.deps.modalState.push(addEventsModal, {
      summary: describeEventFiles({ matched, unmatched: csv.unmatchedFiles }),
      canAdd: matched.length > 0,
    })
    if (choice === null) return false
    if (choice === 'new') return 'new'

    const merged = this.collectEventUpdates(csv, events.warnings)
    if (
      !merged ||
      !this.deps.applyCommand({
        type: 'events.put',
        patch: merged.patch,
        add: [merged.entry],
        drop: [],
        source: 'ingest.events',
      }, surface)
    ) {
      return false
    }
    this.deps.toastState.addSuccess(`${countText(merged.channels, 'event')} added.`)
    this.warnEventsPastEnd()
    return true
  }

  /**
   * Both imports onto a loaded dataset end here: the CSV warnings and
   * unmatched rows reported, then the import as a newer entry of the event
   * store: per recording and channel it supersedes what counted (the gaze
   * files' own events, Tobii's Event column for one, or an earlier import).
   * Null, with the reason told, when nothing is new.
   */
  private collectEventUpdates(
    csv: ReturnType<typeof eventChangeForLoaded>,
    parseWarnings: string[]
  ): ReturnType<typeof eventChangeForLoaded>['update'] {
    this.warnCsvParse(parseWarnings)
    const skipped = describeUnmatchedEvents(csv.unmatched)
    if (skipped) this.deps.toastState.addWarning(`${countText(csv.unmatched.rows, 'event row')} matched nothing.`, this.deps.toastState.details(() => skipped))

    // A refusal: the same file again. Rows that all matched nothing are told by `skipped`.
    if (!csv.update && csv.matched) this.deps.toastState.addWarning('Nothing new in these files.')
    return csv.update
  }

  private warnCsvParse(warnings: string[]): void {
    if (warnings.length === 0) return
    this.deps.toastState.addWarning(`${countText(warnings.length, 'warning')} in the event files.`, this.deps.toastState.details(() => warnings.join('\n')))
  }

  private async processEventFilesPostLoad(csvFiles: File[]): Promise<void> {
    const engine = this.deps.engine
    if (!engine.metadata) return

    const events = await csvEventContributions(csvFiles)
    const merged = this.collectEventUpdates(eventChangeForLoaded(engine, events.byFile), events.warnings)
    if (!merged) return

    engine.applyEvents(merged.patch, [merged.entry], [])
    // This mutation runs outside the command bus, after plots have already
    // derived from the freshly-reset grid — bump the redraw epoch or the
    // imported events stay invisible until an unrelated command fires.
    this.deps.grid.triggerRedraw()
    this.deps.toastState.addSuccess(`${countText(csvFiles.length, 'event file')} added.`)
    this.warnEventsPastEnd()
  }

  /** Events an import placed after their recording's end count nowhere: said, never silent. */
  private warnEventsPastEnd(): void {
    const text = eventsPastEndText(this.deps.engine)
    if (text) this.deps.toastState.addWarning(`${text}.`)
  }
}
