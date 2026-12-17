/**
 * The part table: the one data model of every named library (AOIs now,
 * participants, stimuli, event channels and eye-movement types later). An
 * item is what the user names and sees in a list; a part is one named source
 * of an item's data, of one kind. Membership lives only on the part: each
 * part belongs to one item or to none, study-wide, with sparse exceptions per
 * scope (for AOIs a scope is a stimulus).
 *
 * In memory every item and part has a Uint32 id, allocated per session and
 * never reused, never saved: a removed item or part keeps its id as a gap, so
 * an undo restores it exactly. Names are the only identity written to files.
 * The table is an immutable value: `apply` returns a new table and leaves its
 * input as it was, so a preview and the live table never share a write.
 *
 * Nothing here knows what an item means: a library adds its own columns by
 * item id beside the table (an AOI's counting source, the AOIs it keeps).
 */

/** No item: a part that counts for none, or an id that is not there. */
export const NONE = 0xffffffff

/** The kind code of a removed part. Libraries choose their own codes below it. */
export const GONE = 255

/** A name as it is written and shown: Unicode NFC and trimmed, case and inner spaces kept. */
export const writtenName = (name: string): string => name.normalize('NFC').trim()

/**
 * The one name rule of every library, the kit's name field and saved
 * selections: two names are one name when their keys are equal. The key is
 * the written name case-folded (locale-free lower case), so "P01", "p01 "
 * and an NFD "p01" are one name, and a case-only rename renames the same item.
 */
export const nameKey = (name: string): string => writtenName(name).toLowerCase()

export interface ItemRecord {
  name: string
  color: string
}

export interface PartRecord {
  /** The library's kind code, below {@link GONE}. */
  kind: number
  name: string
  /** The item it counts for, study-wide; {@link NONE} for none. */
  item: number
}

/**
 * A change to a table, by id: each listed record replaces what is there (null
 * removes it), `order` replaces the item order, each exception is set (an
 * item or NONE) or cleared (null). The inverse of a patch is a patch.
 */
export interface PartPatch {
  items?: readonly { id: number; rec: ItemRecord | null }[]
  order?: Uint32Array
  parts?: readonly { id: number; rec: PartRecord | null }[]
  except?: readonly { scope: number; part: number; item: number | null }[]
}

/** One move of the part.put primitive: `scope` null moves the part study-wide and clears its exceptions. */
export interface PartMove {
  part: number
  scope: number | null
  item: number
}

const EMPTY_U32 = new Uint32Array(0)

export class PartTable {
  /** Item columns by id; a removed item keeps its name as a tombstone and is out of `order`. */
  readonly itemName: readonly string[]
  readonly itemColor: readonly string[]
  /** Live item ids in the library's order. */
  readonly order: Uint32Array
  /** Per item id, its position in `order`, -1 when removed. */
  readonly slotOf: Int32Array
  /** Part columns by id. */
  readonly partKind: Uint8Array
  readonly partName: readonly string[]
  readonly partItem: Uint32Array
  /** Exceptions as (scope, part, item) triples, sorted by scope then part. */
  readonly except: Uint32Array
  #byName: Map<string, number> | null = null
  #byPart: Map<string, number> | null = null
  #members: { start: Uint32Array; parts: Uint32Array } | null = null

  constructor(fields: {
    itemName: readonly string[]
    itemColor: readonly string[]
    order: Uint32Array
    partKind: Uint8Array
    partName: readonly string[]
    partItem: Uint32Array
    except: Uint32Array
  }) {
    this.itemName = fields.itemName
    this.itemColor = fields.itemColor
    this.order = fields.order
    this.partKind = fields.partKind
    this.partName = fields.partName
    this.partItem = fields.partItem
    this.except = fields.except
    const slotOf = new Int32Array(fields.itemName.length).fill(-1)
    for (let i = 0; i < fields.order.length; i++) slotOf[fields.order[i]] = i
    this.slotOf = slotOf
  }

  static empty(): PartTable {
    return new PartTable({ itemName: [], itemColor: [], order: EMPTY_U32, partKind: new Uint8Array(0), partName: [], partItem: EMPTY_U32, except: EMPTY_U32 })
  }

  /** Ids allocated so far: the next new item takes this id. */
  get itemIds(): number {
    return this.itemName.length
  }

  get partIds(): number {
    return this.partName.length
  }

  isItem(id: number): boolean {
    return id < this.slotOf.length && this.slotOf[id] >= 0
  }

  isPart(id: number): boolean {
    return id < this.partKind.length && this.partKind[id] !== GONE
  }

