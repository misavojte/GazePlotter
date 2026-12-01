/**
 * The commands, each said once: what follows it, the options it takes (any
 * other is refused), their checks, its line in the usage and its help. The
 * parser, the usage text and `<command> --help` all read this table.
 */
import { VERBS } from '$lib/data/analysis/operations'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { helpTopic } from '../help'
import type { Io } from '../io'
import { promptProblems, runProblems, type Option, type Values } from '../options'
import { inspectCommand } from './inspect'
import { runCommand } from './run'
import { setCommand } from './set'

export interface Command {
  /** What follows the command: the study (`set`: then files), or a help topic. */
  args: 'study' | 'study, files' | 'topic'
  /** Its row in the command list: arguments, then what it does. */
  synopsis: [string, string]
  /** What `<command> --help` says under its synopsis: notes, then its options, a line each. */
  help: string
  /** A line to copy, shown in its help. */
  example: string
  /** The options it takes; any other is refused, not ignored. */
  options: readonly Option[]
  /** Every problem with its option values, at once. */
  check?: (values: Values) => string[]
  run: (args: string[], values: Values, io: Io) => Promise<void>
}

export const COMMANDS = {
  set: {
    args: 'study, files',
    synopsis: ['<study> [files...]', 'Make the study from recordings, or change it: the one command that writes and reads recordings'],
    help: `  The study comes first and is made when it is not there; recordings follow with their CSV event files, and are added to a study that is there. Every call is logged in the study.
  --do <line|file|study|->  An operation (help operations), a file of them, a study (its analysis), or - (piped in); repeatable, in order
  --prompt <id=value>      Answer a format question. Tobii with an Event column: tobii-parsing-input=media|intervals|web, or "...=markers <start> <end>"
  --lenient                Go on without what could not be applied (each listed), and exit 0
`,
    example: "gazeplotter set study.gazeplotter rec.tsv events.csv",
    options: ['do', 'prompt', 'lenient'],
    check: promptProblems,
    run: setCommand,
  },
  inspect: {
    args: 'study',
    synopsis: ['<study>', 'Participants, stimuli, AOIs, events, metrics, and the history of the study (JSON)'],
    help: '',
    example: 'gazeplotter inspect study.gazeplotter',
    options: [],
    run: inspectCommand,
  },
  run: {
    args: 'study',
    synopsis: ['<study>', 'The metrics table (CSV)'],
    help: `  --metrics <ids>|all|scalar  Ids from inspect, comma-separated; all (but windowed); scalar (one number per trial)
  --participants <names>   Names, selections, or * patterns, comma-separated (default: all)
  --stimuli <names>        The same for stimuli
  --aois <names>           AOI selections or AOI names (or patterns), comma-separated: the other AOIs count as No_AOI (default: all)
  --hide-no-aoi            Leave out the No_AOI rows and columns; no value changes, as a plot's Hide No AOI
  --start, --end <ms|event>  ms from time 0, or an event in each trial: "Task start+200", "Question#2:end" (#n, #last, :end)
  --format <long|wide>     Table layout (default: long)
  --out <file.csv>         Write there, with <stem>.run.json (how to rerun) beside it
  --codebook, --decimal <.|,>  With --out, also <stem>-codebook.csv. Decimal separator (default: .); , writes Excel's CSV: ; and a BOM
  --lenient                Go on without what could not be applied (each listed), and exit 0
`,
    example: 'gazeplotter run study.gazeplotter --metrics scalar --format wide --stimuli "Map *" --out trials.csv',
    options: ['metrics', 'participants', 'stimuli', 'aois', 'hide-no-aoi', 'start', 'end', 'format', 'out', 'codebook', 'decimal', 'lenient'],
    check: runProblems,
    run: runCommand,
  },
  help: {
    args: 'topic',
    synopsis: ['[topic]', 'This text; help metrics [word]: the metrics; help operations [verb]: what --do takes'],
    help: '',
    example: 'gazeplotter help metrics dwell',
    options: [],
    run: async (args, _values, io): Promise<void> => (args.length === 0 ? io.stdout(usage()) : helpTopic(args, io)),
  },
} satisfies Record<string, Command>

export type CommandName = keyof typeof COMMANDS

/** `<command> --help`: that command alone. */
export function commandHelp(name: CommandName): string {
  const c: Command = COMMANDS[name]
  const [args, does] = c.synopsis
  return (
    `gazeplotter ${name} ${args}: ${does}\n${c.help}` +
    `Example:\n  ${c.example}\n` +
    'gazeplotter --help: every command, how to read the table, the operations, the exit codes.\n'
  )
}

/** The command list: one row per command. */
export const commandLines = (): string =>
  Object.entries(COMMANDS)
    .map(([name, { synopsis: [args, does] }]) => `  gazeplotter ${name.padEnd(7)} ${args.padEnd(19)} ${does}\n`)
    .join('')

/** `gazeplotter --help`: the commands, their options, and how to read what they give. */
export const usage = (): string => `gazeplotter ${GAZEPLOTTER_VERSION}: eye-tracking metrics from recordings. Docs: https://gazeplotter.com/docs/advanced/headless

Usage:
${commandLines()}
Examples, in the order a first look takes:
  gazeplotter set study.gazeplotter rec.tsv events.csv
  gazeplotter inspect study.gazeplotter
  gazeplotter set study.gazeplotter --do "design stimuli = {task}_{difficulty}" --do "selection participants Experts = P03 P07"
  gazeplotter run study.gazeplotter --metrics scalar --format wide --stimuli "Map *" --out trials.csv

${Object.entries(COMMANDS)
  .filter(([, c]) => c.help)
  .map(([name, c]) => `${name}:\n${c.help}`)
  .join('')}Any command: --help says what it takes (gazeplotter run --help); --version

Long table: Participant_ID, Participant, Stimulus, design columns, Metric, Unit, Value, plus as needed AOI, From_AOI,
To_AOI, Window_Start, Window_End, Participant_B. Wide: column per metric and cell. Metric = name asked by (all: instance id).
AOI rows include No_AOI and Any_Fixation: drop before summing. Empty Value = undefined (help metrics <metric> says when).
Trial without fixation: no rows (run record lists it).

--metrics: study instance as defined, else base metric in default form. Other forms (number per trial, median, one AOI,
switch count) = a metric operation for set; help metrics <metric> gives parameters, scopes, a line to copy.
Operations (set --do): ${VERBS.join(', ')}; help operations has the grammar and examples.
<noun> <key> = <definition> defines or replaces; remove <noun> <key> removes; rename gives a name. Quote names in '':
  rename aois 'Logo *' Logo
  selection participants Experts = P03 P07       (then: run --participants Experts; the same for aois, stimuli)
  metric medianFix = fixationDuration of any fixation stat median across mean
Each is said back; one that cannot be done is listed with its reason, and nothing is written. Many lines: a file, --do ops.txt.

Exit: 0 done. 1 error. 2 nothing computed: something not applied (all listed on stderr), or no rows.
`
