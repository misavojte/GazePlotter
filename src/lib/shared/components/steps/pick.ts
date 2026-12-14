import { count, matches } from '$lib/data/library/format'
import type { Step } from './step'

/**
 * Picking several, pure (PickSeveral renders it): the items Find leaves,
 * the "All" tick (checked when every pickable one shown is picked, mixed
 * when some are), the count line, and saved selections as one-tap chips.
 * One picker for every Prepare task and every export.
 */

export interface PickItem<Key> {
  key: Key
  name: string
  /** The item's colour, as plots draw it. */
  swatch?: string | null
  /** One Secondary word at the row's end ("Outline 1", "12 intervals"). */
  note?: string | null
  /** A second line under the name (a metric's readout, an original name). */
  detail?: string | null
  /** Why it cannot be picked; set, the row is shown greyed with this reason as its second line. */
  reason?: string | null
  /**
   * Set apart but still tickable ("Not in this study"): the row is greyed the
   * same way, with this as its second line. All never ticks it, and it
   * counts toward neither the count nor "All 12".
   */
  faded?: string | null
}

/** A saved selection, offered as a chip: tapping it picks all its members, or unpicks them when all are picked. */
export interface PickSelection<Key> {
  id: string | number
  name: string
  members: readonly Key[]
}

const PICK_FIND_FROM = 12

export interface PickView<K> {
  /** Whether Find shows (above 12 items). */
  findable: boolean
  shown: readonly PickItem<K>[]
  /** The keys All ticks: the counted items shown. */
  open: readonly K[]
  all: { checked: boolean; mixed: boolean; disabled: boolean }
  /** "3 of 12 picked". */
  countLine: string
}

const pickable = <K>(item: PickItem<K>) => !item.reason
/** Picked items that count: pickable and not set apart. */
const counted = <K>(item: PickItem<K>) => !item.reason && !item.faded

export function pickView<K>(items: readonly PickItem<K>[], picked: readonly K[], find: string): PickView<K> {
  const on = new Set(picked)
  const shown = find ? items.filter(i => matches(i.name, find)) : items
  const open = shown.filter(counted)
  let shownOn = 0
  for (const i of open) if (on.has(i.key)) shownOn++
  return {
    findable: items.length > PICK_FIND_FROM,
    shown,
    open: open.map(i => i.key),
    all: { checked: open.length > 0 && shownOn === open.length, mixed: shownOn > 0 && shownOn < open.length, disabled: open.length === 0 },
    countLine: `${count(items.filter(i => counted(i) && on.has(i.key)).length)} of ${count(items.filter(counted).length)} picked`,
  }
}

/** The picks after ticking (`on`) or unticking `keys`, in the items' order; items that cannot be picked never are. */
export function pickToggle<K>(items: readonly PickItem<K>[], picked: readonly K[], keys: readonly K[], on: boolean): K[] {
  const next = new Set(picked)
  const open = new Set(items.filter(pickable).map(i => i.key))
  for (const k of keys) {
    if (!open.has(k)) continue
    if (on) next.add(k)
    else next.delete(k)
  }
  return items.filter(i => next.has(i.key)).map(i => i.key)
}

/** A chip's members that can be picked here and count. */
function members<K>(items: readonly PickItem<K>[], selection: PickSelection<K>): K[] {
  const open = new Set(items.filter(counted).map(i => i.key))
  return selection.members.filter(k => open.has(k))
}

/** A chip reads on when every member that can be picked here is picked. */
export function selectionOn<K>(items: readonly PickItem<K>[], selection: PickSelection<K>, picked: readonly K[]): boolean {
  const on = new Set(picked)
  const own = members(items, selection)
  return own.length > 0 && own.every(k => on.has(k))
}

/** Tapping a chip: pick all its members, or unpick them all when they all are picked. */
export function selectionToggle<K>(items: readonly PickItem<K>[], picked: readonly K[], selection: PickSelection<K>): K[] {
  return pickToggle(items, picked, members(items, selection), !selectionOn(items, selection, picked))
}

/**
 * A step's answer for a pick: the one name, the selection the picks equal,
 * "All 12", or "3 of 12".
 */
export function pickAnswer<K>(items: readonly PickItem<K>[], picked: readonly K[], selections: readonly PickSelection<K>[] = []): string | null {
  const on = new Set(picked)
  const chosen = items.filter(i => counted(i) && on.has(i.key))
  const total = items.filter(counted).length
  if (chosen.length === 0) return null
  if (chosen.length === 1) return chosen[0].name
  if (chosen.length === total) return `All ${count(total)}`
  const same = selections.find(s => members(items, s).length === chosen.length && selectionOn(items, s, picked))
  return same ? `${same.name}, ${count(chosen.length)}` : `${count(chosen.length)} of ${count(total)}`
}

/**
 * A pick-several step: its answer from the picks (pickAnswer), missing
 * while nothing is picked. `skip` when the picks are a good default (an
 * export starts with everything picked).
 */
export function pickStep<K>(
  step: { id: string; title: string; one: string; skip?: boolean },
  items: readonly PickItem<K>[],
  picked: readonly K[],
  selections: readonly PickSelection<K>[] = []
): Step {
  const on = new Set(picked)
  const any = items.some(i => counted(i) && on.has(i.key))
  return {
    id: step.id,
    title: step.title,
    answer: pickAnswer(items, picked, selections),
    missing: any ? null : `Tick at least one ${step.one}.`,
    skip: step.skip,
  }
}
