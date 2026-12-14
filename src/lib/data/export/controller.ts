import { type DataType } from '$lib/data/types'
import { reportProgress, type ExportProgress } from './progress'
import { writeBlobZip, type ZipWriteEntry } from '$lib/data/zip/blobZip'
import { mediaEntryName } from '$lib/data/media/mediaEntries'
import type { MediaFileStore } from '$lib/data/media/mediaStore.svelte'
import { generateScanGraph } from './mappers/scangraph'
import type { ScanpathEncoding } from '$lib/metrics/core/scanpathEncoding'
import { workspaceEntries } from './mappers/workspace'
import { batchCsvs, unifiedCsv, type ExportTable } from './mappers/utils'
import type { CsvFormatOptions } from './encoders/csv'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { WorkspaceLayoutItem } from '$lib/data/types'
import type { FileMetadataType } from '$lib/data/ingest/types'

/** The native workspace file extension. */
export const WORKSPACE_EXTENSION = '.gazeplotter'

/**
 * Make a user- or plot-derived string safe as a file name (download or zip
 * entry): strips path separators, reserved characters, and control characters,
 * then collapses whitespace.
 */
export function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[/\\:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length > 0 ? cleaned : 'untitled'
}

/** What a build produces. Delivery is the ExportService's job, through the
 *  session's `saveFile` embedding option. */
export type ExportPayload = { content: string | Blob; extension: string }

/**
 * Helper to package a batch of generated CSVs into a zip file with progress yielding.
 */
async function archiveBatch(
  batch: Array<{ fileName: string; content: Blob }>,
  zipFileName: string,
  onProgress?: ExportProgress
): Promise<Blob> {
  const entries: ZipWriteEntry[] = []
  const total = batch.length
  let count = 0
  const taken = new Set<string>()
  // Names that sanitise to the same entry, or differ only by case or Unicode normalisation form, are one file to extractors.
  const key = (s: string) => s.normalize('NFC').toLowerCase()

  for (const item of batch) {
    count++
    await reportProgress(onProgress, count, total, `Packaging ${item.fileName}`)
    const base = sanitizeFileName(`${item.fileName}_${zipFileName}`)
    let name = `${base}.csv`
    for (let n = 2; taken.has(key(name)); n++) name = `${base} (${n}).csv`
    taken.add(key(name))
    entries.push({ name, content: item.content })
  }

  await reportProgress(onProgress, total, total, 'Generating ZIP archive...')

  return (await writeBlobZip(entries)).blob
}

/**
 * Builds a tabular export: one unified CSV, or a ZIP of per-participant/stimulus
 * CSVs. `fileName` names the zip entries, not the delivered file; `kind`
 * prefixes the progress wording.
 */
export async function buildTabularExport(
  exportType: 'csv' | 'individual-csv',
  fileName: string,
  kind: '' | 'event ',
  table: () => ExportTable,
  csvOptions?: CsvFormatOptions,
  onProgress?: ExportProgress
): Promise<ExportPayload> {
  if (exportType === 'csv') {
    await reportProgress(onProgress, 0, 100, `Preparing ${kind}data...`)
    return { content: unifiedCsv(table(), csvOptions), extension: '.csv' }
  }
  await reportProgress(onProgress, 0, 100, `Generating individual ${kind}CSV files...`)
  const blob = await archiveBatch(batchCsvs(table(), csvOptions), fileName, onProgress)
  return { content: blob, extension: '.zip' }
}

/**
 * Builds a ScanGraph TXT file for a specific stimulus.
 */
export function buildScanGraph(
  engine: DataEngine,
  stimulusId: number,
  encoding: ScanpathEncoding
): ExportPayload {
  return {
    content: generateScanGraph(engine, stimulusId, encoding),
    extension: '.txt',
  }
}

/**
 * The workspace as one `.gazeplotter` file: a zip of a compact
 * `workspace.json`, `aois/aois.json`, the evidence entries, and one stored
 * `media/<file position>.<ext>` entry per media file with bytes (referenced,
 * not copied into memory). `skippedMedia` lists the files whose bytes could
 * not be read, by id.
 */
export async function buildWorkspace(
  data: DataType,
  layoutState: WorkspaceLayoutItem[],
  reads: readonly FileMetadataType[],
  files: Pick<MediaFileStore, 'getBlob'>
): Promise<{ content: Blob; extension: string; skippedMedia: number[] }> {
  const { entries, fileAt } = workspaceEntries(data, layoutState, reads)
  const idByEntry = new Map<string, number>()
  const { media } = data
  for (let id = 0; id < media.fileIds; id++) {
    const blob = files.getBlob(id)
    // A file whose bytes are missing keeps its row: it is written without an entry.
    if (!media.isFile(id) || !blob) continue
    const name = mediaEntryName(fileAt[id], media.fileName[id], media.fileMime[id])
    idByEntry.set(name, id)
    entries.push({ name, content: blob })
  }
  const { blob, skipped } = await writeBlobZip(entries)
  return {
    content: blob,
    extension: WORKSPACE_EXTENSION,
    skippedMedia: skipped.map(name => idByEntry.get(name)!),
  }
}
