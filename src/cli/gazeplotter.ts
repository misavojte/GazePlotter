/**
 * The engine on the command line. `main` is the program; `bin.ts` wires it
 * to the process so tests can run it in place.
 */
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, openAsBlob, readdirSync } from 'node:fs'
import { readFile, rename, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs, type ParseArgsConfig } from 'node:util'
import {
  ANALYSIS_FIELDS,
  ANALYSIS_SCHEMA,
  applyAnalysis,
  didYouMean,
  exportAnalysis,
  inspect,
  matcher,
  survivor,
  metricCatalog,
  metricDetail,
  metricInstances,
  type AnalysisInput,
} from '$lib/data/analysis'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import {
  getAllCategories,
  getAllParticipants,
  getAois,
  getEventChannels,
  getNumberOfFixations,
  getParticipant,
  getStimuli,
  getStimulus,
} from '$lib/data/engine/selectors'
import {
  METRIC_EXPORT_CONTRACT_LONG,
  METRIC_EXPORT_CONTRACT_WIDE,
  TABLE_COLUMNS,
  exportMetrics,
  inDefaultExport,
} from '$lib/data/export/mappers/metrics'
import { buildWorkspace } from '$lib/data/export/controller'
import { ingest } from '$lib/data/ingest/ingest'
import { eventRangeText } from '$lib/data/engine/timeWindow'
import type { DataCapabilities, DatasetHistoryEntry } from '$lib/data/types'
import { getMetric, getRecipe, listMetrics } from '$lib/metrics/core/defineMetric'
import { soundReductions } from '$lib/metrics/core/measurement'
import { leafOf, projectionOutputShape } from '$lib/metrics/core/projection'
import { ALL_SELECTION_LABEL } from '$lib/data/types'
import {
  datasetCanFeed,
  instanceMatchesContract,
  metricRequiredCapability,
} from '$lib/metrics/filters'
import {
  createDefaultMetricInstances,
  createMetricInstance,
  type MetricInstance,
} from '$lib/metrics/instances'
import { factorLevels, parseNamePattern } from '$lib/shared/namePattern'
import { GAZEPLOTTER_VERSION } from '$lib/version'

const COMMAND_LINES = `  gazeplotter set     <files...>    Recordings into a study file (--out), or changes a study: the only command that reads recordings
  gazeplotter inspect <study>       Participants, stimuli, AOIs, events in the study (JSON)
  gazeplotter catalog [study|word]  The metrics, a line each; with a study, those it can feed and its instances; a word: in full
  gazeplotter run     <study>       The metrics table (CSV)
`

const USAGE = `gazeplotter ${GAZEPLOTTER_VERSION}: eye-tracking metrics from recordings. Docs: https://gazeplotter.com/docs/advanced/headless

Usage:
${COMMAND_LINES}
Examples, in the order a first look takes:
  gazeplotter set rec.tsv --out study.gazeplotter
  gazeplotter inspect study.gazeplotter
  gazeplotter run study.gazeplotter --metrics scalar --format wide --stimuli "Map *" --out trials.csv

set takes recordings with their CSV event files, or a study to change; every call is logged in the study:
  --out <study.gazeplotter>  The study to write (required; the study itself to change it in place)
  --design <kind=pattern>  Conditions from names, a column each: stimulus="{task} k{k}" reads "Map k4" as Map, 4 (text outside {} is literal)
  --analysis <file|json>   One Analysis applied to the study: renames, selections, metrics, design (a study's own works too)
  --prompt <id=value>      Answer a format question, repeatable (Tobii: tobii-parsing-input=<JSON config>)
Options for run:
  --metrics <ids>|all|scalar  Ids from catalog, comma-separated; all (but windowed); scalar (one number per trial)
  --participants <names>   Names, selections, or * patterns, comma-separated (default: all)
  --stimuli <names>        The same for stimuli
  --per <participant|selection>  Rows per participant (default) or per item of --participants: mean or sum ("reduction"), N, SD
  --start, --end <ms|event>  ms from time 0, or an event in each trial: "Task start+200", "Question#2:end" (#n, #last, :end)
  --format <long|wide>     Table layout (default: long)
  --out <file.csv>         Write there, with <stem>.run.json (how to rerun) beside it
  --codebook, --decimal <.|,>  With --out, also <stem>-codebook.csv. Decimal separator (default: .)
Both: --lenient goes on without what could not be applied, and exits 0. --help, --version

Table (long): Participant_ID, Participant, Stimulus, Metric, Unit, Value, plus the columns a metric
needs: AOI, From_AOI and To_AOI, Window_Start and Window_End, Participant_B. Wide: a column per metric
and cell. Metric is the name you asked by; with all, the instance id. AOI also has
No_AOI (outside every AOI) and Any_Fixation (all, where a metric has it): leave both out before summing. An
empty Value is undefined (catalog <metric> says when). A trial with no fixation has no rows (the run record lists it).

--metrics computes an instance of the study as defined, or a base metric in its default form. Any other
form (one number per trial, a median, one AOI, a count of switches) is a metrics entry in an Analysis
for set: catalog <metric> prints the default, the parameters and projections a metric takes, and an
entry to copy. Projections: pick-any-fixation (the whole stimulus), pick-aoi, pick-category, pick-event,
aggregate-aoi, matrix-cell, matrix-row, matrix-col, matrix-diagonal, matrix-aggregate, and for most, windowed.

Analysis (set --analysis): every field is optional, and what it leaves out stays as it is.
  {"design": {"stimulus": "{task}_{difficulty}"},
   "renames": {"aois": {"*": [{"from": "Logo *", "to": "Logo"}]}},
   "selections": {"participants": [{"name": "Experts", "members": ["P03", "P07"]}]},
   "metrics": [{"id": "medianFixation", "baseId": "fixationDuration",
                "projection": {"kind": "pick-any-fixation", "statistic": "median"}},
               {"id": "switches", "baseId": "transitionCount", "params": {"mode": "visit"},
                "projection": {"kind": "matrix-aggregate", "reducer": "sum", "exclude": "diagonal"}}]}
  "from" is the name in the file; elsewhere a name is the one after renames. Those renamed to one name become one: AOIs, and stimuli or participants split across files.
  * matches any characters, in "from" and in the stimulus key: "*" is every stimulus, "Map *" those so named.

Exit: 0 done. 1 error. 2 nothing computed: something could not be applied (all listed on stderr), or no rows.
`

