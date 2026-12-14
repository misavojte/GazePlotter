import {
  type StoredSelection,
  type ColouredItemView,
  type EngineMetadata,
} from '$lib/data/types'
import type { CellView } from '../cellView'
import type { DataEngine } from '../dataEngine.svelte'
import { getAoiAt } from '../utils/interpreters'
import { nameKey } from '$lib/data/parts/table'

/**
 * What narrows a stimulus's AOIs to a reduced alphabet: a saved selection's id
 * (plots), or a set of displayed names (an export's individually ticked AOIs).
 * Resolved only by `getAois`; everything downstream keys on the resolved list.
 */
export type AoiNarrowing = number | ReadonlySet<string>

/**
 * Displayed-AOI list cache.
 *
 * Keyed by the engine's `CellView`: a fresh one on every
 * `DataEngine.loadDataset` makes the prior bucket unreachable, so the
 * WeakMap GC's it for free. Within it, one entry per stimulus, keyed by
 * number, holding the lists of the hit index's current epoch version (it
 * moves on every AOI edit, so a new name, colour, order or label invalidates
 * them without explicit plumbing). An entry of an older version is replaced,
 * not kept beside the new one, and a lookup builds no key.
 */
type StimulusAois = {
  appearance: number
  base: readonly ColouredItemView[]
  /** Narrowed lists by the token of their kept AOI ids. */
  narrowed: Map<string, readonly ColouredItemView[]>
}
const _aoisCache = new WeakMap<CellView, Map<number, StimulusAois>>()

/**
 * Selection-resolution memo, layered over `_aoisCache`.
 *
 * With a selection active, `getAois` runs once per (participant × metric
 * instance × window) via slot signatures in `$lib/metrics/core/runtime.ts` —
 * 10^4-10^5 calls per plot recompute — and the find/name-set/filter/token
 * work above the token cache dominated. Keyed purely on identities that
 * change exactly when their input changes: the frozen base array (rebuilt
 * whenever AOI names/merges/appearance change, see `stimulusAois`) and
 * the `selections` array (`group.put` replaces it wholesale on every group
 * edit; selection objects are never mutated in place — the
 * AOI modal saves fresh objects). Both layers are WeakMaps, so stale entries
 * die with their keys.
 *
 * HONESTY: the memo only skips recomputation. A first resolution still routes
 * through the shared id-token entry in `_aoisCache`, so which array object a
 * selection resolves to — and thus metric-cache sharing between equal
 * selections — is unchanged.
 */
const _selectionMemo = new WeakMap<
  readonly ColouredItemView[],
  WeakMap<StoredSelection<string>[], Map<number, readonly ColouredItemView[]>>
>()

/** The stimulus's AOI lists for the current appearance version, built when it moved. */
function stimulusAois(engine: DataEngine, reader: CellView, stimulusId: number, meta: EngineMetadata): StimulusAois {
  const appearance = engine.hits?.epoch.version ?? 0
  let byStimulus = _aoisCache.get(reader)
  if (!byStimulus) _aoisCache.set(reader, (byStimulus = new Map()))
  let entry = byStimulus.get(stimulusId)
  if (!entry || entry.appearance !== appearance) {
    entry = { appearance, base: baseAois(engine, stimulusId, meta), narrowed: new Map() }
    byStimulus.set(stimulusId, entry)
  }
  return entry
}

/** The stimulus's AOIs, frozen: shared by every caller regardless of selection. */
function baseAois(engine: DataEngine, stimulusId: number, meta: EngineMetadata): readonly ColouredItemView[] {
  const slots = engine.hits?.slotsOn(stimulusId) ?? new Int32Array(0)
  return Object.freeze(Array.from(slots, slot => getAoiAt(slot, meta)))
}

/** All named AOI SELECTIONS, members by displayed name (see {@link StoredSelection}). */
export const getAoiSelections = (engine: DataEngine): StoredSelection<string>[] =>
  engine.metadata?.aois.selections ?? []

