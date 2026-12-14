/**
 * The Analysis: everything a workspace adds to raw recordings to turn them
 * into a study's analysis, keyed by name so it replays onto other
 * recordings. It is a pure projection of the dataset, so a workspace file
 * already carries it; `exportAnalysis` reads it out, `applyAnalysis` replays
 * it. Names that fail to match are reported, never guessed.
 */
import { FIXATION_CATEGORY_ID, type DataType, type StoredSelection, type StudyDesign } from '../types'
import { NONE, nameKey, writtenName, type PartTable } from '../parts/table'
import { joinPatch, ownPatch, renamePatch } from '../parts/library'
import { LIBRARIES, type LibraryKey } from '../libraries'
import { CellView } from '../engine/cellView'
import { detectJoinOverlap } from '../library/overlap'
import { fileRows } from '../aois/catalog'
import { planAoi, relabelRows, type AoiIntent } from '../aois/plan'
import { getRecipe } from '$lib/metrics/core/defineMetric'
import { MATRIX_REDUCERS, type LeafProjection } from '$lib/metrics/core/projection'
import { recipeSupports } from '$lib/metrics/core/validation'
import { createMetricInstance, type MetricInstance } from '$lib/metrics/instances'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { plainClone } from '$lib/data/plainClone'

export const ANALYSIS_SCHEMA = 1

/** A name in the source file and the name the analysis uses for it. */
export interface Rename {
  from: string
  to: string
}

/** A named selection and the names of its members. */
export interface Members {
  name: string
  members: string[]
}

export interface Analysis {
  gazeplotter: string
  schema: typeof ANALYSIS_SCHEMA
  /** Conditions read out of names; absent when none is set. */
  design?: StudyDesign
  /**
   * Each from a name in the file (a part) to the name of the item it counts
   * for. AOIs are keyed by stimulus name; event channels are study-wide.
   */
  renames: {
    stimuli: Rename[]
    participants: Rename[]
    categories: Rename[]
    aois: Record<string, Rename[]>
    events: Rename[]
  }
  selections: {
    participants: Members[]
    stimuli: Members[]
    categories: Members[]
    aois: Members[]
    events: Members[]
  }
  noAoi: DataType['noAoiTreatment']
  metrics: MetricInstance[]
}

/**
 * What `applyAnalysis` reads: an Analysis with any field left out (the
 * `schema` too: it is taken to be this build's), so one written by hand
 * states only what it changes. A metric needs its
 * `baseId` alone: the id defaults to the base id, the label to the id. A field
 * left out keeps what the dataset has (its metric library, its selections).
 */
export interface AnalysisInput {
  gazeplotter?: string
  schema?: typeof ANALYSIS_SCHEMA
  /** Conditions read out of names, such as `stimulus: "{task}_{difficulty}"`. */
  design?: StudyDesign
  /** Event channel renames as a list; a list per stimulus key, as 1.11 wrote them, is read for `*` only. */
  renames?: Partial<Omit<Analysis['renames'], 'events'>> & { events?: Rename[] | Record<string, Rename[]> }
  selections?: Partial<Analysis['selections']>
  noAoi?: Partial<Analysis['noAoi']>
  metrics?: (Partial<MetricInstance> & { baseId: string })[]
}

/** A name, or a pattern where `*` stands for any run of characters. */
export const matcher = (pattern: string): ((name: string) => boolean) => {
  if (!pattern.includes('*')) return name => name === pattern
  const parts = pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
  const expression = new RegExp(`^${parts.join('.*')}$`)
  return name => expression.test(name)
}

/** " Did you mean a, b?" for the known names nearest to `key`, else "". */
export function didYouMean(key: string, known: string[]): string {
  const k = key.toLowerCase()
  const distance = (a: string, b: string) => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i)
    for (let i = 1; i <= a.length; i++) {
      const next = [i]
      for (let j = 1; j <= b.length; j++)
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      row = next
    }
    return row[b.length]
  }
  // Nearest first: a name that holds the key or is held by it, then by edits.
  const far = (name: string) => {
    const n = name.toLowerCase()
    return n.includes(k) || k.includes(n) ? 0 : distance(k, n)
  }
  const near = [...new Set(known)].filter(name => far(name) <= 2).sort((a, b) => far(a) - far(b))
  return near.length > 0 ? ` Did you mean ${near.slice(0, 6).join(', ')}?` : ''
}

