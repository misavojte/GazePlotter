import type { StoredSelection } from '../types'
import { PartTable, inversePatch, joinPatches, type PartPatch } from '../parts/table'
import type { Track } from '../hits/types'
import { applyChange, composeChanges, inverseChange, type TrackChange } from './outlines'
import { pairOutlines, pairRange, replacePairs, replaceRow, type TrackTable } from './tracks'

/**
 * The AOI decisions in memory: the shared part table (`$lib/data/parts`)
 * with the AOI's own columns beside it, by AOI id. An AOI is a set of parts:
 * a file part is one vendor AOI string (evidence, its name never changes), a
 * drawn part is the name its outlines were drawn under (a decision). Whether
 * a part counts is the pure predicate {@link counts} of its AOI's counting
 * source and its kind. The outlines are one track table (`tracks.ts`), the
 * hit kernel's input. Never saved as it is: `aoiFile.ts` writes names and
 * positions.
 */

export const PART_FILE = 0
export const PART_DRAWN = 1

/** Which source counts an AOI's hits, on every stimulus: the file's marks, or its outlines. */
export type AoiCountBy = 'given' | 'outline'
const BY_GIVEN = 0
const BY_OUTLINE = 1
const countCode = (countBy: AoiCountBy): number => (countBy === 'outline' ? BY_OUTLINE : BY_GIVEN)

/** Whether a part of `kind` counts for an AOI counted by `countBy` (column codes). */
export const counts = (countBy: number, kind: number): boolean =>
  (countBy === BY_GIVEN && kind === PART_FILE) || (countBy === BY_OUTLINE && kind === PART_DRAWN)

/** The AOI's own columns. */
export interface AoiColumns {
  countBy: AoiCountBy
  /** In the catalog with no part anywhere yet. */
  planned: boolean
  /** The AOIs it also counts (a category): their hits' union joins its own. One level only. */
  keeps: readonly number[]
  /** Fields of a file's catalog entry this build does not know, kept and saved back. */
  extra: Readonly<Record<string, unknown>> | null
}

/** One AOI as the lists read it, in study order. */
export interface AoiView {
  id: number
  name: string
  color: string
  countBy: AoiCountBy
  planned: boolean
  /** The names of the AOIs it keeps. */
  keeps: readonly string[]
}

/** One change to outline `index` of one (medium, part). */
export interface OutlineChangeAt {
  medium: number
  part: number
  index: number
  change: TrackChange
}

/**
 * A change to the AOI decisions. Each field replaces what it lists: records
 * by id (null removes), the outlines of (medium, part) pairs (shared, never
 * copied), groups by id. `changes` edit single outlines by key, after
 * `tracks`; a pair is never in both. Its inverse is an edit of the same keys:
 * a changed outline's inverse holds only the keys and spans it touched.
 */
export interface AoiTableEdit {
  parts?: PartPatch
  aois?: readonly { id: number; rec: AoiColumns | null }[]
  tracks?: readonly { medium: number; part: number; outlines: readonly Track[] }[]
  changes?: readonly OutlineChangeAt[]
  groups?: readonly { id: number; group: StoredSelection<number> | null }[]
}

const EMPTY_U32 = new Uint32Array(0)

export class AoiTable {
  readonly parts: PartTable
  readonly countBy: Uint8Array
  readonly planned: Uint8Array
  /** CSR by AOI id: the AOIs it keeps are keepIds[keepStart[id] .. keepStart[id + 1]). */
  readonly keepStart: Uint32Array
  readonly keepIds: Uint32Array
  readonly extra: readonly (Readonly<Record<string, unknown>> | null)[]
  readonly tracks: TrackTable
  /** The groups: named sets of AOIs for plots, members by AOI id. */
  readonly groups: readonly StoredSelection<number>[]
  /** Top-level fields of a file's `aois.json` this build does not know, saved back. */
  readonly passthrough: Readonly<Record<string, unknown>>
  #list: readonly AoiView[] | null = null
  #selections: StoredSelection<string>[] | null = null

  constructor(fields: {
    parts: PartTable
    countBy: Uint8Array
    planned: Uint8Array
    keepStart: Uint32Array
    keepIds: Uint32Array
    extra: readonly (Readonly<Record<string, unknown>> | null)[]
    tracks: TrackTable
    groups: readonly StoredSelection<number>[]
    passthrough: Readonly<Record<string, unknown>>
  }) {
    this.parts = fields.parts
    this.countBy = fields.countBy
    this.planned = fields.planned
    this.keepStart = fields.keepStart
    this.keepIds = fields.keepIds
    this.extra = fields.extra
    this.tracks = fields.tracks
    this.groups = fields.groups
    this.passthrough = fields.passthrough
  }

