import { applyPattern, namePattern, newNamePattern } from '$lib/data/library/format'
import { REFUSE, takenWords } from '$lib/data/library/words'
import { NONE, joinPatches, nameKey, writtenName, type PartPatch, type PartTable } from '$lib/data/parts/table'
import { joinPatch, orderPatch, ownPatch, renamePatch, type ItemIds } from '$lib/data/parts/library'
import type { SelectionEdit } from '$lib/data/library/selectionEdit'

/**
 * The named libraries built from the kit on the part table (participants,
 * stimuli, event channels, eye-movement types): an item is what the list
 * shows, its parts are the imported names it is made from. Membership is
 * stored on the parts; joining, making a part its own and renaming are
 * item.put and part.put changes of the library's table (`$lib/data/parts`).
 */

/** One part, as the file names it. */
export interface NamedPart {
  id: number
  /** The name in the imported file; it never changes. */
  originalName: string
}

/** One row of a list: an item, made from one part or joined from several, and the colour it is drawn in (null in a library without colours). */
export interface NamedItem {
  id: number
  name: string
  color: string | null
  parts: readonly NamedPart[]
}

/** The items of a table in its order, each with its parts; `coloured`: each with its colour. */
export function namedItemsOf(table: PartTable, coloured: boolean): NamedItem[] {
  return Array.from(table.order, id => ({
    id,
    name: table.itemName[id] ?? '',
    color: coloured ? table.itemColor[id] || '#888888' : null,
    parts: table.partsOf(id).map(p => ({ id: p, originalName: table.partName[p] ?? '' })),
  }))
}

/** The changes every such library makes, each one undo step. */
export type NamedCommand =
  | { kind: 'rename'; id: number; to: string }
  /** Every item of `ids` joins `into`, which keeps its place, name (and colour). One step however many join. */
  | { kind: 'join'; ids: readonly number[]; into: number; keep?: false }
  /** They stay items too and `into` counts them all; `into` may then be a new name. */
  | { kind: 'join'; ids: readonly number[]; into: number | string; keep: true }
  /** The part leaves the item it was joined into and takes its imported name back (or the next free one). */
  | { kind: 'own'; part: number }
  /** Every item's id in the new plot order (a row dragged or a sort). */
  | { kind: 'reorder'; ids: readonly number[] }
  /** Rename or join by name: `find` with `*` for any text, the same rule as the AOI library. */
  | { kind: 'rename-names'; find: string; to: string }
  /** One saved selection made, renamed, given new members or deleted; the others keep what they store. Named for Undo ("New selection"). */
  | { kind: 'selection'; edit: SelectionEdit; undoLabel: string }

/** The nouns of one library ("channel", "channels"). */
export interface NamedWords {
  one: string
  many: string
}

/** The undo label of a shared command, given the library's noun ("Own type"). */
export function namedLabel(command: NamedCommand, one: string): string {
  switch (command.kind) {
    case 'rename':
      return 'Rename'
    case 'join':
      return 'Join'
    case 'own':
      return `Own ${one}`
    case 'reorder':
      return 'Change order'
    case 'rename-names':
      return 'Rename or join'
    case 'selection':
      return command.undoLabel
  }
}

/** `base` if `taken` does not hold it, else the first free "base 2", "base 3", ... */
export function freeName(base: string, taken: (name: string) => boolean): string {
  if (!taken(base)) return base
  let n = 2
  while (taken(`${base} ${n}`)) n++
  return `${base} ${n}`
}

/**
 * What Rename or join by name does to every row: `moves` is each row whose
 * name changes and its new name. `renamed` take a name no row has after the
 * change; `joined` lists, per row that keeps a name, the rows that become
 * part of it (a row that keeps its name keeps it; else the first in list
 * order renamed to it). `unchanged` are the names the pattern matches that
 * keep their name, with why. New names are written as `writtenName` writes
 * them; names are one name by `nameKey`, so a case-only change is a rename.
 * `problem` says why nothing changes when Change to refers to a gap that
 * Names like lacks.
 */
