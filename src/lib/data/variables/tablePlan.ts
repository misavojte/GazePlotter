/**
 * What a table would do to a study's participants: which row goes to whom,
 * what each column adds or changes, and what stays out, with the reason.
 * Pure over the table, the study and the answers given so far; the Add a
 * table task shows it and runs its `command`.
 *
 * A name goes to the participant it is exactly, shown or in the file. A
 * name that is only close (a run of words of the participant's, else the
 * same first number) waits for an answer, and so does one that fits several.
 */
import { andList, count, numberText, rangeText } from '$lib/data/library/format'
import { nameTokens } from '$lib/data/ingest/screenFiles'
import type { VariableCommand } from '$lib/data/library/participantLibraryData'
import { nameKey, type PartTable } from '$lib/data/parts/table'
import { MOST_GROUPS, columnNamed, isNoValue, isNumeric, isPointed, itemColumn, numberOf, oddValues, orderLevels, valueKey, type Columns, type ItemColumn, type Level } from './column'
import { conflictWords, editColumns, valueConflicts, type ColumnEdit } from './edit'
import type { ReadTable } from './readTable'

export interface TableStudy {
  /** In the list's order; `stimuli`: the names of those each was recorded on. */
  readonly participants: readonly { id: number; name: string; fileNames: readonly string[]; stimuli: ReadonlySet<string> }[]
  readonly table: PartTable
  readonly columns: Columns
  readonly selectionNames: readonly string[]
}

/** Where a name was told to go: nobody, one, or several, each with the row's values or made one person. */
export interface NamePick {
  readonly to: readonly number[]
  readonly join: boolean
}

/** Names and variables are kept by their `nameKey`. */
export interface TableAnswers {
  /** The column the names are in; null: the one found. */
  readonly names: number | null
  /** The close names are read as their participants. */
  readonly near: boolean
  /** What a name that fits several means; `each`: picked name by name. */
  readonly twice: 'one' | 'different' | 'each' | null
  /** Win over `near` and `twice`. */
  readonly picks: ReadonlyMap<string, NamePick>
  /** Variables whose tick on -99, or on 12,500, was turned over: how it stands first follows what the study has (`readingOf`). */
  readonly codes: ReadonlySet<string>
  readonly thousands: ReadonlySet<string>
}

export const NO_ANSWERS: TableAnswers = { names: null, near: false, twice: null, picks: new Map(), codes: new Set(), thousands: new Set() }

export interface PlannedRow {
  readonly key: string
  readonly name: string
  /** How many rows of the table hold the name. */
  readonly lines: number
  readonly to: readonly number[]
  readonly join: boolean
  /** Somebody, or nobody, was picked for it by name. */
  readonly picked: boolean
  /** Why it does not go to somebody by itself; null: it is their name. */
  readonly why: null | 'near' | 'number' | 'several' | 'unknown'
  /** Whom it may mean. */
  readonly fits: readonly number[]
  /** It fits them only by its number. */
  readonly byNumber: boolean
  /** Why those it fits cannot be one person. */
  readonly apart: string | null
  /** Another name looks like the same participant. */
  readonly clash: string | null
}

/** A name whose answer is still open: whom it looks like is known, and it goes to nobody yet. */
export const isOpen = (row: PlannedRow): boolean => !row.picked && row.to.length === 0 && row.fits.length > 0 && row.why !== 'unknown'

/** What one person gets in one column; `old` is what it replaces or clears, every value where two who become one had two. */
export interface PlannedCell {
  readonly text: string
  readonly change: null | 'replaced' | 'filled' | 'cleared'
  readonly old: string
}

