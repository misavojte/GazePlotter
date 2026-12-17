import { DEFAULT_AOI_COLORS } from '$lib/color/palettes'
import { naturalCompare } from '$lib/shared/naturalCompare'
import type { AoiColourChange, StoredSelection } from '../types'
import type { Track } from '../hits/types'
import type { Evidence, ImportRecord } from '../evidence/types'
import { NONE, PartTable, mergeParts, sameNamedPart, nameKey, writtenName } from '../parts/table'
import { AoiTable, PART_FILE, type AoiColumns, type AoiCountBy } from './table'
import { pairRange } from './tracks'
import { withFreeSuffix } from '$lib/shared/namePattern'

/**
 * How AOI names match, and how a fresh import and an older workspace get
 * their AOI table: one AOI per name, one file part per vendor string, and
 * the import record that holds those strings once.
 */

/** The palette colour of the AOI at `rank`. */
export const aoiColourAt = (rank: number): string => DEFAULT_AOI_COLORS[rank % DEFAULT_AOI_COLORS.length]

/** An AOI as an older table names it, with the AOIs it keeps by name. */
export interface CatalogEntry {
  name: string
  color: string
  countBy: AoiCountBy
  planned?: boolean
  keeps?: readonly string[]
}

/**
 * A fresh import's AOIs from its vendor strings (`labels`, each once): one
 * AOI per name, in natural order, coloured by its rank (so an AOI has one
 * colour on every stimulus) and counted by the file's marks; one file part
 * per string, part id = label index, pointing at the AOI of its name (an
 * empty string points at none).
 *
 * Strings that are one name written apart ("Face", "face") follow the twin
 * rule (`library/twins.ts`): joined when no stimulus has both
 * (`declared`, the (label, stimulus row) pairs the import lists), else the
 * later spelling is its own AOI under a free name. Each join and each
 * rename is a line of `report`.
 */
export function tableFromLabels(labels: readonly string[], declared: readonly number[], stimulusName: (row: number) => string): { table: AoiTable; report: string[] } {
  const on: Set<number>[] = labels.map(() => new Set())
  for (let i = 0; i + 1 < declared.length; i += 2) on[declared[i]]?.add(declared[i + 1])
  const groups = new Map<string, { name: string; stimuli: Set<number> }[]>()
  const taken = new Set<string>()
  const groupOf: ({ name: string; stimuli: Set<number> } | null)[] = []
  const report: string[] = []
  labels.forEach((label, l) => {
    const name = writtenName(label)
    const key = nameKey(name)
    if (name === '') return void groupOf.push(null)
    const twins = groups.get(key) ?? []
    const into = twins.find(g => ![...on[l]].some(s => g.stimuli.has(s)))
    if (into) {
      if (name !== into.name) report.push(`Joined ${name} into ${into.name}`)
      for (const s of on[l]) into.stimuli.add(s)
      return void groupOf.push(into)
    }
    const fresh = { name: twins.length === 0 ? name : withFreeSuffix(name, n => taken.has(nameKey(n))), stimuli: new Set(on[l]) }
    if (twins.length > 0) {
      const shared = [...on[l]].filter(s => twins[0].stimuli.has(s)).map(stimulusName)
      report.push(`${name} and ${twins[0].name} are both on ${shared.join(', ')}, kept apart as ${fresh.name}`)
    }
    taken.add(nameKey(fresh.name))
    groups.set(key, [...twins, fresh])
    groupOf.push(fresh)
  })
  const names = [...groups.values()].flat().map(g => g.name).sort(naturalCompare)
  const id = new Map(names.map((name, i) => [name, i] as const))
  const parts = new PartTable({
    itemName: names,
    itemColor: names.map((_, rank) => aoiColourAt(rank)),
    order: Uint32Array.from(names, (_, i) => i),
    partKind: new Uint8Array(labels.length).fill(PART_FILE),
    partName: [...labels],
    partItem: Uint32Array.from(groupOf, g => (g ? (id.get(g.name) ?? NONE) : NONE)),
    except: new Uint32Array(0),
  })
  const table = new AoiTable({
    parts,
    countBy: new Uint8Array(names.length),
    planned: new Uint8Array(names.length),
    keepStart: new Uint32Array(names.length + 1),
    keepIds: new Uint32Array(0),
    extra: names.map(() => null),
    tracks: [],
    groups: [],
    passthrough: {},
  })
  return { table, report }
}

/** The AOI tables of a workspace written before the part table: rows per stimulus. */
export interface RowTables {
  catalog: readonly CatalogEntry[]
  /** `[stimulus][rawId] = [vendor string, AOI name]`; '' points at none. */
  rows: readonly (readonly (readonly string[] | null)[])[]
  selections?: readonly StoredSelection<string>[]
}

