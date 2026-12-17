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
import { andList } from '../library/format'
import { itemsByCode } from '../variables/column'
import { conflictWords, valueConflicts } from '../variables/edit'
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
  /** What is known about the participants: each variable's values in their order, with who has each. One nobody has a value of is left out. */
  variables: { name: string; values: { value: string; members: string[] }[] }[]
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
 * What `applyAnalysis` reads of an Analysis, any field left out to keep what
 * the dataset has. A metric needs its `baseId` alone: the id defaults to the
 * base id, the label to the id. Variables, selections and the No AOI
 * treatment are made by the operations.
 */
export interface AnalysisInput {
  gazeplotter?: string
  schema?: typeof ANALYSIS_SCHEMA
  /** Conditions read out of names, such as `stimulus: "{task}_{difficulty}"`. */
  design?: StudyDesign
  renames?: Partial<Analysis['renames']>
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

/** The renames a table holds. */
const renamesOf = (rows: Rows = []): Rename[] =>
  rows.flatMap(row => {
    const name = shown(row)
    return row && name !== undefined && name !== row[0] ? [{ from: row[0], to: name }] : []
  })

/** The names in the file that stand under several items of a library, each with the names shown: a rename by name in the file would make them one. */
function sharedFileNames(table: PartTable): Map<string, string[]> {
  const shownAs = new Map<string, Set<string>>()
  for (const row of partRows(table)) if (row && row[1] !== '') shownAs.set(row[0], (shownAs.get(row[0]) ?? new Set()).add(row[1]))
  return new Map([...shownAs].filter(([, names]) => names.size > 1).map(([file, names]) => [file, [...names]]))
}

/** The libraries renamed as a whole, the AOIs aside. */
const RENAMED: readonly LibraryKey[] = ['stimuli', 'participants', 'categories', 'channels']

/** What the Analysis of `data` cannot say of its renames, as lines: recordings of one name in the file shown under several names. */
export function renamesLeftOut(data: DataType): string[] {
  return RENAMED.flatMap(key =>
    [...sharedFileNames(data[key])].map(([file, names]) => `${file} is shown as ${andList(names)}: a rename line cannot tell them apart, so none is written.`)
  )
}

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

/** The Analysis of `data`. */
export function exportAnalysis(data: DataType): Analysis {
  // Each part is renamed to the item it counts for: parts of one name are one item. A name
  // in the file several rows share is written once, or not at all when they are shown apart.
  const renamesOfTable = (key: LibraryKey) => {
    const shared = sharedFileNames(data[key])
    return [...new Map(renamesOf(partRows(data[key])).map(r => [r.from, r])).values()].filter(r => !shared.has(r.from))
  }
  const aois = (): Record<string, Rename[]> => {
    // No prototype: a stimulus may be named `constructor`.
    const out: Record<string, Rename[]> = Object.create(null)
    const keys = stimulusKeys(data.stimuli)
    const rows = fileRows(data.aois, data.evidence, data.stimuli.partIds).rows
    keys.forEach((name, id) => {
      if (!name) return
      const renames = renamesOf(rows[id])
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
    variables: data.participantsVariables.columns.flatMap(column => {
      // In the order of the recordings: the list's own order is no part of an analysis.
      const people = itemsByCode(column, data.participants)
      const values = column.levels.map(level => ({ value: level.name, members: (people.get(level.id) ?? []).map(id => data.participants.itemName[id]) }))
      return values.length > 0 ? [{ name: column.name, values }] : []
    }),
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
 * Replays `analysis` onto `data`: renames by name in the file, then the
 * metric library and the design.
 * A rename says which item a part counts for: items the renames give one
 * name become one, as the app's Join makes them (the item that had the name,
 * else the first in order, takes the others in), and a part renamed apart
 * from its item is made its own. `unmatched` lists everything that was not applied, each as a line
 * a person can act on: a name that found nothing (`no participant p09`), a
 * field this schema does not have (`unknown field renames.aoi`), and a metric
 * this build cannot compute as written (`metric <id>: <reason>`). Those of
 * one name that record on the same stimulus, or have different values of a
 * variable, are not made one, as in the app: listed too, and they keep the
 * names they had.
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
export function applyAnalysis(data: DataType, analysis: AnalysisInput): { data: DataType; unmatched: string[] } {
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
      if (refusal === null && key === 'participants') {
        const conflicts = valueConflicts(next.participantsVariables, table, [{ ids: others, into: keeper }])
        // Each by the name it had: here they are named alike already.
        if (conflicts.length > 0) refusal = conflictWords(conflicts, group.reduce(revert, table))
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
  renameLibrary('channels', renames.events, 'event channel', 'event channels')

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
      metricInstances: metrics,
      ...(analysis.design || data.design ? { design: { ...data.design, ...analysis.design } } : {}),
    },
    unmatched,
  }
}
