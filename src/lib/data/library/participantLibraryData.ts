import { getParticipantsSelections, getStimuli } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { LIBRARIES } from '$lib/data/libraries'
import { sameValue } from '$lib/data/fields'
import { joinPatch, renamePatch } from '$lib/data/parts/library'
import { joinPatches, nameKey, writtenName, type PartPatch, type PartTable } from '$lib/data/parts/table'
import type { StoredSelection } from '$lib/data/types'
import { MOST_GROUPS, itemColumn, itemsByCode, type Columns, type ItemColumn } from '$lib/data/variables/column'
import { conflictWords, editColumns, valueConflicts, type ColumnEdit, type ColumnsEdited } from '$lib/data/variables/edit'
import type { TableStudy } from '$lib/data/variables/tablePlan'
import { count } from '$lib/data/library/format'
import { REFUSE, takenWords } from '$lib/data/library/words'
import type { NamedCommand, NamedWords } from '$lib/data/library/namedItems'
import { AxisLibraryData } from '$lib/data/library/axisLibraryData'
import type { Planned } from '$lib/data/library/partLibraryData'
import type { KitGroups } from '$lib/prepare/kit/libraryData'

/** The study as a table about its participants is read against (`planTable`); null without one. */
export function tableStudyOf(engine: DataEngine): TableStudy | null {
  const table = engine.metadata?.participants
  const { cells } = engine
  if (!table || !cells) return null
  const stimuli = getStimuli(engine)
  return {
    participants: Array.from(table.order, id => ({
      id,
      name: table.itemName[id] ?? '',
      fileNames: table.partsOf(id).map(part => table.partName[part]),
      stimuli: new Set(stimuli.filter(s => cells.count(s.id, id) > 0).map(s => s.name)),
    })),
    table,
    columns: engine.participantsVariables,
    selectionNames: (engine.metadata?.participantsSelections ?? []).map(selection => selection.name),
  }
}

type Join = { ids: readonly number[]; into: number }

/** The participants' variables changed, one undo step; with `joins`, participants made one after it, each under `name`. */
export type VariableCommand = { kind: 'variables'; edits: readonly ColumnEdit[]; joins?: readonly (Join & { name: string })[] }

/** The Participants library: who took part, and what is known about them (`$lib/data/variables`). */
export class ParticipantLibraryData extends AxisLibraryData<VariableCommand> {
  readonly words: NamedWords = { one: 'participant', many: 'participants' }
  readonly partColumn = 'Stimuli recorded'
  protected readonly key = 'participants'
  protected readonly axis = 'participant'

  protected saved(): StoredSelection<number>[] {
    return this.engine.metadata?.participantsSelections ?? []
  }

  variables(): Columns {
    return this.engine.participantsVariables
  }

  tableStudy(): TableStudy | null {
    return tableStudyOf(this.engine)
  }

  /** The variables with each participant's value. */
  variableValues(): ItemColumn[] {
    const table = this.table()
    return table ? this.variables().columns.map(column => itemColumn(column, table)) : []
  }

  /** The variables with 2 to 8 values, each value's participants; one with more has no entries. */
  groups(): KitGroups[] {
    const table = this.table()
    if (!table) return []
    return this.variables().columns.flatMap((column): KitGroups[] => {
      if (column.levels.length < 2) return []
      if (column.levels.length > MOST_GROUPS) return [{ heading: column.name, entries: [] }]
      const items = itemsByCode(column, table)
      return [{ heading: column.name, entries: column.levels.map(level => ({ id: level.id, label: level.name, ids: items.get(level.id) ?? [] })) }]
    })
  }

  /** A selection and a variable never share a name. */
  override takenNames(): readonly string[] {
    return this.variables().columns.map(column => column.name)
  }

  protected override joinRefusal(joins: readonly Join[], columns = this.variables()): string | null {
    const overlap = super.joinRefusal(joins)
    const table = this.table()
    if (overlap !== null || !table) return overlap
    const conflicts = valueConflicts(columns, table, joins)
    return conflicts.length > 0 ? conflictWords(conflicts, table) : null
  }

  private edited(command: VariableCommand, table: PartTable): ColumnsEdited {
    return editColumns(this.variables(), command.edits, table, this.saved().map(selection => selection.name))
  }

  protected planOwn(command: VariableCommand, table: PartTable): Planned {
    // The values first: a table that gives two people one value settles their join.
    const edited = this.edited(command, table)
    if (!edited.ok) return edited
    const joins = command.joins ?? []
    const given = command.edits.flatMap(edit => (edit.kind === 'set' ? edit.values.map(v => v.item) : []))
    const done = (patch: PartPatch | null, focus: number | null): Planned => ({ ok: true, patch, recipes: [], columns: edited.columns, follow: [], focus })
    if (joins.length === 0) {
      if (sameValue(edited.columns.columns, this.variables().columns)) return { ok: false, reason: REFUSE.unchanged(writtenName(command.edits.find(edit => edit.kind === 'set')?.variable ?? '')) }
      return done(null, new Set(given).size === 1 ? given[0] : null)
    }
    const joined = joins.flatMap(join => [...new Set([...join.ids, join.into])])
    if (!joined.every(id => table.isItem(id)) || new Set(joined).size < joined.length) return { ok: false, reason: REFUSE.notApplied }
    const refusal = this.joinRefusal(joins, edited.columns)
    if (refusal !== null) return { ok: false, reason: refusal }
    let next = table
    let patch: PartPatch = {}
    const step = (of: PartPatch) => {
      patch = joinPatches(patch, of)
      next = next.apply(of)
    }
    for (const { ids, into } of joins) step(joinPatch(next, ids, into, LIBRARIES.participants.ids))
    // Named once all are joined: a name one of them had is free by then.
    for (const { into, name } of joins) step(renamePatch(next, next.partItem[table.partsOf(into)[0]], name))
    for (const { name } of joins) {
      if (writtenName(name) === '') return { ok: false, reason: REFUSE.noName }
      if (Array.from(next.order).filter(id => nameKey(next.itemName[id]) === nameKey(name)).length > 1) return { ok: false, reason: takenWords(writtenName(name)) }
    }
    return done(patch, null)
  }

  /** "Values of Group", "Rename ano", "Join and add values": read before the change. */
  protected labelOwn({ edits, joins = [] }: VariableCommand): string {
    if (joins.length > 0) return 'Join and add values'
    const set = new Set(edits.flatMap(edit => (edit.kind === 'set' ? [writtenName(edit.variable)] : [])))
    if (set.size > 1) return `Values of ${count(set.size)} variables`
    const [first] = edits
    if (!first || first.kind === 'set') return `Values of ${[...set][0] ?? ''}`
    const column = this.variables().columns.find(c => c.id === first.id)
    if (first.kind === 'remove') return `Delete ${column?.name ?? ''}`
    return `Rename ${(first.kind === 'value' ? column?.levels.find(level => level.id === first.level) : column)?.name ?? ''}`
  }

  /** "Group deleted.", "12 joined ano.": what the list does not show. */
  notice(command: NamedCommand | VariableCommand): string | null {
    if (command.kind !== 'variables') return null
    const [only] = command.edits
    if (command.edits.length === 1 && only.kind === 'remove') return `${this.variables().columns.find(c => c.id === only.id)?.name ?? ''} deleted.`
    const table = this.table()
    const edited = table ? this.edited(command, table) : null
    return edited?.ok ? edited.said : null
  }
}
