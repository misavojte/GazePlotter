/**
 * A metric instance as one line of words, and back.
 *
 *   metric <id> = <base> [name=value ...] [of <scope>] [stat <s>] [excluding self-transitions]
 *                        [window <n>ms|<n>fix [step <n>ms|<n>fix]] [across mean|sum] [label <text>]
 *
 *   metric medianFixation = fixationDuration of any fixation stat median across mean
 *   metric switches = transitionCount mode=visit no_aoi=keep of total sum excluding self-transitions across sum
 *   metric logoDwell = absoluteTime of aoi Logo stat mean across mean
 *
 * The scope words are the app's own labels for a projection ("any fixation",
 * "highest AOI", "from X", "self-transitions"), so a plot and a history line
 * speak alike. `PROJECTION_WORDS` is typed over every projection kind: adding
 * a kind without words fails to compile, and a test proves that every
 * projection every metric accepts survives print and parse. What is written
 * out in full (`stat mean`, `across mean`, the parameters, the window unit and
 * step) is what a reader of a Methods section needs: the line is read without
 * the tool, and replays to the same instance.
 *
 * Statistic and `across` are two steps and stay apart: `stat` collapses each
 * participant's sample, `across` then reduces the participants' values.
 */
import { getMetric, getRecipe, listMetrics } from '$lib/metrics/core/defineMetric'
import { effectiveReduction } from '$lib/metrics/core/aggregation'
import { soundReductions } from '$lib/metrics/core/measurement'
import { RETIRED_PARAMS, SUMMARY_STATISTIC_OPTIONS } from '$lib/metrics/core/params'
import {
  MATRIX_REDUCERS,
  identityFor,
  inWindow,
  isSummaryLeafKind,
  leafOf,
  type LeafKind,
  type LeafProjection,
  type Projection,
} from '$lib/metrics/core/projection'
import { leafRuledOutBy, recipeSupports } from '$lib/metrics/core/validation'
import { createMetricInstance, type MetricInstance } from '$lib/metrics/instances'
import { acceptedProjections, didYouMean, type AnalysisInput } from './analysis'
import { quote, quoted, type Tok } from './words'

export type MetricEntry = NonNullable<AnalysisInput['metrics']>[number]

/** What follows a form's words: an AOI, a name, or one of a few words. */
type Slot =
  | { field: 'aoiRef' | 'fromAoi' | 'toAoi'; as: 'aoi'; join?: string }
  | { field: 'categoryName' | 'eventName'; as: 'text'; join?: string }
  | { field: 'reducer'; as: 'one of'; options: readonly string[]; join?: string }

interface Form {
  /** The words that introduce it, matched case-insensitively. */
  phrase: readonly string[]
  /** Fields it fixes: `highest AOI` is `reducer: 'max'`. */
  fixed?: Record<string, unknown>
  slots?: readonly Slot[]
}

const aoi = (field: 'aoiRef' | 'fromAoi' | 'toAoi', join?: string): Slot => ({ field, as: 'aoi', ...(join ? { join } : {}) })

/**
 * The words of every projection kind. The identity kinds have none: a metric
 * without `of` is its own shape (one value per AOI, per pair, ...).
 */
export const PROJECTION_WORDS: { [K in LeafKind]: readonly Form[] } = {
  'identity-scalar': [],
  'identity-aoi-vector': [],
  'identity-category-vector': [],
  'identity-event-vector': [],
  'identity-aoi-pair-matrix': [],
  'identity-participant-pair-matrix': [],
  'pick-aoi': [{ phrase: ['aoi'], slots: [aoi('aoiRef')] }],
  'pick-category': [{ phrase: ['type'], slots: [{ field: 'categoryName', as: 'text' }] }],
  'pick-event': [{ phrase: ['channel'], slots: [{ field: 'eventName', as: 'text' }] }],
  'pick-any-fixation': [{ phrase: ['any', 'fixation'] }],
  'aggregate-aoi': [
    { phrase: ['highest', 'aoi'], fixed: { reducer: 'max' } },
    { phrase: ['lowest', 'aoi'], fixed: { reducer: 'min' } },
  ],
  'matrix-diagonal': [{ phrase: ['self-transitions'] }],
  'matrix-row': [{ phrase: ['from'], slots: [aoi('aoiRef')] }],
  'matrix-col': [{ phrase: ['to'], slots: [aoi('aoiRef')] }],
  'matrix-cell': [{ phrase: ['from'], slots: [aoi('fromAoi'), aoi('toAoi', 'to')] }],
  'matrix-aggregate': [{ phrase: ['total'], slots: [{ field: 'reducer', as: 'one of', options: MATRIX_REDUCERS }] }],
}

