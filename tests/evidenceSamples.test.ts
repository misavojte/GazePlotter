import { afterEach, describe, expect, it, vi } from 'vitest'
import { SampleBuffers, hasSampleColumn, readSamples, type PackedSamples, type SampleColumn } from '$lib/data/evidence/samples'
import { evidenceEntries, readEvidence } from '$lib/data/evidence/container'
import type { DataType } from '$lib/data/types'
import type { SampleRecord } from '$lib/data/evidence/types'
import { readBlobZip, readZipEntry, writeBlobZip } from '$lib/data/zip/blobZip'
import { ingest } from '$lib/data/ingest/ingest'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfNames } from './helpers/libraryTables'
import { editedWorkspaceFile, openWorkspace, workspaceFile } from './helpers/workspaceFile'

// Gaze samples as evidence: one encoded entry per recording (each column
// its own deflate stream of byte planes of bit-pattern differences), held as a Blob, saved as a
// stored entry and opened as a slice of the file, read a few columns at a time.

const DISPLAY = { corners: [0, 0, 0, 510, 0, 0, 0, 290, 0], widthPx: 1920, heightPx: 1080 }
const F32: SampleColumn[] = ['lx', 'ly', 'rx', 'ry', 'lox', 'loy', 'loz', 'rox', 'roy', 'roz', 'lp', 'rp']

/** `rows` samples of both eyes at 300 Hz, with origins and pupils; every 10th left sample invalid. */
function bothEyes(rows: number, buffers = new SampleBuffers()): Promise<PackedSamples> {
  buffers.begin(rows, 'both', true, true)
  for (let i = 0; i < rows; i++) {
    buffers.timeUs[i] = 1_000_000 + i * 3333
    buffers.lx[i] = i % 10 === 0 ? Number.NaN : 100 + i
    buffers.ly[i] = 200 + i
    buffers.rx[i] = 110 + i
    buffers.ry[i] = 210 + i
    buffers.lox[i] = -30
    buffers.loy[i] = 0
    buffers.loz[i] = 600
    buffers.rox[i] = 30
    buffers.roy[i] = 0
    buffers.roz[i] = 600
    buffers.lp[i] = 3
    buffers.rp[i] = 3.1
  }
  return buffers.pack(300, DISPLAY)
}

const withSamples = (data: DataType, recording: number, packed: PackedSamples): DataType => {
  const record: SampleRecord = { recording, importRecord: null, ...packed }
  return { ...data, evidence: { ...data.evidence, samples: [...data.evidence.samples, record] } }
}

const study = () => makeDataType([[[[0, 100, 0]], [[0, 80, 0]]]], { participants: tableOfNames(['P1', 'P2']) })

/** The bit patterns of a column, as 32-bit words. */
const bits = (values: Float64Array | Float32Array): number[] => Array.from(new Uint32Array(values.buffer, values.byteOffset, values.byteLength / 4))

afterEach(() => vi.restoreAllMocks())

