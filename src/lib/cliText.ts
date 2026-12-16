/**
 * What the command line says of itself, as plain text: each command's line,
 * help and example, and the guide for agents built from them and from the
 * verb table. One source for the command line's usage and `<command> --help`,
 * the site's llms.txt, and an MCP server's tool description, so none of them
 * teaches what another refuses. No Node and no handlers here: the site reads it.
 */
import { OPERATIONS } from './data/analysis/operations'
import { QUESTIONS } from './data/ingest/formats/questions'
import { answerForms } from './data/ingest/kernel/question'

/** Each question's answers: `begaze-eye=left|right`. */
const QUESTION_FORMS = QUESTIONS.map(q => `${q.id}=${answerForms(q).join('|')}`).join(', ')

export interface CommandText {
  /** Its row in the command list: arguments, then what it does. */
  synopsis: readonly [string, string]
  /** What `<command> --help` says under its synopsis: notes, then its options, a line each. */
  help: string
  /** A line to copy, shown in its help. */
  example: string
  /** What an agent most needs to know of it, after its line, in the guide. */
  agent: string
}

export const COMMAND_TEXT = {
  set: {
    synopsis: ['<study> [files...]', 'Make the study from recordings, or change it: the one command that writes and reads recordings'],
    help: `  The study comes first and is made when it is not there; recordings follow with their CSV event files, and are added to a study that is there. Every call is logged in the study.
  --do <line|file|study|->  An operation (help operations), a file of them, a study (its analysis), or - (piped in); repeatable, in order
  --prompt <id=answer>     Answer a format's question: ${QUESTION_FORMS}
  --lenient                Go on without what could not be applied (each listed), and exit 0
`,
    example: 'gazeplotter set study.gazeplotter rec.tsv events.csv',
    agent: 'given a study that is there, recordings are added to it, and `--do` changes it',
  },
  plan: {
    synopsis: ['<study>', 'What set --do would do, written nowhere, and the fixations each AOI gains and loses (JSON)'],
    help: `  --do <line|file|study|->  As for set: lines apply in order, each planned on the study the lines before it make
`,
    example: `gazeplotter plan study.gazeplotter --do "rename aois 'Logo *' Logo"`,
    agent: 'check an AOI change before set writes it: a join, a rename and a deleted AOI say which fixations move',
  },
  inspect: {
    synopsis: ['<study>', 'Participants, stimuli, AOIs, events, metrics, and the history of the study (JSON)'],
    help: `  The classification block says who classified each recording's eye movements (from: file, ivt, i2mc, or null for none), its samples' rate and eyes,
  what it lacks or why it was refused, and the methods paragraph to cite. capabilities: what each recording has. surfaces: what gaze was measured on, and the lines for set still open
  --classification <line>  Compare another classification with the study's, recording by recording: "i2mc", "ivt preset=attention", "file"
                           (or the whole line, "classification = i2mc"). Fixations, mean duration, time in fixations, sample kappa; nothing changes
`,
    example: 'gazeplotter inspect study.gazeplotter',
    agent: 'the names to use; take them from here, never guess them. surfaces holds the lines that say the screen and where pictures were shown: fill them from what the person says, never guess a size, a distance or a placement',
  },
  run: {
    synopsis: ['<study>', 'The metrics table (CSV)'],
    help: `  --metrics <ids>|all|scalar  Ids from inspect, comma-separated; all (but windowed); scalar (one number per recording)
  --participants <names>   Names, selections, or * patterns, comma-separated (default: all)
  --stimuli <names>        The same for stimuli
  --aois <names>           AOI selections or AOI names (or patterns), comma-separated: the other AOIs count as No_AOI (default: all)
  --hide-no-aoi            Leave out the No_AOI and Outside_Stimulus rows and columns; no value changes, as a plot's AOIs only
  --start, --end <ms|event>  ms from time 0, or an event in each recording with a shift: "Task start+200", "Question#2:end" (#n, #last, :end; #every on --start)
  --during <event>         The time range during a lasting event, every occurrence: "Task 3", "Task 3#2", "Task 3#last"; repeatable, adds Time_Range
  --rows <recording|occurrence>  One row per recording (default), or per occurrence of the range's start event, with Occurrence columns
  --format <long|wide>     Table layout (default: long)
  --out <file.csv>         Write there, with <stem>.run.json (how to rerun) beside it
  --codebook, --decimal <.|,>  With --out, also <stem>-codebook.csv. Decimal separator (default: .); , writes Excel's CSV: ; and a BOM
  --lenient                Go on without what could not be applied (each listed), and exit 0
`,
    example: 'gazeplotter run study.gazeplotter --metrics scalar --format wide --stimuli "Map *" --out recordings.csv',
    agent: 'notes on stderr say which recordings were left out and why; `--metrics` is required',
  },
  plot: {
    synopsis: ['<study>', 'One plot as a figure, from a plot line: SVG (marks and text stay editable) or PNG'],
    help: `  --do <line|file|->  plot [<name> =] <type> [key=value ...] (help plots); other lines change the study in memory first. --plot <name> picks one of several
  --out <file.svg|file.png|->  Needed: the extension says which, - prints the SVG. --dpi <n> sets a PNG's resolution (default: 96)
`,
    example: `gazeplotter plot study.gazeplotter --do "plot scarf stimuli='Map A' timeline=relative" --out scarf.svg`,
    agent: 'a figure the user can open or edit, written to --out (an SVG is large: do not print it with --out -); `help plots <type>` says what a plot takes; the picture of a stimulus is not drawn, its data are',
  },
  help: {
    synopsis: ['[topic]', 'The commands and their options; help metrics [word]: the metrics; help operations [verb]: what --do takes'],
    help: '',
    example: 'gazeplotter help metrics dwell',
    agent: 'learn the rest from the tool, not from a copy; `gazeplotter <command> --help` says what one command takes',
  },
} as const satisfies Record<string, CommandText>

