import { didYouMean, metricCatalog, metricDetail } from '$lib/data/analysis'
import { allScopes } from '$lib/data/analysis/metricWords'
import { OPERATIONS, VERBS } from '$lib/data/analysis/operations'
import { PROJECTION_LEAVES } from '$lib/metrics/core/projection'
import { listMetrics } from '$lib/metrics/core/defineMetric'
import { CAPABILITIES } from '$lib/data/capabilities'
import { remedyOf } from '$lib/data/ingest/formats/registry'
import { json, type Io } from './io'
import { plotsHelp } from './plotLine'

const TOPICS = ['metrics', 'operations', 'capabilities', 'plots']

/** `help <topic> [words]`: the metrics, the operations, or the capabilities. */
export async function helpTopic(args: string[], io: Io): Promise<void> {
  const [topic, ...words] = args
  if (topic === 'operations') return io.stdout(operationsHelp(words))
  if (topic === 'capabilities') return io.stdout(capabilitiesHelp())
  if (topic === 'plots') return io.stdout(plotsHelp(words))
  if (topic !== 'metrics')
    throw new Error(
      `no help on ${topic}.${didYouMean(topic, TOPICS)} help alone lists the commands; help metrics the metrics; help operations the operations; help capabilities what the data must have; help plots the plots.`
    )
  const all = metricCatalog()
  // Match order: metric id, part of an id or label, then parameter, tag, description.
  const none: string[] = []
  const wider = new Map(
    listMetrics().map(({ meta }) => [meta.id, [...meta.params.map(p => p.id), ...meta.searchTags, meta.description].join(' ').toLowerCase()])
  )
  const found = words.flatMap(word => {
    const w = word.toLowerCase()
    const named = all.filter(m => `${m.id} ${m.label}`.toLowerCase().includes(w)).map(m => m.id)
    const hits = all.some(m => m.id === word)
      ? [word]
      : named.length > 0
        ? named
        : all.filter(m => wider.get(m.id)!.includes(w)).map(m => m.id)
    if (hits.length === 0) none.push(`No base metric like ${word}.${didYouMean(word, all.map(m => m.id))}`)
    return hits
  })
  if (none.length > 0) throw new Error(none.join('\n'))
  if (words.length > 0) return io.stdout(json([...new Set(found)].map(id => metricDetail(id))))
  const line = (m: (typeof all)[number]) =>
    `${m.id.padEnd(30)}${m.unit.padEnd(12)}${m.shape.padEnd(24)}${m.description.slice(0, 70)}`
  io.stdout(`${all.map(line).join('\n')}\n\nhelp metrics <word> prints a metric in full: parameters, scopes, and a metric line to copy.\n`)
}

const METRIC_CLAUSES = [
  'Clauses, in any order, each once (the line is stored in full: every clause below is written out):',
  '  name=value                     before the clauses: a parameter of the base metric (help metrics <base> lists them and their defaults)',
  '  of <scope>                     what to take; without it, the metric\'s own shape: one value per AOI, per AOI pair, ...',
  '  stat mean|median|max|min       after of any fixation, aoi, type or channel: collapses each participant\'s values to one number (within participant)',
  '  excluding self-transitions     after of total',
  '  window <n>ms [step <n>ms]      time windows; the unit is the metric\'s own and is written: ms, or fix (fixations) for the recurrence metrics',
  '  across mean|sum                then reduces the participants\' values to one (between participants), where the app\'s plots summarise',
  '                                 participants; sum only for what adds up (counts, durations), a share, a probability or a latency is',
  '                                 averaged: across mean. The table has a row per participant: run never applies across',
  '  label <text>                   the name shown for it (default: the id)',
  "A name that is also a keyword (all, stat, to, window, ...) goes in quotes: of aoi 'stat'.",
  'A metric of an id that exists is replaced.',
]

/** `help capabilities`: each capability with its scope, meaning and the way to get it, from the registry. */
export function capabilitiesHelp(): string {
  return (
    [
      'Capabilities: what the data must have before a plot, metric or export can use it. inspect lists, per study, who has each and who lacks it.',
      '',
      ...CAPABILITIES.flatMap(c => {
        const remedy = remedyOf(c)
        return [`${c.key} (per ${c.scope}): ${c.meaning}`, ...(remedy ? [`  To get it: ${remedy.text}`] : []), '']
      }),
    ].join('\n')
  )
}

/** `help operations [verb]`: the grammar of `--do`, from the table the parser reads. */
function operationsHelp(args: string[]): string {
  const [verb] = args
  const show = (o: (typeof OPERATIONS)[number]) => [o.grammar, `  ${o.does}`, ...o.examples.map(e => `  e.g. ${e}`)]
  if (verb !== undefined) {
    const o = OPERATIONS.find(h => h.verb === verb)
    if (!o) throw new Error(`no operation ${verb}.${didYouMean(verb, VERBS)} They are: ${VERBS.join(', ')}`)
    const scopes =
      o.verb === 'metric'
        ? [
            '',
            'Scopes, after of (help metrics <base> lists the ones a base takes):',
            ...allScopes().map(({ words, kind }) => `  ${`of ${words}`.padEnd(34)}${PROJECTION_LEAVES[kind].hint}`),
            '',
            ...METRIC_CLAUSES,
          ]
        : []
    return `${[...show(o), ...scopes].join('\n')}\n`
  }
  return (
    [
      'Operations: one change per line. Pass each with set --do (repeat --do), or a file of lines (# comments, a whole line or at the end after a space; blank lines).',
      "One shape: <noun> <key> = <definition> defines a thing or replaces the one of that key; remove <noun> <key> removes it; rename gives a name.",
      "A word with spaces is quoted, in single quotes so the line passes in a shell's double ones: --do \"selection aois Faces = 'Women faces'\".",
      'Each operation is said back; one that cannot be done is listed with its reason, and nothing is written (--lenient goes on without it).',
      'They apply in order, so a later line sees the names an earlier one gave. axis: stimuli participants categories aois events.',
      '',
      ...OPERATIONS.flatMap(o => [...show(o), '']),
      'help operations <verb> shows one in full; help operations metric also has the scopes and clauses of a metric.',
    ].join('\n') + '\n'
  )
}
