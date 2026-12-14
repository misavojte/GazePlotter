import type { EngineMetadata, NoAoiTreatmentType, StoredSelection } from '../types'
import type { Track } from '../hits/types'
import type { MetricInstance } from '$lib/metrics/instances'
import { mapMetricProjections, mapProjectionAoiRefs } from '$lib/metrics/core/projection'
import { KNOWN_FEATURES } from '../evidence/types'
import { NONE, movePatch, nameKey, writtenName, type ItemRecord, type PartPatch, type PartRecord } from '../parts/table'
import { aoiColourAt } from './catalog'
import { changeProblem, trackProblem } from './outlines'
import { AoiTable, PART_DRAWN, PART_FILE, joinTableEdits, keepsProblem, type AoiColumns, type AoiCountBy, type AoiTableEdit, type OutlineChangeAt } from './table'
import { pairRange, type TrackRow } from './tracks'
import type { MediaTable } from '../media/table'

/**
 * The planner of every AOI decision: `planAoi(meta, intents)` makes the
 * intents, in order, on the AOI table (an immutable value, so the live one
 * is never touched) and returns the edit they make, the edit that takes it
 * back exactly (a patch of the keys it touched, never a copy of the table)
 * and the dataset after it. The command bus, the library previews and
 * headless callers share it; `reach.ts` measures which fixations a plan
 * moves. Typed deltas with set payloads: one intent for one AOI or many.
 */

/** An AOI to create or update. `was` names the AOI it updates when its name changes (a rename). */
export interface AoiPutEntry {
  name: string
  color: string
  countBy: AoiCountBy
  planned?: boolean
  /** The AOIs it also counts, by name. */
  keeps?: readonly string[]
  was?: string
}

/** One part.put move: `stimulus` null moves it study-wide (clearing its exceptions); `aoi` null: none. */
export interface PartMoveIntent {
  part: number
  stimulus: number | null
  aoi: string | null
}

/** A drawn part by id, or the drawn part `drawn` of the AOI named `aoi` (made when it has none). */
export type PartRef = number | { drawn: string; aoi: string }

/** The outlines of one part on one medium (a media table row, by id), replacing what it has there; none removes them. */
export interface TrackPut {
  medium: number
  part: PartRef
  outlines: readonly Track[]
}

export type AoiIntent =
  /** AOIs to create or update, by name, and AOIs to delete (file parts then count for none; drawn parts and their outlines go). */
  | { type: 'aoi.put'; put: AoiPutEntry[]; remove: string[] }
  /** The study order, as the full list of AOI names. */
  | { type: 'aoi.order'; names: string[] }
  /** Which AOI parts count for: the one intent that changes membership. */
  | { type: 'part.put'; moves: PartMoveIntent[] }
  | { type: 'track.put'; tracks: TrackPut[] }
  /** Single outlines changed by key: outline `index` of drawn part `part` on `medium`. */
  | { type: 'track.edit'; edits: OutlineChangeAt[] }
  /** Groups to create or update, by id (live members by name; members naming no AOI now are kept), and ids to delete. */
  | { type: 'group.put'; put: StoredSelection<string>[]; remove: number[] }
  /** The name and colour of the No AOI bucket. */
  | { type: 'noAoi.put'; name: string; color: string }

/** A change to the AOI decisions and what follows them: metric picks by name, and the No AOI bucket. */
export type AoiEdit = AoiTableEdit & {
  metricInstances?: MetricInstance[]
  noAoi?: NoAoiTreatmentType
}

export interface AoiPlan {
  edit: AoiEdit
  /** The edit that puts back exactly what `edit` replaces. */
  inverse: AoiEdit
  /** The dataset after the intents: its AOI table, metric library and bucket new, the rest shared with the input. */
  after: EngineMetadata
}

/** Why an AOI change is refused on a file that requires a feature this build does not know. */
export const AOIS_READ_ONLY = 'This file needs a newer GazePlotter to edit AOIs.'

