import { afterEach, describe, expect, it, vi } from 'vitest'
import { blankScreens } from './helpers/media'
import { FakeHitPort } from './helpers/fakeHitPort'
import { blockBuffers, handleHitMessage } from '$lib/data/hits/hits.worker'
import { computeHits } from '$lib/data/hits/kernel'
import { WorkerHits } from '$lib/data/hits/runner'
import { RowHits } from '$lib/data/hits/rowHits'
import { stillTrack } from '$lib/data/aois/outlines'
import { PART_DRAWN, type AoiCountBy } from '$lib/data/aois/table'
import { DataEngine, type EngineHits } from '$lib/data/engine/dataEngine.svelte'
import { EventStore } from '$lib/data/events/store'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { box as boxShape } from './helpers/outlines'
import {
  FRAME_KEY_LENGTH,
  INTERPOLATION_LINEAR,
  type HitInput,
  type HitReply,
  type Track,
} from '$lib/data/hits/types'

// The hit kernel's worker bridge: the reply carries the same block as an
// inline call, with its buffers transferred, and echoes the request's
// generation so the caller can drop stale replies.


const square = (keys: [number, number][]): Track => ({
  kind: 'box',
  keyTimeUs: Float64Array.from(keys, k => k[0]),
  keyOffsets: Uint32Array.from({ length: keys.length + 1 }, (_, i) => i * FRAME_KEY_LENGTH),
  geometry: Float32Array.from(keys.flatMap(([, cx]) => [0, cx - 50, 0, cx + 50, 100])),
  flags: new Uint8Array(keys.length).fill(INTERPOLATION_LINEAR),
  source: new Uint8Array(keys.length),
  hidden: new Float64Array(0),
})

const frames = {
  startUs: Float64Array.from({ length: 100 }, (_, i) => i * 10000),
  mediaEndUs: 1e6,
}

const inputs: [string, () => HitInput][] = [
  [
    'static',
    () => ({
      mode: 'static',
      units: {
        kind: 'fixation',
        t0: Float64Array.from([0, 1000, 2000, 3000]),
        t1: Float64Array.from([1000, 2000, 3000, 4000]),
        x: Float32Array.from([10, 60, 2000, NaN]),
        y: Float32Array.from([10, 60, 10, 10]),
      },
      parts: [square([[0, 50]]), square([[0, 100]])],
      extent: { width: 1000, height: 1000 },
    }),
  ],
  [
    'frameGrid',
    () => ({
      mode: 'frameGrid',
      units: {
        kind: 'fixation',
        t0: Float64Array.from([62000, 95000]),
        t1: Float64Array.from([148000, 205000]),
        x: Float32Array.from([155, 155]),
        y: Float32Array.from([50, 50]),
      },
      parts: [
        square([
          [0, 50],
          [1e6, 1050],
        ]),
      ],
      extent: { width: 1000, height: 1000 },
      frames,
    }),
  ],
  [
    'samples',
    () => ({
      mode: 'samples',
      units: {
        kind: 'sample',
        timeUs: Float64Array.from([59000, 61000, 65000, 300000]),
        x: Float32Array.from([155, 155, NaN, 155]),
        y: Float32Array.from([50, 50, 50, 50]),
        maxGapUs: 20000,
      },
      parts: [
        square([
          [0, 50],
          [1e6, 1050],
        ]),
      ],
      extent: { width: 1000, height: 1000 },
      frames,
    }),
  ],
]

function doneBlock(reply: HitReply) {
  if (reply.type !== 'done')
    throw new Error(`Expected done, got ${reply.message}`)
  return reply
}

