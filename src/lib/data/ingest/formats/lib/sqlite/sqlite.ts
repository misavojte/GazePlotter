import type { RangeSource } from '$lib/media/demux/types'
import { refuse } from '../refuse'

/**
 * A read-only SQLite reader over a byte source read by range, so a large
 * database is never held whole: the header, table b-trees (interior and leaf
 * pages), overflow chains, records of every serial type and the schema in
 * `sqlite_master`. Rows decode only the columns asked for, and fetch a
 * record's overflow pages only as far as those columns reach. A write-ahead
 * log beside the file is not read. Index b-trees, WITHOUT ROWID and virtual
 * tables, and anything not SQLite 3 (an encrypted file among them) are
 * refused by reason.
 */

/** Rows kept by `rows`: those whose `column` holds one of `values`. */
export interface RowFilter<C extends string> {
  column: C
  values: readonly SqliteValue[]
}

/** A column value: integers as numbers, or bigint beyond 2^53; text as strings; blobs as bytes. */
export type SqliteValue = null | number | bigint | string | Uint8Array

/** Column values as read, refused naming `what` when not of the type asked; integers within 2^53, reals finite. */
export const sqliteInt = (v: SqliteValue, what: string): number => (typeof v === 'number' && Number.isSafeInteger(v) ? v : refuse(`${what} is not a whole number`))
export const sqliteReal = (v: SqliteValue, what: string): number => (typeof v === 'number' && Number.isFinite(v) ? v : refuse(`${what} is not a number`))
export const sqliteText = (v: SqliteValue, what: string): string => (typeof v === 'string' ? v : refuse(`${what} is not text`))
/** The same, with null (and empty text) read as none. */
export const sqliteIntOrNull = (v: SqliteValue, what: string): number | null => (v === null ? null : sqliteInt(v, what))
export const sqliteRealOrNull = (v: SqliteValue, what: string): number | null => (v === null ? null : sqliteReal(v, what))
export const sqliteTextOrNull = (v: SqliteValue, what: string): string | null => (v === null || v === '' ? null : sqliteText(v, what))

const MAGIC = 'SQLite format 3\0'
const TABLE_LEAF = 0x0d
const TABLE_INTERIOR = 0x05
const MAX_DEPTH = 64
const CACHED_PAGES = 256

interface Column {
  name: string
  /** INTEGER PRIMARY KEY: stored as the row id, null in the record. */
  rowid: boolean
  hasDefault: boolean
}

interface Table {
  name: string
  rootPage: number
  columns: Column[]
  /** Why the table cannot be read, or null. */
  refused: string | null
}

/** A SQLite varint at `pos`: its value and the next position. */
function varint(b: Uint8Array, pos: number): [number, number] {
  let value = 0
  for (let i = 0; i < 8; i++) {
    if (pos + i >= b.length) return refuse('a varint runs past its page')
    const byte = b[pos + i]
    value = value * 128 + (byte & 0x7f)
    if ((byte & 0x80) === 0) {
      if (value > Number.MAX_SAFE_INTEGER) refuse(`a varint ${value} beyond the range read exactly`)
      return [value, pos + i + 1]
    }
  }
  if (pos + 8 >= b.length) return refuse('a varint runs past its page')
  const big = (BigInt(value) << 8n) | BigInt(b[pos + 8])
  const signed = BigInt.asIntN(64, big)
  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) refuse(`a varint ${signed} beyond the range read exactly`)
  return [Number(signed), pos + 9]
}

// ── Schema ──

/** Splits `text` at top-level commas, outside quotes and parentheses. */
function topLevel(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quote = ''
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (ch === quote) quote = ''
    } else if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '[') quote = ']'
    else if (ch === '(') depth++
    else if (ch === ')') depth--
    else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(text.slice(start).trim())
  return parts
}

/** A leading identifier, unquoted, and the rest. */
function identifier(text: string): [string, string] {
  const m = /^\s*(?:"((?:[^"]|"")*)"|\[([^\]]*)\]|`((?:[^`]|``)*)`|'((?:[^']|'')*)'|([^\s(,]+))/.exec(text)
  if (!m) return refuse(`no name in "${text}"`)
  const name = m[1]?.replace(/""/g, '"') ?? m[2] ?? m[3]?.replace(/``/g, '`') ?? m[4]?.replace(/''/g, "'") ?? m[5]
  return [name, text.slice(m[0].length)]
}