export interface PlannedVariable {
  readonly key: string
  readonly name: string
  readonly isNew: boolean
  readonly numeric: boolean
  /** "Numbers, 19 to 41, 3 without a value", "Words: A, B". */
  readonly read: string
  /** By row: one for each person the row goes to, or one for a row that goes to nobody. */
  readonly cells: ReadonlyMap<string, readonly PlannedCell[]>
  /** How many people get a value, or a new one in place of another, one where there was none, or none in place of one. */
  readonly given: number
  readonly replaced: number
  readonly filled: number
  readonly cleared: number
  readonly odd: string | null
  /** The numbers that usually mean no value. */
  readonly codes: { readonly label: string; readonly ticked: boolean } | null
  readonly thousands: { readonly label: string; readonly ticked: boolean } | null
}

interface NotAdded {
  readonly names: readonly string[]
  readonly why: 'twin' | 'differs' | 'unnamed' | 'selection'
  readonly detail: string
}

export interface TablePlan {
  readonly names: number
  /** The participant the first row looks like: the table has no row of column names, so nothing can be added. */
  readonly headless: string | null
  readonly rows: readonly PlannedRow[]
  /** The places in `rows` of the names to pick somebody for. */
  readonly asked: readonly number[]
  readonly variables: readonly PlannedVariable[]
  readonly notAdded: readonly NotAdded[]
  /** The columns that differ between a person's rows, and what each name has in them. */
  readonly differing: readonly { readonly name: string; readonly cells: ReadonlyMap<string, string> }[]
  /** The rows without a name, as a spreadsheet numbers them. */
  readonly unnamed: readonly number[]
  readonly leftOut: { readonly names: readonly string[]; readonly rows: number }
  /** A name fits several and nobody said what that means. */
  readonly waits: boolean
  /** The participants there are after the joins, and those who get or change a value. */
  readonly people: { readonly all: number; readonly reach: number }
  readonly command: VariableCommand | null
}

/** A close name fits at most this many; one that fits more says nothing. */
const MOST_FITS = 6
const CODES = [-9, -99, -999, -9999]

/** A column's name as the task shows it. */
export const headName = (table: ReadTable, column: number): string => table.head[column] || `Column ${count(column + 1)}`

// ── Names ───────────────────────────────────────────────────────────────────

/** Whom a text names: exactly, by a run of words, or by its first number. */
interface Names {
  readonly exact: (text: string) => readonly number[]
  readonly run: (text: string) => readonly number[]
  readonly number: (text: string) => readonly number[]
}

const unpadded = (digits: string): string => digits.replace(/^0+(?=\d)/, '')
const firstNumber = (text: string): string | null => unpadded(/\d+/.exec(text)?.[0] ?? '') || null

/** A number names somebody only when it counts: 12.5 and -3 do not, 12.0 is 12. */
function counted(text: string): string | null {
  const number = numberOf(text)
  if (Number.isNaN(number) || /^\d+$/.test(text)) return text
  return Number.isInteger(number) && number >= 0 ? String(number) : null
}

/** Whether a participant's own names already say all that `name` does: 1 in P01. */
function saysNothingNew(name: string, { name: shown, fileNames }: TableStudy['participants'][number]): boolean {
  const words = (text: string) => ` ${nameTokens(text).flatMap(token => token.match(/\d+|\D+/g) ?? []).map(unpadded).join(' ')} `
  const own = words(counted(name) ?? name)
  return [shown, ...fileNames].some(text => nameKey(text) === nameKey(name) || words(text).includes(own))
}

function namesIn(study: TableStudy): Names {
  const shown = new Map<string, number[]>()
  const inFile = new Map<string, number[]>()
  const runs = new Map<string, number[]>()
  const numbers = new Map<string, number[]>()
  const put = (map: Map<string, number[]>, key: string, id: number) => {
    const ids = map.get(key)
    if (!ids) map.set(key, [id])
    else if (!ids.includes(id)) ids.push(id)
  }
  for (const { id, name, fileNames } of study.participants) {
    put(shown, nameKey(name), id)
    for (const own of fileNames) put(inFile, nameKey(own), id)
    for (const own of [name, ...fileNames]) {
      const tokens = nameTokens(own)
      for (let i = 0; i < tokens.length; i++) for (let j = i + 1; j <= tokens.length; j++) put(runs, tokens.slice(i, j).join(' '), id)
      const number = firstNumber(own)
      if (number !== null) put(numbers, number, id)
    }
  }
  const look = (map: Map<string, number[]>, key: string | null) => (key === null ? [] : (map.get(key) ?? []))
  return {
    exact: text => shown.get(nameKey(text)) ?? inFile.get(nameKey(text)) ?? [],
    run: text => {
      const name = counted(text)
      return name === null ? [] : look(runs, nameTokens(name).join(' '))
    },
    number: text => {
      const name = counted(text)
      return name === null ? [] : look(numbers, firstNumber(name))
    },
  }
}

