/**
 * Operations: the analysis of a study as lines of text, in the app's own words.
 *
 *   rename aois "Logo *" Logo [in "Map *"]      (merging is renaming to one name)
 *   select participants Experts P03 P07         (makes the selection, or replaces the one of that name)
 *   unselect participants Experts
 *   design stimulus {task}_{difficulty}
 *   metric medianFixation = fixationDuration of any fixation stat median across mean
 *   noaoi "No AOI" #cccccc
 *
 * One line is one change and says what it did, or why it could not. Lines
 * replay in order onto any recordings, so a list of them is the analysis;
 * the app writes the same lines (`analysisToOperations`). Each line compiles to
 * the input of `applyAnalysis`, which stays the one place that changes a
 * dataset, and has a normal form, written out in full (defaults, units,
 * quoting): that is what a study's history keeps to replay.
 */
import type { DataType, StudyDesign } from '../types'
import {
  applyAnalysis,
  didYouMean,
  exportAnalysis,
  type Analysis,
  type AnalysisInput,
  type Members,
} from './analysis'
import { listMetrics } from '$lib/metrics/core/defineMetric'
import { leafOf } from '$lib/metrics/core/projection'
import { METRIC_GRAMMAR, parseMetric, printMetric } from './metricWords'
import { quote, tokens, words } from './words'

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

/** `1 AOI`, `2 AOIs`. */
const count = (n: number, axis: Axis) => `${n} ${n === 1 ? SINGULAR[axis] : NOUN[axis]}`

/** The operations, as `help operations` tells them: grammar, what it does, and lines to copy. */
export const OPERATION_HELP = [
  {
    verb: 'rename',
    grammar: 'rename <axis> <from> <to> [in <stimulus>]',
    does:
      'Gives a name in the file the name the analysis uses. Names renamed alike become one: this is merging. ' +
      '`in` limits an AOI or event rename to the stimuli it names; * matches any characters.',
    examples: ['rename aois "Logo *" Logo', 'rename aois "AOI 2" Text in Scene', 'rename participants P01_b P01'],
  },
  {
    verb: 'select',
    grammar: 'select <axis> <name> [members...]',
    does: 'Makes the selection of that name, or replaces it. Members are names or * patterns. A selection is used by name: --participants, --stimuli, --aois.',
    examples: ['select participants Experts P03 P07', 'select aois Branding Logo Slogan'],
  },
  {
    verb: 'unselect',
    grammar: 'unselect <axis> <name>',
    does: 'Removes the selection of that name.',
    examples: ['unselect participants Experts'],
  },
  {
    verb: 'design',
    grammar: 'design stimulus <pattern>',
    does:
      'Reads conditions out of stimulus names, a column each: {task}_{difficulty} reads "Map_easy" as Map, easy. ' +
      'Text outside {} is literal and is not part of the value: {task} k{k} reads "Map k4" as Map, 4, and {task}_{step}pt reads "Map_10pt" as Map, 10, so the column is numbers. ' +
      'The pattern is the rest of the line, no quotes needed.',
    examples: ['design stimulus {task}_{difficulty}', 'design stimulus {task} k{k}', 'design stimulus {task}_{step}pt'],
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
  },
  {
    verb: 'noaoi',
    grammar: 'noaoi <name> [color]',
    does: 'How fixations on no AOI are named and coloured.',
    examples: ['noaoi "Elsewhere" #cccccc'],
  },
] as const

const GRAMMAR = OPERATION_HELP.map(o => o.grammar)
const VERBS = OPERATION_HELP.map(o => o.verb)
const pointer = (verb: string) => ` (help operations ${verb})`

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

