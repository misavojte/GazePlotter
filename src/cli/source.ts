/**
 * The trust record: what a study says it was read from, in the shape the app
 * keeps (`FileMetadataType`, which its Source Metadata view shows), plus the
 * bytes the parser actually took in. Sizes come from the file system and
 * `bytesRead` from the parser, so a read that stopped short shows as the two
 * differing; a size taken from the reader itself would agree with whatever it
 * read, as it did when a 7.8 GiB file was read as its first 3.8.
 */
import type { FileMetadataSuccessType, FileMetadataType, ParseSettings } from '$lib/data/ingest/types'
import type { DatasetSource } from '$lib/data/types'
import { GAZEPLOTTER_VERSION } from '$lib/version'

/** The record of a parse, as the app would keep it, with what the command line adds. `files` are the gaze recordings, sized by the file system. */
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

/** Why what was read cannot be trusted: the parser took in other than the size of the files. `null` when it took in all of them. */
export function shortfall(meta: FileMetadataType): string | null {
  if (meta.status !== 'success' || meta.bytesRead === undefined) return null
  const expected = total(meta.fileSizes)
  if (meta.bytesRead === expected) return null
  return (
    `read ${size(meta.bytesRead)} (${meta.bytesRead} bytes) of ${size(expected)} (${expected} bytes) in ${meta.fileNames.join(', ')}: ` +
    (meta.bytesRead < expected ? 'the files were not read to their end' : 'more was read than the files hold')
  )
}

/**
 * The source block of `inspect`, a few lines: the files with their sizes (and
 * hashes), how they were read, when, and what was left out. `read.complete`
 * is false when the parser took in other than the size of the files (`bytes` of `of`).
 */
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
