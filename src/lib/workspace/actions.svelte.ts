import type { GazePlotterSession } from '$lib/session'
import type { Upload } from '$lib/data/ingest/ingest'
import { exportWorkspaceModal, importModal } from '$lib/modals/definitions'
import { LIBRARIES, type Library } from '$lib/prepare/panelState.svelte'
import type { SaveIndicator } from '$lib/session/workspaceFile.svelte'
import type { Camera } from '$lib/shared/camera/camera.svelte'
import { maskOf } from '$lib/data/capabilities'
import { librarySummary } from '$lib/prepare/librarySummary'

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
  /** The library open in its page, or null. */
  readonly library: Library | null
  /** How many layers (library pages and dialogs) are open over the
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
   *  the reason said; over Prepare only a table about the participants is
   *  read. */
  loadFiles(files: FileList | readonly Upload[]): void
  /** A table about the participants, a row for each: opens Participants on
   *  its Add a table task, which shows what it would do. `file`: the name of
   *  the file it is from; null: pasted. */
  addTable(text: string, file: string | null): void
  /** Text pasted outside a field: a table about the participants goes to
   *  `addTable`, anything else is left alone. Whether it was taken. */
  pasteText(text: string): boolean
  /** The export dialog (figures, data, the workspace file). */
  openExport(): void
  /** Opens a library in its dialog, replacing the one open. Focus returns
   *  to what had it when the dialog closes. */
  openLibrary(library: Library): void
  /** Closes the front library page; its edits are kept already. */
  closeLibrary(): void
  /** Closes the front layer as Close or Esc would: a dialog, else the library page. */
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
  /** A task runs in the open library: a stray paste never takes its place. */
  const busyElsewhere = () => prepare.current !== null && prepare.uis[prepare.current].busy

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
    librarySummary: library => librarySummary(engine, library),
    get library() {
      return prepare.current
    },
    get openLayers() {
      return prepare.stack.length + modalState.stack.length
    },

    openImport() {
      if (canImport()) void modalState.open(importModal, {})
    },
    openFiles() {
      if (canImport()) void ingest.openAndLoadFiles()
    },
    loadFiles(files) {
      const front = modalState.activeModal
      if (front ? !front.definition.takesFiles : prepare.isOpen) {
        if (front) toastState.addInfo('Close this dialog to load files.')
        else
          void ingest.addTableFile([...files], { any: prepare.current === 'participants' }).then(taken => {
            if (!taken) toastState.addInfo('Close Prepare to load files.')
          })
        return
      }
      if (front) modalState.close()
      void ingest.loadFiles(files)
    },
    addTable(text, file) {
      if (canPrepare()) prepare.addTable(text, file)
    },
    pasteText(text) {
      const front = modalState.activeModal
      if (!canPrepare() || (front && !front.definition.takesFiles)) return false
      // In Participants any text in rows and columns is meant for the task, which says what is wrong with it.
      const taken = !front && prepare.current === 'participants' ? /[\r\n]/.test(text) && /[\t;,]/.test(text) : !busyElsewhere() && ingest.fitsStudy(text, { stray: true })
      if (!taken) return false
      if (front) modalState.close()
      this.addTable(text, null)
      return true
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
      // The front layer: a dialog over the library page, else the page.
      if (modalState.activeModal) modalState.close()
      else prepare.close()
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
