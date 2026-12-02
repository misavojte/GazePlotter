import { describe, it, expect } from 'vitest'
import { clamp, roundHalfAway } from '../src/lib/shared/math'

describe('clamp', () => {
  it('returns the value inside the range', () => {
    expect(clamp(5, 0, 10)).toBe(5)
  })

  it('keeps the bounds themselves', () => {
    expect(clamp(0, 0, 10)).toBe(0)
    expect(clamp(10, 0, 10)).toBe(10)
  })

  it('pulls values outside the range to the nearest bound', () => {
    expect(clamp(-3, 0, 10)).toBe(0)
    expect(clamp(42, 0, 10)).toBe(10)
  })

  it('handles infinities', () => {
    expect(clamp(Infinity, 0, 10)).toBe(10)
    expect(clamp(-Infinity, 0, 10)).toBe(0)
    expect(clamp(5, -Infinity, Infinity)).toBe(5)
  })

  it('passes NaN through', () => {
    expect(clamp(NaN, 0, 10)).toBeNaN()
  })

  it('returns the upper bound when the range is inverted', () => {
    expect(clamp(5, 10, 0)).toBe(0)
    expect(clamp(-5, 10, 0)).toBe(0)
    expect(clamp(50, 10, 0)).toBe(0)
  })
})

describe('roundHalfAway', () => {
  it('rounds ties away from zero on both sides', () => {
    expect(roundHalfAway(10.5)).toBe(11)
    expect(roundHalfAway(-10.5)).toBe(-11)
    expect(roundHalfAway(0.5)).toBe(1)
    expect(roundHalfAway(-0.5)).toBe(-1)
  })

  it('rounds non-ties to the nearest integer', () => {
    expect(roundHalfAway(10.4)).toBe(10)
    expect(roundHalfAway(-10.4)).toBe(-10)
    expect(roundHalfAway(-10.6)).toBe(-11)
  })
})
