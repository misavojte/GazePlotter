/**
 * The Analysis: everything a workspace adds to raw recordings to turn them
 * into a study's analysis, keyed by displayed name so it replays onto other
 * recordings. It is a pure projection of the dataset, so a workspace file
 * already carries it; `exportAnalysis` reads it out, `applyAnalysis` replays
 * it. Names that fail to match are reported, never guessed.
 */
import { mergeParticipants } from '../merge/mergeParticipants'
import { mergeStimuli } from '../merge/mergeStimuli'
import type { DataType, EntitySelection, NameSelection, StudyDesign } from '../types'
import { getRecipe, listMetrics } from '$lib/metrics/core/defineMetric'
import { SUMMARY_STATISTIC_OPTIONS } from '$lib/metrics/core/params'
import {
  MATRIX_REDUCERS,
  PROJECTION_LEAVES,
  isSummaryLeafKind,
  leafOf,
  type LeafProjection,
  type Projection,
} from '$lib/metrics/core/projection'
import { recipeSupports } from '$lib/metrics/core/validation'
import {
  carrySummaryStatistic,
  createMetricInstance,
  type MetricInstance,
} from '$lib/metrics/instances'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { plainClone } from '$lib/data/plainClone'

export const ANALYSIS_SCHEMA = 1

/** A name in the source file and the name the analysis uses for it. */
export interface Rename {
  from: string
  to: string
}

/** A named selection and the displayed names of its members. */
export interface Members {
  name: string
  members: string[]
}

export interface Analysis {
  gazeplotter: string
  schema: typeof ANALYSIS_SCHEMA
  /** Conditions read out of names; absent when none is set. */
  design?: StudyDesign
  /** Per-stimulus tables (AOIs, event channels) are keyed by stimulus name. */
  renames: {
    stimuli: Rename[]
    participants: Rename[]
    categories: Rename[]
    aois: Record<string, Rename[]>
    events: Record<string, Rename[]>
  }
  selections: {
    participants: Members[]
    stimuli: Members[]
    categories: Members[]
    aois: Members[]
    events: Members[]
  }
  noAoi: DataType['noAoiTreatment']
  metrics: MetricInstance[]
}

/**
 * What `applyAnalysis` reads: an Analysis with any field left out (the
 * `schema` too: it is taken to be this build's), so one written by hand
 * states only what it changes. A metric needs its
 * `baseId` alone: the id defaults to the base id, the label to the id. A field
 * left out keeps what the dataset has (its metric library, its selections).
 */
export interface AnalysisInput {
  gazeplotter?: string
  schema?: typeof ANALYSIS_SCHEMA
  /** Conditions read out of names, such as `stimulus: "{task}_{difficulty}"`. */
  design?: StudyDesign
  renames?: Partial<Analysis['renames']>
  selections?: Partial<Analysis['selections']>
  noAoi?: Partial<Analysis['noAoi']>
  metrics?: (Partial<MetricInstance> & { baseId: string })[]
}

const RENAME = { from: 'name', to: 'name' }
const MEMBERS = { name: 'name', members: ['string'] }
const METRIC = {
  id: 'string',
  baseId: 'name',
  label: 'string',
  params: 'object',
  projection: 'object',
  reduction: 'string',
}
/** The fields an entry cannot do without. */
const NEEDS = new Map<object, string[]>([
  [RENAME, ['from', 'to']],
  [MEMBERS, ['name', 'members']],
  [METRIC, ['baseId']],
])

type Shape = string | Shape[] | { [key: string]: Shape }
/** The fields of an Analysis and their types: a type name, `name` for a
 *  string that is not empty, or the values a string may take as `a|b`. `*` is
 *  any key. */
const SHAPE: Shape = {
  gazeplotter: 'string',
  schema: 'number',
  design: { stimulus: 'name' },
  renames: {
    stimuli: [RENAME],
    participants: [RENAME],
    categories: [RENAME],
    aois: { '*': [RENAME] },
    events: { '*': [RENAME] },
  },
  selections: {
    participants: [MEMBERS],
    stimuli: [MEMBERS],
    categories: [MEMBERS],
    aois: [MEMBERS],
    events: [MEMBERS],
  },
  noAoi: { displayedName: 'string', color: 'string' },
  metrics: [METRIC],
}

/**
 * Holds `value` against `shape`. A value of the wrong type is collected in
 * `wrong` with its path (the file is not an Analysis there) and not looked
 * into further; a field the schema does not have is collected in `strays`,
 * as `unknown field <path>`.
 */
function checkShape(
  value: unknown,
  shape: Shape,
  path: string,
  report: { strays: string[]; wrong: string[] }
): void {
  const fail = (what: string) => report.wrong.push(`${path} must be ${what}, not ${JSON.stringify(value)}`)
  const isObject = typeof value === 'object' && value !== null && !Array.isArray(value)
  if (typeof shape === 'string') {
    if (shape.includes('|')) {
      if (!shape.split('|').includes(value as string)) fail(shape.replaceAll('|', ' or '))
    } else if (shape === 'name') {
      if (typeof value !== 'string' || value === '') fail('a name')
    } else if (shape === 'object' ? !isObject : typeof value !== shape) {
      fail(`a${shape === 'object' ? 'n' : ''} ${shape}`)
    }
  } else if (Array.isArray(shape)) {
    if (!Array.isArray(value)) fail('a list')
    else value.forEach((item, i) => checkShape(item, shape[0], `${path}[${i}]`, report))
  } else if (!isObject) {
    fail('an object')
  } else {
    const fields = value as Record<string, unknown>
    for (const key of NEEDS.get(shape) ?? [])
      if (!(key in fields)) report.wrong.push(`${path} needs ${key}`)
    for (const [key, item] of Object.entries(fields)) {
      const at = path ? `${path}.${key}` : key
      const inner = Object.hasOwn(shape, key) ? shape[key] : shape['*']
      if (inner === undefined) report.strays.push(`unknown field ${at}`)
      else checkShape(item, inner, at, report)
    }
  }
}

