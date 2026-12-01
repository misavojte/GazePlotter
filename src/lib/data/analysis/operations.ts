/**
 * Operations: the analysis of a study as lines of text, in the app's own words.
 *
 *   rename aois 'Logo *' Logo [in 'Map *']        (renaming to one name merges)
 *   selection participants Experts = P03 P07       (makes the selection, or replaces the one of that name)
 *   design stimuli = {task}_{difficulty}
 *   metric medianFixation = fixationDuration of any fixation stat median across mean
 *   noaoi = 'No AOI' #cccccc
 *   remove selection participants Experts          (remove metric <id>, remove design stimuli)
 *
 * One shape: `<noun> <key> = <definition>` defines a thing, or replaces the
 * one of that key; `remove <noun> <key>` removes it; `rename` gives a name.
 * The first `=` that stands alone ends the key. One line is one change and
 * says what it did, or why it could not. Lines replay in order onto any
 * recordings, so a list of them is the analysis; the app writes the same
 * lines (`analysisToOperations`). Each line compiles to the input of
 * `applyAnalysis`, which stays the one place that changes a dataset, and has
 * a normal form, written out in full (defaults, units, quoting): that is
 * what a study's history keeps to replay. `OPERATIONS` is the table the
 * parser, `help operations` and every list of verbs read.
 */
import type { DataType } from '../types'
import {
  applyAnalysis,
  didYouMean,
  exportAnalysis,
  matcher,
  nearOrAll,
  type Analysis,
  type AnalysisInput,
  type Members,
} from './analysis'
import { listMetrics } from '$lib/metrics/core/defineMetric'
import { namedReferences } from '$lib/metrics/core/projection'
import { METRIC_GRAMMAR, parseMetric, printMetric } from './metricWords'
import { plainClone } from '$lib/data/plainClone'
import { countText } from '$lib/shared/format'
import { quote, tokens, words, type Tok } from './words'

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
export type Reserved = Parameters<typeof applyAnalysis>[2]

/** The lines of a text of operations: blank lines and `#` comments left out. */
export const operationLines = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line !== '' && !line.startsWith('#'))

const shown = (row: string[] | null | undefined) => (row ? row[1] || row[0] : undefined)

/** The displayed names of an axis, as [stimulus, row, name]; participants, stimuli and types have one table. */
function names(data: DataType, axis: Axis): [number, number, string | undefined][] {
  const table = { stimuli: data.stimuli, participants: data.participants, categories: data.categories }
  if (axis in table) return table[axis as keyof typeof table].data.map((row, i) => [0, i, shown(row)])
  const per = axis === 'aois' ? data.aois.data : data.eventData.data
  return per.flatMap((rows, s) => (rows ?? []).map((row, i) => [s, i, shown(row)] as [number, number, string | undefined]))
}

/** The rows of an axis with their name in the file and the name shown; `s` is the stimulus of an AOI or a channel. */
function entries(data: DataType, axis: Axis) {
  const table = { stimuli: data.stimuli, participants: data.participants, categories: data.categories }
  const tables = axis in table ? [table[axis as keyof typeof table].data] : axis === 'aois' ? data.aois.data : data.eventData.data
  return tables.flatMap((rows, s) => (rows ?? []).flatMap((row, r) => (row ? [{ s, r, file: row[0], shown: shown(row)! }] : [])))
}

type Entry = ReturnType<typeof entries>[number]

/**
 * A rename's `from` as the names it means: the names shown now (what
 * `inspect` lists, so renames chain), else the names in the file; `file:`
 * asks for a name in the file. Returns the renames by name in the file that
 * `applyAnalysis` takes, `null` to apply the line as written (a name in the
 * file, or a name shown that is still its name in the file), or why it is
 * unclear: a name shown for some rows and in the file of others.
 */
