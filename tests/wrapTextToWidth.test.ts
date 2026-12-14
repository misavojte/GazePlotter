import { describe, expect, it } from 'vitest'
import { wrapTextToWidth } from '$lib/shared/textMeasure'

describe('wrapTextToWidth', () => {
  it('never breaks at a no-break space, so a sample like N = 28 of 30 stays on one line', () => {
    const n = 'N = 28 of 30'
    const lines = wrapTextToWidth(`Time within Task / ms (time between occurrences left out; ${n})`, 120)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.some(l => l.includes(n))).toBe(true)
  })
})
