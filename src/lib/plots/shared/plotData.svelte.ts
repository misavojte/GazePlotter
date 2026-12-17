import { untrack } from 'svelte'
import { sameValue } from '$lib/data/fields'

/**
 * The reactive/plain boundary for plot data derivation.
 *
 * A plot container derives its transform result through `usePlotData`, which
 * makes the derivation's reactive dependency surface fully explicit — exactly
 * three inputs, nothing discovered implicitly inside the transform:
 *
 *  1. `epoch`    — `item.redrawTimestamp`. Bumped by every engine-data command
 *                  (and by the item's own settings updates). "Engine data
 *                  changed, re-derive." Layout move/resize never bumps it.
 *  2. `settings` — read reactively here, then handed to `derive` as a plain,
 *                  deeply-frozen snapshot. Re-derivation is gated on deep
 *                  equality, so settings churn that doesn't change content
 *                  (or touches only `ignore` keys) never re-runs the
 *                  transform.
 *  3. `watch`    — layout / cross-plot inputs the derivation reads that are
 *                  neither settings nor engine data (`item.w`, `grid.items`).
 *                  Rare: most plots need none. `engine.metadata` is NEVER
 *                  watched — every metadata mutation is a workspace command
 *                  (epoch bump), and dataset loads rebuild all grid items
 *                  after the engine is loaded, so a live container cannot
 *                  observe a metadata transition.
 *
 * `derive` itself runs UNTRACKED: reads of `engine.metadata`, grid items, or
 * other rune state inside the transform register no dependencies. Transforms
 * therefore never see a `$state` proxy — no per-property proxy `get` cost in
 * hot loops, no accidental dependency webs, and no need to hold results in
 * `$state.raw` (the result lives outside the proxy layer entirely; `$derived`
 * does not deep-proxy its value).
 */
export interface PlotDataStages<TSettings extends object, TComputed, TResult> {
  /** Settings keys read ONLY by `dress` (never by `compute`). */
  readonly displayKeys: readonly string[]
  compute: (settings: TSettings) => TComputed
  dress: (computed: TComputed, settings: TSettings) => TResult
}

export interface PlotDataOptions<TSettings extends object, TResult> {
  /** The engine-data epoch: `() => item.redrawTimestamp`. */
  epoch: () => number
  /** Reactive settings read; the value is snapshotted before `derive` sees it. */
  settings: () => TSettings
  /**
   * Settings keys the derivation never reads (state the host hands the kit
   * directly, such as `highlights`). Changes to these keys never re-run `derive`.
   */
  ignore?: readonly string[]
  /**
   * Layout / cross-plot reactive dependencies, declared by reading them here
   * (return value is ignored) — `item.w` for width-dependent display budgets,
   * `grid.items` for cross-plot sync scans. Anything the derivation consumes
   * reactively besides settings and the epoch MUST be read here or the plot
   * goes stale. Engine data never belongs here: it is covered by `epoch`.
   */
  watch?: () => unknown
  /** Pure derivation. `settings` is a plain, deeply-frozen snapshot. */
  derive: (settings: TSettings) => TResult
  /** Optional two-stage split: edits to `displayKeys` re-run `dress` only. */
  stages?: PlotDataStages<TSettings, any, TResult>
}

export interface PlotDataHandle<TResult> {
  readonly current: TResult
}

/**
 * The snapshot gate: turns successive reads of reactive settings into plain,
 * deeply-frozen snapshots with a STABLE REFERENCE under noise — when a re-read
 * produces deep-equal content (e.g. an `ignore` key changed, or an unrelated
 * spread rebuilt the object), the previous snapshot object is returned so
 * downstream derivation is not invalidated. Pure apart from `$state.snapshot`;
 * exported for unit tests.
 */
export function createSettingsGate<TSettings extends object>(
  ignore?: readonly string[]
): (raw: TSettings) => TSettings {
  let last: TSettings | undefined
  return raw => {
    const next = plainClone(raw)
    if (ignore) {
      for (const key of ignore) {
        delete (next as Record<string, unknown>)[key]
      }
    }
    if (last !== undefined && sameValue(next, last)) return last
    last = deepFreeze(next)
    return next
  }
}

