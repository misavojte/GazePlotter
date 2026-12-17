/**
 * Operations: the analysis of a study as lines of text, in the app's own words.
 *
 *   rename aois 'Logo *' Logo [in 'Map *']        (renaming to one name merges)
 *   variable Group control = P01 P02              (these participants get the value; others keep theirs)
 *   selection participants Experts = P03 P07       (makes the selection, or replaces the one of that name)
 *   design stimuli = {task}_{difficulty}
 *   metric medianFixation = fixationDuration of any fixation stat median across mean
 *   noaoi = 'No AOI' #cccccc
 *   screen = 1920 x 1080 px, 53.1 x 29.9 cm, 60 cm
 *   placement of * = fitted
 *   remove selection participants Experts          (remove metric <id>, remove design stimuli)
 *
 * One shape: `<noun> <key> = <definition>` defines a thing, or replaces the
 * one of that key; `remove <noun> <key>` removes it; `rename` gives a name.
 * The first `=` that stands alone ends the key. One line is one change and
 * says what it did, or why it could not. Lines replay in order onto any
 * recordings, so a list of them is the analysis; the app writes the same
 * lines (`analysisToOperations`). Each line compiles to the input of
 * `applyAnalysis`, the one place that changes a dataset, but for the AOI
 * decisions: those lines become intents of the AOI planner
 * (`$lib/data/aois/plan`), as the app's commands do. Each line has
 * a normal form, written out in full (defaults, units, quoting): that is
 * what a study's history keeps to replay. `OPERATIONS` is the table the
 * parser, `help operations` and every list of verbs read.
 */
import type { DataType, StoredSelection } from '../types'
import { applyAnalysis, didYouMean, matcher, nearOrAll, partRows, type Analysis, type AnalysisInput } from './analysis'
import { absentNames, editSelections, nameMembers, rowMembers, type SelectionMembers } from '$lib/data/library/selectionEdit'
import { nameKey, type PartTable } from '$lib/data/parts/table'
import { columnNamed, isNoValue, valueAt, valueKey, type Column } from '../variables/column'
import { editColumns, noValueWords, type ColumnEdit } from '../variables/edit'
import { listMetrics } from '$lib/metrics/core/defineMetric'
import { namedReferences } from '$lib/metrics/core/projection'
import { METRIC_GRAMMAR, parseMetric, printMetric } from './metricWords'
import { plainClone } from '$lib/data/plainClone'
import { planAoi, relabelRows, type AoiIntent, type AoiPlan } from '../aois/plan'
import { fileRows } from '../aois/catalog'
import { countText } from '$lib/shared/format'
import { quote, tokens, words, type Tok } from './words'
import { CLASSIFICATION_GRAMMAR, classificationLine, parseClassification } from './classificationWords'
import { gazeSources } from '../media/screens'
import { applyCoordinates, applyPlacement, applyScreen, COORDINATES_GRAMMAR, itemsNamed, PLACEMENT_GRAMMAR, SCREEN_GRAMMAR, surfaceLines } from './surfaceOperations'
import { CLASSIFIERS, categoryPatch, sameRows, settingRefusal } from '../eyeMovements/methods'
import { withoutDerivedRows } from '../evidence/derivedRows'

export { words }

export const AXES = ['stimuli', 'participants', 'categories', 'aois', 'events'] as const
type Axis = (typeof AXES)[number]

const NOUN: Record<Axis, string> = {
  stimuli: 'stimuli',
  participants: 'participants',
  categories: 'eye-movement types',
  aois: 'AOIs',
  events: 'event channels',
}

const SINGULAR: Record<Axis, string> = {
  stimuli: 'stimulus',
  participants: 'participant',
  categories: 'eye-movement type',
  aois: 'AOI',
  events: 'event channel',
}

/** What one operation did: the study after it, what could not be done, and what was. */
export interface Applied {
  data: DataType
  /** Why it could not be done, in whole or in part. */
  unmatched: string[]
  /** What it did, in a few words; empty when it did nothing. */
  said: string
  /** The line in its normal form, written out in full; empty when it could not be done. */
  normal: string
  /** For a line that changes the AOI decisions: the planner's plan of it, made on the study before the line. */
  aoi?: AoiPlan
}

/** One verb: how help shows it, and how a line of it is done. */
interface Verb {
  verb: string
  grammar: string
  does: string
  examples: readonly string[]
  /** The change a line makes; `toks` are its words after the verb. */
  apply: (data: DataType, toks: Tok[], line: string, reserved?: Reserved) => Applied
}

/** Selection ids plots still point at, per axis: a new selection never takes one. */
export type Reserved = Partial<Record<Axis, number[]>>

/** The lines of a text of operations: blank lines and `#` comments left out. */
export const operationLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '' && !line.startsWith('#'))

const shown = (row: string[] | null | undefined) => (row ? row[1] || row[0] : undefined)

/** The vendor strings each stimulus declares, as `[string, AOI name there]` rows. */
const aoiRowsOf = (data: DataType) => fileRows(data.aois, data.evidence, data.stimuli.partIds).rows

/** The library behind an axis other than the AOIs. */
const LIBRARY_OF = { stimuli: 'stimuli', participants: 'participants', categories: 'categories', events: 'channels' } as const

/** An axis's rows per stimulus: one list of parts for a library, the vendor strings of each stimulus for the AOIs. */
const rowsOf = (data: DataType, axis: Axis): (string[] | null)[][] => (axis === 'aois' ? aoiRowsOf(data) : [partRows(data[LIBRARY_OF[axis]])])

/** The names shown of an axis, as [stimulus, row, name]. */
function names(data: DataType, axis: Axis): [number, number, string | undefined][] {
  return rowsOf(data, axis).flatMap((rows, s) => rows.map((row, i) => [s, i, shown(row)] as [number, number, string | undefined]))
}