describe('encoded samples', () => {
  it('lay the columns one stream after another, smaller than their 56 bytes a sample', async () => {
    const packed = await bothEyes(1000)
    expect(packed.columns.map(c => c.name)).toEqual(['timeUs', 'lx', 'ly', 'lox', 'loy', 'loz', 'lp', 'rx', 'ry', 'rox', 'roy', 'roz', 'rp'])
    packed.columns.forEach((c, i) => expect(c.offset).toBe(i === 0 ? 0 : packed.columns[i - 1].offset + packed.columns[i - 1].size))
    const last = packed.columns[packed.columns.length - 1]
    expect(packed.bytes.size).toBe(last.offset + last.size)
    expect(packed.bytes.size).toBeLessThan(56 * 1000 * 0.2)
    const one = new SampleBuffers()
    one.begin(1000, 'right', false, false)
    const bare = await one.pack(60, null)
    expect(bare.columns.map(c => c.name)).toEqual(['timeUs', 'rx', 'ry'])
  })

  it.each([0, 1, 2, 7, 1001, 4099])('round-trip %i samples bit exact: random patterns, NaN payloads, -0, subnormals, infinities, wrapping differences', async rows => {
    const buffers = new SampleBuffers()
    buffers.begin(rows, 'both', true, true)
    let seed = 12345
    const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0)
    // Times in order: special values of both signs, then random 64-bit patterns (NaN left out: refused as out of order), sorted.
    const special = [-Infinity, -Number.MAX_VALUE, -1e6, -5e-324, -0, 0, 5e-324, 2.2250738585072014e-308, 0.1, 0.30000000000000004, 1e6 + 1 / 3, 2 ** 53, 2 ** 53 + 2, Number.MAX_VALUE, Infinity]
    const pattern = new Float64Array(1)
    const halves = new Uint32Array(pattern.buffer)
    const times: number[] = []
    while (times.length < Math.max(0, rows - special.length)) {
      halves[0] = next()
      halves[1] = next()
      if (!Number.isNaN(pattern[0])) times.push(pattern[0])
    }
    const all = [...special.slice(0, rows), ...times].sort((x, y) => x - y)
    for (let i = 0; i < rows; i++) buffers.timeUs[i] = all[i]
    // Every f32 column: random bit patterns, with quiet and signalling NaN payloads of both signs, both zeros,
    // subnormals, infinities, the largest finite values, and neighbours whose difference wraps (0xffffffff then 0, 1).
    const words32 = [0x7fc00001, 0xffc12345, 0x7f800001, 0xff800001, 0x7fbfffff, 0x80000000, 0x00000000, 0x00000001, 0x807fffff, 0x7f800000, 0xff800000, 0x7f7fffff, 0xff7fffff, 0xffffffff, 0x00000000, 0xffffffff, 0x00000001, 0x80000000, 0x7fffffff]
    for (const name of F32) {
      const words = new Uint32Array(buffers.column(name).buffer, 0, rows)
      for (let i = 0; i < rows; i++) words[i] = i < words32.length ? words32[(i + name.length) % words32.length] : next()
    }
    const bitsOf = new Map(F32.map(name => [name, bits(buffers.column(name).subarray(0, rows))]))
    const expected = { timeUs: bits(buffers.timeUs.subarray(0, rows)), columns: [...bitsOf.values()] }
    const record: SampleRecord = { recording: 0, importRecord: null, ...(await buffers.pack(300, DISPLAY)) }
    // Too few rows to hold one valid eye position: the eye columns are blank, so not kept.
    const held = F32.filter(name => hasSampleColumn(record, name))
    expect(held.length).toBe(rows > 2 ? F32.length : 6)
    expected.columns = held.map(name => bitsOf.get(name) ?? [])
    const read = await readSamples(record, held)
    expect(bits(read.timeUs)).toEqual(expected.timeUs)
    read.columns.forEach((column, i) => expect(bits(column)).toEqual(expected.columns[i]))
  })

  it('reuse the buffers for the next recording, and the encoded bytes stay as encoded', async () => {
    const buffers = new SampleBuffers()
    const first = bothEyes(50, buffers)
    const timeUs = buffers.timeUs
    const second = bothEyes(20, buffers)
    buffers.lx.fill(-1)
    // No new arrays for a smaller recording; the first entry took its planes before it returned.
    expect(buffers.timeUs).toBe(timeUs)
    const read = await readSamples({ recording: 0, importRecord: null, ...(await first) }, ['lx', 'ry'])
    expect(read.timeUs[49]).toBe(1_000_000 + 49 * 3333)
    expect(Number.isNaN(read.columns[0][0])).toBe(true)
    expect(read.columns[0][1]).toBe(101)
    expect(read.columns[1][2]).toBe(212)
    expect((await second).rows).toBe(20)
  })

  it('read only the bytes of the columns asked, and refuse times out of order', async () => {
    const packed = await bothEyes(10)
    const record: SampleRecord = { recording: 3, importRecord: null, ...packed }
    const slice = vi.spyOn(Blob.prototype, 'slice')
    await readSamples(record, ['ly'])
    const ranges = slice.mock.calls.filter((_, i) => slice.mock.contexts[i] === record.bytes)
    const stream = (name: string) => {
      const c = packed.columns.find(column => column.name === name)
      return c ? [c.offset, c.offset + c.size] : []
    }
    expect(ranges).toEqual([stream('timeUs'), stream('ly')])
    vi.restoreAllMocks()
    const buffers = new SampleBuffers()
    buffers.begin(3, 'left', false, false)
    buffers.timeUs.set([0, 2, 1])
    const disordered: SampleRecord = { recording: 3, importRecord: null, ...(await buffers.pack(300, null)) }
    await expect(readSamples(disordered, [])).rejects.toThrow('not in time order')
    await expect(readSamples(record, ['rx', 'lp', 'rp'])).resolves.toBeTruthy()
    buffers.begin(3, 'left', false, false)
    buffers.timeUs.set([0, 1, 2])
    await expect(readSamples({ recording: 3, importRecord: null, ...(await buffers.pack(300, null)) }, ['rx'])).rejects.toThrow('no rx column')
  })

  it('refuse a stream that decodes to other than its rows, or does not inflate', async () => {
    const record: SampleRecord = { recording: 2, importRecord: null, ...(await bothEyes(10)) }
    await expect(readSamples({ ...record, rows: 11 }, [])).rejects.toThrow('the timeUs column of the gaze samples of recording 2 is damaged')
    const lx = record.columns[1]
    const head = await record.bytes.slice(0, lx.offset).arrayBuffer()
    const garbage = new Blob([head, new Uint8Array(lx.size).fill(0xff), record.bytes.slice(lx.offset + lx.size)])
    await expect(readSamples({ ...record, bytes: garbage }, ['lx'])).rejects.toThrow('the lx column of the gaze samples of recording 2 is damaged')
  })
})

