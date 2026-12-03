import type { DataType, EventDataType, MergeLogEntry, MergeMember } from '$lib/data/types'
import { binaryEventsToJson, jsonEventsToBinary } from '$lib/data/binary'
import { CellStore } from './cells'

/**
 * Internal helpers shared by the participant-axis (mergeParticipants) and
 * stimulus-axis (mergeStimuli) merge implementations.
 */

/**
 * The dataset a merge works on: its segments as a {@link CellStore}, so that a
 * merge moves recordings by their index ranges and never copies them; and its
 * event occurrences as a nested copy of its own, which the folds cut and
 * stack in place. A whole log replays on one working set (see `foldMerges`).
 */
export type WorkingDataset = Omit<DataType, 'segments' | 'eventData'> & {
  cells: CellStore
  eventData: Omit<EventDataType, 'events'> & { events: number[][][][] }
}

export const toWorking = (data: DataType): WorkingDataset => {
  const { segments, ...rest } = data
  return {
    ...rest,
    cells: new CellStore(segments),
    eventData: { ...data.eventData, events: binaryEventsToJson(data.eventData.events) },
  }
}

export const fromWorking = (working: WorkingDataset): DataType => {
  const { cells, eventData, ...rest } = working
  return {
    ...rest,
    segments: cells.buffers(),
    eventData: { ...eventData, events: jsonEventsToBinary(eventData.events) },
  }
}

/**
 * Displayed name of a dictionary row, TRIMMED — must match the canonical merge
 * rule (`groupByDisplayedName`), which groups by trimmed names; an untrimmed
 * copy here would store padded names in `MergeMember.displayedName`.
 */
export const displayedNameOf = (row: string[] | undefined): string =>
  (row?.[1] ?? row?.[0] ?? '').trim()

/**
 * Drop the merge entry being inverted by its natural key, not reference
 * identity — the command bus precomputes an equal-but-distinct entry object
 * before execute, so `!==` would fail to match the one the forward appended.
 * Collapses an emptied log to `undefined` so the field leaves the dataset.
 */
export function dropMergeEntry(
  merges: MergeLogEntry[] | undefined,
  entry: MergeLogEntry
): MergeLogEntry[] | undefined {
  const kept = (merges ?? []).filter(
    e =>
      !(
        e.op === entry.op &&
        e.axis === entry.axis &&
        e.representativeId === entry.representativeId &&
        e.at === entry.at
      )
  )
  return kept.length ? kept : undefined
}

/** What an un-merge does with the selections a merge changed. */
export type SelectionsOnUnfold =
  /** Un-merge: a selection that still holds the representative gets back the members it held. */
  | 'giveBack'
  /** Saving, and a merge that is remade right after: selections stay as they are now. */
  | 'keep'

/**
 * The inverse of a merge's substitution in ONE selection, as a delta: where
 * the selection still holds the representative, the members it held before the
 * merge take its place again (and the representative stays if it was there
 * too). Whatever else was done to the selection since the merge is kept; a
 * selection that no longer holds the representative is left alone. A snapshot
 * put back whole would undo those later edits.
 */
export function giveBackMembers(
  current: readonly number[],
  before: readonly number[],
  representativeId: number,
  memberIds: readonly number[]
): number[] {
  if (!current.includes(representativeId)) return current.slice()
  const members = before.filter(id => memberIds.includes(id) && !current.includes(id))
  const keep = before.includes(representativeId) ? [representativeId] : []
  return current.flatMap(id => (id === representativeId ? [...keep, ...members] : [id]))
}

/** What a remade merge still knows of the selections it changed when first made. */
export function carriedBefore<T extends { id: number }>(fresh: T[], recorded: T[] | undefined): T[] {
  return [...fresh, ...(recorded ?? []).filter(old => !fresh.some(b => b.id === old.id))]
}

/**
 * Re-insert tombstoned members at their recorded order-vector positions.
 * Ascending by orderIndex so each splice lands at the correct absolute slot
 * (earlier members are restored before later ones depend on them).
 */
export function restoreOrderVector(
  orderVector: readonly number[],
  members: readonly MergeMember[]
): number[] {
  const out = orderVector.slice()
  for (const { id, orderIndex } of [...members].sort(
    (a, b) => a.orderIndex - b.orderIndex
  )) {
    out.splice(orderIndex, 0, id)
  }
  return out
}
