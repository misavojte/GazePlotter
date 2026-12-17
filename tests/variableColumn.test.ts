import { describe, expect, it } from 'vitest'
import { columnNamed, isNoValue, isNumeric, numberOf, orderLevels, valueAt, valueKey, type Column } from '$lib/data/variables/column'
import { tableOfNames } from './helpers/libraryTables'
import { setEdit, variablesOf } from './helpers/variables'
import { editColumns } from '$lib/data/variables/edit'

const levels = (...names: string[]) => names.map((name, i) => ({ id: i + 1, name }))
const ordered = (...names: string[]) => orderLevels(levels(...names)).map(level => level.name)

describe('a text with no value', () => {
  it.each(['', '  ', 'NA', 'na', ' Na ', 'N/A', 'n/a'])('%j', text => expect(isNoValue(text)).toBe(true))
  it.each(['0', '-', 'none', 'N A', 'nan', 'NULL', '-99'])('%j is a value', text => expect(isNoValue(text)).toBe(false))
})

describe('a number', () => {
  it.each([
    ['24', 24],
    [' 24 ', 24],
    ['024', 24],
    ['+24', 24],
    ['-24', -24],
    ['−24', -24],
    ['1.5', 1.5],
    ['1,5', 1.5],
    ['-1,50', -1.5],
    ['.5', 0.5],
    [',5', 0.5],
    ['-0', 0],
    ['1 000', 1000],
    ['12\u00a0500', 12500],
    ['-1\u202f234\u202f567,8', -1234567.8],
    ['1.234,5', 1234.5],
    ['1.234', 1.234],
  ])('%j is %d', (text, number) => expect(numberOf(text)).toBe(number))
  it.each(['', '-', '.', '3.', '1e5', '1.2.3', '1 00', '110 00', '0 500', '12 5000', '1.234.567', '12.34,5', '5 let', '18-24', '0x10', 'Infinity', '– 5'])('%j is not one', text => expect(numberOf(text)).toBeNaN())
})

describe('one value', () => {
  it.each([
    ['24', '24.0'],
    ['24', '24,0'],
    ['1,5', '1.50'],
    ['1', '01'],
    ['-2', '−2'],
    ['0', '-0.0'],
    ['12 500', '12500'],
    ['Ano', ' ano '],
  ])('%j and %j', (a, b) => expect(valueKey(a)).toBe(valueKey(b)))
  it.each([
    ['24', '240'],
    ['1,5', '15'],
    ['2', '-2'],
    ['ano', 'á no'],
    // Longer than a number can hold: still two.
    ['12345678901234567890', '12345678901234567891'],
  ])('%j and %j are two', (a, b) => expect(valueKey(a)).not.toBe(valueKey(b)))
})

describe('the order of values', () => {
  it('numbers by size, whatever their spelling', () => expect(ordered('10', '9', '-1', '9,5')).toEqual(['-1', '9', '9,5', '10']))
  it('ranges and classes by their first number', () => expect(ordered('25-34', '100+', '18-24')).toEqual(['18-24', '25-34', '100+']))
  it('words as met, a number among them too', () => expect(ordered('ne', 'ano', '5')).toEqual(['ne', 'ano', '5']))
})

describe('a column', () => {
  const table = tableOfNames(['P0', 'P1', 'P2'])

  it('is numbers when it has values and every one is', () => {
    const { columns } = variablesOf(table, { Age: { P0: '24', P1: '1,5' }, Mixed: { P0: '24', P1: '5 let' } })
    expect(columns.map(isNumeric)).toEqual([true, false])
    expect(isNumeric({ ...columns[0], levels: [] })).toBe(false)
  })

  it('has no value on a row past its end, and the first filled one over several rows', () => {
    const column: Column = { id: 1, name: 'Group', levels: [{ id: 2, name: 'A' }], codes: Uint32Array.of(0, 2) }
    expect(valueAt(column, [0])).toBeNull()
    expect(valueAt(column, [7])).toBeNull()
    expect(valueAt(column, [0, 1])?.name).toBe('A')
  })

  it('is found by its name in other capitals', () => {
    const { columns } = variablesOf(table, { Group: { P0: 'A' } })
    expect(columnNamed(columns, ' group ')?.name).toBe('Group')
    expect(columnNamed(columns, 'Groups')).toBeNull()
  })

  it('keeps the order of its values on an update, new ones last', () => {
    const before = variablesOf(table, { Group: { P0: 'control', P1: 'ASD' } })
    const after = editColumns(before, [setEdit(table, 'Group', { P0: 'asd', P1: 'Control', P2: 'ADHD' })], table, [])
    expect(after.ok && after.columns.columns[0].levels.map(level => level.name)).toEqual(['control', 'ASD', 'ADHD'])
  })
})