/**
 * Why `edit` may not be made on `meta`, or null. A file that requires a
 * feature this build does not know (glTF's `extensionsRequired`) has
 * read-only AOIs; the No AOI bucket's name and colour stay open.
 */
export function aoiRefusal(meta: Pick<EngineMetadata, 'flags'>, edit: AoiEdit): string | null {
  const readOnly = (meta.flags?.requires ?? []).some(name => !KNOWN_FEATURES.includes(name))
  return readOnly && Object.keys(edit).some(field => field !== 'noAoi') ? AOIS_READ_ONLY : null
}

/** Thrown for an AOI command that cannot apply: the bus then refuses it. */
function refuse(why: string): never {
  throw new Error(`AOI change refused: ${why}`)
}

/** A name a command writes: its written form, never empty. */
function cleanName(name: string): string {
  const text = writtenName(name)
  if (text === '') refuse('an AOI needs a name')
  return text
}

function liveAoi(table: AoiTable, name: string): number {
  const id = table.parts.itemNamed(name)
  if (id === NONE) refuse(`there is no AOI ${writtenName(name)}`)
  return id
}

/** Plans `intents` on `meta`, in order. Throws when one cannot apply, or when the AOIs are read-only. */
export function planAoi(meta: EngineMetadata, intents: readonly AoiIntent[]): AoiPlan {
  let table = meta.aois
  let instances = meta.metricInstances
  let noAoi = meta.noAoiTreatment
  let edit: AoiEdit = {}
  for (const intent of intents) {
    const step = editOf(table, intent, meta.stimuli.partIds, meta.media, instances)
    table = table.apply(step)
    if (step.metricInstances) instances = step.metricInstances
    if (step.noAoi) noAoi = step.noAoi
    edit = { ...joinTableEdits(edit, step), ...(instances !== meta.metricInstances ? { metricInstances: instances } : {}), ...(noAoi !== meta.noAoiTreatment ? { noAoi } : {}) }
  }
  const problem = keepsProblem(table)
  if (problem) refuse(problem)
  const refused = aoiRefusal(meta, edit)
  if (refused) throw new Error(refused)
  return { edit, inverse: inverseAoiEdit(meta, edit), after: { ...meta, aois: table, metricInstances: instances, noAoiTreatment: noAoi } }
}

/** The edit that takes `edit` back on `meta` as it is before `edit` applies. */
export function inverseAoiEdit(meta: Pick<EngineMetadata, 'aois' | 'metricInstances' | 'noAoiTreatment'>, edit: AoiEdit): AoiEdit {
  return {
    ...meta.aois.inverse(edit),
    ...(edit.metricInstances ? { metricInstances: meta.metricInstances } : {}),
    ...(edit.noAoi ? { noAoi: { ...meta.noAoiTreatment } } : {}),
  }
}

/** Writes `edit` into the dataset. */
export function writeAoiEdit(meta: Pick<EngineMetadata, 'aois' | 'metricInstances' | 'noAoiTreatment'>, edit: AoiEdit): void {
  meta.aois = meta.aois.apply(edit)
  if (edit.metricInstances) meta.metricInstances = edit.metricInstances
  if (edit.noAoi) meta.noAoiTreatment = { ...edit.noAoi }
}