/**
 * Deep clone of plain settings data (objects/arrays/primitives), reading
 * every property — through a `$state` proxy this both unwraps the proxy and
 * registers the tracked reads that invalidate the gate. Deliberately not
 * `$state.snapshot`: that is identity under server compile, and its tracking
 * behaviour is an internal detail we must not depend on.
 */
function plainClone<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value
  if (Array.isArray(value)) {
    const out = new Array(value.length)
    for (let i = 0; i < value.length; i++) out[i] = plainClone(value[i])
    return out as T
  }
  const source = value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(source)) out[key] = plainClone(source[key])
  return out as T
}

/**
 * The pure two-stage memoizer behind `usePlotData`: `compute` runs only when
 * `epoch`, `watchKey`, or a non-display setting changes; `dress` runs when
 * `computed` or a display setting changes; changes to `ignore` keys run
 * neither.
 */
export function createStagedDeriver<TSettings extends object, TComputed, TResult>(
  stages: PlotDataStages<TSettings, TComputed, TResult>,
  ignore?: readonly string[]
): (raw: TSettings, epoch: number, watchKey?: unknown) => TResult {
  const computeGate = createSettingsGate<TSettings>([...(ignore ?? []), ...stages.displayKeys])
  const fullGate = createSettingsGate<TSettings>(ignore)
  let lastComputeSettings: TSettings | undefined
  let lastFullSettings: TSettings | undefined
  let lastEpoch: number | undefined
  let lastWatch: unknown = Symbol()
  let lastComputed!: TComputed
  let lastResult!: TResult

  return (raw, epoch, watchKey) => {
    const computeSettings = computeGate(raw)
    const fullSettings = fullGate(raw)
    const computeChanged =
      computeSettings !== lastComputeSettings || epoch !== lastEpoch || !sameValue(watchKey, lastWatch)
    if (computeChanged) {
      lastComputeSettings = computeSettings
      lastEpoch = epoch
      lastWatch = watchKey
      lastComputed = stages.compute(computeSettings)
    }
    if (computeChanged || fullSettings !== lastFullSettings) {
      lastFullSettings = fullSettings
      lastResult = stages.dress(lastComputed, fullSettings)
    }
    return lastResult
  }
}

export function usePlotData<TSettings extends object, TResult>(
  options: PlotDataOptions<TSettings, TResult>
): PlotDataHandle<TResult> {
  // One derivation is the two-stage one with no display keys and `dress` the identity.
  const stages = options.stages ?? { displayKeys: [], compute: options.derive, dress: (result: TResult) => result }
  // The gates read the settings tracked; the stages run untracked, so what they read never re-derives.
  const derive = createStagedDeriver<TSettings, unknown, TResult>(
    {
      displayKeys: stages.displayKeys,
      compute: settings => untrack(() => stages.compute(settings)),
      dress: (computed, settings) => untrack(() => stages.dress(computed, settings)),
    },
    options.ignore
  )
  // `watch` declares dependencies, its value ignored: each re-run is a new tick, so a list changed in place re-derives too.
  let watched = 0
  const watchTick = $derived.by(() => {
    void options.watch?.()
    return ++watched
  })
  const current = $derived.by(() => derive(options.settings(), options.epoch(), watchTick))

  return {
    get current() {
      return current
    },
  }
}

/**
 * Plain, deeply-frozen snapshot of a reactive settings object — for boundary
 * call sites that hand settings to a transform outside `usePlotData` (the
 * export modal's `deriveView`, figure props).
 */
export function snapshotSettings<T extends object>(settings: T): T {
  return deepFreeze(plainClone(settings))
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value
  Object.freeze(value)
  for (const key of Object.keys(value)) {
    deepFreeze((value as Record<string, unknown>)[key])
  }
  return value
}
