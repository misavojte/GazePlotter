import { REFUSE, takenWords } from '$lib/data/library/words'
import { NONE, nameKey, writtenName, type PartTable } from '$lib/data/parts/table'
import type { StoredSelection } from '$lib/data/types'

/**
 * One change to a library's saved selections, made on the selection being
 * edited only. The kit names rows (item ids); each library stores members
 * its own way (part ids, channel names, AOI names). Every other selection
 * keeps what it stores, including members the data lacks now, so a name
 * that comes back (an undo, a reload) is in its selections again. Changing
 * members names the rows it holds and, by name, the stored members not in
 * the study it keeps (`absent`): the members list showed them, ticked.
 */
export type SelectionEdit =
  | { kind: 'create'; id: number; name: string; rows: readonly number[] }
  | { kind: 'rename'; id: number; name: string }
  | { kind: 'members'; id: number; rows: readonly number[]; absent: readonly string[] }
  | { kind: 'delete'; id: number }

export type EditedSelections<M> = { ok: true; list: StoredSelection<M>[] } | { ok: false; reason: string }

/**
 * A stored member's name when the study lacks it; null when it is in the
 * study. A member that names nothing is null too, so a members change lets
 * it go.
 */
export type AbsentName<M> = (member: M) => string | null

/** For a library that stores names: a stored name no item has now, as written; null when one has it. */
export function absentByName(items: readonly { name: string }[]): AbsentName<string> {
  const live = new Set(items.map(i => nameKey(i.name)))
  return name => (live.has(nameKey(name)) || writtenName(name) === '' ? null : writtenName(name))
}

/** How a library stores selection members `M`: the members of picked items, the items members hold, and the stored members the study lacks. */
export interface SelectionMembers<M> {
  of: (items: readonly number[]) => M[]
  /** The items `members` hold, in the table's order. */
  held: (members: readonly M[]) => number[]
  absent: AbsentName<M>
}

/**
 * A row library (participants, stimuli, eye-movement types): a selection
 * holds every row of each item picked, and an item is in it when any of
 * its rows is. A stored row the study lacks is named by the name its part
 * last had; it is in the study when a live item has that name.
 */
export function rowMembers(table: PartTable): SelectionMembers<number> {
  const of = (items: readonly number[]) => items.flatMap(id => table.partsOf(id)).sort((a, b) => a - b)
  const live = new Set(of(Array.from(table.order)))
  return {
    of,
    held: rows => {
      const held = new Set(rows.map(row => (row < table.partIds ? table.partItem[row] : row)))
      return Array.from(table.order).filter(id => held.has(id))
    },
    absent: row => {
      if (live.has(row)) return null
      const name = writtenName(table.partName[row] ?? '')
      return name === '' || table.itemNamed(name) !== NONE ? null : name
    },
  }
}

/** A library that stores names (event channels): a selection holds its items' names, each once, sorted. */
export function nameMembers(table: PartTable): SelectionMembers<string> {
  const items = Array.from(table.order, id => ({ id, name: table.itemName[id] ?? '' }))
  return {
    of: ids => [...new Set(ids.map(id => table.itemName[id] ?? ''))].filter(n => n !== '').sort(),
    held: names => {
      const keys = new Set(names.map(nameKey))
      return items.filter(i => keys.has(nameKey(i.name))).map(i => i.id)
    },
    absent: absentByName(items),
  }
}

/** The names of `members` not in the study, once per name (`nameKey`), in stored order. */
export function absentNames<M>(members: readonly M[], absentName: AbsentName<M>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const m of members) {
    const name = absentName(m)
    if (name === null || seen.has(nameKey(name))) continue
    seen.add(nameKey(name))
    out.push(name)
  }
  return out
}

/**
 * The stored selections after `edit`. `members` turns the rows the kit
 * picked into stored members. Changing members keeps the members not in
 * the study whose names the edit still holds (`edit.absent`); unticked ones
 * go. `taken`: names a selection may not be given, beside the others'.
 */
export function editSelections<M>(
  stored: readonly StoredSelection<M>[],
  edit: SelectionEdit,
  members: (rows: readonly number[]) => M[],
  absentName: AbsentName<M>,
  taken: readonly string[] = []
): EditedSelections<M> {
  const at = stored.findIndex(s => s.id === edit.id)
  if (edit.kind === 'create' ? at !== -1 : at === -1) return { ok: false, reason: REFUSE.notApplied }
  if (edit.kind === 'create' || edit.kind === 'rename') {
    const name = writtenName(edit.name)
    if (name === '') return { ok: false, reason: REFUSE.noName }
    const key = nameKey(name)
    if (stored.some(s => s.id !== edit.id && nameKey(s.name) === key) || taken.some(t => nameKey(t) === key)) return { ok: false, reason: takenWords(name) }
    if (edit.kind === 'create') return { ok: true, list: [...stored, { id: edit.id, name, members: members(edit.rows) }] }
    return { ok: true, list: stored.map(s => (s.id === edit.id ? { ...s, name } : s)) }
  }
  if (edit.kind === 'delete') return { ok: true, list: stored.filter(s => s.id !== edit.id) }
  const keep = new Set(edit.absent.map(nameKey))
  const kept = stored[at].members.filter(m => {
    const name = absentName(m)
    return name !== null && keep.has(nameKey(name))
  })
  return { ok: true, list: stored.map(s => (s.id === edit.id ? { ...s, members: [...members(edit.rows), ...kept] } : s)) }
}