/** A name, or a pattern where `*` stands for any run of characters. */
export const matcher = (pattern: string): ((name: string) => boolean) => {
  if (!pattern.includes('*')) return name => name === pattern
  const parts = pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
  const expression = new RegExp(`^${parts.join('.*')}$`)
  return name => expression.test(name)
}

/** " Did you mean a, b?" for the known names nearest to `key`, else "". */
export function didYouMean(key: string, known: string[]): string {
  const k = key.toLowerCase()
  const distance = (a: string, b: string) => {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i)
    for (let i = 1; i <= a.length; i++) {
      const next = [i]
      for (let j = 1; j <= b.length; j++)
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      row = next
    }
    return row[b.length]
  }
  // Nearest first: a name that holds the key or is held by it, then by edits.
  const far = (name: string) => {
    const n = name.toLowerCase()
    return n.includes(k) || k.includes(n) ? 0 : distance(k, n)
  }
  const near = [...new Set(known)].filter(name => far(name) <= 2).sort((a, b) => far(a) - far(b))
  return near.length > 0 ? ` Did you mean ${near.slice(0, 6).join(', ')}?` : ''
}

/** Nearest known names (case-only misses for a pattern), or all when few. */
export function nearOrAll(name: string, known: string[]): string {
  const covers = matcher(name.toLowerCase())
  const cased = name.includes('*') ? known.filter(k => covers(k.toLowerCase())).slice(0, 6) : []
  if (cased.length > 0) return ` Names are case-sensitive: ${cased.join(', ')}.`
  return didYouMean(name, known) || (known.length > 0 && known.length <= 12 ? ` There is ${known.join(', ')}.` : '')
}

/** One of each leaf, with placeholder names: the candidates `recipeSupports` judges. */
const LEAVES: LeafProjection[] = [
  { kind: 'identity-scalar' },
  { kind: 'identity-aoi-vector' },
  { kind: 'identity-category-vector' },
  { kind: 'identity-event-vector' },
  { kind: 'identity-aoi-pair-matrix' },
  { kind: 'identity-participant-pair-matrix' },
  { kind: 'pick-aoi', aoiRef: { by: 'name', name: '<AOI>' } },
  { kind: 'pick-category', categoryName: '<eye-movement type>' },
  { kind: 'pick-event', eventName: '<event channel>' },
  { kind: 'pick-any-fixation' },
  { kind: 'aggregate-aoi', reducer: 'max' },
  { kind: 'aggregate-aoi', reducer: 'min' },
  { kind: 'matrix-diagonal' },
  { kind: 'matrix-row', aoiRef: { by: 'name', name: '<AOI>' } },
  { kind: 'matrix-col', aoiRef: { by: 'name', name: '<AOI>' } },
  { kind: 'matrix-cell', fromAoi: { by: 'name', name: '<AOI>' }, toAoi: { by: 'name', name: '<AOI>' } },
  ...MATRIX_REDUCERS.map(reducer => ({ kind: 'matrix-aggregate' as const, reducer })),
]

/** Every projection a base metric accepts, the default first; `[]` for an unknown id. */
export function acceptedProjections(baseId: string): LeafProjection[] {
  const recipe = getRecipe(baseId)
  return recipe ? LEAVES.filter(leaf => recipeSupports(recipe, leaf) === true) : []
}

/** "pick-aoi, aggregate-aoi (max, min)": the accepted projections in a sentence. */
function acceptedInWords(baseId: string): string {
  const reducers = new Map<string, string[]>()
  for (const leaf of acceptedProjections(baseId)) {
    const list = reducers.get(leaf.kind) ?? []
    if ('reducer' in leaf) list.push(leaf.reducer)
    reducers.set(leaf.kind, list)
  }
  return [...reducers].map(([kind, list]) => (list.length > 0 ? `${kind} (${list.join(', ')})` : kind)).join(', ')
}

/** What a leaf of each kind must carry beyond `kind`, and what it may. */
const LEAF_FIELDS: Record<string, { needs: string[]; may: string[] }> = Object.fromEntries(
  LEAVES.map(leaf => [
    leaf.kind,
    {
      needs: Object.keys(leaf).filter(key => key !== 'kind'),
      may: [
        ...(isSummaryLeafKind(leaf.kind) ? ['statistic'] : []),
        ...(leaf.kind === 'matrix-aggregate' ? ['exclude'] : []),
      ],
    },
  ])
)

/** An AOI is named, or taken by its position in the stimulus's AOI order. */
const isAoiRef = (ref: unknown): boolean => {
  if (typeof ref !== 'object' || ref === null || Object.keys(ref).length !== 2) return false
  const r = ref as { by?: unknown; name?: unknown; slot?: unknown }
  return (
    (r.by === 'name' && typeof r.name === 'string') ||
    (r.by === 'slot' && Number.isInteger(r.slot) && (r.slot as number) >= 0)
  )
}

