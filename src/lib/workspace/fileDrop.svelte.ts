import type { Upload, UploadFolder } from '$lib/data/ingest/ingest'

/**
 * File drops. One place loads them: the GazePlotter root (and, on the app's
 * page, the window around it) takes every file drop nothing else claimed and
 * routes it (`WorkspaceActions.loadFiles`), so a file dropped anywhere never
 * makes the browser navigate to it. A drop zone ({@link FileDropTarget}) only
 * shows that files are over it; its drop bubbles to the root.
 */

export const carriesFiles = (event: DragEvent): boolean =>
  event.dataTransfer?.types.includes('Files') ?? false

/**
 * A file drag over a place that takes it: allowed, always as a copy.
 * `IngestService` owns "one upload at a time" and explains a refusal with a
 * toast; 'none' here would suppress the drop event itself, so the refusal
 * would lose its explanation.
 */
export function allowFileDrag(event: DragEvent): void {
  const transfer = event.dataTransfer
  if (!transfer?.types.includes('Files')) return
  event.preventDefault()
  transfer.dropEffect = 'copy'
}

/** Every entry in a dropped folder, read in its batches. */
function entriesOf(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = folder.createReader()
  const all: FileSystemEntry[] = []
  return new Promise((resolve, reject) => {
    const next = () =>
      reader.readEntries(batch => {
        if (batch.length === 0) resolve(all)
        else {
          all.push(...batch)
          next()
        }
      }, reject)
    next()
  })
}

const fileOf = (entry: FileSystemFileEntry): Promise<File> => new Promise((resolve, reject) => entry.file(resolve, reject))

/** A dropped folder with every file in it, at any depth, by its path inside it. */
async function folderOf(folder: FileSystemDirectoryEntry): Promise<UploadFolder> {
  const files: { path: string; file: File }[] = []
  const walk = async (dir: FileSystemDirectoryEntry, prefix: string): Promise<void> => {
    for (const entry of await entriesOf(dir)) {
      if (entry.isDirectory) await walk(entry as FileSystemDirectoryEntry, `${prefix}${entry.name}/`)
      else if (entry.isFile) files.push({ path: `${prefix}${entry.name}`, file: await fileOf(entry as FileSystemFileEntry) })
    }
  }
  await walk(folder, '')
  return { name: folder.name, files }
}

/**
 * The files and folders of a drop nothing else claimed, which the caller now
 * owns; null for a claimed drop or one without files. The entries are taken
 * during the event (the browser forgets them after it); a folder's files are
 * read after.
 */
export function unclaimedDrop(event: DragEvent): Promise<Upload[]> | null {
  if (event.defaultPrevented) return null
  const transfer = event.dataTransfer
  const files = transfer?.files
  if (!transfer || !files?.length) return null
  event.preventDefault()
  const items = Array.from(transfer.items ?? []).filter(item => item.kind === 'file')
  const entries = items.map(item => (typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null))
  if (!entries.some(entry => entry?.isDirectory)) return Promise.resolve(Array.from(files))
  return Promise.all(
    entries.map((entry, i): Promise<Upload | null> => {
      if (entry?.isDirectory) return folderOf(entry as FileSystemDirectoryEntry)
      return Promise.resolve(items[i].getAsFile())
    })
  ).then(uploads => uploads.filter((u): u is Upload => u !== null))
}

/** A drop zone's "a file is being dragged over me" state. Methods are arrow
 *  properties so they can be wired straight to the element's handlers. */
export class FileDropTarget {
  // A depth, not a boolean: dragenter/dragleave fire once per element crossed,
  // so a pointer moving between plots would otherwise read as having left.
  #depth = $state(0)

  get isActive(): boolean {
    return this.#depth > 0
  }

  enter = (event: DragEvent): void => {
    if (!carriesFiles(event)) return
    event.preventDefault()
    this.#depth++
  }

  over = allowFileDrag

  leave = (event: DragEvent): void => {
    // Same guard as `enter`: a non-file drag never increments, so it must never
    // decrement: the depth went negative and swallowed the next real drag.
    if (!carriesFiles(event)) return
    this.#depth--
  }

  /** The drop ends the drag; the files go on to the root, which loads them. */
  drop = (): void => {
    this.#depth = 0
  }
}