/** The rows of an axis with their name in the file and the name shown; `s` is the stimulus of an AOI. */
function entries(data: DataType, axis: Axis) {
  return rowsOf(data, axis).flatMap((rows, s) =>
    rows.flatMap((row, r) => {
      const name = shown(row)
      return row && name !== undefined ? [{ s, r, file: row[0], shown: name }] : []
    })
  )
}

type Entry = ReturnType<typeof entries>[number]

/**
 * A rename's `from` as the names it means: the names shown now (what
 * `inspect` lists, so renames chain), else the names in the file; `file:`
 * asks for a name in the file. Returns the renames by name in the file that
 * `applyAnalysis` takes, `null` to apply the line as written (a name in the
 * file, or a name shown that is still its name in the file), or why it is
 * unclear: a name shown for some rows and in the file of others, or a name
 * shown whose name in the file is shown under another name too.
 */
function renamesFor(data: DataType, axis: Axis, from: string, to: string, inKey: string | undefined): AnalysisInput['renames'] | string | null {
  if (from.startsWith('file:')) return { [axis]: axis === 'aois' ? { [inKey ?? '*']: [{ from: from.slice(5), to }] } : [{ from: from.slice(5), to }] }
  const stimuli = data.stimuli
  const stimulusName = (s: number) => (stimuli.isItem(stimuli.partItem[s]) ? stimuli.itemName[stimuli.partItem[s]] : '')
  // The stimuli `in` names, as the Analysis reads its keys: shown, in the file, or a pattern.
  const covered = (s: number) =>
    inKey === undefined || inKey === '*' || stimulusName(s) === inKey || stimuli.partName[s] === inKey.replace(/^file:/, '') || matcher(inKey)(stimulusName(s))
  const scoped = axis === 'aois'
  const all = entries(data, axis).filter(e => !scoped || covered(e.s))
  const pick = (name: (e: Entry) => string) => {
    const exact = all.filter(e => name(e) === from)
    return exact.length > 0 ? exact : all.filter(e => matcher(from)(name(e)))
  }
  const byShown = pick(e => e.shown)
  if (!scoped) {
    const files = new Set(byShown.map(e => e.file))
    const meantRows = new Set(byShown.map(e => e.r))
    const other = all.find(e => files.has(e.file) && !meantRows.has(e.r))
    if (other) return `${from} and ${other.shown} are both ${other.file} in the file: a rename line cannot tell them apart. Rename them in the app.`
  }
  if (byShown.every(e => e.shown === e.file)) return null
  const key = (e: Entry) => `${e.s}:${e.r}`
  const meant = new Set(byShown.map(key))
  const apart = pick(e => e.file).filter(e => !meant.has(key(e)))
  if (apart.length > 0) {
    const list = (hits: Entry[], what: (e: Entry) => string) => [...new Set(hits.map(what))].slice(0, 4).join(', ')
    // Each way out is a line that works: by the names in the file, which are not unclear.
    const first = [...new Set(byShown.map(e => quote(`file:${e.file}`)))]
    return (
      `${from} is the name shown for ${list(byShown, e => e.file)} and the name in the file of ${list(apart, e => `${e.file} (shown ${e.shown})`)}: ` +
      `write ${first.slice(0, 4).join(', ')}${first.length > 1 ? ' (a line each)' : ''} for the first, ${quote(`file:${from}`)} for the second`
    )
  }
  const sources = (hits: Entry[]) => [...new Set(hits.map(e => e.file))].map(file => ({ from: file, to }))
  if (!scoped) return { [axis]: sources(byShown) }
  // Each stimulus by the name it is shown under, which covers every row of it.
  const per: Record<string, { from: string; to: string }[]> = Object.create(null)
  for (const s of new Set(byShown.map(e => e.s))) {
    const list = (per[stimulusName(s)] ??= [])
    for (const r of sources(byShown.filter(e => e.s === s))) if (!list.some(x => x.from === r.from)) list.push(r)
  }
  return { [axis]: per }
}

const isAxis = (word: string | undefined): word is Axis => AXES.includes(word as Axis)
const badAxis = (word: string | undefined, known: readonly string[] = AXES) =>
  `${word === undefined ? 'which axis?' : `no axis ${word}.${didYouMean(word, [...known])}`} It is one of ${known.join(', ')}.`

/** A `=` written as a word of its own: it ends the key of a definition. */
const isEquals = (t: Tok | undefined) => !!t && !t.quoted && t.text === '='

/** Why a metric names something these data lack (an AOI, an eye-movement type, an event channel), or nothing. A name some stimulus has is enough. */
function unknownReference(data: DataType, entry: NonNullable<AnalysisInput['metrics']>[number]): string | undefined {
  if (!entry.projection) return undefined
  const tables: Record<'AOI' | 'eye-movement type' | 'event channel', readonly (string | undefined)[]> = {
    AOI: data.aois.list.map(entry => entry.name),
    'eye-movement type': Array.from(data.categories.order, id => data.categories.itemName[id]),
    'event channel': Array.from(data.channels.order, id => data.channels.itemName[id]),
  }
  for (const { what, name } of namedReferences(entry.projection)) {
    // A type and a channel are compared trimmed, an AOI as written.
    const trim = what !== 'AOI'
    const known = [...new Set(tables[what].filter((n): n is string => !!n).map(n => (trim ? n.trim() : n)))]
    if (known.includes(trim ? name.trim() : name)) continue
    return `no ${what} ${name}.${nearOrAll(name, known)}`
  }
  return undefined
}

/** A design pattern as written: bare when its words read back as it is, else quoted. */
function patternWord(pattern: string): string {
  try {
    const toks = tokens(pattern)
    if (toks.length > 0 && toks.every(t => !t.quoted) && toks.map(t => t.text).join(' ') === pattern) return pattern
  } catch {
    // an unclosed quote in it: quoted below
  }
  return quote(pattern)
}

/** The line of a design pattern, as it is written back and quoted in messages. */
export const designLine = (pattern: string) => `design stimuli = ${patternWord(pattern)}`