/**
 * Resolve a per-plot `aoiSelectionId` to the set of LOGICAL AOI ids to KEEP
 * for `stimulusId` — the selection's members present among this stimulus's
 * post-merge AOIs (matched by displayed name).
 * Returns `null` whenever the selection applies NO narrowing — "All"/unset/
 * unknown selection, or a selection covering every AOI — meaning no
 * filtering (the plot shows every AOI).
 * AOIs NOT in the returned set collapse to no-AOI in the compute-honest
 * mechanism.
 *
 * Thin view over {@link getAois}: base-vs-narrowed IDENTITY is the
 * no-narrowing signal (getAois returns the base list by reference for every
 * no-narrowing case), so the displayed-name matching lives in one place.
 */
export const resolveAoiSelectionVisibleIds = (
  engine: DataEngine,
  stimulusId: number,
  aoiSelectionId: AoiNarrowing | undefined
): Set<number> | null => {
  const base = getAois(engine, stimulusId)
  const narrowed = getAois(engine, stimulusId, aoiSelectionId)
  if (narrowed === base) return null
  return new Set(narrowed.map(a => a.id))
}

/**
 * The base list kept to `names` (displayed). Covering every visible AOI → the
 * base itself (byte-identical, shared). Otherwise cached under a token of the
 * KEPT logical ids: it self-invalidates when names change, and two narrowings
 * resolving to the SAME visible set (a selection, a ticked set) share one
 * array, so one buildAoiSlots + slot-signature entry and one metric cache.
 */
function narrowByNames(
  base: readonly ColouredItemView[],
  entry: StimulusAois | null,
  names: ReadonlySet<string>
): readonly ColouredItemView[] {
  const keys = new Set([...names].map(nameKey))
  const filtered = base.filter(a => keys.has(nameKey(a.name)))
  if (filtered.length === base.length) return base
  const token = filtered.map(a => a.id).join('.')
  const shared = entry?.narrowed.get(token)
  if (shared) return shared
  const resolved = Object.freeze(filtered) as readonly ColouredItemView[]
  entry?.narrowed.set(token, resolved)
  return resolved
}

export const getAois = (
  engine: DataEngine,
  stimulusId: number,
  /**
   * Optional per-plot AOI SELECTION. When set to a real selection id, the
   * returned list is the base list narrowed to that selection's members (by
   * displayed name) — the reduced alphabet a compute-honest plot ranges over.
   * Unset / 0 / unknown / selection-covers-everything → the shared base list
   * BY REFERENCE.
   * A set of displayed names narrows the same way, without a saved selection.
   */
  aoiSelectionId?: AoiNarrowing
): readonly ColouredItemView[] => {
  const meta = engine.metadata
  if (!meta) throw new Error('Data engine metadata not available')

  const reader = engine.cells
  // Display-side cache on the hit index's epoch, so colour and name edits
  // refresh getAois even when no number changes. The base list's frozen
  // identity is stable while the epoch stays.
  const entry = reader ? stimulusAois(engine, reader, stimulusId, meta) : null
  const base = entry ? entry.base : baseAois(engine, stimulusId, meta)

  // An export's ticked names: the same narrowing as a selection with them.
  if (aoiSelectionId instanceof Set) {
    return narrowByNames(base, entry, aoiSelectionId)
  }

  // No per-plot selection → the base list, by reference.
  if (typeof aoiSelectionId !== 'number' || aoiSelectionId <= 0) return base
  const selections = meta.aois.selections
  if (!selections || selections.length === 0) return base

  // Hot path: repeat calls resolve in ~two map lookups (see _selectionMemo).
  let byBase = _selectionMemo.get(base)
  const memoized = byBase?.get(selections)?.get(aoiSelectionId)
  if (memoized) return memoized

  let resolved: readonly ColouredItemView[]
  const selection = selections.find(s => s.id === aoiSelectionId)
  if (!selection) {
    // Unknown selection id → base (self-healing, byte-identical to unset).
    resolved = base
  } else {
    resolved = narrowByNames(base, entry, new Set(selection.members))
  }

  if (!byBase) {
    byBase = new WeakMap()
    _selectionMemo.set(base, byBase)
  }
  let byId = byBase.get(selections)
  if (!byId) {
    byId = new Map()
    byBase.set(selections, byId)
  }
  byId.set(aoiSelectionId, resolved)
  return resolved
}
