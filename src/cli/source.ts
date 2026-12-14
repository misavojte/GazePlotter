/**
 * The trust record: what a study was read from, one `FileMetadataType` per
 * read as the app keeps them: the files read with their sizes from the file
 * system, and `bytesRead` from the parser, so a short read shows as a
 * difference (`shortfall`).
 */
import type { FileMetadataSuccessType, FileMetadataType, ParseSettings } from '$lib/data/ingest/types'
import type { DatasetSource } from '$lib/data/types'
import { sumFileSizes } from '$lib/shared/format'
import { GAZEPLOTTER_VERSION } from '$lib/version'

/** The app's parse record, as the command line writes it. `files` are the files read. */
export function fileMetadata(parsed: {
  files: { name: string; bytes: number }[]
  settings: ParseSettings
  bytesRead: number
  ms: number
  warnings: string[]
}): FileMetadataSuccessType {
  return {
    status: 'success',
    fileNames: parsed.files.map(f => f.name),
    fileSizes: parsed.files.map(f => f.bytes),
    parseSettings: parsed.settings,
    parseDate: new Date().toISOString(),
    parseDuration: parsed.ms,
    bytesRead: parsed.bytesRead,
    ...(parsed.warnings.length > 0 ? { warnings: parsed.warnings } : {}),
    gazePlotterVersion: GAZEPLOTTER_VERSION,
    clientUserAgent: `gazeplotter-cli/${GAZEPLOTTER_VERSION} node/${process.versions.node} ${process.platform}`,
  }
}

/** One read in the `inspect` source block. `read.complete` is false when the parser took in other than the files' size. */
function readBlock(meta: FileMetadataType, inputs: DatasetSource['inputs'] | undefined) {
  const read = meta.status === 'success' ? meta : null
  const sum = sumFileSizes(meta.fileSizes)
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
      ...(read ? { ms: Math.round(read.parseDuration) } : {}),
      by: meta.clientUserAgent,
    },
    ...(read?.warnings?.length ? { warnings: read.warnings } : {}),
  }
}

/**
 * The `inspect` source block, always the same keys: each read the study was
 * made from, oldest first (none for a raw export), what the study left out,
 * and which AOIs share fixations now (`overlapReport`, worked out from the
 * current AOIs, never saved).
 */
export function sourceBlock(
  reads: readonly FileMetadataType[],
  inputs: DatasetSource['inputs'] | undefined,
  excluded: { trialsWithoutFixation: number; malformedTrials: number },
  overlaps: string[]
) {
  return {
    reads: reads.map(meta => readBlock(meta, inputs)),
    excluded: { trialsWithoutFixation: excluded.trialsWithoutFixation, malformedTrials: excluded.malformedTrials },
    overlaps,
  }
}
