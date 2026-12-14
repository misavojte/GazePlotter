import { describe, expect, it } from 'vitest'
import { farFromOthers } from '$lib/metrics/core/numeric'

describe('farFromOthers', () => {
  it('marks values outside Tukey fences on both sides', () => {
    const far = farFromOthers([10, 11, 12, 12, 13, 14])
    expect(far(12)).toBe(false)
    expect(far(30)).toBe(true)
    expect(far(2)).toBe(true)
  })

  it('marks nothing under four values', () => {
    expect(farFromOthers([1, 2, 100])(1000)).toBe(false)
  })
})
