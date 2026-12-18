/**
 * What a loaded dataset contains, as plain JSON: the names a caller needs
 * to choose stimuli, participants and selections, and the recording spans
 * the metrics will range over. The metrics are `metricInstances`.
 */
import { positionsText } from '$lib/data/library/placementOpen'
import { surfaceGroups, type CheckState } from '$lib/data/library/surfaces'
import { quote } from './words'
import { isNumeric, itemsByCode, numberOf } from '../variables/column'
import { fileRows } from '../aois/catalog'
import type { DataEngine } from '../engine/dataEngine.svelte'
import {
  getAllCategories,
  getAllParticipants,
  getAois,
  getEventChannels,
  eventsPastEnd,
  getNumberOfFixations,
  getParticipant,
  getParticipantEndTime,
  getParticipantsIds,
  getStimuli,
  getStimulus,
} from '../engine/selectors'
import { lastingEvents } from '../engine/lastingEvents'
import { countText } from '$lib/shared/format'
import type { DataType, DatasetHistoryEntry, StudyDesign } from '../types'
import { bitOf, capability, type CapabilitiesDocument, type CapabilityKey } from '../capabilities'
import { getMetric, getRecipe, listMetrics } from '$lib/metrics/core/defineMetric'
import { SUMMARY_STATISTIC_OPTIONS } from '$lib/metrics/core/params'
import { soundReductions } from '$lib/metrics/core/measurement'
import { effectiveReduction } from '$lib/metrics/core/aggregation'
import {
  PROJECTION_LEAVES,
  projectionOutputShape,
  type LeafProjection,
} from '$lib/metrics/core/projection'
import { recipeSupports } from '$lib/metrics/core/validation'
import { datasetCanFeed, instanceMatchesContract, instanceNeeds } from '$lib/metrics/filters'
import { METRIC_EXPORT_CONTRACT_LONG, baseEmptyWhen } from '../export/mappers/metrics'
import { significant } from '../export/encoders/csv'
import type { OutputShape } from '$lib/metrics/core/dsl'
import { createMetricInstance, type MetricInstance } from '$lib/metrics/instances'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { acceptedProjections, exportAnalysis, partRows, type Analysis } from './analysis'
import { printMetric, scopesFor } from './metricWords'
import { classificationSources, eyesFound } from '../eyeMovements/provenance'
import { CLASSIFIERS, presetOf, recordingRefusal, refusalText } from '../eyeMovements/methods'
import type { Classifier, ClassifierMethod } from '../eyeMovements/setting'
import { summarizeComparison, type ComparedMeasures, type SideMeasures } from '../eyeMovements/compare'
import { classificationLine } from './classificationWords'

export interface Inspection {
  gazeplotter: string
  /** What the data can feed: totals of participants, stimuli, recordings and trials, then per capability who has it, who lacks it and how to get it. */
  capabilities: CapabilitiesDocument
  /**
   * What the gaze was measured on, one entry per screen (or the real
   * pictures it was mapped onto), the one with the most trials first. Empty without gaze positions.
   */
  surfaces: SurfaceInspection[]
  participants: string[]
  /** The AOIs and the event channels, once, when every stimulus has the same; else each stimulus lists its own. */
  aois?: string[]
  events?: string[]
  /**
   * Event occurrences that start after their recording ended, by the end the
   * source gave: no time range reaches them. Left out when there are none.
   */
  eventsPastEnd?: { occurrences: number; recordings: number }
  stimuli: {
    name: string
    aois?: string[]
    events?: string[]
    /** Participants with no fixation on this stimulus: not recorded on it. Left out when there are none. */
    missing?: string[]
    /**
     * Its events that last, in the order the Start menu lists them, each as
     * `Task 5: 29 of 30, 2 markers skipped (P19)`: how many of the
     * participants recorded here have a range during it, when not all, and
     * the markers its pairing skipped, with whose (`--during` leaves those
     * recordings out). Left out when it has none.
     */
    lastingEvents?: string[]
    /** Latest recording end on this stimulus, in ms. */
    endMs: number
    /** Fixations off its picture or video are told apart: it has Outside_Stimulus rows, and no_aoi=skip_outside acts on it (elsewhere it works as keep). Left out where they are not. */
    outside?: true
  }[]
  categories: string[]
  /** What is known about the participants beside their recordings; absent when nothing is. Who has which value: the `variable` lines of the analysis. */
  variables?: InspectedVariable[]
  selections: Analysis['selections']
  /**
   * Per axis, a name shown that is not just its name in the file, with the
   * names in the file it stands for (`"Women faces": ["Maid-head", "Wife-head"]`):
   * where a name came from, for a Methods section. Absent when none is.
   */
  renamed?: Partial<Record<'participants' | 'stimuli' | 'categories' | 'aois' | 'events', Record<string, string[]>>>
  /**
   * The metric instances these data can feed, to name in `--metrics`; `table: false` marks one a
   * metrics table cannot hold as it is.
   */
  metrics: { id: string; shape: OutputShape; table?: false }[]
  /** What the names say (the `design` of an Analysis); absent when none is set. */
  design?: StudyDesign
  /** Every `set` on this study, oldest first; absent in files made elsewhere. */
  history?: DatasetHistoryEntry[]
  /** Who classified the eye movements, recording by recording, and the gaze samples behind them. */
  classification: ClassificationInspection
}

