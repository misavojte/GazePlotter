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

  it('breaks equal-value digit runs by later parts, independent of input order', () => {
    expect(['P01b', 'P1a'].sort(naturalCompare)).toEqual(['P1a', 'P01b'])
    expect(['P1a', 'P01b'].sort(naturalCompare)).toEqual(['P1a', 'P01b'])
  })
})
