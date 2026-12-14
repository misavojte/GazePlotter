import type { DataType } from '$lib/data/types'
import type { WorkspaceLayoutItem } from '$lib/data/types'
import type { FileMetadataType, ParseSettings } from '../types'
import type { ReadMediaFile } from '$lib/data/media/mediaChange'
import type { AoiFileRead } from '$lib/data/aois/aoiFiles'
import type { Rect } from '$lib/data/media/mediaAlignment'

/**
 * A screen's picture or video as a format read it: the file by its path in
 * the upload, never its bytes. The main thread holds every uploaded File
 * and resolves the path to it, so a recording several screens show is one
 * File there, whatever a browser does to a Blob sent between threads.
 */
export type ScreenFileRead = Omit<ReadMediaFile, 'blob'> & { path: string }

/**
 * What one screen shows, read beside a dataset by a format that knows it
 * (a BeGaze experiment folder): the screen by names, the stimulus's for
 * everyone (`participant` null) or one participant's own, with its picture
 * or video and its AOIs. The main thread resolves the names and the file's
 * path once the dataset is applied and plans them as dropped screen files
 * are planned.
 */
export interface ScreenRead {
  stimulus: string
  participant: string | null
  file: ScreenFileRead | null
  aois: AoiFileRead | null
  /** Where the picture or video sat on the screen, gaze coordinates, for everyone's screen; null where its own pixels are the gaze coordinates or the format does not say. */
  region: Rect | null
}

/**
 * A file a read took in, by its path in the upload (`gaze.csv`, or
 * `BEGAZE_URBANPLANNER/Events/P01.bin` in a folder), with its size on disk.
 */
export interface ReadFile {
  name: string
  bytes: number
}

/**
 * What an ingest job produces — either a freshly parsed dataset, or a
 * restored workspace (dataset + grid layout + the records of its reads).
 *
 * The worker posts this envelope verbatim in its 'done' message; the
 * main-thread service applies it (dataset → default grid layout + success
 * record; workspace → stored layout + stored records).
 */
export type IngestResult =
  | {
      kind: 'dataset'
      data: DataType
      /** Parse settings of the last processed file (provenance display). */
      settings: ParseSettings
      /** The format each file was read as, in order: where time 0 is differs between formats. */
      formats?: string[]
      /** Non-fatal parse notes (e.g. dropped event contributions): said once the
       *  load finishes and kept in the new record's notes. */
      warnings?: string[]
      /** Lines for the import report only, never toasts: what the twin rule joined and kept apart. */
      report?: string[]
      /** What the screens show, by names: empty for formats that do not say. */
      screens: ScreenRead[]
      /** The files read, in order: a folder's only those its format read. Their sizes are the progress total. */
      files: ReadFile[]
      /** Input bytes the parsers took in, counted as they read: the sum of `files` when all was read. */
      bytesRead: number
    }
  | {
      kind: 'workspace'
      version: number
      data: DataType
      gridItems?: WorkspaceLayoutItem[]
      /** The records of the reads the study was made from, oldest first. */
      reads: FileMetadataType[]
      /** Picture and video bytes from a `.gazeplotter.zip` archive,
          keyed by media file id. Blobs structured-clone by reference across the
          worker boundary — no byte copy. */
      mediaBlobs?: Record<number, Blob>
      /** Non-fatal notes from opening the file, combining several workspaces or
       *  reading recordings added to it: said once the load finishes. */
      warnings?: string[]
      /** A file was version 6 or older: the load says the AOI overlap note once (`v6OverlapNote`). */
      fromV6?: boolean
      /**
       * Recordings uploaded with the study and added to it: the files read,
       * how they were read, the input bytes the parsers took, the participants
       * new to the study, and the twin rule's report lines for them.
       */
      appended?: { files: ReadFile[]; settings: ParseSettings; formats: string[]; bytesRead: number; participants: number; report: string[] }
    }
