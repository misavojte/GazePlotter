import { writeAoiFile } from '$lib/data/aois/aoiFile'
import { describe, expect, it } from 'vitest'
import { processAndValidateData } from '$lib/data/ingest/workspace/validator'
import { processJsonFileWithGrid } from '$lib/data/ingest/workspace/parser'
import { readLegacySegmentEntries } from '$lib/data/ingest/workspace/legacySegments'
import { workspaceZipFormat } from '$lib/data/ingest/formats/workspaceZip'
import { writeBlobZip } from '$lib/data/zip/blobZip'
import { isTobiiAoiFile, readTobii } from '$lib/data/aois/aoiFiles'
import type { RawIngestPayload } from '$lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { channelsOfRows, tableOfNames } from './helpers/libraryTables'
import { writeLibraryOf } from '$lib/data/libraries'

// An overnight fuzzer found damaged workspace files that crashed the importer
// with the engine's TypeError or RangeError. Each case below is one signature
// family; the importer now refuses them all under one message prefix.

const invalid = /^Invalid workspace file: /

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>

// As a file holds it: the libraries as items and parts, the event store as columns, the AOIs as `aois.json`.
function payload(tamper: (data: Raw) => void): RawIngestPayload {
  const dataset = makeDataType([[[[0, 100, 0, 0]]], [[[0, 80, 0, 0]]]], { categories: tableOfNames(['Fixation', 'Saccade'], ['#000000', '#888888']) })
  const { channels, events } = channelsOfRows([[['Click', 'Click', '#888']], []], [[[[10, 0]]], []])
  const data: Raw = {
    ...dataset,
    aois: writeAoiFile(dataset.aois, medium => medium).json,
    participants: writeLibraryOf('participants', dataset.participants).file,
    stimuli: writeLibraryOf('stimuli', dataset.stimuli).file,
    categories: writeLibraryOf('categories', dataset.categories).file,
    channels: writeLibraryOf('channels', channels).file,
    events: JSON.parse(JSON.stringify(events.form(part => part, true))),
  }
  tamper(data)
  return data as RawIngestPayload
}

/** A version 6 file's payload: name rows, and the segments nested. */
const v6 = (segments: unknown, tamper: (data: Raw) => void = () => {}) => {
  const { evidence: _evidence, participants: _p, stimuli: _s, categories: _c, channels: _ch, events: _e, ...rest } = payload(() => {})
  const data: Raw = {
    ...rest,
    stimuli: { data: [['S0', 'S0'], ['S1', 'S1']], orderVector: [] },
    participants: { data: [['P0', 'P0']], orderVector: [] },
    categories: { data: [['Fixation', 'Fixation', '#000000']], orderVector: [] },
    segments,
  }
  tamper(data)
  return JSON.stringify({ version: 6, data })
}

const refuses = (tamper: (data: Raw) => void) =>
  expect(() => processAndValidateData(payload(tamper))).toThrow(invalid)

