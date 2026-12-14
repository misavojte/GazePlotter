import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readSamples, sampleRecordOf } from '$lib/data/evidence/samples'
import { LAYOUTS } from '$lib/data/evidence/layouts'
import type { EntryDescriptor } from '$lib/data/evidence/types'
import { GOLDEN_COLUMNS, GOLDEN_DISPLAY, GOLDEN_ROWS, goldenSamples } from './helpers/goldenSamples'

// The gaze sample format is public and frozen (docs/advanced/sample-format.md).
// tests/fixtures/samples-v1.bin is one entry of it, encoded once from
// `goldenSamples` and committed with its descriptor: every later decoder
// must read it to the same bits. Deflate output may differ between
// runtimes, so a fresh encoding is checked by what it decodes to, never by
// its bytes.

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name))
const bits = (values: Float64Array | Float32Array): number[] => Array.from(new Uint32Array(values.buffer, values.byteOffset, values.byteLength / 4))

const expected = () => {
  const b = goldenSamples()
  return { timeUs: bits(b.timeUs.subarray(0, GOLDEN_ROWS)), columns: GOLDEN_COLUMNS.map(name => bits(b.column(name).subarray(0, GOLDEN_ROWS))) }
}

describe('the committed samples file (layout samples, version 1)', () => {
  it('decodes to the exact bits it was encoded from', async () => {
    const descriptor: EntryDescriptor = JSON.parse(fixture('samples-v1.json').toString('utf8'))
    expect(descriptor.layout).toBe('samples')
    expect(descriptor.version).toBe(LAYOUTS.samples.version)
    const record = sampleRecordOf(descriptor, new Blob([fixture('samples-v1.bin')]))
    expect(record).toMatchObject({ rows: GOLDEN_ROWS, eyes: 'both', nominalHz: 300, display: GOLDEN_DISPLAY })
    const read = await readSamples(record, GOLDEN_COLUMNS)
    const want = expected()
    expect(bits(read.timeUs)).toEqual(want.timeUs)
    read.columns.forEach((column, i) => expect(bits(column), GOLDEN_COLUMNS[i]).toEqual(want.columns[i]))
  })

  it('is what this build writes: the same columns, decoding to the same bits', async () => {
    const descriptor: EntryDescriptor = JSON.parse(fixture('samples-v1.json').toString('utf8'))
    const packed = await goldenSamples().pack(300, GOLDEN_DISPLAY)
    expect(packed.columns.map(({ name, type, unit }) => ({ name, type, unit }))).toEqual(descriptor.columns.map(({ name, type, unit }) => ({ name, type, unit })))
    const read = await readSamples({ recording: 0, importRecord: 0, ...packed }, GOLDEN_COLUMNS)
    const want = expected()
    expect(bits(read.timeUs)).toEqual(want.timeUs)
    read.columns.forEach((column, i) => expect(bits(column), GOLDEN_COLUMNS[i]).toEqual(want.columns[i]))
  })
})