/** The stimulus a given span falls in: the recording's section at its start (the only one, usually). */
function spanStimulus(sections: Evidence['recordings'][number]['sections'], t: number): number {
  if (sections.length === 1) return sections[0].stimulus
  return sections.find(x => t >= x.startUs && t < x.endUs)?.stimulus ?? -1
}

/**
 * The AOI table of older tables, and their evidence with the vendor strings
 * moved to one import record: each distinct string once (`labels`), the
 * (label, stimulus) pairs the rows declared, and every given span's label
 * an index into those strings. A string is one file part; it counts
 * study-wide for the AOI most of its rows point at (ties: the first seen),
 * with an exception on each stimulus where its row points elsewhere. Older
 * workspaces hold no outlines (outlines are new in this release).
 */
export function tableFromRows(input: RowTables, evidence: Evidence): { aois: AoiTable; evidence: Evidence } {
  const catalog = input.catalog
  const itemName = catalog.map(e => writtenName(e.name))
  const itemOf = new Map(itemName.map((name, i) => [nameKey(name), i] as const))
  const aoiOf = (name: string) => itemOf.get(nameKey(name)) ?? NONE

  const labels: string[] = []
  const labelOf = new Map<string, number>()
  const rowLabel: Int32Array[] = []
  const declared: number[] = []
  const tally: Map<number, number>[] = []
  input.rows.forEach((rows, s) => {
    const own = new Int32Array(rows.length).fill(-1)
    const seen = new Set<number>()
    rows.forEach((row, rawId) => {
      if (!row) return
      const text = row[0] ?? ''
      let label = labelOf.get(text)
      if (label === undefined) {
        label = labels.push(text) - 1
        labelOf.set(text, label)
        tally.push(new Map())
      }
      own[rawId] = label
      if (seen.has(label)) return
      seen.add(label)
      declared.push(label, s)
      const aoi = aoiOf(row[1] ?? '')
      tally[label].set(aoi, (tally[label].get(aoi) ?? 0) + 1)
    })
    rowLabel[s] = own
  })

  // Each string's study-wide AOI: the most common of its rows (Map order is first seen).
  const study = tally.map(counted => {
    let best = NONE
    let most = 0
    for (const [aoi, n] of counted) if (n > most) [best, most] = [aoi, n]
    return best
  })
  const except: number[] = []
  input.rows.forEach((rows, s) => {
    const seen = new Set<number>()
    rows.forEach((row, rawId) => {
      const label = rowLabel[s][rawId]
      if (!row || label < 0 || seen.has(label)) return
      seen.add(label)
      const aoi = aoiOf(row[1] ?? '')
      if (aoi !== study[label]) except.push(s, label, aoi)
    })
  })

  const keeps = catalog.map((entry, i) => [...new Set((entry.keeps ?? []).map(aoiOf))].filter(k => k !== NONE && k !== i))
  const keepStart = new Uint32Array(catalog.length + 1)
  keeps.forEach((list, i) => (keepStart[i + 1] = keepStart[i] + list.length))
  const groups: StoredSelection<number>[] = (input.selections ?? []).map(g => ({
    id: g.id,
    name: g.name,
    members: [...new Set(g.members.map(aoiOf))].filter(id => id !== NONE),
  }))
  const parts = new PartTable({
    itemName,
    itemColor: catalog.map(e => e.color),
    order: Uint32Array.from(catalog, (_, i) => i),
    partKind: Uint8Array.from(labels, () => PART_FILE),
    partName: [...labels],
    partItem: Uint32Array.from(study),
    except: new Uint32Array(0),
  }).apply({ except: Array.from({ length: except.length / 3 }, (_, i) => ({ scope: except[i * 3], part: except[i * 3 + 1], item: except[i * 3 + 2] })) })
  const aois = new AoiTable({
    parts,
    countBy: Uint8Array.from(catalog, e => (e.countBy === 'outline' ? 1 : 0)),
    planned: Uint8Array.from(catalog, e => (e.planned ? 1 : 0)),
    keepStart,
    keepIds: Uint32Array.from(keeps.flat()),
    extra: catalog.map(() => null),
    tracks: [],
    groups,
    passthrough: {},
  })

  if (labels.length === 0 && evidence.given.label.length === 0) return { aois, evidence }
  // The strings move to one import record; every given span points into them.
  const record: ImportRecord = { id: evidence.importRecords.length, files: [], format: 'workspace', at: '', labels, declared }
  const label = evidence.given.label.slice()
  evidence.givenSources.forEach((source, index) => {
    const sections = evidence.recordings[source.recording]?.sections ?? []
    for (let k = evidence.given.rowStart[index]; k < evidence.given.rowStart[index + 1]; k++) {
      const s = spanStimulus(sections, evidence.given.startUs[k])
      const to = s >= 0 ? rowLabel[s]?.[label[k]] : undefined
      label[k] = to === undefined || to < 0 ? NONE : to
    }
  })
  return {
    aois,
    evidence: {
      ...evidence,
      importRecords: [...evidence.importRecords, record],
      givenSources: evidence.givenSources.map(source => ({ ...source, importRecord: record.id })),
      given: { ...evidence.given, label },
    },
  }
}