/** The first key of `value` that is not one of `known`. */
const strayKey = (value: object, known: string[]) => Object.keys(value).find(key => !known.includes(key))

const STATISTICS: readonly string[] = SUMMARY_STATISTIC_OPTIONS.map(o => o.value)

/** Why a projection cannot be used as written, or `null`. */
function projectionProblem(baseId: string, projection: Projection): string | null {
  const recipe = getRecipe(baseId)!
  const accepts = `${baseId} accepts ${acceptedInWords(baseId)}`
  const leaf = leafOf(projection) as
    | (LeafProjection & Record<string, unknown>)
    | undefined
  const inner = typeof leaf === 'object' && leaf !== null && !Array.isArray(leaf) && leaf.kind !== undefined
  if (projection.kind === 'windowed' && !inner)
    return `a windowed projection needs inner, the projection it cuts into windows, as {"kind": ...}; ${accepts}`
  if (!inner) return `a projection needs kind; ${accepts}`
  if (!Object.hasOwn(PROJECTION_LEAVES, leaf.kind)) return `no projection ${String(leaf.kind)}; ${accepts}`
  if (projection.kind === 'windowed') {
    const window = (projection.window ?? {}) as { windowSize?: unknown; stepSize?: unknown }
    // Below one unit a step is a slip, and makes more windows than memory holds.
    const sized = (n: unknown) => typeof n === 'number' && n >= 1
    if (!sized(window.windowSize) || !sized(window.stepSize))
      return 'a window needs windowSize and stepSize, numbers of 1 or more'
    const stray = strayKey(projection, ['kind', 'window', 'inner']) ?? strayKey(window, ['windowSize', 'stepSize'])
    if (stray) return `a windowed projection has no ${stray}.${didYouMean(stray, ['window', 'inner', 'windowSize', 'stepSize'])}`
  }
  const { needs, may } = LEAF_FIELDS[leaf.kind]
  for (const key of Object.keys(leaf))
    if (key !== 'kind' && !needs.includes(key) && !may.includes(key))
      return `a ${leaf.kind} projection has no ${key}.${didYouMean(key, [...needs, ...may])}`
  for (const key of needs) {
    const value = leaf[key]
    const isString = key === 'categoryName' || key === 'eventName' || key === 'reducer'
    if (isString ? typeof value !== 'string' : !isAoiRef(value))
      return `a ${leaf.kind} projection needs ${key}${isString ? '' : ': {"by": "name", "name": "<AOI>"}'}`
  }
  if (leaf.statistic !== undefined && !STATISTICS.includes(leaf.statistic as string))
    return `statistic is ${STATISTICS.join(', ')}, not ${String(leaf.statistic)}`
  if (leaf.exclude !== undefined && leaf.exclude !== 'diagonal')
    return `exclude is diagonal, not ${String(leaf.exclude)}`
  const supported = recipeSupports(recipe, projection)
  return supported === true ? null : `${supported.replace(/\.$/, '')}; ${accepts}`
}

/**
 * Why this build cannot compute a metric as written: every reason, or none.
 * An unknown parameter, field, or value is a reason, never a silent default:
 * the table would carry a metric other than the one asked for.
 */
function metricProblems(inst: {
  baseId: string
  params?: Record<string, unknown>
  projection?: Projection
  reduction?: string
}): string[] {
  const recipe = getRecipe(inst.baseId)
  if (!recipe) {
    const hint = didYouMean(inst.baseId, listMetrics().map(m => m.meta.id))
    return [`no base metric ${inst.baseId}${hint && `.${hint}`}`]
  }
  const problems: string[] = []
  for (const [key, value] of Object.entries(inst.params ?? {})) {
    const def = recipe.params?.find(d => d.id === key)
    const options = def?.options?.map(o => o.value)
    // Older files keep the summary statistic here; it moves to the projection.
    if (key === 'statistic' && recipe.sampleSummary) {
      if (!STATISTICS.includes(value as string))
        problems.push(`statistic is ${STATISTICS.join(', ')}, not ${String(value)}`)
    } else if (!def) {
      const known = recipe.params?.map(d => d.id).join(', ')
      problems.push(`no parameter ${key} (${known ? `it has ${known}` : 'it has none'})`)
    } else if (options) {
      if (!options.includes(value as string))
        problems.push(`${key} is ${options.join(' or ')}, not ${String(value)}`)
    } else if (def.type === 'integer' || def.type === 'number') {
      const whole = def.type === 'integer' ? 'a whole number' : 'a number'
      const range =
        def.min !== undefined && def.max !== undefined
          ? `${whole} from ${def.min} to ${def.max}`
          : def.min !== undefined
            ? `${whole} from ${def.min}`
            : whole
      const ok =
        typeof value === 'number' &&
        Number.isFinite(value) &&
        (def.type !== 'integer' || Number.isInteger(value)) &&
        (def.min === undefined || value >= def.min) &&
        (def.max === undefined || value <= def.max)
      if (!ok) problems.push(`${key} is ${range}, not ${JSON.stringify(value)}`)
    } else if (def.type === 'boolean' && typeof value !== 'boolean') {
      problems.push(`${key} is true or false, not ${JSON.stringify(value)}`)
    }
  }
  const projection = inst.projection && projectionProblem(inst.baseId, inst.projection)
  if (projection) problems.push(projection)
  if (inst.reduction !== undefined && inst.reduction !== 'mean' && inst.reduction !== 'sum')
    problems.push(`reduction is mean or sum, not ${inst.reduction} (for another statistic, take the table per participant)`)
  return problems
}

