import { describe, it, expect } from 'vitest'
import { smoothRamp } from '$lib/color'
import { computeGradientLegendGeometry } from '../src/lib/plots/shared/legendGradient'

// legendDecimals and formatLegendValue are private: read them through the printed range ends.
const texts = (min: number, max: number) => {
  const { minText, maxText } = computeGradientLegendGeometry({
    x: 0,
    y: 0,
    availableWidth: 400,
    availableHeight: 20,
    colorRamp: smoothRamp(['#000000', '#ffffff']),
    valueRange: [min, max],
    effectiveMaxValue: max,
    title: 'Value',
  })
  return [minText, maxText]
}

describe('gradient legend value text', () => {
  it('prints whole numbers for a zero, NaN or infinite span', () => {
    expect(texts(3.7, 3.7)).toEqual(['4', '4'])
    expect(texts(1.6, NaN)[0]).toBe('2')
    expect(texts(1.6, Infinity)[0]).toBe('2')
  })

  it('takes about three significant digits from the span', () => {
    expect(texts(0.6, 1476.6)).toEqual(['1', '1477'])
    expect(texts(0.25, 1.25)).toEqual(['0.25', '1.25'])
    expect(texts(-1.25, 20)).toEqual(['−1.3', '20'])
  })

  it('clamps to three decimals for a tiny span', () => {
    expect(texts(-0.0004, 0.0006)).toEqual(['0', '0.001'])
  })

  it('never prints a signed zero', () => {
    expect(texts(-0.0004, 0.0006)[0]).not.toContain('−')
  })

  it('groups integers from five digits with a thin space', () => {
    expect(texts(12500.4, 25000)[0]).toBe('12 500')
  })
})