/** The definition after `=`: one quoted word as it is, else the words joined by a space. */
const definition = (toks: Tok[]) => (toks.length === 1 && toks[0].quoted ? toks[0].text : toks.map(t => t.text).join(' '))

const selectionLine = (axis: string, name: string, members: string[]) =>
  `selection ${axis} ${quote(name)} =${members.map(m => ` ${quote(m)}`).join('')}`

/**
 * Applies `input` to `data`, as a line that `said` what it did and is kept as
 * `normal`. A line is done whole or not at all: with any part not applied the
 * study stays as it was, so its history replays to what it holds.
 */
function done(data: DataType, input: AnalysisInput, said: (after: DataType) => string, normal: string): Applied {
  try {
    const applied = applyAnalysis(data, input)
    if (applied.unmatched.length > 0) return { data, unmatched: applied.unmatched, said: '', normal: '' }
    return { data: applied.data, unmatched: [], said: said(applied.data), normal }
  } catch (error) {
    // Anything it cannot do whole: the line is not done.
    return fail(data, error instanceof Error ? error.message.replace(/^Analysis: /gm, '') : String(error))
  }
}

const fail = (data: DataType, why: string): Applied => ({ data, unmatched: [why], said: '', normal: '' })

/** Makes AOI intents on `data` through the planner, as the app's commands do; a line it refuses is not done. */
function planned(data: DataType, intents: AoiIntent[], said: (after: DataType) => string, normal: string): Applied {
  try {
    const plan = planAoi(data, intents)
    const { aois, metricInstances, noAoiTreatment } = plan.after
    const after: DataType = { ...data, aois, metricInstances, noAoiTreatment }
    return { data: after, unmatched: [], said: said(after), normal, aoi: plan }
  } catch (error) {
    return fail(data, error instanceof Error ? error.message.replace(/^AOI change refused: /, '') : String(error))
  }
}

/** An AOI selection, made or replaced in place; or removed: a group of the AOI planner. */
function selectAois(data: DataType, name: string, members: string[] | null, normal: string, reserved?: Reserved): Applied {
  const groups = data.aois.selections ?? []
  const existing = groups.find(g => g.name === name)
  if (members === null) {
    if (!existing) return fail(data, `no aois selection ${name}.${didYouMean(name, groups.map(g => g.name)) || (groups.length === 0 ? ' There are none.' : '')}`)
    return planned(data, [{ type: 'group.put', put: [], remove: [existing.id] }], () => 'removed', normal)
  }
  // A member is an AOI name as it is, else a pattern over the AOI names.
  const known = data.aois.list.map(entry => entry.name)
  const missing: string[] = []
  const names = members.flatMap(member => {
    const found = known.includes(member) ? [member] : known.filter(k => matcher(member)(k))
    if (found.length === 0) missing.push(`selection ${name}: no AOI ${member}`)
    return found
  })
  if (missing.length > 0) return { data, unmatched: missing, said: '', normal: '' }
  // A new selection takes an id past every one it had and every one a plot still points at.
  const id = existing?.id ?? Math.max(0, ...groups.map(g => g.id), ...(reserved?.aois ?? [])) + 1
  const unique = [...new Set(names)]
  return planned(
    data,
    [{ type: 'group.put', put: [{ id, name, members: unique }], remove: [] }],
    () => `${existing ? 'replaced' : 'made'}, ${countText(unique.length, SINGULAR.aois, NOUN.aois)}`,
    normal
  )
}

// ── Variables of the participants ────────────────────────────────────────────

/** Changes the variables as the app does. `said`: what it did, where the change does not say more itself ("2 joined control"). */
function editVariables(data: DataType, edits: readonly ColumnEdit[], said: string, normal: string): Applied {
  const edited = editColumns(data.participantsVariables, edits, data.participants, data.participantsSelections.map(selection => selection.name))
  if (!edited.ok) return fail(data, edited.reason)
  return { data: { ...data, participantsVariables: edited.columns }, unmatched: [], said: edited.said?.replace(/\.$/, '') ?? said, normal }
}

/** A variable by its name, or why there is none. */
function variableNamed(data: DataType, name: string): Column | string {
  const { columns } = data.participantsVariables
  const names = columns.map(column => column.name)
  return columnNamed(columns, name) ?? `no variable ${name}.${nearOrAll(name, names)}${names.length === 0 ? ' There are none.' : ''}`
}

/** The participants a line names, given one text as the value of `variable`; with no text, cleared. */
function giveValue(data: DataType, variable: string, value: string, written: readonly string[], normal: string): Applied {
  const people = itemsNamed(data.participants, written, 'participant')
  if ('missing' in people) return { data, unmatched: people.missing.map(why => `variable ${variable}: ${why}`), said: '', normal: '' }
  const said = countText(people.ids.length, SINGULAR.participants, NOUN.participants)
  return editVariables(data, [{ kind: 'set', variable, values: people.ids.map(item => ({ item, value })) }], value === '' ? `cleared for ${said}` : said, normal)
}

const variableLine = (name: string, value: string, members: readonly string[]) => `variable ${quote(name)} ${quote(value)} =${members.map(m => ` ${quote(m)}`).join('')}`

const pointer = (verb: string) => ` (help operations ${verb})`

/** A selection, made or replaced in place; or removed. */
function select(data: DataType, axis: Axis, name: string, members: string[] | null, normal: string, reserved?: Reserved): Applied {
  switch (axis) {
    case 'aois':
      return selectAois(data, name, members, normal, reserved)
    case 'participants':
      return selectIn(data, axis, name, members, normal, reserved, { table: data.participants, stored: data.participantsSelections, how: rowMembers(data.participants), put: list => ({ ...data, participantsSelections: list }), taken: data.participantsVariables.columns.map(column => column.name) })
    case 'stimuli':
      return selectIn(data, axis, name, members, normal, reserved, { table: data.stimuli, stored: data.stimuliSelections ?? [], how: rowMembers(data.stimuli), put: list => ({ ...data, stimuliSelections: list }) })
    case 'categories':
      return selectIn(data, axis, name, members, normal, reserved, { table: data.categories, stored: data.categoriesSelections ?? [], how: rowMembers(data.categories), put: list => ({ ...data, categoriesSelections: list }) })
    case 'events':
      return selectIn(data, axis, name, members, normal, reserved, { table: data.channels, stored: data.eventsSelections ?? [], how: nameMembers(data.channels), put: list => ({ ...data, eventsSelections: list }) })
  }
}

