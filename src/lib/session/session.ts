import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
// The hit kernel's worker entry, bundled by the consumer's Vite (`?worker`).
import HitsWorker from '$lib/data/hits/hits.worker?worker'
import { inlineHits, WorkerHits } from '$lib/data/hits/runner'
// The I-VT worker entry, bundled the same way.
import ClassifyWorker from '$lib/data/eyeMovements/classify.worker?worker'
import { inlineClassify, WorkerClassify } from '$lib/data/eyeMovements/runner'
import { readMediaEntries } from '$lib/data/media/mediaEntries'
import { writeMedia } from '$lib/data/media/table'
import { readBlobZip } from '$lib/data/zip/blobZip'
import { ErrorService } from '$lib/errors'
import { browserPickSaveTarget, triggerDownload, type PickSaveTarget, type SaveFile } from './download'
import { ExportService } from './exportService.svelte'
import { IngestService } from './ingestService.svelte'
import { openFilesViaBrowser, type OpenFiles } from './openFiles'
import { WorkspaceFile } from './workspaceFile.svelte'
import { ModalState } from '$lib/modals/modalState.svelte'
import { ToastState } from '$lib/toaster/toastState.svelte'
import { importModal } from '$lib/modals/import/import/definition'
import { LibraryPanelState } from '$lib/prepare/panelState.svelte'
import { LibraryUis } from '$lib/prepare/libraryUis.svelte'
import { AttachTask } from '$lib/prepare/attachTask.svelte'
import { GridState } from '$lib/workspace/grid/gridState.svelte'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import type { GridItemSnapshot } from '$lib/workspace/grid/types'
import type { GazePlotterColors } from '$lib/DesignTokens.svelte'
import type { DataLoader } from '$lib/data/ingest/types'

export type { SaveFile, PickSaveTarget, OpenFiles, GazePlotterColors }

/** The host embedding contract: one optional field per host need, every
 *  default preserves the web behavior. See PLANDESKTOP.md. */
export type GazePlotterOptions = {
  /** Layout for gaze datasets that carry none. Default: chosen by the data. */
  defaultLayout?: GridItemSnapshot[]
  /** Delivers one export file. Default: anchor + blob browser download. */
  saveFile?: SaveFile
  /** Save-as dialog for the workspace file (Save, Save as).
   *  Default: the browser's file picker where it can write files; elsewhere
   *  (and with null) workspaces are downloaded through `saveFile`. */
  pickSaveTarget?: PickSaveTarget | null
  /** What the upload affordances open. Default: browser file picker. */
  openFiles?: OpenFiles
  /** Palette overrides; applied reactively, unlike the other fields. */
  colors?: GazePlotterColors
  /** No success toast when `load` finishes, for a host that announces the
   *  result itself. Failures and warnings still show. Default: false. */
  quietInitialLoad?: boolean
  /** Studies anyone may open from Import, each a name and its loader
   *  (`fromUrl(url)` for a file on the web). Default: none. */
  examples?: readonly ExampleData[]
}

/** A study the host offers to open from Import. */
export type ExampleData = {
  /** As Import lists it: "Demo study". */
  name: string
  load: DataLoader
}

export type GazePlotterSession = {
  engine: DataEngine
  errorService: ErrorService
  exportService: ExportService
  workspaceFile: WorkspaceFile
  ingest: IngestService
  grid: GridState
  workspace: WorkspaceCommandBus
  modalState: ModalState
  toastState: ToastState
  /** The data library open in its dialog, if any. */
  prepare: LibraryPanelState
  /** The host's examples, as Import lists them. */
  examples: readonly ExampleData[]
}

export function createGazePlotterSession(
  options: GazePlotterOptions = {}
): GazePlotterSession {
  const grid = new GridState()
  // Hits recount in one worker; inline only where none can exist (server rendering, tests).
  const engine = new DataEngine(
    {
      runner: typeof Worker === 'function' ? new WorkerHits(() => new HitsWorker()) : inlineHits,
      recounted: () => grid.triggerRedraw(),
    },
    {
      runner: typeof Worker === 'function' ? new WorkerClassify(() => new ClassifyWorker()) : inlineClassify,
      landed: () => grid.triggerRedraw(),
    }
  )
  const modalState = new ModalState()
  const toastState = new ToastState()
  const errorService = new ErrorService(toastState)
  const workspace = new WorkspaceCommandBus({
    engine,
    errorService,
    grid,
    toastState,
    // The layer in front: a dialog, else the library page under it.
    dialogs: { get activeModal(): { readonly id: number } | null { return modalState.activeModal ?? prepare.front } },
    busy: () => ingest.isLoading,
  })
  const prepare = new LibraryPanelState(modalState.newLayerId, new LibraryUis({ engine, workspace, notices: toastState, grid, land: step => prepare.land(step) }))
  const ingest: IngestService = new IngestService({
    openImport: () => void modalState.open(importModal, {}),
    errorService,
    engine,
    grid,
    modalState,
    toastState,
    resetWorkspaceHistory: () => {
      workspace.clearHistory()
      workspaceFile.reset()
      prepare.uis.forget()
    },
    applyCommand: (command, surface) => workspace.apply(command, surface),
    surface: () => workspace.router.surface,
    attachFiles: plan => {
      prepare.open('stimuli', null)
      prepare.uis.stimuli.start(new AttachTask(plan, 'added'))
    },
    addTable: (text, file) => prepare.addTable(text, file),
    defaultLayout: options.defaultLayout,
    openFiles: options.openFiles ?? openFilesViaBrowser,
    confirmReplace: (): boolean =>
      !workspaceFile.hasUnsavedWork ||
      window.confirm('You have unsaved changes. Discard them and open the new files?'),
    quietInitialLoad: options.quietInitialLoad,
  })
  const saveFile = options.saveFile ?? triggerDownload
  const exportService = new ExportService({
    errorService,
    engine,
    grid,
    ingest,
    toastState,
    saveFile,
  })
  const workspaceFile: WorkspaceFile = new WorkspaceFile({
    build: () => exportService.buildWorkspaceFile(),
    history: workspace.history,
    ingest,
    // Media reads lazily from the file it came from; after a save, from the new one.
    rebindMedia: async written => {
      const media = engine.metadata?.media
      if (!media) return
      const entries = (await readBlobZip(written)).values()
      // The save wrote each file at its position among the live files.
      const { fileAt } = writeMedia(media)
      const blobs = await readMediaEntries(written, entries, media, f => fileAt[f])
      for (const [id, blob] of Object.entries(blobs)) {
        engine.files.rebindBlob(Number(id), blob, media.kindOfFile(Number(id)))
      }
    },
    pickSaveTarget:
      options.pickSaveTarget === undefined ? browserPickSaveTarget() : options.pickSaveTarget,
    saveFile,
    confirmOverwrite: name =>
      window.confirm(`${name} was changed since your last save (another tab or app). Overwrite it?`),
    errorService,
    toastState,
  })

  return {
    engine,
    errorService,
    exportService,
    workspaceFile,
    ingest,
    grid,
    workspace,
    modalState,
    toastState,
    prepare,
    examples: options.examples ?? [],
  }
}

