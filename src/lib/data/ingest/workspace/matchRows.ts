/**
 * Which participant or stimulus of one study a row of another file is, when
 * both were named by a person: a name in the file that was shown under two
 * names stands for two things (map.png, shown before and after), so its rows
 * stay apart. Names in the file are compared exactly, names shown by
 * `nameKey`.
 */
import { NONE, nameKey, type PartTable } from '$lib/data/parts/table'
import { renamePatch } from '$lib/data/parts/library'
import { andList } from '$lib/data/library/format'
import { countText } from '$lib/shared/format'
import { withFreeSuffix } from '$lib/shared/namePattern'

const shownName = (table: PartTable, row: number): string => table.itemName[table.partItem[row]]
const rowsOf = (table: PartTable): number[] => Array.from({ length: table.partIds }, (_, row) => row).filter(row => table.isPart(row))

/** Whether a person named the item: no row of it has that name in the file. Rows joined under one of their own names give none. */
function wasNamed(table: PartTable, item: number): boolean {
  const key = nameKey(table.itemName[item])
  return !table.partsOf(item).some(row => nameKey(table.partName[row]) === key)
}

/** Names, each once by its key, as first spelled. */
const distinct = (names: readonly string[]): string[] => [...new Map([...names].reverse().map(name => [nameKey(name), name])).values()].reverse()

/**
 * The names in the file that stand for more than one thing over `tables`:
 * given two or more names, or held by one file under two items. With each,
 * the names it was given. Read over all files before the first is joined, so
 * their order decides nothing.
 */
export function splitNames(tables: readonly PartTable[]): ReadonlyMap<string, readonly string[]> {
  const given = new Map<string, string[]>()
  const split = new Set<string>()
  for (const table of tables) {
    const itemOf = new Map<string, number>()
    for (const row of rowsOf(table)) {
      const name = table.partName[row]
      const item = table.partItem[row]
      const names = given.get(name) ?? []
      given.set(name, names)
      if (wasNamed(table, item)) names.push(table.itemName[item])
      if ((itemOf.get(name) ?? item) !== item) split.add(name)
      itemOf.set(name, item)
    }
  }
  const out = new Map<string, readonly string[]>()
  for (const [name, all] of given) {
    const names = distinct(all)
    if (names.length > 1 || split.has(name)) out.set(name, names)
  }
  return out
}

/** How many lines of one kind are said before the rest is counted. */
const SAID = 3

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']

/**
 * Each row of `incoming` as the base row it is, or {@link NONE} for a new one:
 *
 * 1. the base row of the same name in the file, shown under the same name;
 * 2. else, for a name that is not split, a base row of that name left over:
 *    the base's shown name stays, said where a name given is lost;
 * 3. else a new row, said for a split name the base also has. Its item is
 *    found by the shown name (`mergeParts`): a name given to match the other
 *    file's does match it, whichever file is the base, and that is said. Except for a split name nobody gave
 *    this one: where a person gave the base's item that name, this one takes
 *    a free name, in the `incoming` returned.
 */