export interface Io {
  stdout(text: string): void
  stderr(text: string): void
}

const OPTIONS = {
  analysis: { type: 'string' },
  metrics: { type: 'string' },
  participants: { type: 'string' },
  stimuli: { type: 'string' },
  design: { type: 'string' },
  per: { type: 'string', default: 'participant' },
  format: { type: 'string', default: 'long' },
  start: { type: 'string' },
  end: { type: 'string' },
  codebook: { type: 'boolean', default: false },
  decimal: { type: 'string', default: '.' },
  out: { type: 'string' },
  prompt: { type: 'string', multiple: true, default: [] as string[] },
  lenient: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
  version: { type: 'boolean', default: false },
} satisfies NonNullable<ParseArgsConfig['options']>

type Option = keyof typeof OPTIONS
type Values = {
  [K in Option]: (typeof OPTIONS)[K] extends { multiple: true }
    ? string[]
    : (typeof OPTIONS)[K] extends { type: 'boolean' }
      ? boolean
      : (typeof OPTIONS)[K] extends { default: string }
        ? string
        : string | undefined
}

/** The options each command reads; any other is refused, never ignored. */
const TAKES: Record<string, string[]> = {
  set: ['analysis', 'design', 'prompt', 'lenient', 'out'],
  inspect: [],
  catalog: [],
  run: Object.keys(OPTIONS).filter(name => !['analysis', 'design', 'prompt'].includes(name)),
}
/** The options whose value is a comma-separated list. */
const LISTS = ['metrics', 'participants', 'stimuli']

/** A value that is one: not empty, not the next option taken for it, and
 *  for a list not commas alone. */
const hasValue = (value: string | undefined, inline: boolean | undefined, list: boolean) =>
  !!value && (inline || !value.startsWith('--')) && (!list || /[^,\s]/.test(value))

/** What is wrong with the values of the options, all of it. */
function valueProblems({ format, per, decimal, start, end, codebook, out, prompt, design }: Values): string[] {
  const problems: string[] = []
  if (design !== undefined)
    try {
      parseNamePattern(designFlag(design), TABLE_COLUMNS)
    } catch (error) {
      problems.push(`--design ${(error as Error).message}`)
    }
  if (format !== 'long' && format !== 'wide') problems.push(`--format is long or wide, not ${format}.`)
  if (per !== 'participant' && per !== 'selection') problems.push(`--per is participant or selection, not ${per}.`)
  else if (per === 'selection' && format === 'wide')
    problems.push('--per selection needs --format long: each value has its N and SD beside it (pivot that table for a wide one).')
  if (decimal !== '.' && decimal !== ',') problems.push(`--decimal is . or , not ${decimal}`)
  if (codebook && !out) problems.push('--codebook needs --out: the codebook is a second file.')
  if (out && (/(^|[\\/])\.?(\.csv)?$/i.test(out) || out.includes('*')))
    problems.push(`--out is a file name, not ${out}.`)
  const bounds = { start: start === undefined ? undefined : bound(start), end: end === undefined ? undefined : bound(end) }
  for (const [name, b] of Object.entries(bounds))
    if (b === null) problems.push(`--${name} is ms from time 0 or an event with an offset ("Task start+200"), not ${name === 'start' ? start : end}.`)
  // Only two times can be compared before the data are read.
  const [s, e] = [bounds.start, bounds.end]
  if (s && e && !s.event && !e.event && e.ms > 0 && e.ms <= s.ms) problems.push(`--end ${end} is not after --start ${start}.`)
  for (const pair of prompt) if (!pair.includes('=')) problems.push(`--prompt is id=value, not ${pair}.`)
  return problems
}

/**
 * A bound of the time range: a number of ms from time 0 (not negative), or an
 * event's displayed name with an optional signed offset in ms, `Task start+200`.
 * `null` when it is neither.
 */