/** Why a metric names something these data lack (an AOI, an eye-movement type, an event channel), or nothing. A name some stimulus has is enough. */
function unknownReference(data: DataType, entry: NonNullable<AnalysisInput['metrics']>[number]): string | undefined {
  if (!entry.projection) return undefined
  const leaf = leafOf(entry.projection) as unknown as Record<string, { by?: string; name?: string } | string | undefined>
  const tables = {
    AOI: data.aois.data.flatMap(rows => (rows ?? []).map(shown)),
    'eye-movement type': data.categories.data.map(shown),
    'event channel': data.eventData.data.flatMap(rows => (rows ?? []).map(shown)),
  }
  const absent = (what: keyof typeof tables, name: unknown, trim = false) => {
    if (typeof name !== 'string') return undefined
    const known = [...new Set(tables[what].filter((n): n is string => !!n).map(n => (trim ? n.trim() : n)))]
    if (known.includes(trim ? name.trim() : name)) return undefined
    return `no ${what} ${name}.${didYouMean(name, known) || (known.length > 0 && known.length <= 12 ? ` There is ${known.join(', ')}.` : '')}`
  }
  for (const key of ['aoiRef', 'fromAoi', 'toAoi']) {
    const ref = leaf[key]
    if (typeof ref === 'object' && ref.by === 'name') {
      const why = absent('AOI', ref.name)
      if (why) return why
    }
  }
  return absent('eye-movement type', leaf.categoryName, true) ?? absent('event channel', leaf.eventName, true)
}

