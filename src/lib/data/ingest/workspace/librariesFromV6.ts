import { PartTable, nameKey, writtenName } from '$lib/data/parts/table'
import { PART_ROW, relead, type LibraryFile } from '$lib/data/parts/library'
import { CHANNEL_IMPORTED, CHANNEL_INTERVAL, writeLibraryOf, type LibraryKey } from '$lib/data/libraries'
import { EventCellsBuilder, EventStore, coversOf, type EventCells, type EventsForm } from '$lib/data/events/store'
import { EventBufferReader } from '$lib/data/binary/reader.event'
import { RowPairing, RowSource, detectSuffixPair, pairRows, partsNamed, proposePairsBySuffix, writeRecipes, type IntervalDraft, type IntervalRecipe } from '$lib/data/events/intervals'
import { withFreeSuffix } from '$lib/shared/namePattern'
import { settleTwins, type TwinAxis } from '$lib/data/library/twins'
import type { Evidence } from '$lib/data/evidence/types'
import { field, fieldsOf } from '$lib/data/fields'
import { getDefaultCategoryColor } from '$lib/data/engine/utils/interpreters'

/**
 * Version 6 to 7, the named libraries: participants, stimuli and
 * eye-movement types were `[original, displayed, colour]` rows whose items
 * were inferred from equal displayed names, and participant and stimulus
 * merges were a log folded at load. Here, once, that inference and the log
 * become stored membership: rows sharing a displayed name are one item
 * unless they recorded one cell together (the twin rule), and a merged
 * member counts for its representative's item. Event channels were
 * rows per stimulus; they become study-wide parts, one per (kind, original
 * name), counting for the item of their displayed name.
 */


const rowsOf = (value: unknown): (readonly unknown[])[] => (Array.isArray(value) ? value.map(row => (Array.isArray(row) ? row : [])) : [])
const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const ids = (value: unknown): number[] => (Array.isArray(value) ? value.filter((id): id is number => typeof id === 'number' && Number.isInteger(id)) : [])

/** The display order as a full row list: the stored vector, then every row it leaves out. */
function fullOrder(order: unknown, count: number): number[] {
  const out = [...new Set(ids(order))].filter(id => id >= 0 && id < count)
  const listed = new Set(out)
  for (let id = 0; id < count; id++) if (!listed.has(id)) out.push(id)
  return out
}

/** The row's shown name, as written: its displayed name, else its original one. */
const shownOf = (row: readonly unknown[]): string => writtenName(text(row[1]) || text(row[0]))

/** One row library before its twins are settled: its rows, display order and the twin rule's axis. */
interface RowSets {
  rows: (readonly unknown[])[]
  order: number[]
  axis: TwinAxis
}

/**
 * One row library, first half: merged members join their representative
 * (whose name the item takes), and `alone` rows (Fixation) never join. Rows
 * whose shown names are one name (`nameKey`), written alike or apart, are
 * twins: version 6 showed them as one item but kept their recordings per
 * row, so two of them may hold one cell. With `settle` the twin rule
 * decides them (`settleTwins`), else they join here.
 */
function rowSets(container: unknown, merges: readonly { representative: number; members: number[] }[], alone: ReadonlySet<number>, settle: boolean): RowSets {
  const fields = fieldsOf(container)
  const rows = rowsOf(fields?.data)
  const order = fullOrder(fields?.orderVector, rows.length)
  const parent = Int32Array.from(rows, (_, i) => i)
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  // A merge's representative stays the root of its set.
  const named = new Set<number>()
  for (const { representative, members } of merges) {
    if (representative < 0 || representative >= rows.length || alone.has(representative)) continue
    named.add(representative)
    for (const m of members) if (m >= 0 && m < rows.length && !alone.has(m)) parent[find(m)] = find(representative)
  }
  const join = (first: number, row: number) => {
    if (find(row) === find(first)) return
    const [a, b] = [find(first), find(row)]
    // The set holding a merge's representative keeps it as its root.
    if (named.has(b) && !named.has(a)) parent[a] = b
    else parent[b] = a
  }
  const firstNamed = new Map<string, number>()
  const twins: { row: number; into: number }[] = []
  for (const row of order) {
    const shown = shownOf(rows[row])
    if (shown === '' || alone.has(row)) continue
    const first = firstNamed.get(nameKey(shown))
    if (first === undefined) firstNamed.set(nameKey(shown), row)
    else if (settle) twins.push({ row, into: first })
    else join(first, row)
  }
  const item = Uint32Array.from(rows, (_, row) => find(row))
  const name = rows.map((row, i) => shownOf(row) || writtenName(text(row[0])) || `Row ${i + 1}`)
  return { rows, order, axis: { item, name, rowName: rows.map(shownOf), twins } }
}