/** Every form with its kind, in the order of the table above: the order a reader is shown them in. */
const DECLARED = (Object.entries(PROJECTION_WORDS) as [LeafKind, readonly Form[]][]).flatMap(([kind, forms]) => forms.map(form => ({ kind, form })))
/** The same, the longest first: `from A to B` is tried before `from A`. */
const FORMS = [...DECLARED].sort((a, b) => b.form.phrase.length + (b.form.slots?.length ?? 0) - (a.form.phrase.length + (a.form.slots?.length ?? 0)))

const CLAUSES = ['of', 'stat', 'across', 'window', 'step', 'excluding', 'label'] as const
/** Bare, these are keywords; a name that is one is written in quotes. */
const RESERVED = new Set<string>([...CLAUSES, 'to'])
const isClause = (t: Tok | undefined) => !!t && !t.quoted && (CLAUSES as readonly string[]).includes(t.text)

const STATISTICS = SUMMARY_STATISTIC_OPTIONS.map(o => o.value) as string[]
const ACROSS = ['mean', 'sum']
/** The grammar of a metric line, as every message and `help operations` show it. */
export const METRIC_GRAMMAR =
  'metric <id> = <base> [name=value ...] [of <scope>] [stat <s>] [excluding self-transitions] [window <n>ms|<n>fix [step <n>ms|<n>fix]] [across mean|sum] [label <text>]'
const USAGE = METRIC_GRAMMAR

