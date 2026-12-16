import type { MetricNeed } from './dsl'
import type { LeafKind } from './projection'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { CAPABILITIES, bitOf, type CapabilityKey } from '$lib/data/capabilities'

type ParamType = 'integer' | 'number' | 'enum' | 'boolean' | 'string'

export interface ParamDef<T> {
  id: string
  label: string
  type: ParamType
  default: T
  /** Backfill for any param whose `label` isn't self-evident. */
  description?: string
  min?: number
  max?: number
  step?: number
  unit?: string
  options?: readonly ParamOption<T>[]
  /** Appended to `description` where the capability is in the scope's bits. */
  descriptionWith?: Partial<Record<CapabilityKey, string>>
  /** Bespoke phrasing for the instance-label qualifier (`step` → `"2-step"`,
   *  shown only when `> 1`); `null`/`''` omits it. See {@link paramToLabel}
   *  for the type defaults this overrides. */
  toLabel?: (value: T) => string | null | undefined
  /** For a number whose 0 means Auto: what Auto stands for on a stimulus, the value and its rule in words, so an export can state it; null where there is none. */
  auto?: (engine: DataEngine, stimulusId: number) => string | null
  /**
   * A boolean param's demands when on, as data: the needs it adds to the
   * metric's own ({@link MetricNeed}) and the projection leaves it rules out
   * (`recipeSupports` reads them with the params).
   */
  whenOn?: { needs?: readonly MetricNeed[]; refusesLeaves?: readonly LeafKind[] }
  /**
   * Stored on an instance only when it differs from its default: a param
   * added to a released metric, so instances made without it keep their
   * saved form (and a combined workspace still matches them).
   */
  storedOnlyWhenSet?: boolean
}

/** One choice of an enum param. */
export interface ParamOption<T> {
  value: T & string
  label: string
  /** One sentence shown under the control while this option is chosen; never names an entry that depends on a fact. */
  help: string
  /** Appended to `help` where the capability is in the scope's bits. */
  helpWith?: Partial<Record<CapabilityKey, string>>
  /** Appended to `help` where the capability is not (an option kept because it is saved). */
  helpWithout?: Partial<Record<CapabilityKey, string>>
  /** Offered only where the scope has this capability; accepted everywhere. */
  onlyWith?: CapabilityKey
  /** With `onlyWith`: the offered option this one acts as where the capability is missing. */
  worksAs?: T & string
}

const numericParam =
  (type: 'integer' | 'number') =>
  <ID extends string>(
    id: ID,
    label: string,
    defaultValue: number,
    opts: Partial<
      Omit<ParamDef<number>, 'id' | 'label' | 'type' | 'default'>
    > = {}
  ): ParamDef<number> & { id: ID } => ({
    id,
    label,
    type,
    default: defaultValue,
    ...opts,
  })

export const integerParam = numericParam('integer')
export const numberParam = numericParam('number')

export const boolParam = <ID extends string>(
  id: ID,
  label: string,
  defaultValue: boolean,
  opts: Partial<Pick<ParamDef<boolean>, 'description' | 'toLabel' | 'whenOn' | 'storedOnlyWhenSet'>> = {}
): ParamDef<boolean> & { id: ID } => ({
  id,
  label,
  type: 'boolean',
  default: defaultValue,
  ...opts,
})

export const enumParam = <ID extends string, V extends string>(
  id: ID,
  label: string,
  defaultValue: V,
  options: readonly ParamOption<V>[],
  opts: Partial<Pick<ParamDef<V>, 'description' | 'descriptionWith' | 'toLabel' | 'storedOnlyWhenSet'>> = {}
): ParamDef<V> & { id: ID } => ({
  id,
  label,
  type: 'enum',
  default: defaultValue,
  options,
  ...opts,
})

/** The options a control offers over a scope with capability `bits` (`DataEngine.bitsOver`): those whose capability it has, plus the saved values in `held`. */
export function offeredOptions<T>(def: ParamDef<T>, bits: number, held: readonly unknown[]): ParamOption<T>[] {
  return (def.options ?? []).filter(o => !o.onlyWith || (bits & bitOf(o.onlyWith)) !== 0 || held.includes(o.value))
}

/**
 * The option a control shows for `value`: itself where offered, else the
 * option it works as (a default whose fact fails). A control stores a value
 * only when the user changes what it showed, so an untouched setting keeps
 * its default and takes it once the fact holds.
 */
export function shownValue<T>(def: ParamDef<T>, value: T, offered: readonly ParamOption<T>[]): T {
  if (offered.some(o => o.value === value)) return value
  return def.options?.find(o => o.value === value)?.worksAs ?? value
}

/** The sentences of `with` and `without` that apply under `bits`, in registry order. */
function factSentences(bits: number, withFact?: Partial<Record<CapabilityKey, string>>, withoutFact?: Partial<Record<CapabilityKey, string>>): string[] {
  return CAPABILITIES.flatMap((c, i) => {
    const s = (bits & (1 << i)) !== 0 ? withFact?.[c.key] : withoutFact?.[c.key]
    return s ? [s] : []
  })
}