describe('hit worker handler', () => {
  it.each(inputs)(
    '%s: the reply block equals the direct call and echoes the generation',
    (_, input) => {
      // The request crosses a structured clone, as it would to a worker.
      const request = structuredClone({ generation: 42, inputs: [input()] })
      const { reply, transfer } = handleHitMessage(request)
      const done = doneBlock(reply)
      expect(done.generation).toBe(42)
      expect(done.blocks).toEqual([computeHits(input())])
      expect(transfer).toEqual(blockBuffers(done.blocks[0]))
      expect(new Set(transfer).size).toBe(transfer.length)
    }
  )

  it('the blocks of one request survive the transfer back, in order', () => {
    const { reply, transfer } = handleHitMessage({
      generation: 1,
      inputs: [inputs[1][1](), inputs[0][1]()],
    })
    const done = doneBlock(reply)
    const received = structuredClone(done, { transfer })
    expect(received.blocks).toEqual([computeHits(inputs[1][1]()), computeHits(inputs[0][1]())])
    // The worker's copies are detached once transferred.
    expect(done.blocks[0].partialT0.length).toBe(0)
  })

  it('an input that breaks the kernel contract fails with its generation echoed', () => {
    const input = inputs[0][1]()
    const { reply } = handleHitMessage({
      generation: 8,
      inputs: [
        {
          ...input,
          parts: [
            square([
              [0, 50],
              [10, 60],
            ]),
          ],
        },
      ],
    })
    expect(reply.type).toBe('fail')
    expect(reply.generation).toBe(8)
  })
})

describe('hit worker registration', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('inside a worker scope, a message is answered with the buffers transferred', async () => {
    const posted: { message: unknown; options: unknown }[] = []
    const scope: {
      onmessage: ((event: { data: unknown }) => void) | null
      postMessage: (message: unknown, options: unknown) => void
    } = {
      onmessage: null,
      postMessage: (message, options) => posted.push({ message, options }),
    }
    vi.stubGlobal('WorkerGlobalScope', class {})
    vi.stubGlobal('self', scope)
    vi.resetModules()
    await import('$lib/data/hits/hits.worker')

    expect(scope.onmessage).not.toBeNull()
    scope.onmessage?.({ data: { generation: 3, inputs: [inputs[0][1]()] } })
    expect(posted).toHaveLength(1)
    const { reply, transfer } = handleHitMessage({
      generation: 3,
      inputs: [inputs[0][1]()],
    })
    expect(posted[0].message).toEqual(reply)
    expect(posted[0].options).toEqual({ transfer })
  })
})

// The app's path: the engine recounts through one worker. A fake port
// stands in for it (`FakeHitPort`).

const outlineBox = (x: number, y: number, width: number, height: number) =>
  stillTrack(boxShape(x + width / 2, y + height / 2, width, height))

// Stimulus S0 with AOIs A and B; each of two participants has two
// fixations, at (5, 5) and (80, 80), and the export says both hit A. B
// counts its outlines.
function engineWith(hits: EngineHits | undefined) {
  const rows = [[0, 100, 0, 0], [100, 200, 0, 0]]
  const points = [[5, 5], [80, 80]]
  const evidence = evidenceOf([[rows, rows]], [[points, points]])
  const engine = new DataEngine(hits)
  engine.loadDataset(
    makeDataType([], {
      stimuli: tableOfRows([['S0', 'S0']]),
      participants: tableOfRows([['P0', 'P0'], ['P1', 'P1']]),
      ...aoisFromRows([[['A', 'A', '#ff0000'], ['B', 'B', '#0000ff']]], [], evidence),
      events: EventStore.empty(),
  media: blankScreens(1),
    })
  )
  const bus = new WorkspaceCommandBus({
    engine,
    errorService: { report: vi.fn() },
    grid: createMockGridStore([]),
    toastState: { addSuccess: vi.fn(), remove: vi.fn() },
  })
  const entry = engine.metadata?.aois.list.find(e => e.name === 'B')
  if (!entry) throw new Error('no AOI B')
  bus.apply({ type: 'aoi.put', put: [{ ...entry, countBy: 'outline' }], remove: [], source: 'test' })
  /** B's outline: a 20 px box from (x, x). */
  const put = (x: number) => {
    const table = engine.metadata?.aois
    const id = table?.parts.itemNamed('B')
    const part = table && id !== undefined ? table.parts.partsOf(id).find(p => table.parts.partKind[p] === PART_DRAWN && table.parts.partName[p] === 'B') : undefined
    bus.apply({ type: 'track.put', tracks: [{ medium: 0, part: part ?? { drawn: 'B', aoi: 'B' }, outlines: [outlineBox(x, x, 20, 20)] }], source: 'test' })
  }
  return { engine, put }
}