/** A surface as `inspect` prints it: the same checks as the Stimuli page shows above its pictures. */
export interface SurfaceInspection {
  /** The stimuli on it; left out when it is all of them. */
  stimuli?: string[]
  /** The people recorded on it; left out when it is all of them. */
  participants?: string[]
  /** Gaze pixels per degree at the centre, one value or the least and the most; left out without visual angle for everyone. */
  pxPerDegree?: number | [number, number]
  checks: {
    check: string
    /** `known`; `needed`: results using it may be wrong until it is said; `optional`: only degrees of visual angle need it; `unknown`: said to be unknowable, what needs it is missing. */
    state: CheckState
    value: string
    /** `tracker` or `typed`; `assumed` for coordinates nobody stated. */
    from?: string
    /** The least and the most where the value is their median. */
    spread?: string
    /** The stimuli it is open on, when not all of the surface's. */
    stimuli?: string[]
  }[]
  /**
   * The operations that answer what is open, for `set --do`, with … where a value goes or the choices
   * between bars; left out when nothing is open. Ask the person who ran the study: never guess from the gaze.
   */
  operations?: string[]
}

/** A variable as `inspect` prints it: its values with how many participants have each, and how many have none. Above 20 values `range` (numbers) or `different` (how many) in their place. */
export interface InspectedVariable {
  name: string
  type: 'number' | 'words'
  values?: { value: string; participants: number }[]
  range?: [number, number]
  different?: number
  without: number
}

/** The classification as `inspect` prints it. */
export interface ClassificationInspection {
  /** The operation line of the setting: `classification = ivt ...`, or `classification = file`. */
  setting: string
  /** The preset the method's values are, or custom; absent for the files. */
  preset?: string
  /** Said when the rows were made by another algorithm version: write the line again to classify with this build. */
  note?: string
  /**
   * One row per recording: its participant, who classified its eye
   * movements and the software that made a file's; with gaze samples, the
   * nominal rate, the eyes and the share of samples each eye was found in;
   * the capability it lacks for the method (its remedy is in
   * `capabilities.keys`), or why the method refused it.
   */
  recordings: InspectedRecording[]
  /** The methods paragraph; absent without eye movements. */
  methods?: string
  /** With `--classification <line>`: that classification beside the study's. */
  compared?: ComparedInspection
}

/** A value of the study's classification and of the compared one, in that order; null where a side did not classify the recording. */
export type ComparedPair = [number | null, number | null]

/** The measures of both classifications over some recordings. */
export interface ComparedRow {
  fixations: ComparedPair
  meanDurationMs: ComparedPair
  /** Share of recorded time in fixations. */
  timeInFixations: ComparedPair
  /** Share of the samples with no eye found that each labels fixation; absent without a sample table. */
  lostAsFixation?: ComparedPair
  /** Cohen's kappa over every recorded sample, fixation or not; null where not defined; absent without a sample table. */
  kappa?: number | null
}