/** The help paragraph under a control: the description, then the chosen option's help, each with the sentences the scope's capability `bits` select. */
export function paramHelp<T>(def: ParamDef<T>, value: T, bits: number): string {
  const option = def.options?.find(o => o.value === value)
  return [
    def.description,
    ...factSentences(bits, def.descriptionWith),
    option?.help,
    ...(option ? factSentences(bits, option.helpWith, option.helpWithout) : []),
  ]
    .filter((s): s is string => !!s)
    .join(' ')
}

/**
 * How a per-event sample collapses to one per-participant value. `sum` is
 * absent: totals are their own metrics (absoluteTime, movementTime).
 */
export type SummaryStatistic = 'mean' | 'median' | 'max' | 'min'

/**
 * The configure UI's Summary select. Exactly ONE place declares a summary
 * statistic — the SUMMARY projection; a recipe-level `statistic` param is
 * rejected at registration.
 *
 * Accepted consequence: a plot consuming the raw VECTOR always shows the
 * per-slot mean, having nowhere to say otherwise. That is the rule.
 */
export const SUMMARY_STATISTIC_OPTIONS = [
  { value: 'mean', label: 'Mean' },
  { value: 'median', label: 'Median' },
  { value: 'max', label: 'Max' },
  { value: 'min', label: 'Min' },
] as const satisfies readonly { value: SummaryStatistic; label: string }[]

export type ParamsOf<T extends readonly ParamDef<any>[]> = {
  [K in T[number] as K['id']]: K extends ParamDef<infer V> ? V : never
}

/**
 * Parameters a released version wrote, with the value that replaces each of
 * theirs. Read by the metric line's error, the history pass and the instance
 * migration; a line that names one still fails (no alias).
 */
export const RETIRED_PARAMS: Readonly<Record<string, { now: string; values: Readonly<Record<string, string>> }>> = {
  skip_no_aoi: { now: 'no_aoi', values: { true: 'skip', false: 'keep' } },
  include_no_aoi: { now: 'no_aoi', values: { true: 'keep', false: 'skip' } },
}

/** What resolving, storing and switch reads need of a param, whatever its value type. */
type ParamShape = Pick<ParamDef<unknown>, 'id' | 'type' | 'default' | 'storedOnlyWhenSet'>

export function resolveParams<T extends readonly ParamDef<any>[]>(
  defs: T | undefined,
  raw: Record<string, unknown> | undefined
): ParamsOf<T> {
  return resolveEach(defs, raw) as ParamsOf<T>
}

function resolveEach(defs: readonly ParamShape[] | undefined, raw: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const def of defs ?? []) {
    const v = raw?.[def.id]
    out[def.id] = v === undefined ? def.default : coerceParam(def.type, v)
  }
  return out
}

function coerceParam(type: ParamType, raw: unknown): unknown {
  switch (type) {
    case 'integer':
      return typeof raw === 'number' ? Math.trunc(raw) : Number(raw)
    case 'number':
      return Number(raw)
    case 'boolean':
      return Boolean(raw)
    case 'enum':
      return String(raw)
    case 'string':
      return String(raw)
  }
}

/**
 * The params an instance stores: every param resolved, except one declared
 * {@link ParamDef.storedOnlyWhenSet} at its default.
 */
export function storedParams(defs: readonly ParamShape[] | undefined, raw: Record<string, unknown> | undefined): Record<string, unknown> {
  const out = resolveEach(defs, raw)
  for (const def of defs ?? []) if (def.storedOnlyWhenSet && out[def.id] === def.default) delete out[def.id]
  return out
}

/** Whether a boolean param is on under `params` (resolved or raw: absent reads as its default). */
export function paramIsOn(def: ParamShape, params: Record<string, unknown> | undefined): boolean {
  return def.type === 'boolean' && Boolean(params?.[def.id] ?? def.default)
}

/**
 * THE single rule every label composes from, so a param renders identically in
 * the metric selector and on every plot. Shows the full operational definition,
 * defaults included, to keep a static export reproducible: enums show the
 * selected option, booleans the param label when on, numerics
 * `"Label value [unit]"`. `toLabel` overrides; `null` omits.
 */
export function paramToLabel<T>(def: ParamDef<T>, value: T): string | null {
  if (def.toLabel) {
    const s = def.toLabel(value)
    return s && s.trim() ? s : null
  }
  switch (def.type) {
    case 'enum':
      return def.options?.find(o => o.value === value)?.label ?? null
    case 'boolean':
      return value ? def.label : null
    case 'integer':
    case 'number': {
      const u = def.unit ? ` ${def.unit}` : ''
      return `${def.label} ${value}${u}`
    }
    default:
      return null
  }
}
