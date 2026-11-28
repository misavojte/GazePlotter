import { describe, it, expect } from 'vitest'
import {
  formatTimelineLabel,
  calculateNiceStepSize,
  getTimelinePositionRatio,
  createAdaptiveTimeline,
  getIntermediateTicks,
  intervalAt,
} from '$lib/plots/shared/timelineUtils'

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
      expect(formatTimelineLabel(-5000)).toBe('-5000')
      expect(formatTimelineLabel(-12500)).toBe(`-12${thin}500`)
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

  describe('calculateNiceStepSize', () => {
    it('should return 1 for zero range', () => {
      expect(calculateNiceStepSize(0, 6)).toBe(1)
    })

    it('should return a nice step size for large range', () => {
      // range=1000, count=6 -> initial step = 200 -> nice=200
      expect(calculateNiceStepSize(1000, 6)).toBe(200)
      // range=1000, count=11 -> initial step = 100 -> nice=100
      expect(calculateNiceStepSize(1000, 11)).toBe(100)
    })

    it('should return a nice step size for small range', () => {
      // range=1, count=6 -> initial step = 0.2 -> nice=0.2
      expect(calculateNiceStepSize(1, 6)).toBe(0.2)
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

  describe('createAdaptiveTimeline', () => {
    it('should create a timeline for typical range', () => {
      const timeline = createAdaptiveTimeline(0, 1000, 6)
      expect(timeline.minValue).toBe(0)
      expect(timeline.maxValue).toBe(1000)
      expect(timeline.ticks).toHaveLength(6)
      expect(timeline.ticks[0].value).toBe(0)
      expect(timeline.ticks[5].value).toBe(1000)
      expect(timeline.ticks[0].isNice).toBe(true)
      expect(timeline.ticks[5].isNice).toBe(true)
    })

    it('should ensure ticks are within bounds', () => {
      const timeline = createAdaptiveTimeline(150, 850, 6)
      expect(timeline.minValue).toBe(150)
      expect(timeline.maxValue).toBe(850)
      expect(timeline.ticks[0].value).toBe(150)
      expect(timeline.ticks[timeline.ticks.length - 1].value).toBe(850)
    })

    it('should handle zero range', () => {
      const timeline = createAdaptiveTimeline(0, 0, 6)
      expect(timeline.ticks).toHaveLength(1)
      expect(timeline.ticks[0].value).toBe(0)
    })

    it('should handle negative min value by clamping to zero', () => {
      const timeline = createAdaptiveTimeline(-100, 500, 6)
      expect(timeline.minValue).toBe(0)
    })

    it('should round up to nice max when roundToNiceMax is true', () => {
      // range 850, count 6 -> step 200. Nice max should be 1000.
      const timeline = createAdaptiveTimeline(0, 850, 6, true)
      expect(timeline.maxValue).toBe(1000)
      expect(timeline.ticks[timeline.ticks.length - 1].value).toBe(1000)
    })

    it('should not round up to nice max when roundToNiceMax is false', () => {
      const timeline = createAdaptiveTimeline(0, 850, 6, false)
      expect(timeline.maxValue).toBe(850)
    })
  })

  describe('getIntermediateTicks', () => {
    it('should return ticks between first and last', () => {
      const timeline = createAdaptiveTimeline(0, 1000, 6)
      const intermediate = getIntermediateTicks(timeline)
      expect(intermediate).toHaveLength(4)
      expect(intermediate[0].value).toBe(200)
      expect(intermediate[3].value).toBe(800)
    })

    it('should return empty array if less than 3 ticks', () => {
      const timeline = {
        minValue: 0,
        maxValue: 100,
        ticks: [
          { label: '0', value: 0, position: 0, isNice: true },
          { label: '100', value: 100, position: 1, isNice: true },
        ],
      }
      expect(getIntermediateTicks(timeline)).toHaveLength(0)
    })
  })

  describe('a VALUE axis must be labelled by the tick labels, never by rounding', () => {
    // A nice step is often fractional — 2.5 × 10^n, or anything at all when the
    // range is small — so an integer formatter collapses distinct ticks onto one
    // string and can print a top label ABOVE the axis maximum. The Metric
    // Timeline's overlay Y axis did exactly that (0, 0.5, 1, 1.5 -> "0","1","1","2").
    it.each([3, 2.5, 1, 0.8, 15, 12])('keeps ticks distinct and truthful for max %s', max => {
      const nice = createAdaptiveTimeline(0, max, 6).ticks.filter(t => t.isNice)
      const labels = nice.map(t => t.label)

      expect(new Set(labels).size).toBe(labels.length)
      for (const t of nice) {
        expect(Number(t.label.replace(/,/g, ''))).toBeCloseTo(t.value, 6)
        expect(t.value).toBeLessThanOrEqual(max)
      }
    })

    it('produces a fractional step for a small range, which is why rounding lies', () => {
      expect(calculateNiceStepSize(3, 6)).toBe(0.5)
      expect(calculateNiceStepSize(15, 6)).toBe(2.5)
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