  static empty(): AoiTable {
    return new AoiTable({
      parts: PartTable.empty(),
      countBy: new Uint8Array(0),
      planned: new Uint8Array(0),
      keepStart: Uint32Array.of(0),
      keepIds: EMPTY_U32,
      extra: [],
      tracks: [],
      groups: [],
      passthrough: {},
    })
  }

  countByOf(id: number): AoiCountBy {
    return this.countBy[id] === BY_OUTLINE ? 'outline' : 'given'
  }

  keepsOf(id: number): Uint32Array {
    return id + 1 < this.keepStart.length ? this.keepIds.subarray(this.keepStart[id], this.keepStart[id + 1]) : EMPTY_U32
  }

  columns(id: number): AoiColumns | null {
    if (!this.parts.isItem(id)) return null
    return { countBy: this.countByOf(id), planned: this.planned[id] === 1, keeps: Array.from(this.keepsOf(id)), extra: this.extra[id] ?? null }
  }

  /** The AOIs in study order, as the lists read them; one array per table. */
  get list(): readonly AoiView[] {
    if (!this.#list) {
      this.#list = Array.from(this.parts.order, id => ({
        id,
        name: this.parts.itemName[id],
        color: this.parts.itemColor[id],
        countBy: this.countByOf(id),
        planned: this.planned[id] === 1,
        keeps: Array.from(this.keepsOf(id), k => this.parts.itemName[k]),
      }))
    }
    return this.#list
  }

  /** The groups by member name (live members only), as the selection lists read them; one array per table. */
  get selections(): StoredSelection<string>[] {
    if (!this.#selections) {
      this.#selections = this.groups.map(g => ({ id: g.id, name: g.name, members: g.members.filter(id => this.parts.isItem(id)).map(id => this.parts.itemName[id]) }))
    }
    return this.#selections
  }

  /** The table with `edit` made; the input stays as it is. */
  apply(edit: AoiTableEdit): AoiTable {
    const parts = edit.parts ? this.parts.apply(edit.parts) : this.parts
    let { countBy, planned, keepStart, keepIds, extra, groups, tracks } = this
    const size = parts.itemIds
    if (edit.aois && edit.aois.length > 0) {
      const changed = new Map(edit.aois.map(c => [c.id, c.rec] as const))
      const by = new Uint8Array(size)
      by.set(countBy.subarray(0, Math.min(size, countBy.length)))
      const plan = new Uint8Array(size)
      plan.set(planned.subarray(0, Math.min(size, planned.length)))
      const ex = [...extra]
      while (ex.length < size) ex.push(null)
      const keeps: number[][] = []
      for (let id = 0; id < size; id++) keeps.push(Array.from(this.keepsOf(id)))
      for (const [id, rec] of changed) {
        by[id] = rec ? countCode(rec.countBy) : 0
        plan[id] = rec?.planned ? 1 : 0
        ex[id] = rec?.extra ?? null
        keeps[id] = rec ? [...rec.keeps] : []
      }
      const start = new Uint32Array(size + 1)
      for (let id = 0; id < size; id++) start[id + 1] = start[id] + keeps[id].length
      countBy = by
      planned = plan
      extra = ex
      keepStart = start
      keepIds = Uint32Array.from(keeps.flat())
    }
    if (edit.tracks && edit.tracks.length > 0) tracks = replacePairs(tracks, edit.tracks)
    for (const { medium, part, index, change } of edit.changes ?? []) {
      const at = outlineRow(tracks, medium, part, index)
      tracks = replaceRow(tracks, at, applyChange(tracks[at].outline, change))
    }
    if (edit.groups && edit.groups.length > 0) {
      const next = [...groups]
      for (const { id, group } of edit.groups) {
        const at = next.findIndex(g => g.id === id)
        if (group === null) {
          if (at >= 0) next.splice(at, 1)
        } else if (at >= 0) next[at] = group
        else next.push(group)
      }
      groups = next
    }
    return new AoiTable({ parts, countBy, planned, keepStart, keepIds, extra, tracks, groups, passthrough: this.passthrough })
  }

  /** The edit that takes `edit` back on this table, as it is before `edit` applies. */
  inverse(edit: AoiTableEdit): AoiTableEdit {
    return {
      ...(edit.parts ? { parts: inversePatch(this.parts, edit.parts) } : {}),
      ...(edit.aois ? { aois: edit.aois.map(({ id }) => ({ id, rec: this.columns(id) })) } : {}),
      ...(edit.tracks ? { tracks: edit.tracks.map(({ medium, part }) => ({ medium, part, outlines: pairOutlines(this.tracks, medium, part) })) } : {}),
      ...(edit.changes
        ? { changes: edit.changes.map(c => ({ ...c, change: inverseChange(this.tracks[outlineRow(this.tracks, c.medium, c.part, c.index)].outline, c.change) })) }
        : {}),
      ...(edit.groups ? { groups: edit.groups.map(({ id }) => ({ id, group: this.groups.find(g => g.id === id) ?? null })) } : {}),
    }
  }
}

