import { type DataType, CURRENT_SCHEMA_VERSION } from '$lib/data/types'
import { writeLibraryOf } from '$lib/data/libraries'
import { writeRecipes } from '$lib/data/events/intervals'
import { writeColumns } from '$lib/data/variables/file'
import { evidenceEntries } from '$lib/data/evidence/container'
import { writeAoiFile } from '$lib/data/aois/aoiFile'
import { TRACKS_PATH, packTracks } from '$lib/data/aois/tracks'
import { MEDIA_FRAMES_PATH, writeMedia } from '$lib/data/media/table'
import type { FileMetadataType } from '$lib/data/ingest/types'
import type { ZipWriteEntry } from '$lib/data/zip/blobZip'
import { encodeJson, wrapProjectPayload } from '../encoders/json'

/**
 * The workspace as the entries of a `.gazeplotter` container (version 7):
 * `workspace.json` (decisions, layout, the records of the reads the study
 * was made from, the evidence's records and the
 * descriptors of its entries; the four named libraries as items by position
 * and parts as `[item position, name]`, the channels' interval recipes and
 * the participants' variables in their library, the event store's import entries as columns, parts by
 * position; interval occurrences are derived and never written), `aois/aois.json` (the AOI decisions, by name
 * and position), `aois/tracks/outlines.bin` (the outline table, when there
 * are outlines) and the evidence entries the descriptors name. The media
 * tables ride in `workspace.json` (`MediaForm`), the videos' frame runs in
 * `media/frames.bin`; the files' bytes are added by the caller, at the
 * positions `fileAt` gives.
 */
export function workspaceEntries(
  data: DataType,
  gridItems: readonly unknown[],
  reads: readonly FileMetadataType[]
): { entries: ZipWriteEntry[]; fileAt: Int32Array } {
  const { evidence, aois, events, participants, participantsVariables, stimuli, categories, channels, intervalRecipes, media, ...rest } = data
  const { form, fileAt, mediumAt, frames } = writeMedia(media)
  const { json, entries } = evidenceEntries(evidence)
  const channelFile = writeLibraryOf('channels', channels)
  const participantFile = writeLibraryOf('participants', participants)
  const libraries = {
    participants: participantsVariables.next > 1 ? { ...participantFile.file, variables: writeColumns(participantsVariables, participantFile.partAt) } : participantFile.file,
    stimuli: writeLibraryOf('stimuli', stimuli).file,
    categories: writeLibraryOf('categories', categories).file,
    channels: intervalRecipes.size > 0 ? { ...channelFile.file, recipes: writeRecipes(intervalRecipes, channelFile.partAt) } : channelFile.file,
    // Every import entry as it was (what counts, intervals included, is derived on load), channel parts by position.
    events: events.form(part => channelFile.partAt[part] ?? -1, true),
  }
  // The stamped version is sourced from the same constant the migration
  // ceiling uses, so the stamp matches the shape written.
  const payload = wrapProjectPayload(
    { data: { ...rest, ...libraries, ...form, evidence: json }, gridItems, reads },
    CURRENT_SCHEMA_VERSION
  )
  const file = writeAoiFile(aois, medium => mediumAt[medium] ?? -1)
  const tracks = file.tracks.part.length > 0 ? packTracks(file.tracks) : null
  return {
    entries: [
      { name: 'workspace.json', content: encodeJson(payload, false), compress: true },
      { name: 'aois/aois.json', content: encodeJson(tracks ? { ...file.json, tracks: tracks.descriptor } : file.json, false), compress: true },
      ...(tracks ? [{ name: TRACKS_PATH, content: tracks.bytes, compress: true }] : []),
      ...(frames ? [{ name: MEDIA_FRAMES_PATH, content: frames, compress: true }] : []),
      ...entries,
    ],
    fileAt,
  }
}