/** Nearest known names (case-only misses for a pattern), or all when few. */
export function nearOrAll(name: string, known: string[]): string {
  const covers = matcher(name.toLowerCase())
  const cased = name.includes('*') ? known.filter(k => covers(k.toLowerCase())).slice(0, 6) : []
  if (cased.length > 0) return ` Names are case-sensitive: ${cased.join(', ')}.`
  return didYouMean(name, known) || (known.length > 0 && known.length <= 12 ? ` There is ${known.join(', ')}.` : '')
}

/** One of each leaf, with placeholder names: the candidates `recipeSupports` judges. */
const LEAVES: LeafProjection[] = [
  { kind: 'identity-scalar' },
  { kind: 'identity-aoi-vector' },
  { kind: 'identity-category-vector' },
  { kind: 'identity-event-vector' },
  { kind: 'identity-aoi-pair-matrix' },
  { kind: 'identity-participant-pair-matrix' },
  { kind: 'pick-aoi', aoiRef: { by: 'name', name: '<AOI>' } },
  { kind: 'pick-category', categoryName: '<eye-movement type>' },
  { kind: 'pick-event', eventName: '<event channel>' },
  { kind: 'pick-any-fixation' },
  { kind: 'aggregate-aoi', reducer: 'max' },
  { kind: 'aggregate-aoi', reducer: 'min' },
  { kind: 'matrix-diagonal' },
  { kind: 'matrix-row', aoiRef: { by: 'name', name: '<AOI>' } },
  { kind: 'matrix-col', aoiRef: { by: 'name', name: '<AOI>' } },
  { kind: 'matrix-cell', fromAoi: { by: 'name', name: '<AOI>' }, toAoi: { by: 'name', name: '<AOI>' } },
  ...MATRIX_REDUCERS.map(reducer => ({ kind: 'matrix-aggregate' as const, reducer })),
]

/** Every projection a base metric accepts, the default first; `[]` for an unknown id. */
export function acceptedProjections(baseId: string): LeafProjection[] {
  const recipe = getRecipe(baseId)
  return recipe ? LEAVES.filter(leaf => recipeSupports(recipe, leaf) === true) : []
}

type Rows = (string[] | null)[]

/** A row shows its name, or its name in the file until it has one. */
const shown = (row: string[] | null | undefined) => (row ? row[1] || row[0] : undefined)

/**
 * A library read as rows, one per part id: `[name in the file, name of the
 * item it counts for]` (empty for none), null for a part that is gone. What
 * the Analysis and the operations compare, by part.
 */
export const partRows = (table: PartTable): Rows =>
  Array.from({ length: table.partIds }, (_, p) => {
    if (!table.isPart(p)) return null
    const item = table.partItem[p]
    return [table.partName[p], table.isItem(item) ? table.itemName[item] : '']
  })

/**
 * The renames a table holds. With `was`, the same rows as they came before an
 * Analysis was applied: a row that had another name then and has its name in
 * the file again is listed too (`from` and `to` alike), since an Analysis
 * replayed onto that input would otherwise leave the older name standing.
 */
const renamesOf = (rows: Rows = [], was?: Rows): Rename[] =>
  rows.flatMap((row, i) => {
    const name = shown(row)
    return row && name !== undefined && (name !== row[0] || (was?.[i] && shown(was[i]) !== row[0])) ? [{ from: row[0], to: name }] : []
  })

/** The names of the items a selection's rows count for, each once. */
const itemNames = (table: PartTable, rows: readonly number[]): string[] => [
  ...new Set(rows.flatMap(row => (table.isPart(row) && table.isItem(table.partItem[row]) ? [table.itemName[table.partItem[row]]] : []))),
]

/** `data` with AOI intents made through the planner. */
function withAoiIntents(data: DataType, intents: readonly AoiIntent[]): DataType {
  if (intents.length === 0) return data
  const { aois, metricInstances, noAoiTreatment } = planAoi(data, intents).after
  return { ...data, aois, metricInstances, noAoiTreatment }
}

