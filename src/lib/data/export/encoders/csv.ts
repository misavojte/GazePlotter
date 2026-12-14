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

/** A row's cells, a number written by {@link formatNumberForCsv} with the file's decimal separator. */
function encodeCsvRow(fields: unknown[], { delimiter, decimalSeparator }: Required<CsvFormatOptions>): string {
  return fields
    .map(f => escapeCsvField(typeof f === 'number' ? formatNumberForCsv(f, decimalSeparator) : f, delimiter))
    .join(delimiter)
}

export function generateCsvString(
  header: string[],
  rows: unknown[][],
  options?: CsvFormatOptions
): string {
  const format = resolveCsvFormatOptions(options)
  const headerRow = encodeCsvRow(header, format)
  const bodyRows = rows.map(row => encodeCsvRow(row, format))
  // With a decimal comma the file is Excel's: a BOM, or it reads UTF-8 names (Sofía) as ANSI.
  const bom = format.decimalSeparator === ',' ? '﻿' : ''
  return bom + [headerRow, ...bodyRows].join('\n')
}

// Rows are gathered into parts of about this many characters.
const PART_LENGTH = 1 << 20

/**
 * A CSV file built row by row, the same text as {@link generateCsvString}, held
 * as Blob parts of bounded size: a file of millions of rows never becomes one
 * string (which a large enough export cannot be) or one array of rows.
 */
export class CsvFile {
  readonly #format: Required<CsvFormatOptions>
  readonly #parts: BlobPart[] = []
  #rows: string[] = []
  #length = 0
  #written = false

  constructor(header: string[], options?: CsvFormatOptions) {
    this.#format = resolveCsvFormatOptions(options)
    // With a decimal comma the file is Excel's: a BOM, or it reads UTF-8 names (Sofía) as ANSI.
    if (this.#format.decimalSeparator === ',') this.#parts.push('\uFEFF')
    this.add(header)
  }

  add(cells: unknown[]): void {
    const row = encodeCsvRow(cells, this.#format)
    this.#rows.push(row)
    this.#length += row.length
    if (this.#length >= PART_LENGTH) this.#flush()
  }

  // A full part leaves the JS heap as a Blob of its own.
  #flush(): void {
    if (this.#rows.length === 0) return
    this.#parts.push(new Blob([(this.#written ? '\n' : '') + this.#rows.join('\n')]))
    this.#written = true
    this.#rows = []
    this.#length = 0
  }

  blob(): Blob {
    this.#flush()
    return new Blob(this.#parts, { type: 'text/csv;charset=utf-8' })
  }
}
