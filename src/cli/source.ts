/**
 * The trust record: what a study was read from, in the app's `FileMetadataType`
 * shape, plus the bytes the parser took in. Sizes come from the file system and
 * `bytesRead` from the parser, so a short read shows as a difference; a size
 * from the reader itself would agree with whatever it read (a 7.8 GiB file once
 * read as its first 3.8).
 */
import type { FileMetadataSuccessType, FileMetadataType, ParseSettings } from '$lib/data/ingest/types'
import type { DatasetSource } from '$lib/data/types'
import { GAZEPLOTTER_VERSION } from '$lib/version'

/** The app's parse record plus what the command line adds. `files` are the gaze recordings. */
export function fileMetadata(parsed: {
  files: { name: string; bytes: number }[]
  settings: ParseSettings
  bytesRead: number
  seconds: number
  warnings: string[]
}): FileMetadataSuccessType {
  return {
    status: 'success',
    fileNames: parsed.files.map(f => f.name),
    fileSizes: parsed.files.map(f => f.bytes),
    parseSettings: parsed.settings,
    parseDate: new Date().toISOString(),
    parseDuration: parsed.seconds,
    bytesRead: parsed.bytesRead,
    ...(parsed.warnings.length > 0 ? { warnings: parsed.warnings } : {}),
    gazePlotterVersion: GAZEPLOTTER_VERSION,
    clientUserAgent: `gazeplotter-cli/${GAZEPLOTTER_VERSION} node/${process.versions.node} ${process.platform}`,
  }
}

const total = (sizes: readonly number[]) => sizes.reduce((sum, n) => sum + n, 0)
const size = (bytes: number) => (bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(2)} GiB` : bytes >= 2 ** 20 ? `${(bytes / 2 ** 20).toFixed(1)} MiB` : `${bytes} bytes`)

/** Why the read cannot be trusted (parser took in other than the files' size), or `null`. */
export function shortfall(meta: FileMetadataType): string | null {
  if (meta.status !== 'success' || meta.bytesRead === undefined) return null
  const expected = total(meta.fileSizes)
  if (meta.bytesRead === expected) return null
  return (
    `read ${size(meta.bytesRead)} (${meta.bytesRead} bytes) of ${size(expected)} (${expected} bytes) in ${meta.fileNames.join(', ')}: ` +
    (meta.bytesRead < expected ? 'the files were not read to their end' : 'more was read than the files hold')
  )
}

/** The `inspect` source block. `read.complete` is false when the parser took in other than the files' size. */
export function sourceBlock(
  meta: FileMetadataType | null,
  inputs: DatasetSource['inputs'] | undefined,
  excluded: { trialsWithoutFixation: number; malformedTrials: number }
) {
  if (meta === null) return undefined
  const read = meta.status === 'success' ? meta : null
  const sum = total(meta.fileSizes)
  const hashes = meta.fileNames.map(name => inputs?.find(input => input.name === name)?.sha256)
  return {
    files: meta.fileNames.map((name, i) => `${name}: ${meta.fileSizes[i]} bytes`),
    ...(hashes.every(Boolean) && hashes.length > 0 ? { sha256: hashes } : {}),
    ...(read
      ? {
          read: {
            ...(read.bytesRead !== undefined ? { bytes: read.bytesRead, of: sum, complete: read.bytesRead === sum } : {}),
            format: read.parseSettings.type,
            encoding: read.parseSettings.encoding,
            ...(read.parseSettings.userInputSetting ? { prompt: read.parseSettings.userInputSetting } : {}),
          },
        }
      : {}),
    parsed: {
      at: meta.parseDate,
      ...(read ? { seconds: Math.round(read.parseDuration * 1000) / 1000 } : {}),
      by: meta.clientUserAgent,
    },
    excluded: {
      trialsWithoutFixation: excluded.trialsWithoutFixation,
      ...(excluded.malformedTrials > 0 ? { malformedTrials: excluded.malformedTrials } : {}),
      ...(read?.warnings?.length ? { warnings: read.warnings } : {}),
    },
  }
}
