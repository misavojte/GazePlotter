import type { Upload, UploadFolder } from '$lib/data/ingest/ingest'

/** Signature of the `openFiles` embedding option: what the workspace upload
 *  affordances open, files or one folder. Resolving `[]` means the user
 *  cancelled. */
export type OpenFiles = (pick: 'files' | 'folder') => Promise<Upload[]>

/** Extensions ingest can classify; mirrors the format routing. Images/videos
 *  are stimulus reference media, matched to stimuli by file name post-load. */
export const INGEST_FILE_ACCEPT = '.gazeplotter,.csv,.txt,.tsv,.json,.zip,.xml,image/*,video/*'

/**
 * A picked folder's files as folders: each file's `webkitRelativePath`
 * starts with the folder's name, the rest is its path inside it.
 */
export function foldersOfPick(files: readonly File[]): UploadFolder[] {
  const folders = new Map<string, { path: string; file: File }[]>()
  for (const file of files) {
    const path = file.webkitRelativePath || file.name
    const at = path.indexOf('/')
    const name = at < 0 ? '' : path.slice(0, at)
    const list = folders.get(name) ?? []
    list.push({ path: at < 0 ? path : path.slice(at + 1), file })
    folders.set(name, list)
  }
  return [...folders].map(([name, list]) => ({ name, files: list }))
}

/** A folder handle as Chromium's File System Access API gives it: only what reading needs. */
export interface DirectoryHandle {
  readonly kind: 'directory'
  readonly name: string
  values(): AsyncIterable<DirectoryHandle | { readonly kind: 'file'; readonly name: string; getFile(): Promise<File> }>
}
type PickDirectory = (options: { mode: 'read'; id?: string }) => Promise<DirectoryHandle>

/** A picked folder handle's files, each with its path inside the folder. */
export async function folderOfHandle(root: DirectoryHandle): Promise<UploadFolder> {
  const files: { path: string; file: File }[] = []
  const walk = async (dir: DirectoryHandle, prefix: string): Promise<void> => {
    for await (const entry of dir.values()) {
      if (entry.kind === 'directory') await walk(entry, `${prefix}${entry.name}/`)
      else files.push({ path: `${prefix}${entry.name}`, file: await entry.getFile() })
    }
  }
  await walk(root, '')
  return { name: root.name, files }
}

/**
 * Web default for `openFiles`: a one-shot browser picker, of files or of a
 * folder. A folder is picked through `showDirectoryPicker` where the browser
 * has it (Chromium): its question asks to let the page view the files, which
 * is what happens, where the file input's asks to "upload" them, which never
 * happens. Other browsers ask nothing and keep the file input.
 */
export const openFilesViaBrowser: OpenFiles = pick => {
  const pickDirectory: PickDirectory | undefined = Reflect.get(window, 'showDirectoryPicker')
  if (pick === 'folder' && typeof pickDirectory === 'function')
    return pickDirectory
      .call(window, { mode: 'read', id: 'gazeplotter-folder' })
      .then(async handle => [await folderOfHandle(handle)])
      .catch((error: unknown) => {
        // Cancelling the picker or its question rejects with AbortError: nothing picked.
        if (error instanceof DOMException && error.name === 'AbortError') return []
        throw error
      })
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    if (pick === 'folder') input.webkitdirectory = true
    else {
      input.multiple = true
      input.accept = INGEST_FILE_ACCEPT
    }
    input.onchange = () => {
      const files = Array.from(input.files ?? [])
      resolve(pick === 'folder' ? foldersOfPick(files) : files)
    }
    input.oncancel = () => resolve([])
    input.click()
  })
}
