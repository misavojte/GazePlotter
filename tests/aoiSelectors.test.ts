/**
 * Regression tests for the `getAois` memoization layer.
 *
 * Hot path: every metric query calls `buildAoiSlots` → `getAois`, which used
 * to rebuild the full displayed-AOI list on every call. Memoization keyed by
 * (cell view, stimulus, hit index epoch) collapses repeat calls to O(1).
 *
 * These tests verify:
 *  - Same (cell view, stimulus, epoch) returns the same array reference.
 *  - An AOI edit (a new epoch) invalidates the entry.
 *  - Grouped AOIs (shared display name) still deduplicate to one entry.
 *  - A colour-only edit is an `appearance` epoch: the metric cache holds.
 *  - The returned array is frozen — callers can't corrupt the cache.
 */

import { describe, it, expect, vi } from 'vitest'
import { makeGroupedAoiEngine, testInstance } from './helpers/testEngine'
import { getAois } from '../src/lib/data/engine/selectors/aoiSelectors'
import { query } from '../src/lib/metrics'
import type { DataEngine } from '../src/lib/data/engine/dataEngine.svelte'
import { planAoi } from '../src/lib/data/aois/plan'
import { joinAois } from './helpers/aoiTable'
import { wholeRecording } from '../src/lib/data/engine/timeRange'

const STIM = 1

/** Recolours the first AOI through the planner. */
function recolourFirst(engine: DataEngine, color: string) {
  const meta = engine.metadata
  if (!meta) throw new Error('no data')
  const first = meta.aois.list[0]
  engine.applyAoiEdit(planAoi(meta, [{ type: 'aoi.put', put: [{ name: first.name, color, countBy: first.countBy }], remove: [] }]).edit)
}

describe('getAois — memoization', () => {
  it('returns the same array reference for repeat calls with unchanged state', () => {
    const engine = makeGroupedAoiEngine(['AOI 1', 'AOI 2', 'AOI 3'], [])
    const a = getAois(engine, STIM)
    const b = getAois(engine, STIM)
    expect(a).toBe(b) // referential equality — cache hit
    expect(a.length).toBe(3)
  })

  it('returns a new array after an AOI edit moves the epoch', () => {
    const engine = makeGroupedAoiEngine(['AOI 1', 'AOI 2', 'AOI 3'], [])
    const before = getAois(engine, STIM)
    expect(before.length).toBe(3)

    // Join 'AOI 2' into 'AOI 1': its part counts for AOI 1, and AOI 2 goes.
    joinAois(engine, ['AOI 2'], 'AOI 1')

    const after = getAois(engine, STIM)
    expect(after).not.toBe(before) // cache invalidated by the new epoch
    expect(after.length).toBe(2)
    expect(after.map(a => a.name)).toEqual(['AOI 1', 'AOI 3'])
  })

  it('deduplicates AOIs that share a display name (real grouping)', () => {
    // raws 1, 2, 3, 4 with names ["Logo", "Logo", "Button", "Button"]:
    // getAois returns exactly 2 entries (one per name), not 4.
    const engine = makeGroupedAoiEngine(['Logo', 'Logo', 'Button', 'Button'], [])
    const list = getAois(engine, STIM)
    expect(list.length).toBe(2)
    expect(list.map(a => a.name).sort()).toEqual(['Button', 'Logo'])
  })

  it('a colour-only edit is an appearance epoch and refreshes getAois', () => {
    const engine = makeGroupedAoiEngine(['AOI 1', 'AOI 2'], [])
    const hits = engine.hits
    if (!hits) throw new Error('no hit index')
    const before = getAois(engine, STIM)
    const versionBefore = hits.versionOf(STIM)

    recolourFirst(engine, '#ff00ff')

    const after = getAois(engine, STIM)
    expect(after).not.toBe(before)               // getAois invalidated
    expect(after[0].color).toBe('#ff00ff')       // reflects new color
    expect(hits.epoch.kind).toBe('appearance')   // no number changes
    expect(hits.versionOf(STIM)).toBe(versionBefore) // metric cache safe
  })

  it('color-only save preserves the metric cache (no re-scan)', () => {
    // Scan work is counted by fixation range reads: a scan resolves its
    // iteration range through `CellView.fixationRange` once per scan.
    const engine = makeGroupedAoiEngine(
      ['AOI 1', 'AOI 2'],
      [[0, 100, 0, 1], [100, 200, 0, 2], [200, 300, 0, 1]],
    )
    const cells = engine.cells
    if (!cells) throw new Error('no data')
    const spy = vi.spyOn(cells, 'fixationRange')

    const instance = testInstance('fixationCount', { kind: 'identity-aoi-vector' })
    const scope = { engine, stimulusId: STIM, participantId: 0, spans: wholeRecording() }

    query(instance, scope)
    const afterWarm = spy.mock.calls.length
    expect(afterWarm).toBeGreaterThan(0) // sanity: scan ran

    recolourFirst(engine, '#ff00ff')

    // Cache hit → no fixation iteration.
    query(instance, scope)
    expect(spy.mock.calls.length).toBe(afterWarm)

    // Sanity: getAois saw the new color.
    expect(getAois(engine, STIM)[0].color).toBe('#ff00ff')
  })

  it('returned array is frozen — mutation attempts throw in strict mode', () => {
    const engine = makeGroupedAoiEngine(['AOI 1', 'AOI 2'], [])
    const list: unknown[] = Object(getAois(engine, STIM))
    expect(Object.isFrozen(list)).toBe(true)
    expect(() => {
      list.push({ id: 99 })
    }).toThrow()
  })
})
