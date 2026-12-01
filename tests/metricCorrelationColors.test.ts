import { describe, expect, it } from 'vitest'
import { INACTIVE_COLOR } from '$lib/color'
import { cellBackground } from '$lib/plots/metric-correlation/core/splom'

describe('SPLOM cell tint', () => {
  it('tints positive red and negative blue at 12% alpha scaled by |r|', () => {
    expect(cellBackground(0.5)).toBe('rgba(202, 0, 32, 0.060)')
    expect(cellBackground(-0.5)).toBe('rgba(33, 102, 172, 0.060)')
  })

  it('uses the inactive colour for a missing coefficient', () => {
    expect(cellBackground(null)).toBe(INACTIVE_COLOR)
  })
})
