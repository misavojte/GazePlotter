import { describe, expect, it } from 'vitest'
import { centeredTicksFor, linearTicksFor } from '$lib/plots/shared/ticks'

describe('centeredTicksFor mirrors each value about the centre', () => {
  it('labels the centre 0 once and every other value as a mirrored pair', () => {
    const { positions, labels = [] } = centeredTicksFor(2000)(400)
    expect(labels).toHaveLength(positions.length)
    expect(labels.filter(l => l === '0')).toHaveLength(1)
    expect(positions[labels.indexOf('0')]).toBe(0.5)
    for (let i = 0; i < positions.length; i++) {
      const j = positions.findIndex(p => Math.abs(p - (1 - positions[i])) < 1e-9)
      expect(labels[j]).toBe(labels[i])
    }
    expect(labels.length).toBeGreaterThanOrEqual(3)
  })

  it('mirrored labels share the step decimals, the centre included', () => {
    const { positions, labels = [] } = centeredTicksFor(7.5)(800)
    expect(new Set(labels.map(decimals)).size).toBe(1)
    expect(decimals(labels[0])).toBe(1)
    expect(labels[positions.indexOf(0.5)]).toBe('0.0')
    expect([...new Set(labels)].sort()).toEqual(['0.0', '2.5', '5.0', '7.5'])
  })
})

/** Decimals in a label ("2.50" -> 2). */
const decimals = (label: string) => (label.split('.')[1] ?? '').length

describe('linearTicksFor labels share one precision per axis', () => {
  it.each([
    [0, 1080],
    [0, 10],
    [0, 1],
    [-500, 500],
  ])('one precision across [%s, %s], from the step', (min, max) => {
    const { labels } = linearTicksFor(min, max, 400)
    expect(new Set(labels!.map(decimals)).size).toBe(1)
  })

  it('whole pixels need no decimals, and zero is labelled', () => {
    const { labels } = linearTicksFor(-500, 500, 400)
    expect(labels!.every(l => decimals(l) === 0)).toBe(true)
    expect(labels).toContain('0')
  })

  it('writes a negative tick with the typographic minus', () => {
    expect(linearTicksFor(-500, 500, 400).labels).toContain('−500')
    expect(linearTicksFor(-1, 1, 400).labels).toContain('−0.5')
    expect(linearTicksFor(-3, -3, 400).labels).toEqual(['−3'])
  })

  it('groups thousands with a thin space', () => {
    const { labels } = linearTicksFor(0, 20000, 400)
    expect(labels).toContain('20 000')
  })

  it('a symmetric axis labels its centre 0.0, never a signed zero', () => {
    const { labels } = linearTicksFor(-0.3, 0.3, 400)
    expect(labels).toContain('0.0')
    expect(labels!.some(l => /^−0\.0+$/.test(l))).toBe(false)
  })
})