/** The AOIs each fixation of S0 counts in for one participant, read through the hit index. */
function named(engine: DataEngine, participant = 0): string[][] {
  const { cells, hits, metadata } = engine
  if (!cells || !hits || !metadata) return []
  const block = hits.block(0, participant)
  const remap = hits.remap(0)
  const rowHits = new RowHits()
  const r0 = cells.rowStart(0, participant)
  const out: string[][] = []
  for (let row = r0; row < cells.rowEnd(0, participant); row++) {
    rowHits.resolve(block, row - r0, remap, cells.startMs[row], cells.endMs[row], cells.startMs[row], cells.endMs[row])
    out.push(Array.from({ length: rowHits.count }, (_, k) => metadata.aois.list[rowHits.slots[k]].name).sort())
  }
  return out
}

/** An engine recounting through a fake worker, and one counting inline, given the same edits. */
function pair() {
  const port = new FakeHitPort()
  const recounted = vi.fn()
  const deferred = engineWith({ runner: new WorkerHits(() => port), recounted })
  const inline = engineWith(undefined)
  const put = (x: number) => {
    deferred.put(x)
    inline.put(x)
  }
  return { port, recounted, deferred: deferred.engine, inline: inline.engine, put }
}

describe('recounts in the worker', () => {
  it('a recount lands as the inline count would, by epoch, after the stimulus read as it was', () => {
    const { port, recounted, deferred, inline, put } = pair()
    expect(named(deferred)).toEqual([['A'], ['A']])

    put(70)
    // In flight: the stimulus still reads wholly as it was; the version moves when the blocks land.
    expect(port.queue).toHaveLength(1)
    expect(named(deferred)).toEqual([['A'], ['A']])
    const version = deferred.hits?.versionOf(0)
    expect(recounted).not.toHaveBeenCalled()

    port.answer()
    expect(named(deferred)).toEqual([['A'], ['A', 'B']])
    expect(deferred.hits?.block(0, 0)).toEqual(inline.hits?.block(0, 0))
    expect(deferred.hits?.versionOf(0)).not.toBe(version)
    expect(recounted).toHaveBeenCalledOnce()
    expect(deferred.hitEpoch).toMatchObject({ kind: 'hits', stimuli: [0] })
  })

  it('a stale reply is dropped: only the latest edit lands', () => {
    const { port, recounted, deferred, inline, put } = pair()
    named(deferred)
    put(70)
    put(0)
    expect(port.queue).toHaveLength(2)
    port.answer()
    // The first edit's blocks are stale: the stimulus still reads as before both.
    expect(named(deferred)).toEqual([['A'], ['A']])
    expect(recounted).not.toHaveBeenCalled()

    port.answer()
    expect(named(deferred)).toEqual([['A', 'B'], ['A']])
    expect(deferred.hits?.block(0, 0)).toEqual(inline.hits?.block(0, 0))
    expect(recounted).toHaveBeenCalledOnce()
  })

  it('a cell first read during a recount reads as its stimulus was, then counts anew', () => {
    const { port, deferred, inline, put } = pair()
    named(deferred)
    put(70)
    // P1 was never read: it builds on the state P0 still shows, so no number mixes two states.
    expect(named(deferred, 1)).toEqual([['A'], ['A']])
    port.answer()
    expect(named(deferred, 1)).toEqual([['A'], ['A', 'B']])
    expect(deferred.hits?.block(0, 1)).toEqual(inline.hits?.block(0, 1))
  })

  it('a worker that breaks leaves the next read to count on this thread', () => {
    const { port, recounted, deferred, put } = pair()
    named(deferred)
    put(70)
    // Node has no ErrorEvent: an Event with its fields stands in.
    port.onerror?.(Object.assign(new Event('error'), { message: 'gone', filename: '', lineno: 0, colno: 0, error: null }))
    expect(recounted).toHaveBeenCalledOnce()
    expect(named(deferred)).toEqual([['A'], ['A', 'B']])
  })

  it('a stimulus nobody read recounts at once, without the worker', () => {
    const { port, recounted, deferred, put } = pair()
    put(70)
    expect(port.queue).toHaveLength(0)
    expect(recounted).not.toHaveBeenCalled()
    expect(named(deferred)).toEqual([['A'], ['A', 'B']])
  })
})
