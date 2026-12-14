/**
 * Unit tests for the projection layer — pure logic, no engine needed.
 * Covers leaf reshape, AOI resolution, missing-AOI semantics, cache keys and
 * labels for the wrapper variant.
 */
import { describe, it, expect } from 'vitest'
import {
  applyProjection,
  projectionOutputShape,
  projectionToLabel,
  projectionCacheKey,
  PROJECTION_LEAVES,
  identityFor,
  type Projection,
} from '../src/lib/metrics/core/projection'

const AOIS = ['Nav', 'CTA', 'Hero']

describe('projectionOutputShape', () => {
  it('reads leaf shape from registry', () => {
    expect(projectionOutputShape({ kind: 'identity-aoi-vector' })).toBe('aoi-vector')
    expect(projectionOutputShape({ kind: 'aggregate-aoi', reducer: 'mean' })).toBe('scalar')
    expect(projectionOutputShape({ kind: 'matrix-diagonal' })).toBe('aoi-vector')
  })
  it('windowed × scalar-leaf → scalar-timeseries', () => {
    expect(projectionOutputShape({
      kind: 'windowed',
      window: { windowSize: 100, stepSize: 100 },
      inner: { kind: 'identity-scalar' },
    })).toBe('scalar-timeseries')
    expect(projectionOutputShape({
      kind: 'windowed',
      window: { windowSize: 100, stepSize: 100 },
      inner: { kind: 'aggregate-aoi', reducer: 'max' },
    })).toBe('scalar-timeseries')
  })
  it('windowed × aoi-vector-leaf → aoi-vector-timeseries', () => {
    expect(projectionOutputShape({
      kind: 'windowed',
      window: { windowSize: 500, stepSize: 500 },
      inner: { kind: 'identity-aoi-vector' },
    })).toBe('aoi-vector-timeseries')
    expect(projectionOutputShape({
      kind: 'windowed',
      window: { windowSize: 500, stepSize: 500 },
      inner: { kind: 'matrix-diagonal' },
    })).toBe('aoi-vector-timeseries')
  })
})

describe('PROJECTION_LEAVES: rawShapes compatibility', () => {
  it('identity leaves map 1:1 to raw shapes', () => {
    expect(PROJECTION_LEAVES['identity-scalar'].rawShapes).toEqual(['scalar'])
    expect(PROJECTION_LEAVES['identity-aoi-vector'].rawShapes).toEqual(['aoi-vector'])
    expect(PROJECTION_LEAVES['identity-aoi-pair-matrix'].rawShapes).toEqual(['aoi-pair-matrix'])
  })
  it('aoi-vector reducers require aoi-vector raw', () => {
    expect(PROJECTION_LEAVES['pick-aoi'].rawShapes).toEqual(['aoi-vector'])
    expect(PROJECTION_LEAVES['aggregate-aoi'].rawShapes).toEqual(['aoi-vector'])
  })
  it('matrix projections require aoi-pair-matrix raw', () => {
    for (const k of ['matrix-diagonal', 'matrix-row', 'matrix-col', 'matrix-cell', 'matrix-aggregate'] as const) {
      expect(PROJECTION_LEAVES[k].rawShapes).toEqual(['aoi-pair-matrix'])
    }
  })
})

describe('identityFor', () => {
  it('maps raw shapes to matching identity leaves', () => {
    expect(identityFor('scalar')).toEqual({ kind: 'identity-scalar' })
    expect(identityFor('aoi-vector')).toEqual({ kind: 'identity-aoi-vector' })
    expect(identityFor('aoi-pair-matrix')).toEqual({ kind: 'identity-aoi-pair-matrix' })
  })
})

// Three AOIs: [Nav, CTA, Hero, No AOI, Outside, Any fixation].
const SLOTS = { totalSlots: 6, noAoiSlot: 3, outsideSlot: 4, anyFixationSlot: 5, entries: [3, 4] }
const ctx = (rawValues: number[]) => ({ aoiNames: AOIS, slots: SLOTS, rawValues })

