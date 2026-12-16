import { describe, expect, it } from 'vitest'
import type { DataType } from '../src/lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfNames } from './helpers/libraryTables'
import { mediaTable, removeFile } from './helpers/media'
import { buildWorkspace } from '../src/lib/data/export/controller'
import { workspaceEntries } from '../src/lib/data/export/mappers/workspace'
import { workspaceZipFormat } from '../src/lib/data/ingest/formats/workspaceZip'
import { FORMAT_REGISTRY } from '../src/lib/data/ingest/formats/registry'
import { IngestJob } from '../src/lib/data/ingest/kernel/job'
import { blobSource } from '../src/lib/data/ingest/kernel/source'
import { ingest } from '../src/lib/data/ingest/ingest'
import { writeBlobZip } from '../src/lib/data/zip/blobZip'
import { workspaceJsonFormat } from '../src/lib/data/ingest/formats/workspaceJson'
import { MediaFileStore } from '../src/lib/data/media/mediaStore.svelte'
import { SHARED, writeMedia, type MediaTable } from '../src/lib/data/media/table'
import { NONE } from '../src/lib/data/parts/table'
import {
  mediaKindOf,
} from '$lib/data/media/stimulusMedia'

// Round trip through the native `.gazeplotter` file: workspace.json (the
// media files, media and mappings tables), the AOIs, the evidence entries
// and media/<file position>.<ext> entries, restored to the tables and Blobs
// by file id. Older `.gazeplotter.zip` files (plain JSON + media) open.

/** A 1920 x 1080 picture placed off the gaze origin, so the round trip covers its mapping. */
const PLACED = { stimulus: 0, name: 'scene.png', width: 1920, height: 1080, region: { x: 100, y: 50, width: 960, height: 540 } }

function createData(withMedia: boolean): DataType {
  return makeDataType([[[[0, 100, 0, 0]]]], {
    stimuli: tableOfNames(['Stimulus A']),
    participants: tableOfNames(['P1']),
    ...(withMedia ? { media: mediaTable([PLACED]) } : {}),
  }, { rows: [[['AOI 1', 'AOI 1', '#ff0000']]] })
}

/** What the tables hold, as the file writes them. */
const formOf = (media: MediaTable) => writeMedia(media).form

/** A version 6 workspace.json, as older `.gazeplotter.zip` files hold it. */
const v6With = (stimuliMedia: Record<number, unknown>, stimuli = [['Stimulus A', 'Stimulus A']]) => ({
  version: 6,
  data: {
    stimuli: { data: stimuli, orderVector: stimuli.map((_, i) => i) },
    participants: { data: [['P1', 'P1']], orderVector: [0] },
    participantsSelections: [],
    categories: { data: [['Fixation', 'Fixation', '#000000']], orderVector: [0] },
    noAoiTreatment: { color: '#cbd5e1', displayedName: 'No AOI' },
    isOrdinalOnly: false,
    metricInstances: [],
    aois: { data: stimuli.map(() => [['AOI 1', 'AOI 1', '#ff0000']]), orderVector: stimuli.map(() => [0]) },
    segments: stimuli.map(() => [[[0, 100, 0, 0]]]),
    stimuliMedia,
  },
  gridItems: [],
  fileMetadata: null,
})

/** Version 6 kept the placement and the video start on the file record. */
const V6_PICTURE = { kind: 'image', mimeType: 'image/png', fileName: 'scene.png', naturalWidth: 1920, naturalHeight: 1080, region: PLACED.region }

/** A blob's bytes; throws without one. */
async function bytesOf(blob: Blob | undefined): Promise<Uint8Array> {
  if (!blob) throw new Error('no bytes')
  return new Uint8Array(await blob.arrayBuffer())
}

const ingestCtx = { prompt: async () => '', reportBytes: () => {}, skipBytes: () => {} }

function storeWith(blob: Blob | null): MediaFileStore {
  const store = new MediaFileStore()
  if (blob) store.setBlob(0, blob)
  return store
}

async function openArchive(entries: { name: string; content: string | Blob; compress?: boolean }[]) {
  const { blob } = await writeBlobZip(entries)
  const name = 'study.gazeplotter.zip'
  const result = await new IngestJob([name], FORMAT_REGISTRY, ingestCtx).add(blobSource(name, blob))
  if (result?.kind !== 'workspace') throw new Error('expected workspace')
  return result
}