/** Where a library other than the AOIs keeps its saved selections, stored as the app stores them. */
interface SelectionStore<M> {
  table: PartTable
  stored: readonly StoredSelection<M>[]
  how: SelectionMembers<M>
  put: (list: StoredSelection<M>[]) => DataType
  /** Names a selection may not have, beside the others'. */
  taken?: readonly string[]
}

/**
 * A selection line on a library other than the AOIs, made by the app's own
 * selection edit: only that selection changes, the others keep what they
 * store. A member is an item name (`nameKey`), else a pattern over the item
 * names; a name the study lacks is kept when the selection holds it, as a
 * name left ticked in Change members is. The selection of a name is found
 * by `nameKey`, as the app names one.
 */
function selectIn<M>(data: DataType, axis: Exclude<Axis, 'aois'>, name: string, written: string[] | null, normal: string, reserved: Reserved | undefined, store: SelectionStore<M>): Applied {
  const { table, stored, how, put, taken } = store
  const at = stored.find(s => nameKey(s.name) === nameKey(name))
  if (written === null) {
    if (!at) return fail(data, `no ${axis} selection ${name}.${didYouMean(name, stored.map(s => s.name)) || (stored.length === 0 ? ' There are none.' : '')}`)
    const edited = editSelections(stored, { kind: 'delete', id: at.id }, how.of, how.absent)
    return edited.ok ? { data: put(edited.list), unmatched: [], said: 'removed', normal } : fail(data, edited.reason)
  }
  const absent = new Map(at ? absentNames(at.members, how.absent).map(n => [nameKey(n), n] as const) : [])
  const order = Array.from(table.order)
  const picked = new Set<number>()
  const kept: string[] = []
  const missing: string[] = []
  for (const member of written) {
    const exact = order.filter(id => nameKey(table.itemName[id] ?? '') === nameKey(member))
    const found = exact.length > 0 ? exact : order.filter(id => matcher(member)(table.itemName[id] ?? ''))
    for (const id of found) picked.add(id)
    if (found.length > 0) continue
    const held = absent.get(nameKey(member))
    if (held === undefined) missing.push(`selection ${name}: no ${SINGULAR[axis]} ${member}`)
    else if (!kept.includes(held)) kept.push(held)
  }
  if (missing.length > 0) return { data, unmatched: missing, said: '', normal: '' }
  const rows = order.filter(id => picked.has(id))
  // A new selection takes an id past every one it had and every one a plot still points at.
  const id = at?.id ?? Math.max(0, ...stored.map(s => s.id), ...(reserved?.[axis] ?? [])) + 1
  const edited = editSelections(stored, at ? { kind: 'members', id, rows, absent: kept } : { kind: 'create', id, name, rows }, how.of, how.absent, taken)
  if (!edited.ok) return fail(data, edited.reason)
  const after = edited.list.find(s => s.id === id)?.members ?? []
  return { data: put(edited.list), unmatched: [], said: `${at ? 'replaced' : 'made'}, ${sizeWords(axis, how, after)}`, normal }
}

/** A selection's size as the app gives it: the items it holds, then the names it keeps that are not in the study, when there are any. */
function sizeWords<M>(axis: Axis, how: SelectionMembers<M>, members: readonly M[]): string {
  const absent = absentNames(members, how.absent).length
  return `${countText(how.held(members).length, SINGULAR[axis], NOUN[axis])}${absent > 0 ? `, ${absent} not in this study` : ''}`
}

/** `rename variable <from> <to>` and `rename value <variable> <from> <to>`, as `toks` after the verb. */
function renameVariable(data: DataType, toks: readonly string[], usage: string): Applied {
  const value = toks[0] === 'value'
  if (toks.length !== (value ? 4 : 3)) return fail(data, usage)
  const [name, from, to] = value ? toks.slice(1) : [toks[1], toks[1], toks[2]]
  const column = variableNamed(data, name)
  if (typeof column === 'string') return fail(data, column)
  const normal = `rename ${toks.map(quote).join(' ')}`
  if (!value) return editVariables(data, [{ kind: 'rename', id: column.id, name: to }], 'renamed', normal)
  const level = column.levels.find(l => valueKey(l.name) === valueKey(from))
  if (!level) return fail(data, `no value ${from} of ${column.name}.${nearOrAll(from, column.levels.map(l => l.name))}`)
  return editVariables(data, [{ kind: 'value', id: column.id, level: level.id, name: to }], 'renamed', normal)
}

