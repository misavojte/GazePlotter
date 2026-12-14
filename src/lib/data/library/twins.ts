import type { Evidence } from '$lib/data/evidence/types'
import { cellRecordingTable } from '$lib/data/evidence/store'
import { nameKey } from '$lib/data/parts/table'
import { withFreeSuffix } from '$lib/shared/namePattern'
import { detectJoinOverlap, type RecordedCells } from './overlap'

/**
 * The one rule for twins: participants or stimuli whose names are one name
 * (`nameKey`) but were written apart ("P01" and "p01"). Run where names
 * meet without a person choosing: an import and opening an older file.
 * Twins with no counterpart recorded by both are joined. Twins that share
 * one are never joined (that would put two recordings in one cell) and
 * never refused: the later spelling stays its own item under a free name
 * ("p01 (2)"). Each join and each rename is one line of the report. The
 * manual Join keeps its refusal; there the person picks another pair.
 */

/** One axis of the rule. `item` and `name` are written in place. */
export interface TwinAxis {
  /** Per row, the item it counts for; an item's id is one of its rows. */
  item: Uint32Array
  /** Per item id, its name. */
  name: string[]
  /** Per row, its name as the file wrote it. */
  rowName: readonly string[]
  /** Later rows of a name, each with an earlier row of that name whose item it would join. */
  twins: readonly { row: number; into: number }[]
}

/** The rows of each item, kept as items join. */
const membersOf = (item: Uint32Array): number[][] => {
  const rows: number[][] = Array.from(item, () => [])
  item.forEach((id, row) => rows[id].push(row))
  return rows
}

/** The recorded (stimulus, participant) pairs gathered over the items as they stand: what the overlap gate reads. */
class RecordedPairs implements RecordedCells {
  readonly stimuliCount: number
  readonly participantCount: number
  readonly members: { stimulus: number[][]; participant: number[][] }

  constructor(
    private readonly byRow: Int32Array,
    private readonly stimuli: TwinAxis,
    private readonly participants: TwinAxis
  ) {
    this.stimuliCount = stimuli.item.length
    this.participantCount = participants.item.length
    this.members = { stimulus: membersOf(stimuli.item), participant: membersOf(participants.item) }
  }

  stimulusOf(row: number): number {
    return this.stimuli.item[row] ?? row
  }

  participantOf(row: number): number {
    return this.participants.item[row] ?? row
  }

  /** How many row pairs of the two items hold a recording. */
  count(stimulus: number, participant: number): number {
    const P = this.participantCount
    let n = 0
    for (const s of this.members.stimulus[this.stimulusOf(stimulus)] ?? [])
      for (const p of this.members.participant[this.participantOf(participant)] ?? []) if (this.byRow[s * P + p] >= 0) n++
    return n
  }
}

/** Up to three names, then how many more. */
function listed(names: readonly string[]): string {
  if (names.length <= 3) return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`
}

/**
 * Settles the twins of both axes against the evidence, participants
 * first, so a stimulus join sees the participants as they end up. Writes
 * the joins and renames into the axes and returns the report lines.
 */
export function settleTwins(evidence: Evidence, stimuli: TwinAxis, participants: TwinAxis): string[] {
  if (stimuli.twins.length === 0 && participants.twins.length === 0) return []
  const pairs = new RecordedPairs(cellRecordingTable(evidence, stimuli.item.length, participants.item.length), stimuli, participants)
  return [
    ...settleAxis(pairs, 'participant', participants, stimuli, pairs.members.participant),
    ...settleAxis(pairs, 'stimulus', stimuli, participants, pairs.members.stimulus),
  ]
}

function settleAxis(pairs: RecordedPairs, kind: 'stimulus' | 'participant', axis: TwinAxis, other: TwinAxis, members: number[][]): string[] {
  const report: string[] = []
  const taken = new Set(Array.from(new Set(axis.item), id => nameKey(axis.name[id])))
  for (const { row, into } of axis.twins) {
    const a = axis.item[into]
    const b = axis.item[row]
    if (a === b) continue
    const conflicts = detectJoinOverlap(pairs, kind, a, [b])
    if (conflicts.length === 0) {
      // Joined: the earlier item keeps its name, the lowest row is its id.
      const target = Math.min(a, b)
      const gone = target === a ? b : a
      if (axis.rowName[row] !== axis.name[a]) report.push(`Joined ${axis.rowName[row]} into ${axis.name[a]}`)
      axis.name[target] = axis.name[a]
      for (const r of members[gone]) axis.item[r] = target
      members[target] = [...members[target], ...members[gone]]
      members[gone] = []
      continue
    }
    const later = axis.name[b]
    const kept = withFreeSuffix(later, n => taken.has(nameKey(n)))
    taken.add(nameKey(kept))
    axis.name[b] = kept
    const shared = listed(conflicts.map(c => other.name[c]))
    report.push(
      kind === 'participant'
        ? `${later} and ${axis.name[a]} both recorded ${shared}, kept apart as ${kept}`
        : `${later} and ${axis.name[a]} were both seen by ${shared}, kept apart as ${kept}`
    )
  }
  return report
}

/** Rows each their own item, and every later row of a name as the twin of its first row: what an import settles. */
export function rowTwins(names: readonly string[]): TwinAxis {
  const first = new Map<string, number>()
  const twins: { row: number; into: number }[] = []
  names.forEach((name, row) => {
    const key = nameKey(name)
    const lead = first.get(key)
    if (lead === undefined) first.set(key, row)
    else twins.push({ row, into: lead })
  })
  return { item: Uint32Array.from(names, (_, row) => row), name: [...names], rowName: names, twins }
}
