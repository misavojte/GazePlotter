import { readZipEntry, type ZipEntry } from '$lib/data/zip/blobZip'
import type { MediaTable } from './table'

/** Where a media file's bytes sit inside a `.gazeplotter` file: ONE place
 *  names these entries, for the save, the open and the re-bind. `position`
 *  is the file's position in `mediaFiles` as written. */
export function mediaEntryName(position: number, name: string, mime: string): string {
  return `media/${position}.${mediaFileExtension(name, mime)}`
}

/** From the upload name, falling back to the mime subtype. */
function mediaFileExtension(name: string, mime: string): string {
  const dot = name.lastIndexOf('.')
  if (dot > 0 && dot < name.length - 1) return name.slice(dot + 1).toLowerCase()
  return mime.split('/')[1] ?? 'bin'
}

/**
 * The bytes an archive holds for each live file of `media`, by file id (a
 * file's id is its position on open). `entryOf` names the number its entry
 * is written under: its position, or for a version 6 file the stimulus its
 * entry was named after. Entries are slices of the archive, so nothing is
 * copied. A missing or corrupt entry is left out: that file keeps its row
 * and only its backdrop is missing.
 */
export async function readMediaEntries(
  file: Blob,
  entries: Iterable<ZipEntry>,
  media: MediaTable,
  entryOf: (file: number) => number = f => f
): Promise<Record<number, Blob>> {
  const found = [...entries]
  const blobs: Record<number, Blob> = {}
  for (let f = 0; f < media.fileIds; f++) {
    if (!media.isFile(f)) continue
    const prefix = `media/${entryOf(f)}.`
    const entry = found.find(candidate => candidate.name.startsWith(prefix))
    if (!entry) continue
    try {
      blobs[f] = await readZipEntry(file, entry, media.fileMime[f])
    } catch {
      // Corrupt entry: this file simply has no bytes.
    }
  }
  return blobs
}
