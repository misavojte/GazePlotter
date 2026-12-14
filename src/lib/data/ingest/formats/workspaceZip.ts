import type { WorkspaceFormatDefinition } from '../kernel/format'
import type { IngestResult } from '../kernel/result'
import { readBlobZip, readZipEntry, type ZipEntry } from '$lib/data/zip/blobZip'
import type { IngestContext } from '../kernel/context'
import { readMediaEntries } from '$lib/data/media/mediaEntries'
import { isStoredSegments, readLegacySegmentEntries } from '../workspace/legacySegments'
import { evidenceReportLine, isEntryDescriptor, isEvidenceJson, readEvidence } from '$lib/data/evidence/container'
import { unpackTracks } from '$lib/data/aois/tracks'
import { unpackMediaFrames } from '$lib/data/media/table'

/**
 * A saved GazePlotter workspace: `.gazeplotter` (workspace.json, the AOI
 * decisions in aois/aois.json, evidence entries named by their descriptors,
 * media; see `buildWorkspace` in `export/controller.ts`), a version 6
 * `.gazeplotter` (segment buffers as entries), or the older
 * `.gazeplotter.zip` (plain workspace.json plus media).
 *
 * Matched by either suffix, or by a `workspace.json` entry
 * in any other `.zip` (Pupil Cloud exports have none, so they still go to the
 * archive formats). A media entry that is missing or unreadable leaves only
 * that file without bytes (its rows stay; the ingest apply warns), never the
 * whole workspace.
 */
export const workspaceZipFormat: WorkspaceFormatDefinition = {
  kind: 'workspace',
  id: 'workspace-zip',
  displayName: 'GazePlotter workspace archive',
  matchesFileName: name => /\.gazeplotter(\.zip)?$/i.test(name),
  // A renamed copy (`study.gazeplotter (1).zip`, `study.zip`) is still ours
  // when it carries workspace.json.
  async matchesContent(file) {
    try {
      return (await readBlobZip(file)).has('workspace.json')
    } catch {
      return false
    }
  },

  read(file, ctx) {
    // A cut-off file has lost its end record; a damaged directory or entry
    // surfaces as an out-of-range read. Name both plainly.
    return readWorkspaceArchive(file, ctx).catch(error => {
      throw error instanceof RangeError || error?.message === 'Not a ZIP archive'
        ? new Error('Invalid workspace file: the archive is truncated or damaged')
        : error
    })
  },
}

/**
 * Progress over a workspace archive: its media entries are kept as slices,
 * never read, so they leave the total at once; every other entry counts its
 * stored bytes as it is read, and `done` counts the rest (headers and the
 * directory), so progress ends at the total.
 */
function archiveProgress(file: Blob, entries: ReadonlyMap<string, ZipEntry>, ctx: IngestContext) {
  const media = [...entries.values()].filter(e => e.name.startsWith('media/')).reduce((sum, e) => sum + e.compressedSize, 0)
  ctx.skipBytes(media)
  const counted = new Set<string>()
  let read = 0
  return {
    entry: (e: ZipEntry) => {
      if (counted.has(e.name) || e.name.startsWith('media/')) return
      counted.add(e.name)
      read += e.compressedSize
      ctx.reportBytes(e.compressedSize)
    },
    done: () => ctx.reportBytes(file.size - media - read, true),
  }
}

async function readWorkspaceArchive(file: Blob, ctx: IngestContext): Promise<IngestResult> {
  const entries = await readBlobZip(file)
  const progress = archiveProgress(file, entries, ctx)
  const entry = (e: ZipEntry) => {
    progress.entry(e)
    return readZipEntry(file, e)
  }
  const wsEntry = entries.get('workspace.json')
  if (!wsEntry) {
    throw new Error(
      'Not a GazePlotter workspace archive: workspace.json entry is missing'
    )
  }

  // Same lazy import as workspaceJson.ts: the migration chain pulls in the
  // metric library, which must stay out of the worker's startup chunk.
  const { processWorkspaceObject, refuseNewerWorkspace } = await import('../workspace/parser')
  const raw = JSON.parse(await (await entry(wsEntry)).text())
  // Before its entries are read: a newer layout may not read at all.
  refuseNewerWorkspace(raw)
  const bytes = async (name: string) => {
    const found = entries.get(name)
    return found ? (await entry(found)).arrayBuffer() : null
  }
  const blob = async (name: string) => {
    const found = entries.get(name)
    return found ? entry(found) : null
  }
  const payload = raw?.data
  const report: string[] = []
  if (payload && typeof payload === 'object') {
    // The AOI decisions are an entry of their own, with the outline table beside it.
    const aois = entries.get('aois/aois.json')
    if (aois) {
      const json = JSON.parse(await (await entry(aois)).text())
      const descriptor: unknown = json?.tracks
      const stored = isEntryDescriptor(descriptor) ? await bytes(descriptor.path) : null
      if (isEntryDescriptor(descriptor) && !stored) throw new Error('Invalid workspace file: the outline table is missing')
      if (json && typeof json === 'object') delete json.tracks
      payload.aois = { json, tracks: isEntryDescriptor(descriptor) && stored ? unpackTracks(descriptor, stored) : null }
    }
    // The videos' frame runs: their entry, named by its descriptor beside the media tables.
    if (isEntryDescriptor(payload.mediaFrames)) {
      const stored = await bytes(payload.mediaFrames.path)
      if (!stored) throw new Error('Invalid workspace file: the frame times of the videos are missing')
      payload.mediaFrames = unpackMediaFrames(payload.mediaFrames, stored)
    }
    if (isEvidenceJson(payload.evidence)) {
      const read = await readEvidence(payload.evidence, { bytes, blob })
      payload.evidence = read.evidence
      const line = evidenceReportLine(read.report)
      if (line) report.push(line)
    } else if (isStoredSegments(payload.segments)) {
      // Version 6: segment buffers are entries of their own; the migration converts them.
      payload.segments = await readLegacySegmentEntries(payload.segments, bytes)
    }
  }
  const result = processWorkspaceObject(raw)
  const warnings = [...(result.warnings ?? []), ...report]

  // Stored media entries come back as slices of the archive: no copy. A
  // version 6 file named them by stimulus: each file binds to its stimulus's entry.
  const { v6MediaEntries, ...opened } = result
  const mediaBlobs = await readMediaEntries(file, entries.values(), opened.data.media, v6MediaEntries ? f => v6MediaEntries[f] ?? -1 : undefined)
  progress.done()

  return { kind: 'workspace', ...opened, mediaBlobs, ...(warnings.length > 0 ? { warnings } : {}) }
}
