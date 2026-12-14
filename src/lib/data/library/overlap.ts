import type { CellView } from '$lib/data/engine/cellView'

/** What the gate reads: the cell view, or the recorded pairs of an import before it has one (`twins.ts`). */
export type RecordedCells = Pick<CellView, 'stimuliCount' | 'participantCount' | 'stimulusOf' | 'participantOf' | 'count'>

/**
 * Overlap gate for a join of participants or stimuli: the cell view gathers
 * the one recording of each item pair, so a join is allowed only when no
 * counterpart item holds segments with more than one of the joined items.
 * Ids are items (any row addresses its item's cell).
 *
 * Returns the conflicting counterpart ids (stimuli for a participant join,
 * participants for a stimulus join). Empty: disjoint, the join can apply.
 */
export function detectJoinOverlap(
  cells: RecordedCells,
  axis: 'stimulus' | 'participant',
  into: number,
  memberIds: readonly number[]
): number[] {
  const stimuliCount = cells.stimuliCount
  const maxParticipants = cells.participantCount
  const entities = [into, ...memberIds]
  const conflicts: number[] = []

  // count addresses (stimulus, participant); orient it so `entity`
  // is the joined axis and `counterpart` the other one.
  const onParticipants = axis === 'participant'
  const counterpartCount = onParticipants ? stimuliCount : maxParticipants
  const segmentCount = (counterpart: number, entity: number) =>
    onParticipants
      ? cells.count(counterpart, entity)
      : cells.count(entity, counterpart)

  for (let c = 0; c < counterpartCount; c++) {
    // Each counterpart item once, by its id.
    if ((onParticipants ? cells.stimulusOf(c) : cells.participantOf(c)) !== c) continue
    let withData = 0
    for (const id of entities) {
      if (segmentCount(c, id) > 0 && ++withData > 1) break
    }
    if (withData > 1) conflicts.push(c)
  }

  return conflicts
}
