import { describe, it, expect } from 'vitest'
import {
  formatTimelineLabel,
  timelineDomain,
  intervalAt,
} from '$lib/plots/shared/timelineUtils'

describe('timelineUtils', () => {
  describe('formatTimelineLabel', () => {
    it('should format large numbers without decimals', () => {
      expect(formatTimelineLabel(1234.56, 0)).toBe('1235')
      expect(formatTimelineLabel(1000, 0)).toBe('1000')
    })

    it('groups thousands with a thin space from five digits, never a comma', () => {
      const thin = String.fromCharCode(0x2009)
      expect(formatTimelineLabel(20000, 0)).toBe(`20${thin}000`)
      expect(formatTimelineLabel(1234567, 0)).toBe(`1${thin}234${thin}567`)
      expect(formatTimelineLabel(-5000, 0)).toBe('−5000')
      // Ties round away from zero.
      expect(formatTimelineLabel(-1000.5, 0)).toBe('−1001')
      expect(formatTimelineLabel(-12500, 0)).toBe(`−12${thin}500`)
      expect(formatTimelineLabel(20086.52, 0)).toBe(`20${thin}087`)
      expect(formatTimelineLabel(9999, 0)).toBe('9999')
    })

    it('should format integers without decimals', () => {
      expect(formatTimelineLabel(100, 0)).toBe('100')
      expect(formatTimelineLabel(0, 0)).toBe('0')
    })

    it('prints every value at the given decimals, never float residue', () => {
      expect(formatTimelineLabel(0.1234, 2)).toBe('0.12')
      expect(formatTimelineLabel(2.5, 1)).toBe('2.5')
      expect(formatTimelineLabel(1002.5, 1)).toBe('1002.5')
      expect(formatTimelineLabel(-5.55e-17, 1)).toBe('0.0')
      expect(formatTimelineLabel(-5.55e-17, 0)).toBe('0')
    })
  })

  describe('timelineDomain', () => {
    it('is the data range, the axis ending at the data', () => {
      expect(timelineDomain(150, 850)).toEqual({ minValue: 150, maxValue: 850 })
    })

    it('clamps a negative min to zero and a max below min up to it', () => {
      expect(timelineDomain(-100, 500).minValue).toBe(0)
      expect(timelineDomain(300, 100)).toEqual({ minValue: 300, maxValue: 300 })
    })
  })

})

describe('intervalAt', () => {
  // [0, 100), gap, [150, 200), [200, 260)
  const starts = [0, 150, 200]
  const ends = [100, 200, 260]
  const at = (t: number) => intervalAt(starts.length, i => starts[i], i => ends[i], t)

  it('finds the interval holding t, start inclusive and end exclusive', () => {
    expect(at(0)).toBe(0)
    expect(at(99.9)).toBe(0)
    expect(at(150)).toBe(1)
    expect(at(200)).toBe(2)
    expect(at(259)).toBe(2)
  })

  it('gives -1 in a gap, outside every interval, and for no intervals', () => {
    expect(at(100)).toBe(-1)
    expect(at(120)).toBe(-1)
    expect(at(-1)).toBe(-1)
    expect(at(260)).toBe(-1)
    expect(at(NaN)).toBe(-1)
    expect(intervalAt(0, () => 0, () => 1, 0)).toBe(-1)
  })
})