/** Two edits as one: the later value wins per key. */
export function joinTableEdits(a: AoiTableEdit, b: AoiTableEdit): AoiTableEdit {
  const byKey = <T>(x: readonly T[] | undefined, y: readonly T[] | undefined, key: (v: T) => string): readonly T[] | undefined => {
    if (!x) return y
    if (!y) return x
    const map = new Map(x.map(v => [key(v), v] as const))
    for (const v of y) map.set(key(v), v)
    return [...map.values()]
  }
  const parts = a.parts && b.parts ? joinPatches(a.parts, b.parts) : (b.parts ?? a.parts)
  const aois = byKey(a.aois, b.aois, v => String(v.id))
  const { tracks, changes } = joinOutlines(a, b)
  const groups = byKey(a.groups, b.groups, v => String(v.id))
  return { ...(parts ? { parts } : {}), ...(aois ? { aois } : {}), ...(tracks ? { tracks } : {}), ...(changes ? { changes } : {}), ...(groups ? { groups } : {}) }
}

/** The row of outline `index` of (medium, part). Throws when it has no such outline. */
function outlineRow(tracks: TrackTable, medium: number, part: number, index: number): number {
  const [from, to] = pairRange(tracks, medium, part)
  if (!Number.isInteger(index) || index < 0 || from + index >= to) throw new Error(`part ${part} has no outline ${index} on medium ${medium}`)
  return from + index
}

/**
 * The outline fields of `a` then `b` as one edit: a pair `b` replaces drops
 * what `a` changed in it; a change of `b` to a pair `a` replaced is made on
 * those outlines; two changes to one outline compose.
 */
function joinOutlines(a: AoiTableEdit, b: AoiTableEdit): Pick<AoiTableEdit, 'tracks' | 'changes'> {
  const pairKey = (v: { medium: number; part: number }) => `${v.medium} ${v.part}`
  const puts = new Map((a.tracks ?? []).map(v => [pairKey(v), v] as const))
  for (const v of b.tracks ?? []) puts.set(pairKey(v), v)
  const replacedByB = new Set((b.tracks ?? []).map(pairKey))
  const changes = new Map<string, OutlineChangeAt>()
  const changeKey = (c: OutlineChangeAt) => `${pairKey(c)} ${c.index}`
  for (const c of a.changes ?? []) if (!replacedByB.has(pairKey(c))) changes.set(changeKey(c), c)
  for (const c of b.changes ?? []) {
    const put = puts.get(pairKey(c))
    if (put) {
      const outline = put.outlines[c.index]
      if (!outline) throw new Error(`part ${c.part} has no outline ${c.index} on medium ${c.medium}`)
      puts.set(pairKey(c), { ...put, outlines: put.outlines.map((o, i) => (i === c.index ? applyChange(outline, c.change) : o)) })
      continue
    }
    const before = changes.get(changeKey(c))
    changes.set(changeKey(c), before ? { ...c, change: composeChanges(before.change, c.change) } : c)
  }
  return {
    ...(a.tracks || b.tracks ? { tracks: [...puts.values()] } : {}),
    ...(changes.size > 0 || a.changes || b.changes ? { changes: [...changes.values()] } : {}),
  }
}

/** Why the table's kept AOIs cannot stand, or null: one level deep, live, never itself, none twice. */
export function keepsProblem(table: AoiTable): string | null {
  const keeper = new Map<number, number>()
  for (const id of table.parts.order) for (const k of table.keepsOf(id)) if (!keeper.has(k)) keeper.set(k, id)
  for (const id of table.parts.order) {
    const keeps = table.keepsOf(id)
    if (keeps.length === 0) continue
    const name = table.parts.itemName[id]
    const by = keeper.get(id)
    if (by !== undefined) return `${name} counts other AOIs and is counted in ${table.parts.itemName[by]}`
    const seen = new Set<number>()
    for (const k of keeps) {
      if (k === id) return `${name} counts itself`
      if (!table.parts.isItem(k)) return `${name} counts an AOI that is gone`
      if (seen.has(k)) return `${name} counts ${table.parts.itemName[k]} twice`
      seen.add(k)
    }
  }
  return null
}