describe('saved and opened', () => {
  it('a stored entry, saved and opened byte for byte as encoded, without decoding or reading its bytes', async () => {
    const rows = 1002
    const data = withSamples(study(), 1, await bothEyes(rows))
    const encoded = data.evidence.samples[0].bytes
    const file = await workspaceFile(data)
    const zip = await readBlobZip(file)
    const sampleEntry = [...zip.values()].find(e => e.name.startsWith('evidence/samples/'))
    if (!sampleEntry) throw new Error('no samples entry')
    expect(sampleEntry.method).toBe(0)
    expect(sampleEntry.size).toBe(encoded.size)
    expect(new Uint8Array(await (await readZipEntry(file, sampleEntry)).arrayBuffer())).toEqual(new Uint8Array(await encoded.arrayBuffer()))

    const read = vi.spyOn(Blob.prototype, 'arrayBuffer')
    const stream = vi.spyOn(Blob.prototype, 'stream')
    const slice = vi.spyOn(Blob.prototype, 'slice')
    const opened = await openWorkspace(file)
    const sizes = [...read.mock.contexts, ...stream.mock.contexts].map(blob => (blob instanceof Blob ? blob.size : -1))
    expect(sizes).not.toContain(encoded.size)
    const [record] = opened.data.evidence.samples
    // Saved again: the entry is the opened slice, unchanged.
    const resaved = evidenceEntries(opened.data.evidence).entries.find(e => e.name.startsWith('evidence/samples/'))
    expect(resaved?.content).toBe(record.bytes)
    // No column was sliced out of the entry, so none was decoded.
    expect(slice.mock.contexts).not.toContain(record.bytes)
    vi.restoreAllMocks()

    expect(new Uint8Array(await record.bytes.arrayBuffer())).toEqual(new Uint8Array(await encoded.arrayBuffer()))
    expect(record).toMatchObject({ recording: 1, importRecord: null, nominalHz: 300, eyes: 'both', display: DISPLAY, rows, columns: data.evidence.samples[0].columns })
    const original = await readSamples(data.evidence.samples[0], F32)
    const again = await readSamples(record, F32)
    expect(again.timeUs).toEqual(original.timeUs)
    again.columns.forEach((column, i) => expect(column).toEqual(original.columns[i]))
  })

  it('checks the entry against its zip CRC-32 on the first read only, and refuses a flipped byte', async () => {
    const data = withSamples(study(), 1, await bothEyes(1002))
    const file = await workspaceFile(data)
    const opened = await openWorkspace(file)
    const [record] = opened.data.evidence.samples
    let reads = 0
    const stream = record.bytes.stream.bind(record.bytes)
    record.bytes.stream = () => (reads++, stream())
    await readSamples(record, ['lx'])
    await readSamples(record, F32)
    expect(reads).toBe(1)

    const entry = [...(await readBlobZip(file)).values()].find(e => e.name.startsWith('evidence/samples/'))
    if (!entry) throw new Error('no samples entry')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const start = entry.localOffset + 30 + new DataView(bytes.buffer).getUint16(entry.localOffset + 26, true) + new DataView(bytes.buffer).getUint16(entry.localOffset + 28, true)
    const lx = record.columns.find(c => c.name === 'lx')
    if (!lx) throw new Error('no lx column')
    bytes[start + lx.offset + Math.floor(lx.size / 2)] ^= 0x01
    const damaged = (await openWorkspace(new Blob([bytes]))).data.evidence.samples[0]
    await expect(readSamples(damaged, [])).rejects.toThrow('the gaze samples of recording 1 are damaged (their checksum does not match)')
    await expect(readSamples(damaged, ['lx'])).rejects.toThrow('recording 1 are damaged')
  })

  it('keeps a column of a newer build in its record and writes it back', async () => {
    const data = withSamples(study(), 0, await bothEyes(4))
    const file = await editedWorkspaceFile(data, ({ workspace, entries }) => {
      const descriptor = workspace.data.evidence.entries.find(d => d.layout === 'samples')
      if (!descriptor) throw new Error('no samples entry')
      const at = entries.findIndex(e => e.name === descriptor.path)
      const old = entries[at].content
      if (typeof old === 'string') throw new Error('a binary entry')
      descriptor.columns.push({ name: 'openness', type: 'f32', unit: 'mm', offset: old.size, size: 16 })
      entries[at] = { name: descriptor.path, content: new Blob([old, new Float32Array([9, 9, 9, 9])]) }
    })
    const opened = await openWorkspace(file)
    expect(opened.warnings).toContain('This file has 1 column from a newer GazePlotter: kept as they are, left out of every number, and saved back.')
    expect(opened.data.evidence.passthroughColumns).toEqual([])
    const saved = evidenceEntries(opened.data.evidence)
    const descriptor = saved.json.entries.find(d => d.layout === 'samples')
    expect(descriptor?.unknownColumns).toEqual(['openness'])
    const entry = saved.entries.find(e => e.name === descriptor?.path)?.content
    if (!(entry instanceof Blob) || !descriptor) throw new Error('no samples entry')
    const openness = descriptor.columns.find(c => c.name === 'openness')
    expect(Array.from(new Float32Array(await entry.slice(openness?.offset, (openness?.offset ?? 0) + 16).arrayBuffer()))).toEqual([9, 9, 9, 9])
  })

  it.each([
    ['a recording out of range', (r: SampleRecord) => ({ ...r, recording: 7 }), 'gaze samples name no recording'],
    ['a stream past its entry', (r: SampleRecord) => ({ ...r, columns: r.columns.map((c, i) => (i === r.columns.length - 1 ? { ...c, size: c.size + 1 } : c)) }), 'a column of gaze samples runs past its entry'],
    ['a stream without a size', (r: SampleRecord) => ({ ...r, columns: r.columns.map(c => ({ ...c, size: Number.NaN })) }), 'a column of gaze samples has no size'],
    ['an eye without its gaze columns', (r: SampleRecord) => ({ ...r, columns: r.columns.filter(c => c.name !== 'ry') }), 'lack a column of the two eyes'],
    ['part of the eye origins', (r: SampleRecord) => ({ ...r, columns: r.columns.filter(c => c.name !== 'loz') }), 'part of the eye origin columns'],
    ['a display plane of 2 corners', (r: SampleRecord) => ({ ...r, display: { ...DISPLAY, corners: DISPLAY.corners.slice(0, 6) } }), 'three corners and a size'],
    ['no sampling rate', (r: SampleRecord) => ({ ...r, nominalHz: 0 }), 'no sampling rate'],
  ])('refuses %s', async (_, edit, message) => {
    const data = withSamples(study(), 0, await bothEyes(4))
    const [record] = data.evidence.samples
    const broken = { ...data, evidence: { ...data.evidence, samples: [edit(record)] } }
    // The record as written, read back through the validator.
    const { json, entries } = evidenceEntries(broken.evidence)
    const opened = readEvidence(json, {
      bytes: async name => (await entryBlob(entries, name))?.arrayBuffer() ?? null,
      blob: async name => entryBlob(entries, name),
    })
    const { processAndValidateData } = await import('$lib/data/ingest/workspace/validator')
    const { evidence } = await opened
    expect(() => processAndValidateData({ ...broken, evidence })).toThrow(message)
  })

  it('refuses two records for one recording', async () => {
    const data = withSamples(withSamples(study(), 0, await bothEyes(4)), 0, await bothEyes(4))
    const { processAndValidateData } = await import('$lib/data/ingest/workspace/validator')
    expect(() => processAndValidateData(data)).toThrow('one recording has two records of gaze samples')
  })

  it('follow their recording when workspaces combine', async () => {
    const first = makeDataType([[[[0, 100, 0]]]], { participants: tableOfNames(['Q']) })
    const second = withSamples(study(), 1, await bothEyes(8))
    const { engine } = await ingest([await workspaceFile(first, [], [], 'a.gazeplotter'), await workspaceFile(second, [], [], 'b.gazeplotter')])
    const evidence = engine.evidence
    if (!evidence) throw new Error('no evidence')
    // Recording 1 of the second file is recording 2 here, after Q's.
    expect(evidence.samples.map(s => s.recording)).toEqual([2])
    expect(evidence.recordings[2].participant).toBe(evidence.recordings.length - 1)
    expect((await readSamples(evidence.samples[0], ['rx'])).columns[0][7]).toBe(117)
  })
})