function bound(text: string): { event?: string; occurrence?: number; point?: 'onset' | 'end'; ms: number } | null {
  const t = text.trim()
  if (/^\d+(\.\d+)?$/.test(t)) return { ms: Number(t) }
  // name, then #n or #last (the occurrence), :onset or :end (the point), then +ms or -ms.
  const m = /^(.*?\S)\s*(?:#\s*(\d+|last))?\s*(?::\s*(onset|end))?\s*(?:([+-])\s*(\d+(?:\.\d+)?))?$/i.exec(t)
  if (!m || /^[-+]?\d/.test(t) || m[2] === '0') return null
  return {
    event: m[1],
    ...(m[2] ? { occurrence: m[2].toLowerCase() === 'last' ? -1 : Number(m[2]) } : {}),
    ...(m[3] ? { point: m[3].toLowerCase() as 'onset' | 'end' } : {}),
    ms: m[5] ? Number(m[5]) * (m[4] === '-' ? -1 : 1) : 0,
  }
}

/** Exit 2: something asked for could not be applied. */
class Unmatched extends Error {}

export async function main(argv: string[], io: Io): Promise<number> {
  try {
    // Not strict: an unknown option is ours to report, with every other one.
    const { values, positionals, tokens } = parseArgs({
      args: argv,
      allowPositionals: true,
      tokens: true,
      strict: false,
      options: OPTIONS,
    })
    if (values.help) return io.stdout(USAGE), 0
    if (values.version) return io.stdout(`${GAZEPLOTTER_VERSION}\n`), 0
    const [command, ...rest] = positionals
    if (!command) return io.stderr(USAGE), 1

    // Every problem with the command line at once, so that one more try can fix them all.
    const known = Object.hasOwn(COMMANDS, command)
    const problems: string[] = []
    const given = new Set<string>()
    const unusable = new Set<string>()
    for (const token of tokens) {
      if (token.kind !== 'option') continue
      const { name, rawName } = token
      const option = Object.hasOwn(OPTIONS, name) ? OPTIONS[name as Option] : undefined
      const flaw = !option
        ? `Unknown option ${rawName}.${didYouMean(rawName, Object.keys(OPTIONS).map(o => `--${o}`))}`
        : known && !TAKES[command].includes(name)
          ? `${command} does not take --${name}` +
            (TAKES[command].length > 0 ? ` (it takes ${TAKES[command].map(o => `--${o}`).join(', ')}).` : '.')
          : given.has(name) && !('multiple' in option)
            ? `--${name} is given twice.${LISTS.includes(name) ? ' List its values in one, comma-separated.' : ''}`
            : option.type === 'boolean' && token.value !== undefined
              ? `--${name} takes no value.`
              : option.type === 'string' && !hasValue(token.value, token.inlineValue, LISTS.includes(name))
                ? `--${name} needs a value.`
                : null
      if (flaw) {
        problems.push(flaw)
        unusable.add(name)
      }
      given.add(name)
    }
    // The values as their types promise: an option with a flaw is as if not given.
    const clean = Object.fromEntries(
      Object.entries(OPTIONS).map(([name, option]) => {
        const value = values[name]
        const fallback = 'default' in option ? option.default : undefined
        if (Array.isArray(value)) return [name, value.filter(item => typeof item === 'string')]
        return [name, unusable.has(name) || value === undefined ? fallback : value]
      })
    ) as Values
    if (!known)
      problems.unshift(`Unknown command ${command}.${didYouMean(command, Object.keys(COMMANDS))}\n${COMMAND_LINES.trimEnd()}`)
    else {
      problems.push(...valueProblems(clean))
      if (rest.length === 0 && command !== 'catalog')
        problems.push(`${command} needs ${command === 'set' ? 'at least one file' : 'a study file'}.`)
      // Only set reads recordings; the others read what it made.
      else if (
        problems.length === 0 &&
        (command === 'inspect' || command === 'run'
          ? rest.length !== 1 || !isStudy(rest[0])
          : command === 'catalog' && rest.some(arg => !isStudy(arg) && existsSync(arg)))
      )
        problems.push(`${command} reads one study file (.gazeplotter): make it with set <files> --out study.gazeplotter`)
    }
    if (problems.length > 0) throw new Error(`${problems.join('\n')} See --help.`)
    await COMMANDS[command](command === 'catalog' ? rest : expand(rest), clean, io)
    return 0
  } catch (error) {
    io.stderr(`gazeplotter: ${error instanceof Error ? error.message : String(error)}\n`)
    return error instanceof Unmatched ? 2 : 1
  }
}

const isStudy = (path: string) => /\.gazeplotter$/i.test(path)

const COMMANDS: Record<string, (paths: string[], values: Values, io: Io) => Promise<void>> = {
  async catalog(args, values, io) {
    // A file among the arguments is the data: the metrics it can feed, and its instances. The rest are words.
    const files = expand(args.filter(isStudy))
    const words = args.filter(arg => !isStudy(arg))
    const engine = files.length > 0 ? (await load(files, values, io)).engine : null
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
    // One line a metric: enough to choose from; `catalog <word>` has the rest.
    const feedable = (m: (typeof all)[number]) =>
      !engine ||
      engine.capabilities[metricRequiredCapability({ rawShape: m.shape, needsCoordinates: getMetric(m.id)?.meta.needsCoordinates })]
    const line = (m: (typeof all)[number]) =>
      `${m.id.padEnd(30)}${m.unit.padEnd(12)}${m.shape.padEnd(24)}${m.description.slice(0, 70)}`
    const cannot = all.filter(m => !feedable(m)).map(m => m.id)
    const instances = engine ? metricInstances(engine) : []
    io.stdout(
      all.filter(feedable).map(line).join('\n') +
        (cannot.length > 0 ? `\n\nThese files cannot feed (no event data or no coordinates): ${cannot.join(', ')}` : '') +
        (instances.length > 0
          ? `\n\nInstances in these files (name them in --metrics):\n` +
            instances.map(i => `${i.id.padEnd(40)}${i.shape}${i.table === false ? ' (not in a table)' : ''}`).join('\n')
          : '') +
        '\n\ncatalog <word> prints a metric in full: parameters, projections, and an entry to copy.\n'
    )
  },
  async set(paths, values, io) {
    if (!values.out) throw new Error('set needs --out <study.gazeplotter>: the file the other commands read.')
    const out = values.out.toLowerCase().endsWith('.gazeplotter') ? values.out : `${values.out}.gazeplotter`
    // A study may be changed in place (it is the only input); anything else never overwrites what it reads.
    const sameFile = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase()
    const inPlace = paths.length === 1 && isStudy(paths[0]) && sameFile(paths[0], out)
    if (!inPlace && paths.some(source => sameFile(source, out)))
      throw new Error(`--out ${values.out} would overwrite ${out}, which this run reads; choose another name.`)
    const { engine, files, unmatched, analysis, designBefore } = await load(paths, values, io)
    // The design: the flag, else the Analysis's. Said back, to confirm how the names were read.
    const pattern = values.design === undefined ? engine.metadata!.design?.stimulus : designFlag(values.design)
    const by = pattern === undefined ? null : factorsFromNames(engine, getStimuli(engine).map(s => s.id), pattern, unmatched)
    settle(unmatched, values, io)
    if (by) io.stderr(by.note)
    // Where it came from: each recording by name, size and hash (what a study made from a study already has stays).
    const recordings = await Promise.all(
      paths.flatMap((path, i) => (isStudy(path) ? [] : [{ path, file: files[i] }])).map(async ({ path, file }) => ({
        name: file.name,
        bytes: file.size,
        sha256: await sha256(path),
      }))
    )
    // The audit trail: this call, with what it was given and what it changed.
    const input = analysis?.analysis
    const count = (lists: unknown): number =>
      Object.values((lists ?? {}) as Record<string, unknown>).reduce<number>(
        (sum, list) => sum + (Array.isArray(list) ? list.length : typeof list === 'object' && list ? count(list) : 0),
        0
      )
    const designAfter = by?.pattern ?? designBefore
    const entry: DatasetHistoryEntry = {
      when: new Date().toISOString(),
      gazeplotter: GAZEPLOTTER_VERSION,
      inputs: paths.map(path => basename(path)),
      options: [
        ...(values.design !== undefined ? [`--design=${values.design}`] : []),
        ...(analysis ? [`--analysis=${analysis.file}`] : []),
        ...values.prompt.map(pair => `--prompt=${pair}`),
        ...(values.lenient ? ['--lenient'] : []),
      ],
      ...(designAfter !== designBefore ? { design: [designBefore ?? null, designAfter ?? null] as [string | null, string | null] } : {}),
      ...(input ? { analysis: { renames: count(input.renames), selections: count(input.selections), metrics: input.metrics?.length ?? 0 } } : {}),
    }
    const data = {
      ...engine.toDataType()!,
      ...(by ? { design: { ...engine.metadata!.design, stimulus: by.pattern } } : {}),
      source: { gazeplotter: GAZEPLOTTER_VERSION, inputs: [...(engine.metadata!.source?.inputs ?? []), ...recordings] },
      history: [...(engine.metadata!.history ?? []), entry],
    }
    // The parsed segments and the Analysis, as the app saves them; no layout, and no media (the files carry none).
    const { content } = await buildWorkspace(data, [], null, { getBlob: () => null })
    // Written beside, then moved over: a study changed in place is never left half written.
    const temporary = `${out}.writing`
    await writeFile(temporary, Buffer.from(await content.arrayBuffer()))
      .then(() => rename(temporary, out))
      .catch(error => {
        throw new Error(`${out}: cannot write there (${(error as NodeJS.ErrnoException).code})`)
      })
    io.stderr(`Wrote ${out}: ${getAllParticipants(engine).length} participants, ${getStimuli(engine).length} stimuli\n`)
  },
  async inspect(paths, values, io) {
    const { engine } = await load(paths, values, io)
    io.stdout(json(inspect(engine)))
    io.stderr(
      'note: catalog <study> lists the metrics these data can feed. One number per trial for every metric that has one: ' +
        'run <study> --metrics scalar --format wide.\n'
    )
  },
  async run(paths, values, io) {
    const format = values.format as 'long' | 'wide'
    const { decimal } = values
    const startBound = values.start === undefined ? { ms: 0 } : bound(values.start)!
    const endBound = values.end === undefined ? { ms: 0 } : bound(values.end)!
    const timeStart = startBound.ms
    const timeEnd = endBound.ms
    // Seconds given for milliseconds compute over next to nothing: said, since the table would not.
    if (!endBound.event && timeEnd > 0 && timeEnd < 100)
      io.stderr(`warning: --end ${timeEnd} is ${timeEnd} milliseconds; for ${timeEnd} seconds write ${timeEnd * 1000}\n`)
    // The range in words, for the console and the run record: event ranges as the codebook words them.
    const rangeText =
      eventRangeText({
        start: timeStart,
        end: timeEnd,
        startEvent: startBound.event,
        endEvent: endBound.event,
        startOccurrence: startBound.occurrence,
        endOccurrence: endBound.occurrence,
        startPoint: startBound.point,
        endPoint: endBound.point,
      }) ??
      (timeStart || timeEnd
        ? timeEnd
          ? `t ∈ [${timeStart}, ${timeEnd}] ms`
          : `t ≥ ${timeStart} ms`
        : null)
    const out = values.out && (/\.csv$/i.test(values.out) ? values.out : `${values.out}.csv`)
    const stem = out?.slice(0, -4)
    // What the run reads is never what it writes.
    const same = (a: string, b: string) => resolve(a).toLowerCase() === resolve(b).toLowerCase()
    const written = out ? [out, `${stem}.run.json`, ...(values.codebook ? [`${stem}-codebook.csv`] : [])] : []
    const clash = written.find(target => paths.some(source => same(source, target)))
    if (clash) throw new Error(`--out ${values.out} would overwrite ${clash}, which this run reads; choose another name.`)

    const { engine, unmatched } = await load(paths, values, io)
    // The recordings are not read here, but they are what the study came from: never written over.
    const made = out && engine.metadata!.source?.inputs.find(i => i.name.toLowerCase() === basename(out).toLowerCase())
    if (made) throw new Error(`--out ${values.out} is named like ${made.name}, a recording this study was made from; choose another name.`)
    const instances = engine.metadata!.metricInstances
    const perSelection = values.per === 'selection'
    // A metric between participants has no value for one of them, so none to reduce across a selection.
    const whyNot = (inst: MetricInstance) =>
      perSelection && projectionOutputShape(inst.projection) === 'participant-pair-matrix'
        ? 'compares participants with each other, so it has no value per selection'
        : unfit(inst, format, engine.capabilities)
    // A metric in the table is a configured instance (base, parameters,
    // projection), never "a metric" in the abstract, so the choice is
    // explicit: named ids, every instance, or the Analysis that lists them.
    const fit = instances.filter(i => !whyNot(i))
    const groups = entityGroups(engine, 'participants', values.participants, unmatched)
    const participantIds = [...new Set(groups.flatMap(g => g.ids))]
    const stimulusIds = entityIds(engine, 'stimuli', values.stimuli, unmatched)
    // The study's design: what the stimulus names say.
    const pattern = engine.metadata!.design?.stimulus
    const by = pattern === undefined ? null : factorsFromNames(engine, stimulusIds, pattern, unmatched)
    // An event bound names a channel of these files (by displayed name, trimmed).
    const channels = [...new Set(getStimuli(engine).flatMap(st => getEventChannels(engine, st.id).map(c => c.displayedName.trim())))]
    for (const [name, b] of [['start', startBound], ['end', endBound]] as const) {
      if (!b.event || channels.includes(b.event)) continue
      unmatched.push(
        channels.length === 0
          ? `--${name} ${b.event}: these files have no event data; add the event files to the same command (docs/upload-data/events)`
          : `--${name}: no event ${b.event}.${nearOrAll(b.event, channels)}`
      )
    }
    if (!values.metrics) {
      settle(unmatched, values, io)
      const library = fit.map(i => `  ${i.id}  ${i.label}`)
      throw new Error(
        `Say which metrics to compute: --metrics <ids>, --metrics all, or --metrics scalar.\n` +
          `Instances in this dataset (catalog lists the base metrics):\n${library.join('\n')}`
      )
    }
    let chosen: MetricInstance[]
    let leftOut: MetricInstance[] = []
    let series: MetricInstance[] = []
    let shaped: MetricInstance[] = []
    // A set of instances by keyword: every one, or those giving one number per trial.
    const keyword = values.metrics?.trim().replace(/[\s,]+$/, '').toLowerCase()
    const scalarOnly = keyword === 'scalar'
    if (values.metrics && keyword !== 'all' && !scalarOnly) {
      // A key is an instance of this dataset (by id, then label), else a
      // starter instance, else a base metric, computed as its default
      // instance. Whichever it is, the table names it by the key.
      const starters = createDefaultMetricInstances()
      const known = [...instances, ...starters].map(i => i.id).concat(listMetrics().map(m => m.meta.id))
      const askedBy = new Map<string, string>()
      const instanceFor = (key: string): MetricInstance | string => {
        if (/^(all|scalar)$/i.test(key)) return `${key} stands alone: it is a set of instances, not one of a list`
        const hits = instances.filter(i => i.id === key)
        if (hits.length === 0) hits.push(...instances.filter(i => i.label === key))
        if (hits.length > 1) return `metric label ${key} is ambiguous: ${hits.map(h => h.id).join(', ')}`
        const inst = hits[0] ?? starters.find(i => i.id === key) ?? createMetricInstance({ baseId: key, id: key })
        if (!inst)
          return (
            `no metric ${key}.` +
            (didYouMean(key, known) || ' catalog <file> lists the instances; catalog <word> finds base metrics by a word of their name.')
          )
        if (askedBy.has(inst.id)) return `metric ${key} is ${askedBy.get(inst.id)} again`
        const why = whyNot(inst)
        if (why) return `metric ${key} ${why}`
        askedBy.set(inst.id, key)
        return { ...inst, id: key, label: key }
      }
      const resolved = values.metrics.split(',').map(s => s.trim()).filter(Boolean).map(instanceFor)
      unmatched.push(...resolved.filter(r => typeof r === 'string'))
      chosen = resolved.filter(r => typeof r !== 'string')
    } else {
      // Every instance the table holds, each named by its id: labels repeat.
      // `all` leaves time series out, as the app's export does.
      // `scalar` takes only those giving one number per trial, a table row each.
      const wanted = (i: MetricInstance) => !scalarOnly || projectionOutputShape(i.projection) === 'scalar'
      shaped = fit.filter(i => !wanted(i))
      series = fit.filter(i => wanted(i) && !inDefaultExport(i))
      chosen = fit.filter(i => wanted(i) && !series.includes(i)).map(inst => ({ ...inst, label: inst.id }))
      leftOut = instances.filter(i => !fit.includes(i) && wanted(i))
    }
    const missing = missingReferences(engine, chosen)
    unmatched.push(...missing.map(m => m.why))
    chosen = chosen.filter(inst => !missing.some(m => m.id === inst.id))
    // Asked to sum what can only be averaged: the mean would come out under the name of a sum.
    const unsound = perSelection
      ? chosen.filter(i => i.reduction && !soundReductions(getMetric(i.baseId)?.meta.measurementClass ?? 'relational').includes(i.reduction))
      : []
    for (const inst of unsound)
      unmatched.push(`metric ${inst.id}: reduction ${inst.reduction} does not apply to ${inst.baseId}, which can only be averaged`)
    chosen = chosen.filter(inst => !unsound.includes(inst))
    const notApplied = settle(unmatched, values, io)
    // Said, never silent.
    if (leftOut.length > 0)
      io.stderr(
        `warning: left out ${leftOut.length} instances this table cannot hold: ${leftOut.map(i => i.id).join(', ')}\n`
      )
    if (series.length > 0)
      io.stderr(
        `note: all leaves out ${series.length} windowed instances (a row per time window each): ` +
          `${series.map(i => i.id).join(', ')}. Name them in --metrics to compute them.\n`
      )
    if (shaped.length > 0)
      io.stderr(
        `note: scalar takes the ${chosen.length} instances giving one number per trial and leaves out ` +
          `${shaped.length} giving a value per AOI, AOI pair, participant pair, or time window.\n`
      )
    engine.setMetricInstances(chosen)

    const result = await exportMetrics(engine, {
      fileName: 'metrics',
      participantIds,
      ...(perSelection ? { groups: groups.map(g => ({ name: g.name, participantIds: g.ids })) } : {}),
      stimulusIds,
      ...(by ? { factors: by } : {}),
      metricInstanceIds: chosen.map(i => i.id),
      format,
      csvOptions: { decimalSeparator: decimal as '.' | ',' },
      timeStart,
      timeEnd,
      startEvent: startBound.event,
      endEvent: endBound.event,
      startOccurrence: startBound.occurrence,
      endOccurrence: endBound.occurrence,
      startPoint: startBound.point,
      endPoint: endBound.point,
      includeCodebook: values.codebook,
      recordedOnly: true,
    }).catch(error => {
      if (!(error instanceof RangeError && /string length/i.test(error.message))) throw error
      throw new Error(
        'The table is too large to build. Ask for fewer metrics, participants, or stimuli; ' +
          'a transition matrix has a row for every pair of AOIs, so grouping AOIs (renames in an Analysis) shrinks it most.'
      )
    })
    if (result.rows === 0) {
      if (!values.lenient) throw new Unmatched('the table has no rows')
      io.stderr('warning: the table has no rows\n')
    }
    for (const id of result.refMissing)
      io.stderr(`warning: ${id} names an AOI, type, or channel that some stimuli do not have (empty there)\n`)
    // Say that a range was applied, and how many trials it covers: the table alone does not show it.
    if (rangeText) {
      const trials = participantIds.length * stimulusIds.length
      io.stderr(
        `note: time range ${rangeText}` +
          (result.leftOut.length > 0 ? ` applied to ${trials - result.leftOut.length} of ${trials} trials` : ' applied to every trial') +
          (out ? `; ${stem}.run.json records it as timeRange\n` : '\n')
      )
    }
    // Trials missing the event the range starts or ends at have no time range, so no rows. (Not a windowed metric's windows.)
    if (result.leftOut.length > 0)
      io.stderr(
        `note: ${result.leftOut.length} trials lack an event the time range needs (${result.leftOut[0].reason}), so the table leaves them out; ` +
          (out ? `${stem}.run.json lists them as noTimeRange\n` : `e.g. ${result.leftOut[0].participant} on ${result.leftOut[0].stimulus}\n`)
      )
    // Trials a participant did not record have no rows: easy to miss when counting rows per trial.
    const emptyTrials = stimulusIds.flatMap(s =>
      participantIds
        .filter(p => getNumberOfFixations(engine, s, p) === 0)
        .map(p => ({ participant: getParticipant(engine, p).displayedName, stimulus: getStimulus(engine, s).displayedName }))
    )
    if (emptyTrials.length > 0)
      io.stderr(
        `note: ${emptyTrials.length} of ${participantIds.length * stimulusIds.length} trials (participant × stimulus) ` +
          'have no fixation, so the table leaves them out; ' +
          (out ? `${stem}.run.json lists them as emptyTrials\n` : 'inspect lists them per stimulus as missing\n')
      )
    // Shown for the person to confirm: how the names were read.
    if (by) io.stderr(by.note)
    // Metrics named on the command line come in one form each: say that there are others, and where.
    if (values.metrics) io.stderr(formsNote(chosen))

    // A text file ends with a newline; the app's download has none to add.
    const lines = (text: string) => (text.endsWith('\n') ? text : `${text}\n`)
    if (!out) return io.stdout(lines(result.dataContent))
    const write = (path: string, text: string) =>
      writeFile(path, text).catch(error => {
        throw new Error(`${path}: cannot write there (${(error as NodeJS.ErrnoException).code})`)
      })
    await write(out, lines(result.dataContent))
    if (result.codebookContent !== null) await write(`${stem}-codebook.csv`, lines(result.codebookContent))
    // `rerun` is the arguments that repeat the run: the study, and the options.
    const kept = (['metrics', 'participants', 'stimuli', 'per', 'start', 'end', 'format', 'decimal'] as const).flatMap(name =>
      values[name] !== undefined && values[name] !== (OPTIONS[name] as { default?: string }).default
        ? [`--${name}=${values[name]}`]
        : []
    )
    await write(
      `${stem}.run.json`,
      json({
        gazeplotter: GAZEPLOTTER_VERSION,
        // The study this read, and the recordings it was made from.
        study: { name: basename(paths[0]), bytes: (await stat(paths[0])).size, sha256: await sha256(paths[0]) },
        inputs: engine.metadata!.source?.inputs ?? [],
        participants: participantIds.map(id => getParticipant(engine, id).displayedName),
        stimuli: stimulusIds.map(id => getStimulus(engine, id).displayedName),
        // The pattern and what it made of the names, level by level.
        ...(by ? { design: { stimulus: by.pattern, factors: Object.fromEntries(by.names.map((name, i) => [name, by.levels[i]])) } } : {}),
        metrics: chosen.map(i => i.id),
        leftOut: [...leftOut, ...series, ...shaped].map(i => i.id),
        timeStart,
        timeEnd,
        // The time range in words, as the codebook gives it.
        ...(rangeText && (startBound.event || endBound.event) ? { timeRange: rangeText } : {}),
        format,
        per: values.per,
        decimal,
        rows: result.rows,
        emptyTrials,
        noTimeRange: result.leftOut,
        notApplied,
        rerun: [
          'run',
          ...paths,
          ...kept,
          ...(values.lenient ? ['--lenient'] : []),
        ],
      })
    )
    io.stderr(`Wrote ${result.rows} rows to ${out}\n`)
  },
}

/** `--design`: what the names say, `stimulus={task}_{difficulty}`; the pattern. Only stimulus names so far. */
function designFlag(text: string): string {
  const match = /^stimulus=(.+)$/s.exec(text)
  if (!match) throw new Error(`is stimulus=<pattern>, e.g. stimulus={task}_{difficulty}, not ${text}.`)
  return match[1]
}

/**
 * `--design`: the conditions written into the stimuli's displayed names (after
 * renames) as factors. A name that does not fit the pattern, or fits it in
 * more than one way, cannot be applied: reported once for all of them, and
 * under `--lenient` its factor cells stay empty. `note` is how the names were
 * read, to confirm: each factor's levels, and whether they make a full grid.
 */
function factorsFromNames(engine: DataEngine, stimulusIds: number[], source: string, unmatched: string[]) {
  const pattern = parseNamePattern(source, TABLE_COLUMNS)
  const none: string[] = []
  const unclear: string[] = []
  const read = new Map<number, string[]>()
  for (const id of stimulusIds) {
    const name = getStimulus(engine, id).displayedName
    const hit = pattern.match(name)
    if (hit === 'none') none.push(name)
    else if (hit === 'ambiguous') unclear.push(name)
    else read.set(id, hit)
  }
  const some = (names: string[]) => `${names.slice(0, 4).join(', ')}${names.length > 4 ? `, … (${names.length})` : ''}`
  if (none.length > 0)
    unmatched.push(`design stimulus=${source} does not fit ${none.length} of ${stimulusIds.length} stimuli: ${some(none)}`)
  if (unclear.length > 0)
    unmatched.push(
      `design stimulus=${source} fits ${unclear.length} stimuli in more than one way: ${some(unclear)}. ` +
        'Put text between the factors that only one place has.'
    )
  const rows = [...read.values()]
  const levels = factorLevels(rows, pattern.factors.length)
  const combinations = new Set(rows.map(row => row.join('\u0000'))).size
  const grid = levels.reduce((product, list) => product * list.length, 1)
  const note =
    `note: design stimulus=${source} read ${rows.length} of ${stimulusIds.length} stimuli: ` +
    pattern.factors.map((name, i) => `${name} = ${levels[i].join(', ')}`).join('; ') +
    ` (${combinations === grid ? `all ${grid} combinations` : `${combinations} of ${grid} combinations`}` +
    `${rows.length > combinations ? `, ${rows.length - combinations} stimuli repeating one` : ''})\n`
  return {
    pattern: source,
    names: pattern.factors,
    levels,
    note,
    of: (stimulusId: number) => read.get(stimulusId) ?? pattern.factors.map(() => ''),
  }
}

/**
 * That a metric is one form of a base metric, and where the others are:
 * printed after a table asked for with `--metrics`, the call an exploration
 * starts with, so the next step is in sight. Worded for any study; the forms
 * named first are those the table in hand suggests.
 */
function formsNote(chosen: MetricInstance[]): string {
  const shapes = new Set(chosen.map(i => projectionOutputShape(i.projection)))
  const perCell = shapes.has('aoi-vector') || shapes.has('aoi-pair-matrix')
  return (
    'note: each metric is computed in one form. catalog <metric> lists the others it takes (' +
    (perCell ? 'a value per AOI or AOI pair summed, averaged, or picked to one number per trial; ' : 'one AOI; ') +
    'a median; time windows), its parameters, and an entry to copy into an Analysis for set --analysis.\n'
  )
}

/** JSON indented by two spaces; a value that fits the line stays on it, and
 *  so does a list of plain values (names, numbers) of any length. */
const json = (value: unknown) => `${layout(value, '')}\n`
function layout(value: unknown, indent: string): string {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? 'null'
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.map(item => ['', item])
    : Object.entries(value).filter(([, item]) => item !== undefined)
  const [open, close] = Array.isArray(value) ? '[]' : '{}'
  if (entries.length === 0) return open + close
  const key = (name: string) => (Array.isArray(value) ? '' : `${JSON.stringify(name)}: `)
  const flat = open + entries.map(([name, item]) => key(name) + layout(item, '')).join(', ') + close
  const plain = Array.isArray(value) && value.every(item => typeof item !== 'object' || item === null)
  if (plain || (!flat.includes('\n') && indent.length + flat.length <= 110)) return flat
  const inner = `${indent}  `
  const lines = entries.map(([name, item]) => inner + key(name) + layout(item, inner))
  return `${open}\n${lines.join(',\n')}\n${indent}${close}`
}

/**
 * Nothing is computed over less than was asked for: what could not be
 * applied stops the run, each item named. `--lenient` goes on without them,
 * says so, and returns them for the run record.
 */
function settle(unmatched: string[], values: Values, io: Io): string[] {
  if (unmatched.length === 0) return []
  const list = unmatched.map(item => `  ${item}`).join('\n')
  if (!values.lenient)
    throw new Unmatched(`could not apply, so nothing was computed:\n${list}\n--lenient goes on without these.`)
  io.stderr(`warning: went on without:\n${list}\n`)
  return unmatched
}

/**
 * Why the table cannot hold this instance, or `null` when it can.
 * `instanceMatchesContract` decides; the reasons below name its gates, the
 * last one standing for any other.
 */
function unfit(inst: MetricInstance, format: 'long' | 'wide', caps: DataCapabilities): string | null {
  const contract = format === 'long' ? METRIC_EXPORT_CONTRACT_LONG : METRIC_EXPORT_CONTRACT_WIDE
  if (instanceMatchesContract(inst, contract, caps)) return null
  const recipe = getRecipe(inst.baseId)
  if (recipe && !datasetCanFeed(inst, caps)) {
    const need = { event: 'event data', spatial: 'fixation coordinates', segmented: 'gaze segments' }
    return `needs ${need[metricRequiredCapability(recipe)]}, which these files do not have`
  }
  if (inst.projection.kind === 'windowed' && format === 'wide')
    return 'is cut into time windows, which only --format long holds'
  return (
    `gives ${projectionOutputShape(inst.projection)}, which the table does not hold; ` +
    `catalog ${inst.baseId} lists its projections`
  )
}

/** The nearest known names (for a pattern, those it covers but for their
 *  case), or all of them when they are few. */
function nearOrAll(name: string, known: string[]): string {
  const covers = matcher(name.toLowerCase())
  const cased = name.includes('*') ? known.filter(k => covers(k.toLowerCase())).slice(0, 6) : []
  if (cased.length > 0) return ` Names are case-sensitive: ${cased.join(', ')}.`
  return didYouMean(name, known) || (known.length > 0 && known.length <= 12 ? ` There is ${known.join(', ')}.` : '')
}

const UNREADABLE = 'no such file, or it cannot be read'

/** Paths with `*` in the file name, for shells that leave it to the program. */
function expand(paths: string[]): string[] {
  return paths.flatMap(path => {
    if (!basename(path).includes('*') || existsSync(path)) return [path]
    // As the file system of the platform compares names.
    const fold = (name: string) => (process.platform === 'win32' ? name.toLowerCase() : name)
    const matches = matcher(fold(basename(path)))
    const found = existsSync(dirname(path))
      ? readdirSync(dirname(path)).filter(name => matches(fold(name))).sort()
      : []
    // Nothing matches: the path stays as it is, for `open` to report.
    return found.length > 0 ? found.map(name => join(dirname(path), name)) : [path]
  })
}

/** A projection naming an AOI, type, or channel that no stimulus of the files
 *  has. One that only some have is computed, empty on the others. */
function missingReferences(engine: DataEngine, chosen: MetricInstance[]): { id: string; why: string }[] {
  const names = (list: readonly { displayedName: string }[]) => list.map(item => item.displayedName)
  const stimulusIds = getStimuli(engine).map(s => s.id)
  const aois = new Set(stimulusIds.flatMap(id => names(getAois(engine, id))))
  const events = new Set(stimulusIds.flatMap(id => names(getEventChannels(engine, id))))
  const categories = new Set(names(getAllCategories(engine)))
  return chosen.flatMap(inst => {
    const leaf = leafOf(inst.projection) as unknown as Record<string, { by?: string; name?: string } | string>
    const absent = (known: Set<string>, what: string, name: unknown) =>
      typeof name === 'string' && !known.has(name)
        ? [{ id: inst.id, why: `metric ${inst.id}: no ${what} ${name}.${nearOrAll(name, [...known])}` }]
        : []
    return [
      ...['aoiRef', 'fromAoi', 'toAoi'].flatMap(key => {
        const ref = leaf[key]
        return typeof ref === 'object' && ref.by === 'name' ? absent(aois, 'AOI', ref.name) : []
      }),
      // The engine resolves these two trimmed, and an AOI as written.
      ...absent(categories, 'eye-movement type', typeof leaf.categoryName === 'string' && leaf.categoryName.trim()),
      ...absent(events, 'event channel', typeof leaf.eventName === 'string' && leaf.eventName.trim()),
    ]
  })
}

async function open(paths: string[]): Promise<File[]> {
  return Promise.all(
    paths.map(async p => {
      try {
        return new File([await openAsBlob(p)], basename(p))
      } catch {
        throw new Error(`${p}: ${basename(p).includes('*') ? 'no file matches' : UNREADABLE}`)
      }
    })
  )
}

/** The SHA-256 of what is in memory, or of the file at a path, read in pieces. */
const digest = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
function sha256(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('data', chunk => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')))
      .on('error', reject)
  })
}

