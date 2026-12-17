import { NO_COLUMNS, valueAt, type Columns } from '$lib/data/variables/column'
import { editColumns, type ColumnEdit } from '$lib/data/variables/edit'
import type { PartTable } from '$lib/data/parts/table'

/** A `set` edit by participant name. */
export const setEdit = (table: PartTable, variable: string, values: Record<string, string>): ColumnEdit => ({
  kind: 'set',
  variable,
  values: Object.entries(values).map(([name, value]) => ({ item: table.itemNamed(name), value })),
})

/** Variables written as `{ Group: { P0: 'A' } }`, made by the app's own edit. */
export function variablesOf(table: PartTable, written: Record<string, Record<string, string>>): Columns {
  const edited = editColumns(NO_COLUMNS, Object.entries(written).map(([name, values]) => setEdit(table, name, values)), table, [])
  if (!edited.ok) throw new Error(edited.reason)
  return edited.columns
}

/** The variables back as they were written: each participant's value, those without one left out. */
export const valuesOf = (columns: Columns, table: PartTable): Record<string, Record<string, string>> =>
  Object.fromEntries(
    columns.columns.map(column => [
      column.name,
      Object.fromEntries(Array.from(table.order).flatMap(id => {
        const level = valueAt(column, table.partsOf(id))
        return level ? [[table.itemName[id], level.name]] : []
      })),
    ])
  )