/** The verbs, in the order help shows them. */
export const OPERATIONS: readonly Verb[] = [
  {
    verb: 'rename',
    grammar: 'rename <axis> <from> <to> [in <stimulus>] | rename variable <from> <to> | rename value <variable> <from> <to>',
    does:
      'Gives a name the analysis uses: to a name shown now (inspect lists them), else to a name in the file; file:<name> asks for the name in the file. ' +
      'Names renamed alike become one: this is merging, and it is said. `in` limits an AOI rename to the stimuli it names; * matches any characters. ' +
      'rename variable and rename value name a variable of the participants and one of its values; a value renamed to another joins it.',
    examples: ["rename aois 'Logo *' Logo", "rename aois 'AOI 2' Text in Scene", 'rename participants P01_b P01', 'rename value Group ctrl control'],
    apply(data, toks) {
      if (toks[0]?.text === 'variable' || toks[0]?.text === 'value') return renameVariable(data, toks.map(t => t.text), `usage: rename variable <from> <to>, rename value <variable> <from> <to>${pointer('rename')}`)
      const [axis, from, to, inWord, stimulus, ...extra] = toks.map(t => t.text)
      if (!isAxis(axis)) return fail(data, badAxis(axis, [...AXES, 'variable', 'value']) + pointer('rename'))
      const scoped = axis === 'aois'
      if (axis === 'events' && inWord === 'in')
        return fail(data, `event channels are named across every stimulus: rename events ${quote(from ?? '<from>')} ${quote(to ?? '<to>')}, without in${pointer('rename')}`)
      if (from === undefined || to === undefined || extra.length > 0 || (inWord !== undefined && (!scoped || inWord !== 'in' || stimulus === undefined)))
        return fail(data, `usage: ${this.grammar}${scoped ? '' : ' (in only for aois)'}${pointer('rename')}`)
      const meant = renamesFor(data, axis, from, to, stimulus)
      if (typeof meant === 'string') return fail(data, meant)
      const rename = [{ from, to }]
      const renames = meant ?? (scoped ? { [axis]: { [stimulus ?? '*']: rename } } : { [axis]: rename })
      const normal = `rename ${axis} ${quote(from)} ${quote(to)}${stimulus !== undefined && stimulus !== '*' ? ` in ${quote(stimulus)}` : ''}`
      const said = (after: DataType) => {
        const before = names(data, axis)
        const changed = names(after, axis).filter(([, , name], at) => name !== before[at]?.[2])
        if (changed.length === 0) return ''
        const trials = new Set(changed.map(c => c[0])).size
        // Merged: where rows of different names before now share one.
        const now = names(after, axis)
        const merged = [...new Set(changed.map(c => c[0]))].some(
          s => new Set(now.flatMap(([at, , name], i) => (at === s && name === to ? [before[i]?.[2]] : []))).size > 1
        )
        return (
          `${countText(changed.length, SINGULAR[axis], NOUN[axis])}${scoped ? ` in ${countText(trials, 'stimulus', 'stimuli')}` : ''}` +
          (merged ? `, joined into ${to}` : '')
        )
      }
      if (axis !== 'aois') return done(data, { renames } as AnalysisInput, said, normal)
      // Which rows take the name is read as for every axis; the planner then makes the change.
      const read = done(data, { renames } as AnalysisInput, () => '', normal)
      if (read.unmatched.length > 0) return read
      const parts = fileRows(data.aois, data.evidence, data.stimuli.partIds).parts
      return planned(data, relabelRows(data, parts, aoiRowsOf(read.data)), said, normal)
    },
  },
  {
    verb: 'variable',
    grammar: 'variable <name> <value> = <participants...>',
    does:
      'What is known about the participants beside their recordings: a group, an age. These participants get the value, the others keep theirs; names or * patterns. ' +
      'The variable is made when it is new, and is numbers when every value is one; values are listed in the order of their lines, numbers by size. ' +
      'Participants with different values are not renamed into one: give both the value first, then rename.',
    examples: ['variable Group control = P01 P02', "variable 'Years of study' 3 = 'P1*'"],
    apply(data, toks) {
      const [name, value] = toks.map(t => t.text)
      if (name === undefined || value === undefined || !isEquals(toks[2]) || isEquals(toks[0]) || isEquals(toks[1])) return fail(data, `usage: ${this.grammar}${pointer('variable')}`)
      const members = toks.slice(3).map(t => t.text)
      if (isNoValue(value)) return fail(data, `${value === '' ? 'An empty text means no value.' : noValueWords(value)} To clear it: remove variable ${quote(name)} for <participants...>`)
      if (members.length === 0) return fail(data, `name at least one participant${pointer('variable')}`)
      return giveValue(data, name, value, members, variableLine(name, value, members))
    },
  },
  {
    verb: 'selection',
    grammar: 'selection <axis> <name> = [members...]',
    does:
      'Makes the selection of that name, or replaces it; the others stay as they are. Members are names or * patterns; ' +
      'a name not in the study stays when the selection holds it, and none makes an empty selection. A selection filters: ' +
      'run --participants, --stimuli, --aois take it by its name. It does not pool: AOIs renamed to one name count as one.',
    examples: ['selection participants Experts = P03 P07', 'selection aois Branding = Logo Slogan'],
    apply(data, toks, _line, reserved) {
      const [axis, name] = toks.map(t => t.text)
      if (!isAxis(axis)) return fail(data, badAxis(axis) + pointer('selection'))
      if (name === undefined || !isEquals(toks[2])) return fail(data, `usage: ${this.grammar}${pointer('selection')}`)
      const members = toks.slice(3).map(t => t.text)
      return select(data, axis, name, members, selectionLine(axis, name, members), reserved)
    },
  },
  {
    verb: 'design',
    grammar: 'design stimuli = <pattern>',
    does:
      'Reads conditions out of stimulus names, a column each: {task}_{difficulty} reads "Map_easy" as Map, easy. ' +
      'Text outside {} is literal and is not part of the value: {task} k{k} reads "Map k4" as Map, 4, and {task}_{step}pt reads "Map_10pt" as Map, 10, so the column is numbers.',
    examples: ['design stimuli = {task}_{difficulty}', 'design stimuli = {task} k{k}', 'design stimuli = {task}_{step}pt'],
    apply(data, toks) {
      const [axis] = toks.map(t => t.text)
      // The form before 1.11.0: the pattern straight after the axis.
      if (axis === 'stimulus' || (axis === 'stimuli' && !isEquals(toks[1]))) {
        const rest = toks.slice(1)
        const pattern = definition(isEquals(rest[0]) ? rest.slice(1) : rest)
        return fail(data, `a design is now written with =: design stimuli = ${pattern ? patternWord(pattern) : '<pattern>'}`)
      }
      if (axis !== 'stimuli')
        return fail(data, `${axis === undefined ? 'which names?' : `no design of ${axis}`}: conditions are read from stimulus names, design stimuli = <pattern>${pointer('design')}`)
      const pattern = definition(toks.slice(2))
      if (!pattern) return fail(data, `usage: ${this.grammar}${pointer('design')}`)
      return done(data, { design: { stimulus: pattern } }, () => 'set', designLine(pattern))
    },
  },
  {
    verb: 'metric',
    grammar: METRIC_GRAMMAR,
    does:
      'Adds a metric to the library, or replaces the one of that id. Without `of`, one value per AOI (per pair, ...). ' +
      '`stat` collapses each participant\'s values to one number, then `across` reduces the participants: stat is within, across is between.',
    examples: [
      'metric medianFixation = fixationDuration of any fixation stat median across mean',
      'metric logoDwell = absoluteTime of aoi Logo across sum',
      'metric switches = transitionCount mode=visit of total sum excluding self-transitions across sum',
      'metric early = fixationCount of any fixation window 1000ms step 500ms across mean',
    ],
    apply(data, toks, line) {
      const parsed = parseMetric(toks)
      // Said once: some errors already point to the help.
      if ('error' in parsed) return fail(data, /help (operations|metrics)/.test(parsed.error) ? parsed.error : `${parsed.error}${pointer('metric')}`)
      const { entry, normal } = parsed
      const id = entry.id ?? entry.baseId
      const current = plainClone(data.metricInstances)
      const existing = current.find(m => m.id === id)
      // What a table asks for by an id must keep its meaning: an id is replaced by the same base only, and a base's own name is its own.
      if (existing && existing.baseId !== entry.baseId)
        return fail(data, `${id} is already the id of a ${existing.baseId} metric; giving it another base would change what asking for ${id} means. Choose another id${pointer('metric')}`)
      if (!existing && id !== entry.baseId && listMetrics().some(m => m.meta.id === id))
        return fail(data, `${id} is the name of the base metric ${id}; as the id of a ${entry.baseId} metric it would no longer mean that. Choose another id${pointer('metric')}`)
      const missing = unknownReference(data, entry)
      if (missing) return fail(data, missing)
      // A replaced metric keeps its place in the library.
      const metrics = existing ? current.map(m => (m.id === id ? entry : m)) : [...current, entry]
      return done(data, { metrics }, after =>
        after.metricInstances.some(m => m.id === id) ? (existing ? 'replaced' : 'added') + (normal === line.trim() ? '' : `: ${normal}`) : ''
      , normal)
    },
  },
  {
    verb: 'noaoi',
    grammar: 'noaoi = <name> [color]',
    does: 'How fixations on no AOI are named and coloured.',
    examples: ["noaoi = Elsewhere #cccccc"],
    apply(data, toks) {
      const lineOf = (name: string, color?: string) => `noaoi = ${quote(name)}${color ? ` ${quote(color)}` : ''}`
      // The form before 1.11.0: no `=`.
      if (!isEquals(toks[0]) && toks.length > 0 && toks.length <= 2) return fail(data, `noaoi is now written with =: ${lineOf(toks[0].text, toks[1]?.text)}`)
      const [displayedName, color, ...extra] = toks.slice(1).map(t => t.text)
      if (!isEquals(toks[0]) || !displayedName || extra.length > 0) return fail(data, `usage: ${this.grammar}${pointer('noaoi')}`)
      return planned(data, [{ type: 'noAoi.put', name: displayedName, color: color ?? data.noAoiTreatment.color }], () => 'set', lineOf(displayedName, color))
    },
  },
  {
    verb: 'classification',
    grammar: CLASSIFICATION_GRAMMAR,
    does:
      "Who classifies the eye movements: the files' software, or GazePlotter's I-VT or I2MC on the gaze samples with visual angle. " +
      "I-VT presets: fixation (Tobii Pro Lab's default, 30 degrees per second) and attention (100). I2MC: authors, the authors' suggested values for each recording's rate (Hessels et al. 2017, I2MC README: above 120 Hz, at 120 Hz, below). " +
      'Each value written after a preset replaces its own, the same at every rate. ' +
      "A recording the method cannot classify keeps its file's eye movements, and inspect says why. New values classify again; the rows are saved with the study.",
    examples: ['classification = ivt', 'classification = ivt preset=attention', 'classification = i2mc', 'classification = i2mc window=250ms min=60ms', 'classification = file'],
    apply(data, toks) {
      const words = toks.slice(1).map(t => t.text)
      if (!isEquals(toks[0]) || words.length === 0) return fail(data, `usage: ${this.grammar}${pointer('classification')}`)
      const next = parseClassification(words)
      if (next !== null && 'error' in next) return fail(data, `${next.error}${pointer('classification')}`)
      const normal = classificationLine(next)
      const said = next ? `from ${CLASSIFIERS[next.method].name}` : 'from the files'
      if (sameRows(data.classification, next)) return { data, unmatched: [], said, normal }
      const refusal = next ? settingRefusal(next, gazeSources(data.evidence, data.media)) : null
      if (refusal) return fail(data, refusal)
      // Another setting: GazePlotter's rows go, and the engine classifies every recording again when the study loads.
      const types = next ? categoryPatch(data.categories, next) : null
      const after: DataType = {
        ...data,
        classification: next,
        evidence: withoutDerivedRows(data.evidence),
        categories: types ? data.categories.apply(types) : data.categories,
      }
      return { data: after, unmatched: [], said: next ? `classified with ${CLASSIFIERS[next.method].name}` : said, normal }
    },
  },
  {
    verb: 'screen',
    grammar: SCREEN_GRAMMAR,
    does:
      "The screen the gaze was measured on: its size in px and cm and the eye's distance from it, which give degrees of visual angle. " +
      'One line is one whole screen: a value left out is not known. Without `of`, the screen of the recordings; what the tracker recorded stays. ' +
      "`of` names stimuli shown on another screen, in place of what the tracker recorded; they keep it when a line without `of` follows. `for` limits it to some participants. " +
      'For gaze mapped onto a picture (a painting, a map on a table): its real width and the distance, as <w> cm wide, <distance> cm. ' +
      'unknown: nobody knows the size, or there is no one screen, as in the scene video of worn glasses; no visual angle there.',
    examples: ['screen = 1920 x 1080 px, 53.1 x 29.9 cm, 60 cm', "screen of 'Cycling map' 'Bus lines*' = 2048 x 1536 px, 19.7 x 14.8 cm, 40 cm", 'screen for P31 P32 = 2560 x 1440 px, 59.7 x 33.6 cm, 65 cm', 'screen of Guernica = 776 cm wide, 400 cm', 'screen of Scene.mp4 = unknown'],
    apply(data, toks) {
      return applyScreen(data, toks, false, `usage: ${this.grammar}${pointer('screen')}`)
    },
  },
  {
    verb: 'placement',
    grammar: PLACEMENT_GRAMMAR,
    does:
      'How the experiment showed a picture or video on the screen, which hits of AOIs drawn on it rest on: what the experiment did, never what looks best over the gaze. ' +
      'fitted: as large as fits, centred; centred and top-left: in its own pixels; at: a position in screen pixels; ' +
      'unknown: it moved (scrolling), or nobody knows, so hits of AOIs drawn there are missing, not zero.',
    examples: ['placement of * = fitted', "placement of 'Cycling map' = at 320 60 1280 960", "placement of 'News page' = unknown"],
    apply(data, toks) {
      return applyPlacement(data, toks, false, `usage: ${this.grammar}${pointer('placement')}`)
    },
  },
  {
    verb: 'coordinates',
    grammar: COORDINATES_GRAMMAR,
    does:
      'How gaze coordinates count, where the file does not say: in pixels (px), in shares of the screen from 0 to 1 (share), from -1 to 1 (norm, PsychoPy) or in screen heights (height, PsychoPy), and from where. ' +
      'Pupil Labs surfaces are share-bottom-left, the Tobii Pro SDK share-top-left. A choice the values rule out is refused. All but px-top-left need the size of the screen in px. It is a fact of a recording, so `of` a stimulus reaches all the stimuli recorded with it.',
    examples: ['coordinates = share-bottom-left', 'coordinates for P31 P32 = norm'],
    apply(data, toks) {
      return applyCoordinates(data, toks, false, `usage: ${this.grammar}${pointer('coordinates')}`)
    },
  },
  {
    verb: 'remove',
    grammar: 'remove selection <axis> <name> | remove variable <name> [for <participants...>] | remove metric <id> | remove design stimuli | remove screen [of <stimuli...>] [for <participants...>] | remove placement of <stimuli...> | remove coordinates [of <stimuli...>] [for <participants...>]',
    does: 'Removes what a variable, selection, metric, design, screen, placement or coordinates line made; remove variable with `for` clears it for these participants only. The recordings stay: a participant, stimulus or AOI is left out with run --participants, --stimuli, --aois.',
    examples: ['remove selection participants Experts', 'remove metric logoDwell', 'remove design stimuli'],
    apply(data, toks) {
      const [noun, ...key] = toks.map(t => t.text)
      const surface = { screen: applyScreen, placement: applyPlacement, coordinates: applyCoordinates }[noun ?? '']
      if (surface) return surface(data, toks.slice(1), true, `usage: ${this.grammar}${pointer('remove')}`)
      if (noun === 'variable') {
        const [name, word, ...people] = key
        if (name === undefined || (word !== undefined && (word !== 'for' || people.length === 0))) return fail(data, `usage: remove variable <name> [for <participants...>]${pointer('remove')}`)
        const column = variableNamed(data, name)
        if (typeof column === 'string') return fail(data, column)
        if (word !== undefined) return giveValue(data, name, '', people, `remove variable ${quote(name)} for ${people.map(quote).join(' ')}`)
        return editVariables(data, [{ kind: 'remove', id: column.id }], 'removed', `remove variable ${quote(name)}`)
      }
      if (noun === 'selection') {
        const [axis, name, ...extra] = key
        if (!isAxis(axis)) return fail(data, badAxis(axis) + pointer('remove'))
        if (name === undefined || extra.length > 0) return fail(data, `usage: remove selection <axis> <name>${pointer('remove')}`)
        return select(data, axis, name, null, `remove selection ${axis} ${quote(name)}`)
      }
      if (noun === 'metric') {
        const [id, ...extra] = key
        if (id === undefined || extra.length > 0) return fail(data, `usage: remove metric <id>${pointer('remove')}`)
        const current = plainClone(data.metricInstances)
        if (!current.some(m => m.id === id)) return fail(data, `no metric ${id} in the library.${didYouMean(id, current.map(m => m.id))}`)
        return done(data, { metrics: current.filter(m => m.id !== id) }, () => 'removed', `remove metric ${quote(id)}`)
      }
      if (noun === 'design') {
        if (key.length !== 1 || key[0] !== 'stimuli') return fail(data, `usage: remove design stimuli${pointer('remove')}`)
        if (data.design?.stimulus === undefined) return fail(data, 'there is no design of stimuli to remove')
        const design = { ...data.design }
        delete design.stimulus
        const after: DataType = { ...data, design }
        if (Object.keys(design).length === 0) delete after.design
        return { data: after, unmatched: [], said: 'removed', normal: 'remove design stimuli' }
      }
      if (isAxis(noun))
        return fail(data, `the recordings stay as they are: leave ${NOUN[noun]} out of a table with run --${noun === 'categories' || noun === 'events' ? 'aois' : noun}; remove takes selection, variable, metric, design, screen, placement or coordinates`)
      return fail(data, `${noun === undefined ? 'remove what?' : `no ${noun} to remove.${didYouMean(noun, ['selection', 'variable', 'metric', 'design', 'screen', 'placement', 'coordinates'])}`} usage: ${this.grammar}`)
    },
  },
]