/** Ingests the files and replays `--analysis` when given; `unmatched` is
 *  what of the Analysis could not be applied, for the command to settle. */
async function load(paths: string[], values: Values, io: Io) {
  const prompts = Object.fromEntries(
    values.prompt.map(pair => pair.split(/=(.*)/s).slice(0, 2) as [string, string])
  )
  // The Analysis first: inline JSON that a shell split at a space leaves a stray "file" behind.
  const analysis = values.analysis ? await loadAnalysis(values.analysis) : null
  const files = await open(paths)
  const loaded = await ingest(files, { prompts }).catch(error => {
    // The engine words its prompt hint for a caller in code.
    const message = (error instanceof Error ? error.message : String(error)).replace(
      /pass prompts: \{ '([^']+)': value \}/,
      'pass --prompt $1=<value>'
    )
    throw new Error(`${paths.join(', ')}: ${message}`)
  })
  for (const warning of loaded.warnings) io.stderr(`warning: ${warning}\n`)
  let unmatched: string[] = []
  // The design the data came with, before an Analysis may set it.
  const designBefore = loaded.engine.metadata?.design?.stimulus
  if (analysis) {
    const applied = applyAnalysis(loaded.engine.toDataType()!, analysis.analysis)
    unmatched = applied.unmatched
    loaded.engine.loadDataset(applied.data)
  }
  return { engine: loaded.engine, files, unmatched, analysis, designBefore }
}