type Rows = (string[] | null)[]
interface Table {
  data: Rows
  orderVector: number[]
}

/** A row shows its displayed name, or its source name until one is set. */
const shown = (row: string[] | null | undefined) => (row ? row[1] || row[0] : undefined)
const displayedName = (table: Table, id: number) => shown(table.data[id])

/** The visible ids in display order; an empty vector means identity. */
const idsOf = (table: Table): number[] =>
  table.orderVector.length > 0 ? table.orderVector : table.data.map((_, i) => i)


/**
 * The renames a table holds. With `was`, the same rows as they came before an
 * Analysis was applied: a row that had another name then and has its name in
 * the file again is listed too (`from` and `to` alike), since an Analysis
 * replayed onto that input would otherwise leave the older name standing.
 */
const renamesOf = (rows: Rows = [], was?: Rows): Rename[] =>
  rows.flatMap((row, i) =>
    row && (shown(row) !== row[0] || (was?.[i] && shown(was[i]) !== row[0])) ? [{ from: row[0], to: shown(row)! }] : []
  )

const namesOf = (table: Table, ids: number[]): string[] => [
  ...new Set(ids.map(id => displayedName(table, id)).filter((n): n is string => !!n)),
]

/**
 * What a stimulus or participant is now: itself, or the one it was merged
 * into, however many merges on. A selection may still hold one merged away;
 * export and the command line both read it through this, so they agree.
 */
export const survivor =
  (merges: DataType['merges'] = [], axis: 'participant' | 'stimulus') =>
  (id: number): number => {
    let at = id
    for (let step = 0; step <= merges.length; step++) {
      const entry = merges.find(e => e.axis === axis && e.members.some(m => m.id === at))
      if (!entry) break
      at = entry.representativeId
    }
    return at
  }

/** A selection of names keeps one the app left behind when its AOI was renamed away: not exported. */
const nameMembers = (selections: NameSelection[] = [], tables: Rows[] = []): Members[] => {
  const known = new Set(tables.flatMap(rows => (rows ?? []).map(shown)))
  return selections.map(s => ({ name: s.name, members: s.names.filter(name => known.has(name)) }))
}

type Dict = 'aoiDictRemap' | 'channelDictRemap'

/**
 * The stimulus merges a dataset already holds, read for its per-stimulus
 * dictionaries (AOIs, event channels). A stimulus that others were merged
 * into keeps its own rows first and theirs appended; a merged member keeps
 * its dictionary (it is only hidden) and `remap` says which row of the
 * surviving stimulus each of its entries became: an appended copy, or a row
 * of the survivor it was unified with because they shared a displayed name.
 * Export and replay read a member's names through this, so that they agree.
 */
function stimulusFolds(data: DataType, dict: Dict) {
  const members = (data.merges ?? [])
    .filter(entry => entry.axis === 'stimulus')
    .flatMap(entry => entry.members.map(member => ({ id: member.id, into: entry.representativeId, record: member[dict] })))
  return {
    /** The members with a dictionary record, by their (hidden) stimulus id. */
    members: new Map(members.flatMap(m => (m.record ? [[m.id, { into: m.into, ...m.record }] as const] : []))),
    /** How many of a stimulus's rows are its own: those before the first member's were appended. */
    ownCount: (id: number, rows: Rows) =>
      Math.min(rows.length, ...members.filter(m => m.into === id).map(m => m.record?.repCountBefore ?? rows.length)),
  }
}

/**
 * The Analysis of `data`. `base` is the dataset `data` was made from by
 * applying an Analysis (a workspace that came with names of its own): given
 * it, the export also undoes what of `base` is no longer so, and replayed
 * onto `base` gives `data` again.
 */