/** `inspect --classification`: another classification of the same recordings beside the study's. */
export interface ComparedInspection {
  /** The compared classification's line, every value written out: `classification = <it>` right after this installs its rows without classifying again. */
  setting: string
  /** How to read the figures. */
  note: string
  /** Per recording either classifies; `lacking` or `refusal` say why the compared one left it unclassified. */
  recordings: (ComparedRow & { participant: string; lacking?: CapabilityKey; refusal?: string })[]
  /** Medians over the recordings both classify. */
  median: ComparedRow
  /** Those recordings pooled: fixations summed, mean duration over every fixation, time over all recorded time, kappa from the summed sample tables. */
  all: ComparedRow
}

/** A recording as `inspect` lists it under classification. */
export interface InspectedRecording {
  participant: string
  from: 'file' | ClassifierMethod | null
  software?: string
  hz?: number
  eyes?: string
  leftFound?: number | null
  rightFound?: number | null
  lacking?: CapabilityKey
  refusal?: string
}

const COMPARED_NOTE =
  'Pairs are [the study\'s classification, the compared one]. Recordings are cut at their stimulus sections; time in fixations is a share of recorded time. ' +
  'Kappa: Cohen\'s kappa of fixation or not over every recorded sample, given only where both sides lie on the samples\' clock; null where not defined (every sample in one class). ' +
  'With most samples fixation on both sides kappa swings with small changes: read it beside the counts. lostAsFixation: the share of samples with no eye found that each side calls fixation (gap interpolation).'

const rounded = (v: number | null, digits: number): number | null => (v === null ? null : Number(v.toFixed(digits)))

function comparedRow({ current, compared, kappa }: ComparedMeasures): ComparedRow {
  const pair = (of: (side: SideMeasures) => number | null, digits: number): ComparedPair => [
    current ? rounded(of(current), digits) : null,
    compared ? rounded(of(compared), digits) : null,
  ]
  return {
    fixations: pair(side => side.fixations, 1),
    meanDurationMs: pair(side => side.meanDurationMs, 1),
    timeInFixations: pair(side => side.timeInFixations, 4),
    ...(kappa !== undefined ? { lostAsFixation: pair(side => side.lostAsFixation, 4), kappa: rounded(kappa, 3) } : {}),
  }
}

/** The study's classification and `compared` (null: the files) side by side, per recording and overall. */
async function comparedOf(engine: DataEngine, data: DataType, compared: Classifier | null, participantName: (row: number) => string): Promise<ComparedInspection> {
  const comparisons = (await engine.compareClassification(compared)) ?? []
  const summary = summarizeComparison(comparisons)
  const { evidence } = data
  const samples = new Map(engine.gazeSources.map(source => [source.record.recording, source]))
  return {
    setting: classificationLine(compared),
    note: COMPARED_NOTE,
    recordings: summary.recordings.map(({ recording, measures }) => {
      const record = samples.get(recording)
      const why =
        measures.compared !== null
          ? null
          : compared === null
            ? { lacking: 'eyeMovements' as const }
            : record
              ? recordingRefusal(compared, record)
              : { lacking: 'gazeSamples' as const, refusal: null }
      return {
        participant: participantName(evidence.recordings[recording].participant),
        ...comparedRow(measures),
        ...(why?.lacking ? { lacking: why.lacking } : {}),
        ...(why && 'refusal' in why && why.refusal ? { refusal: refusalText(why.refusal) } : {}),
      }
    }),
    median: comparedRow(summary.median),
    all: comparedRow(summary.all),
  }
}

/**
 * The classification block of `inspect`: the setting, each recording's
 * source and samples, and the methods paragraph; with `compareWith`, that
 * classification beside the study's (`compared`).
 */