  /** The live item named `name` (by its key), or NONE. */
  itemNamed(name: string): number {
    if (!this.#byName) {
      const map = new Map<string, number>()
      for (let i = 0; i < this.order.length; i++) map.set(nameKey(this.itemName[this.order[i]]), this.order[i])
      this.#byName = map
    }
    return this.#byName.get(nameKey(name)) ?? NONE
  }

  /** The first live part of `kind` named `name` exactly, or NONE. */
  partNamed(kind: number, name: string): number {
    if (!this.#byPart) {
      const map = new Map<string, number>()
      for (let p = 0; p < this.partKind.length; p++) {
        if (this.partKind[p] === GONE) continue
        const key = `${this.partKind[p]}\u0000${this.partName[p]}`
        if (!map.has(key)) map.set(key, p)
      }
      this.#byPart = map
    }
    return this.#byPart.get(`${kind}\u0000${name}`) ?? NONE
  }

  /**
   * The removed item last named `name`, or NONE: making an item of that name
   * again brings this id back, so an undone creation redone has the id it had.
   */
  goneItemNamed(name: string): number {
    const key = nameKey(name)
    for (let id = this.itemName.length - 1; id >= 0; id--) if (!this.isItem(id) && nameKey(this.itemName[id]) === key) return id
    return NONE
  }

  /** The removed part last named `name` exactly, or NONE (see `goneItemNamed`). */
  gonePartNamed(name: string): number {
    for (let p = this.partName.length - 1; p >= 0; p--) if (this.partKind[p] === GONE && this.partName[p] === name) return p
    return NONE
  }

  itemRecord(id: number): ItemRecord | null {
    return this.isItem(id) ? { name: this.itemName[id], color: this.itemColor[id] } : null
  }

  partRecord(id: number): PartRecord | null {
    return this.isPart(id) ? { kind: this.partKind[id], name: this.partName[id], item: this.partItem[id] } : null
  }

  /** The first triple index at or after (scope, part). */
  #lowerBound(scope: number, part: number): number {
    const t = this.except
    let lo = 0
    let hi = t.length / 3
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      const s = t[mid * 3]
      if (s < scope || (s === scope && t[mid * 3 + 1] < part)) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  /** The exception of `part` on `scope`: an item, NONE, or undefined when it has none there. */
  exceptionOf(scope: number, part: number): number | undefined {
    const at = this.#lowerBound(scope, part)
    const t = this.except
    return at * 3 < t.length && t[at * 3] === scope && t[at * 3 + 1] === part ? t[at * 3 + 2] : undefined
  }

  /** The item `part` counts for on `scope`: its exception there, else its study-wide item. */
  itemOf(scope: number, part: number): number {
    return this.exceptionOf(scope, part) ?? this.partItem[part]
  }