/** The edit one intent makes on `table`. Throws when it cannot apply. */
function editOf(table: AoiTable, intent: AoiIntent, stimuli: number, media: MediaTable, instances: readonly MetricInstance[]): AoiEdit {
  switch (intent.type) {
    case 'aoi.put':
      return putEdit(table, intent.put, intent.remove, instances)
    case 'aoi.order': {
      const ids = intent.names.map(name => liveAoi(table, name))
      if (new Set(ids).size !== ids.length || ids.length !== table.parts.order.length) refuse('the order must list every AOI once')
      return ids.every((id, i) => id === table.parts.order[i]) ? {} : { parts: { order: Uint32Array.from(ids) } }
    }
    case 'part.put': {
      const moves = intent.moves.map(m => {
        if (!table.parts.isPart(m.part)) refuse(`there is no name ${m.part} an AOI is made from`)
        if (m.stimulus !== null && (!Number.isInteger(m.stimulus) || m.stimulus < 0 || m.stimulus >= stimuli)) refuse(`there is no stimulus ${m.stimulus}`)
        return { part: m.part, scope: m.stimulus, item: m.aoi === null ? NONE : liveAoi(table, m.aoi) }
      })
      return { parts: movePatch(table.parts, moves), ...unplanned(table, moves.map(m => m.item)) }
    }
    case 'track.put':
      return trackEdit(table, intent.tracks, media)
    case 'track.edit':
      return outlineEdit(table, intent.edits, media)
    case 'group.put': {
      const groups: { id: number; group: StoredSelection<number> | null }[] = []
      const after = new Map(table.groups.map(g => [g.id, g.name] as const))
      for (const id of intent.remove) {
        if (!after.has(id)) refuse(`there is no group ${id}`)
        after.delete(id)
        groups.push({ id, group: null })
      }
      const ids = new Set<number>()
      for (const group of intent.put) {
        if (ids.has(group.id) || intent.remove.includes(group.id)) refuse(`group ${group.id} is given twice`)
        ids.add(group.id)
        const name = cleanName(group.name)
        after.set(group.id, name)
        // Members that name no AOI now (deleted, to come back on Undo) stay: the names given are the live ones.
        const absent = table.groups.find(g => g.id === group.id)?.members.filter(id => !table.parts.isItem(id)) ?? []
        const members = [...new Set([...group.members.map(n => table.parts.itemNamed(n)), ...absent])].filter(id => id !== NONE)
        groups.push({ id: group.id, group: { id: group.id, name, members } })
      }
      for (const group of intent.put) {
        const key = nameKey(group.name)
        for (const [id, name] of after) if (id !== group.id && nameKey(name) === key) refuse(`a group is already named ${name}`)
      }
      return { groups }
    }
    case 'noAoi.put':
      return { noAoi: { displayedName: cleanName(intent.name), color: intent.color } }
  }
}

/** Planned AOIs among `ids` are planned no longer: a part counts for them now. */
function unplanned(table: AoiTable, ids: readonly number[]): AoiTableEdit {
  const aois = [...new Set(ids)].flatMap(id => {
    const columns = table.columns(id)
    return columns?.planned ? [{ id, rec: { ...columns, planned: false } }] : []
  })
  return aois.length > 0 ? { aois } : {}
}

