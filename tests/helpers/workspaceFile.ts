import { workspaceEntries } from '$lib/data/export/mappers/workspace'
import { workspaceZipFormat } from '$lib/data/ingest/formats/workspaceZip'
import type { IngestResult } from '$lib/data/ingest/kernel/result'
import type { FileMetadataType } from '$lib/data/ingest/types'
import type { DataType } from '$lib/data/types'
import type { LibraryFile } from '$lib/data/parts/library'
import type { EventsForm } from '$lib/data/events/store'
import { writeBlobZip, type ZipWriteEntry } from '$lib/data/zip/blobZip'

/** One evidence entry's descriptor in a saved workspace.json. */
export interface SavedDescriptor {
  path: string
  layout: string
  owner: Record<string, number>
  rows: number
  version: number
  columns: { name: string; type: string; unit: string; offset: number; size?: number }[]
}

/** The parts of a saved workspace.json the tests read and edit. */
export interface SavedWorkspaceJson {
  version: number
  data: {
    participants: LibraryFile
    stimuli: LibraryFile
    categories: LibraryFile
    channels: LibraryFile
    events: EventsForm
    flags?: unknown
    evidence: { entries: SavedDescriptor[] }
  }
  gridItems: unknown[]
}

/** A dataset as a saved `.gazeplotter` file (version 7 container, no media). */
export async function workspaceFile(
  data: DataType,
  gridItems: readonly unknown[] = [],
  reads: readonly FileMetadataType[] = [],
  name = 'study.gazeplotter'
): Promise<File> {
  const { blob } = await writeBlobZip(workspaceEntries(data, gridItems, reads).entries)
  return new File([blob], name)
}

/** Opens a `.gazeplotter` file as the app does. */
export async function openWorkspace(file: Blob): Promise<Extract<IngestResult, { kind: 'workspace' }>> {
  const ctx = { prompt: async () => '', reportBytes: () => {}, skipBytes: () => {} }
  const result = await workspaceZipFormat.read(file, ctx)
  if (result.kind !== 'workspace') throw new Error('not a workspace')
  return result
}

/** Saves and opens a dataset as the app does. */
export async function saveAndOpen(
  data: DataType,
  gridItems: readonly unknown[] = [],
  reads: readonly FileMetadataType[] = []
): Promise<Extract<IngestResult, { kind: 'workspace' }>> {
  return openWorkspace(await workspaceFile(data, gridItems, reads))
}

/**
 * A saved dataset's entries with some changed (as another writer, an older
 * or a newer GazePlotter, would leave them), zipped: `edit` takes the parsed
 * JSON of `workspace.json` and `aois/aois.json` and the entry list.
 */
export async function editedWorkspaceFile(
  data: DataType,
  edit: (files: { workspace: SavedWorkspaceJson; aois: Record<string, unknown>; entries: ZipWriteEntry[] }) => void,
  gridItems: readonly unknown[] = []
): Promise<File> {
  const { entries } = workspaceEntries(data, gridItems, [])
  const textOf = async (name: string): Promise<string> => {
    const entry = entries.find(e => e.name === name)
    if (!entry) throw new Error(`no ${name}`)
    return typeof entry.content === 'string' ? entry.content : await entry.content.text()
  }
  const workspace: SavedWorkspaceJson = JSON.parse(await textOf('workspace.json'))
  const aois: Record<string, unknown> = JSON.parse(await textOf('aois/aois.json'))
  const rest = entries.filter(e => e.name !== 'workspace.json' && e.name !== 'aois/aois.json')
  edit({ workspace, aois, entries: rest })
  const out: ZipWriteEntry[] = [
    { name: 'workspace.json', content: JSON.stringify(workspace), compress: true },
    { name: 'aois/aois.json', content: JSON.stringify(aois), compress: true },
    ...rest,
  ]
  const { blob } = await writeBlobZip(out)
  return new File([blob], 'study.gazeplotter')
}

/** The `workspace.json` a saved dataset holds, parsed. */
export async function savedWorkspaceJson(
  data: DataType,
  gridItems: readonly unknown[] = [],
  reads: readonly FileMetadataType[] = []
): Promise<SavedWorkspaceJson> {
  const entry = workspaceEntries(data, gridItems, reads).entries.find(e => e.name === 'workspace.json')
  if (!entry) throw new Error('no workspace.json')
  const text = typeof entry.content === 'string' ? entry.content : await entry.content.text()
  return JSON.parse(text)
}
