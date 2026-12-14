/**
 * SegmentWriter AOI bookkeeping: a row may hit any number of AOIs (the
 * per-row count must not wrap at 255), the per-row id scratch buffer is
 * reused without leaking ids between rows, and AOIs a file declares exist on
 * their stimulus with zero hits.
 */
import { describe, it, expect } from 'vitest'
import { SegmentWriter } from '$lib/data/ingest/kernel/segmentWriter'
import { TestRows, stimulusRows } from './helpers/evidenceFixtures'
import { encodeString } from '$lib/data/ingest/utils/byteUtils'
import type { DataType } from '$lib/data/types'
import { segmentTable } from '$lib/data/export/mappers/segments'
import { unifiedCsv } from '$lib/data/export/mappers/utils'

const b = (s: string): Uint8Array => encodeString(s, 'utf-8')

/** AOI names of every segment of (stimulus, participant), in storage order. */
function segmentAois(data: DataType, stimulus: string, participant: string): string[][] {
  const s = data.stimuli.partName.indexOf(stimulus)
  const p = data.participants.partName.indexOf(participant)
  const reader = new TestRows(data)
  const out: string[][] = []
  reader.forEachSegment(s, p, i => {
    out.push([...reader.getLabelNames(i)])
  })
  return out
}

const aoiNames = (data: DataType, stimulus: string): string[] => {
  const s = data.stimuli.partName.indexOf(stimulus)
  return stimulusRows(data, s).map(a => a[0])
}

describe('SegmentWriter: AOI count per row', () => {
  it('keeps all 300 AOIs of one row', () => {
    const w = new SegmentWriter()
    const names = Array.from({ length: 300 }, (_, i) => `A${i}`)
    w.addSegmentBytes(0, 100, 0, b('S'), b('P1'), names.map(b))

    const data = w.buildFinalData()
    expect(segmentAois(data, 'S', 'P1')).toEqual([names])
    expect(aoiNames(data, 'S')).toHaveLength(300)
  })

  it('exports all 300 AOIs of one segment by displayed name', async () => {
    const w = new SegmentWriter()
    const names = Array.from({ length: 300 }, (_, i) => `A${i}`)
    w.addSegmentBytes(0, 100, 0, b('S'), b('P1'), names.map(b))

    const lines = (await unifiedCsv(segmentTable(w.buildFinalData())).text()).split('\n')
    // The AOI column comes before classifiedby, the last.
    expect(lines[1].split(',').at(-2)?.split('|')).toEqual(names)
  })

  it('reuses the row buffer without carrying ids into the next rows', () => {
    const w = new SegmentWriter()
    const many = Array.from({ length: 300 }, (_, i) => `A${i}`)
    w.addSegmentBytes(0, 100, 0, b('S'), b('P1'), many.map(b))
    w.addSegmentBytes(100, 200, 0, b('S'), b('P1'), [b('A7'), b('B')])
    w.addSegmentBytes(200, 300, 0, b('S'), b('P1'), null)
    w.addSegmentBytes(300, 400, 0, b('S'), b('P1'), [b('A299')])

    const data = w.buildFinalData()
    expect(segmentAois(data, 'S', 'P1')).toEqual([many, ['A7', 'B'], [], ['A299']])
  })

  it('merges 300 AOIs of identical rows into one segment', () => {
    const w = new SegmentWriter()
    const first = Array.from({ length: 300 }, (_, i) => `A${i}`)
    const second = Array.from({ length: 300 }, (_, i) => `B${i}`)
    w.addSegmentBytes(0, 100, 0, b('S'), b('P1'), first.map(b))
    w.addSegmentBytes(0, 100, 0, b('S'), b('P1'), second.map(b))

    const data = w.buildFinalData()
    expect(segmentAois(data, 'S', 'P1')).toEqual([[...first, ...second]])
  })
})

describe('SegmentWriter: declared AOIs', () => {
  it('keeps a declared AOI with zero hits next to the hit ones', () => {
    const w = new SegmentWriter()
    w.addSegmentBytes(0, 100, 0, b('S'), b('P1'), [b('hit')])
    w.declareAoi('S', 'hit')
    w.declareAoi('S', 'never')

    const data = w.buildFinalData()
    expect(aoiNames(data, 'S')).toEqual(['hit', 'never'])
    expect(segmentAois(data, 'S', 'P1')).toEqual([['hit']])
  })

  it('lands a declaration made before the stimulus has segments, ignores unknown stimuli', () => {
    const w = new SegmentWriter()
    w.declareAoi('S', 'early')
    w.declareAoi('Nowhere', 'lost')
    w.addSegmentBytes(0, 100, 0, b('S'), b('P1'), null)

    const data = w.buildFinalData()
    expect(data.stimuli.partName).toEqual(['S'])
    expect(aoiNames(data, 'S')).toEqual(['early'])
  })
})

describe('SegmentWriter: AOI ids and points', () => {
  it('keeps AOI ids past 65 535 on one stimulus', () => {
    const w = new SegmentWriter()
    const count = 70_000
    for (let i = 0; i < count; i++) w.addSegmentBytes(i, i + 1, 0, b('S'), b('P1'), [b(`A${i}`)])

    const rows = segmentAois(w.buildFinalData(), 'S', 'P1')
    expect(rows).toHaveLength(count)
    expect(rows[65_536]).toEqual(['A65536'])
    expect(rows[count - 1]).toEqual([`A${count - 1}`])
  })

  it('stores a point only when both coordinates are numbers', () => {
    const w = new SegmentWriter()
    w.addSegmentBytes(0, 10, 0, b('S'), b('P1'), null, 640, 360)
    w.addSegmentBytes(10, 20, 0, b('S'), b('P1'), null, Number.NaN, 360)
    w.addSegmentBytes(20, 30, 0, b('S'), b('P1'), null, 640, Number.POSITIVE_INFINITY)
    w.addSegmentBytes(30, 40, 0, b('S'), b('P1'), null)

    const { x, y } = w.buildFinalData().evidence.segments
    expect(x && [...x]).toEqual([640, Number.NaN, Number.NaN, Number.NaN])
    expect(y && [...y]).toEqual([360, Number.NaN, Number.NaN, Number.NaN])
  })

  it('has no point columns when no segment has a point', () => {
    const w = new SegmentWriter()
    w.addSegmentBytes(0, 10, 0, b('S'), b('P1'), null, Number.NaN, Number.NaN)
    w.addSegmentBytes(10, 20, 0, b('S'), b('P1'), null)

    const { x, y } = w.buildFinalData().evidence.segments
    expect(x).toBeNull()
    expect(y).toBeNull()
  })
})
