import type { StoredSelection } from '$lib/data/types'
import type { PartTable } from '$lib/data/parts/table'
import type { WorkspaceCommand } from '$lib/workspace/commands/types'
import type { KitSelection } from '$lib/prepare/kit/libraryData'
import { count, plural } from '$lib/data/library/format'
import { detectJoinOverlap } from '$lib/data/library/overlap'
import type { SelectionEdit } from '$lib/data/library/selectionEdit'
import { PartLibraryData, SOURCE, editRowSelections, rowSelections } from '$lib/data/library/partLibraryData'

export type AxisKind = 'participant' | 'stimulus'

/** Why a join is refused: recordings of the parts would overlap. */
export function overlapWords(axis: AxisKind, n: number): string {
  return axis === 'participant'
    ? `Both have recordings on ${plural(n, 'stimulus', 'stimuli')}.`
    : `${plural(n, 'participant', 'participants')} have recordings on both.`
}

/**
 * What the Participants and Stimuli libraries share, the data's two axes:
 * their saved selections, and what each was recorded on. Joining two
 * items gathers their rows at read time (the evidence never moves), so two
 * items join only when no counterpart has recordings on both.
 */
export abstract class AxisLibraryData<C extends { kind: string }> extends PartLibraryData<C> {
  protected abstract override readonly axis: AxisKind
  protected readonly coloured = false

  protected abstract saved(): StoredSelection<number>[]

  /** Names a saved selection may not have, beside the other selections'. */
  takenNames(): readonly string[] {
    return []
  }

  selections(): KitSelection[] {
    const table = this.table()
    return table ? rowSelections(table, this.saved()) : []
  }

  protected selectionsStep(edit: SelectionEdit, table: PartTable): { ok: true; step: WorkspaceCommand } | { ok: false; reason: string } {
    const edited = editRowSelections(this.saved(), edit, table, this.takenNames())
    if (!edited.ok) return edited
    return { ok: true, step: { type: 'updateSelections', axis: this.axis, selections: edited.list, source: SOURCE } }
  }

  /** How many of the other axis a part has recordings on (stimuli for a participant, participants for a stimulus). */
  recordedOn(part: number): number {
    const cells = this.engine.cells
    const evidence = this.engine.evidence
    if (!cells || !evidence) return 0
    // By row: the part's own recordings, whatever item it counts for.
    const seen = new Set<number>()
    const { rowStart } = evidence.segments
    for (const recording of evidence.recordings) {
      if (rowStart[recording.id + 1] <= rowStart[recording.id]) continue
      for (const section of recording.sections) {
        if (this.axis === 'participant' ? recording.participant === part : section.stimulus === part)
          seen.add(this.axis === 'participant' ? cells.stimulusOf(section.stimulus) : cells.participantOf(recording.participant))
      }
    }
    return seen.size
  }

  partValue(part: number): string {
    return count(this.recordedOn(part))
  }

  protected override joinRefusal(joins: readonly { ids: readonly number[]; into: number }[]): string | null {
    const cells = this.engine.cells
    if (!cells) return null
    for (const { ids, into } of joins) {
      const conflicts = detectJoinOverlap(cells, this.axis, into, ids)
      if (conflicts.length > 0) return overlapWords(this.axis, conflicts.length)
    }
    return null
  }
}
