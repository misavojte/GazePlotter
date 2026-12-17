/**
 * A table as text, from a file or the clipboard, read into cells: a row of
 * column names and the rows under it. It knows nothing about what the
 * columns mean (`tablePlan`).
 */
import { csvDelimiterOfHeader } from '$lib/data/ingest/formats/lib/rows/csvDelimiter'
import { detectEncoding } from '$lib/data/ingest/kernel/source'
import { count } from '$lib/data/library/format'
import { lineOf } from './column'

export interface TableRow {
  /** The row's number as a spreadsheet counts it, the column names being row 1. */
  readonly line: number
  /** One for each column name. */
  readonly cells: readonly string[]
}

export interface ReadTable {
  readonly head: readonly string[]
  readonly rows: readonly TableRow[]
}

type TableRead = ({ ok: true } & ReadTable) | { ok: false; reason: string }

export const NOT_A_TABLE = 'This is not a table yet. Start with a row that names at least two columns, for example: Name, Group. Then one row per participant.'
export const TITLE_FIRST = 'The first row looks like a title. Delete the rows above the column names, then add the table again.'
export const NOT_UTF8 = 'This file is not in UTF-8. Copy the cells in your spreadsheet and paste them here, or save it as CSV UTF-8.'

/** The text of a file, or null when its bytes are no UTF-8 or UTF-16 text. */
export function tableText(bytes: Uint8Array): string | null {
  const { encoding, bomLength } = detectEncoding(bytes)
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes.subarray(bomLength))
    return text.includes('\0') ? null : text
  } catch {
    return null
  }
}

/** Reads one row of cells parted by any of `separators`; a quoted cell may hold them, line breaks and doubled quotes. */
function rowReader(text: string, separators: string) {
  // A quote that never closes before a separator is a character like any other (6" wide).
  const quoted = new RegExp(`[ ]*"([^"]*(?:""[^"]*)*)"[ ]*(?=[${separators}\\r\\n]|$)`, 'y')
  const plain = new RegExp(`[^${separators}\\r\\n]*`, 'y')
  return (from: number): { cells: string[]; /** The row without its quoted cells. */ bare: string; next: number } => {
    const cells: string[] = []
    let bare = ''
    let at = from
    for (;;) {
      quoted.lastIndex = plain.lastIndex = at
      const inQuotes = quoted.exec(text)
      const cell = inQuotes ?? plain.exec(text)
      const own = cell?.[inQuotes ? 1 : 0] ?? ''
      cells.push(lineOf(inQuotes ? own.replace(/""/g, '"') : own))
      if (!inQuotes) bare += own
      at += cell?.[0].length ?? 0
      const end = text[at]
      if (end === undefined || end === '\n' || end === '\r') return { cells, bare, next: at + (end === '\r' && text[at + 1] === '\n' ? 2 : 1) }
      bare += end
      at++
    }
  }
}

/** A table's cells: a tab parts them when the column names hold one, else what `csvDelimiterOfHeader` says. Blank rows are left out, short ones filled. */
export function readTable(source: string): TableRead {
  const text = source.replace(/^﻿/, '')
  const filled = (cells: readonly string[]) => cells.filter(cell => cell !== '').length
  const blank = (cells: readonly string[]) => filled(cells) === 0
  const any = rowReader(text, '\t;,')
  let from = 0
  let line = 1
  let first = any(from)
  while (blank(first.cells) && first.next < text.length) {
    from = first.next
    line++
    first = any(from)
  }
  const delimiter = first.bare.includes('\t') ? '\t' : csvDelimiterOfHeader(first.bare)
  const read = rowReader(text, delimiter)
  const { cells: head, next } = read(from)
  if (head.length < 2) {
    // A title without a separator over rows that have them.
    let under = any(next)
    while (blank(under.cells) && under.next < text.length) under = any(under.next)
    return { ok: false, reason: filled(under.cells) > 1 ? TITLE_FIRST : NOT_A_TABLE }
  }
  const rows: TableRow[] = []
  for (let at = next; at < text.length; ) {
    const row = read(at)
    at = row.next
    line++
    if (blank(row.cells)) continue
    if (row.cells.slice(head.length).some(cell => cell !== '')) return { ok: false, reason: `Row ${count(line)} has more cells than the header.${delimiter === ',' ? ' Decimal commas? Save the table with ; between the cells.' : ''}` }
    rows.push({ line, cells: head.map((_, i) => row.cells[i] ?? '') })
  }
  // A title stands alone in the first cell of its row; a table may leave a column without a name, never nearly all.
  const named = filled(head)
  if (head[0] !== '' && (named === 1 || named * 2 < head.length) && rows.some(row => filled(row.cells) === head.length)) return { ok: false, reason: TITLE_FIRST }
  return rows.length === 0 ? { ok: false, reason: NOT_A_TABLE } : { ok: true, head, rows }
}