async function classificationOf(engine: DataEngine, data: DataType, compareWith?: { setting: Classifier | null }): Promise<ClassificationInspection> {
  const { evidence, classification: setting } = data
  const sources = classificationSources(evidence, engine.gazeSources, setting)
  const methods = [sources.methods, positionsText(engine, getStimuli(engine).map(s => s.id))].filter(Boolean).join(' ')
  const participantName = (row: number) => data.participants.itemName[data.participants.partItem[row]] ?? data.participants.partName[row] ?? ''
  const samples = new Map(evidence.samples.map(record => [record.recording, record]))
  const share = (n: number, of: number) => (of > 0 ? Number((n / of).toFixed(4)) : 0)
  const recordings: InspectedRecording[] = []
  for (const recording of evidence.recordings) {
    const source = sources.recordings[recording.id]
    const record = samples.get(recording.id)
    const found = record ? (await eyesFound(record, recording)).whole : null
    recordings.push({
      participant: participantName(recording.participant),
      from: source.from === 'derived' ? (setting?.method ?? null) : source.from,
      ...(source.software !== null ? { software: source.software } : {}),
      ...(record && found
        ? {
            hz: record.nominalHz,
            eyes: record.eyes,
            leftFound: record.eyes === 'right' ? null : share(found.left, found.samples),
            rightFound: record.eyes === 'left' ? null : share(found.right, found.samples),
          }
        : {}),
      ...(source.lacking ? { lacking: source.lacking } : {}),
      ...(source.refusal ? { refusal: refusalText(source.refusal) } : {}),
    })
  }
  return {
    setting: classificationLine(setting),
    ...(setting ? { preset: presetOf(setting) ?? 'custom' } : {}),
    ...(setting && setting.version !== CLASSIFIERS[setting.method].version
      ? { note: 'Made by an earlier GazePlotter. Write the classification line again to classify with this one.' }
      : {}),
    recordings,
    ...(methods ? { methods } : {}),
    ...(compareWith ? { compared: await comparedOf(engine, data, compareWith.setting, participantName) } : {}),
  }
}

/** A dataset's metric instances, less what these files cannot feed
 *  (event metrics without events, spatial ones without coordinates). */
export interface MetricInstances {
  metrics: {
    id: string
    label: string
    baseId: string
    shape: OutputShape
    unit: string
    params: Record<string, unknown>
    projection: MetricInstance['projection']
    /** Present, and false, on an instance a metrics table cannot hold as it is. */
    table?: false
  }[]
}

/** A stimulus's lasting events as `inspect` lists them; nothing when it has none. */
function lastingEventLines(engine: DataEngine, stimulusId: number): { lastingEvents?: string[] } {
  const rows = lastingEvents(engine, stimulusId)
  const meta = engine.metadata
  if (rows.length === 0 || !meta) return {}
  const recorded = getParticipantsIds(engine, {}, stimulusId)
  const derivation = engine.intervals
  const stimulusRows = new Set(meta.stimuli.partsOf(meta.stimuli.partItem[stimulusId]))
  return {
    lastingEvents: rows.map(row => {
      const defined = recorded.filter(id => row.defined[id] === 1).length
      // The markers skipped on this stimulus's rows, by participant, over every interval part of the name.
      let skipped = 0
      const who = new Set<string>()
      for (const channel of getEventChannels(engine, stimulusId)) {
        if (channel.name.trim() !== row.name) continue
        for (const part of meta.channels.partsOf(channel.id)) {
          for (const key of derivation.byPart.get(part)?.skippedCells ?? []) {
            if (!stimulusRows.has(Math.floor(key / derivation.participants))) continue
            skipped++
            who.add(getParticipant(engine, meta.participants.partItem[key % derivation.participants]).name)
          }
        }
      }
      const facts = [
        ...(defined < recorded.length ? [`${defined} of ${recorded.length}`] : []),
        ...(skipped > 0 ? [`${countText(skipped, 'marker')} skipped (${[...who].join(', ')})`] : []),
      ]
      return facts.length > 0 ? `${row.name}: ${facts.join(', ')}` : row.name
    }),
  }
}

/**
 * What a loaded dataset contains. `compareWith`: another classification
 * (null: the files') to compare with the study's, recording by recording
 * (`classification.compared`); its rows are held, so setting it next
 * installs them without classifying again.
 */