/** A design pattern on its line: bare, unless it starts with a quote. */
const patternWord = (pattern: string) => (/^["']/.test(pattern) ? quote(pattern) : pattern)

/**
 * Applies one operation to `data`. A line that cannot be done changes nothing
 * and says why in `unmatched`, so the lines after it still run.
 */
export function applyOperation(data: DataType, line: string): Applied {
  const fail = (why: string): Applied => ({ data, unmatched: [why], said: '', normal: '' })
  let toks: ReturnType<typeof tokens>
  try {
    toks = tokens(line)
  } catch (error) {
    return fail(`${error instanceof Error ? error.message : error}`)
  }
  const [verb, ...args] = toks.map(t => t.text)
  const done = (input: AnalysisInput, said: (after: DataType) => string, normal: string): Applied => {
    try {
      const applied = applyAnalysis(data, input)
      return { data: applied.data, unmatched: applied.unmatched, said: said(applied.data), normal }
    } catch (error) {
      // A value that is not one (a metric of the wrong type): the line cannot be done.
      return fail(error instanceof Error ? error.message.replace(/^Analysis: /gm, '') : String(error))
    }
  }
  switch (verb) {
    case 'rename': {
      const [axis, from, to, inWord, stimulus, ...extra] = args
      if (!isAxis(axis)) return fail(badAxis(axis) + pointer('rename'))
      const scoped = axis === 'aois' || axis === 'events'
      if (from === undefined || to === undefined || extra.length > 0 || (inWord !== undefined && (!scoped || inWord !== 'in' || stimulus === undefined)))
        return fail(`usage: ${GRAMMAR[0]}${scoped ? '' : ' (in only for aois and events)'}${pointer('rename')}`)
      const rename = [{ from, to }]
      const renames = scoped ? { [axis]: { [stimulus ?? '*']: rename } } : { [axis]: rename }
      const normal = `rename ${axis} ${quote(from)} ${quote(to)}${stimulus !== undefined && stimulus !== '*' ? ` in ${quote(stimulus)}` : ''}`
      return done({ renames } as AnalysisInput, after => {
        const before = names(data, axis)
        const changed = names(after, axis).filter(([, , name], at) => name !== before[at]?.[2])
        if (changed.length === 0) return ''
        const trials = new Set(changed.map(c => c[0])).size
        return `${count(changed.length, axis)}${scoped ? ` in ${trials} ${trials === 1 ? 'stimulus' : 'stimuli'}` : ''}`
      }, normal)
    }
    case 'select':
    case 'unselect': {
      const [axis, name, ...members] = args
      if (!isAxis(axis)) return fail(badAxis(axis) + pointer(verb))
      if (name === undefined || (verb === 'unselect' && members.length > 0)) return fail(`usage: ${GRAMMAR[verb === 'select' ? 1 : 2]}${pointer(verb)}`)
      const all: Members[] = exportAnalysis(data).selections[axis]
      const exists = all.some(s => s.name === name)
      if (verb === 'unselect' && !exists)
        return fail(`no ${axis} selection ${name}.${didYouMean(name, all.map(s => s.name)) || (all.length === 0 ? ` There are none.` : '')}`)
      // The selection keeps its place when it is replaced; the others are as they were.
      const list: Members[] = []
      for (const s of all) {
        if (s.name !== name) list.push(s)
        else if (verb === 'select' && !list.some(t => t.name === name)) list.push({ name, members })
      }
      if (verb === 'select' && !exists) list.push({ name, members })
      const normal = [verb, axis, quote(name), ...members.map(quote)].join(' ')
      return done({ selections: { [axis]: list } }, after =>
        verb === 'unselect' ? 'removed' : `${exists ? 'replaced' : 'made'}, ${count(sizeOf(after, axis, name) ?? 0, axis)}`
      , normal)
    }
    case 'design': {
      // The pattern is the rest of the line, so that `{task} k{k}` needs no quotes; a quoted one is unquoted.
      const rest = line.trim().slice(verb.length).trim().replace(/^stimulus(?=\s|$)\s*/, '')
      let quoted: string[] = []
      try {
        quoted = words(rest)
      } catch {
        // an unclosed quote is part of the pattern
      }
      const pattern = quoted.length === 1 && /^["']/.test(rest) ? quoted[0] : rest
      if (args[0] !== 'stimulus' || !pattern) return fail(`usage: ${GRAMMAR[3]}${pointer('design')}`)
      const design: StudyDesign = { stimulus: pattern }
      return done({ design }, () => 'set', `design stimulus ${patternWord(pattern)}`)
    }
    case 'metric': {
      const parsed = parseMetric(toks.slice(1))
      if ('error' in parsed) return fail(`${parsed.error}${pointer('metric')}`)
      const { entry, normal } = parsed
      const id = entry.id ?? entry.baseId
      // The engine's objects are reactive proxies, which structuredClone refuses.
      const current = JSON.parse(JSON.stringify(data.metricInstances)) as typeof data.metricInstances
      const existing = current.find(m => m.id === id)
      // What a table asks for by an id must keep its meaning: an id is replaced by the same base only, and a base's own name is its own.
      if (existing && existing.baseId !== entry.baseId)
        return fail(`${id} is already the id of a ${existing.baseId} metric; giving it another base would change what asking for ${id} means. Choose another id${pointer('metric')}`)
      if (!existing && id !== entry.baseId && listMetrics().some(m => m.meta.id === id))
        return fail(`${id} is the name of the base metric ${id}; as the id of a ${entry.baseId} metric it would no longer mean that. Choose another id${pointer('metric')}`)
      const missing = unknownReference(data, entry)
      if (missing) return fail(missing)
      // A replaced metric keeps its place in the library.
      const metrics = existing ? current.map(m => (m.id === id ? entry : m)) : [...current, entry]
      return done({ metrics }, after =>
        after.metricInstances.some(m => m.id === id) ? (existing ? 'replaced' : 'added') + (normal === line.trim() ? '' : `: ${normal}`) : ''
      , normal)
    }
    case 'noaoi': {
      const [displayedName, color, ...extra] = args
      if (!displayedName || extra.length > 0) return fail(`usage: ${GRAMMAR[5]}${pointer('noaoi')}`)
      return done({ noAoi: { displayedName, ...(color ? { color } : {}) } }, () => 'set', `noaoi ${quote(displayedName)}${color ? ` ${quote(color)}` : ''}`)
    }
    default:
      return fail(
        verb === undefined
          ? 'an empty operation'
          : `no operation ${verb}.${didYouMean(verb, [...VERBS])} They are: ${VERBS.join(', ')} (help operations)`
      )
  }
}

/** The operations that make `analysis`, in the order that replays it. */
export function analysisToOperations(analysis: Analysis): string[] {
  const out: string[] = []
  if (analysis.design?.stimulus) out.push(`design stimulus ${patternWord(analysis.design.stimulus)}`)
  const { renames, selections } = analysis
  for (const axis of ['stimuli', 'participants', 'categories'] as const)
    for (const r of renames[axis]) out.push(`rename ${axis} ${quote(r.from)} ${quote(r.to)}`)
  for (const axis of ['aois', 'events'] as const)
    for (const [stimulus, list] of Object.entries(renames[axis]))
      for (const r of list) out.push(`rename ${axis} ${quote(r.from)} ${quote(r.to)}${stimulus === '*' ? '' : ` in ${quote(stimulus)}`}`)
  for (const axis of AXES)
    for (const s of selections[axis]) out.push(['select', axis, quote(s.name), ...s.members.map(quote)].join(' '))
  out.push(`noaoi ${quote(analysis.noAoi.displayedName)}${analysis.noAoi.color ? ` ${quote(analysis.noAoi.color)}` : ''}`)
  for (const m of analysis.metrics) out.push(printMetric(m))
  return out
}