describe('applyProjection on aoi-vector', () => {
  const raw = [10, 20, 30, 5, 2, 67] // [AOI0, AOI1, AOI2, noAoi, outside, anyFix]

  it('pick-aoi by name', () => {
    const p: Projection = { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'CTA' } }
    const out = applyProjection(p, ctx(raw))
    expect(out.values).toEqual([20])
    expect(out.refMissing).toBe(false)
  })

  it('pick-aoi missing name → NaN + refMissing flag', () => {
    const p: Projection = { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'Nope' } }
    const out = applyProjection(p, ctx(raw))
    expect(Number.isNaN(out.values[0])).toBe(true)
    expect(out.refMissing).toBe(true)
  })

  it('pick-any-fixation reads the layout\'s Any fixation slot', () => {
    const out = applyProjection({ kind: 'pick-any-fixation' }, ctx(raw))
    expect(out.values).toEqual([67])
  })

  it('aggregate-aoi mean ignores noAoi, outside + anyFixation slots', () => {
    const p: Projection = { kind: 'aggregate-aoi', reducer: 'mean' }
    const out = applyProjection(p, ctx(raw))
    expect(out.values).toEqual([20])
  })

  it('aggregate-aoi median', () => {
    const p: Projection = { kind: 'aggregate-aoi', reducer: 'median' }
    const out = applyProjection(p, ctx([1, 2, 100, 0, 0, 103]))
    expect(out.values).toEqual([2])
  })
})

describe('applyProjection on aoi-pair-matrix', () => {
  // Index = slot: side 5 (3 AOIs, No AOI, Outside). Flat row-major 0..24.
  const raw = Array.from({ length: 25 }, (_, i) => i)

  it('diagonal yields aoi-vector over every slot, Any fixation NaN', () => {
    const p: Projection = { kind: 'matrix-diagonal' }
    const out = applyProjection(p, ctx(raw))
    expect(out.values.slice(0, 5)).toEqual([0, 6, 12, 18, 24])
    expect(out.values).toHaveLength(6)
    expect(Number.isNaN(out.values[5])).toBe(true)
  })

  it('matrix-row by name', () => {
    const p: Projection = { kind: 'matrix-row', aoiRef: { by: 'name', name: 'CTA' } }
    const out = applyProjection(p, ctx(raw))
    expect(out.values.slice(0, 5)).toEqual([5, 6, 7, 8, 9])
  })

  it('matrix-col by slot', () => {
    const p: Projection = { kind: 'matrix-col', aoiRef: { by: 'slot', slot: 2 } }
    const out = applyProjection(p, ctx(raw))
    expect(out.values.slice(0, 5)).toEqual([2, 7, 12, 17, 22])
  })

  it('matrix-aggregate mean including diagonal', () => {
    const p: Projection = { kind: 'matrix-aggregate', reducer: 'mean' }
    const out = applyProjection(p, ctx(raw))
    expect(out.values[0]).toBeCloseTo(12)
  })

  it('matrix-aggregate leaves absent rows and columns out', () => {
    // Outside absent (NaN row and column): the mean is over the 4 × 4 cells.
    const masked = raw.map((v, i) => (Math.floor(i / 5) === 4 || i % 5 === 4 ? Number.NaN : v))
    const out = applyProjection({ kind: 'matrix-aggregate', reducer: 'mean' }, ctx(masked))
    expect(out.values[0]).toBeCloseTo(9)
  })

  it('matrix-cell picks a single (from → to) cell', () => {
    const p: Projection = {
      kind: 'matrix-cell',
      fromAoi: { by: 'name', name: 'Nav' },
      toAoi:   { by: 'name', name: 'Hero' },
    }
    const out = applyProjection(p, ctx(raw))
    // row=0 (Nav), col=2 (Hero), side=5 → raw[0*5 + 2] = 2
    expect(out.values).toEqual([2])
    expect(out.refMissing).toBe(false)
  })

  it('matrix-cell missing AOI → NaN + refMissing flag', () => {
    const p: Projection = {
      kind: 'matrix-cell',
      fromAoi: { by: 'name', name: 'Nav' },
      toAoi:   { by: 'name', name: 'Nope' },
    }
    const out = applyProjection(p, ctx(raw))
    expect(Number.isNaN(out.values[0])).toBe(true)
    expect(out.refMissing).toBe(true)
  })

  it('matrix-aggregate sum excluding diagonal', () => {
    const p: Projection = { kind: 'matrix-aggregate', reducer: 'sum', exclude: 'diagonal' }
    const out = applyProjection(p, ctx(raw))
    expect(out.values[0]).toBe(240) // 300 total − 60 diag
  })
})