/**
 * One row library, second half: the table of its items as they stand.
 * Names are given out with the `alone` rows first, so they keep theirs; one
 * of them shown under another's name gets a free suffix. Items are ordered
 * by their first row in the display order.
 */
function rowTable({ rows, order, axis }: RowSets, alone: ReadonlySet<number>, defaultColor: (row: number) => string = () => ''): PartTable {
  const partItem = axis.item
  const itemOrder = [...new Set(order.map(row => partItem[row]))]
  const taken = new Set<string>()
  const itemName: string[] = rows.map(() => '')
  const itemColor: string[] = rows.map(() => '')
  for (const root of [...itemOrder.filter(r => alone.has(r)), ...itemOrder.filter(r => !alone.has(r))]) {
    const base = axis.name[root]
    const name = taken.has(nameKey(base)) ? withFreeSuffix(base, n => taken.has(nameKey(n))) : base
    taken.add(nameKey(name))
    itemName[root] = name
    itemColor[root] = typeof rows[root][2] === 'string' ? text(rows[root][2]) : defaultColor(root)
  }
  return relead(
    new PartTable({
      itemName,
      itemColor,
      order: Uint32Array.from(itemOrder),
      partKind: new Uint8Array(rows.length).fill(PART_ROW),
      partName: rows.map(row => writtenName(text(row[0]))),
      partItem,
      except: new Uint32Array(0),
    })
  )
}

/** The merges of one axis in a version 6 log: each representative and its members. */
function mergesOf(log: unknown, axis: 'stimulus' | 'participant'): { representative: number; members: number[] }[] {
  if (!Array.isArray(log)) return []
  return log.flatMap(entry => {
    const f = fieldsOf(entry)
    if (!f || f.op !== 'merge' || f.axis !== axis || typeof f.representativeId !== 'number') return []
    const members = Array.isArray(f.members) ? f.members.flatMap(m => ids([fieldsOf(m)?.id])) : []
    return [{ representative: f.representativeId, members }]
  })
}

/** Whether two interval cells hold the same intervals: starts equal, durations equal to Float32 precision of the times. */
function sameIntervals(a: EventCells, b: EventCells): boolean {
  if (a.part.length !== b.part.length || a.occurrences.length !== b.occurrences.length) return false
  for (let c = 0; c < a.part.length; c++) if (a.stimulus[c] !== b.stimulus[c] || a.participant[c] !== b.participant[c] || a.start[c + 1] !== b.start[c + 1]) return false
  for (let i = 0; i < a.occurrences.length; i += 2) {
    const start = a.occurrences[i]
    if (start !== b.occurrences[i]) return false
    const tolerance = (Math.abs(start) + Math.abs(a.occurrences[i + 1])) * 2 ** -22
    if (Math.abs(a.occurrences[i + 1] - b.occurrences[i + 1]) > tolerance) return false
  }
  return true
}

/**
 * A version 6 interval channel held only its occurrences, not what it was
 * made from. Its recipe is the pair whose keep-first pairing gives exactly
 * the stored intervals; null when none does, so opening an old workspace
 * never changes its counts. Tried first: the pairs the study's name endings
 * propose (`-0` and `-1`, either way round) named like the channel, then any
 * two imported channels named the channel plus an ending, then the other
 * proposals.
 */