/** The column whose cells name the most participants: an exact name counts double, close ones where most of the cells are one each. */
function namesColumn(table: ReadTable, names: Names, participants: number): number {
  let best = -1
  let most = 0
  let apart = -1
  table.head.forEach((_, c) => {
    const cells = new Map(table.rows.flatMap(row => (row.cells[c] === '' ? [] : [[nameKey(row.cells[c]), row.cells[c]] as const])))
    const texts = [...cells.values()]
    const different = texts.length === table.rows.length
    const exact = texts.filter(text => names.exact(text).length > 0).length
    let close = 0
    if (different && exact < texts.length) {
      const runs = new Set<number>()
      const numbers = new Set<number>()
      for (const text of texts) {
        if (names.exact(text).length > 0) continue
        const run = names.run(text)
        const fits = run.length > 0 ? run : names.number(text)
        if (fits.length === 1) (run.length > 0 ? runs : numbers).add(fits[0])
      }
      // A few numbers that are also participants' (ages, scores) say little; those of half the study do.
      const met = runs.size + (numbers.size * 2 >= participants ? numbers.size : 0)
      if ((exact + met) * 2 >= texts.length) close = met
    }
    if (exact * 2 + close > most) {
      most = exact * 2 + close
      best = c
    }
    if (apart < 0 && different && texts.every(text => Number.isNaN(numberOf(text)))) apart = c
  })
  return Math.max(0, best >= 0 ? best : apart)
}

/** One name of the table: its rows, and whom it may mean. */
type Found = Omit<PlannedRow, 'to' | 'join' | 'lines' | 'apart' | 'picked'> & { readonly at: readonly number[] }

function found(table: ReadTable, column: number, study: TableStudy, names: Names): Found[] {
  const rows = new Map<string, { name: string; at: number[] }>()
  table.rows.forEach((row, i) => {
    const name = row.cells[column]
    if (name === '') return
    const known = rows.get(nameKey(name))
    if (known) known.at.push(i)
    else rows.set(nameKey(name), { name, at: [i] })
  })
  const order = new Map(study.participants.map((p, i) => [p.id, i]))
  const inOrder = (ids: readonly number[]) => [...ids].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
  const all = [...rows].map(([key, { name, at }]): Found => {
    const row = { key, name, at, byNumber: false, clash: null }
    const exact = inOrder(names.exact(name))
    if (exact.length > 0) return { ...row, why: exact.length > 1 ? 'several' : null, fits: exact }
    const run = names.run(name)
    const byNumber = run.length === 0
    const fits = inOrder(byNumber ? names.number(name) : run)
    if (fits.length === 0 || fits.length > MOST_FITS) return { ...row, why: 'unknown', fits: [] }
    return { ...row, why: fits.length > 1 ? 'several' : byNumber ? 'number' : 'near', fits, byNumber }
  })
  // Two names that look like one participant are told apart by a person. An exact name keeps its participant.
  const claims = new Map<number, Found[]>()
  for (const row of all) for (const id of row.fits) claims.set(id, [...(claims.get(id) ?? []), row])
  return all.map(row => {
    if (row.why === null) return row
    const contested = row.fits.find(id => (claims.get(id) ?? []).length > 1)
    if (contested === undefined) return row
    const others = (claims.get(contested) ?? []).filter(other => other !== row).map(other => other.name)
    return { ...row, why: 'unknown', clash: `${andList([row.name, ...others.slice(0, 2)])} ${others.length > 1 ? 'all' : 'both'} look like ${nameOf(study, contested)}.` }
  })
}

