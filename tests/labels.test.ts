import { describe, it, expect } from 'vitest'
import { formatAmount, formatCompact, formatGaze, leftOutQualifier, sampleQualifier } from '../src/lib/plots/shared/labels'

describe('the figure N', () => {
  it('says how many of the selected recordings the time range left', () => {
    expect(sampleQualifier([{ used: 30, leftOut: 0 }])).toBe('N\u00a0=\u00a030')
    expect(sampleQualifier([{ used: 28, leftOut: 2 }])).toBe('N\u00a0=\u00a028\u00a0of\u00a030')
    expect(sampleQualifier([])).toBe('N\u00a0=\u00a00')
  })

  it('gives the bounds over columns, so the weakest is never hidden', () => {
    expect(sampleQualifier([{ used: 30, leftOut: 0 }, { used: 28, leftOut: 2 }])).toBe('N\u00a0=\u00a028\u00a0to\u00a030\u00a0of\u00a030')
    expect(sampleQualifier([{ used: 12, leftOut: 1 }, { used: 12, leftOut: 2 }])).toBe('N\u00a0=\u00a012\u00a0of\u00a013\u00a0to\u00a014')
    expect(sampleQualifier([{ used: 30, leftOut: 0 }, { used: 25, leftOut: 0 }])).toBe('N\u00a0=\u00a025\u00a0to\u00a030')
    // A column nobody was recorded on has no sample.
    expect(sampleQualifier([{ used: 0, leftOut: 0 }, { used: 2, leftOut: 1 }])).toBe('N\u00a0=\u00a02\u00a0of\u00a03')
    expect(sampleQualifier([{ used: 0, leftOut: 0 }])).toBe('N\u00a0=\u00a00')
  })

  it('is said on a figure without its own N only when someone is left out', () => {
    expect(leftOutQualifier([{ used: 30, leftOut: 0 }])).toBeNull()
    expect(leftOutQualifier([{ used: 30, leftOut: 0 }, { used: 29, leftOut: 1 }])).toBe('N\u00a0=\u00a029\u00a0to\u00a030\u00a0of\u00a030')
  })
})

describe('shared label formatters', () => {
  it('formats amounts in plain digits, never grouping thousands', () => {
    expect(formatAmount(12345.6)).toBe('12346')
    expect(formatAmount(1380)).toBe('1380')
    expect(formatAmount(-2500)).toBe('−2500')
    expect(formatAmount(-100.5)).toBe('−101') // ties round away from zero
    expect(formatAmount(8.32)).toBe('8.3')
    expect(formatAmount(0.0123)).toBe('0.012')
    expect(formatAmount(0.04)).toBe('0.04')
    expect(formatAmount(1e-7)).toBe('1e-7')
  })

  it('formatAmount band edges: 99.96 prints whole, 99.94 keeps a decimal, 1 and 100 sit in the upper band', () => {
    expect(formatAmount(99.96)).toBe('100')
    expect(formatAmount(-99.96)).toBe('−100')
    expect(formatAmount(99.94)).toBe('99.9')
    expect(formatAmount(-99.94)).toBe('−99.9')
    expect(formatAmount(100)).toBe('100')
    expect(formatAmount(1)).toBe('1.0')
    expect(formatAmount(-1)).toBe('−1.0')
    expect(formatAmount(0.99)).toBe('0.99')
    expect(formatAmount(-0.04)).toBe('−0.04')
  })

  it('formatCompact at the band edges and for negatives', () => {
    expect(formatCompact(99.96)).toBe('100')
    expect(formatCompact(-99.96, 'ms')).toBe('−100 ms')
    expect(formatCompact(99.94)).toBe('99.9')
    expect(formatCompact(100)).toBe('100')
    expect(formatCompact(1)).toBe('1')
    expect(formatCompact(-0.04)).toBe('−0.04')
  })

  it('formatCompact keeps integers bare and otherwise follows the amount rule', () => {
    expect(formatCompact(5)).toBe('5')
    expect(formatCompact(5, 'ms')).toBe('5 ms')
    expect(formatCompact(8.32)).toBe('8.3')
    expect(formatCompact(0.04)).toBe('0.04')
    expect(formatCompact(1234.56)).toBe('1235')
  })

  it('formatGaze rounds to whole numbers from 10 up and keeps three significant digits below', () => {
    expect(formatGaze(0)).toBe('0')
    expect(formatGaze(-0)).toBe('0')
    expect(formatGaze(0.12345)).toBe('0.123')
    expect(formatGaze(9.99)).toBe('9.99')
    expect(formatGaze(9.996)).toBe('10')
    expect(formatGaze(10)).toBe('10')
    expect(formatGaze(10.4)).toBe('10')
    expect(formatGaze(10.5)).toBe('11')
    expect(formatGaze(-5.5)).toBe('−5.5')
    expect(formatGaze(-9.99)).toBe('−9.99')
    expect(formatGaze(-10.5)).toBe('−11') // ties round away from zero
    expect(formatGaze(NaN)).toBe('NaN')
  })

  it('formatCompact handles zero, negatives, NaN and the unit argument', () => {
    expect(formatCompact(0)).toBe('0')
    expect(formatCompact(-3)).toBe('−3')
    expect(formatCompact(2.5, 'px')).toBe('2.5 px')
    expect(formatCompact(0.04, 'ms')).toBe('0.04 ms')
    expect(formatCompact(5, '')).toBe('5')
    expect(formatCompact(NaN)).toBe('NaN')
    expect(formatCompact(NaN, 'ms')).toBe('NaN ms')
  })
})