/** A name as it is written: quoted when it could be taken for a keyword or a position. */
const qname = (name: string) => (RESERVED.has(name.toLowerCase()) || /^#\d+$/.test(name) ? quoted(name) : quote(name))

type Ref = { by: 'name'; name: string } | { by: 'slot'; slot: number }
const refWord = (ref: Ref) => (ref.by === 'slot' ? `#${ref.slot}` : qname(ref.name))

/** The words of a leaf's scope, `null` for an identity kind. */
function printScope(leaf: LeafProjection): string[] | null {
  const fields = leaf as unknown as Record<string, unknown>
  for (const { kind, form } of FORMS) {
    if (kind !== leaf.kind) continue
    if (!Object.entries(form.fixed ?? {}).every(([key, value]) => fields[key] === value)) continue
    const out = [...form.phrase]
    for (const slot of form.slots ?? []) {
      if (slot.as === 'aoi') {
        if (slot.join) out.push(slot.join)
        out.push(refWord(fields[slot.field] as Ref))
      } else if (slot.as === 'text') out.push(qname(String(fields[slot.field])))
      else out.push(String(fields[slot.field]))
    }
    return out
  }
  return null
}

/** A form as a reader would type it, its slots as placeholders: `aoi <aoi>`, `from <aoi> to <aoi>`, `total sum|mean|max|min`. */
function template(form: Form, reducers?: readonly string[]): string {
  const text = [...form.phrase]
  for (const slot of form.slots ?? []) {
    if (slot.join) text.push(slot.join)
    if (slot.as === 'aoi') text.push('<aoi>')
    else if (slot.as === 'text') text.push('<name>')
    else text.push((reducers ?? slot.options).filter(r => slot.options.includes(r)).join('|'))
  }
  return text.join(' ')
}

/** Every scope there is, as typed, with its kind (the forms of one kind, such as highest and lowest, in one entry): what `help operations metric` prints. */
export function allScopes(): { words: string; kind: LeafKind }[] {
  const out: { words: string; kind: LeafKind }[] = []
  for (const { kind, form } of DECLARED) {
    const last = out[out.length - 1]
    if (last && last.kind === kind) last.words += ` | ${template(form)}`
    else out.push({ words: template(form), kind })
  }
  return out
}

/** The scopes a base metric accepts, as typed, in the order of the table, with the kind of each. */
export function scopesFor(baseId: string): { words: string; kind: LeafKind }[] {
  const accepted = acceptedProjections(baseId)
  const out: { words: string; kind: LeafKind }[] = []
  for (const { kind, form } of DECLARED) {
    const leaves = accepted.filter(
      leaf => leaf.kind === kind && Object.entries(form.fixed ?? {}).every(([key, value]) => (leaf as unknown as Record<string, unknown>)[key] === value)
    )
    if (leaves.length === 0) continue
    out.push({ words: template(form, leaves.flatMap(leaf => ('reducer' in leaf ? [leaf.reducer as string] : []))), kind })
  }
  return out
}

/** What the word `of` may be followed by, for a base metric, in a sentence. */
const scopeError = (baseId: string, got: string) => {
  const scopes = scopesFor(baseId).map(s => s.words)
  const first = scopes.map(s => s.split(' ')[0])
  return (
    `no scope "${got}" for ${baseId}.${didYouMean(got, first)} ` +
    (scopes.length > 0
      ? `After of it takes: ${scopes.join('; ')}. Without of: one value per ${baseShapeWord(baseId)}. `
      : '') +
    `help metrics ${baseId} lists them`
  )
}

function baseShapeWord(baseId: string): string {
  const shape = getRecipe(baseId)?.rawShape ?? ''
  return (
    { 'aoi-vector': 'AOI', 'aoi-pair-matrix': 'AOI pair', 'category-vector': 'eye-movement type', 'event-vector': 'event', scalar: 'recording', 'participant-pair-matrix': 'participant pair' } as Record<string, string>
  )[shape] ?? shape
}

const unitOf = (baseId: string) => (getMetric(baseId)?.meta.windowUnit === 'fixations' ? 'fix' : 'ms')

/** A metric instance as its line, with everything written out: the form replays to the same instance. */
export function printMetric(inst: MetricInstance): string {
  const meta = getMetric(inst.baseId)?.meta
  const out = ['metric', qname(inst.id), '=', qname(inst.baseId)]
  if (!meta) return out.join(' ')
  for (const p of meta.params) out.push(`${p.id}=${quote(String(inst.params[p.id] ?? p.default))}`)
  const leaf = leafOf(inst.projection)
  const scope = printScope(leaf)
  if (scope) out.push('of', ...scope)
  if (meta.sampleSummary && isSummaryLeafKind(leaf.kind)) out.push('stat', String((leaf as { statistic?: string }).statistic ?? 'mean'))
  if (leaf.kind === 'matrix-aggregate' && leaf.exclude === 'diagonal') out.push('excluding', 'self-transitions')
  if (inst.projection.kind === 'windowed') {
    const { windowSize, stepSize } = inst.projection.window
    out.push('window', `${windowSize}${unitOf(inst.baseId)}`, 'step', `${stepSize}${unitOf(inst.baseId)}`)
  }
  if (soundReductions(meta.measurementClass).length > 0) out.push('across', effectiveReduction(meta, inst.reduction))
  if (inst.label !== inst.id) out.push('label', qname(inst.label))
  return out.join(' ')
}

export type ParsedMetric = { entry: MetricEntry; normal: string } | { error: string }

/** The scope at `at`: its leaf and where it ends, or why it cannot be read. */
function parseScope(toks: Tok[], at: number, baseId: string): { leaf: LeafProjection; end: number } | string {
  const start = toks[at]
  if (!start || isClause(start)) return `of needs a scope. ${scopeError(baseId, '')}`
  const lower = (t: Tok | undefined) => (t && !t.quoted ? t.text.toLowerCase() : undefined)
  for (const { kind, form } of FORMS) {
    if (!form.phrase.every((word, i) => lower(toks[at + i]) === word)) continue
    let i = at + form.phrase.length
    const leaf: Record<string, unknown> = { kind, ...(form.fixed ?? {}) }
    let fits = true
    for (const slot of form.slots ?? []) {
      if (slot.join) {
        if (lower(toks[i]) !== slot.join) {
          fits = false
          break
        }
        i++
      }
      const t = toks[i]
      if (!t) return `${slot.join ?? form.phrase.join(' ')} needs ${slot.as === 'aoi' ? "an AOI's name" : slot.as === 'text' ? 'a name' : `one of ${slot.options.join(', ')}`}`
      // A keyword where a name belongs is a name that wants quotes, not the end of the scope.
      if (isClause(t) && slot.as !== 'one of') return `${t.text} is a keyword: write the name in quotes, ${form.phrase.join(' ')} '${t.text}'`
      if (slot.as === 'one of') {
        const word = lower(t)
        if (!word || !slot.options.includes(word)) return `after ${form.phrase.join(' ')} write one of ${slot.options.join(', ')}, not ${t.text}`
        leaf[slot.field] = word
      } else {
        if (!t.quoted && RESERVED.has(t.text.toLowerCase()))
          return `${t.text} is a keyword: write the name in quotes, ${form.phrase.join(' ')} '${t.text}'`
        // A position would point at another AOI after a merge, or on files that list AOIs in another order, and say nothing.
        if (slot.as === 'aoi' && !t.quoted && /^#\d+$/.test(t.text))
          return `${t.text} is a position, and positions change when AOIs are joined or files are replayed: name the AOI (or write '${t.text}' for an AOI of that name)`
        leaf[slot.field] = slot.as === 'text' ? t.text : { by: 'name', name: t.text }
      }
      i++
    }
    if (fits) return { leaf: leaf as unknown as LeafProjection, end: i }
  }
  return scopeError(baseId, start.text)
}

const WINDOW_WORD = /^(\d+(?:\.\d+)?)(ms|fix)?$/

/** A metric line's tokens after the verb: the entry `applyAnalysis` takes, and the line in full. */
export function parseMetric(input: Tok[]): ParsedMetric {
  const toks = [...input]
  // `id=base` as one word is `id = base`.
  if (toks[0] && toks[1]?.text !== '=' && /^[^=]+=[^=]+$/.test(toks[0].text)) {
    const [id, ...base] = toks[0].text.split('=')
    toks.splice(0, 1, { text: id, quoted: toks[0].quoted }, { text: '=', quoted: false }, { text: base.join('='), quoted: toks[0].quoted })
  }
  if (toks[0]?.text.startsWith('{') || toks[2]?.text.startsWith('{'))
    return { error: `a metric is words now, not JSON: usage: ${USAGE}. help operations metric has the scopes and examples` }
  if (toks.length < 3 || toks[1].text !== '=' || toks[1].quoted)
    return { error: `usage: ${USAGE}. help operations metric has the scopes and examples` }
  const [{ text: id }, , { text: baseId }] = toks
  if (id === '') return { error: 'a metric needs an id: metric <id> = <base> ...' }
  const recipe = getRecipe(baseId)
  const meta = getMetric(baseId)?.meta
  if (!recipe || !meta) {
    const known = listMetrics().map(m => m.meta.id)
    return { error: `no metric ${baseId}.${didYouMean(baseId, known) || ' help metrics lists them'}` }
  }

  // Parameters come first, so that `=` means a parameter only here.
  let i = 3
  const params: Record<string, unknown> = {}
  for (; i < toks.length && !isClause(toks[i]); i++) {
    const m = /^([A-Za-z_]\w*)=(.*)$/s.exec(toks[i].text)
    if (!m) return { error: `${toks[i].text}: expected name=value (a parameter of ${baseId}), or one of ${CLAUSES.filter(c => c !== 'step').join(', ')}` }
    const def = meta.params.find(p => p.id === m[1])
    const retired = RETIRED_PARAMS[m[1]]
    const now = retired && !def ? meta.params.find(p => p.id === retired.now) : undefined
    if (retired && now) {
      const value = retired.values[m[2]]
      return {
        error: value
          ? `${m[1]}=${m[2]} is now written ${now.id}=${value}`
          : `${m[1]} is now written ${now.id}${now.options ? ` (one of ${now.options.map(o => o.value).join(', ')})` : ''}`,
      }
    }
    if (!def) return { error: `no parameter ${m[1]} (it has ${meta.params.map(p => p.id).join(', ') || 'none'})` }
    if (def.type === 'boolean' && m[2] !== 'true' && m[2] !== 'false') return { error: `${m[1]} is true or false, not ${m[2]}` }
    if (def.type === 'integer' || def.type === 'number') {
      const n = m[2].trim() === '' ? NaN : Number(m[2])
      const whole = def.type === 'integer' ? 'a whole number' : 'a number'
      const range = def.min === undefined ? whole : `${whole} from ${def.min}${def.max === undefined ? '' : ` to ${def.max}`}`
      if (!Number.isFinite(n) || (def.type === 'integer' && !Number.isInteger(n)) || n < (def.min ?? -Infinity) || n > (def.max ?? Infinity))
        return { error: `${m[1]} is ${range}, not ${m[2]}` }
    }
    if (def.options && !def.options.some(o => o.value === m[2])) return { error: `${m[1]} is one of ${def.options.map(o => o.value).join(', ')}, not ${m[2]}` }
    params[m[1]] = def.type === 'boolean' ? m[2] === 'true' : def.type === 'integer' || def.type === 'number' ? Number(m[2]) : m[2]
  }

  let scope: LeafProjection | undefined
  let stat: string | undefined
  let across: string | undefined
  let excluding = false
  let label: string | undefined
  let window: { windowSize: number; stepSize: number } | undefined
  const seen = new Set<string>()
  let lastKey: string | undefined
  while (i < toks.length) {
    const key = toks[i].text
    if (!isClause(toks[i]) || key === 'step')
      return {
        error:
          `${key}: not expected${lastKey ? ` after ${lastKey}` : ''}${lastKey === 'label' ? ' (a label of more than one word goes in quotes)' : ''}. ` +
          `After the scope come ${CLAUSES.filter(c => c !== 'of' && c !== 'step').join(', ')} (once each)`,
      }
    if (seen.has(key)) return { error: `${key} is given twice` }
    seen.add(key)
    lastKey = key
    i++
    if (key === 'of') {
      const parsed = parseScope(toks, i, baseId)
      if (typeof parsed === 'string') return { error: parsed }
      scope = parsed.leaf
      i = parsed.end
    } else if (key === 'stat' || key === 'across' || key === 'label') {
      const t = toks[i]
      if (!t || isClause(t)) return { error: `${key} needs a value${key === 'stat' ? `: ${STATISTICS.join(', ')}` : key === 'across' ? ': mean or sum' : ''}` }
      i++
      if (key === 'label') label = t.text
      else if (key === 'stat') {
        if (!STATISTICS.includes(t.text)) return { error: `stat is one of ${STATISTICS.join(', ')}, not ${t.text}` }
        stat = t.text
      } else {
        if (!ACROSS.includes(t.text)) return { error: `across is mean or sum, not ${t.text}` }
        across = t.text
      }
    } else if (key === 'excluding') {
      if (toks[i]?.text !== 'self-transitions') return { error: 'excluding is followed by self-transitions' }
      excluding = true
      i++
    } else {
      // window <n>[ms|fix] [step <n>[ms|fix]]; the unit is the metric's own, and is written.
      const unit = unitOf(baseId)
      const size = (): number | string => {
        const t = toks[i]
        const m = t && WINDOW_WORD.exec(t.text)
        if (!m) return `window needs a size with its unit: window ${unit === 'ms' ? '1000ms' : '20fix'}`
        i++
        let u = m[2]
        if (!u && toks[i] && /^(ms|fix)$/.test(toks[i].text) && !toks[i].quoted) u = toks[i++].text
        if (!u) return `window ${m[1]} needs its unit: ${m[1]}${unit}`
        if (u !== unit) return `a window of ${baseId} is counted in ${unit === 'ms' ? 'milliseconds' : 'fixations'}: write ${m[1]}${unit}`
        const n = Number(m[1])
        return n > 0 ? n : 'a window is longer than zero'
      }
      const windowSize = size()
      if (typeof windowSize === 'string') return { error: windowSize }
      let stepSize = windowSize
      if (toks[i]?.text === 'step' && !toks[i].quoted) {
        i++
        const step = size()
        if (typeof step === 'string') return { error: step.replace(/^window/, 'step') }
        stepSize = step
      }
      window = { windowSize, stepSize }
    }
  }

  let leaf = scope
  if (stat !== undefined) {
    if (!leaf || !isSummaryLeafKind(leaf.kind) || !meta.sampleSummary) {
      const kinds = FORMS.filter(f => isSummaryLeafKind(f.kind)).map(f => f.form.phrase.join(' '))
      return {
        error: meta.sampleSummary
          ? `stat applies where one participant's values are collapsed to one number: of ${kinds.join(', of ')}`
          : `${baseId} has no statistic: each participant already has one value per cell`,
      }
    }
    leaf = { ...leaf, statistic: stat } as LeafProjection
  }
  if (excluding) {
    if (leaf?.kind !== 'matrix-aggregate') return { error: 'excluding self-transitions goes with of total <sum|mean|max|min>' }
    leaf = { ...leaf, exclude: 'diagonal' }
  }
  if (across !== undefined && !soundReductions(meta.measurementClass).includes(across as 'mean' | 'sum')) {
    const sound = soundReductions(meta.measurementClass)
    return {
      error:
        sound.length === 0
          ? `${baseId} compares participants with each other, so there is nothing to reduce across them`
          : `across ${across} does not apply to ${baseId}, which can only be averaged across participants: write across mean`,
    }
  }
  if (leaf && PROJECTION_WORDS[leaf.kind].length > 0) {
    const fields = leaf as unknown as Record<string, unknown>
    const takes = acceptedProjections(baseId).some(a => a.kind === leaf!.kind && (!('reducer' in a) || a.reducer === fields.reducer))
    if (!takes)
      return {
        error:
          `of ${printScope(leaf)!.join(' ')} does not apply to ${baseId}. After of it takes: ${scopesFor(baseId).map(s => s.words).join('; ')}. ` +
          `help metrics ${baseId} lists them`,
      }
  }
  // A switch that is on may rule a scope out (`ParamDef.whenOn`).
  const ruledOut = leaf && leafRuledOutBy(recipe.params, leaf.kind, params)
  if (leaf && ruledOut)
    return { error: `of ${printScope(leaf)?.join(' ') ?? leaf.kind} does not apply to ${baseId} with ${ruledOut.id}=true: help metrics ${baseId} says what each parameter rules out` }
  let projection: Projection | undefined = leaf
  if (window) {
    projection = inWindow(leaf ?? identityFor(recipe.rawShape), window)
    if (recipeSupports(recipe, projection) !== true)
      return { error: `${baseId} cannot be cut into time windows${leaf ? ' with this scope' : ''}: help metrics ${baseId} says whether it can (windowed)` }
  }

  const entry: MetricEntry = {
    id,
    baseId,
    ...(Object.keys(params).length > 0 ? { params } : {}),
    ...(projection ? { projection } : {}),
    ...(label !== undefined && label !== id ? { label } : {}),
    ...(across !== undefined && across !== effectiveReduction(meta, undefined) ? { reduction: across as 'mean' | 'sum' } : {}),
  }
  const inst = createMetricInstance({ ...entry, id, label: label ?? id })
  return inst ? { entry, normal: printMetric(inst) } : { error: `no metric ${baseId}` }
}
