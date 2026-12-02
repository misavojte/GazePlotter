/**
 * End-to-end projection test: ensures that applying a `projection` to a
 * MetricInstance causes `query()` to reshape its result accordingly. Mirrors
 * the engine fixture from metricFormulas.test.ts so the binary reader path
 * is exercised.
 */
import { describe, it, expect } from 'vitest'
import {
  ALL_CAPS,
  makeSingleParticipantEngine,
  makeScope,
  testInstance,
} from './helpers/testEngine'
import {
  query,
  instanceMatchesContract,
  metricLeafKindsInContract,
  getMetric,
  type PlotMetricContract,
} from '../src/lib/metrics'
import { inWindow, leafOf, windowOf } from '../src/lib/metrics/core/projection'

const STIM = 1
const PID = 0

const GLOBAL_SCALAR_CONTRACT: PlotMetricContract = {
  outputShape: 'scalar',
  windowing: 'forbidden',
  crossParticipant: 'samples',
  multiSelect: true,
}

const createEngine = (segmentsForPid: number[][]) =>
  makeSingleParticipantEngine(segmentsForPid, {
    aoiData: [[], [null, ['Nav', 'Nav', 'red'], ['CTA', 'CTA', 'blue']]],
  })



// Segments: [startTime, endTime, categoryId, ...aoiIds]
// category 0 = Fixation. Two fixations: 100ms on Nav, 200ms on CTA.
const SEGMENTS = [
  [0, 100, 0, 1],
  [100, 300, 0, 2],
]

describe('projection via query()', () => {
  it('aoi-vector identity returns raw per-AOI values', () => {
    const engine = createEngine(SEGMENTS)
    const instance = testInstance('absoluteTime', { kind: 'identity-aoi-vector' })
    const r = query(instance, makeScope(engine))
    expect(r.shape).toBe('aoi-vector')
    if (r.shape !== 'aoi-vector') return
    expect(r.values[0]).toBe(100) // Nav
    expect(r.values[1]).toBe(200) // CTA
  })

  it('pick-aoi by name reshapes to scalar', () => {
    const engine = createEngine(SEGMENTS)
    const instance = testInstance('absoluteTime', { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'CTA' } })
    const r = query(instance, makeScope(engine))
    expect(r.shape).toBe('scalar')
    if (r.shape !== 'scalar') return
    expect(r.value).toBe(200)
    expect(r.provenance.projection).toEqual({ kind: 'pick-aoi', aoiRef: { by: 'name', name: 'CTA' } })
    expect(r.provenance.refMissing).toBeUndefined()
  })

  it('pick-aoi missing name sets refMissing in provenance', () => {
    const engine = createEngine(SEGMENTS)
    const instance = testInstance('absoluteTime', { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'DoesNotExist' } })
    const r = query(instance, makeScope(engine))
    expect(r.shape).toBe('scalar')
    if (r.shape !== 'scalar') return
    expect(Number.isNaN(r.value)).toBe(true)
    expect(r.provenance.refMissing).toBe(true)
  })

  it('aggregate-aoi mean excludes noAoi & anyFixation slots', () => {
    const engine = createEngine(SEGMENTS)
    const instance = testInstance('absoluteTime', { kind: 'aggregate-aoi', reducer: 'mean' })
    const r = query(instance, makeScope(engine))
    expect(r.shape).toBe('scalar')
    if (r.shape !== 'scalar') return
    expect(r.value).toBe(150) // (100 + 200) / 2
  })

  it('invalid saved instance drops from contract (matrix-aggregate on probability)', () => {
    const invalid = testInstance('transitionProbability', { kind: 'matrix-aggregate', reducer: 'mean' }, {
      params: { mode: 'fixation', step: 1 },
    })
    expect(instanceMatchesContract(invalid, GLOBAL_SCALAR_CONTRACT, ALL_CAPS)).toBe(false)
  })

  it('aggregate-aoi stays in contract only where the metric names the extreme', () => {
    const proj = { kind: 'aggregate-aoi', reducer: 'max' } as const
    const named = testInstance('absoluteTime', proj)
    // fixationDuration names no extreme (its Summary `statistic` would
    // double-reduce) — a saved instance drops instead of computing something
    // with no defined reading.
    const unnamed = testInstance('fixationDuration', proj, { id: 't2', params: { statistic: 'mean' } })
    expect(instanceMatchesContract(named, GLOBAL_SCALAR_CONTRACT, ALL_CAPS)).toBe(true)
    expect(instanceMatchesContract(unnamed, GLOBAL_SCALAR_CONTRACT, ALL_CAPS)).toBe(false)
  })

  it('the offered leaves include aggregate-aoi only for metrics naming an extreme', () => {
    // Same gate as the saved-instance case above, asked the other way round:
    // what the library OFFERS must equal what an instance may BE, because both
    // now route through the one authority (recipeSupports).
    const offered = (id: string) =>
      metricLeafKindsInContract(getMetric(id)!, GLOBAL_SCALAR_CONTRACT)
    expect(offered('absoluteTime')).toContain('aggregate-aoi')
    expect(offered('timeToFirstFixation')).toContain('aggregate-aoi')
    expect(offered('fixationDuration')).not.toContain('aggregate-aoi')
    expect(offered('visitDuration')).not.toContain('aggregate-aoi')
    expect(offered('firstFixationDuration')).not.toContain('aggregate-aoi')
    // The raw-shape and providesAnyFixation gates travel with it.
    expect(offered('absoluteTime')).toContain('pick-aoi')
    expect(offered('movementDuration')).toEqual(['pick-category'])
  })

  it('valid saved instance stays in contract (matrix-cell on probability)', () => {
    const valid = testInstance('transitionProbability', {
      kind: 'matrix-cell',
      fromAoi: { by: 'name', name: 'Nav' },
      toAoi:   { by: 'name', name: 'CTA' },
    }, { id: 't2', params: { mode: 'fixation', step: 1 } })
    expect(instanceMatchesContract(valid, GLOBAL_SCALAR_CONTRACT, ALL_CAPS)).toBe(true)
  })

  it('transition matrix + matrix-diagonal → aoi-vector', () => {
    const engine = createEngine(SEGMENTS)
    const instance = testInstance('transitionCount', { kind: 'matrix-diagonal' }, { params: { mode: 'fixation' } })
    const r = query(instance, makeScope(engine))
    expect(r.shape).toBe('aoi-vector')
  })
})

describe('windowOf / inWindow', () => {
  const leaf = { kind: 'identity-scalar' } as const
  const window = { windowSize: 500, stepSize: 250 }
  const windowed = { kind: 'windowed', window, inner: leaf } as const

  it('reads the window of a windowed projection and none from a leaf', () => {
    expect(windowOf(windowed)).toEqual(window)
    expect(windowOf(leaf)).toBeUndefined()
  })

  it('wraps a leaf in a window, and returns the bare leaf for a missing or null window', () => {
    expect(inWindow(leaf, window)).toEqual(windowed)
    expect(inWindow(leaf)).toBe(leaf)
    expect(inWindow(leaf, null)).toBe(leaf)
  })

  it('round-trips through leafOf and windowOf', () => {
    expect(inWindow(leafOf(windowed), windowOf(windowed))).toEqual(windowed)
    expect(inWindow(leafOf(leaf), windowOf(leaf))).toEqual(leaf)
  })
})
