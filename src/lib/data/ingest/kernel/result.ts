import type { DataType } from '$lib/data/types'
import type { WorkspaceLayoutItem } from '$lib/data/types'
import type { FileMetadataType, ParseSettings } from '../types'

/**
 * What an ingest job produces — either a freshly parsed dataset, or a
 * restored workspace (dataset + grid layout + original file metadata).
 *
 * The worker posts this envelope verbatim in its 'done' message; the
 * main-thread service applies it (dataset → default grid layout + success
 * metadata; workspace → stored layout + stored metadata).
 */
export type IngestResult =
  | {
      kind: 'dataset'
      data: DataType
      /** Parse settings of the last processed file (provenance display). */
      settings: ParseSettings
      /** The format each file was read as, in order: where time 0 is differs between formats. */
      formats?: string[]
      /** Non-fatal issues (e.g. dropped event contributions) for toasts. */
      warnings?: string[]
    }
  | {
      kind: 'workspace'
      version: number
      data: DataType
      gridItems?: WorkspaceLayoutItem[]
      fileMetadata?: FileMetadataType | null
      /** Stimulus reference media bytes from a `.gazeplotter.zip` archive,
          keyed by stimulus id. Blobs structured-clone by reference across the
          worker boundary — no byte copy. */
      mediaBlobs?: Record<number, Blob>
      /** Non-fatal issues from combining several workspaces, for toasts. */
      warnings?: string[]
    }