/** The participant the names' column is called like, as its rows are ("P01" over P02, "1" over 2): then the first row is no row of column names. */
function headlessAs(head: string, rows: readonly Found[], study: TableStudy, names: Names): string | null {
  const form = (text: string) => nameKey(text).replace(/\d+/g, '0')
  const alike = /\d/.test(head) && rows.some(row => row.fits.length > 0 && form(row.name) === form(head))
  const like = [names.exact(head), ...(alike ? [names.run(head), names.number(head)] : [])].find(ids => ids.length > 0)
  return like ? nameOf(study, like[0]) : null
}

const nameOf = (study: TableStudy, id: number): string => study.participants.find(p => p.id === id)?.name ?? ''

/** Why people cannot be one: two of them were recorded on one stimulus. */
function recordedApart(study: TableStudy, ids: readonly number[]): string | null {
  const on = new Map<string, string>()
  for (const id of ids) {
    const person = study.participants.find(p => p.id === id)
    for (const stimulus of person?.stimuli ?? []) {
      const other = on.get(stimulus)
      if (other !== undefined) return `${other} and ${person?.name ?? ''} were both recorded on ${stimulus}. If these are two versions, rename the stimulus first.`
      on.set(stimulus, person?.name ?? '')
    }
  }
  return null
}

/** Where a name goes as the answers stand, its own pick left aside; null: it waits for `twice`. */
function settled(row: Found, apart: string | null, { near, twice }: TableAnswers): NamePick | null {
  const nobody = { to: [], join: false }
  if (row.why === null) return { to: row.fits, join: false }
  if (row.why === 'unknown') return nobody
  if (row.why !== 'several') return near ? { to: row.fits, join: false } : nobody
  if (twice === null) return null
  if (twice === 'different') return { to: row.fits, join: false }
  return twice === 'one' && apart === null ? { to: row.fits, join: true } : nobody
}

// ── People ──────────────────────────────────────────────────────────────────

/** One participant as they are after the joins, with every row of the table that goes to them; a name that goes to nobody stands for itself. */
interface Person {
  readonly ids: number[]
  name: string
  readonly names: Found[]
}

type Placed = Found & NamePick & Pick<PlannedRow, 'picked'>

function peopleOf(rows: readonly Placed[], study: TableStudy): { people: Person[]; of: Map<string, Person[]>; joined: Person[] } {
  const byId = new Map<number, Person>()
  const named = new Map(study.participants.map(p => [nameKey(p.name), p.id]))
  for (const row of rows) {
    if (!row.join || row.to.length < 2) continue
    const ids = [...new Set(row.to.flatMap(id => byId.get(id)?.ids ?? [id]))]
    const owner = named.get(nameKey(row.name))
    const person: Person = { ids, name: owner === undefined || ids.includes(owner) ? row.name : nameOf(study, ids[0]), names: [] }
    for (const id of ids) byId.set(id, person)
  }
  const joined = [...new Set(byId.values())]
  const people = new Set<Person>()
  const of = new Map<string, Person[]>()
  for (const row of rows) {
    const own = new Set(row.to.map(id => {
      const person = byId.get(id) ?? { ids: [id], name: nameOf(study, id), names: [] }
      byId.set(id, person)
      return person
    }))
    if (own.size === 0) own.add({ ids: [], name: row.name, names: [] })
    for (const person of own) {
      person.names.push(row)
      people.add(person)
    }
    of.set(row.key, [...own])
  }
  return { people: [...people], of, joined }
}

// ── Columns ─────────────────────────────────────────────────────────────────

/** 12,500 and 1,234,567.8: every comma before three digits, none after a lone 0. */
const THOUSANDS = /^[-+−]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/

/** How a column's texts are read: '' for no value. */
interface Reading {
  readonly read: (text: string) => string
  readonly codes: PlannedVariable['codes']
  readonly thousands: PlannedVariable['thousands']
}