/** The intent that leaves exactly `groups` as the AOI groups. */
function groupsIntent(data: DataType, groups: StoredSelection<string>[]): AoiIntent {
  const kept = new Set(groups.map(g => g.id))
  return { type: 'group.put', put: groups, remove: data.aois.groups.flatMap(g => (kept.has(g.id) ? [] : [g.id])) }
}

/** A selection of names keeps one the app left behind when its AOI was renamed away: not exported. */
const nameMembers = (selections: readonly StoredSelection<string>[] = [], known: ReadonlySet<string | undefined>): Members[] =>
  selections.map(s => ({ name: s.name, members: s.members.filter(name => known.has(name)) }))

/** The names of a library's items. */
const itemNamesOf = (table: PartTable): Set<string | undefined> => new Set(Array.from(table.order, id => table.itemName[id]))

/** The AOI names of the study. */
const aoiNamesOf = (aois: DataType['aois']): Set<string | undefined> => new Set(aois.list.map(entry => entry.name))

/**
 * The key of each stimulus row in the AOI renames: the name shown, or, for
 * one of several rows of one stimulus, its name in the file, which tells
 * them apart (as `file:<name>` where a stimulus is shown under that name).
 */
function stimulusKeys(stimuli: PartTable): (string | undefined)[] {
  const shownStimuli = itemNamesOf(stimuli)
  const fileKey = (file: string) => {
    let key = file
    while (shownStimuli.has(key)) key = `file:${key}`
    return key
  }
  return Array.from({ length: stimuli.partIds }, (_, row) => {
    const item = stimuli.partItem[row]
    if (!stimuli.isItem(item)) return undefined
    return stimuli.partsOf(item).length > 1 ? fileKey(stimuli.partName[row]) : stimuli.itemName[item]
  })
}

/**
 * The Analysis of `data`. `base` is the dataset `data` was made from by
 * applying an Analysis (a workspace that came with names of its own): given
 * it, the export also undoes what of `base` is no longer so, and replayed
 * onto `base` gives `data` again.
 */
export function exportAnalysis(data: DataType, base?: DataType): Analysis {
  // Each part is renamed to the item it counts for: parts of one name are one item.
  const renamesOfTable = (key: LibraryKey) => renamesOf(partRows(data[key]), base ? partRows(base[key]) : undefined)
  const aois = (): Record<string, Rename[]> => {
    // No prototype: a stimulus may be named `constructor`.
    const out: Record<string, Rename[]> = Object.create(null)
    const keys = stimulusKeys(data.stimuli)
    const rows = fileRows(data.aois, data.evidence, data.stimuli.partIds).rows
    const was = base ? fileRows(base.aois, base.evidence, base.stimuli.partIds).rows : undefined
    keys.forEach((name, id) => {
      if (!name) return
      const renames = renamesOf(rows[id] ?? [], was?.[id])
      if (renames.length === 0) return
      const seen = new Set((out[name] ??= []).map(r => r.from))
      out[name].push(...renames.filter(r => !seen.has(r.from)))
    })
    return out
  }
  return {
    gazeplotter: GAZEPLOTTER_VERSION,
    schema: ANALYSIS_SCHEMA,
    renames: {
      stimuli: renamesOfTable('stimuli'),
      participants: renamesOfTable('participants'),
      categories: renamesOfTable('categories'),
      aois: aois(),
      events: renamesOfTable('channels'),
    },
    selections: {
      participants: data.participantsSelections.map(s => ({ name: s.name, members: itemNames(data.participants, s.members) })),
      stimuli: (data.stimuliSelections ?? []).map(s => ({ name: s.name, members: itemNames(data.stimuli, s.members) })),
      categories: (data.categoriesSelections ?? []).map(s => ({ name: s.name, members: itemNames(data.categories, s.members) })),
      aois: nameMembers(data.aois.selections, aoiNamesOf(data.aois)),
      events: nameMembers(data.eventsSelections, itemNamesOf(data.channels)),
    },
    ...(data.design ? { design: { ...data.design } } : {}),
    noAoi: { ...data.noAoiTreatment },
    metrics: plainClone(data.metricInstances),
  }
}