function inferRecipe(table: PartTable, part: number, stored: EventCells, imported: EventBufferReader, candidates: readonly IntervalDraft[], sourceNames: readonly string[]): IntervalRecipe | null {
  const names = new Set([nameKey(table.partName[part]), nameKey(table.itemName[table.partItem[part]] ?? '')])
  const named = candidates.filter(c => names.has(nameKey(c.name)))
  const stemmed = sourceNames.filter(n => [...names].some(stem => stem !== '' && nameKey(n).startsWith(stem) && nameKey(n) !== stem))
  const proposed = new Set(named.map(c => `${nameKey(c.startName)}\u0000${nameKey(c.endName)}`))
  const byStem = stemmed.flatMap(a => stemmed.filter(b => b !== a && !proposed.has(`${nameKey(a)}\u0000${nameKey(b)}`)).map(b => ({ name: a, startName: a, endName: b })))
  // A channel with no interval is remade only by a pair named like it.
  const tried = stored.part.length === 0 ? [...named, ...byStem] : [...named, ...byStem, ...candidates.filter(c => !names.has(nameKey(c.name)))]
  const source = new RowSource(imported)
  const pairing = new RowPairing()
  for (const draft of tried) {
    const made = new EventCellsBuilder()
    pairRows(source, partsNamed(table, draft.startName), partsNamed(table, draft.endName), imported.stimuliCount, imported.participantCount, pairing, (s, p) => {
      for (let i = 0; i < pairing.pairCount; i++) made.add(s, part, p, pairing.pairs[i * 2], pairing.pairs[i * 2 + 1] - pairing.pairs[i * 2])
    })
    if (sameIntervals(made.build(), stored)) return { start: draft.startName, end: draft.endName }
  }
  return null
}

/**
 * The channels, their interval recipes and the imported occurrences, with
 * a note per channel shown under two names and per interval channel kept
 * as it was stored. The imported channels' occurrences are the store's one
 * entry. An interval channel whose recipe reproduces its stored intervals
 * exactly becomes that recipe (its occurrences derive again on load); any
 * other stays as imported durations, frozen.
 */