export function exportAnalysis(data: DataType, base?: DataType): Analysis {
  // Stimuli (or participants) of one name are one: that is the whole rule, in
  // the app and here. One that was merged away is hidden and may show an older
  // name, so its rename is to the name of the one it is part of now.
  const merged = (axis: 'stimulus' | 'participant') =>
    new Set((data.merges ?? []).filter(e => e.axis === axis).flatMap(e => e.members.map(m => m.id)))
  const renamesOfAxis = (table: Table, axis: 'stimulus' | 'participant'): Rename[] => {
    const now = survivor(data.merges, axis)
    const was = axis === 'stimulus' ? base?.stimuli.data : base?.participants.data
    return renamesOf(table.data.map((row, id) => row && [row[0], displayedName(table, now(id)) ?? row[0]]), was)
  }
  // A stimulus that is one of several under one name is keyed by its name in
  // the file, which tells them apart; as `file:<name>` where a stimulus is
  // shown under that very name. Any other stimulus is keyed by the name shown.
  const groupMembers = merged('stimulus')
  const grouped = new Set([
    ...groupMembers,
    ...(data.merges ?? []).filter(e => e.axis === 'stimulus').map(e => e.representativeId),
  ])
  const shownStimuli = new Set(idsOf(data.stimuli).map(id => displayedName(data.stimuli, id)))
  const fileKey = (file?: string) => {
    let key = file
    while (key !== undefined && shownStimuli.has(key)) key = `file:${key}`
    return key
  }
  // A stimulus lists its own rows; a merged member lists what each of its
  // entries is called now.
  const baseMembers = new Set((base?.merges ?? []).filter(e => e.axis === 'stimulus').flatMap(e => e.members.map(m => m.id)))
  const perStimulus = (tables: Rows[], dict: Dict, was?: Rows[]) => {
    // No prototype: a stimulus may be named `constructor`.
    const out: Record<string, Rename[]> = Object.create(null)
    const folds = stimulusFolds(data, dict)
    data.stimuli.data.forEach((row, id) => {
      const member = folds.members.get(id)
      const name = grouped.has(id) ? fileKey(row?.[0]) : shown(row)
      if (!name) return
      const rows = tables[id] ?? []
      const renames = member
        ? rows.flatMap((r, local) => {
            const now = shown(tables[member.into]?.[member.remap[local]])
            // Where `base` holds this merge too, what the entry was called there is the name of the row it became.
            const before = baseMembers.has(id) ? was?.[member.into]?.[member.remap[local]] : was?.[id]?.[local]
            return r && now && (now !== r[0] || (before && shown(before) !== r[0])) ? [{ from: r[0], to: now }] : []
          })
        : groupMembers.has(id)
          ? []
          : renamesOf(rows.slice(0, folds.ownCount(id, rows)), was?.[id] ?? undefined)
      if (renames.length === 0) return
      const seen = new Set((out[name] ??= []).map(r => r.from))
      out[name].push(...renames.filter(r => !seen.has(r.from)))
    })
    return out
  }
  return {
    gazeplotter: GAZEPLOTTER_VERSION,
    schema: ANALYSIS_SCHEMA,
    renames: {
      stimuli: renamesOfAxis(data.stimuli, 'stimulus'),
      participants: renamesOfAxis(data.participants, 'participant'),
      categories: renamesOf(data.categories.data, base?.categories.data),
      aois: perStimulus(data.aois.data, 'aoiDictRemap', base?.aois.data),
      events: perStimulus(data.eventData.data, 'channelDictRemap', base?.eventData.data),
    },
    selections: {
      participants: data.participantsSelections.map(s => ({
        name: s.name,
        members: namesOf(data.participants, s.participantsIds.map(survivor(data.merges, 'participant'))),
      })),
      stimuli: (data.stimuliSelections ?? []).map(s => ({
        name: s.name,
        members: namesOf(data.stimuli, s.memberIds.map(survivor(data.merges, 'stimulus'))),
      })),
      categories: (data.categoriesSelections ?? []).map(s => ({ name: s.name, members: namesOf(data.categories, s.memberIds) })),
      aois: nameMembers(data.aois.selections, data.aois.data),
      events: nameMembers(data.eventsSelections, data.eventData.data),
    },
    ...(data.design ? { design: { ...data.design } } : {}),
    noAoi: { ...data.noAoiTreatment },
    metrics: plainClone(data.metricInstances),
  }
}

/**
 * Replays `analysis` onto `data`: renames by source name, then selections by
 * displayed name, then the No AOI treatment and the metric library. Stimuli
 * (or participants) that the renames give one name become one, by the rule
 * the app has: the first in display order takes the others in. `unmatched` lists everything that was not applied, each as a line
 * a person can act on: a name that found nothing (`no participant p09`), a
 * field this schema does not have (`unknown field renames.aoi`), and a metric
 * this build cannot compute as written (`metric <id>: <reason>`). Those of
 * one name that record on the same stimulus are not made one, as in the app:
 * listed too, and they keep the names they had.
 *
 * AOIs that end up sharing a displayed name are one AOI, so renaming several
 * to one name groups them. In a rename's `from`, `*` stands for any run of
 * characters, unless a row has exactly that name; a rename that names its row
 * wins over a pattern. The same holds for the stimulus keys of the
 * per-stimulus tables: `*` is every stimulus, `Map *` those so named, and the
 * list of a stimulus named in full is applied after them.
 *
 * A field left out leaves the dataset as it is. A value of the wrong type
 * throws: the file is not an Analysis there.
 */