function renamesFor(data: DataType, axis: Axis, from: string, to: string, inKey: string | undefined): AnalysisInput['renames'] | string | null {
  if (from.startsWith('file:')) return { [axis]: axis === 'aois' || axis === 'events' ? { [inKey ?? '*']: [{ from: from.slice(5), to }] } : [{ from: from.slice(5), to }] }
  const stimulusName = (s: number) => shown(data.stimuli.data[s]) ?? ''
  // The stimuli `in` names, as the Analysis reads its keys: shown, in the file, or a pattern.
  const covered = (s: number) =>
    inKey === undefined || inKey === '*' || stimulusName(s) === inKey || data.stimuli.data[s]?.[0] === inKey.replace(/^file:/, '') || matcher(inKey)(stimulusName(s))
  const scoped = axis === 'aois' || axis === 'events'
  const all = entries(data, axis).filter(e => !scoped || covered(e.s))
  const pick = (name: (e: Entry) => string) => {
    const exact = all.filter(e => name(e) === from)
    return exact.length > 0 ? exact : all.filter(e => matcher(from)(name(e)))
  }
  const byShown = pick(e => e.shown)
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
  // Each stimulus by the name it is shown under, which covers what was merged into it.
  const per: Record<string, { from: string; to: string }[]> = Object.create(null)
  for (const s of new Set(byShown.map(e => e.s))) {
    const list = (per[stimulusName(s)] ??= [])
    for (const r of sources(byShown.filter(e => e.s === s))) if (!list.some(x => x.from === r.from)) list.push(r)
  }
  return { [axis]: per }
}

/** How many members the selection of that name has after an operation. */
function sizeOf(data: DataType, axis: Axis, name: string): number | undefined {
  switch (axis) {
    case 'participants':
      return data.participantsSelections.find(s => s.name === name)?.participantsIds.length
    case 'stimuli':
      return data.stimuliSelections?.find(s => s.name === name)?.memberIds.length
    case 'categories':
      return data.categoriesSelections?.find(s => s.name === name)?.memberIds.length
    case 'aois':
      return data.aois.selections?.find(s => s.name === name)?.names.length
    case 'events':
      return data.eventsSelections?.find(s => s.name === name)?.names.length
  }
}

const isAxis = (word: string | undefined): word is Axis => AXES.includes(word as Axis)
const badAxis = (word: string | undefined) =>
  `${word === undefined ? 'which axis?' : `no axis ${word}.${didYouMean(word, [...AXES])}`} It is one of ${AXES.join(', ')}.`

/** A `=` written as a word of its own: it ends the key of a definition. */
const isEquals = (t: Tok | undefined) => !!t && !t.quoted && t.text === '='