/** The guide for an agent with a shell: the commands and the operations from their tables, then the rules. */
export function agentGuide(): string {
  const commands = Object.entries(COMMAND_TEXT)
    .map(([name, c]) => `- \`npx gazeplotter ${name} ${c.synopsis[0]}\`: ${c.synopsis[1]}; ${c.agent}.`)
    .join('\n')
  const operations = OPERATIONS.map(o => `- \`${o.grammar}\`: ${o.does.split('. ')[0].replace(/\.$/, '')}. E.g. \`${o.examples[0]}\``).join('\n')
  return `## Command line (for agents with a shell)

Analyse a user's eye-tracking export locally, no install: \`npx gazeplotter\` (Node.js 20+; pin the version you cite, \`npx gazeplotter@<version>\`; from Python or R on Windows the program is \`npx.cmd\`). Files are eye-tracker exports or CSV, with CSV event files; a \`.gazeplotter\` study is the app's workspace file. Data never leaves the machine. Prefer these numbers to recomputing metrics from raw rows: they are the values GazePlotter's plots show.

${commands}

Operations (\`set --do\`), one change a line. \`<noun> <key> = <definition>\` defines or replaces; \`remove <noun> <key>\` removes; \`rename\` gives a name:

${operations}

Pass several in a UTF-8 file (\`--do ops.txt\`: the analysis to keep and cite) or piped in (\`--do -\`); a study's whole analysis with \`--do other.gazeplotter\`. One on the command line: double quotes outside, single inside, which passes in every shell, Windows PowerShell 5.1 too: \`--do "selection aois Faces = 'Women faces' 'Children faces'"\`.

Rules: exit 0 done, 1 error, 2 something not applied (each listed on stderr) or an empty table. Never add \`--lenient\` to get past a name error: it skips, it does not correct. Times are milliseconds (\`--end 5\` is 5 ms). Drop the \`No_AOI\`, \`Outside_Stimulus\` and \`Any_Fixation\` rows before summing over AOIs; an empty value is undefined. A format that needs a decision asks it before reading, and nothing is read until it is answered: \`--prompt <id>=<answer>\`, from ${QUESTION_FORMS}; quote an answer that holds spaces. To report, keep \`<table>.run.json\` with the study: they hold the version, the hashes of the inputs, and every metric's line.

`
}
