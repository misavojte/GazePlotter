import type { GazePlotterSession } from '$lib/session'
import type { Upload } from '$lib/data/ingest/ingest'
import { exportWorkspaceModal, importModal } from '$lib/modals/definitions'
import { LIBRARIES, type Library } from '$lib/prepare/panelState.svelte'
import type { SaveIndicator } from '$lib/session/workspaceFile.svelte'
import type { Camera } from '$lib/shared/camera/camera.svelte'
import { maskOf } from '$lib/data/capabilities'
import { classificationSources, classifiedBy } from '$lib/data/eyeMovements/provenance'

/**
 * What a host page can trigger on a GazePlotter workspace, with whether each
 * may run right now. The component ships no top bar of its own: the host puts
 * these behind whatever buttons, menus or shortcuts it likes. Every `can*`
 * flag is reactive (read it in markup or `$derived` and it stays current).
 */
export interface WorkspaceActions {
  /** True while a load is in progress, for a host's busy state. */
  readonly isLoading: boolean
  /** False while a load is in progress. */
  readonly canImport: boolean
  /** False while loading, or when the last load failed. */
  readonly canExport: boolean
  /** The libraries edit the loaded data: false while loading or without data. */
  readonly canPrepare: boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
  /** Edits a close or a new upload would lose (see WorkspaceFile). */
  readonly hasUnsavedWork: boolean
  /** For a marker on the host's export control; null while export is off. */
  readonly saveIndicator: SaveIndicator | null
  /** Current zoom level (0.25 to 1). */
  readonly zoom: number
  /** The libraries this data has, in menu order (Events only with events). */
  readonly libraries: readonly Library[]
  /** What a library holds, in a few words for its menu row: "12 stimuli",
   *  "34 AOIs", and for eye movements who classified them ("From files"). */
  librarySummary(library: Library): string
  /** The library open in its dialog, or null. */
  readonly library: Library | null
  /** How many dialogs (a library's included) are open over the
   *  workspace, for a host that maps them to browser history. */
  readonly openLayers: number

  /** The Import dialog: files, a link or an example, and where the loaded
   *  data came from. */
  openImport(): void
  /** Pick files and load them (same pipeline as drag-and-drop; Ctrl+O). */
  openFiles(): void
  /** Files dropped anywhere, or handed over by the host: they load as a
   *  drop on the workspace does. A dialog in front that takes files
   *  (Import) closes first; over any other dialog they are refused, with
   *  the reason said. */
  loadFiles(files: FileList | readonly Upload[]): void
  /** The export dialog (figures, data, the workspace file). */
  openExport(): void
  /** Opens a library in its dialog, replacing the one open. Focus returns
   *  to what had it when the dialog closes. */
  openLibrary(library: Library): void
  /** Closes the library's dialog, saving its edits first. */
  closeLibrary(): void
  /** Closes the front dialog as Close or Esc would (a library saves first). */
  closeLayer(): void
  /** Writes the workspace file (the first time, asks where). Where the
   *  browser can only download, opens the export dialog instead. */
  save(): void
  /** Like save, always asking for a new file. */
  saveAs(): void
  undo(): void
  redo(): void
  zoomIn(): void
  zoomOut(): void
  /** Back to full scale (1:1), around the middle of the view. */
  resetZoom(): void
  /** Zoom and pan so every plot is in view. */
  zoomToFit(): void
}

export function createWorkspaceActions(
  session: GazePlotterSession,
  camera: Camera
): WorkspaceActions {
  const { engine, ingest, modalState, errorService, workspace, workspaceFile, prepare, toastState } = session
  const idle = () => !ingest.isLoading
  // A download yields to the user's own data (IngestService.loadFiles).
  const canImport = () => idle() || ingest.download !== null
  const canExport = () => idle() && errorService.fatalLoad === null
  const canPrepare = () => canExport() && engine.hasValidData

  return {
    get isLoading() {
      return !idle()
    },
    get canImport() {
      return canImport()
    },
    get canExport() {
      return canExport()
    },
    get canPrepare() {
      return canPrepare()
    },
    get canUndo() {
      return workspace.router.canUndo
    },
    get canRedo() {
      return workspace.router.canRedo
    },
    get hasUnsavedWork() {
      return workspaceFile.hasUnsavedWork
    },
    get saveIndicator() {
      return canExport() ? workspaceFile.indicator : null
    },
    get zoom() {
      return camera.zoom
    },
    get libraries() {
      return LIBRARIES.filter(l => l !== 'events' || engine.capable(maskOf(['events'])))
    },
    librarySummary(library) {
      const meta = engine.metadata
      if (!meta) return ''
      const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
      if (library === 'stimuli') return count(meta.stimuli.order.length, 'stimulus', 'stimuli')
      if (library === 'aois') return count(meta.aois.parts.order.length, 'AOI', 'AOIs')
      if (library === 'participants') return count(meta.participants.order.length, 'participant', 'participants')
      if (library === 'events') return count(meta.channels.order.length, 'event', 'events')
      void engine.mediaVersion
      void engine.capabilityVersion
      const evidence = engine.evidence
      if (!evidence) return ''
      const sources = classificationSources(evidence, meta.classification, engine.recordingCapabilities)
      return classifiedBy(sources, engine.classifyProgress !== null)
    },
    get library() {
      return prepare.current
    },
    get openLayers() {
      return modalState.stack.length
    },

    openImport() {
      if (canImport()) void modalState.open(importModal, {})
    },
    openFiles() {
      if (canImport()) void ingest.openAndLoadFiles()
    },
    loadFiles(files) {
      const front = modalState.activeModal
      if (front && !front.definition.takesFiles) {
        toastState.addInfo('Close this dialog to load files.')
        return
      }
      if (front) modalState.close()
      void ingest.loadFiles(files)
    },
    openExport() {
      if (canExport()) void modalState.open(exportWorkspaceModal, {})
    },
    openLibrary(library) {
      // From the Prepare menu the AOIs library opens on All stimuli.
      if (canPrepare()) prepare.open(library, library === 'aois' ? 'all' : prepare.stimulus)
    },
    closeLibrary() {
      prepare.close()
    },
    closeLayer() {
      modalState.close()
    },
    save() {
      if (!canExport()) return
      if (workspaceFile.canChooseFile) void workspaceFile.save()
      else this.openExport()
    },
    saveAs() {
      if (!canExport()) return
      if (workspaceFile.canChooseFile) void workspaceFile.saveAs()
      else this.openExport()
    },
    undo() {
      workspace.router.undo()
    },
    redo() {
      workspace.router.redo()
    },
    zoomIn: () => camera.in(),
    zoomOut: () => camera.out(),
    resetZoom: () => camera.reset(),
    zoomToFit: () => camera.fit(),
  }
}