async function entryBlob(entries: readonly { name: string; content: Blob | string }[], name: string): Promise<Blob | null> {
  const content = entries.find(e => e.name === name)?.content
  return content === undefined ? null : content instanceof Blob ? content : new Blob([content])
}

describe('a large recording', () => {
  it('encodes, saves and opens 10 million samples with its planes on the heap once at most', { timeout: 180_000 }, async () => {
    const rows = 10_000_000
    const raw = rows * 16
    const buffers = new SampleBuffers()
    buffers.begin(rows, 'left', false, false)
    for (let i = 0; i < rows; i++) {
      buffers.timeUs[i] = i * 3333
      buffers.lx[i] = 960 + ((i * 7919) % 401) / 4
      buffers.ly[i] = i % 97 === 0 ? Number.NaN : 540 + ((i * 104729) % 301) / 8
    }
    globalThis.gc?.()
    const before = process.memoryUsage()
    let peak = 0
    const sample = setInterval(() => {
      const now = process.memoryUsage()
      peak = Math.max(peak, now.heapUsed + now.arrayBuffers - before.heapUsed - before.arrayBuffers)
    }, 5)
    const started = performance.now()
    const packed = await buffers.pack(300, null)
    const encodedMs = performance.now() - started
    const data = withSamples(study(), 0, packed)
    const { blob } = await writeBlobZip((await import('$lib/data/export/mappers/workspace')).workspaceEntries(data, [], []).entries)
    const opened = await openWorkspace(blob)
    clearInterval(sample)
    expect(opened.data.evidence.samples[0].bytes.size).toBe(packed.bytes.size)
    const entry = [...(await readBlobZip(blob)).values()].find(e => e.name.startsWith('evidence/samples/'))
    if (!entry) throw new Error('no samples entry')
    expect(entry.size).toBe(packed.bytes.size)
    // The planes (one copy of the raw columns) and the streams: never a second copy of the recording.
    expect(peak).toBeLessThan(raw * 1.5)
    console.log(`10M samples: ${(raw / 1_048_576).toFixed(0)} MB raw, ${(packed.bytes.size / 1_048_576).toFixed(1)} MB encoded in ${encodedMs.toFixed(0)} ms; encode, save and open peak heap+arrayBuffers growth ${(peak / 1_048_576).toFixed(1)} MB`)
    const t = performance.now()
    const { columns } = await readSamples({ recording: 0, importRecord: null, ...packed }, ['ly'])
    console.log(`10M samples: time and one column decoded in ${(performance.now() - t).toFixed(0)} ms`)
    expect(Number.isNaN(columns[0][0])).toBe(true)
    expect(columns[0][1]).toBe(buffers.ly[1])
  })
})
