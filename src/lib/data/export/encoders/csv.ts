export type DecimalSeparator = ',' | '.'

export type CsvFormatOptions = {
  delimiter?: string
  decimalSeparator?: DecimalSeparator
}

export function resolveCsvFormatOptions(
  options?: CsvFormatOptions
): Required<CsvFormatOptions> {
  const decimalSeparator = options?.decimalSeparator ?? '.'
  return {
    // A decimal comma is Excel's in comma-decimal locales, where columns are separated by `;`.
    delimiter: options?.delimiter ?? (decimalSeparator === ',' ? ';' : ','),
    decimalSeparator,
  }
}

/**
 * A number as it is written out: an integer whole, any other value to 7
 * significant digits (and at least its whole integer part), never in exponent
 * form. Times are stored as float32, which holds about 7 digits, so more would
 * print storage noise: 479.9949951171875 for 479.995.
 */
export function significant(num: number): string {
  if (Number.isInteger(num)) return String(num)
  const digits = Math.min(100, Math.max(0, 6 - Math.floor(Math.log10(Math.abs(num)))))
  return num.toFixed(digits).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
}

export function formatNumberForCsv(
  value: unknown,
  decimalSeparator: DecimalSeparator = '.'
): string {
  if (value === null || value === undefined) return ''

  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return ''

  const stringValue = significant(num)
  return decimalSeparator === ','
    ? stringValue.replace(/\./g, ',')
    : stringValue
}

export function escapeCsvField(
  value: unknown,
  delimiter: string = ','
): string {
  const raw = value ?? ''
  const stringValue = typeof raw === 'string' ? raw : String(raw)
  const needsEscaping =
    stringValue.includes(delimiter) ||
    stringValue.includes('"') ||
    stringValue.includes('\n') ||
    stringValue.includes('\r')
  const escaped = stringValue.replace(/"/g, '""')
  return needsEscaping ? `"${escaped}"` : stringValue
}

/**
 * Format helper for CSV encoding.
 * Knows NOTHING about Gaze data or application state.
 */

function encodeCsvRow(fields: unknown[], delimiter: string): string {
  return fields.map(f => escapeCsvField(f, delimiter)).join(delimiter)
}

export function generateCsvString(
  header: string[],
  rows: unknown[][],
  options?: CsvFormatOptions
): string {
  const { delimiter, decimalSeparator } = resolveCsvFormatOptions(options)
  const headerRow = encodeCsvRow(header, delimiter)
  const bodyRows = rows.map(row => encodeCsvRow(row, delimiter))
  // With a decimal comma the file is Excel's: a BOM, or it reads UTF-8 names (Sofía) as ANSI.
  const bom = decimalSeparator === ',' ? '﻿' : ''
  return bom + [headerRow, ...bodyRows].join('\n')
}
