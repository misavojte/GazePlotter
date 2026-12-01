import { describe, it, expect } from 'vitest'
import {
  formatNumberForCsv,
  escapeCsvField,
  generateCsvString,
} from '../src/lib/data/export/encoders/csv'

describe('CSV Encoder', () => {
  describe('formatNumberForCsv', () => {
    it('handles decimal separator correctly', () => {
      expect(formatNumberForCsv(12.34, '.')).toBe('12.34')
      expect(formatNumberForCsv(12.34, ',')).toBe('12,34')
    })

    it('handles non-numeric values gracefully', () => {
      expect(formatNumberForCsv(null)).toBe('')
      expect(formatNumberForCsv(undefined)).toBe('')
      expect(formatNumberForCsv(Infinity)).toBe('')
    })

    it('writes 7 significant digits, the whole integer part, and never an exponent', () => {
      // A float32 time read back as a double.
      expect(formatNumberForCsv(479.9949951171875)).toBe('479.995')
      expect(formatNumberForCsv(17276.51837158203)).toBe('17276.52')
      expect(formatNumberForCsv(66.66666666666667)).toBe('66.66667')
      expect(formatNumberForCsv(12345678.9)).toBe('12345679')
      expect(formatNumberForCsv(0.000000123456789)).toBe('0.0000001234568')
      expect(formatNumberForCsv(2.99999999)).toBe('3')
      expect(formatNumberForCsv(-0.5)).toBe('-0.5')
      expect(formatNumberForCsv(1500)).toBe('1500')
      expect(formatNumberForCsv(1234.5678901, ',')).toBe('1234,568')
    })
  })

  describe('escapeCsvField', () => {
    it('escapes fields containing the delimiter', () => {
      expect(escapeCsvField('hello,world', ',')).toBe('"hello,world"')
      expect(escapeCsvField('hello;world', ';')).toBe('"hello;world"')
    })

    it('escapes fields containing quotes', () => {
      expect(escapeCsvField('hello "friend"', ',')).toBe('"hello ""friend"""')
    })

    it('escapes fields containing newlines', () => {
      expect(escapeCsvField('hello\nworld', ',')).toBe('"hello\nworld"')
    })

    it('escapes fields containing carriage returns', () => {
      expect(escapeCsvField('a\rb', ',')).toBe('"a\rb"')
      expect(escapeCsvField('a\r\nb', ',')).toBe('"a\r\nb"')
    })

    it('does not escape if not needed', () => {
      expect(escapeCsvField('hello world', ',')).toBe('hello world')
    })
  })

  describe('generateCsvString', () => {
    it('generates a full CSV with headers and rows', () => {
      const header = ['Name', 'Value']
      const rows = [
        ['A', 10],
        ['B', 20],
      ]
      const result = generateCsvString(header, rows)
      expect(result).toBe('Name,Value\nA,10\nB,20')
    })

    it('writes a decimal comma as Excel does in those locales: `;` and a BOM', () => {
      expect(generateCsvString(['Name', 'Value'], [['Sofía', '1,5']], { decimalSeparator: ',' })).toBe('﻿Name;Value\nSofía;1,5')
    })

    it('writes null cells empty and quotes CR, LF and embedded quotes', () => {
      const result = generateCsvString(['a', 'b', 'c', 'd'], [
        [null, 'a\rb', 'x\ny', 'say "hi"'],
      ])
      expect(result).toBe('a,b,c,d\n,"a\rb","x\ny","say ""hi"""')
    })

    it('uses custom delimiter', () => {
      const header = ['Name', 'Value']
      const rows = [['A', 10]]
      const result = generateCsvString(header, rows, { delimiter: ';' })
      expect(result).toBe('Name;Value\nA;10')
    })
  })
})
