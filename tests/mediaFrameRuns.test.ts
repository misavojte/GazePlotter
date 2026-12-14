/**
 * A video's frame times as runs (`data/media/frameRuns.ts`): fitted within
 * half the container's time resolution, so a constant rate stored in rounded
 * ticks is one run, each dropped frame starts a new one, and a variable rate
 * is as many runs as it needs. The container readers give the resolution,
 * and BeGaze's frame table is fitted on its ms ticks.
 */
import { describe, expect, it } from 'vitest'
import { fitFrameRuns, nominalStepUs, type FrameRuns } from '$lib/data/media/frameRuns'
import { frameTableTiming } from '$lib/data/ingest/formats/begazeFolder/frames'
import { timelineOf } from '$lib/media/source/timeline'
import { FRAME_KEY, FRAME_REPEAT } from '$lib/media/demux/types'
import type { ProbedVideo } from '$lib/media/demux/probe'

/** 24 fps in ms ticks: 0, 42, 83, 125, 167, ... (41 and 42 ms steps). */
const ms24 = (frames: number[]): Float64Array => Float64Array.from(frames, i => Math.round((i * 1000) / 24) * 1000)
const range = (from: number, to: number): number[] => Array.from({ length: to - from }, (_, i) => from + i)
/** Every frame time the runs give, µs. */
const timesOf = (runs: FrameRuns): number[] =>
  Array.from(runs.count).flatMap((n, r) => Array.from({ length: n }, (_, i) => runs.startUs[r] + i * runs.stepUs[r]))

describe('fitting frame runs', () => {
  it('a constant rate stored as alternating 41 and 42 ms steps is one run', () => {
    const runs = fitFrameRuns(ms24(range(0, 2400)), null, 500)
    expect(Array.from(runs.count)).toEqual([2400])
    expect(runs.stepUs[0]).toBeCloseTo(1e6 / 24, 0)
    expect(nominalStepUs(runs)).toBeCloseTo(1e6 / 24, 0)
    // Every stored time is within half a tick of its run's.
    const fitted = timesOf(runs)
    ms24(range(0, 2400)).forEach((t, i) => expect(Math.abs(fitted[i] - t)).toBeLessThanOrEqual(500))
  })

  it('a dropped frame starts a new run; two drops, two more', () => {
    const one = fitFrameRuns(ms24([...range(0, 100), ...range(101, 200)]), null, 500)
    expect(Array.from(one.count)).toEqual([100, 99])
    expect(one.startUs[1]).toBeCloseTo((101 * 1e6) / 24, -3)
    const two = fitFrameRuns(ms24([...range(0, 50), ...range(52, 100), ...range(101, 120)]), null, 500)
    expect(Array.from(two.count)).toEqual([50, 48, 19])
    // No frame is claimed in a gap.
    expect(timesOf(two).some(t => t > 49 * 41667 + 1000 && t < 52 * 41666 - 1000)).toBe(false)
  })

  it('a variable rate takes as many runs as its steps change', () => {
    const times = Float64Array.of(0, 33_000, 66_000, 99_000, 139_000, 179_000, 219_000, 236_000)
    const runs = fitFrameRuns(times, null, 0.5)
    expect(Array.from(runs.count)).toEqual([4, 3, 1])
    expect(Array.from(runs.stepUs, Math.round)).toEqual([33_000, 40_000, 0])
    expect(timesOf(runs).map(Math.round)).toEqual(Array.from(times))
  })

  it('leaves out a frame that repeats the picture before, or shows at no later time', () => {
    const times = Float64Array.of(0, 40_000, 80_000, 120_000, 120_000, 160_000)
    // Slot 2 repeats slot 1's picture: the picture from 40 ms runs to 120 ms.
    const runs = fitFrameRuns(times, Uint32Array.of(0, 1, 1, 3, 4, 5), 0.5)
    expect(timesOf(runs).map(Math.round)).toEqual([0, 40_000, 120_000, 160_000])
    expect(Array.from(runs.count)).toEqual([2, 2])
  })

  it('the timeline fits its frames within half the container tick', () => {
    const n = 48
    const timeUs = ms24([...range(0, 20), ...range(21, n + 1)])
    const video: ProbedVideo = {
      container: 'matroska',
      track: { codecId: 'V_VP9', fourcc: null, bitCount: 0, extradata: new Uint8Array(0), webCodecs: null, width: 4, height: 4, displayWidth: 4, displayHeight: 4, rotation: 0, frameDurationUs: 41_667, framePrefix: new Uint8Array(0) },
      frames: { count: n, timeUs, offset: new Float64Array(n), size: new Uint32Array(n).fill(1), flags: new Uint8Array(n).fill(FRAME_KEY) },
      durationUs: null,
      tickUs: 1000,
    }
    expect(Array.from(timelineOf(video).frames.count)).toEqual([20, 28])
    // An AVI frame that repeats the picture before is a drop too.
    const flags = new Uint8Array(n).fill(FRAME_KEY)
    flags[10] = FRAME_REPEAT
    const avi: ProbedVideo = { ...video, container: 'avi', tickUs: 1, frames: { ...video.frames, timeUs: Float64Array.from(range(0, n), i => i * 40_000), flags } }
    expect(Array.from(timelineOf(avi).frames.count)).toEqual([10, 37])
  })
})

describe('BeGaze frame table timing', () => {
  it('fits the ms ticks, starts at the first movie time and keeps the nominal step', () => {
    const frames = [...range(1, 30), ...range(32, 60)]
    const pts = Float64Array.from(frames, i => Math.round((i * 1000) / 24))
    const timing = frameTableTiming({
      frameNo: Uint32Array.from(frames),
      movieTimeS: Float64Array.from(frames, i => i / 24),
      pts,
      dts: pts,
    })
    expect(timing?.startUs).toBeCloseTo(1e6 / 24, 3)
    expect(timing?.frames && Array.from(timing.frames.count)).toEqual([29, 28])
    expect(timing?.frameUs).toBeCloseTo(1e6 / 24, 0)
    expect(timing?.lengthUs).toBeCloseTo((59 * 1e6) / 24, -4)
  })
})
