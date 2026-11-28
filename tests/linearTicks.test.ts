import { describe, expect, it } from 'vitest'
import { linearTicksFor } from '$lib/plots/shared/ticks'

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
})
