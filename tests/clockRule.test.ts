/**
 * The clock rule (design-notes/prepare/board3/60-slice1-plan.md, section 3,
 * step 2): outline keys and hidden spans are µs on the cell clock. Frame i of
 * a timed medium shows at `startUs + frameTime(i)`, the frame times from the
 * file's frame runs, else the medium's frame time, else the assumed 1/30
 * s. The grid runs while the video shows: from its first frame (or the one
 * holding time 0) to its file's length or the cell's section end, whichever
 * comes first. A fixation wholly outside that window is Outside, and AOI
 * visibility reads the same window. A swapped file moves no key.
 */
import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { EventStore } from '$lib/data/events/store'
import { RowHits } from '$lib/data/hits/rowHits'
import { UNIT_ON_MEDIUM, UNIT_OUTSIDE } from '$lib/data/hits/cellBlock'
import { stimulusMedium } from '$lib/data/engine'
import { aoiVisibility, buildAoiSlots } from '$lib/metrics/core/aoiSlots'
import { trackOf } from '$lib/data/aois/outlines'
import { ASSUMED_FRAME_DURATION_US, frameGrid } from '$lib/data/hits/outlineTracks'
import type { FrameRuns } from '$lib/data/media/frameRuns'
import type { Track } from '$lib/data/hits/types'
import type { DataType } from '$lib/data/types'
import { planMediaChanges, type ReadMediaFile } from '$lib/data/media/mediaChange'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { mediaTable } from './helpers/media'
import { box, key } from './helpers/outlines'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'

const record = (startUs: number[], stepUs: number[], count: number[]): FrameRuns => ({
  startUs: Float64Array.from(startUs),
  stepUs: Float64Array.from(stepUs),
  count: Uint32Array.from(count),
})

describe('the frame grid', () => {
  it('starts at frame 0 and runs to the end it is given', () => {
    const grid = frameGrid(null, 100, 250, 1000)
    // No frame before the video starts at 250.
    expect(Array.from(grid.startUs)).toEqual([250, 350, 450, 550, 650, 750, 850, 950])
    expect(grid.mediaEndUs).toBe(1000)
    // Another end: the same frames, to that end.
    expect(Array.from(frameGrid(null, 100, 250, 500).startUs)).toEqual([250, 350, 450])
    // A video that began before the recording starts at the frame holding time 0.
    expect(Array.from(frameGrid(null, 100, -150, 200).startUs)).toEqual([-50, 50, 150])
    // A video that starts after the end shows no frame.
    expect(frameGrid(null, 100, 600, 500).startUs.length).toBe(0)
  })

  it('frame runs win over the frame time, and go on at the last step', () => {
    const grid = frameGrid(record([0], [200], [3]), 100, 100, 1000)
    // Its frames from the start, then on to the end at the last step.
    expect(Array.from(grid.startUs)).toEqual([100, 300, 500, 700, 900])
    // Runs past a shorter end stop there.
    const short = frameGrid(record([0], [200], [3]), 100, 100, 400)
    expect(Array.from(short.startUs)).toEqual([100, 300])
    expect(short.mediaEndUs).toBe(400)
  })

  it('without a frame time the assumed step applies', () => {
    expect(Array.from(frameGrid(null, Number.NaN, 0, 2 * ASSUMED_FRAME_DURATION_US).startUs)).toEqual([0, ASSUMED_FRAME_DURATION_US])
  })
})