function putEdit(table: AoiTable, put: readonly AoiPutEntry[], remove: readonly string[], instances: readonly MetricInstance[]): AoiEdit {
  const { parts } = table
  const gone = new Set(remove.map(name => liveAoi(table, name)))
  const items: { id: number; rec: ItemRecord | null }[] = []
  const aois = new Map<number, AoiColumns | null>()
  const partChanges = new Map<number, PartRecord | null>()
  const order = Array.from(table.parts.order).filter(id => !gone.has(id))
  const renames = new Map<string, string>()
  const placed: { id: number; entry: AoiPutEntry }[] = []
  const names = new Map<string, number>()
  for (const id of table.parts.order) if (!gone.has(id)) names.set(nameKey(table.parts.itemName[id]), id)
  let next = parts.itemIds
  for (const entry of put) {
    const name = cleanName(entry.name)
    const target = entry.was !== undefined ? liveAoi(table, entry.was) : table.parts.itemNamed(name)
    if (gone.has(target)) refuse(`${name} is both kept and deleted`)
    if (placed.some(p => p.id === target && target !== NONE)) refuse(`${name} is given twice`)
    const holder = names.get(nameKey(name))
    if (holder !== undefined && holder !== target) refuse(`an AOI is already named ${name}`)
    // A name made again takes back the id it had (an undone creation, redone); else a fresh one.
    const back = target === NONE ? parts.goneItemNamed(name) : NONE
    const id = target !== NONE ? target : back !== NONE && !placed.some(p => p.id === back) ? back : next++
    if (target === NONE) order.push(id)
    else if (table.parts.itemName[id] !== name) {
      names.delete(nameKey(table.parts.itemName[id]))
      renames.set(nameKey(table.parts.itemName[id]), name)
      // Drawn parts named like the old name follow it; file parts are evidence and keep theirs.
      for (const p of parts.partsOf(id)) if (parts.partKind[p] === PART_DRAWN && parts.partName[p] === table.parts.itemName[id]) partChanges.set(p, { kind: PART_DRAWN, name, item: id })
    }
    names.set(nameKey(name), id)
    placed.push({ id, entry })
    items.push({ id, rec: { name, color: entry.color } })
  }
  for (const { id, entry } of placed) {
    const keeps: number[] = []
    for (const kept of entry.keeps ?? []) {
      const k = names.get(nameKey(kept))
      if (k === undefined) refuse(`there is no AOI ${writtenName(kept)}`)
      if (k === id) refuse(`${writtenName(entry.name)} cannot count itself`)
      if (!keeps.includes(k)) keeps.push(k)
    }
    aois.set(id, { countBy: entry.countBy, planned: entry.planned === true, keeps, extra: table.extra[id] ?? null })
  }

  // A deleted AOI: its file parts count for none, its drawn parts and their outlines go.
  const tracks: { medium: number; part: number; outlines: readonly Track[] }[] = []
  const except: { scope: number; part: number; item: number | null }[] = []
  const goneDrawn = new Set<number>()
  for (const id of gone) {
    items.push({ id, rec: null })
    aois.set(id, null)
    for (const p of parts.partsOf(id)) {
      if (parts.partKind[p] === PART_FILE) partChanges.set(p, { kind: PART_FILE, name: parts.partName[p], item: NONE })
      else {
        partChanges.set(p, null)
        goneDrawn.add(p)
        for (const e of parts.exceptionsOf(p)) except.push({ scope: e.scope, part: p, item: null })
      }
    }
  }
  // Their outlines, in one pass over the table: each (medium, part) is one run of rows.
  if (goneDrawn.size > 0) {
    let last: TrackRow | null = null
    for (const row of table.tracks) {
      if (goneDrawn.has(row.part) && (last === null || last.medium !== row.medium || last.part !== row.part)) {
        tracks.push({ medium: row.medium, part: row.part, outlines: [] })
      }
      last = row
    }
  }
  if (gone.size > 0) {
    const t = parts.except
    for (let i = 0; i < t.length; i += 3) if (gone.has(t[i + 2]) && partChanges.get(t[i + 1]) !== null) except.push({ scope: t[i], part: t[i + 1], item: NONE })
    // The AOIs that kept a deleted one keep it no longer.
    for (const id of order) {
      if (aois.has(id)) continue
      const keeps = Array.from(table.keepsOf(id))
      if (!keeps.some(k => gone.has(k))) continue
      const columns = table.columns(id)
      if (columns) aois.set(id, { ...columns, keeps: keeps.filter(k => !gone.has(k)) })
    }
  }
  // Metric picks by name follow a rename. A pick of a deleted AOI keeps its
  // name: the metric reads it as not present, and an AOI made under that
  // name again is picked again.
  const followed =
    renames.size === 0
      ? null
      : mapMetricProjections(instances, projection =>
          mapProjectionAoiRefs(projection, ref => {
            if (ref.by !== 'name') return ref
            const to = renames.get(nameKey(ref.name))
            return to === undefined ? ref : { by: 'name', name: to }
          })
        )
  const patch: PartPatch = {
    ...(items.length > 0 ? { items } : {}),
    ...(order.length !== table.parts.order.length || order.some((id, i) => id !== table.parts.order[i]) ? { order: Uint32Array.from(order) } : {}),
    ...(partChanges.size > 0 ? { parts: [...partChanges].map(([id, rec]) => ({ id, rec })) } : {}),
    ...(except.length > 0 ? { except } : {}),
  }
  return {
    ...(Object.keys(patch).length > 0 ? { parts: patch } : {}),
    ...(aois.size > 0 ? { aois: [...aois].map(([id, rec]) => ({ id, rec })) } : {}),
    ...(tracks.length > 0 ? { tracks } : {}),
    ...(followed ? { metricInstances: followed } : {}),
  }
}

