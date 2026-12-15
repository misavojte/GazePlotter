import { describe, expect, it } from 'vitest'
import { applyPattern, namePattern, newNamePattern, readName } from '../src/lib/data/library/format'
import { renameByPattern } from '../src/lib/data/library/namedItems'

describe('rename pattern', () => {
  it('reads * as the shortest text that fits, so a name splits at the first occurrence', () => {
    const pattern = namePattern('*_*')
    expect(pattern && readName(pattern, 'Map_2020_final')?.caught).toEqual(['Map', '2020_final'])
  })

  it('reads # as a number with all its digits', () => {
    const pattern = namePattern('P#_s#')
    expect(pattern?.gaps).toEqual(['number', 'number'])
    expect(pattern && readName(pattern, 'P012_s2')?.caught).toEqual(['012', '2'])
    expect(pattern && readName(pattern, 'Pa_s2')).toBeNull()
    const tail = namePattern('*#')
    expect(tail && readName(tail, 'Map2020')?.caught).toEqual(['Map', '2020'])
  })

  it('says where each gap caught its text', () => {
    const pattern = namePattern('Map_# final*')
    expect(pattern && readName(pattern, 'Map_2020 final (2).png')?.at).toEqual([
      [4, 8],
      [14, 22],
    ])
  })

  it('matches the whole name, case ignored, with regular expression characters as text', () => {
    expect(applyPattern('map (3).PNG', 'Map (#).png', 'Map $1')).toBe('Map 3')
    expect(applyPattern('Map 3 copy', 'Map #', 'x')).toBeNull()
    expect(applyPattern('Mapx3', 'Map.#', 'x')).toBeNull()
  })

  it('takes \\* and \\# as the characters themselves', () => {
    expect(applyPattern('Item #3', 'Item \\##', 'Item $1')).toBe('Item 3')
    expect(applyPattern('A*B', 'A\\**', '$1')).toBe('B')
  })

  it('builds the new name from $n, or from plain signs in order', () => {
    expect(applyPattern('Price A', 'Price *', 'Cost *')).toBe('Cost A')
    expect(applyPattern('Map_2020', '*_#', '$2 $1')).toBe('2020 Map')
    expect(applyPattern('Map_2020', '*_#', '$1 $1')).toBe('Map Map')
    expect(applyPattern('Map_2020', '*_#', '# *')).toBe('Map 2020')
    expect(applyPattern('Cost $', 'Cost $', 'Price $')).toBe('Price $')
  })

  it('names a reference to a gap the pattern lacks, and changes nothing', () => {
    expect(newNamePattern('$3', 2).problem).toBe('Change to uses $3, but Names like has 2 gaps.')
    expect(newNamePattern('* * *', 2).problem).toBe('Change to has more gaps than Names like.')
    expect(applyPattern('Map_2020', '*_#', '$3')).toBeNull()
    const result = renameByPattern([{ name: 'Map_2020' }], '*_#', '$3')
    expect(result.problem).toBe('Change to uses $3, but Names like has 2 gaps.')
    expect(result.moves).toEqual([])
  })
})