/** 1.234: a number by itself, and thousands in a column where another text settles that (`isPointed`). */
const POINTS = /^[-+−]?[1-9]\d{0,2}(\.\d{3})+$/

/** `now`: the study's column of that name. Both ticks stand first as its values were read, so a table added again changes nothing. */
function readingOf(texts: readonly string[], key: string, now: ItemColumn | null, answers: TableAnswers): Reading {
  const commas = texts.filter(text => text.includes(','))
  const grouped = commas.length > 0 && commas.every(text => THOUSANDS.test(text))
  const had = new Set(now?.levels.map(level => valueKey(level.name)))
  const bare = (text: string) => text.replace(/,/g, '')
  const known = (read: (text: string) => string) => commas.filter(text => had.has(valueKey(read(text)))).length
  const ungrouped = grouped && known(bare) > known(text => text) !== answers.thousands.has(key)
  const pointed = texts.some(isPointed)
  const plain = (text: string) => (ungrouped ? bare(text) : pointed && POINTS.test(text) ? text.replace(/\./g, '') : text)
  const either = commas.find(text => !Number.isNaN(numberOf(text)))
  const example = either ?? commas[0]

  const numbers = texts.map(text => numberOf(plain(text))).filter(n => !Number.isNaN(n))
  const codes = CODES.filter(code => numbers.includes(code))
  const coded = codes.length > 0 && numbers.every(n => n >= 0 || codes.includes(n))
  const times = numbers.filter(n => codes.includes(n)).length
  const dropped = coded && codes.some(code => had.has(String(code))) === answers.codes.has(key)
  return {
    read: text => (isNoValue(text) || (dropped && codes.includes(numberOf(plain(text)))) ? '' : plain(text)),
    codes: coded ? { label: `Read ${andList(codes.map(String))} as no value (${times === 1 ? 'once' : `${count(times)} times`})`, ticked: dropped } : null,
    thousands: grouped ? { label: `Read ${example} as ${bare(example)}, not as ${either === undefined ? 'words' : numberText(numberOf(either))}`, ticked: ungrouped } : null,
  }
}

/** Texts as a column of their own, so they are read as the study's variables are. */
function columnOf(texts: readonly string[]): ItemColumn {
  const levels = new Map<string, Level>()
  const of = new Map<number, Level>()
  texts.forEach((text, i) => {
    if (text === '') return
    const level = levels.get(valueKey(text)) ?? { id: levels.size + 1, name: text }
    levels.set(valueKey(text), level)
    of.set(i, level)
  })
  return { id: 0, name: '', levels: orderLevels([...levels.values()]), codes: new Uint32Array(0), of }
}

const numbersIn = (column: ItemColumn) => column.levels.map(level => numberOf(level.name))

function readWords(texts: readonly string[]): string {
  const column = columnOf(texts)
  const none = texts.length - column.of.size
  const { levels } = column
  if (levels.length === 0) return 'No values'
  const what = isNumeric(column) ? `Numbers, ${rangeText(numbersIn(column))}` : levels.length <= 4 ? `Words: ${levels.map(level => level.name).join(', ')}` : `Words, ${count(levels.length)} different values`
  return none > 0 ? `${what}, ${count(none)} without a value` : what
}

/** What one name has in a column that differs: "1 to 6", "True, False". */
function variety(texts: readonly string[]): string {
  const column = columnOf(texts)
  if (column.levels.length > 1 && isNumeric(column)) return rangeText(numbersIn(column))
  return column.levels.length > 3 ? `${count(column.levels.length)} values` : column.levels.map(level => level.name).join(', ')
}

const few = (names: readonly string[]): string => (names.length <= 3 ? andList(names) : `${names.slice(0, 3).join(', ')} and ${count(names.length - 3)} more`)