function trackEdit(table: AoiTable, puts: readonly TrackPut[], media: MediaTable): AoiEdit {
  const { parts } = table
  const newParts: { id: number; rec: PartRecord }[] = []
  const seen = new Set<string>()
  const touched: number[] = []
  const tracks = puts.map(({ medium, part, outlines }) => {
    if (!Number.isInteger(medium) || !media.isMedium(medium)) refuse(`there is no medium ${medium}`)
    let id: number
    if (typeof part === 'number') {
      if (!parts.isPart(part) || parts.partKind[part] !== PART_DRAWN) refuse(`there is no drawn name ${part}`)
      id = part
    } else {
      const aoi = liveAoi(table, part.aoi)
      const name = cleanName(part.drawn)
      const known = parts.partsOf(aoi).find(p => parts.partKind[p] === PART_DRAWN && parts.partName[p] === name)
      const made = newParts.find(p => p.rec.item === aoi && p.rec.name === name)
      if (known !== undefined) id = known
      else if (made) id = made.id
      else {
        // A drawn part made again takes back the id it had; else a fresh one.
        const back = parts.gonePartNamed(name)
        id = back !== NONE && !newParts.some(p => p.id === back) ? back : parts.partIds + newParts.filter(p => p.id >= parts.partIds).length
        newParts.push({ id, rec: { kind: PART_DRAWN, name, item: aoi } })
      }
    }
    const key = `${medium} ${id}`
    if (seen.has(key)) refuse(`the outlines of drawn name ${id} on medium ${medium} are given twice`)
    seen.add(key)
    for (const outline of outlines) {
      const problem = trackProblem(outline)
      if (problem) refuse(`an outline: ${problem}`)
    }
    if (outlines.length > 0) touched.push(parts.isPart(id) ? parts.partItem[id] : (newParts.find(p => p.id === id)?.rec.item ?? NONE))
    return { medium, part: id, outlines }
  })
  return { ...(newParts.length > 0 ? { parts: { parts: newParts } } : {}), tracks, ...unplanned(table, touched) }
}

/** Single outlines changed by key: each must name an outline of a drawn part and keep the outline rules. */
function outlineEdit(table: AoiTable, edits: readonly OutlineChangeAt[], media: MediaTable): AoiEdit {
  const { parts, tracks } = table
  const seen = new Set<string>()
  const touched: number[] = []
  for (const { medium, part, index, change } of edits) {
    if (!parts.isPart(part) || parts.partKind[part] !== PART_DRAWN) refuse(`there is no drawn name ${part}`)
    if (!Number.isInteger(medium) || !media.isMedium(medium)) refuse(`there is no medium ${medium}`)
    const key = `${medium} ${part} ${index}`
    if (seen.has(key)) refuse(`outline ${index} of drawn name ${part} on medium ${medium} is changed twice`)
    seen.add(key)
    const [from, to] = pairRange(tracks, medium, part)
    if (!Number.isInteger(index) || index < 0 || from + index >= to) refuse(`drawn name ${part} has no outline ${index} on medium ${medium}`)
    const problem = changeProblem(tracks[from + index].outline, change)
    if (problem) refuse(`an outline: ${problem}`)
    // An exception is per stimulus: the medium's row says which.
    touched.push(parts.itemOf(media.stimulus[medium], part))
  }
  return { changes: edits, ...unplanned(table, touched) }
}

