/**
 * Counting per medium (design-notes/prepare/board3/60-slice1-plan.md,
 * section 3, step 2): each cell counts on the medium it reads. Two
 * recordings of one stimulus, each with its own screen and its own outlines:
 * each participant is counted on their own, an AOI not drawn on a cell's
 * medium has no value there (not 0), Outside follows each screen's size, a
 * key edit on one medium recounts that cell only, and a file taken away
 * changes no number.
 */
import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois } from '$lib/data/engine'
import { EventStore } from '$lib/data/events/store'
import { RowHits } from '$lib/data/hits/rowHits'
import { stillTrack } from '$lib/data/aois/outlines'
import { PART_DRAWN } from '$lib/data/aois/table'
import { NONE } from '$lib/data/parts/table'
import type { Track } from '$lib/data/hits/types'
import type { DataType } from '$lib/data/types'
import { query } from '$lib/metrics'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { mediaTable, removeFile } from './helpers/media'
import { box as boxShape } from './helpers/outlines'
import { testInstance } from './helpers/testEngine'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { wholeRecording } from '../src/lib/data/engine/timeRange'

/** A still box from its top-left corner, in medium pixels. */
const box = (x: number, y: number, width: number, height: number): Track => stillTrack(boxShape(x + width / 2, y + height / 2, width, height))

// One stimulus, two recordings. P0's own screen (medium 0) is 100 x 100,
// P1's (medium 1) 200 x 200, both at the gaze origin. Box is drawn on both,
// in other places; Corner only on P0's screen. Each participant fixates
// (10, 10) and then (150, 150): off P0's screen, on P1's, inside P1's Box.
const P0_SCREEN = 0
const P1_SCREEN = 1

function dataset(): DataType {
  const rows = [[0, 100, 0], [100, 300, 0]]
  const points = [[10, 10], [150, 150]]
  const evidence = evidenceOf([[rows, rows]], [[points, points]])
  return makeDataType([], {
    stimuli: tableOfRows([['Screen', 'Screen']]),
    participants: tableOfRows([['P0', 'P0'], ['P1', 'P1']]),
    ...aoisFromRows([[]], [], evidence, {
      catalog: [
        { name: 'Box', color: '#ff0000', countBy: 'outline' },
        { name: 'Corner', color: '#0000ff', countBy: 'outline' },
      ],
      outlines: {
        [P0_SCREEN]: { Box: [box(0, 0, 50, 50)], Corner: [box(0, 0, 20, 20)] },
        [P1_SCREEN]: { Box: [box(100, 100, 100, 100)] },
      },
    }),
    events: EventStore.empty(),
    media: mediaTable([
      { stimulus: 0, recording: 0, name: 'p0.png', width: 100, height: 100 },
      { stimulus: 0, recording: 1, name: 'p1.png', width: 200, height: 200 },
    ]),
  })
}

function setup() {
  const engine = new DataEngine()
  engine.loadDataset(dataset())
  const bus = new WorkspaceCommandBus({
    engine,
    errorService: { report: vi.fn() },
    grid: createMockGridStore([]),
    toastState: { addSuccess: vi.fn(), remove: vi.fn() },
  })
  /** Puts `outlines` as the drawn part of `aoi` on `medium`. */
  const put = (medium: number, aoi: string, outlines: Track[]) => {
    const table = engine.metadata?.aois
    if (!table) throw new Error('no data')
    const part = table.parts.partsOf(table.parts.itemNamed(aoi)).find(p => table.parts.partKind[p] === PART_DRAWN)
    return bus.apply({ type: 'track.put', tracks: [{ medium, part: part ?? { drawn: aoi, aoi }, outlines }], source: 'test' })
  }
  return { engine, bus, put }
}

/** Per fixation of participant `p`: the AOIs it counts in. */
function named(engine: DataEngine, p: number): string[][] {
  const { cells, hits, metadata } = engine
  if (!cells || !hits || !metadata) return []
  const block = hits.block(0, p)
  const remap = hits.remap(0)
  const rowHits = new RowHits()
  const r0 = cells.rowStart(0, p)
  const out: string[][] = []
  for (let row = r0; row < cells.rowEnd(0, p); row++) {
    rowHits.resolve(block, row - r0, remap, cells.startMs[row], cells.endMs[row], cells.startMs[row], cells.endMs[row])
    out.push(Array.from({ length: rowHits.count }, (_, k) => metadata.aois.list[rowHits.slots[k]].name).sort())
  }
  return out
}

/** Participant `p`'s dwell per AOI, No AOI and Outside; null for no value. */
function dwell(engine: DataEngine, p: number): Record<string, number | null> {
  const result = query(testInstance('absoluteTime', { kind: 'identity-aoi-vector' }), { engine, stimulusId: 0, participantId: p, spans: wholeRecording() })
  if (result.shape !== 'aoi-vector') throw new Error(`unexpected shape ${result.shape}`)
  const names = getAois(engine, 0).map(a => a.name)
  const value = (v: number) => (Number.isNaN(v) ? null : v)
  const out: Record<string, number | null> = {}
  names.forEach((name, i) => (out[name] = value(result.values[i])))
  out['No AOI'] = value(result.values[names.length])
  out.Outside = value(result.values[names.length + 1])
  return out
}

describe('own screens on one stimulus', () => {
  it('each recording reads its own screen', () => {
    const { engine } = setup()
    const { cells } = engine
    if (!cells) throw new Error('no cells')
    expect([cells.mediumOf(0, 0), cells.mediumOf(0, 1)]).toEqual([P0_SCREEN, P1_SCREEN])
  })

  it('counts each cell on the outlines of its own medium', () => {
    const { engine } = setup()
    expect(named(engine, 0)).toEqual([['Box', 'Corner'], []])
    expect(named(engine, 1)).toEqual([[], ['Box']])
  })

  it('an AOI not drawn on a cell\'s medium has no value there; Outside follows each screen\'s size', () => {
    const { engine } = setup()
    // P0: the second fixation is off a 100 px screen.
    expect(dwell(engine, 0)).toEqual({ Box: 100, Corner: 100, 'No AOI': 0, Outside: 200 })
    // P1: no Corner on this screen, so no value; the 200 px screen holds both fixations.
    expect(dwell(engine, 1)).toEqual({ Box: 200, Corner: null, 'No AOI': 100, Outside: 0 })
  })

  it('a key edit on one medium recounts only the cell that reads it', () => {
    const { engine, put } = setup()
    const hits = engine.hits
    if (!hits) throw new Error('no hits')
    const p0 = hits.block(0, 0)
    const p1 = hits.block(0, 1)
    expect(put(P1_SCREEN, 'Box', [box(0, 0, 50, 50)])).toBe(true)
    expect(hits.block(0, 0)).toBe(p0)
    expect(hits.block(0, 1)).not.toBe(p1)
    expect(named(engine, 0)).toEqual([['Box', 'Corner'], []])
    expect(named(engine, 1)).toEqual([['Box'], []])
  })

  it('a file taken away changes no number', () => {
    const { engine } = setup()
    const before = [dwell(engine, 0), dwell(engine, 1)]
    const media = engine.metadata?.media
    if (!media) throw new Error('no media')
    engine.applyMedia(removeFile(media, P1_SCREEN))
    expect(engine.metadata?.media.fileOf(P1_SCREEN)).toBe(NONE)
    expect([dwell(engine, 0), dwell(engine, 1)]).toEqual(before)
  })
})