describe('wrapper: applyProjection delegates to inner leaf', () => {
  it('windowed leaf applies inner to raw values', () => {
    const windowed: Projection = {
      kind: 'windowed',
      window: { windowSize: 100, stepSize: 100 },
      inner: { kind: 'aggregate-aoi', reducer: 'mean' },
    }
    const out = applyProjection(windowed, ctx([10, 20, 30, 5, 0, 65]))
    expect(out.values).toEqual([20]) // mean of 10,20,30
  })
})

describe('projectionToLabel', () => {
  it('empty string for identity leaves', () => {
    expect(projectionToLabel({ kind: 'identity-scalar' }, 'ms')).toBe('')
  })
  it('aoi reducer for aggregate-aoi (generic fallback, no metric context)', () => {
    expect(projectionToLabel({ kind: 'aggregate-aoi', reducer: 'mean' }, 'ms'))
      .toMatch(/mean across AOIs/i)
  })
  it('aggregate-aoi speaks the metric-named meaning when the context provides one', () => {
    const ctx = { aoiAggregate: { max: 'most-dwelled AOI', min: 'least-dwelled AOI' } }
    expect(projectionToLabel({ kind: 'aggregate-aoi', reducer: 'max' }, 'ms', ctx))
      .toBe('most-dwelled AOI')
    expect(projectionToLabel({ kind: 'aggregate-aoi', reducer: 'min' }, 'ms', ctx))
      .toBe('least-dwelled AOI')
    // A reducer the metric leaves unnamed falls back to the generic phrase.
    expect(projectionToLabel({ kind: 'aggregate-aoi', reducer: 'max' }, 'ms', { aoiAggregate: { min: 'first-reached AOI' } }))
      .toBe('max across AOIs')
  })
  it('non-overlapping window: "<N> ms window"', () => {
    const p: Projection = {
      kind: 'windowed',
      window: { windowSize: 500, stepSize: 500 },
      inner: { kind: 'identity-scalar' },
    }
    expect(projectionToLabel(p, 'ms')).toBe('500 ms bins')
  })
  it('sliding window: "<N> ms window, <S> ms step" (comma, not slash — / is for units)', () => {
    const p: Projection = {
      kind: 'windowed',
      window: { windowSize: 1000, stepSize: 100 },
      inner: { kind: 'identity-scalar' },
    }
    expect(projectionToLabel(p, 'ms')).toBe('1000 ms bins, 100 ms step')
  })
  it('fixation-windowed RQA renders unit as "fix"', () => {
    const p: Projection = {
      kind: 'windowed',
      window: { windowSize: 20, stepSize: 1 },
      inner: { kind: 'identity-scalar' },
    }
    expect(projectionToLabel(p, 'fixations')).toBe('20 fix bins, 1 fix step')
  })
  it('inner-leaf label joined with the window via "·"', () => {
    const p: Projection = {
      kind: 'windowed',
      window: { windowSize: 500, stepSize: 500 },
      inner: { kind: 'aggregate-aoi', reducer: 'max' },
    }
    expect(projectionToLabel(p, 'ms')).toMatch(/max across AOIs · 500 ms bins/)
    expect(projectionToLabel(p, 'ms', { aoiAggregate: { max: 'most-dwelled AOI' } }))
      .toBe('most-dwelled AOI · 500 ms bins')
  })
})

describe('projectionCacheKey', () => {
  it('stable key per projection kind + config', () => {
    const a = projectionCacheKey({ kind: 'pick-aoi', aoiRef: { by: 'slot', slot: 2 } })
    const b = projectionCacheKey({ kind: 'pick-aoi', aoiRef: { by: 'slot', slot: 2 } })
    expect(a).toBe(b)
  })
  it('differs when windowed', () => {
    const leaf: Projection = { kind: 'identity-scalar' }
    const wrapped: Projection = {
      kind: 'windowed', window: { windowSize: 100, stepSize: 100 }, inner: { kind: 'identity-scalar' },
    }
    expect(projectionCacheKey(leaf)).not.toBe(projectionCacheKey(wrapped))
  })
})
