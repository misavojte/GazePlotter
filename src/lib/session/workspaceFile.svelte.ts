import type { ErrorService } from '$lib/errors'
import type { ToastState } from '$lib/toaster/toastState.svelte'
import type { PickSaveTarget, SaveFile, SaveTarget } from './download'
import { WORKSPACE_EXTENSION } from '$lib/data/export/controller'
import { countText } from '$lib/shared/format'

export type SaveIndicator = 'unsaved' | 'saved' | 'new'

type WorkspaceFileDeps = {
  /** The whole workspace as one `.gazeplotter` file, and the stimuli whose
   *  media could not be read and was left out of it. */
  build: () => Promise<{ content: Blob; leftOutMedia: string[] }>
  history: {
    readonly head: number | null
    readonly isDirty: boolean
    markSaved(head: number | null): void
  }
  ingest: {
    readonly isLoading: boolean
    readonly isUserDataset: boolean
    readonly input: { fileNames: string[] } | null
  }
  /** Repoints lazily read media at the file a save just wrote. */
  rebindMedia: (written: File) => Promise<void>
  /** Null: this platform cannot write to a chosen file (downloads only). */
  pickSaveTarget: PickSaveTarget | null
  saveFile: SaveFile
  /** Asked before overwriting a file that changed since our last save. */
  confirmOverwrite: (fileName: string) => boolean
  errorService: Pick<ErrorService, 'report'>
  toastState: Pick<ToastState, 'addSuccess' | 'addWarning' | 'details'>
}

/** The workspace's file: which file Save writes, and whether it is saved.
 *  Nothing about the study is kept in the browser. */
export class WorkspaceFile {
  /** The file Save writes; chosen by the user in this session only. */
  target = $state.raw<SaveTarget | null>(null)
  saving = $state(false)
  /** Last successful save or download of this workspace. */
  savedAt = $state<Date | null>(null)

  private generation = 0
  private writtenModified: number | null = null

  constructor(private readonly deps: WorkspaceFileDeps) {}

  /** False where the browser can only download copies. */
  get canChooseFile(): boolean {
    return this.deps.pickSaveTarget !== null
  }

  /** Edits worth guarding: to data the user brought, or to a saved workspace
   *  (the host's own data, like a demo, counts once it was saved). */
  get hasUnsavedWork(): boolean {
    return (
      this.deps.history.isDirty &&
      (this.deps.ingest.isUserDataset || this.savedAt !== null)
    )
  }

  /** The Export icon's dot: unsaved work, everything saved, or not in a file yet. */
  get indicator(): SaveIndicator {
    if (this.hasUnsavedWork) return 'unsaved'
    return this.savedAt !== null ? 'saved' : 'new'
  }

  /** File name without extension for pickers and downloads. */
  get suggestedName(): string {
    const source = this.target?.name ?? this.deps.ingest.input?.fileNames[0]
    const stem = source?.replace(/(\.gazeplotter)?(\.[a-z0-9]+)?$/i, '')
    return stem || 'GazePlotter'
  }

  /** A new workspace was loaded: it belongs to no file yet. */
  reset(): void {
    this.generation++
    this.target = null
    this.savedAt = null
    this.writtenModified = null
  }

  /** Writes the chosen file; the first time, asks for one. */
  save(): Promise<boolean> {
    return this.saveTo(this.target === null)
  }

  saveAs(): Promise<boolean> {
    return this.saveTo(true)
  }

  /** Downloads a copy (platforms without a writable file): a target that is
   *  written but never read back. */
  download(fileName: string): Promise<boolean> {
    const name = (fileName.trim() || this.suggestedName) + WORKSPACE_EXTENSION
    return this.write({
      name,
      // Octet-stream: Safari renames or unpacks zip-typed downloads.
      write: async content =>
        this.deps.saveFile(new Blob([content], { type: 'application/octet-stream' }), name, WORKSPACE_EXTENSION),
      read: async () => null,
    })
  }

  private get busy(): boolean {
    return this.saving || this.deps.ingest.isLoading
  }

  private async saveTo(choose: boolean): Promise<boolean> {
    if (this.busy) return false
    let target = this.target
    if (choose || !target) {
      if (!this.deps.pickSaveTarget) return false
      try {
        // First await: the picker needs the click's user activation.
        target = await this.deps.pickSaveTarget(this.suggestedName, WORKSPACE_EXTENSION)
      } catch (error) {
        this.report(error)
        return false
      }
      if (!target) return false
    }
    return this.write(target)
  }

  /** Builds and writes; the target then becomes the file Save writes. */
  private async write(target: SaveTarget): Promise<boolean> {
    if (this.busy) return false
    const known = target === this.target
    const generation = this.generation
    const head = this.deps.history.head
    this.saving = true
    try {
      if (known && this.writtenModified !== null) {
        const current = await target.read()
        if (
          current &&
          current.lastModified !== this.writtenModified &&
          !this.deps.confirmOverwrite(target.name)
        ) {
          return false
        }
      }
      const { content, leftOutMedia } = await this.deps.build()
      // Cancelled in a dialog the platform showed: nothing was written.
      if (!(await target.write(content))) return false
      // A new workspace loaded meanwhile: the file holds the old one.
      if (generation !== this.generation) return false
      const written = await target.read()
      this.writtenModified = written?.lastModified ?? null
      if (written) await this.deps.rebindMedia(written)
      this.target = target
      this.deps.history.markSaved(head)
      this.savedAt = new Date()
      const verb = this.canChooseFile ? 'Saved' : 'Downloaded'
      if (leftOutMedia.length === 0) this.deps.toastState.addSuccess(`${verb} ${target.name}`)
      else this.warnLeftOutMedia(verb, leftOutMedia)
      return true
    } catch (error) {
      if (known && error instanceof DOMException && error.name === 'NotAllowedError') {
        this.target = null // permission revoked: the next Save asks again
      }
      this.report(error)
      return false
    } finally {
      this.saving = false
    }
  }

  /** One unreadable media file never blocks a save: the rest is written, and
   *  the files left out are named. Reopened, the file says so too. */
  private warnLeftOutMedia(verb: string, names: string[]): void {
    const details = `Left out of the saved file, because they could not be read (they may have moved): ${names.join(', ')}. Reattach them in Prepare, then save again.`
    this.deps.toastState.addWarning(
      `${verb} without ${countText(names.length, 'picture or video', 'pictures or videos')}`,
      this.deps.toastState.details(() => details)
    )
  }

  private report(error: unknown): void {
    const detail = (error instanceof Error ? error.message : 'unexpected error').replace(/\.$/, '')
    // The way out when the work is still unsaved.
    const next = this.canChooseFile ? 'Try Save as… to pick another location.' : 'Try again from Export.'
    this.deps.errorService.report({
      origin: 'export',
      severity: 'recoverable',
      userMessage: `Could not save: ${detail}. ${next}`,
      cause: error,
      context: { exportType: 'workspace' },
    })
  }
}
