/**
 * The variables of combined studies: one variable per name, one value per
 * participant. Nothing the first study says is replaced; what another says
 * differently is named.
 */
import { NONE, nameKey, type PartTable } from '$lib/data/parts/table'
import { agree, andList, count } from '$lib/data/library/format'
import { withFreeSuffix } from '$lib/shared/namePattern'
import { codeAt, columnNamed, isNumeric, numberOf, settled, valueKey, type Column, type Columns } from './column'

/** How many differing values are named before the rest is counted. */
const SAID = 3

/**
 * Every file's variables with names no saved selection of any file has, each
 * the same in all files. Read over all files before the first is joined, so
 * their order decides nothing.
 */
export function freeOfSelections(files: readonly Columns[], selections: readonly string[]): { files: Columns[]; warnings: string[] } {
  const taken = new Set(selections.map(nameKey))
  const all = files.flatMap(file => file.columns.map(column => column.name))
  const held = new Set([...taken, ...all.map(nameKey)])
  const free = new Map<string, string>()
  const warnings: string[] = []
  for (const name of all) {
    if (!taken.has(nameKey(name)) || free.has(nameKey(name))) continue
    const to = withFreeSuffix(name, n => held.has(nameKey(n)))
    free.set(nameKey(name), to)
    warnings.push(`${name} is also a selection: the variable is named ${to}.`)
  }
  const named = (column: Column): Column => ({ ...column, name: free.get(nameKey(column.name)) ?? column.name })
  return { files: files.map(file => ({ ...file, columns: file.columns.map(named) })), warnings }
}

/**
 * `incoming` joined into `base`: variables match by name (`nameKey`), values
 * by `valueKey`; what the base lacks takes new ids. A participant without a
 * value takes the incoming one; where both have one, the base's stays.
 * `partTo`: an incoming participant row to its row in `table`, the combined
 * participants. `file`: the incoming file's name.
 */
export function mergeColumns(base: Columns, incoming: Columns, partTo: ArrayLike<number>, table: PartTable, file: string): { columns: Columns; warnings: string[] } {
  let { next } = base
  const list = [...base.columns]
  const differing = new Set<string>()
  const types: string[] = []
  for (const column of incoming.columns) {
    const known = columnNamed(list, column.name)
    const target: Column = known ?? { id: next++, name: column.name, levels: [], codes: new Uint32Array(0) }
    const levels = [...target.levels]
    const byId = new Map(levels.map(level => [level.id, level]))
    const byKey = new Map(levels.map(level => [valueKey(level.name), level]))
    const incomingById = new Map(column.levels.map(level => [level.id, level]))
    const codes = new Uint32Array(table.partIds)
    codes.set(target.codes)
    for (let row = 0; row < column.codes.length; row++) {
      const value = incomingById.get(column.codes[row])
      const to = partTo[row]
      if (!value || to === NONE) continue
      const item = table.partItem[to]
      const rows = table.partsOf(item)
      let level = byId.get(codeAt(codes, rows)) ?? byKey.get(valueKey(value.name))
      if (!level) {
        level = { id: next++, name: value.name }
        levels.push(level)
        byId.set(level.id, level)
        byKey.set(valueKey(value.name), level)
      }
      if (valueKey(level.name) !== valueKey(value.name)) {
        // People the base joined may differ inside the incoming file: then it has both values.
        const here = codeAt(target.codes, rows) === 0 ? '' : ' here'
        differing.add(`${target.name} of ${table.itemName[item]} is ${level.name}${here} and ${value.name} in ${file}. It stays ${level.name}.`)
      }
      for (const r of rows) codes[r] = level.id
    }
    const merged = settled({ ...target, levels, codes })
    if (known) list[list.indexOf(known)] = merged
    else list.push(merged)
    if (!known || known.levels.length === 0 || column.levels.length === 0 || isNumeric(merged) || isNumeric(known) === isNumeric(column)) continue
    const words = merged.levels.map(level => level.name).filter(name => Number.isNaN(numberOf(name)))
    const named = words.length > SAID ? [...words.slice(0, SAID), `${count(words.length - SAID)} more`] : words
    types.push(`${target.name} counts as words now: ${andList(named)} ${isNumeric(known) ? `in ${file}` : 'here'} ${agree(words.length, 'is not a number', 'are not numbers')}.`)
  }
  const said = [...differing]
  const rest = said.length - SAID
  return {
    columns: { next, columns: list },
    warnings: [...said.slice(0, SAID), ...(rest > 0 ? [`and ${count(rest)} more ${agree(rest, 'value differs', 'values differ')}.`] : []), ...types],
  }
}