/** Why columns stay out whose values differ within the same people. */
function differsWords(columns: readonly string[], people: readonly Person[], rows: readonly Found[]): string {
  const twice = people.find(person => person.names.length > 1)
  if (twice && people.every(person => person.names.length > 1)) {
    const rest = people.length - 1
    return `${twice.name} has the rows ${andList(twice.names.map(row => row.name))}, and they differ.${rest > 0 ? ` So do those of ${count(rest)} more.` : ''}`
  }
  if (rows.every(row => row.at.length > 1)) {
    const each = Math.max(...rows.map(row => row.at.length))
    const [it, them, one] = columns.length === 1 ? ['this differs', 'it', 'each row'] : ['these differ', 'them', 'each']
    return `The table has ${count(each)} rows per participant and ${it} between them. A participant has one value for the whole study. To use ${them}, give ${one} its own column in your table, such as ${columns[columns.length - 1]}_1.`
  }
  return `${few(people.map(person => person.name))} ${people.length === 1 ? 'has' : 'have'} several rows that differ. Keep one row per participant.`
}

/** What of a variable is no number once the table is in, where it nearly is one, looks like one (50 %), or was. */
function oddWords(name: string, now: ItemColumn | null, after: ItemColumn): string | null {
  if (now && !isNumeric(now)) return null
  // A date is a word on purpose.
  const digits = (level: Level) => /^[-+−]?\d/.test(level.name) && !/^\d+([./-]\s*\d+){2}/.test(level.name)
  const odd = now ? after.levels.filter(level => Number.isNaN(numberOf(level.name))) : oddValues(after)
  if (odd.length === 0) {
    const first = after.levels.find(level => digits(level) && Number.isNaN(numberOf(level.name))) ?? after.levels.find(level => Number.isNaN(numberOf(level.name)))
    const alike = [...after.of.values()].filter(digits).length
    return first && after.levels.length > MOST_GROUPS && alike * 2 > after.of.size ? `Counts as words: ${first.name} is not a number.` : null
  }
  const names = few(odd.map(level => level.name))
  return now ? `${name} is numbers now. ${names} would make it words.` : `${odd.length === 1 ? 'Not a number' : 'Not numbers'}: ${names}. Until corrected, ${name} counts as words.`
}

interface Columned {
  variables: PlannedVariable[]
  notAdded: NotAdded[]
  differing: { name: string; cells: Map<string, string> }[]
  edits: ColumnEdit[]
  reach: number
}

