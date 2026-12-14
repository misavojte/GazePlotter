/**
 * Pro Lab sensor streams on synthetic records: the index and seek by time
 * (reading one block, never the whole file), gaze samples into the
 * samples layout, presentation, recorder and composite frame records, stimulus intervals,
 * and the refusals.
 */
import { describe, expect, it } from 'vitest'
import {
  COMPOSITE,
  ELEMENT_PRESENTATION,
  EYETRACKER,
  RECORDER,
  SensorStream,
  readCompositeFrames,
  readGaze,
  readPresentations,
  readRecorderEvents,
  type StreamLayout,
} from '$lib/data/ingest/formats/tobiiProject/streams'
import { stimulusIntervals } from '$lib/data/ingest/formats/tobiiProject/timing'
import { SampleBuffers } from '$lib/data/evidence/samples'
import { KEYS, compositeData, counted, indexOf, presentationData, stream } from './tobiiProject.fixtures'

const T0 = 7_740_175_941
const open = (layout: StreamLayout, data: Uint8Array, index = indexOf(data, layout.recordSize)) => SensorStream.open(layout, counted(data), counted(index))

/** A 300 Hz gaze stream: sample r at T0 + 3333 r, left eye invalid every tenth sample. */
const gazeData = (n: number) =>
  stream(
    n,
    124,
    2,
    r => T0 + 3333 * r,
    (v, at, r) => {
      v.setBigInt64(at + 12, BigInt(275_000_000_000 + 3333 * r), true)
      for (let e = 0; e < 2; e++) {
        const base = at + 20 + e * 48
        const invalid = e === 0 && r % 10 === 0
        const values = invalid ? Array<number>(9).fill(NaN) : [-0.5 + e, 67.25, 24.5, -39.875 + e * 60, -28.875, 550.25, 3.75 + e, 0.5, 0.75]
        values.forEach((x, k) => v.setFloat32(base + 4 * k, x, true))
        v.setUint32(at + 116 + 4 * e, invalid ? 4 : 0, true)
      }
    }
  )

describe('SensorStream', () => {
  it('seeks a time through the index, reading one block', async () => {
    const data = gazeData(3500)
    const source = counted(data)
    const s = await SensorStream.open(EYETRACKER, source, counted(indexOf(data, 124)))
    expect(s.count).toBe(3500)
    expect(await s.seek(0)).toBe(0)
    expect(await s.seek(T0 + 3333 * 2500)).toBe(2500)
    expect(await s.seek(T0 + 3333 * 2500 + 1)).toBe(2501)
    expect(await s.seek(T0 + 3333 * 1000)).toBe(1000)
    expect(await s.seek(T0 + 3333 * 4000)).toBe(3500)
    source.bytesRead = 0
    await s.seek(T0 + 3333 * 1700)
    expect(source.bytesRead).toBeLessThanOrEqual(1000 * 124)
  })

  it('refuses a cut stream, a wrong index and a wrong record tag', async () => {
    const data = gazeData(1200)
    await expect(open(EYETRACKER, data.subarray(0, 1000))).rejects.toThrow(/not whole 124-byte records/)
    const index = indexOf(data, 124)
    new DataView(index.buffer).setBigInt64(32 + 20, 5n, true)
    await expect(open(EYETRACKER, data, index)).rejects.toThrow(/entry 1 points to byte 5/)
    await expect(open(EYETRACKER, data, indexOf(data, 124).subarray(0, 40))).rejects.toThrow(/not whole 32-byte entries/)
    const s = await open(RECORDER, stream(4, 16, 2, r => r))
    await expect(s.read(0, 4)).rejects.toThrow(/record 0 of Recorder has tag 2, not 1/)
    await expect(s.read(3, 2)).rejects.toThrow(/records 3 to 5 of Recorder, which holds 4/)
  })
})

describe('readGaze', () => {
  const read = async (data: Uint8Array) => {
    const s = await open(EYETRACKER, data)
    const buffers = new SampleBuffers()
    buffers.begin(s.count, 'both', true, true)
    await readGaze(s, buffers, 1920, 1080)
    return buffers
  }

  it('fills the samples layout: times, both eyes in screen px, origins and pupils, NaN where an eye is not valid', async () => {
    const g = await read(gazeData(20))
    expect(g.timeUs[9]).toBe(T0 + 3333 * 9)
    expect([g.lx[9], g.ly[9], g.rx[9], g.ry[9]]).toEqual([960, 810, 960, 810])
    expect([g.lox[9], g.loy[9], g.loz[9], g.lp[9]]).toEqual([-39.875, -28.875, 550.25, 3.75])
    expect([g.rox[9], g.roy[9], g.roz[9], g.rp[9]]).toEqual([20.125, -28.875, 550.25, 4.75])
    for (const column of [g.lx, g.ly, g.lox, g.loy, g.loz, g.lp]) expect(Number.isNaN(column[10])).toBe(true)
    expect(g.rx[10]).toBe(960)
  })

  it('reads a stream longer than one chunk', async () => {
    const g = await read(gazeData(20_000))
    expect(g.timeUs[19_999]).toBe(T0 + 3333 * 19_999)
    expect(Number.isNaN(g.lx[19_990])).toBe(true)
    expect(g.lx[19_999]).toBe(960)
  })

  it('refuses an unknown validity code and unshaped buffers', async () => {
    const data = gazeData(3)
    new DataView(data.buffer).setUint32(124 + 116, 1, true)
    await expect(read(data)).rejects.toThrow(/gaze sample 1 has validity 1, not 0 or 4/)
    const buffers = new SampleBuffers()
    buffers.begin(3, 'left', true, true)
    await expect(readGaze(await open(EYETRACKER, gazeData(3)), buffers, 1920, 1080)).rejects.toThrow(/not shaped for this stream/)
  })
})

