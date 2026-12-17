/**
 * The columns in the file form of their library, beside its items and parts:
 * codes by the position of each row.
 */
import { nameKey, type PartTable } from '$lib/data/parts/table'
import { field } from '$lib/data/fields'
import { NO_COLUMNS, codeAt, isNoValue, lineOf, settled, valueKey, type Column, type Columns, type Level } from './column'

export interface ColumnsFile {
  next: number
  columns: { id: number; name: string; levels: [number, string][]; codes: number[] }[]
}

/** `partAt`: where each row of the table stands in the file. */
export function writeColumns({ next, columns }: Columns, partAt: Int32Array): ColumnsFile {
  const size = partAt.reduce((most, at) => Math.max(most, at + 1), 0)
  return {
    next,
    columns: columns.map(({ id, name, levels, codes }) => {
      const placed = new Array<number>(size).fill(0)
      partAt.forEach((at, row) => {
        if (at >= 0) placed[at] = codes[row] ?? 0
      })
      return { id, name, levels: levels.map((level): [number, string] => [level.id, level.name]), codes: placed }
    }),
  }
}

function refuse(what: string): never {
  throw new Error(`Invalid workspace file: ${what}`)
}

/** The largest id a row can hold. */
const LAST_ID = 0xffffffff

/** The columns of a participants library file (absent: none), on the table read from it; throws on a damaged one. */
export function readColumns(value: unknown, participants: PartTable): Columns {
  if (value == null) return NO_COLUMNS
  const next = field(value, 'next')
  const list = field(value, 'columns')
  if (!Array.isArray(list)) refuse('the variables are not a list')
  if (typeof next !== 'number' || !Number.isInteger(next) || next < 1 || next > LAST_ID) refuse('the variables have no next id')
  const used = new Set<number>()
  const newId = (id: unknown): number => {
    if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0 || id >= next || used.has(id)) return refuse('a variable or a value has no id of its own')
    used.add(id)
    return id
  }
  const nameOf = (name: unknown): string => (typeof name === 'string' && lineOf(name) !== '' ? lineOf(name) : refuse('a variable or a value has no name'))
  const names = new Set<string>()
  const columns = list.map((raw: unknown): Column => {
    const id = newId(field(raw, 'id'))
    const name = nameOf(field(raw, 'name'))
    if (names.has(nameKey(name))) refuse(`two variables are named ${name}`)
    names.add(nameKey(name))
    const pairs = field(raw, 'levels')
    const placed = field(raw, 'codes')
    if (!Array.isArray(pairs) || !Array.isArray(placed)) refuse(`${name} has no list of values`)
    const levels = pairs.map((pair: unknown): Level => (Array.isArray(pair) ? { id: newId(pair[0]), name: nameOf(pair[1]) } : refuse(`${name} has no list of values`)))
    const none = levels.find(level => isNoValue(level.name))
    if (none) refuse(`${none.name} in ${name} means no value`)
    if (new Set(levels.map(level => valueKey(level.name))).size < levels.length) refuse(`two values of ${name} are the same`)
    if (placed.length > participants.partIds) refuse(`${name} has values of participants the workspace does not have`)
    const known = new Set([0, ...levels.map(level => level.id)])
    if (!placed.every(code => known.has(code))) refuse(`${name} has a value that is not in its list`)
    const column: Column = { id, name, levels, codes: Uint32Array.from(placed) }
    for (const item of participants.order) {
      const rows = participants.partsOf(item)
      const code = codeAt(column.codes, rows)
      if (rows.some(row => column.codes[row] && column.codes[row] !== code)) refuse(`${participants.itemName[item]} has two values of ${name}`)
    }
    return settled(column)
  })
  return { next, columns }
}
