import { PART_ROW, readLibrary, writeLibrary, type ItemIds, type LibraryFile } from './parts/library'
import type { PartTable } from './parts/table'

/**
 * The four named libraries besides the AOIs, each a part table on the
 * dataset under its key: participants and stimuli (the data's axes),
 * eye-movement types, and event channels. The AOIs are a part table too,
 * with their own columns (`$lib/data/aois/table`).
 */
export type LibraryKey = 'participants' | 'stimuli' | 'categories' | 'channels'

/** A channel part read from an imported file. */
export const CHANNEL_IMPORTED = 0
/** A channel part the event library derived from start and end events (Create intervals). */
export const CHANNEL_INTERVAL = 1

export interface LibraryShape {
  kinds: readonly number[]
  coloured: boolean
  ids: ItemIds
}

export const LIBRARIES: Record<LibraryKey, LibraryShape> = {
  participants: { kinds: [PART_ROW], coloured: false, ids: 'lead' },
  stimuli: { kinds: [PART_ROW], coloured: false, ids: 'lead' },
  categories: { kinds: [PART_ROW], coloured: true, ids: 'lead' },
  channels: { kinds: [CHANNEL_IMPORTED, CHANNEL_INTERVAL], coloured: true, ids: 'free' },
}

export const LIBRARY_KEYS: readonly LibraryKey[] = ['participants', 'stimuli', 'categories', 'channels']

/** A library's table as its file form, and where each live part lands. */
export const writeLibraryOf = (key: LibraryKey, table: PartTable): { file: LibraryFile; partAt: Int32Array } =>
  writeLibrary(table, LIBRARIES[key].kinds, LIBRARIES[key].coloured)

/** A library's table from its file form; throws on a damaged one. */
export const readLibraryOf = (key: LibraryKey, value: unknown): PartTable => {
  const { kinds, coloured, ids } = LIBRARIES[key]
  return readLibrary(value, kinds, coloured, ids, key)
}
