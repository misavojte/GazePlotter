import { describe, it, expect } from 'vitest'
import {
  formatQuantity,
  formatInstanceLabel,
  withQualifiers,
  withoutQualifiers,
  rangeQualifier,
  timeRangeQualifier,
  msText,
  timeSpanRows,
  binRow,
} from '../src/lib/plots/shared/labels'
import type { MetricInstance } from '../src/lib/metrics'

function buildInstance(label: string, baseId = 'absoluteTime'): MetricInstance {
  return { id: 'i', baseId, params: {}, label, projection: { kind: 'identity-aoi-vector' } }
}

describe('formatQuantity (IUPAC)', () => {
  it('joins quantity and unit with " / "', () => {
    expect(formatQuantity('Absolute dwell time', 'ms')).toBe('Absolute dwell time / ms')
    expect(formatQuantity('Transition probability', '%')).toBe('Transition probability / %')
  })
  it('drops the unit when empty / nullish', () => {
    expect(formatQuantity('Order index', '')).toBe('Order index')
    expect(formatQuantity('Order index', null)).toBe('Order index')
    expect(formatQuantity('Order index')).toBe('Order index')
  })
  it('trims whitespace on both parts', () => {
    expect(formatQuantity('  Fixation count  ', ' count ')).toBe('Fixation count / count')
  })
})

describe('formatInstanceLabel', () => {
  // The metric is DERIVED from the instance's baseId, never passed alongside
  // it — so these use real registered ids (absoluteTime / ms, fixationCount /
  // count) and a mismatched (instance, metric) pair is unrepresentable.
  it('uses the instance label (carries projection) + the metric unit', () => {
    expect(formatInstanceLabel(buildInstance('Time on AOI · 500 ms window', 'absoluteTime')))
      .toBe('Time on AOI · 500 ms window / ms')
  })
  it('prefers the instance label over the metric generic name', () => {
    expect(formatInstanceLabel(buildInstance('My renamed metric', 'fixationCount')))
      .toBe('My renamed metric / count')
  })
  it('falls back to the metric generic name when the instance has no label', () => {
    expect(formatInstanceLabel(buildInstance('', 'fixationCount'))).toBe('Fixation count / count')
  })
  it('uses the explicit fallback when no instance resolves', () => {
    expect(formatInstanceLabel(null, 'Similarity')).toBe('Similarity')
    expect(formatInstanceLabel(null)).toBe('Value')
    // An instance naming a metric that no longer exists degrades the same way.
    expect(formatInstanceLabel(buildInstance('', 'goneMetric'), 'Similarity')).toBe('Similarity')
  })
})

describe('withQualifiers (mid-dot grammar)', () => {
  it('returns the primary unchanged when no qualifiers', () => {
    expect(withQualifiers('Transition probability / %')).toBe('Transition probability / %')
  })
  it('appends one qualifier after a mid-dot', () => {
    expect(withQualifiers('Transition probability / %', 'No-AOI excluded'))
      .toBe('Transition probability / % (No-AOI excluded)')
  })
  it('joins several qualifiers with mid-dots', () => {
    expect(withQualifiers('Fixation count / count', 'mean ± 95% CI', 't ∈ [100, 5000] ms'))
      .toBe('Fixation count / count (mean ± 95% CI; t ∈ [100, 5000] ms)')
  })
  it('drops falsy and blank qualifiers (so callers can inline conditionals)', () => {
    expect(withQualifiers('Q', false, null, undefined, '', '   ', 'kept'))
      .toBe('Q (kept)')
  })
})

