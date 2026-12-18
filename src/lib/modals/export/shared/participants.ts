/**
 * The participant pick of export modals: an explicit list of participant-id
 * strings; saved participant selections are chips, never an export parameter.
 */
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAllParticipants, getParticipantOrderVector, getParticipantsIds, getParticipantsSelections } from '$lib/data/engine'
import type { PickItem, PickSelection } from '$lib/shared/components/steps/pick'

export function participantItems(engine: DataEngine): PickItem<string>[] {
  return getAllParticipants(engine).map(p => ({ key: p.id.toString(), name: p.name }))
}

/** Every non-empty participant selection and group, as a chip. */
export function participantSelections(engine: DataEngine): PickSelection<string>[] {
  return getParticipantsSelections(engine)
    .filter(s => s.members.length > 0)
    .map(s => ({ id: s.id, name: s.name, members: defaultParticipantSelection(engine, s.id) }))
}

/** Initial picks: a given selection's members, else every participant. */
export function defaultParticipantSelection(engine: DataEngine, participantSelectionId?: number): string[] {
  return getParticipantsIds(engine, { participantSelectionId }).map(id => id.toString())
}

/** Picked participant ids in engine order, so export rows are stable. */
export function orderedSelectedParticipantIds(engine: DataEngine, picked: readonly string[]): number[] {
  const on = new Set(picked)
  return getParticipantOrderVector(engine).filter(id => on.has(id.toString()))
}
