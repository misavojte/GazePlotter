import type {
  DataType,
  MergeLogEntry,
  MergeMember,
  ParticipantsSelection,
} from '$lib/data/types'
import {
  carriedBefore,
  displayedNameOf,
  dropMergeEntry,
  giveBackMembers,
  restoreOrderVector,
  type SelectionsOnUnfold,
  toWorking,
  fromWorking,
  type WorkingDataset,
} from './shared'

/**
 * DataType-level participant merge / un-merge (see PLANMERGE.md M3).
 *
 * A merge is a lossless, DISJOINT fold: no stimulus has a recording of more
 * than one of the merged participants, so the representative takes over each
 * member's recordings (their cells' ranges move in the {@link CellStore}) and
 * the members are TOMBSTONED: kept in `participants.data`, dropped from the
 * order vector, never reindexed, so nothing keyed by participant id needs
 * remapping. `participantsSelections` have member ids substituted by the
 * representative, snapshotted for exact reversal. The merge log grows
 * append-only; un-merge is the exact inverse (`unmerge(merge(x)) === x`).
 */

type EventContribution = { stimulus: number; channel: number; boundary: number }

/**
 * Fold each member participant's event-occurrence buffers into the
 * representative (`events[stimulus][channel][participant]`). Mirrors the
 * segment fold on the participant index: the representative absorbs the
 * member's flat occurrence buffer per `(stimulus, channel)` cell, recording a
 * `boundary` (the representative's prior length, 0 in the clean disjoint case)
 * so un-merge splits it back exactly. Folds `events` IN PLACE (the sole caller
 * owns the freshly-converted buffers) and returns per-member contributions to
 * attach to the log.
 */
function foldParticipantEvents(
  events: number[][][][],
  representativeId: number,
  memberIds: number[]
): Map<number, EventContribution[]> {
  const byMember = new Map<number, EventContribution[]>(
    memberIds.map(id => [id, []])
  )

  for (let s = 0; s < events.length; s++) {
    const stimulus = events[s] ?? []
    for (let c = 0; c < stimulus.length; c++) {
      const channel = stimulus[c] ?? []
      for (const memberId of memberIds) {
        const memberCell = channel[memberId]
        if (!memberCell || memberCell.length === 0) continue
        const repCell = channel[representativeId] ?? []
        const boundary = repCell.length
        while (channel.length <= representativeId) channel.push([])
        channel[representativeId] = repCell.concat(memberCell)
        channel[memberId] = []
        byMember.get(memberId)!.push({ stimulus: s, channel: c, boundary })
      }
    }
  }

  return byMember
}

/** Exact inverse of {@link foldParticipantEvents} (also in place). */
function unfoldParticipantEvents(
  events: number[][][][],
  entry: MergeLogEntry
): void {
  const rep = entry.representativeId
  // foldParticipantEvents stacks members' buffers onto the rep cell
  // cumulatively, so unwind LIFO — forward order would hand the first member
  // the whole cell (same rule as mergeStimuli.unfoldStimulusMergeDataset).
  for (const member of [...entry.members].reverse()) {
    for (const { stimulus, channel, boundary } of member.eventContributions ??
      []) {
      const chan = events[stimulus]?.[channel]
      if (!chan) continue
      const repCell = chan[rep] ?? []
      while (chan.length <= member.id) chan.push([])
      chan[member.id] = repCell.slice(boundary)
      chan[rep] = repCell.slice(0, boundary)
    }
  }
}

/**
 * Substitute merged member ids with the representative id in every named
 * selection (dedup, first-occurrence order preserved), returning the new
 * selections and a pre-fold snapshot of only those that changed (for exact
 * un-merge).
 */
function foldParticipantSelections(
  selections: ParticipantsSelection[],
  representativeId: number,
  memberIds: number[]
): {
  selections: ParticipantsSelection[]
  before: { id: number; participantsIds: number[] }[]
} {
  const memberSet = new Set(memberIds)
  const before: { id: number; participantsIds: number[] }[] = []

  const next = selections.map(selection => {
    if (!selection.participantsIds.some(id => memberSet.has(id)))
      return selection
    before.push({
      id: selection.id,
      participantsIds: selection.participantsIds.slice(),
    })

    const seen = new Set<number>()
    const participantsIds: number[] = []
    for (const id of selection.participantsIds) {
      const mapped = memberSet.has(id) ? representativeId : id
      if (!seen.has(mapped)) {
        seen.add(mapped)
        participantsIds.push(mapped)
      }
    }
    return { ...selection, participantsIds }
  })

  return { selections: next, before }
}

