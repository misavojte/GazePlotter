/**
 * The stimulus pick of export modals, mirroring `participants.ts`: an
 * explicit list of stimulus-id strings, initialized once (never re-derived
 * while the modal is open, so engine metadata edits cannot silently reset
 * the picks).
 */
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getStimuliOptions } from '$lib/plots/shared'
import type { PickItem } from '$lib/shared/components/steps/pick'

export function stimulusItems(engine: DataEngine): PickItem<string>[] {
  return getStimuliOptions(engine).map(({ value, label }) => ({ key: value, name: label }))
}

/** Initial picks: a given stimulus only, else every stimulus. */
export function defaultStimulusSelection(engine: DataEngine, stimulusId?: number): string[] {
  if (stimulusId != null) return [stimulusId.toString()]
  return getStimuliOptions(engine).map(({ value }) => value)
}
