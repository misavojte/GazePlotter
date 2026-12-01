import { describe, it, expect } from 'vitest'
import {
  formatTimelineLabel,
  getTimelinePositionRatio,
  timelineDomain,
  intervalAt,
} from '$lib/plots/shared/timelineUtils'
import { timelineTicksFor } from '$lib/plots/shared/ticks'

describe('timelineUtils', () => {
  describe('formatTimelineLabel', () => {
    it('should format large numbers without decimals', () => {
      expect(formatTimelineLabel(1234.56)).toBe('1235')
      expect(formatTimelineLabel(1000)).toBe('1000')
    })

    it('groups thousands with a thin space from five digits, never a comma', () => {
      const thin = String.fromCharCode(0x2009)
      expect(formatTimelineLabel(20000)).toBe(`20${thin}000`)
      expect(formatTimelineLabel(1234567)).toBe(`1${thin}234${thin}567`)
      expect(formatTimelineLabel(-5000)).toBe('−5000')
      // Ties round away from zero.
      expect(formatTimelineLabel(-1000.5)).toBe('−1001')
      expect(formatTimelineLabel(-12500)).toBe(`−12${thin}500`)
      expect(formatTimelineLabel(20086.52)).toBe(`20${thin}087`)
      expect(formatTimelineLabel(9999)).toBe('9999')
    })

    it('should format integers without decimals', () => {
      expect(formatTimelineLabel(100)).toBe('100')
      expect(formatTimelineLabel(0)).toBe('0')
    })

    it('should format small numbers with decimals', () => {
      expect(formatTimelineLabel(0.1234)).toBe('0.12')
      expect(formatTimelineLabel(0.01234)).toBe('0.012')
      expect(formatTimelineLabel(0.001234)).toBe('0.0012')
    })

    it('should handle zero explicitly', () => {
      expect(formatTimelineLabel(0)).toBe('0')
    })
  })

  describe('getTimelinePositionRatio', () => {
    const timeline = { minValue: 0, maxValue: 1000 }

    it('should calculate ratio correctly', () => {
      expect(getTimelinePositionRatio(timeline, 0)).toBe(0)
      expect(getTimelinePositionRatio(timeline, 500)).toBe(0.5)
      expect(getTimelinePositionRatio(timeline, 1000)).toBe(1)
    })

    it('should clamp values outside range by default', () => {
      expect(getTimelinePositionRatio(timeline, -100)).toBe(0)
      expect(getTimelinePositionRatio(timeline, 1100)).toBe(1)
    })

    it('should not clamp values when clamp is false', () => {
      expect(getTimelinePositionRatio(timeline, -100, false)).toBe(-0.1)
      expect(getTimelinePositionRatio(timeline, 1100, false)).toBe(1.1)
    })

    it('should return 0 for invalid range', () => {
      expect(
        getTimelinePositionRatio({ minValue: 100, maxValue: 50 }, 75)
      ).toBe(0)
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

  describe('a VALUE axis must be labelled by the tick labels, never by rounding', () => {
    // A nice step is often fractional (2.5 x 10^n, or anything when the range is
    // small), so an integer formatter would collapse distinct ticks onto one
    // string and print a top label above the axis maximum. The Metric Timeline's
    // overlay Y axis once did exactly that (0, 0.5, 1, 1.5 -> "0","1","1","2").
    it.each([3, 2.5, 1, 0.8, 15, 12])('keeps ticks distinct and truthful for max %s', max => {
      const { labels } = timelineTicksFor(timelineDomain(0, max))(400)
      expect(new Set(labels).size).toBe(labels!.length)
      for (const label of labels!) expect(Number(label)).toBeLessThanOrEqual(max)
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
