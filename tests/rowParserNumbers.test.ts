/**
 * A numeric cell is read only when the whole cell is a number. A value a
 * spreadsheet damaged (`3.IX`, 3.9 read as a Czech date) is NaN, never the
 * number up to the damage; a comma works as the decimal mark.
 */
import { describe, expect, test } from 'vitest'
import { RowParser } from '$lib/data/ingest/formats/lib/rows/RowParser'

type Encoding = 'utf-8' | 'utf-16le' | 'utf-16be'

class Cells extends RowParser {
  read(text: string): number {
    const bytes = this.encoding === 'utf-8' ? new TextEncoder().encode(text) : new Uint8Array(text.length * 2)
    if (this.encoding !== 'utf-8') {
      const hiFirst = this.encoding === 'utf-16be'
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i)
        bytes[2 * i + (hiFirst ? 0 : 1)] = code >> 8
        bytes[2 * i + (hiFirst ? 1 : 0)] = code & 255
      }
    }
    return this.parseNumberFromBytes(bytes, 0, bytes.length)
  }
}

const numbers: [string, number][] = [
  ['3.9', 3.9],
  [' 12 ', 12],
  ['12\r', 12],
  ['-0.5', -0.5],
  ['+7', 7],
  ['0,5', 0.5],
  ['.5', 0.5],
  ['5.', 5],
  ['1e3', 1000],
  ['2.5E-2', 0.025],
  ['1e+2', 100],
]
const notNumbers = ['3.IX', '1,234,5', '1.2.3', '1-2', '-', '', '1e', '1e-', 'e5', '1 2', '12px', '--1', 'NaN']

describe.each<Encoding>(['utf-8', 'utf-16le', 'utf-16be'])('numeric cells in %s', encoding => {
  const cells = new Cells('\t', encoding)
  test.each(numbers)('%j is %d', (text, value) => {
    expect(cells.read(text)).toBeCloseTo(value, 12)
  })
  test.each(notNumbers)('%j is not a number', text => {
    expect(cells.read(text)).toBeNaN()
  })
})