export async function inspect(engine: DataEngine, compareWith?: { setting: Classifier | null }): Promise<Inspection> {
  const data = engine.toDataType()
  if (!data) throw new Error('No dataset loaded')
  const participants = getAllParticipants(engine)
  const stimuli = getStimuli(engine).map(s => ({
    s,
    aois: getAois(engine, s.id).map(a => a.name),
    events: getEventChannels(engine, s.id).map(c => c.name),
  }))
  // A list every stimulus shares is said once; stimuli that differ each say theirs, when it is not empty.
  const same = (of: (row: (typeof stimuli)[number]) => string[]) =>
    stimuli.length > 0 && stimuli.every(row => of(row).join('\u0000') === of(stimuli[0]).join('\u0000'))
  const sharedAois = same(row => row.aois)
  const sharedEvents = same(row => row.events)
  const rows = stimuli.map(({ s, aois, events }) => {
    const missing = participants
      .filter(p => getNumberOfFixations(engine, s.id, p.id) === 0)
      .map(p => p.name)
    return {
      name: s.name,
      ...(!sharedAois && aois.length > 0 ? { aois } : {}),
      ...(!sharedEvents && events.length > 0 ? { events } : {}),
      ...(missing.length > 0 ? { missing } : {}),
      ...lastingEventLines(engine, s.id),
      // To the digits float32 storage holds, as the tables write it.
      endMs: Number(significant(Math.max(0, ...participants.map(p => getParticipantEndTime(engine, s.id, p.id))))),
      ...((engine.bitsOver([s.id]) & bitOf('stimulusSize')) !== 0 ? { outside: true as const } : {}),
    }
  })
  const classification = await classificationOf(engine, data, compareWith)
  const pastEnd = eventsPastEnd(engine)
  return {
    gazeplotter: GAZEPLOTTER_VERSION,
    capabilities: engine.capabilities,
    surfaces: surfacesOf(engine),
    participants: participants.map(p => p.name),
    ...(sharedAois && stimuli[0].aois.length > 0 ? { aois: stimuli[0].aois } : {}),
    ...(sharedEvents && stimuli[0].events.length > 0 ? { events: stimuli[0].events } : {}),
    ...(pastEnd.occurrences > 0 ? { eventsPastEnd: pastEnd } : {}),
    stimuli: rows,
    categories: getAllCategories(engine).map(c => c.name),
    ...(data.participantsVariables.columns.length > 0 ? { variables: variablesOf(data) } : {}),
    selections: exportAnalysis(data).selections,
    ...renamedOf(data),
    metrics: metricInstances(engine).map(({ id, shape, table }) => ({ id, shape, ...(table === false ? { table } : {}) })),
    ...(data.design ? { design: data.design } : {}),
    ...(data.history ? { history: data.history } : {}),
    classification,
  }
}

/** How many values are listed one by one. */
const LISTED = 20

function variablesOf({ participants, participantsVariables }: DataType): InspectedVariable[] {
  return participantsVariables.columns.map(column => {
    const people = itemsByCode(column, participants)
    const having = (code: number) => people.get(code)?.length ?? 0
    const { levels } = column
    const number = isNumeric(column)
    return {
      name: column.name,
      type: number ? 'number' : 'words',
      ...(levels.length <= LISTED
        ? { values: levels.map(level => ({ value: level.name, participants: having(level.id) })) }
        : number
          ? { range: [numberOf(levels[0].name), numberOf(levels[levels.length - 1].name)] }
          : { different: levels.length }),
      without: having(0),
    }
  })
}

function surfacesOf(engine: DataEngine): SurfaceInspection[] {
  const name = (id: number) => getStimulus(engine, id).name
  const all = { stimuli: getStimuli(engine).length, participants: getAllParticipants(engine).length }
  return surfaceGroups(engine, names => names.map(quote).join(' ')).map(({ stimuli, participants, pxPerDegree, checks, operations }) => {
    const [least, most] = pxPerDegree?.map(v => Number(v.toFixed(1))) ?? []
    return {
      ...(stimuli.length < all.stimuli ? { stimuli: stimuli.map(name) } : {}),
      ...(participants.length < all.participants ? { participants: participants.map(p => getParticipant(engine, p).name) } : {}),
      ...(pxPerDegree ? { pxPerDegree: least === most ? least : [least, most] } : {}),
      checks: checks.map(c => ({
        check: c.label,
        state: c.state,
        value: c.value.replaceAll(' × ', ' x '),
        ...(c.from ? { from: c.from } : {}),
        ...(c.spread ? { spread: c.spread } : {}),
        ...(c.stimuli.length > 0 && c.stimuli.length < stimuli.length ? { stimuli: c.stimuli.map(name) } : {}),
      })),
      ...(operations.length > 0 ? { operations } : {}),
    }
  })
}

