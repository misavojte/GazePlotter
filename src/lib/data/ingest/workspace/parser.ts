import type { JsonImportNewFormat } from '$lib/data/types'
import type { FileMetadataType } from '../types'
import type { WorkspaceLayoutItem } from '$lib/data/types'
import { runMigrations } from './migrations'
import { processAndValidateData } from './validator'
import { isStoredSegments } from './legacySegments'
import { isEvidenceJson } from '$lib/data/evidence/container'
import { CURRENT_SCHEMA_VERSION } from '$lib/data/types'
import { field } from '$lib/data/fields'

/**
 * A workspace written by a newer GazePlotter is refused before anything is
 * read: opening it would drop what this version does not know, and the next
 * save would write that loss over the user's file.
 */
export function refuseNewerWorkspace(rawParsed: unknown): void {
  const version = field(rawParsed, 'version')
  if (typeof version === 'number' && version > CURRENT_SCHEMA_VERSION) {
    throw new Error('Made with a newer GazePlotter. Update to open it.')
  }
}



/**
 * The file's records of its reads with the open report's lines among the
 * notes of the last read (the import report shows them, the next save keeps
 * them); a file whose last record is no successful read says them with the
 * migration notes instead.
 */
function withReport(reads: FileMetadataType[], notes: string[], report: string[]): { reads: FileMetadataType[]; warnings?: string[] } {
  const last = reads.at(-1)
  if (report.length > 0 && last?.status === 'success')
    return { reads: [...reads.slice(0, -1), { ...last, warnings: [...(last.warnings ?? []), ...report] }], ...(notes.length > 0 ? { warnings: notes } : {}) }
  const warnings = [...notes, ...report]
  return { reads, ...(warnings.length > 0 ? { warnings } : {}) }
}

/**
 * Processes a JSON file and returns both the data and grid items if available.
 *
 * @param fileContent - The content of the JSON file as a string
 * @returns Object containing the processed data and optional grid items
 * @throws Error if parsing or processing fails
 */
export function processJsonFileWithGrid(
  fileContent: string
): JsonImportNewFormat {
  return processWorkspaceObject(JSON.parse(fileContent))
}

/** {@link processJsonFileWithGrid} for an already-parsed workspace (the
 *  `.gazeplotter` reader reattaches stored segments first). */
export function processWorkspaceObject(rawParsed: unknown): JsonImportNewFormat {
  refuseNewerWorkspace(rawParsed)
  const payload = field(rawParsed, 'data')
  const segments = field(payload, 'segments')
  const evidence = field(payload, 'evidence')
  if (isStoredSegments(segments) || isEvidenceJson(evidence)) {
    throw new Error('This workspace keeps its data in a .gazeplotter file. Open that file instead.')
  }

  // Migrations isolate legacy support; validation then sees the modern shape.
  const modernData = runMigrations(rawParsed)

  return {
    version: modernData.version as JsonImportNewFormat['version'],
    data: processAndValidateData(modernData.data),
    // Absent gridItems stay absent: the ingest apply resolves the session's
    // default layout, so the fallback has exactly one owner.
    gridItems: modernData.gridItems as WorkspaceLayoutItem[] | undefined,
    ...withReport(Array.isArray(modernData.reads) ? (modernData.reads as FileMetadataType[]) : [], modernData.migrationNotes ?? [], modernData.migrationReport ?? []),
    ...(modernData.fromV6 ? { fromV6: true } : {}),
    ...(modernData.v6MediaEntries ? { v6MediaEntries: modernData.v6MediaEntries } : {}),
  }
}