const isList = (value: unknown): value is unknown[] => Array.isArray(value)

/** A v6 AOI table, as a file holds it (checked by the validator only after migration). */
export interface V6AoiTable {
  /** Rows `[originalName, displayedName?, colour?]` per stimulus; a row that is not a list is kept as it is. */
  data: unknown
  /** Display order per stimulus; empty or absent: id order. */
  orderVector?: unknown
}

/**
 * The v6 to v7 catalog. Distinct displayed names in first-seen order, walking
 * the stimuli in `stimulusOrder` and each stimulus's rows in its old display
 * order. Each AOI takes the most common colour of its rows (ties: the first
 * seen; a row without one had the palette colour of its id) and counts by
 * the file's marks. Rows become `[originalName,
 * displayedName]`; a row whose displayed name is empty points at no AOI.
 * `colourChanges` lists the AOIs whose rows had more than one colour.
 */
export function catalogFromV6(
  table: V6AoiTable,
  stimulusOrder: readonly number[]
): { catalog: CatalogEntry[]; rows: (string[] | null)[][]; colourChanges: AoiColourChange[] } {
  const rowsPerStimulus = table.data
  if (!isList(rowsPerStimulus)) return { catalog: [], rows: [], colourChanges: [] }
  const orders = isList(table.orderVector) ? table.orderVector : []

  interface Seen {
    name: string
    /** Colour key (lower case) to its first spelling, count and first sighting. */
    colours: Map<string, { color: string; count: number; first: number }>
  }
  const byName = new Map<string, Seen>()
  let sighting = 0
  const see = (row: unknown, id: number) => {
    if (!isList(row)) return
    const name = writtenName(String(row[1] ?? row[0] ?? ''))
    if (name === '') return
    let seen = byName.get(nameKey(name))
    if (!seen) {
      seen = { name, colours: new Map() }
      byName.set(nameKey(name), seen)
    }
    const color = typeof row[2] === 'string' && row[2] !== '' ? row[2] : aoiColourAt(id)
    const key = color.toLowerCase()
    const known = seen.colours.get(key)
    if (known) known.count++
    else seen.colours.set(key, { color, count: 1, first: sighting })
    sighting++
  }

  const stimuli = [...new Set(stimulusOrder.filter(s => Number.isInteger(s) && s >= 0 && s < rowsPerStimulus.length))]
  for (let s = 0; s < rowsPerStimulus.length; s++) if (!stimuli.includes(s)) stimuli.push(s)
  for (const s of stimuli) {
    const rows = rowsPerStimulus[s]
    if (!isList(rows)) continue
    const stored = orders[s]
    const order = isList(stored)
      ? stored.filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < rows.length)
      : []
    const ids = [...new Set(order)]
    for (let id = 0; id < rows.length; id++) if (!ids.includes(id)) ids.push(id)
    for (const id of ids) see(rows[id], id)
  }

  const catalog: CatalogEntry[] = []
  const colourChanges: AoiColourChange[] = []
  for (const seen of byName.values()) {
    const colours = [...seen.colours.values()].sort((a, b) => a.first - b.first)
    let chosen = colours[0]
    for (const c of colours) if (c.count > chosen.count) chosen = c
    catalog.push({ name: seen.name, color: chosen.color, countBy: 'given' })
    if (colours.length > 1) colourChanges.push({ name: seen.name, color: chosen.color, was: colours.filter(c => c !== chosen).map(c => c.color) })
  }

  // Each row points at its AOI by its written name; a row that is not a list points at none.
  const rows = rowsPerStimulus.map(list =>
    isList(list) ? list.map(row => (isList(row) ? [String(row[0] ?? ''), writtenName(String(row[1] ?? row[0] ?? ''))] : null)) : []
  )
  return { catalog, rows, colourChanges }
}

/** The colour of the AOI a name stands for: the AOI of that name, else the AOI a vendor string of that name counts for; null for none. */
export function aoiColourOfName(table: AoiTable, name: string): string | null {
  let id = table.parts.itemNamed(name)
  if (id === NONE) {
    const part = table.parts.partNamed(PART_FILE, name)
    id = part === NONE ? NONE : table.parts.partItem[part]
  }
  return id !== NONE && table.parts.isItem(id) ? table.parts.itemColor[id] : null
}