const CONSTRAINT = /^(CONSTRAINT|PRIMARY|UNIQUE|CHECK|FOREIGN)\b/i

/** The columns of a `CREATE TABLE` statement, or why they cannot be read. */
function tableColumns(sql: string): Column[] | string {
  if (/^\s*CREATE\s+VIRTUAL\b/i.test(sql)) return 'it is a virtual table'
  const open = sql.indexOf('(')
  const close = sql.lastIndexOf(')')
  if (open < 0 || close < open) return 'it has no column list'
  if (/\bWITHOUT\s+ROWID\s*$/i.test(sql.slice(close + 1).trim())) return 'it is a WITHOUT ROWID table'
  const columns: Column[] = []
  const types = new Map<string, string>()
  let keyColumns: string[] = []
  for (const def of topLevel(sql.slice(open + 1, close))) {
    if (CONSTRAINT.test(def)) {
      const key = /^(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\s*\(([^)]*)\)/i.exec(def)
      if (key) keyColumns = topLevel(key[1]).map(part => identifier(part)[0])
      continue
    }
    const [name, rest] = identifier(def)
    const type = (/^\s*([A-Za-z_][\w\s]*?)(?=\s*(?:\(|\bCONSTRAINT\b|\bPRIMARY\b|\bNOT\b|\bNULL\b|\bUNIQUE\b|\bCHECK\b|\bDEFAULT\b|\bCOLLATE\b|\bREFERENCES\b|\bGENERATED\b|\bAS\b|$))/i.exec(rest)?.[1] ?? '').trim()
    types.set(name, type.toUpperCase())
    const inlineKey = /\bPRIMARY\s+KEY\b(?!\s+DESC)/i.test(rest)
    columns.push({ name, rowid: inlineKey && type.toUpperCase() === 'INTEGER', hasDefault: /\bDEFAULT\b/i.test(rest) })
  }
  if (keyColumns.length === 1 && types.get(keyColumns[0]) === 'INTEGER') {
    for (const column of columns) if (column.name === keyColumns[0]) column.rowid = true
  }
  return columns
}

// ── Reader ──

export class SqliteReader {
  private readonly cache = new Map<number, Uint8Array>()
  private readonly tables = new Map<string, Table>()
  private readonly text: TextDecoder

  private constructor(
    private readonly source: RangeSource,
    readonly pageSize: number,
    private readonly usable: number,
    readonly pageCount: number,
    encoding: number
  ) {
    this.text = new TextDecoder(encoding === 2 ? 'utf-16le' : encoding === 3 ? 'utf-16be' : 'utf-8')
  }

  /** Opens a database: reads its header and schema. */
  static async open(source: RangeSource): Promise<SqliteReader> {
    if (source.size < 100) refuse('the file is too short for a SQLite database')
    const head = await source.read(0, 100)
    if (new TextDecoder('latin1').decode(head.subarray(0, 16)) !== MAGIC) refuse('the file is not a SQLite 3 database (it may be encrypted)')
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
    const rawSize = view.getUint16(16)
    const pageSize = rawSize === 1 ? 65536 : rawSize
    if (pageSize < 512 || (pageSize & (pageSize - 1)) !== 0) refuse(`page size ${rawSize}`)
    const readVersion = head[19]
    if (readVersion !== 1 && readVersion !== 2) refuse(`file format read version ${readVersion}`)
    const usable = pageSize - head[20]
    if (usable < 480) refuse(`${head[20]} reserved bytes per page`)
    if (head[21] !== 64 || head[22] !== 32 || head[23] !== 32) refuse('payload fractions other than 64, 32, 32')
    const schemaFormat = view.getUint32(44)
    if (schemaFormat > 4) refuse(`schema format ${schemaFormat}`)
    const encoding = view.getUint32(56)
    if (encoding > 3) refuse(`text encoding ${encoding}`)
    const counted = view.getUint32(28)
    const pageCount = counted > 0 && view.getUint32(92) === view.getUint32(24) ? counted : Math.floor(source.size / pageSize)
    if (pageCount * pageSize > source.size) refuse(`the header counts ${pageCount} pages, more than the file holds`)
    const reader = new SqliteReader(source, pageSize, usable, pageCount, encoding)
    await reader.readSchema()
    return reader
  }

  private async readSchema(): Promise<void> {
    const master: Table = {
      name: 'sqlite_master',
      rootPage: 1,
      columns: ['type', 'name', 'tbl_name', 'rootpage', 'sql'].map(name => ({ name, rowid: false, hasDefault: false })),
      refused: null,
    }
    for await (const row of this.tableRows(master, ['type', 'name', 'rootpage', 'sql'])) {
      if (row.type !== 'table' || typeof row.name !== 'string') continue
      const sql = typeof row.sql === 'string' ? row.sql : ''
      const columns = tableColumns(sql)
      const rootPage = typeof row.rootpage === 'number' ? row.rootpage : 0
      this.tables.set(row.name.toLowerCase(), {
        name: row.name,
        rootPage,
        columns: typeof columns === 'string' ? [] : columns,
        refused: typeof columns === 'string' ? columns : rootPage < 1 ? 'it has no root page' : null,
      })
    }
  }

  /** The names of the database's tables. */
  tableNames(): string[] {
    return [...this.tables.values()].map(table => table.name)
  }

  /** The column names of `table`, in order. */
  columns(table: string): string[] {
    return this.table(table).columns.map(column => column.name)
  }

  private table(name: string): Table {
    const table = this.tables.get(name.toLowerCase()) ?? refuse(`no table ${name}`)
    if (table.refused) refuse(`table ${name} cannot be read: ${table.refused}`)
    return table
  }

  /**
   * The rows of `table` in row id order, with only the columns named. With
   * `where`, a row is kept only when that column holds one of the values; the
   * other columns of a row left out are never decoded.
   */
  rows<C extends string>(table: string, columns: readonly C[], where?: RowFilter<C>): AsyncGenerator<Record<C, SqliteValue>> {
    return this.tableRows(this.table(table), columns, where)
  }

  private async page(n: number): Promise<Uint8Array> {
    if (!Number.isInteger(n) || n < 1 || n > this.pageCount) refuse(`a pointer to page ${n} of ${this.pageCount}`)
    const cached = this.cache.get(n)
    if (cached) {
      this.cache.delete(n)
      this.cache.set(n, cached)
      return cached
    }
    const bytes = await this.source.read((n - 1) * this.pageSize, this.pageSize)
    if (bytes.length !== this.pageSize) refuse(`page ${n} is cut short`)
    if (this.cache.size >= CACHED_PAGES) this.cache.delete(this.cache.keys().next().value ?? 0)
    this.cache.set(n, bytes)
    return bytes
  }

  private async *tableRows<C extends string>(table: Table, wanted: readonly C[], where?: RowFilter<C>): AsyncGenerator<Record<C, SqliteValue>> {
    const place = (name: string): number => {
      const at = table.columns.findIndex(column => column.name.toLowerCase() === name.toLowerCase())
      return at >= 0 ? at : refuse(`table ${table.name} has no column ${name}`)
    }
    const places = wanted.map(place)
    const filter = where ? { place: place(where.column), values: where.values } : null
    for await (const cell of this.leafCells(table.rootPage, 0)) {
      const row = await this.decode(table, cell, wanted, places, filter)
      if (row) yield row
    }
  }

  /** The cells of a table b-tree's leaves, in order. */
  private async *leafCells(pageNo: number, depth: number): AsyncGenerator<{ page: Uint8Array; at: number; pageNo: number }> {
    if (depth > MAX_DEPTH) refuse('a b-tree deeper than any real one (a loop)')
    const page = await this.page(pageNo)
    const head = pageNo === 1 ? 100 : 0
    const kind = page[head]
    const count = (page[head + 3] << 8) | page[head + 4]
    if (kind === TABLE_LEAF) {
      for (let i = 0; i < count; i++) yield { page, at: (page[head + 8 + 2 * i] << 8) | page[head + 9 + 2 * i], pageNo }
      return
    }
    if (kind !== TABLE_INTERIOR) refuse(`page ${pageNo} is of kind ${kind}, not a table b-tree page`)
    const view = new DataView(page.buffer, page.byteOffset, page.byteLength)
    for (let i = 0; i < count; i++) {
      const at = (page[head + 12 + 2 * i] << 8) | page[head + 13 + 2 * i]
      yield* this.leafCells(view.getUint32(at), depth + 1)
    }
    yield* this.leafCells(view.getUint32(head + 8), depth + 1)
  }

  /** The first `needed` bytes of a cell's payload (all of it at most), following overflow pages only that far. */
  private async payload(page: Uint8Array, start: number, total: number, needed: number): Promise<Uint8Array> {
    const u = this.usable
    const maxLocal = u - 35
    const minLocal = Math.floor(((u - 12) * 32) / 255) - 23
    let local = total
    if (total > maxLocal) {
      const k = minLocal + ((total - minLocal) % (u - 4))
      local = k <= maxLocal ? k : minLocal
    }
    if (start + local > page.length) refuse('a cell runs past its page')
    const want = Math.min(needed, total)
    if (want <= local) return page.subarray(start, start + want)
    const out = new Uint8Array(want)
    out.set(page.subarray(start, start + local))
    let filled = local
    let next = new DataView(page.buffer, page.byteOffset, page.byteLength).getUint32(start + local)
    let hops = 0
    while (filled < want) {
      if (next === 0 || ++hops > this.pageCount) refuse('an overflow chain ends early or loops')
      const over = await this.page(next)
      const take = Math.min(want - filled, u - 4)
      out.set(over.subarray(4, 4 + take), filled)
      filled += take
      next = new DataView(over.buffer, over.byteOffset, over.byteLength).getUint32(0)
    }
    return out
  }

  private async decode<C extends string>(
    table: Table,
    cell: { page: Uint8Array; at: number; pageNo: number },
    wanted: readonly C[],
    places: number[],
    filter: { place: number; values: readonly SqliteValue[] } | null
  ): Promise<Record<C, SqliteValue> | null> {
    const [total, afterSize] = varint(cell.page, cell.at)
    const [rowid, start] = varint(cell.page, afterSize)
    // The record header first: its size, then the serial types.
    let bytes = await this.payload(cell.page, start, total, 10)
    const [headerSize] = varint(bytes, 0)
    if (headerSize > total) refuse(`a record header of ${headerSize} bytes in a ${total}-byte record`)
    if (bytes.length < headerSize) bytes = await this.payload(cell.page, start, total, headerSize)
    const serials: number[] = []
    let pos = varint(bytes, 0)[1]
    while (pos < headerSize) {
      const [serial, next] = varint(bytes, pos)
      serials.push(serial)
      pos = next
    }
    const offsets: number[] = []
    let end = headerSize
    for (const serial of serials) {
      offsets.push(end)
      end += serialLength(serial)
    }
    if (end > total) refuse(`a record of table ${table.name} is longer than its cell`)
    const read = async (p: number): Promise<SqliteValue> => {
      const column = table.columns[p]
      if (column.rowid) return rowid
      if (p >= serials.length) {
        if (column.hasDefault) refuse(`a row of ${table.name} without column ${column.name}, whose default is not read`)
        return null
      }
      const end = offsets[p] + serialLength(serials[p])
      if (bytes.length < end) bytes = await this.payload(cell.page, start, total, end)
      return this.value(bytes, offsets[p], serials[p])
    }
    if (filter && !filter.values.includes(await read(filter.place))) return null
    const row: Partial<Record<C, SqliteValue>> = {}
    for (let i = 0; i < wanted.length; i++) row[wanted[i]] = await read(places[i])
    return row as Record<C, SqliteValue>
  }

  private value(b: Uint8Array, at: number, serial: number): SqliteValue {
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
    switch (serial) {
      case 0:
        return null
      case 1:
        return view.getInt8(at)
      case 2:
        return view.getInt16(at)
      case 3:
        return (view.getInt8(at) << 16) | view.getUint16(at + 1)
      case 4:
        return view.getInt32(at)
      case 5:
        return view.getInt16(at) * 2 ** 32 + view.getUint32(at + 2)
      case 6: {
        const big = view.getBigInt64(at)
        return big <= BigInt(Number.MAX_SAFE_INTEGER) && big >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(big) : big
      }
      case 7:
        return view.getFloat64(at)
      case 8:
        return 0
      case 9:
        return 1
    }
    const length = serialLength(serial)
    const bytes = b.subarray(at, at + length)
    return serial % 2 === 0 ? bytes.slice() : this.text.decode(bytes)
  }
}

/** The bytes a value of serial type `serial` takes. */
function serialLength(serial: number): number {
  if (serial >= 12) return Math.floor((serial - 12) / 2)
  if (serial === 10 || serial === 11) return refuse(`serial type ${serial}, reserved`)
  return [0, 1, 2, 3, 4, 6, 8, 8, 0, 0][serial]
}
