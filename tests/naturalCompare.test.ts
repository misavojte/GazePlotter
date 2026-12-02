import { describe, expect, it } from 'vitest'
import { naturalCompare } from '$lib/shared/naturalCompare'

describe('naturalCompare', () => {
  it.each([
    [['P10', 'P2'], ['P2', 'P10']],
    [['a1', 'a'], ['a', 'a1']],
    [['a', '1a'], ['1a', 'a']],
    [['b', 'B', 'a', 'A'], ['a', 'A', 'b', 'B']],
    [['x 2', 'x10'], ['x10', 'x 2']],
    [['a', ''], ['', 'a']],
    [['f', 'é', 'e', 'E'], ['e', 'E', 'é', 'f']],
  ])('sorts %j as %j', (input, expected) => {
    expect([...input].sort(naturalCompare)).toEqual(expected)
  })

  it('orders names differing only in leading zeros independent of input order', () => {
    expect(['E1', 'E01'].sort(naturalCompare)).toEqual(['E01', 'E1'])
    expect(['E01', 'E1'].sort(naturalCompare)).toEqual(['E01', 'E1'])
    expect(naturalCompare('E01', 'E1')).toBeLessThan(0)
    expect(naturalCompare('E1', 'E01')).toBeGreaterThan(0)
    expect(naturalCompare('E1', 'E1')).toBe(0)
  })

  it('keeps long digit runs numerically ordered past double precision', () => {
    const lo = 'P12345678901234567890'
    const hi = 'P12345678901234567891'
    expect(naturalCompare(lo, hi)).toBeLessThan(0)
    expect(naturalCompare(hi, lo)).toBeGreaterThan(0)
    expect(naturalCompare('P9999999999999999999', lo)).toBeLessThan(0)
    expect(naturalCompare('P0012345678901234567890', lo)).toBeLessThan(0)
  })

  it('breaks equal-value digit runs by later parts, independent of input order', () => {
    expect(['P01b', 'P1a'].sort(naturalCompare)).toEqual(['P1a', 'P01b'])
    expect(['P1a', 'P01b'].sort(naturalCompare)).toEqual(['P1a', 'P01b'])
  })
})
