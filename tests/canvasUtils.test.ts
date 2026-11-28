import { describe, it, expect } from 'vitest'
import { alignToPixelCenter } from '$lib/plots/shared/canvasUtils'

// Anchor for the +0.5 crisp-stroke offset. The crosshair expectations below
// are BUILT with alignToPixelCenter, so without this pin a regression to
// identity would shift both sides together and pass.
describe('alignToPixelCenter', () => {
  it('truncates to the integer grid and offsets to the pixel center', () => {
    expect(alignToPixelCenter(100)).toBe(100.5)
    expect(alignToPixelCenter(100.9)).toBe(100.5)
    expect(alignToPixelCenter(0)).toBe(0.5)
  })
})