/** Every verb, as help and messages list them. */
export const VERBS = OPERATIONS.map(o => o.verb)

/** Verbs of the form before 1.11.0: the verb that took their place, and the line they are now written as. */
const RETIRED: Record<string, { now: string; line: (toks: Tok[]) => string }> = {
  select: {
    now: 'selection',
    line: ([axis, name, ...members]) => (axis && name ? selectionLine(axis.text, name.text, members.map(m => m.text)) : 'selection <axis> <name> = [members...]'),
  },
  unselect: {
    now: 'remove',
    line: ([axis, name]) => (axis && name ? `remove selection ${axis.text} ${quote(name.text)}` : 'remove selection <axis> <name>'),
  },
}

/** The verbs near a mistyped one; a retired verb near it stands for the one that took its place. */
const nearVerb = (verb: string) => {
  const retired = Object.keys(RETIRED).filter(old => didYouMean(verb, [old]))
  return didYouMean(verb, [...VERBS]) || (retired.length > 0 ? ` Did you mean ${[...new Set(retired.map(old => RETIRED[old].now))].join(', ')}?` : '')
}

/**
 * Applies one operation to `data`. A line that cannot be done changes nothing
 * and says why in `unmatched`, so the lines after it still run.
 */
export function applyOperation(data: DataType, line: string, reserved?: Reserved): Applied {
  let toks: Tok[]
  try {
    toks = tokens(line)
  } catch (error) {
    return fail(data, `${error instanceof Error ? error.message : error}`)
  }
  const [first, ...rest] = toks
  const verb = first?.text
  const op = OPERATIONS.find(o => o.verb === verb)
  if (op) return op.apply(data, rest, line, reserved)
  if (verb !== undefined && Object.hasOwn(RETIRED, verb)) return fail(data, `${verb} is now written: ${RETIRED[verb].line(rest)}`)
  return fail(
    data,
    verb === undefined ? 'an empty operation' : `no operation ${verb}.${nearVerb(verb)} They are: ${VERBS.join(', ')} (help operations)`
  )
}

