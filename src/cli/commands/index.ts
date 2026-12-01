/**
 * The commands, each said once: what follows it, the options it takes (any
 * other is refused), their checks, its line in the usage and its help. The
 * parser, the usage text and `<command> --help` all read this table.
 */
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
  /** Its options, as `--help` lists them; empty for none. */
  help: string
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
    help: `set: the study comes first and is made when it is not there; recordings follow with their CSV event files. Every call is logged in the study.
  --do <operation|file>    An operation (help operations), or a file of them, one a line; repeatable, applied in order, each reported
  --prompt <id=value>      Answer a format question, repeatable (Tobii: tobii-parsing-input=<JSON config>)
`,
    options: ['do', 'prompt', 'lenient'],
    check: promptProblems,
    run: setCommand,
  },
  inspect: {
    args: 'study',
    synopsis: ['<study>', 'Participants, stimuli, AOIs, events, metrics, and the history of the study (JSON)'],
    help: '',
    options: [],
    run: inspectCommand,
  },
  run: {
    args: 'study',
    synopsis: ['<study>', 'The metrics table (CSV)'],
    help: `Options for run:
  --metrics <ids>|all|scalar  Ids from inspect, comma-separated; all (but windowed); scalar (one number per trial)
  --participants <names>   Names, selections, or * patterns, comma-separated (default: all)
  --stimuli <names>        The same for stimuli
  --aois <names>           AOI selections or AOI names (or patterns), comma-separated: the other AOIs count as No_AOI (default: all)
  --hide-no-aoi            Leave out the No_AOI rows and columns; no value changes, as a plot's Hide No AOI
  --start, --end <ms|event>  ms from time 0, or an event in each trial: "Task start+200", "Question#2:end" (#n, #last, :end)
  --format <long|wide>     Table layout (default: long)
  --out <file.csv>         Write there, with <stem>.run.json (how to rerun) beside it
  --codebook, --decimal <.|,>  With --out, also <stem>-codebook.csv. Decimal separator (default: .); , writes Excel's CSV: ; and a BOM
`,
    options: ['metrics', 'participants', 'stimuli', 'aois', 'hide-no-aoi', 'start', 'end', 'format', 'out', 'codebook', 'decimal', 'lenient'],
    check: runProblems,
    run: runCommand,
  },
  help: {
    args: 'topic',
    synopsis: ['[topic]', 'This text; help metrics [word]: the metrics; help operations [verb]: what --do takes'],
    help: '',
    options: [],
    run: async (args, _values, io): Promise<void> => (args.length === 0 ? io.stdout(usage()) : helpTopic(args, io)),
  },
} satisfies Record<string, Command>

export type CommandName = keyof typeof COMMANDS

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
  gazeplotter set study.gazeplotter --do 'design stimulus {task}_{difficulty}' --do 'select participants Experts P03 P07'
  gazeplotter run study.gazeplotter --metrics scalar --format wide --stimuli "Map *" --out trials.csv

${Object.values(COMMANDS)
  .map(c => c.help)
  .join('')}Both: --lenient goes on without what could not be applied, and exits 0. --help, --version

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
