/**
 * The columns of a table: a name and at most one value per row. The study
 * keeps its variables of the participants this way (`DataType.participantsVariables`).
 * Whether a column is numbers is read from its values, never declared.
 * Nothing here knows what a row is.
 */
import { nameKey, writtenName, type PartTable } from '$lib/data/parts/table'
import type { StoredSelection } from '$lib/data/types'
import { naturalCompare } from '$lib/shared/naturalCompare'

export interface Level {
  readonly id: number
  readonly name: string
}

/** A name and at most one value per row. `codes[row]` is a level's id; 0, or a row past the end, is no value. */
export interface Column {
  readonly id: number
  readonly name: string
  readonly levels: readonly Level[]
  readonly codes: Uint32Array
}

/** `next`: the id the next variable or value takes. Never lowered, so an id never comes to mean something else. Replaced whole, never changed in place. */
export interface Columns {
  readonly next: number
  readonly columns: readonly Column[]
}

export const NO_COLUMNS: Columns = { next: 1, columns: [] }

/** A name or a value as it is kept: on one line, as the operations write it. */
export const lineOf = (text: string): string => writtenName(text.replace(/\s*[\r\n]+\s*/g, ' '))

const NO_VALUE = new Set(['', 'na', 'n/a'])

/** Whether a text says there is no value: empty, NA or N/A. */
export const isNoValue = (text: string): boolean => NO_VALUE.has(nameKey(text))

/** A sign, digits, and one point or comma before more digits. No exponent. */
const NUMBER = /^([-+−]?)(\d*)(?:[.,](\d+))?$/

/** Thousands parted by spaces (12 500, 1 234 567,8), and by points where a comma before the last digits settles what they are (1.234,5). */
const SPACED = /^[-+−]?[1-9]\d{0,2}(?:\s\d{3})+(?:[.,]\d+)?$/
const POINTED = /^[-+−]?[1-9]\d{0,2}(?:\.\d{3})+,\d+$/

/** Whether a text is a number only with its points as thousands (1.234,5): then 1.234 in the same column is 1234. */
export const isPointed = (text: string): boolean => POINTED.test(text)

/** A number's text without what parts its thousands. */
const ungrouped = (text: string): string => (SPACED.test(text) ? text.replace(/\s/g, '') : POINTED.test(text) ? text.replace(/\./g, '') : text)

/** The digits of a number, so that two texts of one number read alike (24, 24.0, 024); null when the text is no number. */
function decimal(text: string): string | null {
  const [, sign, whole, rest = ''] = NUMBER.exec(ungrouped(writtenName(text))) ?? []
  if (whole === undefined || (whole === '' && rest === '')) return null
  const fraction = rest.replace(/0+$/, '')
  const size = `${whole.replace(/^0+/, '') || '0'}${fraction === '' ? '' : `.${fraction}`}`
  return (sign === '-' || sign === '−') && size !== '0' ? `-${size}` : size
}

/** The number a text is, or NaN. */
export function numberOf(text: string): number {
  const digits = decimal(text)
  return digits === null ? NaN : Number(digits)
}

/** What makes two texts one value: a number by its size, else the name (`nameKey`). */
export const valueKey = (text: string): string => decimal(text) ?? nameKey(text)

const allNumbers = (levels: readonly Level[]): boolean => levels.length > 0 && levels.every(level => decimal(level.name) !== null)

/** Whether a column is numbers: it has a value, and every value is one. */
export const isNumeric = (column: Column): boolean => allNumbers(column.levels)

/** Numbers by size; texts that all start with a digit (ranges, classes) in natural order; else the order they have. */
export function orderLevels(levels: readonly Level[]): Level[] {
  if (allNumbers(levels)) return [...levels].sort((a, b) => numberOf(a.name) - numberOf(b.name))
  if (levels.every(level => /^\d/.test(level.name))) return [...levels].sort((a, b) => naturalCompare(a.name, b.name))
  return [...levels]
}

/** The id of the value `rows` have together (the rows of one participant), 0 for none: the first one filled, since filled ones agree. */
export function codeAt(codes: Uint32Array, rows: readonly number[]): number {
  for (const row of rows) if (codes[row]) return codes[row]
  return 0
}

/** The value `rows` have together, or null. For a whole table: `itemsByCode`. */
export function valueAt(column: Column, rows: readonly number[]): Level | null {
  const code = codeAt(column.codes, rows)
  return code === 0 ? null : (column.levels.find(level => level.id === code) ?? null)
}

/** A library's items by the value they have (0: none), in the order of their ids. */
export function itemsByCode(column: Column, table: PartTable): Map<number, number[]> {
  const out = new Map<number, number[]>()
  for (const item of Uint32Array.from(table.order).sort()) {
    const code = codeAt(column.codes, table.partsOf(item))
    const items = out.get(code)
    if (items) items.push(item)
    else out.set(code, [item])
  }
  return out
}

/** A column with the value of every item that has one. */
export interface ItemColumn extends Column {
  readonly of: ReadonlyMap<number, Level>
}

export function itemColumn(column: Column, table: PartTable): ItemColumn {
  const of = new Map<number, Level>()
  const items = itemsByCode(column, table)
  for (const level of column.levels) for (const item of items.get(level.id) ?? []) of.set(item, level)
  return { ...column, of }
}

/** The values that are no number in a column that is numbers but for them: at most a fifth of more than four items. */
export function oddValues(column: ItemColumn): readonly Level[] {
  const odd = new Set(column.levels.filter(level => decimal(level.name) === null))
  let items = 0
  for (const level of column.of.values()) if (odd.has(level)) items++
  return column.of.size > 4 && items <= column.of.size * 0.2 ? [...odd] : []
}

/** A column tells its items apart as groups when it has 2 to this many values. */
export const MOST_GROUPS = 8

/** Each value as a selection of its rows, "Group: control". Its id is the value's made negative, so it is never a saved selection's. */
export function groupsOf(column: Column): StoredSelection<number>[] {
  const rows = new Map(column.levels.map(level => [level.id, [] as number[]]))
  column.codes.forEach((code, row) => rows.get(code)?.push(row))
  return column.levels.map(({ id, name }) => ({ id: -id, name: `${column.name}: ${name}`, members: rows.get(id) ?? [] }))
}

/** The column of a name, or null. */
export function columnNamed(columns: readonly Column[], name: string): Column | null {
  const key = nameKey(name)
  return columns.find(column => nameKey(column.name) === key) ?? null
}

/** The column with the levels some row has, in their order: how every write ends. */
export function settled(column: Column): Column {
  const used = new Set(column.codes)
  return { ...column, levels: orderLevels(column.levels.filter(level => used.has(level.id))) }
}
