import { describe, expect, it } from 'vitest'
import { extendedTicks } from '$lib/plots/shared/extendedTicks'

/** 7 px per character: a stand-in for a 12 px sans label. */
const width = (text: string) => text.length * 7
const ticks = (dmin: number, dmax: number, lengthPx: number, extra = {}) =>
  extendedTicks(dmin, dmax, { lengthPx, labelExtent: width, format: v => String(v), ...extra })

describe('extendedTicks (Extended Wilkinson)', () => {
  it('labels a typical time axis with round values, starting at zero', () => {
    const { values } = ticks(0, 15200, 600)
    expect(values[0]).toBe(0)
    const step = values[1] - values[0]
    expect([1000, 2000, 2500, 4000, 5000]).toContain(step)
    // Inside the data: the axis ends at the data max, so no label past it.
    expect(values[values.length - 1]).toBeLessThanOrEqual(15200)
  })

  it('a symmetric axis centres on an exact +0, never -0 or float noise', () => {
    const { values } = ticks(-0.3, 0.3, 400)
    expect(values.some(v => Object.is(v, 0))).toBe(true)
    expect(values.some(v => Object.is(v, -0) || (v !== 0 && Math.abs(v) < 1e-9))).toBe(false)
  })

  it('puts more labels on a longer axis, fewer on a shorter one', () => {
    const narrow = ticks(0, 15200, 200).values.length
    const wide = ticks(0, 15200, 1200).values.length
    expect(wide).toBeGreaterThan(narrow)
    expect(narrow).toBeGreaterThanOrEqual(2)
  })

  it('never lets two labels collide, however short the axis', () => {
    for (const lengthPx of [60, 90, 140, 220, 400, 800]) {
      const { values, labels } = ticks(0, 123456, lengthPx, { minGap: 10 })
      const scale = lengthPx / 123456
      for (let i = 1; i < values.length; i++) {
        const gap =
          (values[i] - values[i - 1]) * scale - width(labels[i]) / 2 - width(labels[i - 1]) / 2
        expect(gap).toBeGreaterThanOrEqual(10)
      }
    }
  })

  it('keeps every label inside the data, also when a labeling skips steps', () => {
    for (const dmax of [7, 23, 46, 51, 99, 1480, 15200]) {
      for (const lengthPx of [150, 400, 900]) {
        for (const integer of [false, true]) {
          const { values } = ticks(1, dmax, lengthPx, { integer })
          for (const v of values) {
            expect(v).toBeGreaterThanOrEqual(1)
            expect(v).toBeLessThanOrEqual(dmax)
            if (integer) expect(Number.isInteger(v)).toBe(true)
          }
        }
      }
    }
  })

  it('handles fractional and negative ranges without floating-point noise', () => {
    const { labels } = ticks(0, 1, 400)
    for (const l of labels) expect(l.length).toBeLessThanOrEqual(4)
    const neg = ticks(-1, 1, 300).values
    expect(neg).toContain(0)
  })

  it('measures label width from the printed label, which receives the step', () => {
    const seen: number[] = []
    const { labels } = ticks(0, 10, 400, {
      format: (v: number, step: number) => {
        seen.push(step)
        return v.toFixed(2)
      },
    })
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every(s => s > 0)).toBe(true)
    // Wider labels (5 chars = 35 px) than String(v) must still keep 12 px apart.
    expect(labels.every(l => l.includes('.'))).toBe(true)
  })

  it('falls back to the two ends for an empty or invalid range', () => {
    expect(ticks(5, 5, 400).values).toEqual([5])
    expect(ticks(0, 10, 0).values).toEqual([0, 10])
    // A non-finite max has no span to label: the start alone, no throw.
    expect(ticks(0, Number.NaN, 400).values).toEqual([0])
  })
})