  /** The triple range [from, to) of the exceptions on `scope`. */
  exceptionsOn(scope: number): [number, number] {
    return [this.#lowerBound(scope, 0), this.#lowerBound(scope + 1, 0)]
  }

  /** Every exception of `part`, as (scope, item) pairs. */
  exceptionsOf(part: number): { scope: number; item: number }[] {
    const out: { scope: number; item: number }[] = []
    const t = this.except
    for (let i = 0; i < t.length; i += 3) if (t[i + 1] === part) out.push({ scope: t[i], item: t[i + 2] })
    return out
  }

  /** Live parts that count for `item` study-wide, ascending by id; {@link NONE} gives those counting for no item. */
  partsOf(item: number): number[] {
    if (item === NONE) {
      const out: number[] = []
      for (let p = 0; p < this.partKind.length; p++) if (this.partKind[p] !== GONE && this.partItem[p] === NONE) out.push(p)
      return out
    }
    const { start, parts } = this.members
    return item + 1 < start.length ? Array.from(parts.subarray(start[item], start[item + 1])) : []
  }

  /**
   * Item to parts, CSR by item id: the live parts counting for item `i`
   * study-wide are `parts[start[i] .. start[i + 1])`, ascending. Built once
   * per table; a reader gathers an item's parts (or a data axis's rows) here.
   */
  get members(): { start: Uint32Array; parts: Uint32Array } {
    if (!this.#members) {
      const size = this.itemName.length
      const start = new Uint32Array(size + 1)
      for (let p = 0; p < this.partKind.length; p++) {
        const item = this.partItem[p]
        if (this.partKind[p] !== GONE && item < size) start[item + 1]++
      }
      for (let i = 0; i < size; i++) start[i + 1] += start[i]
      const parts = new Uint32Array(start[size])
      const at = start.slice(0, size)
      for (let p = 0; p < this.partKind.length; p++) {
        const item = this.partItem[p]
        if (this.partKind[p] !== GONE && item < size) parts[at[item]++] = p
      }
      this.#members = { start, parts }
    }
    return this.#members
  }

  /** The table with `patch` made. */
  apply(patch: PartPatch): PartTable {
    let { itemName, itemColor, order, partKind, partName, partItem, except } = this
    if (patch.items && patch.items.length > 0) {
      const size = Math.max(itemName.length, ...patch.items.map(c => c.id + 1))
      const names = [...itemName]
      const colors = [...itemColor]
      while (names.length < size) {
        names.push('')
        colors.push('')
      }
      // A removed item keeps its name and colour as a tombstone, so making it again brings back its id.
      for (const { id, rec } of patch.items) {
        if (!rec) continue
        names[id] = rec.name
        colors[id] = rec.color
      }
      itemName = names
      itemColor = colors
    }
    if (patch.order) order = patch.order.slice()
    if (patch.parts && patch.parts.length > 0) {
      const size = Math.max(partName.length, ...patch.parts.map(c => c.id + 1))
      const kinds = new Uint8Array(size).fill(GONE)
      kinds.set(partKind)
      const items = new Uint32Array(size).fill(NONE)
      items.set(partItem)
      const names = [...partName]
      while (names.length < size) names.push('')
      for (const { id, rec } of patch.parts) {
        kinds[id] = rec ? rec.kind : GONE
        if (rec) names[id] = rec.name
        items[id] = rec ? rec.item : NONE
      }
      partKind = kinds
      partName = names
      partItem = items
    }
    if (patch.except && patch.except.length > 0) except = setExceptions(except, patch.except)
    return new PartTable({ itemName, itemColor, order, partKind, partName, partItem, except })
  }
}

/** Triples with each change made: set, or cleared (item null); sorted again. */
function setExceptions(triples: Uint32Array, changes: readonly { scope: number; part: number; item: number | null }[]): Uint32Array {
  const map = new Map<number, Map<number, number>>()
  const put = (scope: number, part: number, item: number | null) => {
    let byPart = map.get(scope)
    if (!byPart) map.set(scope, (byPart = new Map()))
    if (item === null) byPart.delete(part)
    else byPart.set(part, item)
  }
  for (let i = 0; i < triples.length; i += 3) put(triples[i], triples[i + 1], triples[i + 2])
  for (const c of changes) put(c.scope, c.part, c.item)
  const out: number[] = []
  for (const scope of [...map.keys()].sort((a, b) => a - b)) {
    const byPart = map.get(scope)
    if (!byPart) continue
    for (const part of [...byPart.keys()].sort((a, b) => a - b)) out.push(scope, part, byPart.get(part) ?? NONE)
  }
  return Uint32Array.from(out)
}

/**
 * The patch the part.put primitive makes: each part moves to its item,
 * study-wide (its exceptions cleared) or on one scope (an exception, cleared
 * when it equals the study-wide item). Moves apply in order.
 */
export function movePatch(table: PartTable, moves: readonly PartMove[]): PartPatch {
  const parts = new Map<number, PartRecord>()
  // By part, then scope: a study-wide move clears its own part's entries only.
  const except = new Map<number, Map<number, number | null>>()
  const exceptOf = (p: number) => {
    let byScope = except.get(p)
    if (!byScope) except.set(p, (byScope = new Map()))
    return byScope
  }
  const studyItem = (p: number) => parts.get(p)?.item ?? table.partItem[p]
  for (const { part, scope, item } of moves) {
    const rec = table.partRecord(part)
    if (!rec) throw new Error(`there is no name ${part}`)
    if (item !== NONE && !table.isItem(item)) throw new Error(`there is no item ${item}`)
    if (scope === null) {
      parts.set(part, { ...rec, item })
      const byScope = exceptOf(part)
      for (const e of table.exceptionsOf(part)) byScope.set(e.scope, null)
      for (const s of byScope.keys()) byScope.set(s, null)
    } else {
      exceptOf(part).set(scope, item === studyItem(part) ? null : item)
    }
  }
  const changes: { scope: number; part: number; item: number | null }[] = []
  for (const [part, byScope] of except) for (const [scope, item] of byScope) changes.push({ scope, part, item })
  return {
    ...(parts.size > 0 ? { parts: [...parts].map(([id, rec]) => ({ id, rec })) } : {}),
    ...(changes.length > 0 ? { except: changes } : {}),
  }
}

/** The patch that takes `patch` back on `table` as it is before `patch` applies. */
export function inversePatch(table: PartTable, patch: PartPatch): PartPatch {
  return {
    ...(patch.items ? { items: patch.items.map(({ id }) => ({ id, rec: table.itemRecord(id) })) } : {}),
    ...(patch.order ? { order: table.order.slice() } : {}),
    ...(patch.parts ? { parts: patch.parts.map(({ id }) => ({ id, rec: table.partRecord(id) })) } : {}),
    ...(patch.except ? { except: patch.except.map(({ scope, part }) => ({ scope, part, item: table.exceptionOf(scope, part) ?? null })) } : {}),
  }
}

/** Two patches as one: the later record wins per key. */
export function joinPatches(a: PartPatch, b: PartPatch): PartPatch {
  const byId = <T>(x: readonly { id: number; rec: T }[] | undefined, y: readonly { id: number; rec: T }[] | undefined) => {
    if (!x) return y
    if (!y) return x
    const map = new Map(x.map(c => [c.id, c.rec] as const))
    for (const c of y) map.set(c.id, c.rec)
    return [...map].map(([id, rec]) => ({ id, rec }))
  }
  const items = byId(a.items, b.items)
  const parts = byId(a.parts, b.parts)
  let except = a.except
  if (b.except) {
    const byScope = new Map<number, Map<number, { scope: number; part: number; item: number | null }>>()
    for (const e of [...(a.except ?? []), ...b.except]) {
      let byPart = byScope.get(e.scope)
      if (!byPart) byScope.set(e.scope, (byPart = new Map()))
      byPart.set(e.part, e)
    }
    except = [...byScope.values()].flatMap(byPart => [...byPart.values()])
  }
  const order = b.order ?? a.order
  return { ...(items ? { items } : {}), ...(order ? { order } : {}), ...(parts ? { parts } : {}), ...(except ? { except } : {}) }
}

// ── Files: positions as pointers (glTF style), names as identity ────────────

/**
 * A table as a file holds it. Items are listed in order; each kind's parts
 * are a list of `[item position or -1, name]`, or a bare item position when
 * the part is named like its item. An exception names its part by position
 * over every kind's list in turn. Positions are rewritten on every save.
 */
export interface PartsFile {
  items: ItemRecord[]
  parts: (number | [number, string])[][]
  except: [number, number, number][]
}

/** The table as a file, with `kinds` in file order; `item` maps a live item id to its position. */
export function encodeParts(table: PartTable, kinds: readonly number[]): { file: PartsFile; itemAt: Int32Array; partAt: Int32Array } {
  const itemAt = table.slotOf
  const partAt = new Int32Array(table.partIds).fill(-1)
  const items = Array.from(table.order, id => ({ name: table.itemName[id], color: table.itemColor[id] }))
  let n = 0
  const parts = kinds.map(kind => {
    const list: (number | [number, string])[] = []
    for (let p = 0; p < table.partIds; p++) {
      if (table.partKind[p] !== kind) continue
      const item = table.partItem[p]
      const at = item === NONE || !table.isItem(item) ? -1 : itemAt[item]
      partAt[p] = n++
      list.push(at >= 0 && table.itemName[item] === table.partName[p] ? at : [at, table.partName[p]])
    }
    return list
  })
  const except: [number, number, number][] = []
  const t = table.except
  for (let i = 0; i < t.length; i += 3) {
    const part = partAt[t[i + 1]]
    if (part < 0) continue
    const item = t[i + 2]
    except.push([t[i], part, item === NONE || !table.isItem(item) ? -1 : itemAt[item]])
  }
  return { file: { items, parts, except }, itemAt, partAt }
}

const isIndex = (v: unknown, size: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= -1 && v < size

/**
 * A table from its file form. Item ids are positions, part ids run over the
 * kinds in turn. Throws on a malformed file; an item named twice is refused.
 */
export function decodeParts(file: PartsFile, kinds: readonly number[], scopes: number): PartTable {
  const itemName: string[] = []
  const itemColor: string[] = []
  const seen = new Set<string>()
  for (const item of file.items) {
    const name = writtenName(item.name)
    if (name === '' || seen.has(nameKey(name))) throw new Error(name === '' ? 'an item has no name' : `${name} is listed twice`)
    seen.add(nameKey(name))
    itemName.push(name)
    itemColor.push(item.color)
  }
  const size = itemName.length
  const partKind: number[] = []
  const partName: string[] = []
  const partItem: number[] = []
  kinds.forEach((kind, k) => {
    for (const entry of file.parts[k] ?? []) {
      const at = Array.isArray(entry) ? entry[0] : entry
      if (!isIndex(at, size)) throw new Error('a name points at no item')
      const name = Array.isArray(entry) ? String(entry[1]) : at >= 0 ? itemName[at] : ''
      partKind.push(kind)
      partName.push(name)
      partItem.push(at < 0 ? NONE : at)
    }
  })
  const changes: { scope: number; part: number; item: number | null }[] = []
  for (const [scope, part, item] of file.except) {
    if (!Number.isInteger(scope) || scope < 0 || scope >= scopes || !isIndex(part, partKind.length) || part < 0 || !isIndex(item, size))
      throw new Error('an exception points at nothing')
    changes.push({ scope, part, item: item < 0 ? NONE : item })
  }
  return new PartTable({
    itemName,
    itemColor,
    order: Uint32Array.from({ length: size }, (_, i) => i),
    partKind: Uint8Array.from(partKind),
    partName,
    partItem: Uint32Array.from(partItem),
    except: setExceptions(new Uint32Array(0), changes),
  })
}

// ── Merge: items by name, parts as the caller says ──────────────────────────

export interface PartsMerge {
  table: PartTable
  /** Incoming item id to merged item id. */
  itemTo: Uint32Array
  /** Incoming part id to merged part id. */
  partTo: Uint32Array
}

/** An incoming part as the base part of its kind and name, or NONE. */
export const sameNamedPart =
  (base: PartTable, incoming: PartTable) =>
  (part: number): number =>
    base.partNamed(incoming.partKind[part], incoming.partName[part])

/**
 * `incoming` joined into `base`: an item matches by name (the base's record
 * wins), a part is the base part `partOf` says (NONE: a new one). A new item is appended to the order with
 * its own record; a new part keeps its own mapping. A part both have that
 * the incoming file maps elsewhere keeps the base's mapping and, when the
 * incoming file's mapping is a decision (`incomingDecides`), gets an
 * exception on each scope of `incomingScopes` (mapped by `scopeTo`), so no
 * number changes unasked; incoming exceptions then carry over by mapped
 * scope. A re-import decides nothing: its names follow the base's parts,
 * and an incoming item none of whose parts is new is left out.
 */
export function mergeParts(
  base: PartTable,
  incoming: PartTable,
  partOf: (part: number) => number,
  scopeTo: (scope: number) => number,
  incomingScopes: readonly number[],
  incomingDecides = true
): PartsMerge {
  const items: { id: number; rec: ItemRecord }[] = []
  const order = Array.from(base.order)
  const itemTo = new Uint32Array(incoming.itemIds).fill(NONE)
  // A re-import brings an item only through a part the base lacks.
  const brought = new Uint8Array(incoming.itemIds).fill(incomingDecides ? 1 : 0)
  if (!incomingDecides) {
    for (let p = 0; p < incoming.partIds; p++) {
      const item = incoming.partItem[p]
      if (incoming.isPart(p) && item !== NONE && partOf(p) === NONE) brought[item] = 1
    }
  }
  let nextItem = base.itemIds
  for (const id of incoming.order) {
    const known = base.itemNamed(incoming.itemName[id])
    if (known !== NONE) {
      itemTo[id] = known
      continue
    }
    if (!brought[id]) continue
    const to = nextItem++
    itemTo[id] = to
    items.push({ id: to, rec: { name: incoming.itemName[id], color: incoming.itemColor[id] } })
    order.push(to)
  }
  const mapItem = (item: number) => (item === NONE ? NONE : itemTo[item])
  const parts: { id: number; rec: PartRecord }[] = []
  const except: { scope: number; part: number; item: number | null }[] = []
  const partTo = new Uint32Array(incoming.partIds).fill(NONE)
  let nextPart = base.partIds
  for (let p = 0; p < incoming.partIds; p++) {
    if (!incoming.isPart(p)) continue
    const kind = incoming.partKind[p]
    const name = incoming.partName[p]
    const item = mapItem(incoming.partItem[p])
    const known = partOf(p)
    if (known === NONE) {
      const to = nextPart++
      partTo[p] = to
      parts.push({ id: to, rec: { kind, name, item } })
      continue
    }
    partTo[p] = known
    if (incomingDecides && base.partItem[known] !== item) for (const scope of incomingScopes) except.push({ scope: scopeTo(scope), part: known, item })
  }
  const t = incomingDecides ? incoming.except : new Uint32Array(0)
  for (let i = 0; i < t.length; i += 3) {
    const part = partTo[t[i + 1]]
    if (part !== NONE) except.push({ scope: scopeTo(t[i]), part, item: mapItem(t[i + 2]) })
  }
  const table = base.apply({ items, order: Uint32Array.from(order), parts, except })
  return { table, itemTo, partTo }
}