/** Why a metric names something these data lack (an AOI, an eye-movement type, an event channel), or nothing. A name some stimulus has is enough. */
function unknownReference(data: DataType, entry: NonNullable<AnalysisInput['metrics']>[number]): string | undefined {
  if (!entry.projection) return undefined
  const tables = {
    AOI: data.aois.data.flatMap(rows => (rows ?? []).map(shown)),
    'eye-movement type': data.categories.data.map(shown),
    'event channel': data.eventData.data.flatMap(rows => (rows ?? []).map(shown)),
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
function done(data: DataType, input: AnalysisInput, said: (after: DataType) => string, normal: string, reserved?: Reserved): Applied {
  try {
    const applied = applyAnalysis(data, input, reserved)
    if (applied.unmatched.length > 0) return { data, unmatched: applied.unmatched, said: '', normal: '' }
    return { data: applied.data, unmatched: [], said: said(applied.data), normal }
  } catch (error) {
    // A value that is not one (a metric of the wrong type): the line cannot be done.
    return fail(data, error instanceof Error ? error.message.replace(/^Analysis: /gm, '') : String(error))
  }
}

const fail = (data: DataType, why: string): Applied => ({ data, unmatched: [why], said: '', normal: '' })
const pointer = (verb: string) => ` (help operations ${verb})`

/** A selection, made or replaced in place; or removed. */
function select(data: DataType, axis: Axis, name: string, members: string[] | null, normal: string, reserved?: Reserved): Applied {
  const all: Members[] = exportAnalysis(data).selections[axis]
  const exists = all.some(s => s.name === name)
  if (members === null && !exists)
    return fail(data, `no ${axis} selection ${name}.${didYouMean(name, all.map(s => s.name)) || (all.length === 0 ? ' There are none.' : '')}`)
  // The selection keeps its place when it is replaced; the others are as they were.
  const list: Members[] = []
  for (const s of all) {
    if (s.name !== name) list.push(s)
    else if (members !== null && !list.some(t => t.name === name)) list.push({ name, members })
  }
  if (members !== null && !exists) list.push({ name, members })
  return done(
    data,
    { selections: { [axis]: list } },
    after => (members === null ? 'removed' : `${exists ? 'replaced' : 'made'}, ${countText(sizeOf(after, axis, name) ?? 0, SINGULAR[axis], NOUN[axis])}`),
    normal,
    reserved
  )
}

/** The verbs, in the order help shows them. */
export const OPERATIONS: readonly Verb[] = [
  {
    verb: 'rename',
    grammar: 'rename <axis> <from> <to> [in <stimulus>]',
    does:
      'Gives a name the analysis uses: to a name shown now (inspect lists them), else to a name in the file; file:<name> asks for the name in the file. ' +
      'Names renamed alike become one: this is merging, and it is said. `in` limits an AOI or event rename to the stimuli it names; * matches any characters.',
    examples: ["rename aois 'Logo *' Logo", "rename aois 'AOI 2' Text in Scene", 'rename participants P01_b P01'],
    apply(data, toks) {
      const [axis, from, to, inWord, stimulus, ...extra] = toks.map(t => t.text)
      if (!isAxis(axis)) return fail(data, badAxis(axis) + pointer('rename'))
      const scoped = axis === 'aois' || axis === 'events'
      if (from === undefined || to === undefined || extra.length > 0 || (inWord !== undefined && (!scoped || inWord !== 'in' || stimulus === undefined)))
        return fail(data, `usage: ${this.grammar}${scoped ? '' : ' (in only for aois and events)'}${pointer('rename')}`)
      const meant = renamesFor(data, axis, from, to, stimulus)
      if (typeof meant === 'string') return fail(data, meant)
      const rename = [{ from, to }]
      const renames = meant ?? (scoped ? { [axis]: { [stimulus ?? '*']: rename } } : { [axis]: rename })
      const normal = `rename ${axis} ${quote(from)} ${quote(to)}${stimulus !== undefined && stimulus !== '*' ? ` in ${quote(stimulus)}` : ''}`
      return done(data, { renames } as AnalysisInput, after => {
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
          (merged ? `, merged into ${to}` : '')
        )
      }, normal)
    },
  },
  {
    verb: 'selection',
    grammar: 'selection <axis> <name> = [members...]',
    does:
      'Makes the selection of that name, or replaces it. Members are names or * patterns. A selection filters: ' +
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
      return done(data, { noAoi: { displayedName, ...(color ? { color } : {}) } }, () => 'set', lineOf(displayedName, color))
    },
  },
  {
    verb: 'remove',
    grammar: 'remove selection <axis> <name> | remove metric <id> | remove design stimuli',
    does: 'Removes what a selection, metric or design line made. The recordings stay: a participant, stimulus or AOI is left out with run --participants, --stimuli, --aois.',
    examples: ['remove selection participants Experts', 'remove metric logoDwell', 'remove design stimuli'],
    apply(data, toks) {
      const [noun, ...key] = toks.map(t => t.text)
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
        return fail(data, `the recordings stay as they are: leave ${NOUN[noun]} out of a table with run --${noun === 'categories' || noun === 'events' ? 'aois' : noun}; remove takes selection, metric or design`)
      return fail(data, `${noun === undefined ? 'remove what?' : `no ${noun} to remove.${didYouMean(noun, ['selection', 'metric', 'design'])}`} usage: ${this.grammar}`)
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
function renamesInOrder(axis: 'stimuli' | 'participants' | 'categories', list: { from: string; to: string }[], names: readonly string[]): string[] {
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
  const namesOf = (axis: 'stimuli' | 'participants' | 'categories') => (data ? data[axis].data.flatMap(row => row ?? []) : [])
  for (const axis of ['stimuli', 'participants', 'categories'] as const) out.push(...renamesInOrder(axis, renames[axis], namesOf(axis)))
  for (const axis of ['aois', 'events'] as const) {
    const all = Object.values(renames[axis]).flat()
    for (const [stimulus, list] of Object.entries(renames[axis]))
      for (const r of list) out.push(`rename ${axis} ${fromWord(r.from, all)} ${quote(r.to)}${stimulus === '*' ? '' : ` in ${quote(stimulus)}`}`)
  }
  for (const axis of AXES) for (const s of selections[axis]) out.push(selectionLine(axis, s.name, s.members))
  out.push(`noaoi = ${quote(analysis.noAoi.displayedName)}${analysis.noAoi.color ? ` ${quote(analysis.noAoi.color)}` : ''}`)
  for (const m of analysis.metrics) out.push(printMetric(m))
  return out
}
