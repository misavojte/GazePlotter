import { describe, expect, it } from 'vitest'
import { NO_COLUMNS, type Columns } from '$lib/data/variables/column'
import { conflictWords, editColumns, valueConflicts, type ColumnEdit } from '$lib/data/variables/edit'
import { takenWords } from '$lib/data/library/words'
import { tableOfNames, tableOfRows } from './helpers/libraryTables'
import { setEdit, valuesOf, variablesOf } from './helpers/variables'

const table = tableOfNames(['P0', 'P1', 'P2', 'P3'])
const groups = () => variablesOf(table, { Group: { P0: 'ano', P1: 'ano', P2: 'Yes', P3: 'ne' }, Age: { P0: '24' } })

function edit(columns: Columns, edits: ColumnEdit[], taken: string[] = [], on = table) {
  const edited = editColumns(columns, edits, on, taken)
  if (!edited.ok) throw new Error(edited.reason)
  return edited
}
const refused = (columns: Columns, edits: ColumnEdit[], taken: string[] = []) => {
  const edited = editColumns(columns, edits, table, taken)
  return edited.ok ? null : edited.reason
}

describe('changing the variables', () => {
  it('a renamed value and a renamed variable keep their ids', () => {
    const before = groups()
    const [group] = before.columns
    const after = edit(before, [{ kind: 'rename', id: group.id, name: 'Skupina' }, { kind: 'value', id: group.id, level: group.levels[0].id, name: ' dyslexie ' }])
    expect(after.columns.columns[0]).toMatchObject({ id: group.id, name: 'Skupina' })
    expect(after.columns.columns[0].levels[0]).toEqual({ id: group.levels[0].id, name: 'dyslexie' })
    expect(after.said).toBeNull()
    // The variables before it are as they were.
    expect(before).toEqual(groups())
  })

  it('a value renamed onto another joins it, which keeps its id, spelling and place', () => {
    const before = groups()
    const [group] = before.columns
    const [ano, yes, ne] = group.levels
    const after = edit(before, [{ kind: 'value', id: group.id, level: yes.id, name: 'ANO' }])
    expect(after.said).toBe('1 joined ano.')
    expect(after.columns.columns[0].levels).toEqual([ano, ne])
    expect(valuesOf(after.columns, table).Group).toEqual({ P0: 'ano', P1: 'ano', P2: 'ano', P3: 'ne' })
  })

  it('a text that says no value clears; the last one leaves the variable, and an id is never given again', () => {
    const before = groups()
    const age = before.columns[1]
    const cleared = edit(before, [setEdit(table, 'age', { P0: 'NA' })]).columns
    expect(cleared.columns[1]).toMatchObject({ id: age.id, name: 'Age', levels: [] })
    const again = edit(cleared, [setEdit(table, 'Age', { P0: '24' })]).columns
    expect(again.columns[1].levels[0].id).toBeGreaterThan(age.levels[0].id)
    const gone = edit(again, [{ kind: 'remove', id: age.id }]).columns
    expect(gone.columns.map(c => c.name)).toEqual(['Group'])
    const anew = edit(gone, [setEdit(table, 'Age', { P0: '24' })]).columns
    const ids = [...again.columns, ...anew.columns].flatMap(c => [c.id, ...c.levels.map(l => l.id)])
    expect(anew.columns[1].id).toBeGreaterThan(Math.max(...again.columns.flatMap(c => [c.id, ...c.levels.map(l => l.id)])))
    expect(ids.every(id => id < anew.next)).toBe(true)
  })

  it('a variable is made by a value, not by a blank, and its texts stay on one line', () => {
    expect(edit(NO_COLUMNS, [setEdit(table, 'Note', { P0: '' })]).columns).toEqual(NO_COLUMNS)
    expect(valuesOf(edit(NO_COLUMNS, [setEdit(table, 'Long\r\nname', { P0: 'two\n lines' })]).columns, table)).toEqual({ 'Long name': { P0: 'two lines' } })
  })

  it('numbers written otherwise are the value they are, in the first spelling', () => {
    const after = edit(groups(), [setEdit(table, 'Age', { P1: '24,0', P2: '9' })]).columns.columns[1]
    expect(after.levels.map(l => l.name)).toEqual(['9', '24'])
    expect(after.codes[0]).toBe(after.codes[1])
  })

  it('refuses a taken name, an empty one, NA and one that is its name already', () => {
    const before = groups()
    const [group] = before.columns
    const { id } = group
    const level = group.levels[0].id
    expect(refused(before, [{ kind: 'rename', id, name: 'AGE' }])).toBe(takenWords('AGE'))
    expect(refused(before, [{ kind: 'rename', id, name: 'experts' }], ['Experts'])).toBe(takenWords('experts'))
    expect(refused(before, [setEdit(table, 'Experts', { P0: '1' })], ['Experts'])).toBe(takenWords('Experts'))
    expect(refused(before, [{ kind: 'rename', id, name: ' ' }])).toBe('Type a name first.')
    expect(refused(before, [{ kind: 'value', id, level, name: 'NA' }])).toBe('NA means no value.')
    expect(refused(before, [{ kind: 'value', id, level, name: 'ano' }])).toBe('ano is its name already.')
    // In other capitals it is renamed.
    expect(edit(before, [{ kind: 'rename', id, name: 'GROUP' }]).columns.columns[0].name).toBe('GROUP')
    expect(refused(before, [{ kind: 'rename', id: 999, name: 'X' }])).toBe('The change could not be made.')
  })

  it('a joined participant gets the value on every row', () => {
    const joined = tableOfRows([['P01_pre', 'P01'], ['P02'], ['P01_post', 'P01']])
    const { columns } = edit(NO_COLUMNS, [setEdit(joined, 'Group', { P01: 'A' })], [], joined).columns
    expect(Array.from(columns[0].codes, code => code !== 0)).toEqual([true, false, true])
  })
})

describe('joining participants whose values differ', () => {
  it('names the first variable and how many more differ', () => {
    const columns = variablesOf(table, { Group: { P0: 'A', P1: 'B' }, Age: { P0: '24', P1: '24.0' }, Sex: { P0: 'f', P2: 'm' }, School: { P1: 'x', P2: 'y' } })
    const words = (ids: number[], into: number) => conflictWords(valueConflicts(columns, table, [{ ids, into }]), table)
    expect(words([1], 0)).toBe('Group differs: P0 has A, P1 has B. Clear one first.')
    expect(words([1, 2], 0)).toBe('Group differs: P0 has A, P1 has B. Clear one first. 2 more differ.')
    expect(words([1], 2)).toBe('School differs: P2 has y, P1 has x. Clear one first.')
    expect(words([3], 0)).toBe('')
  })
})