export interface PatternRenames<R> {
  problem: string | null
  moves: { row: R; to: string }[]
  renamed: { from: string; to: string }[]
  joined: { into: string; from: string[] }[]
  unchanged: { name: string; reason: string }[]
}

export function renameByPattern<R extends { name: string }>(rows: readonly R[], find: string, to: string): PatternRenames<R> {
  const out: PatternRenames<R> = { problem: null, moves: [], renamed: [], joined: [], unchanged: [] }
  const pattern = namePattern(find)
  if (!pattern) return out
  out.problem = newNamePattern(to, pattern.gaps.length).problem
  if (out.problem !== null) return out
  const newName = new Map<R, string>()
  for (const row of rows) {
    const applied = applyPattern(row.name, find, to)
    if (applied === null) continue
    const next = writtenName(applied)
    if (next === '') out.unchanged.push({ name: row.name, reason: 'it would have no name' })
    else if (next === row.name) out.unchanged.push({ name: row.name, reason: 'its name stays the same' })
    else newName.set(row, next)
  }
  // The row that keeps each name after the change: a row that has it now
  // and keeps it, else the first renamed to it in list order.
  const keeper = new Map<string, R>()
  for (const row of rows) if (!newName.has(row)) keeper.set(nameKey(row.name), row)
  for (const [row, next] of newName) if (!keeper.has(nameKey(next))) keeper.set(nameKey(next), row)
  const groups = new Map<string, { into: string; from: string[] }>()
  for (const row of rows) {
    const next = newName.get(row)
    if (next === undefined) continue
    out.moves.push({ row, to: next })
    const kept = keeper.get(nameKey(next))
    if (kept === row || kept === undefined) out.renamed.push({ from: row.name, to: next })
    else {
      const group = groups.get(nameKey(next)) ?? { into: newName.get(kept) ?? kept.name, from: [] }
      group.from.push(row.name)
      groups.set(nameKey(next), group)
    }
  }
  out.joined = [...groups.values()]
  return out
}

/** The ids in `ids` checked against `items`: every item once, or null. */
export function orderOf<I extends { id: number }>(items: readonly I[], ids: readonly number[]): I[] | null {
  const byId = new Map(items.map(i => [i.id, i]))
  const ordered = ids.flatMap(id => {
    const item = byId.get(id)
    return item ? [item] : []
  })
  if (ordered.length !== items.length || new Set(ids).size !== items.length) return null
  return ordered
}

/**
 * A shared command planned on a table: the patch it makes, the names it
 * changes (the old name's `nameKey` to the new name, for what follows names:
 * selections, plot settings),
 * the items it joins (each joined item's id to the item it joins), and the
 * item it lands on.
 */
export type NamedPlan =
  | { ok: false; reason: string }
  | { ok: true; patch: PartPatch; renamed: ReadonlyMap<string, string>; joins: readonly { ids: readonly number[]; into: number }[]; focus: number | null }

/**
 * Plans rename, join, own, reorder and rename-names the same way in every
 * named library, as a patch of its table. `locked` says why an item keeps
 * its name and parts (Fixation), or null.
 */
