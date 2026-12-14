import { NONE, PartTable, decodeParts, encodeParts, joinPatches, movePatch, nameKey, writtenName, type ItemRecord, type PartMove, type PartPatch } from './table'
import { field } from '$lib/data/fields'

/**
 * The named libraries on the part table (participants, stimuli, eye-movement
 * types, event channels): the item.put and part.put changes their commands
 * make, and their file form. Nothing here knows what a library holds.
 *
 * Item ids come in two ways:
 * - `lead`: an item's id is the id of its lowest part. The parts of these
 *   libraries are imported rows (a participant, a stimulus, an eye-movement
 *   type as the file named it), never added or removed, and part ids are the
 *   rows' ids; so an id held outside the library (a plot's stimulus, a
 *   selection, a medium) is a row, and the row's item is `partItem[row]`.
 *   A file needs no ids: they come back from the parts.
 * - `free`: allocated by the table (event channels, whose parts come and go).
 */
export type ItemIds = 'lead' | 'free'

/** The one part kind of a library whose parts are imported rows. */
export const PART_ROW = 0

const recordOf = (table: PartTable, id: number): ItemRecord => ({ name: table.itemName[id] ?? '', color: table.itemColor[id] ?? '' })

/** item.put: the item's name. */
export const renamePatch = (table: PartTable, item: number, name: string): PartPatch => ({ items: [{ id: item, rec: { ...recordOf(table, item), name: writtenName(name) } }] })

/** item.put: the item's colour. */
export const colourPatch = (table: PartTable, item: number, color: string): PartPatch => ({ items: [{ id: item, rec: { ...recordOf(table, item), color } }] })

/** item.put: the items in a new order (every live item once). */
export const orderPatch = (order: readonly number[]): PartPatch => ({ order: Uint32Array.from(order) })

/** An item.put, then the part.put of `moves` on the table it makes: one patch. */
function itemsThenMoves(table: PartTable, items: PartPatch, moves: (next: PartTable) => readonly PartMove[]): PartPatch {
  const next = table.apply(items)
  return joinPatches(items, movePatch(next, moves(next)))
}

const lowest = (parts: Iterable<number>): number => {
  let min = NONE
  for (const p of parts) if (p < min) min = p
  return min
}

/**
 * Join: every part of `ids` counts for `into` study-wide, and their items
 * go; `into` keeps its place, name and colour. With lead ids the joined
 * item takes the lowest part's id, so its record moves there when a joined
 * item had a lower part.
 */
export function joinPatch(table: PartTable, joined: readonly number[], into: number, ids: ItemIds): PartPatch {
  const leaving = new Set(joined.filter(id => id !== into))
  const moved = [...leaving].flatMap(id => table.partsOf(id))
  const target = ids === 'lead' ? lowest([...table.partsOf(into), ...moved]) : into
  const removed = [...leaving, into].filter(id => id !== target)
  const order = Array.from(table.order).flatMap(id => (id === into ? [target] : leaving.has(id) ? [] : [id]))
  const items: PartPatch = {
    items: [...removed.map(id => ({ id, rec: null })), ...(target !== into ? [{ id: target, rec: recordOf(table, into) }] : [])],
    order: Uint32Array.from(order),
  }
  const moving = target !== into ? [...table.partsOf(into), ...moved] : moved
  return itemsThenMoves(table, items, () => moving.map(part => ({ part, scope: null, item: target })))
}

/**
 * Make it its own: `part` leaves its item for a new item named `name`, in
 * the item's colour, right after it; the item keeps its name. With lead ids
 * the new item's id is the part's, and when the part was the item's lowest
 * the item takes its next lowest part's id.
 */
export function ownPatch(table: PartTable, part: number, name: string, ids: ItemIds): PartPatch {
  const item = table.partItem[part]
  const rest = table.partsOf(item).filter(p => p !== part)
  const gone = table.goneItemNamed(name)
  const fresh = ids === 'lead' ? part : gone !== NONE ? gone : table.itemIds
  const keep = ids === 'lead' && fresh === item ? lowest(rest) : item
  const records = [
    ...(keep !== item ? [{ id: keep, rec: recordOf(table, item) }] : []),
    { id: fresh, rec: { name: writtenName(name), color: table.itemColor[item] ?? '' } },
  ]
  const order = Array.from(table.order).flatMap(id => (id === item ? [keep, fresh] : [id]))
  const moves = keep !== item ? rest.map(p => ({ part: p, scope: null, item: keep })) : [{ part, scope: null, item: fresh }]
  return itemsThenMoves(table, { items: records, order: Uint32Array.from(order) }, () => moves)
}

/**
 * A library whose parts are rows, one item per distinct name: row `i` is
 * part `i`, named `names[i]`; rows sharing a name (one `nameKey`) are one
 * item, the first leading and naming it. What an import builds.
 */