/**
 * Merge `memberIds` into `representativeId` on the participant axis: moved
 * recordings, tombstoned members, remapped selections, and an appended
 * merge-log entry. Throws if not disjoint (two of them with a recording of one
 * stimulus): a lossy overwrite would break reversibility, and the caller's
 * overlap gate keeps it from being reached. Works IN PLACE on the working set
 * (its cells and event buffers are its own).
 */
export function foldParticipantMergeDataset(
  data: WorkingDataset,
  representativeId: number,
  memberIds: number[],
  at: number,
  /** The log entry this fold remakes, when it is one that was saved or unwound. */
  recorded?: MergeLogEntry
): WorkingDataset {
  const { cells } = data
  const members: MergeMember[] = memberIds.map(memberId => {
    const contributedCounterparts: number[] = []
    for (let s = 0; s < cells.stimulusCount; s++) {
      if (cells.isEmpty(s, memberId)) continue
      if (!cells.isEmpty(s, representativeId)) {
        throw new Error(
          `mergeParticipants: overlap on stimulus ${s} — participant ${representativeId} and ${memberId} both have segments; a merge must be disjoint`
        )
      }
      cells.move([s, memberId], [s, representativeId])
      contributedCounterparts.push(s)
    }
    return {
      id: memberId,
      displayedName: displayedNameOf(data.participants.data[memberId]),
      orderIndex: data.participants.orderVector.indexOf(memberId),
      contributedCounterparts,
    }
  })
  const memberSet = new Set(memberIds)
  const entry: MergeLogEntry = { op: 'merge', axis: 'participant', representativeId, members, at }

  const folded = foldParticipantSelections(
    data.participantsSelections,
    representativeId,
    memberIds
  )
  const selections = folded.selections
  const before = carriedBefore(folded.before, recorded?.participantsSelectionsBefore)

  const events = data.eventData.events ?? []
  const byMember = foldParticipantEvents(events, representativeId, memberIds)

  // Attach each member's event contributions to its log record.
  const membersWithEvents = entry.members.map(m => {
    const contributions = byMember.get(m.id) ?? []
    return contributions.length ? { ...m, eventContributions: contributions } : m
  })

  const fullEntry: MergeLogEntry = {
    ...entry,
    members: membersWithEvents,
    ...(before.length ? { participantsSelectionsBefore: before } : {}),
  }

  return {
    ...data,
    // Tombstone: the members leave the order vector and keep their rows and ids.
    participants: { ...data.participants, orderVector: data.participants.orderVector.filter(id => !memberSet.has(id)) },
    participantsSelections: selections,
    eventData: { ...data.eventData, events },
    merges: [...(data.merges ?? []), fullEntry],
  }
}

/** Exact inverse of {@link foldParticipantMergeDataset}, in place as well. */
export function unfoldParticipantMergeDataset(
  data: WorkingDataset,
  entry: MergeLogEntry,
  selections: SelectionsOnUnfold = 'giveBack'
): WorkingDataset {
  for (const member of entry.members)
    for (const s of member.contributedCounterparts) data.cells.move([s, entry.representativeId], [s, member.id])

  let participantsSelections = data.participantsSelections
  if (entry.participantsSelectionsBefore && selections === 'giveBack') {
    const beforeById = new Map(
      entry.participantsSelectionsBefore.map(b => [b.id, b.participantsIds])
    )
    const memberIds = entry.members.map(m => m.id)
    participantsSelections = data.participantsSelections.map(sel =>
      beforeById.has(sel.id)
        ? {
            ...sel,
            participantsIds: giveBackMembers(sel.participantsIds, beforeById.get(sel.id)!, entry.representativeId, memberIds),
          }
        : sel
    )
  }

  const events = data.eventData.events ?? []
  unfoldParticipantEvents(events, entry)

  return {
    ...data,
    participants: { ...data.participants, orderVector: restoreOrderVector(data.participants.orderVector, entry.members) },
    participantsSelections,
    eventData: { ...data.eventData, events },
    merges: dropMergeEntry(data.merges, entry),
  }
}

/** {@link foldParticipantMergeDataset} on a `DataType`: returns a new one, the input untouched. */
export const mergeParticipants = (
  data: DataType,
  representativeId: number,
  memberIds: number[],
  at: number,
  recorded?: MergeLogEntry
): DataType =>
  fromWorking(foldParticipantMergeDataset(toWorking(data), representativeId, memberIds, at, recorded))

/** Exact inverse of {@link mergeParticipants}. */
export const unmergeParticipants = (data: DataType, entry: MergeLogEntry): DataType =>
  fromWorking(unfoldParticipantMergeDataset(toWorking(data), entry))