/** `renamed`: each name shown with the names in the file under it, where those are not just itself. */
function renamedOf(data: DataType): Pick<Inspection, 'renamed'> {
  const rowsOf = {
    participants: [partRows(data.participants)],
    stimuli: [partRows(data.stimuli)],
    categories: [partRows(data.categories)],
    // A row that points at no AOI shows no name.
    aois: fileRows(data.aois, data.evidence, data.stimuli.partIds).rows.map(rows => rows.filter(row => row[1] !== '')),
    events: [partRows(data.channels).map(row => (row && row[1] !== '' ? row : null))],
  }
  const renamed: NonNullable<Inspection['renamed']> = {}
  for (const [axis, tables] of Object.entries(rowsOf) as [keyof typeof rowsOf, (string[] | null)[][]][]) {
    const files = new Map<string, Set<string>>()
    for (const row of tables.flatMap(rows => rows ?? [])) {
      if (!row) continue
      const name = row[1] || row[0]
      files.set(name, (files.get(name) ?? new Set()).add(row[0]))
    }
    const differ = [...files].filter(([name, from]) => from.size > 1 || !from.has(name))
    if (differ.length > 0) renamed[axis] = Object.fromEntries(differ.map(([name, from]) => [name, [...from]]))
  }
  return Object.keys(renamed).length > 0 ? { renamed } : {}
}

export function metricInstances(engine: DataEngine): MetricInstances['metrics'] {
  const data = engine.toDataType()
  if (!data) throw new Error('No dataset loaded')
  return data.metricInstances
    .filter(inst => datasetCanFeed(inst, engine.studyBits))
    .map(inst => ({
      id: inst.id,
      label: inst.label,
      baseId: inst.baseId,
      shape: projectionOutputShape(inst.projection),
      unit: getMetric(inst.baseId)?.meta.unit ?? '',
      params: inst.params,
      projection: inst.projection,
      // What this instance asks of the AOIs on a stimulus (its metric's needs and its switches').
      ...(instanceNeeds(inst).length > 0 ? { needs: instanceNeeds(inst) } : {}),
      ...(instanceMatchesContract(inst, METRIC_EXPORT_CONTRACT_LONG, engine.studyBits) ? {} : { table: false as const }),
    }))
}

/** The metric library itself: every base metric an instance can be built on. */
export function metricCatalog() {
  return listMetrics().map(({ meta }) => ({
    id: meta.id,
    label: meta.label,
    unit: meta.unit,
    shape: meta.rawShape,
    description: meta.description,
    params: meta.params.map(p => p.id),
  }))
}

/** Sentences keyed by the capability they apply to, keyed by what it is in words instead. */
const factsInWords = (sentences: Partial<Record<CapabilityKey, string>>): Record<string, string> =>
  Object.fromEntries((Object.entries(sentences) as [CapabilityKey, string][]).map(([key, sentence]) => [capability(key).what, sentence]))

const WINDOW = { windowSize: 1000, stepSize: 1000 }
const NAMELESS: LeafProjection['kind'][] = ['pick-any-fixation', 'aggregate-aoi', 'matrix-diagonal', 'matrix-aggregate']

/** The shapes a metrics table holds. */
const TABLE_SHAPES = [METRIC_EXPORT_CONTRACT_LONG.outputShape].flat()

/**
 * Everything needed to write an instance of one base metric into an
 * Analysis: its parameters with their defaults and allowed values, every
 * scope it accepts after `of` with what it gives (`table: false` marks one a
 * metrics table cannot hold), and `example`, a `metric` line as it would be
 * written. `undefined` for an unknown id.
 */
