import { renamePatch } from '../src/lib/data/parts/library'
import { setGroups } from './helpers/aoiTable'
import { planAoi } from '$lib/data/aois/plan'
/**
 * Metric cache behavior: what must be answered from cache and what must
 * invalidate it.
 *
 * The bucket is keyed on the STRUCTURAL AoiGroupReader version (grouping /
 * visibility changes); slot ORDER and NAME signatures ride in the cache key,
 * so a pure AOI reorder misses (slot order follows display order) while a
 * color-only edit still hits (pinned in aoiSelectors.test.ts). Participant /
 * stimulus edits change neither, so re-deriving plots after a participant
 * rename is answered entirely from cache (the motivating large-dataset stall).
 */
import { describe, it, expect, vi } from 'vitest'
import { makeTestEngine, testInstance } from './helpers/testEngine'
import type { DataEngine } from '../src/lib/data/engine/dataEngine.svelte'
import {
  query,
  queryBatch,
  queryGroup,
  type MetricInstance,
  type Scope,
} from '../src/lib/metrics'
import { sharedRanges, wholeRecording } from '../src/lib/data/engine/timeRange'

const STIM = 1

// Slot layout (2 AOIs): 0=AOI1, 1=AOI2, 2=noAoi, 3=anyFixation
// Default data — P0 fixations: AOI1 ×2, AOI2 ×1. P1: AOI2 ×1, AOI1 ×1.
const DEFAULT_SEGMENTS: number[][][] = [
  [
    [0, 100, 0, 1],
    [100, 200, 0, 2],
    [200, 300, 0, 1],
  ],
  [
    [0, 150, 0, 2],
    [150, 300, 0, 1],
  ],
]

// The REAL AoiGroupReader is wired ('group'), so version semantics are the
// engine's own: an AOI edit invalidates via updateMap(), exactly as production
// calls it, instead of a hand-rolled version stub.
function createEngine(perParticipant: number[][][] = DEFAULT_SEGMENTS) {
  return makeTestEngine([[], perParticipant], {
    participants: [['P0', 'P0'], ['P1', 'P1']],
  })
}

function vectorInst(id: string, baseId: string): MetricInstance {
  return testInstance(baseId, { kind: 'identity-aoi-vector' }, { id })
}

/** An AOI pick carrying a summary `statistic` (the summary-projection channel). */
function pickInst(
  id: string,
  baseId: string,
  statistic: 'mean' | 'median' | 'max' | 'min',
): MetricInstance {
  return testInstance(baseId, { kind: 'pick-aoi', aoiRef: { by: 'slot', slot: 0 }, statistic }, { id })
}

function windowedInst(id: string, baseId: string): MetricInstance {
  return testInstance(baseId, {
    kind: 'windowed',
    window: { windowSize: 100, stepSize: 100 },
    inner: { kind: 'identity-aoi-vector' },
  }, { id })
}

function cellsOf(engine: DataEngine) {
  const cells = engine.cells
  if (!cells) throw new Error('no data')
  return cells
}