describe('workspace media round trip', () => {
  it('saves a .gazeplotter without media and reopens its segments exactly', async () => {
    const data = createData(false)
    const payload = await buildWorkspace(data, [], [], storeWith(null))
    expect(payload.extension).toBe('.gazeplotter')
    const result = await workspaceZipFormat.read(payload.content, ingestCtx)
    if (result.kind !== 'workspace') throw new Error('expected workspace')
    expect(result.data.media.isEmpty).toBe(true)
    expect(result.data.evidence.recordings).toEqual(data.evidence.recordings)
    expect(Array.from(result.data.evidence.segments.startUs)).toEqual(Array.from(data.evidence.segments.startUs))
    expect(Array.from(result.data.evidence.segments.endUs)).toEqual(Array.from(data.evidence.segments.endUs))
    expect(Array.from(result.data.evidence.given.label)).toEqual(Array.from(data.evidence.given.label))
  })

  it('opens a version 6 archive as the three tables, its entries rebound by the stimulus they were named after', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71])
    // Only the second stimulus has a picture: its entry is media/1.png, its file position 0.
    const v6 = v6With({ 1: V6_PICTURE }, [['Plain', 'Plain'], ['Stimulus A', 'Stimulus A']])
    const result = await openArchive([
      { name: 'workspace.json', content: JSON.stringify(v6), compress: true },
      { name: 'media/1.png', content: new Blob([bytes], { type: 'image/png' }) },
    ])
    const { media } = result.data
    expect(formOf(media)).toEqual({
      mediaFiles: [['scene.png', 'image/png', null]],
      media: [[1, -1, 0, 0, 1920, 1080, null, null]],
      mappings: [[1, -1, 100, 50, 960, 540, 'custom']],
    })
    expect(media.mediumAt(0, SHARED)).toBe(NONE)
    expect(await bytesOf(result.mediaBlobs?.[0])).toEqual(bytes)
  }, 20000)

  it('moves a version 6 video\'s placement and start onto its medium, its frame time assumed', async () => {
    const video = { kind: 'video', mimeType: 'video/mp4', fileName: 'screen.mp4', naturalWidth: 1280, naturalHeight: 720 }
    const open = async (record: Record<string, unknown>) =>
      (await openArchive([
        { name: 'workspace.json', content: JSON.stringify(v6With({ 0: record })), compress: true },
        { name: 'media/0.mp4', content: new Blob([new Uint8Array([0, 0, 0, 1])], { type: 'video/mp4' }) },
      ])).data.media
    const placed = await open({ ...video, region: { x: 10, y: 20, width: 640, height: 360 }, startOffset: 1500 })
    expect(formOf(placed)).toEqual({
      mediaFiles: [['screen.mp4', 'video/mp4', null]],
      media: [[0, -1, 0, 1_500_000, 1280, 720, null, 'assumed']],
      mappings: [[0, -1, 10, 20, 640, 360, 'custom']],
    })
    // No placement, no start: its own pixels at the gaze origin, from the start.
    const bare = await open(video)
    expect(formOf(bare).mappings).toBeUndefined()
    expect(bare.shown(0, NONE, null)).toMatchObject({ region: { x: 0, y: 0, width: 1280, height: 720 }, startUs: 0, timed: true, frameSource: 'assumed' })
  }, 20000)

  it('opens a version 6 workspace.json with its media rows and no bytes', async () => {
    const file = new File([JSON.stringify(v6With({ 0: V6_PICTURE }))], 'old.json')
    const { engine } = await ingest([file])
    if (!engine.metadata) throw new Error('no data')
    expect(formOf(engine.metadata.media)).toEqual({
      mediaFiles: [['scene.png', 'image/png', null]],
      media: [[0, -1, 0, 0, 1920, 1080, null, null]],
      mappings: [[0, -1, 100, 50, 960, 540, 'custom']],
    })
  })

  it('refuses a version 7 file holding pictures in the form of a test build', async () => {
    const data = createData(false)
    const { entries } = workspaceEntries(data, [], [])
    const json = entries.find(e => e.name === 'workspace.json')
    if (!json || typeof json.content !== 'string') throw new Error('no workspace.json')
    const saved = JSON.parse(json.content)
    saved.data.stimuliMedia = { 0: { kind: 'image', mimeType: 'image/png', fileName: 's.png', naturalWidth: 1, naturalHeight: 1 } }
    const { blob } = await writeBlobZip(entries.map(e => (e === json ? { ...e, content: JSON.stringify(saved) } : e)))
    await expect(workspaceZipFormat.read(blob, ingestCtx)).rejects.toThrow(/form of a test build/)
  })

  it('saves a .gazeplotter with media and reopens it byte for byte', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4])
    const data = createData(true)
    const payload = await buildWorkspace(data, [], [], storeWith(new Blob([bytes], { type: 'image/png' })))
    expect(payload.extension).toBe('.gazeplotter')
    expect(payload.content).toBeInstanceOf(Blob)
    expect(payload.skippedMedia).toEqual([])

    const result = await workspaceZipFormat.read(payload.content, ingestCtx)
    if (result.kind !== 'workspace') throw new Error('expected workspace')

    expect(formOf(result.data.media)).toEqual(formOf(data.media))
    const blob = result.mediaBlobs?.[0]
    expect(blob).toBeInstanceOf(Blob)
    expect(await bytesOf(blob)).toEqual(bytes)
    expect(blob?.type).toBe('image/png')
    // Saved again, the same workspace.json, its save time aside.
    const saved = (d: DataType) => {
      const entry = workspaceEntries(d, [], []).entries.find(e => e.name === 'workspace.json')
      const { exportedAt: _at, ...rest } = JSON.parse(typeof entry?.content === 'string' ? entry.content : '{}')
      return rest
    }
    expect(saved(result.data)).toEqual(saved(data))
  })

  it('writes live files only, at their positions, and a gap in the ids moves no entry', async () => {
    // File 0 removed: file 1 is written at position 0, as media/0.png.
    const two = mediaTable([{ stimulus: 0, width: 10, height: 10 }, { stimulus: 0, recording: 0, name: 'own.png', width: 20, height: 20 }])
    const media = two.apply(removeFile(two, 0))
    const { form, fileAt } = writeMedia(media)
    expect(Array.from(fileAt)).toEqual([-1, 0])
    expect(form.mediaFiles).toEqual([['own.png', 'image/png', null]])
    expect(form.media).toEqual([
      [0, -1, -1, 0, 10, 10, null, null],
      [0, 0, 0, 0, 20, 20, null, null],
    ])
    const store = new MediaFileStore()
    store.setBlob(1, new Blob([new Uint8Array([7])], { type: 'image/png' }))
    const data = { ...createData(false), media }
    const result = await workspaceZipFormat.read((await buildWorkspace(data, [], [], store)).content, ingestCtx)
    if (result.kind !== 'workspace') throw new Error('expected workspace')
    expect(result.data.media.fileName).toEqual(['own.png'])
    expect(await bytesOf(result.mediaBlobs?.[0])).toEqual(new Uint8Array([7]))
  })

  it('leaves out an unreadable file and reports it', async () => {
    const unreadable = new Blob([new Uint8Array([1])], { type: 'image/png' })
    unreadable.stream = () => {
      throw new DOMException('moved', 'NotReadableError')
    }
    const payload = await buildWorkspace(createData(true), [], [], storeWith(unreadable))
    expect(payload.skippedMedia).toEqual([0])

    const result = await workspaceZipFormat.read(payload.content, ingestCtx)
    if (result.kind !== 'workspace') throw new Error('expected workspace')
    expect(result.mediaBlobs).toEqual({})
  })

  it('keeps the row of a file whose bytes are missing', async () => {
    const payload = await buildWorkspace(createData(true), [], [], storeWith(null))
    const result = await workspaceZipFormat.read(payload.content, ingestCtx)
    if (result.kind !== 'workspace') throw new Error('expected workspace')
    // The ingest apply names the file without bytes.
    expect(result.mediaBlobs).toEqual({})
    expect(formOf(result.data.media)).toEqual(formOf(createData(true).media))
  })

  it('opens a renamed archive by its content, and leaves other zips to the archive formats', async () => {
    const payload = await buildWorkspace(
      createData(true),
      [],
      [],
      storeWith(new Blob([new Uint8Array([1, 2])], { type: 'image/png' }))
    )
    const archive = payload.content
    expect(await workspaceZipFormat.matchesContent!(archive)).toBe(true)
    const { blob: other } = await writeBlobZip([{ name: 'sections.csv', content: 'a,b' }])
    expect(await workspaceZipFormat.matchesContent!(other)).toBe(false)
    expect(await workspaceZipFormat.matchesContent!(new Blob(['not a zip']))).toBe(false)

    const name = 'study.gazeplotter (1).zip'
    const job = new IngestJob([name], FORMAT_REGISTRY, ingestCtx)
    const result = await job.add(blobSource(name, archive))
    expect(result?.kind).toBe('workspace')
    if (result?.kind !== 'workspace') throw new Error('expected workspace')
    expect(result.mediaBlobs?.[0]).toBeInstanceOf(Blob)
  }, 20000)

  it('classifies media files by mime with extension fallback', () => {
    const f = (name: string, type: string) => new File([], name, { type })
    expect(mediaKindOf(f('a.png', 'image/png'))).toBe('image')
    expect(mediaKindOf(f('a.mp4', 'video/mp4'))).toBe('video')
    expect(mediaKindOf(f('a.mov', ''))).toBe('video')
    expect(mediaKindOf(f('a.webp', ''))).toBe('image')
    expect(mediaKindOf(f('a.csv', 'text/csv'))).toBe(null)
    expect(mediaKindOf(f('a.csv', ''))).toBe(null)
  })

  it('workspace archives claim only the .gazeplotter.zip suffix', () => {
    expect(workspaceZipFormat.matchesFileName('study.gazeplotter.zip')).toBe(true)
    expect(workspaceZipFormat.matchesFileName('STUDY.GazePlotter.Zip')).toBe(true)
    expect(workspaceZipFormat.matchesFileName('pupil-export.zip')).toBe(false)
    expect(workspaceJsonFormat.matchesFileName('study.gazeplotter.zip')).toBe(false)
  })
})