function columnsOf(table: ReadTable, names: number, rows: readonly Placed[], { people, of }: ReturnType<typeof peopleOf>, study: TableStudy, answers: TableAnswers): Columned {
  const going = people.filter(person => person.ids.length > 0)
  const shown = going.length > 0 ? going : people
  const named = rows.flatMap(row => row.at)
  const changed = new Set<Person>()
  const edits: ColumnEdit[] = []
  const differing: { column: number; name: string; people: Person[]; cells: Map<string, string> }[] = []
  const twins: string[] = []
  const selections: string[] = []
  const unnamed: string[] = []
  type Draft = Omit<PlannedVariable, 'odd'> & { now: ItemColumn | null; texts: string[] }
  const drafts: Draft[] = []
  const keys = table.head.map(nameKey)
  const namesFor = new Map<number, string[]>()
  for (const row of rows) for (const id of row.to) namesFor.set(id, [...(namesFor.get(id) ?? []), row.name])
  const told = study.participants.flatMap(person => (namesFor.get(person.id) ?? []).map(name => !saysNothingNew(name, person)))

  table.head.forEach((name, c) => {
    const key = keys[c]
    if (name === '') {
      if (c !== names && table.rows.some(row => row.cells[c] !== '')) unnamed.push(headName(table, c))
      return
    }
    if (keys.indexOf(key) !== keys.lastIndexOf(key)) {
      if (keys.indexOf(key) === c) twins.push(name)
      return
    }
    // The names are worth keeping only where at least half of them say something the participants' own do not.
    if (c === names && (told.length === 0 || told.filter(says => says).length * 2 < told.length)) return
    if (study.selectionNames.some(taken => nameKey(taken) === key)) {
      selections.push(name)
      return
    }
    const column = columnNamed(study.columns.columns, name)
    const now = column && itemColumn(column, study.table)
    const { read, codes, thousands } = readingOf(named.map(i => table.rows[i].cells[c]).filter(text => text !== ''), key, now, answers)
    const filled = (found: readonly Found[]) => found.flatMap(row => row.at.map(i => read(table.rows[i].cells[c]))).filter(text => text !== '')
    const differ = people.filter(person => new Set(filled(person.names).map(valueKey)).size > 1)
    if (differ.length > 0) {
      if (c !== names) differing.push({ column: c, name, people: differ, cells: new Map(rows.map(row => [row.key, variety(filled([row]))])) })
      return
    }
    const texts = new Map(people.map(person => [person, filled(person.names)[0] ?? '']))
    const cellOf = (person: Person): PlannedCell => {
      const text = texts.get(person) ?? ''
      const had = now ? person.ids.flatMap(id => now.of.get(id)?.name ?? []) : []
      const old = [...new Set(had)].filter(value => text === '' || valueKey(value) !== valueKey(text))
      if (old.length > 0) return { text, old: old.join(', '), change: text === '' ? 'cleared' : 'replaced' }
      return { text, old: '', change: now && person.ids.length > 0 && had.length === 0 && text !== '' ? 'filled' : null }
    }
    const cells = new Map(people.map(person => [person, cellOf(person)]))
    const changes = going.filter(person => (now ? cells.get(person)?.change !== null : texts.get(person) !== ''))
    for (const person of changes) changed.add(person)
    if (changes.length > 0) edits.push({ kind: 'set', variable: column?.name ?? name, values: changes.flatMap(person => person.ids.map(item => ({ item, value: texts.get(person) ?? '' }))) })
    const counted = (change: PlannedCell['change']) => (now ? changes.filter(person => cells.get(person)?.change === change).length : 0)
    const all = shown.map(person => texts.get(person) ?? '')
    drafts.push({
      key,
      name: column?.name ?? name,
      isNew: now === null,
      numeric: isNumeric(columnOf(all)),
      read: readWords(all),
      cells: new Map(rows.map(row => [row.key, (of.get(row.key) ?? []).flatMap(person => cells.get(person) ?? [])])),
      given: changes.length,
      replaced: counted('replaced'),
      filled: counted('filled'),
      cleared: counted('cleared'),
      codes,
      thousands,
      now,
      texts: all,
    })
  })

  const edited = editColumns(study.columns, edits, study.table, study.selectionNames)
  const columns = edited.ok ? edited.columns : study.columns
  const notAdded: NotAdded[] = []
  const add = (why: NotAdded['why'], names: readonly string[], detail: string) => void (names.length > 0 && notAdded.push({ names, why, detail }))
  // Columns that differ within the same people stay out for one reason, said once.
  const alike = new Map<string, typeof differing>()
  for (const d of differing) {
    const who = d.people.map(person => people.indexOf(person)).join(' ')
    alike.set(who, [...(alike.get(who) ?? []), d])
  }
  for (const group of alike.values()) add('differs', group.map(d => d.name), differsWords(group.map(d => d.name), group[0].people, rows))
  add('twin', twins, twins.length === 1 ? 'Two columns have this name.' : 'Two columns have each of these names.')
  add('unnamed', unnamed, unnamed.length === 1 ? 'A column has no name.' : `${count(unnamed.length)} columns have no name.`)
  for (const name of selections) add('selection', [name], `${name} is a saved selection. Rename the selection or the column.`)
  return {
    variables: drafts.map(({ now, texts, ...variable }) => {
      const after = now ? columnNamed(columns.columns, variable.name) : null
      return { ...variable, odd: oddWords(variable.name, now, after ? itemColumn(after, study.table) : columnOf(texts)) }
    }),
    notAdded,
    differing: differing.map(({ name, cells }) => ({ name, cells })),
    edits,
    reach: changed.size,
  }
}

