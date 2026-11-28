import type { DataType, MergeLogEntry } from '$lib/data/types'
import {
  foldParticipantMergeDataset,
  unfoldParticipantMergeDataset,
} from './mergeParticipants'
import {
  foldStimulusMergeDataset,
  unfoldStimulusMergeDataset,
  withRowsAfter,
} from './mergeStimuli'
import { toNested, fromNested, type NestedDataset, type SelectionsOnUnfold } from './shared'

/**
 * Apply / reverse the whole active merge log (see PLANMERGE.md M5 persistence).
 *
 * The chosen persistence is ORIGINAL-ON-DISK: the workspace JSON stores the
 * pristine original segments + the merge log, and the merged working view is
 * DERIVED. `unfoldMerges` runs on save/export (merged -> original + log);
 * `foldMerges` runs on load (original + log -> merged). Both are pure and are
 * exact inverses, so the pre-merge original is always literally in the file and
 * always reconstructable.
 *
 * Both convert the binary segment store to nested form ONCE and back ONCE,
 * replaying every log entry on the shared nested working set (`NestedDataset`)
 * rather than round-tripping binary ↔ JSON per entry.
 */

const foldEntry = (d: NestedDataset, e: MergeLogEntry): NestedDataset =>
  e.axis === 'participant'
    ? foldParticipantMergeDataset(d, e.representativeId, e.members.map(m => m.id), e.at, e)
    : foldStimulusMergeDataset(d, e.representativeId, e.members.map(m => m.id), e.at, e)

const unfoldEntry = (d: NestedDataset, e: MergeLogEntry, selections: SelectionsOnUnfold): NestedDataset =>
  e.axis === 'participant'
    ? unfoldParticipantMergeDataset(d, e, selections)
    : unfoldStimulusMergeDataset(d, e, selections)

/**
 * `entry` as the log holds it now, with what a merge of the same members
 * needs to be remade as it is: see {@link withRowsAfter}. For an un-merge that
 * is to be undone, or a merge taken apart and put together again unchanged.
 */
export function recordedEntry(data: DataType, entry: MergeLogEntry): MergeLogEntry | undefined {
  const live = (data.merges ?? []).find(e => sameEntry(e, entry))
  return live && live.op === 'merge' ? withRowsAfter(toNested(data), live) : undefined
}

const sameEntry = (a: MergeLogEntry, b: MergeLogEntry) =>
  a.op === b.op && a.axis === b.axis && a.representativeId === b.representativeId && a.at === b.at

/**
 * Un-merge one entry of the log, wherever it stands in it. A fold records what
 * it moved in terms of the dataset as it was then, so only the LAST fold can be
 * inverted directly: a later merge on the other axis has since moved the same
 * recordings again. The merges made after `entry` are therefore unfolded first
 * (newest first), then `entry`, and the later ones are folded again in their
 * order. The details are read from the log itself: the entry passed in only
 * says which one is meant.
 */
export function unmergeEntry(data: DataType, entry: MergeLogEntry): DataType {
  const log = data.merges ?? []
  const index = log.findIndex(e => sameEntry(e, entry))
  if (index === -1 || log[index].op !== 'merge') return data
  const later = log.slice(index + 1).filter(e => e.op === 'merge')
  let d = toNested(data)
  // Each later merge is remade as it was: with the rows it had, renamed ones included.
  const remade: MergeLogEntry[] = []
  for (const e of [...later].reverse()) {
    remade.unshift(withRowsAfter(d, e))
    d = unfoldEntry(d, e, 'keep')
  }
  d = unfoldEntry(d, log[index], 'giveBack')
  for (const e of remade) d = foldEntry(d, e)
  return fromNested(d)
}

/**
 * Original (+ its merge log) -> merged working view. Re-derives the merged
 * buffers by replaying each active merge in log order. No-op when the log is
 * empty (the overwhelmingly common case — zero cost on ordinary datasets).
 */
export function foldMerges(original: DataType): DataType {
  const log = original.merges ?? []
  if (log.length === 0) return original
  let d = toNested({ ...original, merges: [] })
  for (const entry of log) {
    if (entry.op !== 'merge') continue
    d = foldEntry(d, entry)
  }
  return fromNested(d)
}

/**
 * Merged working view -> original (+ the log re-attached) for original-on-disk
 * persistence. Replays each active merge's inverse in reverse order, then keeps
 * the log so a re-load can re-fold. No-op when the log is empty.
 */
export function unfoldMerges(merged: DataType): DataType {
  const log = merged.merges ?? []
  if (log.length === 0) return merged
  let d = toNested(merged)
  // The log goes to the file with what each merge's appended rows are now, so
  // that the load re-folds to this dataset and not to the names from before.
  const saved = log.slice()
  for (let i = log.length - 1; i >= 0; i--) {
    const entry = log[i]
    if (entry.op !== 'merge') continue
    saved[i] = withRowsAfter(d, entry)
    // Selections are saved as they are: the load substitutes members again (a
    // no-op by then), and a snapshot put back here would undo later edits.
    d = unfoldEntry(d, entry, 'keep')
  }
  return { ...fromNested(d), merges: saved }
}