function channelTable(eventData: unknown, stimuli: number): { file: LibraryFile & { recipes: [number, string, string][] }; events: EventsForm; notes: string[] } {
  const fields = fieldsOf(eventData)
  const defs = Array.isArray(fields?.data) ? fields.data : []
  const orders = Array.isArray(fields?.orderVector) ? fields.orderVector : []
  const nested: unknown[] = Array.isArray(fields?.events) ? fields.events : []
  const itemName: string[] = []
  const itemColor: string[] = []
  const items = new Map<string, number>()
  const partKind: number[] = []
  const partName: string[] = []
  const partItem: number[] = []
  const parts = new Map<string, number>()
  const twoNames = new Set<string>()
  const perStimulus: Map<number, number[][]>[] = []
  for (let s = 0; s < Math.max(stimuli, defs.length); s++) {
    const rows = rowsOf(defs[s])
    const stimulusEvents = nested[s]
    const buffers: unknown[] = Array.isArray(stimulusEvents) ? stimulusEvents : []
    const on = new Map<number, number[][]>()
    for (const c of fullOrder(orders[s], rows.length)) {
      const row = rows[c]
      const original = writtenName(text(row[0]))
      if (original === '') continue
      const kind = row[3] === 'interval' ? CHANNEL_INTERVAL : CHANNEL_IMPORTED
      const shown = shownOf(row) || original
      const key = `${kind}\u0000${original}`
      let part = parts.get(key)
      if (part === undefined) {
        let item = items.get(nameKey(shown))
        if (item === undefined) {
          item = itemName.length
          items.set(nameKey(shown), item)
          itemName.push(shown)
          itemColor.push(text(row[2]) || '#888888')
        }
        part = partName.length
        parts.set(key, part)
        partKind.push(kind)
        partName.push(original)
        partItem.push(item)
      } else if (nameKey(itemName[partItem[part]]) !== nameKey(shown)) twoNames.add(original)
      const raw = buffers[c]
      const cell: unknown[] = Array.isArray(raw) ? raw : []
      const byParticipant = cell.map(b => (Array.isArray(b) ? b.filter((n): n is number => typeof n === 'number') : []))
      const known = on.get(part)
      if (!known) on.set(part, byParticipant)
      else byParticipant.forEach((b, p) => (known[p] = [...(known[p] ?? []), ...b]))
    }
    perStimulus.push(on)
  }
  const tableOf = (kinds: readonly number[], names: readonly string[]) =>
    new PartTable({
      itemName,
      itemColor,
      order: Uint32Array.from(itemName, (_, i) => i),
      partKind: Uint8Array.from(kinds),
      partName: [...names],
      partItem: Uint32Array.from(partItem),
      except: new Uint32Array(0),
    })
  const first = tableOf(partKind, partName)
  const importedCells = new EventCellsBuilder()
  const intervalCells = new Map<number, EventCellsBuilder>()
  perStimulus.forEach((on, s) => {
    for (const [part, buffers] of on) {
      let into = importedCells
      if (partKind[part] === CHANNEL_INTERVAL) {
        into = intervalCells.get(part) ?? new EventCellsBuilder()
        intervalCells.set(part, into)
      }
      buffers.forEach((run, p) => into.addRun(s, part, p, run))
    }
  })
  // The imports as they count, and the pairs the endings of their names propose.
  const imported = importedCells.build()
  let participants = 0
  for (const on of perStimulus) for (const buffers of on.values()) participants = Math.max(participants, buffers.length)
  const reader = new EventBufferReader(new EventStore([{ ...imported, id: 0, covers: new Uint32Array(0) }]).current(perStimulus.length, participants))
  const sourceNames = Array.from(first.order)
    .filter(item => first.partsOf(item).some(p => partKind[p] === CHANNEL_IMPORTED))
    .map(item => itemName[item])
  const ending = detectSuffixPair(sourceNames)
  const candidates = ending
    ? [...proposePairsBySuffix(sourceNames, ending.startSuffix, ending.endSuffix).proposals, ...proposePairsBySuffix(sourceNames, ending.endSuffix, ending.startSuffix).proposals]
    : []
  const recipes = new Map<number, IntervalRecipe>()
  const frozen = new EventCellsBuilder()
  const kinds = [...partKind]
  const names = [...partName]
  const notes = [...twoNames].map(name => `The event ${name} was shown under different names on different stimuli; it now has one name on every stimulus.`)
  for (let part = 0; part < kinds.length; part++) {
    if (kinds[part] !== CHANNEL_INTERVAL) continue
    const stored = (intervalCells.get(part) ?? new EventCellsBuilder()).build()
    const recipe = inferRecipe(first, part, stored, reader, candidates, sourceNames)
    if (recipe) {
      recipes.set(part, recipe)
      continue
    }
    // Kept as imported durations: a part of that kind and name already there gets a free name.
    kinds[part] = CHANNEL_IMPORTED
    const taken = (n: string) => names.some((other, q) => q !== part && kinds[q] === CHANNEL_IMPORTED && other === n)
    if (taken(names[part])) names[part] = withFreeSuffix(names[part], taken)
    for (let c = 0; c < stored.part.length; c++) frozen.addRun(stored.stimulus[c], part, stored.participant[c], stored.occurrences.subarray(stored.start[c], stored.start[c + 1]))
    notes.push(`The event ${itemName[partItem[part]]} keeps its saved occurrences: its start and end events do not remake them.`)
  }
  const { file, partAt } = writeLibraryOf('channels', tableOf(kinds, names))
  const entry = new EventCellsBuilder()
  for (const cells of [imported, frozen.build()])
    for (let c = 0; c < cells.part.length; c++) entry.addRun(cells.stimulus[c], cells.part[c], cells.participant[c], cells.occurrences.subarray(cells.start[c], cells.start[c + 1]))
  // The old file holds no better evidence of what its imports read than the participants its event cells name.
  const covers = coversOf([imported, ...[...intervalCells.values()].map(b => b.build())].flatMap(cells => Array.from(cells.participant)))
  const store = new EventStore(entry.empty ? [] : [{ ...entry.build(), id: 0, covers }])
  const events = store.form(part => partAt[part] ?? -1, true)
  return { file: { ...file, recipes: writeRecipes(recipes, partAt) }, events, notes }
}