/**
 * Replays `analysis` onto `data`: renames by name in the file, then
 * selections by item name, then the No AOI treatment and the metric library.
 * A rename says which item a part counts for: items the renames give one
 * name become one, as the app's Join makes them (the item that had the name,
 * else the first in order, takes the others in), and a part renamed apart
 * from its item is made its own. `unmatched` lists everything that was not applied, each as a line
 * a person can act on: a name that found nothing (`no participant p09`), a
 * field this schema does not have (`unknown field renames.aoi`), and a metric
 * this build cannot compute as written (`metric <id>: <reason>`). Those of
 * one name that record on the same stimulus are not made one, as in the app:
 * listed too, and they keep the names they had.
 *
 * AOIs that end up sharing a name are one AOI, so renaming several
 * to one name groups them. In a rename's `from`, `*` stands for any run of
 * characters, unless a row has exactly that name; a rename that names its row
 * wins over a pattern. The same holds for the stimulus keys of the
 * per-stimulus tables: `*` is every stimulus, `Map *` those so named, and the
 * list of a stimulus named in full is applied after them.
 *
 * A field left out leaves the dataset as it is.
 */
export function applyAnalysis(
  data: DataType,
  analysis: AnalysisInput,
  /** Selection ids plots still point at, per axis: a new selection never takes one. */
  reserved?: Partial<Record<'participants' | 'stimuli' | 'categories' | 'aois' | 'events', number[]>>
): { data: DataType; unmatched: string[] } {
  const unmatched: string[] = []

  /** Renames `rows` in place and returns the `from`s that named no row. */
  const rename = (rows: Rows, renames: Rename[]): Set<string> => {
    const missed = new Set<string>()
    const named = (from: string) => rows.some(row => row?.[0] === from)
    // Patterns first, so that a rename naming its row has the last word.
    for (const exact of [false, true]) {
      for (const { from, to } of renames) {
        if (named(from) !== exact) continue
        const matches = exact ? (name: string) => name === from : matcher(from)
        let hit = false
        for (const row of rows)
          if (row && matches(row[0])) {
            row[1] = to
            hit = true
          }
        if (!hit) missed.add(from)
      }
    }
    return missed
  }
  const copy = (rows: Rows = []): Rows => rows.map(row => (row ? [...row] : row))
  /** A rename goes from the name in the file; one written from the name a
   *  workspace already gives it is told which name that is. */
  const newNameOf = (from: string, tables: Rows[]) => {
    const matches = matcher(from)
    const sources = [
      ...new Set(
        tables.flatMap(rows => rows ?? []).flatMap(r => {
          const name = shown(r)
          return r && name !== undefined && r[0] !== name && matches(name) ? [r[0]] : []
        })
      ),
    ]
    if (sources.length === 0) return ''
    return `: that is the new name of ${sources.join(', ')}; rename from ${sources.length > 1 ? 'each of them' : sources[0]}`
  }
  /**
   * The renames of a list that can be applied, the others reported: a name
   * renamed twice has no one new name, and the table keeps `No_AOI`,
   * `Outside_Stimulus` and `Any_Fixation` for what lies outside every AOI,
   * off the stimulus, and for the whole.
   */
  const usable = (renames: Rename[], what: string, aois = false): Rename[] => {
    const twice = new Set(renames.map(r => r.from).filter((from, i, all) => all.indexOf(from) !== i))
    for (const from of twice) unmatched.push(`${what} ${from} is renamed twice`)
    const reserved = (to: string) => aois && (to === 'No_AOI' || to === 'Outside_Stimulus' || to === 'Any_Fixation')
    for (const { to } of renames) if (reserved(to)) unmatched.push(`an AOI cannot be named ${to}: the table uses that name`)
    return renames.filter(r => !twice.has(r.from) && !reserved(r.to))
  }

  const renames = analysis.renames ?? {}
  let next: DataType = data

  /**
   * One library renamed: each part a rename names counts for the item of the
   * new name, as the app's commands do it. An item all of whose parts take
   * one name is renamed; a part named apart from its item is made its own;
   * then items of one name are one, the item that had the name before (else
   * the first in order) taking the others in. A join the data refuse (two
   * participants recording on one stimulus) is not made: said, and the
   * items keep the names they had. Fixation keeps its name and parts.
   */
  const renameLibrary = (key: LibraryKey, list: Rename[] = [], what: string, plural: string) => {
    const before = next[key]
    const rows = copy(partRows(before))
    for (const from of rename(rows, usable(list, what))) unmatched.push(`no ${what} ${from}${newNameOf(from, [partRows(before)])}`)
    const target = new Map<number, string>()
    rows.forEach((row, p) => {
      const now = partRows(before)[p]
      if (!row || !now || row[1] === now[1]) return
      const to = writtenName(row[1])
      if (to === '' || to === now[1]) return
      if (key === 'categories' && before.partItem[p] === before.partItem[FIXATION_CATEGORY_ID]) {
        unmatched.push(`${what} ${row[0]} is the reserved baseline type: it keeps its name`)
        return
      }
      target.set(p, to)
    })
    if (target.size === 0) return
    const ids = LIBRARIES[key].ids
    let table = before
    const refused = new Set<string>()
    /** The name an item had before: that of its first part's item. */
    const wasName = (item: number): string => {
      const first = table.partsOf(item)[0]
      return first === undefined ? table.itemName[item] : before.itemName[before.partItem[first]]
    }
    const revert = (t: PartTable, item: number): PartTable => {
      const was = wasName(item)
      return was === t.itemName[item] ? t : t.apply(renamePatch(t, item, was))
    }
    // An item all of whose parts take one name is renamed.
    const renamed = new Set<number>()
    for (const item of before.order) {
      const names = before.partsOf(item).map(p => target.get(p))
      const to = names[0]
      if (to !== undefined && names.every(n => n !== undefined && nameKey(n) === nameKey(to))) {
        table = table.apply(renamePatch(table, item, to))
        renamed.add(item)
      }
    }
    // A part named apart from its item is made its own (renamed, when it is the last left).
    for (const [p, to] of target) {
      if (renamed.has(before.partItem[p])) continue
      const item = table.partItem[p]
      table = table.apply(table.partsOf(item).length > 1 ? ownPatch(table, p, to, ids) : renamePatch(table, item, to))
    }
    // One name, one item.
    const byName = new Map<string, number[]>()
    for (const item of table.order) byName.set(nameKey(table.itemName[item]), [...(byName.get(nameKey(table.itemName[item])) ?? []), item])
    for (const [spelled, group] of byName) {
      if (group.length < 2) continue
      const name = table.itemName[group[0]]
      const had = before.itemNamed(name)
      const anchor = had === NONE ? undefined : before.partsOf(had)[0]
      const keeper = group.find(item => anchor !== undefined && table.partItem[anchor] === item) ?? group[0]
      const others = group.filter(item => item !== keeper)
      const files = () => others.flatMap(item => table.partsOf(item)).sort((x, y) => x - y).map(p => table.partName[p]).join(', ')
      let refusal: string | null = null
      if (key === 'categories' && group.some(item => table.partsOf(item).includes(FIXATION_CATEGORY_ID)))
        refusal = `${plural} ${files()} cannot join ${name}: it is the reserved baseline type; they keep the names they had`
      if (key === 'stimuli' || key === 'participants') {
        const axis = key === 'stimuli' ? 'stimulus' : 'participant'
        const cells = new CellView(next.evidence, key === 'stimuli' ? table : next.stimuli, key === 'participants' ? table : next.participants, next.media)
        if (detectJoinOverlap(cells, axis, keeper, others).length > 0) {
          const overlap = axis === 'participant' ? 'they record on the same stimulus' : 'a participant records on more than one of them'
          refusal =
            `${plural} ${group.flatMap(item => table.partsOf(item)).sort((x, y) => x - y).map(p => table.partName[p]).join(', ')} are not made one ${axis} named ${name}: ${overlap} ` +
            '(one name joins what was split across files, never repeated sessions); they keep the names they had'
        }
      }
      if (refusal === null) {
        table = table.apply(joinPatch(table, others, keeper, ids))
        continue
      }
      unmatched.push(refusal)
      refused.add(spelled)
      for (const item of group) table = revert(table, item)
    }
    // A name given back can meet another: those renamed keep the names they had, until no two share one.
    for (;;) {
      const twice = new Map<string, number[]>()
      for (const item of table.order) twice.set(nameKey(table.itemName[item]), [...(twice.get(nameKey(table.itemName[item])) ?? []), item])
      const alike = [...twice].filter(([, items]) => items.length > 1)
      const changed = alike.flatMap(([, items]) => items.filter(item => table.itemName[item] !== wasName(item)))
      if (changed.length === 0) {
        // Left alike with the names they had: parts of one item, taken apart and given back. They are one again.
        for (const [, items] of alike) {
          const anchor = before.partsOf(before.itemNamed(table.itemName[items[0]]))[0]
          const keeper = items.find(item => anchor !== undefined && table.partItem[anchor] === item) ?? items[0]
          table = table.apply(joinPatch(table, items.filter(item => item !== keeper), keeper, ids))
        }
        break
      }
      for (const [spelled, items] of alike) if (!refused.has(spelled)) unmatched.push(`two ${plural} are left with the name ${table.itemName[items[0]]}, not made one: they keep the names they had`)
      for (const item of changed) table = revert(table, item)
    }
    next = { ...next, [key]: table }
  }

  renameLibrary('stimuli', renames.stimuli, 'stimulus', 'stimuli')
  renameLibrary('participants', renames.participants, 'participant', 'participants')
  renameLibrary('categories', renames.categories, 'eye-movement type', 'eye-movement types')
  // Event channels are study-wide: a list per stimulus key is read for `*` only.
  const events = renames.events
  const eventList = events === undefined ? [] : Array.isArray(events) ? events : Object.entries(events).flatMap(([key, list]) => {
    if (key === '*') return list
    unmatched.push(`event channels are named across every stimulus: the renames in ${key} are not applied; write them for *`)
    return []
  })
  renameLibrary('channels', eventList, 'event channel', 'event channels')

  /**
   * The stimulus rows a key names: those shown under that name; else the one
   * of that name in the file (`file:` in front says so where a stimulus is
   * shown under it too), which is how one of several rows of one stimulus is
   * told apart; else those its pattern covers.
   */
  const stimulusRows = (key: string) => {
    const table = next.stimuli
    const all = Array.from({ length: table.partIds }, (_, row) => row).filter(row => table.isItem(table.partItem[row]))
    const name = (row: number) => table.itemName[table.partItem[row]]
    const tries = [all.filter(row => nameKey(name(row)) === nameKey(key))]
    for (let rest = key; ; rest = rest.slice(5)) {
      tries.push(all.filter(row => table.partName[row] === rest))
      if (!rest.startsWith('file:')) break
    }
    const own = tries.find(ids => ids.length > 0)
    return { ids: own ?? all.filter(row => matcher(key)(name(row))), named: own !== undefined, inFile: own !== undefined && own !== tries[0] }
  }
  // The AOIs by stimulus key, from the widest to the narrowest, so that the
  // list of a stimulus named in full has the last word: `*`, then patterns,
  // then names shown, then names in the file.
  const view = fileRows(next.aois, next.evidence, next.stimuli.partIds)
  const aoiRows = view.rows.map(rows => copy(rows))
  const lists = renames.aois ?? {}
  const resolved = new Map(Object.keys(lists).map(key => [key, stimulusRows(key)] as const))
  const rank = (key: string) => {
    const r = resolved.get(key)
    return r?.inFile ? 3 : r?.named ? 2 : key === '*' ? 0 : 1
  }
  for (const key of [...resolved.keys()].sort((a, b) => rank(a) - rank(b))) {
    const ids = resolved.get(key)?.ids ?? []
    const list = usable(lists[key], `AOI in ${key}:`, true)
    if (ids.length === 0) {
      unmatched.push(`no stimulus ${key}` + (key.startsWith('file:') ? ' (file: is followed by a name in the file)' : ''))
      continue
    }
    // A name is reported when no stimulus under this key has it.
    const missed = ids.map(id => rename((aoiRows[id] ??= []), list))
    for (const { from } of list)
      if (missed.every(set => set.has(from)))
        unmatched.push(`no AOI ${from} in ${key === '*' ? 'any stimulus' : key}` + newNameOf(from, ids.map(id => view.rows[id])))
  }
  // Renamed vendor strings move their parts through the planner, as the app's commands do.
  next = withAoiIntents(next, relabelRows(next, view.parts, aoiRows.map(rows => rows.map(row => (row ? [row[0], writtenName(row[1] ?? '')] : row)))))

  const idsByName = (table: PartTable, names: string[], where: string) =>
    names.flatMap(name => {
      // A name as it is, else a pattern, as everywhere a name is asked for.
      const order = Array.from(table.order)
      const exact = order.filter(id => nameKey(table.itemName[id]) === nameKey(name))
      const ids = exact.length > 0 ? exact : order.filter(id => matcher(name)(table.itemName[id]))
      if (ids.length === 0) unmatched.push(`${where} ${name}`)
      return ids
    })
  const selections = analysis.selections ?? {}
  // Two selections may share a name, as the app allows: which is meant matters
  // only to whoever asks by that name, and is theirs to report.
  const once = (list: Members[], _axis: string) => list
  /**
   * The id of each selection: the one it had, by name, so that a plot showing
   * a selection keeps showing it when another is removed; a new one takes an
   * id past every id it had and every id a plot still points at (`reserved`),
   * as the app's dialogs do: a removed selection's id is never handed on.
   * Two of one name take theirs in order.
   */
  const selectionIds = (had: readonly { id: number; name: string }[] = [], axis: keyof NonNullable<typeof reserved>) => {
    const left = [...had]
    let last = Math.max(0, ...had.map(s => s.id), ...(reserved?.[axis] ?? []))
    return (name: string) => {
      const at = left.findIndex(s => nameKey(s.name) === nameKey(name))
      return at < 0 ? ++last : left.splice(at, 1)[0].id
    }
  }
  const entitySelections = (table: PartTable, list: Members[], axis: 'participants' | 'stimuli' | 'categories', what: string, had?: readonly { id: number; name: string }[]): StoredSelection<number>[] => {
    const idOf = selectionIds(had, axis)
    return once(list, axis).map(s => ({
      id: idOf(s.name),
      name: s.name,
      members: idsByName(table, s.members, `selection ${s.name}: no ${what}`),
    }))
  }
  /** AOIs and event channels are selected by name, across stimuli. */
  const nameSelections = (known: ReadonlySet<string | undefined>, list: Members[], axis: 'aois' | 'events', what: string, had?: readonly { id: number; name: string }[]): StoredSelection<string>[] => {
    const idOf = selectionIds(had, axis)
    return once(list, axis).map(s => {
      const names = s.members.flatMap(name => {
        const found = known.has(name) ? [name] : [...known].filter((k): k is string => k !== undefined && matcher(name)(k))
        if (found.length === 0) unmatched.push(`selection ${s.name}: no ${what} ${name}`)
        return found
      })
      return { id: idOf(s.name), name: s.name, members: [...new Set(names)] }
    })
  }

  // Through the one constructor, so an entry gets resolved params and a
  // default projection. The words that wrote it (parseMetric) already checked it.
  const ids = new Set<string>()
  const metrics =
    analysis.metrics?.flatMap(raw => {
      const id = raw.id || raw.baseId
      if (ids.has(id)) {
        unmatched.push(`metric ${id}: the id is used twice`)
        return []
      }
      ids.add(id)
      const inst = plainClone(raw)
      const made = createMetricInstance({ ...inst, id, label: inst.label ?? id })
      if (!made) unmatched.push(`metric ${id}: no base metric ${raw.baseId}`)
      return made ? [made] : []
    }) ?? data.metricInstances

  return {
    data: {
      ...next,
      participantsSelections: selections.participants
        ? entitySelections(next.participants, selections.participants, 'participants', 'participant', data.participantsSelections)
        : next.participantsSelections,
      stimuliSelections: selections.stimuli
        ? entitySelections(next.stimuli, selections.stimuli, 'stimuli', 'stimulus', data.stimuliSelections)
        : next.stimuliSelections,
      categoriesSelections: selections.categories
        ? entitySelections(next.categories, selections.categories, 'categories', 'eye-movement type', data.categoriesSelections)
        : next.categoriesSelections,
      aois: selections.aois
        ? withAoiIntents(next, [groupsIntent(next, nameSelections(aoiNamesOf(next.aois), selections.aois, 'aois', 'AOI', data.aois.selections))]).aois
        : next.aois,
      eventsSelections: selections.events
        ? nameSelections(itemNamesOf(next.channels), selections.events, 'events', 'event channel', data.eventsSelections)
        : next.eventsSelections,
      noAoiTreatment: { ...data.noAoiTreatment, ...analysis.noAoi },
      metricInstances: metrics,
      ...(analysis.design || data.design ? { design: { ...data.design, ...analysis.design } } : {}),
    },
    unmatched,
  }
}