/**
 * The renames of one table as lines that never make two rows share a name on
 * the way: one name is one stimulus (participant), so a passing clash would
 * join two of them, or be refused. A rename waits until no other pending one
 * still shows its new name; in a cycle (a swap) one steps aside to a spare name
 * first, under a name no row of the study has (`names`: every name of the
 * table, in the file and shown), so it joins none. Each line says `file:`
 * where another row shows its name by then.
 */
function renamesInOrder(axis: 'stimuli' | 'participants' | 'categories' | 'events', list: { from: string; to: string }[], names: readonly string[]): string[] {
  const shownNow = new Map(list.map(r => [r.from, r.from]))
  const pending = [...list]
  const out: string[] = []
  const showing = (name: string, except: string) => [...shownNow].some(([file, shown]) => file !== except && shown === name)
  const line = (from: string, to: string) => {
    out.push(`rename ${axis} ${quote(showing(from, from) ? `file:${from}` : from)} ${quote(to)}`)
    shownNow.set(from, to)
  }
  while (pending.length > 0) {
    const free = pending.findIndex(r => !pending.some(o => o !== r && shownNow.get(o.from) === r.to))
    if (free >= 0) {
      const r = pending.splice(free, 1)[0]
      line(r.from, r.to)
      continue
    }
    // Every one waits on another: one whose name another wants steps aside.
    const aside = pending.find(r => pending.some(o => o !== r && o.to === shownNow.get(r.from)))!
    let spare = `${aside.from} (swap)`
    while (showing(spare, '') || names.includes(spare) || list.some(r => r.from === spare || r.to === spare)) spare += '~'
    out.push(`rename ${axis} ${quote(`file:${aside.from}`)} ${quote(spare)}`)
    shownNow.set(aside.from, spare)
  }
  return out
}

