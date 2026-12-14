/**
 * The AOI pick of export dialogs: AOIs by displayed name across the
 * visible stimuli (the same displayed name is the same AOI everywhere), with
 * saved AOI selections as chips.
 */
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois, getAoiSelections } from '$lib/data/engine'
import { getStimuliOptions } from '$lib/plots/shared'
import type { PickItem, PickSelection } from '$lib/shared/components/steps/pick'

/** Displayed AOI names in first-seen order across the visible stimuli, or only the given ones. */
export function aoiItems(engine: DataEngine, stimulusIds?: readonly string[]): PickItem<string>[] {
  const names = new Set<string>()
  for (const { value } of getStimuliOptions(engine)) {
    if (stimulusIds && !stimulusIds.includes(value)) continue
    for (const aoi of getAois(engine, Number(value))) names.add(aoi.name)
  }
  return Array.from(names, name => ({ key: name, name }))
}

/** AOI selections as chips, each covering its members present in `items`. */
export function aoiSelections(engine: DataEngine, items: readonly PickItem<string>[]): PickSelection<string>[] {
  const present = new Set(items.map(item => item.key))
  return getAoiSelections(engine)
    .map(s => ({ id: s.id, name: s.name, members: s.members.filter(name => present.has(name)) }))
    .filter(selection => selection.members.length > 0)
}

/** Initial picks: a plot's AOI selection when given, else every AOI. */
export function defaultAoiSelection(engine: DataEngine, items: readonly PickItem<string>[], aoiSelectionId?: number): string[] {
  const all = items.map(item => item.key)
  const selection = getAoiSelections(engine).find(s => s.id === aoiSelectionId)
  return selection ? all.filter(name => selection.members.includes(name)) : all
}

/** The narrowing to send: the picked listed AOIs, none when every listed AOI is picked. */
export function tickedAoiNames(items: readonly PickItem<string>[], picked: readonly string[]): Set<string> | undefined {
  const on = new Set(picked)
  const ticked = items.filter(item => on.has(item.key)).map(item => item.key)
  return ticked.length === items.length ? undefined : new Set(ticked)
}