export function applyAnalysis(
  data: DataType,
  analysis: AnalysisInput,
  /** Selection ids plots still point at, per axis: a new selection never takes one. */
  reserved?: Partial<Record<'participants' | 'stimuli' | 'categories' | 'aois' | 'events', number[]>>
): { data: DataType; unmatched: string[] } {
  const unmatched: string[] = []
  const wrong: string[] = []
  // `merges` was a field once. An empty one (older exports wrote it always) says nothing.
  const { merges: oldMerges, ...current } = analysis as AnalysisInput & { merges?: unknown }
  if (oldMerges !== undefined && !(Array.isArray(oldMerges) && oldMerges.length === 0))
    unmatched.push('merges is no longer a field: rename each one to be merged to the name of the one it joins')
  analysis = current
  checkShape(analysis, SHAPE, '', { strays: unmatched, wrong })
  if (wrong.length > 0) throw new Error(wrong.map(line => `Analysis: ${line}`).join('\n'))

  /** Renames `rows` in place and returns the `from`s that named no row. */
  const rename = (rows: Rows, renames: Rename[]): Set<string> => {
    const missed = new Set<string>()
    const named = (from: string) => rows.some(row => row?.[0] === from)
    // Patterns first, so that a rename naming its row has the last word.
    for (const exact of [false, true]) {
      for (const { from, to } of renames) {
        if (named(from) !== exact) continue
        const matches = exact ? (name: string) => name === from : matcher(from)
        const hits = rows.filter(row => row && matches(row[0]))
        if (hits.length === 0) missed.add(from)
        for (const row of hits) row![1] = to
      }
    }
    return missed
  }
  const copy = (rows: Rows = []): Rows => rows.map(row => (row ? [...row] : row))
  /** A rename goes from the name in the file; one written from the name a
   *  workspace already gives it is told which name that is. */
  const newNameOf = (from: string, tables: Rows[]) => {
    const matches = matcher(from)
    const renamed = tables.flatMap(rows => rows ?? []).filter(r => r && r[0] !== shown(r) && matches(shown(r)!))
    const sources = [...new Set(renamed.map(r => r![0]))]
    if (sources.length === 0) return ''
    return `: that is the new name of ${sources.join(', ')}; rename from ${sources.length > 1 ? 'each of them' : sources[0]}`
  }
  /**
   * The renames of a list that can be applied, the others reported: a name
   * renamed twice has no one new name, and the table keeps `No_AOI` and
   * `Any_Fixation` for what lies outside every AOI and for the whole.
   */
  const usable = (renames: Rename[], what: string, aois = false): Rename[] => {
    const twice = new Set(renames.map(r => r.from).filter((from, i, all) => all.indexOf(from) !== i))
    for (const from of twice) unmatched.push(`${what} ${from} is renamed twice`)
    const reserved = (to: string) => aois && (to === 'No_AOI' || to === 'Any_Fixation')
    for (const { to } of renames) if (reserved(to)) unmatched.push(`an AOI cannot be named ${to}: the table uses that name`)
    // An entry with a field this schema lacks (reported above) is not the rename that was meant.
    return renames.filter(r => !twice.has(r.from) && !reserved(r.to) && !strayKey(r, ['from', 'to']))
  }
  const renamedTable = (table: Table, renames: Rename[] = [], where: string) => {
    const rows = copy(table.data)
    for (const from of rename(rows, usable(renames, where))) unmatched.push(`no ${where} ${from}${newNameOf(from, [table.data])}`)
    return { ...table, data: rows as string[][] }
  }

  const renames = analysis.renames ?? {}
  let next: DataType = {
    ...data,
    stimuli: renamedTable(data.stimuli, renames.stimuli, 'stimulus'),
    participants: renamedTable(data.participants, renames.participants, 'participant'),
    categories: renamedTable(data.categories, renames.categories, 'eye-movement type'),
  }

  // One merged away in this dataset is part of what it was merged into, and
  // carries its name. A rename that would call it anything else cannot take
  // it out again (that is done in the app): said, and the name stays.
  for (const [key, axis] of [['stimuli', 'stimulus'], ['participants', 'participant']] as const) {
    const table = next[key]
    const now = survivor(data.merges, axis)
    const list = renames[key] ?? []
    // The name a rename asks for a row: one that names the row, else a pattern that covers it.
    // As `rename` has it: the last pattern covering a row wins, and an entry naming it wins over any pattern.
    const asked = (file: string) => (list.find(r => r.from === file) ?? list.filter(r => matcher(r.from)(file)).at(-1))?.to
    table.data.forEach((row, id) => {
      if (!row || now(id) === id) return
      const [group, mine] = [displayedName(table, now(id)), asked(row[0])]
      if (mine !== undefined && mine !== group)
        unmatched.push(`${axis} ${row[0]} is merged into ${group} in this workspace, and cannot be renamed ${mine} apart from it`)
      if (group) row[1] = group
    })
  }

  /**
   * The stimuli a key names: those shown under that name; else the one of
   * that name in the file (`file:` in front says so where a stimulus is shown
   * under it too), which is how one of several under one name is told apart;
   * else those its pattern covers. One merged away is hidden, and goes by its
   * name in the file.
   */
  const stimulusIds = (key: string, hidden: number[] = []) => {
    const file = (id: number) => next.stimuli.data[id]?.[0] ?? ''
    const visible = idsOf(next.stimuli).filter(id => !hidden.includes(id))
    const all = [...visible, ...hidden]
    const name = (id: number) => (hidden.includes(id) ? file(id) : shown(next.stimuli.data[id])) ?? ''
    // A name shown covers all of the stimulus: what was merged into it too.
    const into = survivor(data.merges, 'stimulus')
    const shownAs = visible.filter(id => name(id) === key)
    const tries = [[...shownAs, ...hidden.filter(id => shownAs.includes(into(id)))]]
    for (let rest = key; ; rest = rest.slice(5)) {
      tries.push(all.filter(id => file(id) === rest))
      if (!rest.startsWith('file:')) break
    }
    const own = tries.find(ids => ids.length > 0)
    // A name in the file is one stimulus: narrower than a name shown, which may be several.
    return { ids: own ?? all.filter(id => matcher(key)(name(id))), named: own !== undefined, inFile: own !== undefined && own !== tries[0] }
  }
  const perStimulus = (tables: Rows[], lists: Record<string, Rename[]> = {}, what: string, dict: Dict) => {
    const out = tables.map(rows => copy(rows))
    const folds = stimulusFolds(data, dict)
    /**
     * Renames the entries of one stimulus and returns the `from`s that named
     * none. A stimulus that others were merged into is renamed in its own
     * rows only. A merged member is renamed where its entries now are: an
     * appended copy takes the new name; an entry that was unified with a row
     * already there (the survivor's own, or one an earlier member brought)
     * has that row's name, and cannot take another.
     */
    const renameIn = (id: number, list: Rename[]): Set<string> => {
      const member = folds.members.get(id)
      if (!member) return rename((out[id] ??= []).slice(0, folds.ownCount(id, out[id])), list)
      const into = (out[member.into] ??= [])
      // What `rename` sees: each entry under its own source name, carrying the
      // name of the row it became. Several entries can be one row.
      const nameNow = (local: number) => shown(into[member.remap[local]])
      const rows = (tables[id] ?? []).map((row, local) => row && [row[0], nameNow(local) ?? row[0]])
      const was = rows.map(row => shown(row))
      const missed = rename(rows, list)
      rows.forEach((row, local) => {
        const name = shown(row)
        if (!row || name === was[local] || name === nameNow(local)) return
        const target = into[member.remap[local]]
        const brought = member.remap[local] >= member.repCountBefore
        if (target && brought && nameNow(local) === was[local]) target[1] = name!
        else
          unmatched.push(
            `${what} ${row[0]} of ${shown(next.stimuli.data[id])} is one with ${nameNow(local)} of ` +
              `${shown(next.stimuli.data[member.into])} since they were merged; rename it there`
          )
      })
      return missed
    }
    // From the widest key to the narrowest, so that the list of a stimulus
    // named in full has the last word: `*`, then patterns, then names shown,
    // then names in the file.
    const byFile = [...folds.members.keys()]
    const resolved = new Map(Object.keys(lists).map(key => [key, stimulusIds(key, byFile)]))
    const rank = (key: string) => (resolved.get(key)!.inFile ? 3 : resolved.get(key)!.named ? 2 : key === '*' ? 0 : 1)
    // A merged member reads the names of the rows it was unified with, so it
    // comes after the surviving stimuli, and after the members merged before it.
    const turn = (id: number) => (folds.members.has(id) ? 1 + folds.members.get(id)!.repCountBefore : 0)
    const last = (key: string) => Math.max(0, ...resolved.get(key)!.ids.map(turn))
    const keys = [...resolved.keys()].sort((a, b) => rank(a) - rank(b) || last(a) - last(b))
    for (const key of keys) {
      const { ids } = resolved.get(key)!
      const list = usable(lists[key], `${what} in ${key}:`, what === 'AOI')
      if (ids.length === 0) {
        unmatched.push(`no stimulus ${key}` + (key.startsWith('file:') ? ' (file: is followed by a name in the file)' : ''))
        continue
      }
      // A name is reported when no stimulus under this key has it.
      const order = [...ids].sort((a, b) => turn(a) - turn(b))
      const missed = order.map(id => renameIn(id, list))
      for (const { from } of list)
        if (missed.every(set => set.has(from)))
          unmatched.push(
            `no ${what} ${from} in ${key === '*' ? 'any stimulus' : key}` + newNameOf(from, ids.map(id => tables[id]))
          )
    }
    return out as string[][][]
  }
  next = {
    ...next,
    aois: { ...next.aois, data: perStimulus(next.aois.data, renames.aois, 'AOI', 'aoiDictRemap') },
    eventData: {
      ...next.eventData,
      data: perStimulus(next.eventData.data, renames.events, 'event channel', 'channelDictRemap'),
    },
  }

  // One name, one stimulus (or participant): those the renames gave a name
  // another has become one, the first in display order taking the others in.
  // Two that already shared a name in the data are not this Analysis's to join.
  const refused = new Set<string | undefined>()
  for (const [key, axis, fold] of [
    ['stimuli', 'stimulus', mergeStimuli],
    ['participants', 'participant', mergeParticipants],
  ] as const) {
    const [table, before] = [next[key], data[key]]
    const groups = new Map<string, number[]>()
    for (const id of idsOf(table)) {
      const name = displayedName(table, id)
      if (name) groups.set(name, [...(groups.get(name) ?? []), id])
    }
    for (const [name, ids] of groups) {
      if (ids.length < 2 || ids.every(id => displayedName(before, id) === name)) continue
      // Two that came with this name are not one, so nothing says which of them another would join.
      if (ids.filter(id => displayedName(before, id) === name).length > 1) {
        refused.add(name)
        unmatched.push(`${key} ${ids.filter(id => displayedName(before, id) !== name).map(id => table.data[id]?.[0]).join(', ')} cannot join ${name}: more than one ${axis} has that name already; they keep the names they had`)
        continue
      }
      try {
        next = fold(next, ids[0], ids.slice(1), Date.now())
      } catch {
        const overlap = axis === 'participant' ? 'they record on the same stimulus' : 'a participant records on more than one of them'
        refused.add(name)
        unmatched.push(
          `${key} ${ids.map(id => table.data[id]?.[0]).join(', ')} are not made one ${axis} named ${name}: ${overlap} ` +
            '(one name joins what was split across files, never repeated sessions); they keep the names they had'
        )
      }
    }
  }

  // Renames to one name stood because a merge was to join them. Where the
  // merge was not made, they would be two rows nobody can tell apart: such
  // rows get back the names they had, until no two share one they did not share.
  for (const [key, plural] of [['stimuli', 'stimuli'], ['participants', 'participants']] as const) {
    const before = data[key]
    const count = (t: Table, name?: string) => idsOf(t).filter(id => displayedName(t, id) === name).length
    for (;;) {
      const table = next[key]
      const alike = [...new Set(idsOf(table).map(id => displayedName(table, id)))].filter(
        name => count(table, name) > Math.max(1, count(before, name))
      )
      const renamed = idsOf(table).filter(
        id => alike.includes(displayedName(table, id)) && displayedName(table, id) !== displayedName(before, id)
      )
      if (renamed.length === 0) break
      for (const name of alike)
        if (!refused.has(name))
          unmatched.push(`two ${plural} are left with the name ${name}, not made one: they keep the names they had`)
      const rows = [...table.data]
      for (const id of renamed) rows[id] = [...(before.data[id] ?? [])]
      next = { ...next, [key]: { ...table, data: rows } }
    }
  }

  const idsByName = (table: Table, names: string[], where: string) =>
    names.flatMap(name => {
      // A name as it is, else a pattern, as everywhere a name is asked for.
      const exact = idsOf(table).filter(id => displayedName(table, id) === name)
      const ids = exact.length > 0 ? exact : idsOf(table).filter(id => matcher(name)(displayedName(table, id) ?? ''))
      if (ids.length === 0) unmatched.push(`${where} ${name}`)
      return ids
    })
  const selections = analysis.selections ?? {}
  // Two selections may share a name, as the app allows: which is meant matters
  // only to whoever asks by that name, and is theirs to report.
  const once = (list: Members[], _axis: string) => list
  /**
   * The id of each selection: the one it had, by name, so that a plot showing
   * a selection keeps showing it when another is removed; a new one takes an
   * id past every id it had and every id a plot still points at (`reserved`),
   * as the app's dialogs do: a removed selection's id is never handed on.
   * Two of one name take theirs in order.
   */
  const selectionIds = (had: readonly { id: number; name: string }[] = [], axis: keyof NonNullable<typeof reserved>) => {
    const left = [...had]
    let last = Math.max(0, ...had.map(s => s.id), ...(reserved?.[axis] ?? []))
    return (name: string) => {
      const at = left.findIndex(s => s.name === name)
      return at < 0 ? ++last : left.splice(at, 1)[0].id
    }
  }
  const entitySelections = (table: Table, list: Members[], axis: 'participants' | 'stimuli' | 'categories', what: string, had?: readonly { id: number; name: string }[]): EntitySelection[] => {
    const idOf = selectionIds(had, axis)
    return once(list, axis).map(s => ({
      id: idOf(s.name),
      name: s.name,
      memberIds: idsByName(table, s.members, `selection ${s.name}: no ${what}`),
    }))
  }
  /** AOIs and event channels are selected by name, across stimuli. */
  const nameSelections = (tables: Rows[], list: Members[], axis: 'aois' | 'events', what: string, had?: readonly { id: number; name: string }[]): NameSelection[] => {
    const known = new Set(tables.flatMap(rows => (rows ?? []).map(shown)))
    const idOf = selectionIds(had, axis)
    return once(list, axis).map(s => {
      const names = s.members.flatMap(name => {
        const found = known.has(name) ? [name] : [...known].filter((k): k is string => k !== undefined && matcher(name)(k))
        if (found.length === 0) unmatched.push(`selection ${s.name}: no ${what} ${name}`)
        return found
      })
      return { id: idOf(s.name), name: s.name, names: [...new Set(names)] }
    })
  }

  // Through the one constructor, so a hand-written or older file gets resolved
  // params and a default projection. A metric is kept only as written: an
  // unknown base, parameter, or projection is reported with the reason.
  const ids = new Set<string>()
  const metrics =
    analysis.metrics?.flatMap(raw => {
      const id = raw.id || raw.baseId
      // Judged as written, before a legacy `params.statistic` moves to the projection.
      const problems = ids.has(id) ? ['the id is used twice'] : metricProblems(raw)
      for (const problem of problems) unmatched.push(`metric ${id}: ${problem}`)
      // An entry with a field this schema lacks (reported above) is not the metric that was meant.
      if (problems.length > 0 || strayKey(raw, Object.keys(METRIC))) return []
      ids.add(id)
      const inst = carrySummaryStatistic(plainClone(raw)) as typeof raw
      return [createMetricInstance({ ...inst, id, label: inst.label ?? id })!]
    }) ?? data.metricInstances

  return {
    data: {
      ...next,
      participantsSelections: selections.participants
        ? entitySelections(next.participants, selections.participants, 'participants', 'participant', data.participantsSelections).map(
            ({ memberIds, ...s }) => ({ ...s, participantsIds: memberIds })
          )
        : next.participantsSelections,
      stimuliSelections: selections.stimuli
        ? entitySelections(next.stimuli, selections.stimuli, 'stimuli', 'stimulus', data.stimuliSelections)
        : next.stimuliSelections,
      categoriesSelections: selections.categories
        ? entitySelections(next.categories, selections.categories, 'categories', 'eye-movement type', data.categoriesSelections)
        : next.categoriesSelections,
      aois: {
        ...next.aois,
        selections: selections.aois
          ? nameSelections(next.aois.data, selections.aois, 'aois', 'AOI', data.aois.selections)
          : next.aois.selections,
      },
      eventsSelections: selections.events
        ? nameSelections(next.eventData.data, selections.events, 'events', 'event channel', data.eventsSelections)
        : next.eventsSelections,
      noAoiTreatment: { ...data.noAoiTreatment, ...analysis.noAoi },
      metricInstances: metrics,
      ...(analysis.design || data.design ? { design: { ...data.design, ...analysis.design } } : {}),
    },
    unmatched,
  }
}