/**
 * The intents that point each declared vendor string at the AOI `rowsAfter`
 * gives it (rows and parts as `fileRows` lists them). An AOI all of whose
 * rows go to one name is renamed, or joined into the AOI of that name with
 * every part it has, so its groups, metric picks and outlines follow. Rows
 * that go on their own move their part: study-wide where it goes alike on
 * every stimulus that declares it, else on that stimulus. A name new to the
 * study is made first, with the colour and counting source of the AOI its
 * first row leaves.
 */
export function relabelRows(meta: EngineMetadata, parts: readonly (readonly number[])[], rowsAfter: readonly (readonly (readonly string[] | null)[])[]): AoiIntent[] {
  const table = meta.aois
  const p = table.parts
  const nameOn = (s: number, part: number) => {
    const id = p.itemOf(s, part)
    return table.parts.isItem(id) ? table.parts.itemName[id] : ''
  }
  const moves: { s: number; part: number; from: string; to: string }[] = []
  const rowsOf = new Map<string, number>()
  const declaredOn = new Map<number, number>()
  parts.forEach((list, s) =>
    list.forEach((part, k) => {
      const from = nameOn(s, part)
      if (from !== '') rowsOf.set(from, (rowsOf.get(from) ?? 0) + 1)
      declaredOn.set(part, (declaredOn.get(part) ?? 0) + 1)
      const to = writtenName(rowsAfter[s]?.[k]?.[1] ?? '')
      if (to !== from) moves.push({ s, part, from, to })
    })
  )
  const bySource = new Map<string, typeof moves>()
  for (const m of moves) bySource.set(m.from, [...(bySource.get(m.from) ?? []), m])
  const held = new Set(table.list.map(e => nameKey(e.name)))
  const put: AoiPutEntry[] = []
  const joining: { id: number; to: string }[] = []
  const single: typeof moves = []
  const wholly = (from: string, list: typeof moves) =>
    from !== '' && list[0].to !== '' && list.length === rowsOf.get(from) && list.every(m => nameKey(m.to) === nameKey(list[0].to))
  // An AOI that goes wholly elsewhere is no target of another: rows going to its name make a new AOI of that name.
  const leaving = new Set([...bySource].flatMap(([from, list]) => (wholly(from, list) ? [from] : [])))
  for (const [from, list] of bySource) {
    const to = list[0].to
    const id = table.parts.itemNamed(from)
    // A case-only change names the same AOI: a rename, never a join into itself.
    const other = table.parts.itemNamed(to)
    const whole = leaving.has(from) && !(other !== NONE && other !== id && leaving.has(table.parts.itemName[other]))
    if (!whole || id === NONE) {
      single.push(...list)
      continue
    }
    const columns = table.columns(id)
    held.delete(nameKey(from))
    if (!held.has(nameKey(to)) && columns) {
      put.push({ name: to, color: table.parts.itemColor[id], countBy: columns.countBy, planned: columns.planned, keeps: columns.keeps.map(k => table.parts.itemName[k]), was: from })
      held.add(nameKey(to))
    } else joining.push({ id, to })
  }
  // Each joined AOI's moves, an exception kept where it was named after the renames and joins.
  const renamed = new Map(put.flatMap(e => (e.was === undefined ? [] : [[table.parts.itemNamed(e.was), e.name] as const])))
  const joinedInto = new Map(joining.map(j => [j.id, j.to] as const))
  const finalName = (id: number): string => renamed.get(id) ?? joinedInto.get(id) ?? (table.parts.itemName[id] ?? '')
  const joinSteps = joining.flatMap(({ id, to }) => joinIntents(table, [id], to, finalName))
  const made: AoiPutEntry[] = []
  for (const m of single) {
    if (m.to === '' || held.has(nameKey(m.to))) continue
    held.add(nameKey(m.to))
    const left = table.parts.itemNamed(m.from)
    made.push({ name: m.to, color: left === NONE ? aoiColourAt(held.size - 1) : table.parts.itemColor[left], countBy: left === NONE ? 'given' : table.countByOf(left) })
  }
  // A part that goes alike on every stimulus declaring it moves study-wide.
  const partMoves: PartMoveIntent[] = []
  const byPart = new Map<number, typeof single>()
  for (const m of single) byPart.set(m.part, [...(byPart.get(m.part) ?? []), m])
  for (const [part, list] of byPart) {
    const to = list[0].to
    if (list.length === declaredOn.get(part) && list.every(m => nameKey(m.to) === nameKey(to))) partMoves.push({ part, stimulus: null, aoi: to === '' ? null : to })
    else for (const m of list) partMoves.push({ part, stimulus: m.s, aoi: m.to === '' ? null : m.to })
  }
  // Renames, then joins (whose AOIs go), then the new names (one may be a name a join freed), then the rows that go on their own.
  return [
    ...(put.length > 0 ? [{ type: 'aoi.put' as const, put, remove: [] }] : []),
    ...joinSteps,
    ...(made.length > 0 ? [{ type: 'aoi.put' as const, put: made, remove: [] }] : []),
    ...(partMoves.length > 0 ? [{ type: 'part.put' as const, moves: partMoves }] : []),
  ]
}