/** The operations that make `analysis`, in the order that replays it. */
export function analysisToOperations(analysis: Analysis, data?: DataType): string[] {
  const out: string[] = []
  if (analysis.design?.stimulus) out.push(designLine(analysis.design.stimulus))
  const { renames, selections } = analysis
  // An Analysis renames by name in the file. A line takes a name shown first, so where a
  // `from` is also a name some rename gives (a swap), it says `file:`.
  const fromWord = (from: string, all: { to: string }[]) => quote(all.some(r => matcher(from)(r.to)) ? `file:${from}` : from)
  // The names a spare must not take: every name of the table in `data`, the study the analysis is of.
  const namesOf = (axis: 'stimuli' | 'participants' | 'categories' | 'events') => (data ? partRows(data[LIBRARY_OF[axis]]).flatMap(row => row ?? []) : [])
  for (const axis of ['stimuli', 'participants', 'categories'] as const) out.push(...renamesInOrder(axis, renames[axis], namesOf(axis)))
  const all = Object.values(renames.aois).flat()
  for (const [stimulus, list] of Object.entries(renames.aois))
    for (const r of list) out.push(`rename aois ${fromWord(r.from, all)} ${quote(r.to)}${stimulus === '*' ? '' : ` in ${quote(stimulus)}`}`)
  out.push(...renamesInOrder('events', renames.events, namesOf('events')))
  for (const { name, values } of analysis.variables) for (const { value, members } of values) out.push(variableLine(name, value, members))
  for (const axis of AXES) for (const s of selections[axis]) out.push(selectionLine(axis, s.name, s.members))
  out.push(`noaoi = ${quote(analysis.noAoi.displayedName)}${analysis.noAoi.color ? ` ${quote(analysis.noAoi.color)}` : ''}`)
  for (const m of analysis.metrics) out.push(printMetric(m))
  if (data) out.push(...surfaceLines(data))
  // The setting whenever there is a choice: a study with gaze samples, or one set to a method.
  if (data && (data.classification || data.evidence.samples.length > 0)) out.push(classificationLine(data.classification))
  return out
}