export function planNamed(
  command: Exclude<NamedCommand, { kind: 'selection' }>,
  table: PartTable,
  ids: ItemIds,
  locked: (item: number) => string | null,
  one: string
): NamedPlan {
  const refuse = (reason: string): NamedPlan => ({ ok: false, reason })
  const done = (patch: PartPatch, focus: number | null, renamed: ReadonlyMap<string, string> = new Map(), joins: { ids: number[]; into: number }[] = []): NamedPlan => ({ ok: true, patch, renamed, joins, focus })
  const name = (id: number) => table.itemName[id] ?? ''
  switch (command.kind) {
    case 'rename': {
      const to = writtenName(command.to)
      if (!table.isItem(command.id)) return refuse(REFUSE.notApplied)
      const reason = locked(command.id)
      if (reason !== null) return refuse(reason)
      if (to === '') return refuse(REFUSE.noName)
      if (to === name(command.id)) return refuse(REFUSE.sameName(to))
      const owner = table.itemNamed(to)
      if (owner !== NONE && owner !== command.id) return refuse(locked(owner) ?? takenWords(to))
      return done(renamePatch(table, command.id, to), command.id, new Map([[nameKey(name(command.id)), to]]))
    }
    case 'join': {
      // Only libraries whose data keeps parts (`keepsParts`) offer keeping them.
      if (command.keep) return refuse(REFUSE.notApplied)
      const into = command.into
      if (!table.isItem(into)) return refuse(REFUSE.notApplied)
      const others = [...new Set(command.ids.filter(id => id !== into))]
      if (others.length === 0) return refuse(REFUSE.joinItself(name(into)))
      if (!others.every(id => table.isItem(id))) return refuse(REFUSE.notApplied)
      for (const id of [...others, into]) {
        const reason = locked(id)
        if (reason !== null) return refuse(reason)
      }
      const patch = joinPatch(table, others, into, ids)
      const landed = table.apply(patch).partItem[table.partsOf(into)[0] ?? 0] ?? into
      return done(patch, landed, new Map(others.map(id => [nameKey(name(id)), name(into)])), [{ ids: others, into }])
    }
    case 'own': {
      if (!table.isPart(command.part)) return refuse(REFUSE.notApplied)
      const item = table.partItem[command.part]
      if (!table.isItem(item) || table.partsOf(item).length < 2) return refuse(REFUSE.notApplied)
      const newName = freeName(writtenName(table.partName[command.part] ?? ''), n => table.itemNamed(n) !== NONE)
      const patch = ownPatch(table, command.part, newName, ids)
      return done(patch, table.apply(patch).partItem[command.part] ?? null)
    }
    case 'reorder': {
      const now = Array.from(table.order)
      if (command.ids.length !== now.length || new Set(command.ids).size !== now.length || !command.ids.every(id => table.isItem(id))) return refuse(REFUSE.notApplied)
      if (command.ids.every((id, i) => id === now[i])) return refuse(REFUSE.sameOrder)
      return done(orderPatch(command.ids), null)
    }
    case 'rename-names': {
      const rows = Array.from(table.order, id => ({ id, name: name(id) }))
      const result = renameByPattern(
        rows.filter(r => locked(r.id) === null),
        command.find,
        command.to
      )
      if (result.moves.length === 0) return refuse(result.problem ?? `No ${one} matches.`)
      const target = new Map(result.moves.map(m => [m.row.id, m.to] as const))
      for (const { to } of result.moves) {
        const owner = table.itemNamed(to)
        if (owner !== NONE && !target.has(owner) && locked(owner) !== null) return refuse(locked(owner) ?? REFUSE.notApplied)
      }
      // The item keeping each new name: one that has it and keeps it, else the first renamed to it.
      const keeper = new Map<string, number>()
      for (const r of rows) if (!target.has(r.id)) keeper.set(nameKey(r.name), r.id)
      for (const { row, to } of result.moves) if (!keeper.has(nameKey(to))) keeper.set(nameKey(to), row.id)
      let next = table
      let patch: PartPatch = {}
      const step = (p: PartPatch) => {
        patch = joinPatches(patch, p)
        next = next.apply(p)
      }
      for (const { row, to } of result.moves) if (keeper.get(nameKey(to)) === row.id) step(renamePatch(next, row.id, to))
      const joins: { ids: number[]; into: number }[] = []
      for (const [key, into] of keeper) {
        const joining = result.moves.filter(m => nameKey(m.to) === key && m.row.id !== into).map(m => m.row.id)
        if (joining.length === 0) continue
        // A lead id can move in a join: the keeper is found again by one of its parts.
        const anchor = table.partsOf(into)[0]
        const at = anchor === undefined ? into : next.partItem[anchor]
        step(joinPatch(next, joining, at, ids))
        joins.push({ ids: joining, into })
      }
      return done(patch, null, new Map(result.moves.map(m => [nameKey(m.row.name), m.to])), joins)
    }
  }
}