describe('damaged workspace files are refused with a clear message', () => {
  it('accepts an intact payload', () => {
    expect(() => processAndValidateData(payload(() => {}))).not.toThrow()
  })

  it('refuses a top-level container that is not an object', () => {
    refuses(d => (d.participants = 'x'))
    refuses(d => (d.stimuli = true))
    // An older file runs through the migration chain first, which refuses the primitive.
    expect(() => processJsonFileWithGrid(v6([[[[0, 100, 0]]], [[[0, 80, 0]]]], d => (d.categories = 7)))).toThrow(invalid)
  })

  it('refuses a missing or empty container', () => {
    refuses(d => delete d.aois)
    refuses(d => (d.aois = {}))
    refuses(d => delete d.aois.file)
  })

  it('refuses an item or part that is not a name or a position', () => {
    refuses(d => (d.categories.items[0] = [5, '#000']))
    refuses(d => (d.categories.items[1] = 'Saccade'))
    refuses(d => (d.participants.items[0] = ['P0', '#000']))
    refuses(d => (d.participants.parts[0][0] = 'P0'))
    refuses(d => (d.stimuli.parts[0][1] = 7))
    refuses(d => (d.stimuli.items = [...d.stimuli.items, d.stimuli.items[0]]))
    refuses(d => (d.channels.parts = [[[3, 'Click']]]))
    refuses(d => (d.aois.file[0][1] = 3))
    refuses(d => (d.aois.file[0] = 9))
    refuses(d => (d.aois.catalog[0] = []))
    refuses(d => (d.aois.except = [[9, 0, 0]]))
  })

  it('refuses a fixation type joined with another', () => {
    refuses(d => (d.categories.parts = [[0, 0]]))
  })

  it('refuses events that are not entries of columns or name nothing', () => {
    refuses(d => (d.events = 5))
    refuses(d => (d.events.entries = null))
    refuses(d => (d.events.entries[0] = [7]))
    refuses(d => (d.events.entries = [d.events.entries[0], d.events.entries[0]]))
    refuses(d => (d.events.entries[0].part = [4]))
    refuses(d => (d.events.entries[0].stimulus = [3]))
    refuses(d => (d.events.entries[0].participant = [1]))
    refuses(d => (d.events.entries[0].start = [0, 1]))
  })

  it('refuses a primitive where a container or a segment list belongs', () => {
    refuses(d => (d.channels = 7))
    // Nested segments are an older file's: the migration chain reads them.
    expect(() => processJsonFileWithGrid(v6(['x', [[[0, 80, 0]]]]))).toThrow(invalid)
    expect(() => processJsonFileWithGrid(v6([[5], [[[0, 80, 0]]]]))).toThrow(invalid)
    expect(() => processJsonFileWithGrid(v6([[[[0, 100, 0]]], [[[0, 80, 0]]]], d => (d.eventData = { data: 'x' })))).toThrow(invalid)
  })

  it('names the damaged field in plain words', () => {
    expect(() => processAndValidateData(payload(d => (d.stimuli = 'x')))).toThrow(
      'Invalid workspace file: stimuli is not a list of items and the names they are made from'
    )
    expect(() => processJsonFileWithGrid(v6([[[[0, 100, 0]]], [[[0, 80, 0]]]], d => (d.participants.data[0] = [1])))).toThrow(
      'Invalid workspace file: participants.data is not a list of name rows'
    )
  })

  it('refuses a truncated segment entry instead of a RangeError', async () => {
    const marker = {
      stored: 'entries' as const,
      maxParticipants: 1,
      stimuliCount: 1,
      hasSpatialData: false,
    }
    const read = (name: string) =>
      Promise.resolve(new ArrayBuffer(name.endsWith('indexTable') ? 7 : 8))
    await expect(readLegacySegmentEntries(marker, read)).rejects.toThrow(
      'Invalid workspace file: the segments/indexTable entry is truncated'
    )
  })

  it('refuses a damaged archive instead of a DataView RangeError', async () => {
    const { blob } = await writeBlobZip([{ name: 'workspace.json', content: '{}' }])
    const bytes = new Uint8Array(await blob.arrayBuffer())
    // The end record's central directory offset now points past the file.
    new DataView(bytes.buffer).setUint32(bytes.length - 6, 0xfffffff0, true)
    const ctx = { prompt: async () => '', reportBytes: () => {}, skipBytes: () => {} }
    await expect(workspaceZipFormat.read(new Blob([bytes]), ctx)).rejects.toThrow(
      'Invalid workspace file: the archive is truncated or damaged'
    )
  })
})

describe('a workspace from a newer GazePlotter', () => {
  const newer = 'Made with a newer GazePlotter. Update to open it.'
  const ctx = { prompt: async () => '', reportBytes: () => {}, skipBytes: () => {} }

  it('is refused as a .json, before anything is migrated', () => {
    expect(() => processJsonFileWithGrid(JSON.stringify({ version: 8, data: payload(() => {}) }))).toThrow(newer)
  })

  it('is refused as a .gazeplotter, before its entries are read', async () => {
    // Its evidence names an entry this archive lacks: reading it would fail first.
    const json = JSON.stringify({ version: 8, data: { evidence: { entries: 'missing' } } })
    const { blob } = await writeBlobZip([{ name: 'workspace.json', content: json }])
    await expect(workspaceZipFormat.read(blob, ctx)).rejects.toThrow(newer)
  })

  it('opens at the current version', () => {
    expect(() => processJsonFileWithGrid(JSON.stringify({ version: 7, data: payload(() => {}) }))).not.toThrow(newer)
  })
})

describe('damaged Tobii AOI files', () => {
  const frame = (active: boolean, seconds: number) => ({
    IsActive: active,
    Seconds: seconds,
    Vertices: [{ X: 0, Y: 0 }, { X: 10, Y: 0 }, { X: 10, Y: 10 }, { X: 0, Y: 10 }],
  })
  const aoi = { Red: 0, Green: 0, Blue: 0, Name: 'a', Tags: [], KeyFrames: { 0: frame(true, 0), 1: frame(false, 1) } }
  const file = (aois: Record<number, unknown>) => ({ Tags: [], Media: {}, Version: 0, Aois: aois })

  it('is not claimed when the first AOI or key frame is not an object', () => {
    expect(isTobiiAoiFile(file({ 0: null }))).toBe(false)
    expect(isTobiiAoiFile(file({ 0: { ...aoi, KeyFrames: { 0: 0 } } }))).toBe(false)
    expect(isTobiiAoiFile(file({ 0: aoi }))).toBe(true)
  })

  it('reads past a later AOI that is not an object, and leaves out one whose key frame cannot be read, saying why', () => {
    const read = readTobii(file({ 0: aoi, 1: null, 2: { ...aoi, Name: 'b', KeyFrames: { 0: frame(true, 0), 1: { ...frame(true, 1), Seconds: 'x' } } } }))
    expect(read.outlines.map(o => o.name)).toEqual(['a'])
    expect(read.left).toEqual([{ name: 'b', why: 'a key frame that cannot be read' }])
  })
})