describe('outlines on the cell clock', () => {
  // A 2000 x 100 video starting 1 s into the recording whose file is 1 s
  // long, frames every 10 ms. A 100 px square moves right 1 px per ms from
  // the start: at cell time t ms it covers x [t - 1000, t - 900). P0's
  // fixation at 2500 ms (gaze x 1550) is past the video's end at 2 s; P1's
  // section ends at 1300 ms.
  const square = (cx: number) => box(cx, 50, 100, 100)
  const moving: Track = trackOf([key(1e6, square(50)), key(3e6, square(2050))])

  function dataset(frames?: FrameRuns, evidence = evidenceOf([[[[2500, 2600, 0]], [[1200, 1300, 0]]]], [[[[1550, 50]], [[250, 50]]]])): DataType {
    return makeDataType([], {
      stimuli: tableOfRows([['Screen', 'Screen']]),
      participants: tableOfRows([['P0', 'P0'], ['P1', 'P1']]),
      ...aoisFromRows([[]], [], evidence, { catalog: [{ name: 'Square', color: '#ff0000', countBy: 'outline' }], outlines: { 0: { Square: [moving] } } }),
      events: EventStore.empty(),
      media: mediaTable([{ stimulus: 0, kind: 'video', name: 'screen.mp4', width: 2000, height: 100, startUs: 1e6, frameUs: 10000, frameSource: 'measured', lengthUs: 1e6, frames }]),
    })
  }

  function setup(frames?: FrameRuns, evidence?: ReturnType<typeof evidenceOf>) {
    const engine = new DataEngine()
    engine.loadDataset(dataset(frames, evidence))
    const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
    return { engine, bus }
  }

  /** Per participant, the dwell (ms) of their one fixation in Square. */
  function dwell(engine: DataEngine): number[] {
    const { cells, hits } = engine
    if (!cells || !hits) return []
    const rowHits = new RowHits()
    return [0, 1].map(p => {
      const row = cells.rowStart(0, p)
      rowHits.resolve(hits.block(0, p), 0, hits.remap(0), cells.startMs[row], cells.endMs[row], cells.startMs[row], cells.endMs[row])
      return rowHits.count > 0 ? rowHits.ms[0] : 0
    })
  }

  /** The row state of participant p's one fixation. */
  function state(engine: DataEngine, p: number): number {
    const { cells, hits } = engine
    if (!cells || !hits) return -1
    const rowHits = new RowHits()
    const row = cells.rowStart(0, p)
    rowHits.resolve(hits.block(0, p), 0, hits.remap(0), cells.startMs[row], cells.endMs[row], cells.startMs[row], cells.endMs[row])
    return rowHits.state
  }

  it('hits nothing after the video ends, and counts that fixation as Outside', () => {
    const { engine } = setup()
    // P0's fixation at 2500 ms is past the video's end at 2 s; P1's gaze 250 is inside for the frames at 1200 to 1250 ms.
    expect(dwell(engine)).toEqual([0, 60])
    expect(state(engine, 0)).toBe(UNIT_OUTSIDE)
    expect(state(engine, 1)).toBe(UNIT_ON_MEDIUM)
  })

  it('hits nothing before the video starts, and the AOI is visible only while it shows', () => {
    const engine = new DataEngine()
    // P0 fixates at 500 ms, before the video starts at 1 s, where the square would be before its first key.
    const evidence = evidenceOf([[[[500, 600, 0]], [[1200, 1300, 0]]]], [[[[50, 50]], [[250, 50]]]])
    const data = dataset()
    engine.loadDataset({ ...data, ...aoisFromRows([[]], [], evidence, { catalog: [{ name: 'Square', color: '#ff0000', countBy: 'outline' }], outlines: { 0: { Square: [moving] } } }) })
    expect(dwell(engine)).toEqual([0, 60])
    expect(state(engine, 0)).toBe(UNIT_OUTSIDE)
    const slots = buildAoiSlots(engine, 0)
    const medium = stimulusMedium(engine, 0)?.medium
    if (!slots || medium === undefined) throw new Error('no slots')
    const { spans } = aoiVisibility(slots, medium)
    expect(Array.from(spans.ms.subarray(spans.offsets[0], spans.offsets[1]))).toEqual([1000, 2000])
  })

  it('frame runs define when each frame shows', () => {
    // One frame per second from the start, though the medium says 10 ms.
    const { engine } = setup(record([0], [1e6], [2]))
    // P0 at 2500 ms sees the frame shown at 2 s, the square at x [1000, 1100): gaze 1550 is out. P1 at 1200 ms sees the first, x [0, 100): gaze 250 is out.
    expect(dwell(engine)).toEqual([0, 0])
  })

  it('a fixation over a dropped frame is judged on the frame actually shown', () => {
    // P1 fixates 1200 to 1210 ms at gaze x 295. The frame due at 1200 ms
    // (square x [200, 300), the gaze in it) was dropped: the one from 1190 ms
    // (x [190, 290)) stays on screen until 1210 ms, and the gaze is off it.
    const evidence = evidenceOf([[[[2500, 2600, 0]], [[1200, 1210, 0]]]], [[[[1550, 50]], [[295, 50]]]])
    expect(dwell(setup(undefined, evidence).engine)).toEqual([0, 10])
    const dropped = record([0, 210_000], [10_000, 10_000], [20, 79])
    expect(dwell(setup(dropped, evidence).engine)).toEqual([0, 0])
  })

  it('a file of another length moves no key; the window follows its length', () => {
    const { engine, bus } = setup()
    const swap = (file: ReadMediaFile | null) => {
      const meta = engine.metadata
      const cells = engine.cells
      if (!meta || !cells) throw new Error('no data')
      const [command] = planMediaChanges(meta, cells, [{ stimulus: 0, participant: null, file }], 'test')
      if (command) bus.apply(command)
    }
    swap({ file: { name: 'longer.mp4', mime: 'video/mp4', lengthUs: 9e6, frames: null }, kind: 'video', width: 2000, height: 100, blob: new Blob(['v']), timing: { frameUs: 10000, frameSource: 'measured', lengthUs: 9e6, frames: null } })
    expect(engine.metadata?.aois.tracks.map(row => [...row.outline.keyTimeUs])).toEqual([[1e6, 3e6]])
    // The 9 s file still shows at 2500 ms, so P0's fixation is on it again.
    expect(dwell(engine)).toEqual([60, 60])
  })
})
