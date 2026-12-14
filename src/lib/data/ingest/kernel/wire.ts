import type { DataType } from '$lib/data/types'
import { readAoiFile, writeAoiFile, type AoiFile } from '$lib/data/aois/aoiFile'
import { readLibraryOf, writeLibraryOf } from '$lib/data/libraries'
import type { LibraryFile } from '$lib/data/parts/library'
import { EventStore, readCells, readCovers, type EventsForm } from '$lib/data/events/store'
import { readRecipes, writeRecipes, type RecipesFile } from '$lib/data/events/intervals'
import { MediaTable, type MediaColumns } from '$lib/data/media/table'
import type { IngestResult } from './result'

/**
 * An ingest result as the worker posts it: the AOI table and the four
 * libraries travel in their file forms (a structured clone keeps typed
 * arrays but not a table's class), and the main thread reads them back
 * with the readers a workspace file uses. The event store travels in its
 * form, typed, channel parts as positions, and the interval recipes in the
 * channels library, as in a file. The media table travels as its columns
 * and is made again around them.
 */
type WireData = Omit<DataType, 'aois' | 'participants' | 'stimuli' | 'categories' | 'channels' | 'intervalRecipes' | 'events' | 'media'> & {
  media: MediaColumns
  events: EventsForm
  aois: AoiFile
  participants: LibraryFile
  stimuli: LibraryFile
  categories: LibraryFile
  channels: LibraryFile & { recipes: RecipesFile }
}
type Wire<T> = T extends { data: DataType } ? Omit<T, 'data'> & { data: WireData } : never
export type WireResult = Wire<IngestResult>

function toWireData({ intervalRecipes, ...data }: DataType): WireData {
  const channels = writeLibraryOf('channels', data.channels)
  return {
    ...data,
    // Media cross as their columns, ids and all.
    aois: writeAoiFile(data.aois, medium => medium),
    participants: writeLibraryOf('participants', data.participants).file,
    stimuli: writeLibraryOf('stimuli', data.stimuli).file,
    categories: writeLibraryOf('categories', data.categories).file,
    channels: { ...channels.file, recipes: writeRecipes(intervalRecipes, channels.partAt) },
    events: data.events.form(part => channels.partAt[part] ?? -1, false),
  }
}

function fromWireData(wire: WireData): DataType {
  const stimuli = readLibraryOf('stimuli', wire.stimuli)
  const channels = readLibraryOf('channels', wire.channels)
  const media = new MediaTable(wire.media)
  return {
    ...wire,
    aois: readAoiFile(wire.aois.json, wire.aois.tracks, stimuli.partIds, media),
    participants: readLibraryOf('participants', wire.participants),
    stimuli,
    categories: readLibraryOf('categories', wire.categories),
    channels,
    intervalRecipes: readRecipes(wire.channels.recipes, channels),
    events: storeOf(wire.events),
    media,
  }
}

/** The store from its form: the worker built it, so every row and part is taken as it is. */
function storeOf(form: EventsForm): EventStore {
  const all = () => true
  const entries = form.entries.flatMap(e => {
    const cells = readCells(e, all)
    const covers = cells && readCovers(e, cells, all)
    return cells && covers ? [{ ...cells, id: e.id, covers }] : []
  })
  return new EventStore(entries)
}

export function toWire(result: IngestResult): WireResult {
  return result.kind === 'dataset' ? { ...result, data: toWireData(result.data) } : { ...result, data: toWireData(result.data) }
}

export function fromWire(wire: WireResult): IngestResult {
  return wire.kind === 'dataset' ? { ...wire, data: fromWireData(wire.data) } : { ...wire, data: fromWireData(wire.data) }
}