/** The text of a file as an editor or a shell redirect may have written it:
 *  UTF-8, or UTF-16 of either byte order, with or without a byte-order mark. */
function decode(bytes: Buffer): string {
  const bigEndian = (bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] !== 0)
  const littleEndian = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] !== 0 && bytes[1] === 0)
  const text = bigEndian
    ? Buffer.from(bytes).swap16().toString('utf16le')
    : bytes.toString(littleEndian ? 'utf16le' : 'utf8')
  return text.replace(/^\uFEFF/, '')
}

/** An Analysis as a JSON file or inline JSON, or the Analysis of a workspace file. */
async function loadAnalysis(
  source: string
): Promise<{ analysis: AnalysisInput; file: string; sha256: string }> {
  const bytes = await readFile(source).catch(() => null)
  const inline = bytes === null && /^\s*'?\{/.test(source)
  if (bytes === null && !inline) throw new Error(`${source}: ${UNREADABLE}`)
  const file = bytes ? basename(source) : '(inline)'
  let parsed: unknown = null
  let jsonError = ''
  try {
    parsed = JSON.parse(bytes ? decode(bytes) : source)
  } catch (error) {
    jsonError = error instanceof Error ? error.message : String(error)
  }
  // An object with any field of an Analysis is one: `schema` may be left out, and is this build's then.
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.keys(parsed).some(key => ANALYSIS_FIELDS.includes(key))) {
    const { schema = ANALYSIS_SCHEMA } = parsed as { schema?: unknown }
    if (schema !== ANALYSIS_SCHEMA)
      throw new Error(`${file}: Analysis schema ${JSON.stringify(schema)}; this build reads ${ANALYSIS_SCHEMA}`)
    return { analysis: parsed as AnalysisInput, file, sha256: digest(bytes ?? source) }
  }
  const neither = `${file} is neither an Analysis (JSON with ${ANALYSIS_FIELDS.slice(2).join(', ')}) nor a workspace`
  // PowerShell hands a native program its argument without the double quotes
  // inside, and in pieces where it holds a space.
  const shell = '; a shell may have taken its quotes out or split it at a space: pass a file, or write \\" for each "'
  if (!bytes) throw new Error(jsonError ? `--analysis: ${jsonError}${shell}` : neither)
  // Not an Analysis: a workspace, as an archive or as JSON.
  const loaded = await ingest([new File([bytes], file)]).catch(() => null)
  if (loaded?.kind !== 'workspace')
    throw new Error(jsonError && /^\s*[{[]/.test(decode(bytes)) ? `${file}: ${jsonError}` : neither)
  return { analysis: exportAnalysis(loaded.engine.toDataType()!), file, sha256: digest(bytes) }
}

/**
 * Comma-separated items, each a saved selection, a displayed name, or a
 * pattern where `*` is any run of characters; a selection comes before an
 * entity of its name. An item that matches nothing is reported. Default:
 * every visible entity.
 */
function entityIds(
  engine: DataEngine,
  axis: 'participants' | 'stimuli',
  text: string | undefined,
  unmatched: string[]
): number[] {
  return [...new Set(entityGroups(engine, axis, text, unmatched).flatMap(g => g.ids))]
}

/** The same, item by item: each with the name it was asked by, and `All` for the default. */
function entityGroups(
  engine: DataEngine,
  axis: 'participants' | 'stimuli',
  text: string | undefined,
  unmatched: string[]
): { name: string; ids: number[] }[] {
  const entities = axis === 'participants' ? getAllParticipants(engine) : getStimuli(engine)
  if (!text) return [{ name: ALL_SELECTION_LABEL, ids: entities.map(e => e.id) }]
  const meta = engine.metadata!
  const selection = (name: string) =>
    axis === 'participants'
      ? meta.participantsSelections.find(s => s.name === name)?.participantsIds
      : meta.stimuliSelections?.find(s => s.name === name)?.memberIds
  const one = axis === 'stimuli' ? 'stimulus' : 'participant'
  // A selection or a name may itself hold a comma: the whole text is tried first.
  const items = selection(text) || entities.some(e => e.displayedName === text) ? [text] : text.split(',')
  const sameName = (name: string) =>
    (axis === 'participants' ? meta.participantsSelections : (meta.stimuliSelections ?? [])).filter(s => s.name === name).length
  // An item asked for twice is one item.
  return [...new Set(items.map(item => item.trim()))].flatMap(name => {
    if (!name) return []
    if (sameName(name) > 1) {
      unmatched.push(`${sameName(name)} ${one} selections are named ${name}: which is meant cannot be told`)
      return []
    }
    const members = selection(name)
    if (members?.length === 0) unmatched.push(`selection ${name} has no ${axis}`)
    if (members)
      return [{ name, ids: [...new Set(members.map(survivor(meta.merges, one)))].filter(id => entities.some(e => e.id === id)) }]
    const exact = entities.filter(e => e.displayedName === name)
    const matches = matcher(name)
    const hits = exact.length > 0 ? exact : entities.filter(e => matches(e.displayedName))
    if (hits.length === 0)
      unmatched.push(`no ${one} ${name}.${nearOrAll(name, entities.map(e => e.displayedName))}`)
    return [{ name, ids: hits.map(e => e.id) }]
  })
}