export function metricDetail(id: string) {
  const recipe = getRecipe(id)
  const meta = getMetric(id)?.meta
  if (!recipe || !meta) return undefined
  const projections = acceptedProjections(id)
  const fitsKind = (kind: LeafProjection['kind']) => TABLE_SHAPES.includes(PROJECTION_LEAVES[kind].outputShape)
  return {
    ...metricCatalog().find(m => m.id === id)!,
    /** When a Value is empty (undefined), not a number. */
    emptyWhen: baseEmptyWhen(id),
    params: meta.params.map(p => ({
      id: p.id,
      label: p.label,
      type: p.type,
      default: p.default,
      // Each choice with its help; a fact a sentence or an offer depends on is named in words.
      ...(p.options
        ? {
            options: p.options.map(o => ({
              value: o.value,
              label: o.label,
              help: o.help,
              ...(o.helpWith ? { helpWith: factsInWords(o.helpWith) } : {}),
              ...(o.helpWithout ? { helpWithout: factsInWords(o.helpWithout) } : {}),
              ...(o.onlyWith ? { onlyWith: capability(o.onlyWith).what } : {}),
              ...(o.worksAs ? { worksAs: o.worksAs } : {}),
            })),
          }
        : {}),
      ...(p.min !== undefined ? { min: p.min } : {}),
      ...(p.max !== undefined ? { max: p.max } : {}),
      ...(p.description ? { description: p.description } : {}),
      ...(p.descriptionWith ? { descriptionWith: factsInWords(p.descriptionWith) } : {}),
      // What the switch asks when true: needs it adds (see `needs`), and scopes it rules out.
      ...(p.whenOn
        ? {
            whenTrue: {
              ...(p.whenOn.needs ? { needs: [...p.whenOn.needs] } : {}),
              ...(p.whenOn.refusesLeaves ? { rulesOut: scopesFor(id).filter(s => p.whenOn?.refusesLeaves?.includes(s.kind)).map(s => `of ${s.words}`) } : {}),
            },
          }
        : {}),
    })),
    /**
     * What it asks of the AOIs shown on a stimulus, whatever its parameters
     * (`partition`: no two share a fixation; `known-visibility`: when each is
     * visible is known). A stimulus that does not meet one has no values for
     * it, and the table says why.
     */
    needs: [...meta.needs],
    /**
     * Over a time range that takes every occurrence (`#every`): `first`, the
     * value comes from the first occurrence only (latencies, first fixations);
     * `refused`, the metric has no value there (it compares one stretch of
     * gaze per participant); absent, every occurrence counts, the time between
     * them left out.
     */
    ...(meta.oneSpan ? { everyOccurrence: 'refused' } : meta.firstSpanOnly ? { everyOccurrence: 'first' } : {}),
    /** What follows `of` in a metric line, and what each gives. Without `of`: the metric's own shape. */
    scopes: [...new Set(scopesFor(id).map(s => s.kind))].map(kind => ({
      of: scopesFor(id).filter(s => s.kind === kind).map(s => s.words).join(' | '),
      gives:
        PROJECTION_LEAVES[kind].hint +
        (kind === 'matrix-aggregate' ? '; add `excluding self-transitions` to leave out self-transitions' : ''),
      ...(fitsKind(kind) ? {} : { table: false }),
    })),
    /** The values `across` takes: how participants' values become one in the plots that summarise participants. */
    reductions: soundReductions(meta.measurementClass),
    /** The one used when an entry sets none. */
    ...(soundReductions(meta.measurementClass).length > 0 ? { reduction: effectiveReduction(meta, undefined) } : {}),
    /** The values `stat` takes: how each participant's sample collapses, before `across` reduces the participants. */
    ...(meta.sampleSummary ? { statistics: SUMMARY_STATISTIC_OPTIONS.map(o => o.value) } : {}),
    /** Whether a projection giving one value or one per AOI can be cut into time windows. */
    windowed: projections.some(
      leaf => recipeSupports(recipe, { kind: 'windowed', window: WINDOW, inner: leaf }) === true
    )
      ? meta.windowUnit === 'ms'
        ? 'window 1000ms [step 500ms]'
        : 'window 10fix [step 5fix]'
      : false,
    /** What a window is counted in: milliseconds (`ms`), or fixations (`fix`); the unit is always written. */
    windowUnit: meta.windowUnit === 'ms' ? 'ms' : 'fix',
    /** A line to copy: a scope a metrics table can hold that needs no name (the bare line is the metric's own shape), everything written out. */
    example: printMetric(
      createMetricInstance({
        id: `my-${id}`,
        baseId: id,
        label: `my-${id}`,
        // A scope that needs no name (an AOI the reader has not got yet), when there is one; else the metric's own shape.
        projection: projections.find(leaf => NAMELESS.includes(leaf.kind) && fitsKind(leaf.kind)) ?? projections[0],
      })!
    ),
  }
}