const refuse = (what: string): never => {
  throw new Error(`Invalid workspace file: ${what}`)
}
const isRow = (row: unknown): boolean => Array.isArray(row) && row.length > 0 && row.every(cell => typeof cell === 'string')
const isList = (value: unknown): boolean => value == null || Array.isArray(value)

/** Refuses rows that are not name rows before anything reads them; a container left out is the validator's to refuse. */
function checkRows(payload: Record<string, unknown>): void {
  for (const key of ['stimuli', 'participants', 'categories']) {
    if (payload[key] === undefined) continue
    const container = fieldsOf(payload[key])
    if (!container) refuse(`${key} is not an object`)
    const data = container?.data
    if (!Array.isArray(data) || !data.every(isRow)) refuse(`${key}.data is not a list of name rows`)
  }
  if (payload.eventData == null) return
  const ed = fieldsOf(payload.eventData)
  if (!ed) refuse('eventData is not an object')
  const data = ed?.data
  if (data != null && !(Array.isArray(data) && data.every(list => Array.isArray(list) && list.every(isRow)))) refuse('eventData.data is not a list of channel rows per stimulus')
  const events = ed?.events
  const nested = (value: unknown, depth: number): boolean => (depth === 0 ? isList(value) : Array.isArray(value) && value.every(v => nested(v, depth - 1)))
  if (events != null && !nested(events, 3)) refuse('eventData.events is not a list of event buffers per stimulus, channel and participant')
}

/** Whether the payload's evidence is the store the migration made (else the validator refuses it later). */
const isEvidence = (value: unknown): value is Evidence =>
  Array.isArray(field(value, 'recordings'))

/**
 * Replaces the version 6 rows, event data and merge log of `payload` with
 * the four libraries' file forms and the event store's. Returns what reads
 * differently (`notes`) and the twin rule's joins and renames (`report`,
 * for the open report only).
 */
export function migrateLibraries(payload: Record<string, unknown>): { notes: string[]; report: string[] } {
  checkRows(payload)
  const merges = payload.merges
  const evidence = payload.evidence
  const settle = isEvidence(evidence)
  const stimulusSets = rowSets(payload.stimuli, mergesOf(merges, 'stimulus'), new Set(), settle)
  const participantSets = rowSets(payload.participants, mergesOf(merges, 'participant'), new Set(), settle)
  const report = settle ? settleTwins(evidence, stimulusSets.axis, participantSets.axis) : []
  const stimuli = rowTable(stimulusSets, new Set())
  const participants = rowTable(participantSets, new Set())
  // A row without a colour took its type's default by row id when read (1.11 and before).
  const categories = rowTable(rowSets(payload.categories, [], new Set([0]), false), new Set([0]), getDefaultCategoryColor)
  const channels = channelTable(payload.eventData, stimuli.partIds)
  const write = (key: LibraryKey, table: PartTable) => {
    if (payload[key] !== undefined) payload[key] = writeLibraryOf(key, table).file
  }
  write('stimuli', stimuli)
  write('participants', participants)
  write('categories', categories)
  payload.channels = channels.file
  payload.events = channels.events
  delete payload.eventData
  delete payload.merges
  return { notes: channels.notes, report }
}
