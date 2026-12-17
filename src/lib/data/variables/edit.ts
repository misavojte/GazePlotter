/**
 * Changes to the columns of a library's items. An item's value is written on
 * all its rows, so the filled rows of one item agree; a join of items whose
 * values differ is the caller's to refuse (`valueConflicts`).
 */
import { nameKey, writtenName, type PartTable } from '$lib/data/parts/table'
import { agree, count } from '$lib/data/library/format'
import { REFUSE, takenWords } from '$lib/data/library/words'
import { codeAt, columnNamed, isNoValue, lineOf, settled, valueAt, valueKey, type Column, type Columns, type Level } from './column'

export type ColumnEdit =
  /** By name: makes the variable when a value is given and there is none. A text that says no value clears. */
  | { kind: 'set'; variable: string; values: readonly { item: number; value: string }[] }
  | { kind: 'rename'; id: number; name: string }
  /** A value's name; another value's name makes the two one. */
  | { kind: 'value'; id: number; level: number; name: string }
  | { kind: 'remove'; id: number }

/** `said`: what a change did that its result does not show. */
export type ColumnsEdited = { ok: true; columns: Columns; said: string | null } | { ok: false; reason: string }

/** The columns after `edits`, made in turn, or why one cannot be made. `taken`: names a variable may not have, beside the other variables'. */
export function editColumns(columns: Columns, edits: readonly ColumnEdit[], table: PartTable, taken: readonly string[]): ColumnsEdited {
  let { next } = columns
  let list = [...columns.columns]
  const said: string[] = []
  const refuse = (reason: string): ColumnsEdited => ({ ok: false, reason })
  const free = (name: string, self: number | null) => !taken.some(t => nameKey(t) === nameKey(name)) && !list.some(c => c.id !== self && nameKey(c.name) === nameKey(name))
  const put = (column: Column) => {
    list = list.map(c => (c.id === column.id ? settled(column) : c))
  }

  for (const edit of edits) {
    if (edit.kind === 'set') {
      const name = lineOf(edit.variable)
      if (name === '') return refuse(REFUSE.noName)
      if (!edit.values.every(v => table.isItem(v.item))) return refuse(REFUSE.notApplied)
      let column = columnNamed(list, name)
      if (!column) {
        if (edit.values.every(v => isNoValue(v.value))) continue
        if (!free(name, null)) return refuse(takenWords(name))
        column = { id: next++, name, levels: [], codes: new Uint32Array(0) }
        list.push(column)
      }
      const levels = [...column.levels]
      const byKey = new Map(levels.map(level => [valueKey(level.name), level.id]))
      const codes = new Uint32Array(table.partIds)
      codes.set(column.codes)
      for (const { item, value } of edit.values) {
        let code = 0
        const text = lineOf(value)
        if (!isNoValue(text)) {
          const key = valueKey(text)
          code = byKey.get(key) ?? next
          if (code === next) {
            next++
            byKey.set(key, code)
            levels.push({ id: code, name: text })
          }
        }
        for (const row of table.partsOf(item)) codes[row] = code
      }
      put({ ...column, levels, codes })
      continue
    }
    const column = list.find(c => c.id === edit.id)
    if (!column) return refuse(REFUSE.notApplied)
    if (edit.kind === 'remove') {
      list = list.filter(c => c !== column)
      continue
    }
    const name = lineOf(edit.name)
    if (name === '') return refuse(REFUSE.noName)
    if (edit.kind === 'rename') {
      if (name === column.name) return refuse(REFUSE.sameName(name))
      if (!free(name, column.id)) return refuse(takenWords(name))
      put({ ...column, name })
      continue
    }
    const level = column.levels.find(l => l.id === edit.level)
    if (!level) return refuse(REFUSE.notApplied)
    if (isNoValue(name)) return refuse(noValueWords(name))
    if (name === level.name) return refuse(REFUSE.sameName(name))
    const into = column.levels.find(l => l !== level && valueKey(l.name) === valueKey(name))
    if (!into) {
      put({ ...column, levels: column.levels.map(l => (l === level ? { ...l, name } : l)) })
      continue
    }
    const joining = Array.from(table.order).filter(item => codeAt(column.codes, table.partsOf(item)) === level.id).length
    said.push(`${count(joining)} joined ${into.name}.`)
    put({ ...column, codes: column.codes.map(code => (code === level.id ? into.id : code)) })
  }
  return { ok: true, columns: { next, columns: list }, said: said.length > 0 ? said.join(' ') : null }
}

/** Why a value cannot be named NA. */
export const noValueWords = (name: string): string => `${writtenName(name)} means no value.`

/** Two items that a join would make one, with different values of one variable. */
export interface ValueConflict {
  variable: string
  a: { item: number; value: string }
  b: { item: number; value: string }
}

/** The variables on which items that `joins` would make one differ, the first two of each join that do. */
export function valueConflicts(columns: Columns, table: PartTable, joins: readonly { ids: readonly number[]; into: number }[]): ValueConflict[] {
  return joins.flatMap(({ ids, into }) =>
    columns.columns.flatMap((column): ValueConflict[] => {
      const filled = [into, ...ids].flatMap(item => {
        const level: Level | null = valueAt(column, table.partsOf(item))
        return level ? [{ item, level }] : []
      })
      const other = filled.find(f => f.level.id !== filled[0].level.id)
      if (!other) return []
      const side = (f: { item: number; level: Level }) => ({ item: f.item, value: f.level.name })
      return [{ variable: column.name, a: side(filled[0]), b: side(other) }]
    })
  )
}

/** "Group differs: P01_pre has A, P01_post has B. Clear one first.", and how many more differ. */
export function conflictWords(conflicts: readonly ValueConflict[], table: PartTable): string {
  const [first, ...more] = conflicts
  if (!first) return ''
  const has = ({ item, value }: ValueConflict['a']) => `${table.itemName[item]} has ${value}`
  const rest = more.length > 0 ? ` ${count(more.length)} more ${agree(more.length, 'differs', 'differ')}.` : ''
  return `${first.variable} differs: ${has(first.a)}, ${has(first.b)}. Clear one first.${rest}`
}
