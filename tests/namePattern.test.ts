import { describe, expect, it } from 'vitest'
import { factorLevels, parseNamePattern } from '../src/lib/shared/namePattern'

describe('name pattern', () => {
  const pattern = parseNamePattern('{task}_{difficulty}_{trial}')

  it('reads the factors out of a name, literal text exact and case included', () => {
    expect(pattern.factors).toEqual(['task', 'difficulty', 'trial'])
    expect(pattern.match('Map_easy_1')).toEqual(['Map', 'easy', '1'])
    // A factor may hold what the literals do not: a task of two words.
    expect(pattern.match('Map A_hard_3')).toEqual(['Map A', 'hard', '3'])
    expect(pattern.match('Map_easy')).toBe('none')
    expect(pattern.match('Map-easy-1')).toBe('none')
    // Literal text is exact, case included.
    expect(parseNamePattern('{task}_easy').match('Map_Easy')).toBe('none')
  })

  it('treats the characters of a regular expression in the literals as text', () => {
    expect(parseNamePattern('Map ({n}).png').match('Map (3).png')).toEqual(['3'])
    expect(parseNamePattern('{a}.{b}').match('x-y')).toBe('none')
  })

  it('calls a name ambiguous when the lazy and the greedy reading disagree', () => {
    const two = parseNamePattern('{a} {b}')
    expect(two.match('x y')).toEqual(['x', 'y'])
    expect(two.match('x y z')).toBe('ambiguous')
  })

  it('refuses a pattern no name could be read by', () => {
    expect(() => parseNamePattern('Map')).toThrow(/no \{factor\}/)
    expect(() => parseNamePattern('{a}{b}')).toThrow(/touch/)
    expect(() => parseNamePattern('{a} {a}')).toThrow(/twice/)
    expect(() => parseNamePattern('{A} {a}')).toThrow(/twice/)
    expect(() => parseNamePattern('{1a} x')).toThrow(/not a factor name/)
    expect(() => parseNamePattern('{a x')).toThrow(/no partner/)
    expect(() => parseNamePattern('{stimulus} x', ['Stimulus'])).toThrow(/a column of the table/)
  })

  it('lists levels in first-seen order, numbers by value', () => {
    expect(factorLevels([['b', '10'], ['a', '2'], ['b', '1']], 2)).toEqual([['b', 'a'], ['1', '2', '10']])
  })
})
