import { describe, expect, it } from 'vitest'
import { NOT_A_TABLE, TITLE_FIRST, readTable, tableText } from '$lib/data/variables/readTable'

const read = (text: string) => {
  const table = readTable(text)
  if (!table.ok) throw new Error(table.reason)
  return { head: table.head, rows: table.rows.map(row => [row.line, ...row.cells]) }
}
const reason = (text: string) => {
  const table = readTable(text)
  return table.ok ? null : table.reason
}

describe('a table as text', () => {
  it.each([['a tab', '\t'], ['a semicolon', ';'], ['a comma', ',']])('is parted by %s', (_, d) => {
    expect(read(`Who${d}Age\nP01${d}24\r\nP02${d}31\r\n`)).toEqual({ head: ['Who', 'Age'], rows: [[2, 'P01', '24'], [3, 'P02', '31']] })
  })

  it('keeps decimal commas in a table of tabs or semicolons', () => {
    expect(read('Who\tAge\nP01\t24,5').rows).toEqual([[2, 'P01', '24,5']])
    expect(read('Who;Age, years\nP01;24,5')).toEqual({ head: ['Who', 'Age, years'], rows: [[2, 'P01', '24,5']] })
  })

  it('is parted by its commas though a quoted column name holds a semicolon or a tab', () => {
    expect(read('Who,"Age; in years"\nP01,24').head).toEqual(['Who', 'Age; in years'])
    expect(read('Who,"Age\tin years"\nP01,24').head).toHaveLength(2)
  })

  it('reads quotes, doubled quotes and line breaks in a cell, and counts rows as a spreadsheet does', () => {
    expect(read('Who,Note\nP01,"first\nsecond, ""third"""\nP02,x').rows).toEqual([[2, 'P01', 'first second, "third"'], [3, 'P02', 'x']])
  })

  it('takes a quote inside a cell for a character', () => {
    expect(read('Who,Size\nP01,6" wide\nP02,"open').rows).toEqual([[2, 'P01', '6" wide'], [3, 'P02', '"open']])
  })

  it('trims cells, leaves blank rows out with their numbers kept, and fills short ones', () => {
    expect(read('﻿Who,Age,Sex\n P01 , 24 \n,,\n\nP02,31,F\n')).toEqual({ head: ['Who', 'Age', 'Sex'], rows: [[2, 'P01', '24', ''], [5, 'P02', '31', 'F']] })
  })

  it('finds its column names under blank rows', () => {
    expect(read('\n,,\nWho,Age\nP01,24').rows).toEqual([[4, 'P01', '24']])
  })

  it('says which row has too many cells, empty ones aside', () => {
    expect(reason('Who;Age\nP01;24;;\nP02;24;x')).toBe('Row 3 has more cells than the header.')
    expect(reason('Who,Age\nP01,24,5')).toBe('Row 2 has more cells than the header. Decimal commas? Save the table with ; between the cells.')
  })

  it.each(['', '\n\n', 'Who,Age', 'Who\nP01', 'one line of words'])('refuses %j', text => {
    expect(reason(text)).toBe(NOT_A_TABLE)
  })

  it.each(['People 2026;;\nWho;Group;Age\nP01;A;20', 'People 2026\n\nWho;Group;Age\nP01;A;20', 'People;2026;;;\nWho;Group;Age;Sex;Note\nP01;A;20;F;x'])('knows a title over the column names: %j', text => {
    expect(reason(text)).toBe(TITLE_FIRST)
  })

  it('takes a column without a name for no title', () => {
    expect(read(',Age\nP01,20').head).toEqual(['', 'Age'])
    expect(read('Who;Age;;\nP01;20;x;y').head).toEqual(['Who', 'Age', '', ''])
  })

  it('reads 5,000 rows with an unclosed quote in each without slowing down', () => {
    const start = performance.now()
    expect(read(`Who,Size\n${Array.from({ length: 5000 }, (_, i) => `P${i},"${i}`).join('\n')}`).rows).toHaveLength(5000)
    expect(performance.now() - start).toBeLessThan(2000)
  })
})

describe('the text of a file', () => {
  const bytes = (...b: number[]) => new Uint8Array(b)
  it('reads UTF-8 and UTF-16, with or without their mark', () => {
    expect(tableText(new TextEncoder().encode('﻿Věk'))).toBe('Věk')
    expect(tableText(new TextEncoder().encode('Věk'))).toBe('Věk')
    expect(tableText(bytes(0xff, 0xfe, 0x41, 0, 0x1b, 0x01))).toBe('Aě')
  })
  it('is null for another encoding and for a file that is no text', () => {
    expect(tableText(bytes(0x56, 0xec, 0x6b, 0x0a))).toBe(null)
    expect(tableText(bytes(0x50, 0x4b, 0x03, 0x04, 0, 0, 0))).toBe(null)
  })
})