// ── The plan ────────────────────────────────────────────────────────────────

export function planTable(table: ReadTable, study: TableStudy, answers: TableAnswers): TablePlan {
  const index = namesIn(study)
  const names = answers.names !== null && answers.names < table.head.length ? answers.names : namesColumn(table, index, study.participants.length)
  const all = found(table, names, study, index)

  const headless = headlessAs(table.head[names], all, study, index)

  // Whether the people a name fits can be one is judged with the table's values in: a value it gives them both settles a difference, a blank cell none.
  const several = all.filter(row => row.why === 'several')
  const asOne = several.length > 0 ? all.map((row): Placed => ({ ...row, to: row.why === 'several' || row.why === null ? row.fits : [], join: false, picked: false })) : []
  const gives = several.length > 0 ? columnsOf(table, names, asOne, peopleOf(asOne, study), study, answers).edits.map(edit => (edit.kind === 'set' ? { ...edit, values: edit.values.filter(v => v.value !== '') } : edit)) : []
  const settling = editColumns(study.columns, gives, study.table, study.selectionNames)
  const given = settling.ok ? settling.columns : study.columns
  const aparts = new Map(several.map(row => {
    const conflicts = valueConflicts(given, study.table, [{ ids: row.fits.slice(1), into: row.fits[0] }])
    return [row.key, recordedApart(study, row.fits) ?? (conflicts.length > 0 ? conflictWords(conflicts, study.table) : null)]
  }))

  const asked: number[] = []
  let waits = false
  const placed = all.map((row, i): Placed => {
    const own = settled(row, aparts.get(row.key) ?? null, answers)
    const picked = answers.picks.get(row.key)
    // One person picked over an earlier table stands only while the two can be one.
    const pick = picked?.join && aparts.get(row.key) ? undefined : picked
    if (pick ?? own?.to.length === 0) asked.push(i)
    if (pick) return { ...row, to: pick.to.filter(id => study.table.isItem(id)), join: pick.join, picked: true }
    if (own === null) waits = true
    return { ...row, picked: false, ...(own ?? { to: [], join: false }) }
  })
  const people = peopleOf(placed, study)
  const { variables, notAdded, differing, edits, reach } = columnsOf(table, names, placed, people, study, answers)
  const joins = people.joined.map(({ ids, name }) => ({ ids: ids.slice(1), into: ids[0], name }))
  const out = placed.filter(row => row.to.length === 0 && !(waits && row.why === 'several' && !row.picked))
  return {
    names,
    headless,
    rows: placed.map(({ at, ...row }) => ({ ...row, lines: at.length, apart: aparts.get(row.key) ?? null })),
    asked,
    variables,
    notAdded,
    differing,
    unnamed: table.rows.flatMap(row => (row.cells[names] === '' ? [row.line] : [])),
    leftOut: { names: out.map(row => row.name), rows: out.reduce((n, row) => n + row.at.length, 0) },
    waits,
    people: { all: study.participants.length - joins.reduce((n, join) => n + join.ids.length, 0), reach },
    command: headless === null && (edits.length > 0 || joins.length > 0) ? { kind: 'variables', edits, ...(joins.length > 0 ? { joins } : {}) } : null,
  }
}

/**
 * Whether a table is about this study's participants: a name in it is one
 * of theirs or close, and a column could be added. Names that only share a
 * number with them do for a file somebody chose; a `stray` paste needs such
 * names in half of its rows, for half of the participants.
 */
export function tableFits(table: ReadTable, study: TableStudy, stray = false): boolean {
  const plan = planTable(table, study, NO_ANSWERS)
  const key = nameKey(table.head[plan.names])
  const fits = plan.rows.filter(row => row.fits.length > 0)
  const enough = fits.some(row => !row.byNumber) || (fits.length * 2 >= plan.rows.length && fits.length * 2 >= study.participants.length)
  return fits.length > 0 && (enough || !stray) && plan.variables.some(variable => variable.key !== key && variable.read !== 'No values')
}
