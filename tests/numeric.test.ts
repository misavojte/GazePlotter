import { describe, expect, it } from 'vitest'
import { medianSorted, sampleSd } from '$lib/metrics/core/numeric'

describe('medianSorted', () => {
  it('takes the middle of an odd count, the mean of the middle two of an even count', () => {
    expect(medianSorted([1, 2, 9])).toBe(2)
    expect(medianSorted([1, 2, 4, 10])).toBe(3)
    expect(medianSorted([7])).toBe(7)
  })
})

describe('sampleSd', () => {
  it('is the n − 1 standard deviation about the given mean', () => {
    expect(sampleSd([9, 2, 4, 5, 4], 24 / 5)).toBeCloseTo(Math.sqrt(6.7), 12)
  })
  it('is undefined below two values', () => {
    expect(sampleSd([3], 3)).toBeNaN()
    expect(sampleSd([], Number.NaN)).toBeNaN()
  })
})