describe('metric cache', () => {
  it('answers a repeat query from cache after a participant rename (no rescan)', () => {
    const engine = createEngine()
    const s: Scope = { engine, stimulusId: STIM, participantId: 0, spans: wholeRecording() }
    const inst = vectorInst('fc', 'fixationCount')

    const first = query(inst, s)
    const participants = engine.metadata?.participants
    if (!participants) throw new Error('no participants')
    engine.applyLibrary('participants', renamePatch(participants, 0, 'Renamed participant'))
    const spy = vi.spyOn(cellsOf(engine), 'fixationRange')
    const second = query(inst, s)

    expect(spy).not.toHaveBeenCalled()
    expect(second).toEqual(first)
  })

  it('queryBatch consults the same cache — a repeat batch never rescans', () => {
    const engine = createEngine()
    const s: Scope = { engine, stimulusId: STIM, participantId: 0, spans: wholeRecording() }
    const insts = [vectorInst('fc', 'fixationCount'), vectorInst('at', 'absoluteTime')]

    const r1 = queryBatch(insts, s)
    const spy = vi.spyOn(cellsOf(engine), 'fixationRange')
    const r2 = queryBatch(insts, s)

    expect(spy).not.toHaveBeenCalled()
    expect(r2).toEqual(r1)
  })

  it('caches windowed queries; group and per-participant results are readonly and shared', () => {
    const engine = createEngine()
    const group = { engine, stimulusId: STIM, ranges: sharedRanges([0, 1]), range: {} }
    const inst = windowedInst('w', 'absoluteTime')

    const g1 = queryGroup(inst, group)
    const spy = vi.spyOn(cellsOf(engine), 'fixationRange')
    const g2 = queryGroup(inst, group)
    expect(spy).not.toHaveBeenCalled()
    // The group result itself is cached: the SAME arrays, readonly by type.
    if (g1.shape !== 'aoi-vector-timeseries' || g2.shape !== 'aoi-vector-timeseries') throw new Error('unexpected shape')
    expect(g2.vectors).toBe(g1.vectors)
    expect(g2.timeline).toBe(g1.timeline)

    // Per-participant windowed results are zero-copy: the SAME arrays are
    // shared across hits, readonly by type. They are not frozen: a frozen
    // array of numbers boxes every element in V8.
    const scope = { engine, stimulusId: STIM, participantId: 0, spans: wholeRecording() }
    const q1 = query(inst, scope)
    const q2 = query(inst, scope)
    if (q1.shape !== 'aoi-vector-timeseries' || q2.shape !== 'aoi-vector-timeseries')
      throw new Error('unexpected shape')
    expect(q2.vectors).toBe(q1.vectors)
  })

  it('a group result is cached per participant set, reduction and projection', () => {
    const engine = createEngine()
    const both = { engine, stimulusId: STIM, ranges: sharedRanges([0, 1]), range: {} }
    const inst = vectorInst('v', 'absoluteTime')
    const valuesOf = (r: ReturnType<typeof queryGroup>) => {
      if (r.shape !== 'aoi-vector') throw new Error('unexpected shape')
      return r.values
    }

    const mean = valuesOf(queryGroup(inst, both))
    expect(valuesOf(queryGroup(inst, both))).toBe(mean)
    // Another participant set, another reduction, another projection: each its own result.
    const one = valuesOf(queryGroup(inst, { ...both, ranges: sharedRanges([0]), range: {} }))
    expect(one).not.toBe(mean)
    expect(one).toEqual(valuesOf(query(inst, { engine, stimulusId: STIM, participantId: 0, spans: wholeRecording() })))
    const sum = valuesOf(queryGroup({ ...inst, reduction: 'sum' }, both))
    expect(sum[0]).toBeCloseTo(mean[0] * 2)
    const pick = queryGroup(pickInst('p', 'absoluteTime', 'mean'), both)
    if (pick.shape !== 'scalar') throw new Error('unexpected shape')
    expect(pick.value).toBe(mean[0])
  })

  it('queryBatch equals per-instance query for every recipe (scan equivalence)', () => {
    // The batch scanner and the single-scan path inline the same fixation
    // decode + slot-resolve + dedupe block (kept duplicated for speed —
    // a shared per-fixation callback measured ~15% slower). This equivalence
    // pin is what keeps the copies from drifting. The data exercises both
    // invariants: a fixation tagged with a duplicate raw AOI id (dedupe) and
    // an out-of-selection AOI (resolves to no slot).
    //
    // Durations on the kept AOI are deliberately UNEQUAL (100 / 200 / 600 →
    // mean 300, median 200, max 600, min 100). With equal durations every
    // summary statistic coincides and the sample-summarizing instances below
    // would agree across paths no matter which statistic the batch used.
    const segs: number[][][] = [
      [
        [0, 100, 0, 1, 1], // duplicate raw id → one slot after dedupe
        [100, 200, 0, 2], // outside the selection → resolves to no slots
        [200, 400, 0, 1, 2], // mixed: one selected + one out-of-selection
        [400, 1000, 0, 1], // the long one, so the statistics diverge
        [1000, 1100, 0], // no AOI at all
      ],
    ]
    const selections = [{ id: 9, name: 'Focus', members: ['AOI 1'] }]
    // Fresh engines per path so neither can serve the other's cache entries.
    const e1 = createEngine(segs)
    const e2 = createEngine(segs)
    setGroups(e1, selections)
    setGroups(e2, selections)
    const instances = () => [
      vectorInst('fc', 'fixationCount'),
      vectorInst('at', 'absoluteTime'),
      vectorInst('rt', 'relativeTime'),
      vectorInst('vc', 'visitCount'),
      // Sample-summarizing recipes with a NON-MEAN summary on the pick. The
      // batch path builds its own InitCtx, so it must read the statistic off
      // each instance's projection rather than assume mean — otherwise it
      // computes the mean AND writes it into the raw cache under the median's
      // key, poisoning the single path that shares that entry.
      pickInst('fd-med', 'fixationDuration', 'median'),
      pickInst('vd-max', 'visitDuration', 'max'),
      pickInst('fd-mean', 'fixationDuration', 'mean'),
    ]

    const batch = queryBatch(instances(), {
      engine: e1,
      stimulusId: STIM,
      participantId: 0, spans: wholeRecording(),
      aoiSelectionId: 9,
    })
    for (const inst of instances()) {
      const single = query(inst, {
        engine: e2,
        stimulusId: STIM,
        participantId: 0, spans: wholeRecording(),
        aoiSelectionId: 9,
      })
      expect(batch.get(inst.id), inst.baseId).toEqual(single)
    }
  })

  it('an AOI edit invalidates: rescans and reflects new slot order (reorder bug pin)', () => {
    const engine = createEngine()
    const s: Scope = { engine, stimulusId: STIM, participantId: 0, spans: wholeRecording() }
    const inst = vectorInst('fc', 'fixationCount')

    const before = query(inst, s)
    if (before.shape !== 'aoi-vector') throw new Error('unexpected shape')
    expect(before.values[0]).toBe(2) // AOI 1
    expect(before.values[1]).toBe(1) // AOI 2

    // Reorder AOIs (the study order flips) through the engine's AOI edit;
    // slot order is the study order, so cached vectors indexed by the OLD
    // order are stale.
    const meta = engine.metadata
    if (!meta) throw new Error('no metadata')
    engine.applyAoiEdit(planAoi(meta, [{ type: 'aoi.order', names: meta.aois.list.map(e => e.name).reverse() }]).edit)

    const spy = vi.spyOn(cellsOf(engine), 'fixationRange')
    const after = query(inst, s)
    expect(spy).toHaveBeenCalled()
    if (after.shape !== 'aoi-vector') throw new Error('unexpected shape')
    expect(after.values[0]).toBe(1) // AOI 2 first now
    expect(after.values[1]).toBe(2) // AOI 1 second
  })
})