describe('other streams', () => {
  it('reads recorder events and refuses unknown ones', async () => {
    const data = stream(
      2,
      16,
      1,
      r => T0 + r * 1000,
      (v, at, r) => v.setUint32(at + 12, r * 2, true)
    )
    expect(await readRecorderEvents(await open(RECORDER, data))).toEqual([
      { timeUs: T0, event: 'started' },
      { timeUs: T0 + 1000, event: 'stopped' },
    ])
    new DataView(data.buffer).setUint32(16 + 12, 1, true)
    await expect(readRecorderEvents(await open(RECORDER, data))).rejects.toThrow(/recorder event 1 is of kind 1/)
  })
})

describe('presentations, frames and stimulus intervals', () => {
  const A = KEYS.stimulusA
  const B = KEYS.stimulusB
  const presentations = presentationData([
    [T0 + 100_000, true, A],
    [T0 + 5_100_000, false, A],
    [T0 + 5_100_500, true, B],
    [T0 + 9_000_000, false, B],
  ])
  // The first frame of A is from an earlier showing, before the request.
  const frames = compositeData([
    [T0 + 13_222, A, 0, T0 + 9_000],
    [T0 + 113_222, A, 0, T0 + 125_761],
    [T0 + 129_714, A, 1, T0 + 142_436],
    [T0 + 5_101_000, B, 0, T0 + 5_118_000],
  ])

  it('decodes records and pairs frames', async () => {
    const p = await readPresentations(await open(ELEMENT_PRESENTATION, presentations))
    expect(p[0]).toEqual({ timeUs: T0 + 100_000, shown: true, stimulusKey: A, contextId: KEYS.context })
    expect(p.map(x => x.shown)).toEqual([true, false, true, false])
    const f = await readCompositeFrames(await open(COMPOSITE, frames))
    expect(f[1]).toEqual({ stimulusKey: A, mediaKey: KEYS.mediaA, frame: 0, beginUs: T0 + 113_222, endUs: T0 + 113_522, presentationUs: T0 + 125_761 })
  })

  it('starts each stimulus at its first frame after the request, plus the latency, and ends it where the next shows', async () => {
    const p = await readPresentations(await open(ELEMENT_PRESENTATION, presentations))
    const f = await readCompositeFrames(await open(COMPOSITE, frames))
    expect(stimulusIntervals(p, f, 10_000)).toEqual([
      { stimulusKey: A, contextId: KEYS.context, requestedUs: T0 + 100_000, hiddenUs: T0 + 5_100_000, shownUs: T0 + 135_761, endUs: T0 + 5_128_000 },
      { stimulusKey: B, contextId: KEYS.context, requestedUs: T0 + 5_100_500, hiddenUs: T0 + 9_000_000, shownUs: T0 + 5_128_000, endUs: T0 + 9_010_000 },
    ])
  })

  it('ends a stimulus nothing drawn follows at its hidden record plus the latency', async () => {
    const p = await readPresentations(await open(ELEMENT_PRESENTATION, presentations))
    expect(stimulusIntervals(p, [], 10_000).map(i => [i.shownUs, i.endUs])).toEqual([
      [null, T0 + 5_110_000],
      [null, T0 + 9_010_000],
    ])
  })

  it('refuses unpaired presentations and composite records', async () => {
    const read = async (records: [number, boolean, string][]) => readPresentations(await open(ELEMENT_PRESENTATION, presentationData(records)))
    expect(stimulusIntervals(await read([]), [], 0)).toEqual([])
    expect(() => stimulusIntervals([{ timeUs: 1, shown: false, stimulusKey: A, contextId: KEYS.context }], [], 0)).toThrow(/hidden without being shown/)
    const twice = await read([
      [1, true, A],
      [2, true, A],
    ])
    expect(() => stimulusIntervals(twice, [], 0)).toThrow(/shown again before it is hidden/)
    expect(() => stimulusIntervals(twice.slice(0, 1), [], 0)).toThrow(/never hidden/)
    const bad = compositeData([[T0, A, 0, T0]])
    new DataView(bad.buffer).setUint32(189 + 109, 7, true)
    await expect(readCompositeFrames(await open(COMPOSITE, bad))).rejects.toThrow(/records 0 and 1 describe different frames/)
    await expect(readCompositeFrames(await open(COMPOSITE, bad.subarray(0, 189)))).rejects.toThrow(/not whole pairs/)
    const text = compositeData([[T0, A, 0, T0]])
    text[20] = 0x5a
    await expect(readCompositeFrames(await open(COMPOSITE, text))).rejects.toThrow(/names no stimulus and media/)
  })
})