export function rowLibrary(names: readonly string[], colors: readonly string[] | null = null): PartTable {
  const itemName: string[] = []
  const itemColor: string[] = []
  const order: number[] = []
  const lead = new Map<string, number>()
  const partItem = new Uint32Array(names.length)
  names.forEach((name, row) => {
    const key = nameKey(name)
    itemName.push(writtenName(name))
    itemColor.push(colors?.[row] ?? '')
    const first = lead.get(key)
    if (first === undefined) {
      lead.set(key, row)
      order.push(row)
      partItem[row] = row
    } else partItem[row] = first
  })
  return new PartTable({
    itemName,
    itemColor,
    order: Uint32Array.from(order),
    partKind: new Uint8Array(names.length).fill(PART_ROW),
    partName: names.map(writtenName),
    partItem,
    except: new Uint32Array(0),
  })
}

/** The patch that appends rows to a lead-id library, each its own item named like it (or joined to the item of that name). */
export function rowsPatch(table: PartTable, names: readonly string[], colors: readonly string[] | null = null): PartPatch {
  const items: { id: number; rec: ItemRecord }[] = []
  const parts: { id: number; rec: { kind: number; name: string; item: number } }[] = []
  const order = Array.from(table.order)
  const added = new Map<string, number>()
  names.forEach((raw, i) => {
    const name = writtenName(raw)
    const row = table.partIds + i
    const known = table.itemNamed(name)
    const item = known !== NONE ? known : (added.get(nameKey(name)) ?? row)
    if (item === row) {
      added.set(nameKey(name), row)
      items.push({ id: row, rec: { name, color: colors?.[i] ?? '' } })
      order.push(row)
    }
    parts.push({ id: row, rec: { kind: PART_ROW, name, item } })
  })
  return { items, order: Uint32Array.from(order), parts }
}

/**
 * The table with every item's id its lowest part's: what a lead-id library
 * reads from a file, whose item ids are positions. Throws on an item with
 * no part (a row library has none).
 */
export function relead(table: PartTable): PartTable {
  const size = table.partIds
  const to = new Uint32Array(table.itemIds).fill(NONE)
  const { start, parts } = table.members
  for (const id of table.order) {
    if (start[id + 1] <= start[id]) throw new Error(`${table.itemName[id]} has no row`)
    to[id] = parts[start[id]]
  }
  const itemName = new Array<string>(size).fill('')
  const itemColor = new Array<string>(size).fill('')
  for (const id of table.order) {
    itemName[to[id]] = table.itemName[id]
    itemColor[to[id]] = table.itemColor[id]
  }
  return new PartTable({
    itemName,
    itemColor,
    order: Uint32Array.from(table.order, id => to[id]),
    partKind: table.partKind,
    partName: table.partName,
    partItem: Uint32Array.from(table.partItem, item => (item === NONE ? NONE : to[item])),
    except: new Uint32Array(0),
  })
}

// ── Files: items by position, parts as [item position, name] ────────────────

/**
 * A library as a file holds it. `items` in order: a name, or `[name,
 * colour]` in a library with colours. `parts`, one list per kind in the
 * library's order: the item's position when the part is named like its
 * item, else `[item position or -1, name]`. Each string is written once.
 */
export interface LibraryFile {
  items: (string | [string, string])[]
  parts: (number | [number, string])[][]
}

/** The table as a file; `partAt` maps a live part id to its position over the kinds in turn. */
export function writeLibrary(table: PartTable, kinds: readonly number[], coloured: boolean): { file: LibraryFile; partAt: Int32Array } {
  const { file, partAt } = encodeParts(table, kinds)
  const items = file.items.map((item): string | [string, string] => (coloured ? [item.name, item.color] : item.name))
  return { file: { items, parts: file.parts }, partAt }
}

const isItem = (value: unknown, coloured: boolean): value is string | [string, string] =>
  coloured ? Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'string' : typeof value === 'string'
const isPart = (value: unknown): value is number | [number, string] =>
  typeof value === 'number' || (Array.isArray(value) && value.length === 2 && typeof value[0] === 'number' && typeof value[1] === 'string')

/** Whether a value has a library file's shape (as opposed to an older row table). */
export const isLibraryFile = (value: unknown): boolean =>
  Array.isArray(field(value, 'items')) && Array.isArray(field(value, 'parts'))

/** The table from its file form; throws `Invalid workspace file: <what> ...` on a damaged one. */
export function readLibrary(value: unknown, kinds: readonly number[], coloured: boolean, ids: ItemIds, what: string): PartTable {
  const refuse = (why: string): never => {
    throw new Error(`Invalid workspace file: ${what} ${why}`)
  }
  if (!isLibraryFile(value)) refuse('is not a list of items and the names they are made from')
  const items: unknown = Reflect.get(Object(value), 'items')
  const lists: unknown = Reflect.get(Object(value), 'parts')
  if (!Array.isArray(items) || !items.every(item => isItem(item, coloured))) refuse(coloured ? 'has an item without a name and a colour' : 'has an item without a name')
  if (!Array.isArray(lists) || lists.length > kinds.length || !lists.every(list => Array.isArray(list) && list.every(isPart))) refuse('has a name that belongs to no item')
  let table: PartTable
  try {
    table = decodeParts(
      {
        items: (items as (string | [string, string])[]).map(item => (typeof item === 'string' ? { name: item, color: '' } : { name: item[0], color: item[1] })),
        parts: lists as (number | [number, string])[][],
        except: [],
      },
      kinds,
      0
    )
    return ids === 'lead' ? relead(table) : table
  } catch (error) {
    return refuse(error instanceof Error ? error.message : String(error))
  }
}