describe('rangeQualifier (math-interval notation, no "/")', () => {
  it('renders a closed interval with a trailing plain unit', () => {
    expect(rangeQualifier('t', 100, 5000, 'ms')).toBe('t ∈ [100, 5000] ms')
  })
  it('renders half-open bounds', () => {
    expect(rangeQualifier('t', 100, 0, 'ms')).toBe('t ≥ 100 ms')
    expect(rangeQualifier('t', 0, 5000, 'ms')).toBe('t ≤ 5000 ms')
  })
  it('omits the unit when none given (e.g. order index)', () => {
    expect(rangeQualifier('i', 5, 20)).toBe('i ∈ [5, 20]')
    expect(rangeQualifier('i', 5, 0)).toBe('i ≥ 5')
  })
  it('returns null when no bound is set', () => {
    expect(rangeQualifier('t', 0, 0, 'ms')).toBeNull()
  })
  it('rounds fractional bounds to whole numbers in every form', () => {
    expect(rangeQualifier('t', 0, 20086.5234375, 'ms')).toBe('t ≤ 20087 ms')
    expect(rangeQualifier('t', 99.4, 0, 'ms')).toBe('t ≥ 99 ms')
    expect(rangeQualifier('t', 99.6, 20086.4, 'ms')).toBe('t ∈ [100, 20086] ms')
  })
})

describe('timeRangeQualifier', () => {
  it('renders a closed interval when both bounds are set', () => {
    expect(timeRangeQualifier(100, 5000)).toBe('t ∈ [100, 5000] ms')
  })
  it('renders a half-open bound when only one side is set', () => {
    expect(timeRangeQualifier(100, 0)).toBe('t ≥ 100 ms')
    expect(timeRangeQualifier(0, 5000)).toBe('t ≤ 5000 ms')
  })
  it('returns null when no range is set', () => {
    expect(timeRangeQualifier(0, 0)).toBeNull()
    expect(timeRangeQualifier()).toBeNull()
  })
})

describe('msText', () => {
  it('rounds to whole ms, ties away from zero', () => {
    expect(msText(1234.6)).toBe('1235 ms')
    expect(msText(0.5)).toBe('1 ms')
    expect(msText(2.5)).toBe('3 ms')
    expect(msText(-0.5)).toBe('−1 ms')
  })
  it('never prints a negative zero', () => {
    expect(msText(-0.4)).toBe('0 ms')
  })
})

describe('timeSpanRows', () => {
  it('words Start, End and Duration in whole ms', () => {
    expect(timeSpanRows(1234.6, 1480.2)).toEqual([
      { key: 'Start', value: '1235 ms' },
      { key: 'End', value: '1480 ms' },
      { key: 'Duration', value: '246 ms' },
    ])
  })
})

describe('windowRow', () => {
  it('words the window compactly with the unit once, in whole ms', () => {
    expect(binRow(100.4, 599.5)).toEqual({ key: 'Bin', value: '100 to 600 ms' })
  })
  it('keeps a negative (event-locked) start legible', () => {
    expect(binRow(-200, 300)).toEqual({ key: 'Bin', value: '−200 to 300 ms' })
  })
  it('keeps a both-negative range legible', () => {
    expect(binRow(-300, -100)).toEqual({ key: 'Bin', value: '−300 to −100 ms' })
  })
  it('rounds a negative tie away from zero', () => {
    expect(binRow(-200.5, 300).value).toBe('−201 to 300 ms')
  })
})

describe('composed plot labels (the unified grammar)', () => {
  // Colorbar, bar-axis, and window compositions are pinned through the real
  // buildMetricLabel entry point in metricInstanceLabel.test.ts. Kept here:
  // the order-index composition, which no buildMetricLabel path produces.
  it('scarf ordinal x-axis: order-index range qualifier', () => {
    expect(withQualifiers('Order index', rangeQualifier('i', 5, 20)))
      .toBe('Order index (i ∈ [5, 20])')
  })
})

describe('withoutQualifiers', () => {
  it('drops the trailing qualifiers and keeps a label without them', () => {
    expect(withoutQualifiers('Fixation duration share / % (R = 75; N = 13)')).toBe('Fixation duration share / %')
    expect(withoutQualifiers(withQualifiers('Order index', rangeQualifier('i', 5, 20)))).toBe('Order index')
    expect(withoutQualifiers('Elapsed time / ms')).toBe('Elapsed time / ms')
    // Nested parentheses belong to the one trailing group; a label that is all parenthesis stays.
    expect(withoutQualifiers('Dwell / ms (mean (trimmed); N = 4)')).toBe('Dwell / ms')
    expect(withoutQualifiers('(alone)')).toBe('(alone)')
  })
})
