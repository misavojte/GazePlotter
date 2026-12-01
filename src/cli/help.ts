import { didYouMean, metricCatalog, metricDetail } from '$lib/data/analysis'
import { allScopes } from '$lib/data/analysis/metricWords'
import { OPERATION_HELP } from '$lib/data/analysis/operations'
import { PROJECTION_LEAVES } from '$lib/metrics/core/projection'
import { listMetrics } from '$lib/metrics/core/defineMetric'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { json, type Io } from './io'
import type { Values } from './options'

export const COMMAND_LINES = `  gazeplotter set     <study> [files...]  Make the study from recordings, or change it: the one command that writes and reads recordings
  gazeplotter inspect <study>             Participants, stimuli, AOIs, events, metrics, and the history of the study (JSON)
  gazeplotter run     <study>             The metrics table (CSV)
  gazeplotter help    [topic]             This text; help metrics [word]: the metrics; help operations [verb]: what --do takes
`

export const USAGE = `gazeplotter ${GAZEPLOTTER_VERSION}: eye-tracking metrics from recordings. Docs: https://gazeplotter.com/docs/advanced/headless

Usage:
${COMMAND_LINES}
Examples, in the order a first look takes:
  gazeplotter set study.gazeplotter rec.tsv events.csv
  gazeplotter inspect study.gazeplotter
  gazeplotter set study.gazeplotter --do 'design stimulus {task}_{difficulty}' --do 'select participants Experts P03 P07'
  gazeplotter run study.gazeplotter --metrics scalar --format wide --stimuli "Map *" --out trials.csv

set: the study comes first and is made when it is not there; recordings follow with their CSV event files. Every call is logged in the study.
  --do <operation|file>    An operation (help operations), or a file of them, one a line; repeatable, applied in order, each reported
  --prompt <id=value>      Answer a format question, repeatable (Tobii: tobii-parsing-input=<JSON config>)
Options for run:
  --metrics <ids>|all|scalar  Ids from inspect, comma-separated; all (but windowed); scalar (one number per trial)
  --participants <names>   Names, selections, or * patterns, comma-separated (default: all)
  --stimuli <names>        The same for stimuli
  --aois <names>           AOI selections or AOI names (or patterns), comma-separated: the other AOIs count as No_AOI (default: all)
  --hide-no-aoi            Leave out the No_AOI rows and columns; no value changes, as a plot's Hide No AOI
  --per <participant|selection>  Rows per participant (default: no across), or per item of --participants: each metric's across (mean or sum), N, SD
  --start, --end <ms|event>  ms from time 0, or an event in each trial: "Task start+200", "Question#2:end" (#n, #last, :end)
  --format <long|wide>     Table layout (default: long)
  --out <file.csv>         Write there, with <stem>.run.json (how to rerun) beside it
  --codebook, --decimal <.|,>  With --out, also <stem>-codebook.csv. Decimal separator (default: .)
Both: --lenient goes on without what could not be applied, and exits 0. --help, --version

Long table: Participant_ID, Participant, Stimulus, design columns, Metric, Unit, Value, plus as needed AOI, From_AOI,
To_AOI, Window_Start, Window_End, Participant_B. Wide: column per metric and cell. Metric = name asked by (all: instance id).
AOI rows include No_AOI and Any_Fixation: drop before summing. Empty Value = undefined (help metrics <metric> says when).
Trial without fixation: no rows (run record lists it).

--metrics: study instance as defined, else base metric in default form. Other forms (number per trial, median, one AOI,
switch count) = a metric operation for set; help metrics <metric> gives parameters, scopes, a line to copy.
Operations (set --do): rename, select, unselect, design, metric, noaoi; help operations has the grammar and examples.
  rename aois "Logo *" Logo
  select participants Experts P03 P07            (then: run --participants Experts; the same for aois, stimuli)
  metric medianFix = fixationDuration of any fixation stat median across mean
Each is said back; one that cannot be done is listed with its reason, and nothing is written.

Exit: 0 done. 1 error. 2 nothing computed: something not applied (all listed on stderr), or no rows.
`

export async function helpCommand(args: string[], _values: Values, io: Io): Promise<void> {
  const [topic, ...words] = args
  if (topic === undefined) return io.stdout(USAGE)
  if (topic === 'operations') return io.stdout(operationsHelp(words))
  if (topic !== 'metrics')
    throw new Error(`no help on ${topic}.${didYouMean(topic, ['metrics', 'operations'])} help alone lists the commands; help metrics the metrics; help operations the operations.`)
  const all = metricCatalog()
  // A word is a metric id, or else part of an id or a label; failing those,
  // of a parameter, a search tag, or the description.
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
  // One line a metric: enough to choose from; `help metrics <word>` has the rest.
  const line = (m: (typeof all)[number]) =>
    `${m.id.padEnd(30)}${m.unit.padEnd(12)}${m.shape.padEnd(24)}${m.description.slice(0, 70)}`
  io.stdout(`${all.map(line).join('\n')}\n\nhelp metrics <word> prints a metric in full: parameters, scopes, and a metric line to copy.\n`)
}

/** The metric line's clauses, as `help operations metric` prints them. */
const METRIC_CLAUSES = [
  'Clauses, in any order, each once (the line is stored in full: every clause below is written out):',
  '  name=value                     before the clauses: a parameter of the base metric (help metrics <base> lists them and their defaults)',
  '  of <scope>                     what to take; without it, the metric\'s own shape: one value per AOI, per AOI pair, ...',
  '  stat mean|median|max|min       after of any fixation, aoi, type or channel: collapses each participant\'s values to one number (within participant)',
  '  excluding self-transitions     after of total',
  '  window <n>ms [step <n>ms]      time windows; the unit is the metric\'s own and is written: ms, or fix (fixations) for the recurrence metrics',
  '  across mean|sum                then reduces the participants\' values to one (between participants); sum only for what adds up (counts, durations),',
  '                                 a share, a probability or a latency is averaged: across mean. run applies it with --per selection (one row per',
  '                                 selection, with N and SD); the default table has a row per participant and no across',
  '  label <text>                   the name shown for it (default: the id)',
  'A name that is also a keyword (all, stat, to, window, ...) goes in quotes: of aoi "stat". #3 is the AOI in position 3.',
  'A metric of an id that exists is replaced.',
]

/** `help operations [verb]`: the grammar of `--do`, from the table the parser reads. */
function operationsHelp(args: string[]): string {
  const [verb] = args
  const show = (o: (typeof OPERATION_HELP)[number]) => [o.grammar, `  ${o.does}`, ...o.examples.map(e => `  e.g. ${e}`)]
  if (verb !== undefined) {
    const o = OPERATION_HELP.find(h => h.verb === verb)
    if (!o) throw new Error(`no operation ${verb}.${didYouMean(verb, OPERATION_HELP.map(h => h.verb))} They are: ${OPERATION_HELP.map(h => h.verb).join(', ')}`)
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
      'A word with spaces is quoted: "Logo *". Each operation is said back; one that cannot be done is listed with its reason, and nothing is written (--lenient goes on).',
      'They apply in order, so a later line sees the names an earlier one gave. axis: stimuli participants categories aois events.',
      '',
      ...OPERATION_HELP.flatMap(o => [...show(o), '']),
      'help operations <verb> shows one in full; help operations metric also has the scopes and clauses of a metric.',
    ].join('\n') + '\n'
  )
}