/**
 * `incoming`'s AOIs joined into `base`'s: AOIs by name (the base's colour,
 * counting source and place win), parts by kind and name, a part the files
 * map differently getting exceptions on the incoming stimuli (`stim` maps
 * them), so no number changes unasked; recordings added to a study
 * (`incomingDecides` false) follow its parts instead. Outlines ride with their
 * medium (`mediumTo`: NONE leaves them out); where both have a part's outlines
 * on one medium, the base's stay.
 * Groups append under fresh ids; an exact copy is kept once.
 */
export function mergeAoiTables(base: AoiTable, incoming: AoiTable, stim: readonly number[], mediumTo: (medium: number) => number, incomingDecides: boolean): AoiTable {
  const scopes = Array.from({ length: stim.length }, (_, s) => s)
  const { table: parts, itemTo, partTo } = mergeParts(base.parts, incoming.parts, sameNamedPart(base.parts, incoming.parts), s => stim[s] ?? s, scopes, incomingDecides)
  const aois: { id: number; rec: AoiColumns }[] = []
  for (const id of incoming.parts.order) {
    const to = itemTo[id]
    if (to === NONE || base.parts.isItem(to)) continue
    const columns = incoming.columns(id)
    if (columns) aois.push({ id: to, rec: { ...columns, keeps: columns.keeps.map(k => itemTo[k]).filter(k => k !== NONE) } })
  }
  // An incoming part's outlines on a medium come in only where the base has none of that part there.
  const puts = new Map<string, { medium: number; part: number; outlines: Track[] }>()
  for (const row of incoming.tracks) {
    const medium = mediumTo(row.medium)
    const part = partTo[row.part]
    if (part === NONE || medium === NONE) continue
    const [a, b] = pairRange(base.tracks, medium, part)
    if (b > a) continue
    const key = `${medium} ${part}`
    const put = puts.get(key) ?? { medium, part, outlines: [] }
    put.outlines.push(row.outline)
    puts.set(key, put)
  }
  const groups: { id: number; group: StoredSelection<number> }[] = []
  const known = base.groups.map(g => `${g.name}\u0000${[...g.members].sort().join(',')}`)
  let nextId = Math.max(0, ...base.groups.map(g => g.id))
  const taken = new Set(base.groups.map(g => nameKey(g.name)))
  for (const g of incoming.groups) {
    const members = g.members.map(m => itemTo[m]).filter(m => m !== NONE)
    if (known.includes(`${g.name}\u0000${[...members].sort().join(',')}`)) continue
    let name = g.name
    for (let n = 2; taken.has(nameKey(name)); n++) name = `${g.name} (${n})`
    taken.add(nameKey(name))
    nextId++
    groups.push({ id: nextId, group: { id: nextId, name, members } })
  }
  const merged = new AoiTable({ ...base, parts })
  return merged.apply({
    aois,
    tracks: [...puts.values()],
    groups,
  })
}

/** The names of the AOIs the imports' declared vendor strings count for on a stimulus, each once. */
export function declaredAoiNames(aois: AoiTable, evidence: Evidence, stimulus: number): string[] {
  const out = new Set<string>()
  for (const record of evidence.importRecords) {
    const labels = record.labels ?? []
    const pairs = record.declared ?? []
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      if (pairs[i + 1] !== stimulus) continue
      const part = aois.parts.partNamed(PART_FILE, labels[pairs[i]] ?? '')
      const id = part === NONE ? NONE : aois.parts.itemOf(stimulus, part)
      if (id !== NONE && aois.parts.isItem(id)) out.add(aois.parts.itemName[id])
    }
  }
  return [...out]
}

/**
 * The vendor strings each stimulus declares, as rows `[vendor string, AOI
 * name there or '']`, with the file part of each row: the view the Analysis
 * reads and renames (`relabelRows` turns renamed rows back into intents).
 */
export function fileRows(aois: AoiTable, evidence: Evidence, stimuli: number): { rows: string[][][]; parts: number[][] } {
  const rows: string[][][] = Array.from({ length: stimuli }, () => [])
  const parts: number[][] = Array.from({ length: stimuli }, () => [])
  for (const record of evidence.importRecords) {
    const labels = record.labels ?? []
    const pairs = record.declared ?? []
    for (let i = 0; i + 1 < pairs.length; i += 2) {
      const s = pairs[i + 1]
      const part = aois.parts.partNamed(PART_FILE, labels[pairs[i]] ?? '')
      if (part === NONE || s >= stimuli || parts[s].includes(part)) continue
      const id = aois.parts.itemOf(s, part)
      parts[s].push(part)
      rows[s].push([aois.parts.partName[part], aois.parts.isItem(id) ? aois.parts.itemName[id] : ''])
    }
  }
  return { rows, parts }
}