/**
 * The moves that join the AOIs `ids` into the AOI named `into`: each of
 * their parts moves study-wide, an exception into one of them follows, and
 * an exception of a moved part into another AOI stays where it was, so no
 * number changes but those of the joined AOIs.
 */
function joinMoves(table: AoiTable, ids: readonly number[], into: string, nameOf: (id: number) => string = id => (table.parts.itemName[id] ?? '')): PartMoveIntent[] {
  const p = table.parts
  const joined = new Set(ids)
  const moves: PartMoveIntent[] = []
  const kept: PartMoveIntent[] = []
  for (const id of joined) {
    for (const part of p.partsOf(id)) {
      moves.push({ part, stimulus: null, aoi: into })
      for (const e of p.exceptionsOf(part)) if (!joined.has(e.item)) kept.push({ part, stimulus: e.scope, aoi: table.parts.isItem(e.item) ? nameOf(e.item) : null })
    }
  }
  const t = p.except
  for (let i = 0; i < t.length; i += 3) if (joined.has(t[i + 2])) moves.push({ part: t[i + 1], stimulus: t[i], aoi: into })
  return [...moves, ...kept]
}

/**
 * The intents of a Join: every part of the AOIs `ids` moves into the AOI
 * named `into` (`joinMoves`), `into` keeps what they kept (a joined
 * category's union stays counted), and they go.
 */
export function joinIntents(table: AoiTable, ids: readonly number[], into: string, nameOf: (id: number) => string = id => (table.parts.itemName[id] ?? '')): AoiIntent[] {
  const target = table.parts.itemNamed(into)
  const joined = new Set(ids.filter(id => id !== target))
  if (joined.size === 0) return []
  const columns = table.columns(target)
  const keeps = new Set(columns?.keeps ?? [])
  for (const id of joined) for (const k of table.keepsOf(id)) if (k !== target && !joined.has(k)) keeps.add(k)
  for (const id of joined) keeps.delete(id)
  const grows = columns !== null && (keeps.size !== columns.keeps.length || columns.keeps.some(k => !keeps.has(k)))
  return [
    { type: 'part.put', moves: joinMoves(table, [...joined], into, nameOf) },
    ...(grows && columns ? [{ type: 'aoi.put' as const, put: [{ name: into, color: table.parts.itemColor[target], countBy: columns.countBy, planned: columns.planned, keeps: [...keeps].map(nameOf) }], remove: [] }] : []),
    { type: 'aoi.put', put: [], remove: [...joined].map(id => (table.parts.itemName[id] ?? '')) },
  ]
}