export function matchRows(
  base: PartTable,
  incoming: PartTable,
  split: ReadonlyMap<string, readonly string[]>,
  words: { one: string; many: string },
  file: string
): { incoming: PartTable; partOf: Uint32Array; warnings: string[] } {
  const partOf = new Uint32Array(incoming.partIds).fill(NONE)
  const here = new Map<string, number[]>()
  for (const row of rowsOf(base)) here.set(base.partName[row], [...(here.get(base.partName[row]) ?? []), row])
  const paired = new Set<number>()
  const pair = (row: number, fits: (to: number) => boolean) => {
    const to = here.get(incoming.partName[row])?.find(r => !paired.has(r) && fits(r))
    if (to === undefined) return
    paired.add(to)
    partOf[row] = to
  }
  const rows = rowsOf(incoming)
  for (const row of rows) pair(row, to => nameKey(shownName(base, to)) === nameKey(shownName(incoming, row)))

  // One line for an item that gives up its name for one base item, whatever the number of its rows.
  const stays = new Map<string, string>()
  for (const row of rows) {
    if (partOf[row] !== NONE || split.has(incoming.partName[row])) continue
    pair(row, () => true)
    const to = partOf[row]
    const item = incoming.partItem[row]
    const key = `${item} ${base.partItem[to]}`
    if (to === NONE || !wasNamed(incoming, item) || stays.has(key)) continue
    stays.set(key, `${incoming.partName[row]} is named ${shownName(incoming, row)} in ${file}. It stays ${shownName(base, to)}.`)
  }

  const apart = new Map<string, number[]>()
  for (const row of rows) {
    const name = incoming.partName[row]
    if (partOf[row] === NONE && split.has(name)) apart.set(name, [...(apart.get(name) ?? []), row])
  }
  let named = incoming
  const freed = new Set<number>()
  for (const item of new Set([...apart.values()].flat().map(row => incoming.partItem[row]))) {
    const known = base.itemNamed(incoming.itemName[item])
    if (known === NONE || wasNamed(incoming, item) || !wasNamed(base, known)) continue
    if (incoming.partsOf(item).some(row => partOf[row] !== NONE && base.partItem[partOf[row]] === known)) continue
    const free = withFreeSuffix(incoming.itemName[item], name => base.itemNamed(name) !== NONE || named.itemNamed(name) !== NONE)
    named = named.apply(renamePatch(named, item, free))
    freed.add(item)
  }

  // Found by the shown name alone: what each is in its file.
  const met: string[] = []
  const inFile = (table: PartTable, item: number) => andList(distinct(table.partsOf(item).map(row => table.partName[row])))
  for (const item of new Set(rows.filter(row => partOf[row] === NONE).map(row => incoming.partItem[row]))) {
    const known = base.itemNamed(named.itemName[item])
    if (known === NONE || incoming.partsOf(item).some(row => partOf[row] !== NONE)) continue
    met.push(`${inFile(base, known)} here and ${inFile(incoming, item)} in ${file} are one ${words.one}: both are named ${base.itemName[known]}.`)
  }

  const kept: string[] = []
  for (const [name, own] of apart) {
    const given = split.get(name) ?? []
    const shownHere = distinct((here.get(name) ?? []).map(row => shownName(base, row)))
    const known = new Set(shownHere.map(nameKey))
    const there: string[] = []
    for (const row of own) {
      const item = incoming.partItem[row]
      if (wasNamed(incoming, item) || (given.length < 2 && !freed.has(item))) {
        if (!known.has(nameKey(shownName(incoming, row)))) there.push(shownName(incoming, row))
      } else if (shownHere.length > 0 || freed.has(item)) {
        kept.push(`${name} could be ${given.join(' or ')}: kept as its own ${words.one}, ${named.itemName[item]}.`)
      }
    }
    if (shownHere.length === 0 || there.length === 0) continue
    const names = distinct(there)
    const count = shownHere.length + names.length
    kept.push(`${name} is ${andList(shownHere)} here and ${andList(names)} in ${file}: kept as ${NUMBERS[count] ?? count} ${words.many}.`)
  }
  const some = (lines: readonly string[], rest: (n: number) => string) => (lines.length > SAID ? [...lines.slice(0, SAID), rest(lines.length - SAID)] : lines)
  const more = (n: number) => countText(n, `more ${words.one}`, `more ${words.many}`)
  return {
    incoming: named,
    partOf,
    warnings: [
      ...some(kept, n => `and ${more(n)} ${n === 1 ? 'is' : 'are'} kept apart.`),
      ...some([...stays.values()], n => `and ${more(n)} ${n === 1 ? 'keeps its name' : 'keep their names'} here.`),
      ...some(met, n => `and ${more(n)} ${n === 1 ? 'is' : 'are'} joined by the name shown.`),
    ],
  }
}
