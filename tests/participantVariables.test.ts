import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { ParticipantLibraryData, type VariableCommand } from '$lib/data/library/participantLibraryData'
import { overlapWords } from '$lib/data/library/axisLibraryData'
import { takenWords } from '$lib/data/library/words'
import { getParticipantsIds, getParticipantsSelections } from '$lib/data/engine'
import { participantSelections } from '$lib/modals/export/shared/participants'
import { participantScopeLabel, stimulusParticipantsSubtitle } from '$lib/plots/shared/subtitles'
import { LibraryUi } from '$lib/prepare/kit/libraryUi.svelte'
import type { DataType } from '$lib/data/types'
import type { NamedCommand } from '$lib/data/library/namedItems'
import { liveView, makeDataType } from './helpers/dataTypeFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { saveAndOpen } from './helpers/workspaceFile'
import { setEdit, valuesOf, variablesOf } from './helpers/variables'
import { seeded } from './helpers/random'

// The participants' variables through the library, the bus and the engine.
// P0 recorded S1 only, P1 and P3 S0 only, P2 both: P0 can join P1 or P3.

const study = (): DataType =>
  makeDataType([
    [[], [[0, 100, 0, 0]], [[0, 50, 0]], [[0, 10, 0]]],
    [[[200, 300, 0, 0]], [], [[10, 20, 0]], []],
  ])

function setup(values: Record<string, Record<string, string>> = {}, data = study()) {
  data.participantsVariables = variablesOf(data.participants, values)
  return load(data)
}
function load(data: DataType) {
  const engine = new DataEngine()
  engine.loadDataset(data)
  const grid = createMockGridStore([])
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid, toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const library = new ParticipantLibraryData(engine, bus)
  const table = () => {
    if (!engine.metadata) throw new Error('no data')
    return engine.metadata.participants
  }
  const values = () => valuesOf(library.variables(), table())
  const names = () => library.items().map(i => i.name)
  return { engine, bus, grid, library, table, values, names }
}

describe('values of the participants', () => {
  it('are given, undone and given again, each one step with its name', () => {
    const { library, table, values, grid } = setup()
    const give: VariableCommand = { kind: 'variables', edits: [setEdit(table(), 'Group', { P0: 'A', P1: 'B' })] }
    expect(library.preview(give)).toEqual({ ok: true, undoLabel: 'Values of Group' })
    expect(library.apply(give)).toEqual({ ok: true, undoLabel: 'Values of Group' })
    expect(values()).toEqual({ Group: { P0: 'A', P1: 'B' } })
    library.history.undo()
    expect(values()).toEqual({})
    library.history.redo()
    expect(values()).toEqual({ Group: { P0: 'A', P1: 'B' } })
    // A plot may show a group, so each of the three redraws them.
    expect(grid.triggerRedraw).toHaveBeenCalledTimes(3)
    library.apply({ kind: 'rename', id: 0, to: 'Anna' })
    expect(values()).toEqual({ Group: { Anna: 'A', P1: 'B' } })
  })

  it('name their steps and say what does not show', () => {
    const { library, table } = setup({ Group: { P0: 'ano', P1: 'yes', P2: 'yes' }, Age: { P0: '24' } })
    const [group, age] = library.variables().columns
    const label = (command: VariableCommand) => library.preview(command)
    expect(label({ kind: 'variables', edits: [setEdit(table(), 'A', { P0: '1' }), setEdit(table(), 'B', { P0: '1' })] })).toMatchObject({ undoLabel: 'Values of 2 variables' })
    expect(label({ kind: 'variables', edits: [{ kind: 'rename', id: group.id, name: 'Skupina' }] })).toMatchObject({ undoLabel: 'Rename Group' })
    const join: VariableCommand = { kind: 'variables', edits: [{ kind: 'value', id: group.id, level: group.levels[1].id, name: 'ano' }] }
    expect(label(join)).toMatchObject({ undoLabel: 'Rename yes' })
    expect(library.notice(join)).toBe('2 joined ano.')
    const remove: VariableCommand = { kind: 'variables', edits: [{ kind: 'remove', id: age.id }] }
    expect(label(remove)).toMatchObject({ undoLabel: 'Delete Age' })
    expect(library.notice(remove)).toBe('Age deleted.')
    // One person's value lands on that person.
    expect(library.landing({ kind: 'variables', edits: [setEdit(table(), 'Age', { P2: '30' })] })).toBe(2)
    expect(label({ kind: 'variables', edits: [setEdit(table(), 'Age', { P0: '24,0' })] })).toEqual({ ok: false, reason: 'Age is like that already.' })
  })

  it('an id is not given again after an undo, nor after a save', async () => {
    const { library, table, engine } = setup()
    const give = (value: string) => library.apply({ kind: 'variables', edits: [setEdit(table(), 'Group', { P0: value })] })
    const ids = () => library.variables().columns.flatMap(c => [c.id, ...c.levels.map(l => l.id)])
    give('A')
    const first = ids()
    library.history.undo()
    give('A')
    const second = ids()
    expect(Math.min(...second)).toBeGreaterThan(Math.max(...first))
    library.apply({ kind: 'variables', edits: [setEdit(table(), 'Group', { P0: '' })] })
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    const opened = load((await saveAndOpen(data)).data)
    opened.library.apply({ kind: 'variables', edits: [setEdit(opened.table(), 'Group', { P0: 'A' })] })
    const [column] = opened.library.variables().columns
    expect(column.id).toBe(second[0])
    expect(column.levels[0].id).toBeGreaterThan(Math.max(...second))
  })

  it('an id is not given again after the last variable is deleted and the study saved', async () => {
    const { library, table, engine } = setup({ Group: { P0: 'A' } })
    const { next, columns } = library.variables()
    library.apply({ kind: 'variables', edits: [{ kind: 'remove', id: columns[0].id }] })
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    const opened = load((await saveAndOpen(data)).data)
    opened.library.apply({ kind: 'variables', edits: [setEdit(table(), 'Age', { P0: '24' })] })
    expect(opened.library.variables().columns[0].id).toBe(next)
  })

  it('are held as they are given, with no proxy around each value', () => {
    const data = study()
    data.participantsVariables = variablesOf(data.participants, { Group: { P0: 'A' } })
    expect(load(data).library.variables()).toBe(data.participantsVariables)
  })

  it('a variable and a saved selection never share a name', () => {
    const { library, table } = setup({ 'Selection 1': { P0: 'x' } })
    const ui = new LibraryUi(library, { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null })
    expect(ui.selections.suggestedName()).toBe('Selection 2')
    expect(ui.selections.nameTaken('selection 1')).toBe(true)
    const create = (name: string) => library.apply({ kind: 'selection', edit: { kind: 'create', id: 1, name, rows: [0] }, undoLabel: 'New selection' })
    expect(create('selection 1')).toEqual({ ok: false, reason: takenWords('selection 1') })
    expect(create('Experts').ok).toBe(true)
    expect(library.apply({ kind: 'selection', edit: { kind: 'rename', id: 1, name: 'Selection 1' }, undoLabel: 'Rename selection' })).toEqual({ ok: false, reason: takenWords('Selection 1') })
    expect(library.apply({ kind: 'variables', edits: [setEdit(table(), 'experts', { P0: '1' })] })).toEqual({ ok: false, reason: takenWords('experts') })
  })
})

describe('groups, where a plot or an export takes a selection', () => {
  const named = (engine: DataEngine) => getParticipantsSelections(engine).map(s => [s.name, getParticipantsIds(engine, { participantSelectionId: s.id })])
  const idOf = (engine: DataEngine, name: string) => getParticipantsSelections(engine).find(s => s.name === name)?.id ?? 0

  it('stand after the saved selections, for variables with 2 to 8 values', () => {
    const data = study()
    data.participantsSelections = [{ id: 1, name: 'Late', members: [3] }]
    const { engine, library } = setup({ Group: { P0: 'A', P1: 'B', P3: 'A' }, Site: { P0: 'x', P1: 'x' } }, data)
    expect(named(engine)).toEqual([['Late', [3]], ['Group: A', [0, 3]], ['Group: B', [1]]])
    // The library lists and stores only what was ticked.
    expect(library.takenNames()).toEqual(['Group', 'Site'])
    expect(engine.metadata?.participantsSelections).toHaveLength(1)
  })

  it('follow the values and the names, and are named in a figure', () => {
    const { engine, library, table } = setup({ Group: { P0: 'A', P1: 'B' } })
    const scope = { participantSelectionId: idOf(engine, 'Group: A') }
    library.apply({ kind: 'variables', edits: [setEdit(table(), 'Group', { P2: 'A' })] })
    const [group] = library.variables().columns
    library.apply({ kind: 'variables', edits: [{ kind: 'value', id: group.id, level: group.levels[0].id, name: 'Control' }] })
    expect(getParticipantsIds(engine, scope)).toEqual([0, 2])
    expect(participantScopeLabel(engine, scope)).toBe('Group: Control')
    const header = (settings: object) => stimulusParticipantsSubtitle({ item: { settings: { stimulusId: 0, ...settings } }, engine })?.map(part => part.value)
    expect(header(scope)).toEqual(['Group: Control', 'S0'])
    expect(header({})).toEqual(['S0', 'All participants'])
    // As a deleted selection: everyone, and the figure says so.
    library.apply({ kind: 'variables', edits: [{ kind: 'remove', id: group.id }] })
    expect(getParticipantsIds(engine, scope)).toEqual([0, 1, 2, 3])
    expect(participantScopeLabel(engine, scope)).toBe('All participants')
    library.history.undo()
    expect(getParticipantsIds(engine, scope)).toEqual([0, 2])
  })

  it('a plot of one group keeps it when the variable no longer offers groups', () => {
    const people = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`P${i}`, `v${i}`]))
    const { P8: _, ...eight } = people
    const { engine, library, table } = setup({ Site: eight }, makeDataType([Array.from({ length: 9 }, () => [[0, 100, 0, 0]])]))
    const id = idOf(engine, 'Site: v3')
    expect(id).toBeLessThan(0)
    library.apply({ kind: 'variables', edits: [setEdit(table(), 'Site', { P8: 'v8' })] })
    expect(getParticipantsSelections(engine)).toEqual([])
    expect(getParticipantsIds(engine, { participantSelectionId: id })).toEqual([3])
    expect(getParticipantsSelections(engine, id).map(s => s.name)).toContain('Site: v3')
  })

  it('an export chip holds participants, a joined one as the one it counts for', () => {
    const data = study()
    data.participantsSelections = [{ id: 1, name: 'Late', members: [1, 3] }]
    const { engine, library } = setup({ Group: { P1: 'A', P2: 'B' } }, data)
    library.apply({ kind: 'join', ids: [1], into: 0 })
    expect(participantSelections(engine).map(s => [s.name, s.members])).toEqual([['Late', ['0', '3']], ['Group: A', ['0']], ['Group: B', ['2']]])
  })
})

describe('joins and values', () => {
  it('refuses a join of different values with the names; a join of recordings that overlap says that first', () => {
    const { library, names } = setup({ Group: { P0: 'A', P1: 'B', P2: 'C' } })
    const reason = 'Group differs: P0 has A, P1 has B. Clear one first.'
    expect(library.preview({ kind: 'join', ids: [1], into: 0 })).toEqual({ ok: false, reason })
    expect(library.apply({ kind: 'rename-names', find: 'P1', to: 'P0' })).toEqual({ ok: false, reason })
    expect(library.apply({ kind: 'join', ids: [2], into: 0 })).toEqual({ ok: false, reason: overlapWords('participant', 1) })
    expect(names()).toEqual(['P0', 'P1', 'P2', 'P3'])
  })

  it('a joined participant has the value one of the two has; made its own, each row keeps its value', () => {
    const { library, values } = setup({ Group: { P1: 'B' }, Age: { P0: '24' } })
    expect(library.apply({ kind: 'join', ids: [1], into: 0 }).ok).toBe(true)
    expect(values()).toEqual({ Group: { P0: 'B' }, Age: { P0: '24' } })
    library.apply({ kind: 'own', part: 1 })
    expect(values()).toEqual({ Group: { P1: 'B' }, Age: { P0: '24' } })
  })

  it('a table settles the values, joins and names in one step, undone as one', () => {
    const { library, table, values, names, bus } = setup({ Group: { P0: 'A', P1: 'B' } })
    const before = [values(), names()]
    const head = bus.history.head
    const command: VariableCommand = { kind: 'variables', edits: [setEdit(table(), 'Group', { P0: 'B', P1: 'B' }), setEdit(table(), 'Age', { P0: '24', P1: '24' })], joins: [{ ids: [0], into: 1, name: 'P01' }] }
    expect(library.apply(command)).toEqual({ ok: true, undoLabel: 'Join and add values' })
    expect(names()).toEqual(['P01', 'P2', 'P3'])
    expect(values()).toEqual({ Group: { P01: 'B' }, Age: { P01: '24' } })
    library.history.undo()
    expect([values(), names()]).toEqual(before)
    expect(bus.history.head).toBe(head)
    library.history.redo()
    expect(names()).toEqual(['P01', 'P2', 'P3'])
  })

  it('refuses a join it cannot make, and changes nothing', () => {
    const { library, table, values } = setup({ Group: { P0: 'A', P1: 'B' } })
    const run = (joins: VariableCommand['joins']) => library.apply({ kind: 'variables', edits: [setEdit(table(), 'Age', { P0: '24' })], joins })
    expect(run([{ ids: [1], into: 0, name: 'P01' }])).toEqual({ ok: false, reason: 'Group differs: P0 has A, P1 has B. Clear one first.' })
    expect(run([{ ids: [2], into: 0, name: 'P01' }])).toEqual({ ok: false, reason: overlapWords('participant', 1) })
    expect(run([{ ids: [3], into: 0, name: 'P2' }])).toEqual({ ok: false, reason: takenWords('P2') })
    expect(run([{ ids: [3], into: 0, name: 'P3' }]).ok).toBe(true)
    library.history.undo()
    expect(values()).toEqual({ Group: { P0: 'A', P1: 'B' } })
  })

  it('any chain of changes undoes and redoes exactly, gives no id twice and leaves one value a person', () => {
    const next = seeded(7)
    const random = (n: number) => Math.floor(next() * n)
    const pick = <T>(of: readonly T[]) => of[random(of.length)]
    let joined = 0
    for (let round = 0; round < 60; round++) {
      // Six people, each on a stimulus of their own: any two can join.
      const six = Array.from({ length: 6 }, (_, i) => i)
      const { library, table } = setup({}, makeDataType(six.map(s => six.map(p => (p === s ? [[0, 100, 0, 0]] : [])))))
      const now = () => JSON.stringify([liveView(table()), library.variables().columns.map(c => ({ ...c, codes: [...c.codes] }))])
      const stands = new Map<number, string>()
      const check = () => {
        const { columns, next: free } = library.variables()
        for (const c of columns) {
          for (const item of table().order) expect(new Set(table().partsOf(item).map(row => c.codes[row] ?? 0).filter(code => code !== 0)).size).toBeLessThan(2)
          for (const [id, what] of [[c.id, 'variable'] as const, ...c.levels.map(l => [l.id, `value of ${c.id}`] as const)]) {
            expect(id).toBeLessThan(free)
            expect(stands.get(id) ?? what).toBe(what)
            stands.set(id, what)
          }
        }
      }
      const states = [now()]
      for (let step = 0; step < 12; step++) {
        const people = [...table().order]
        const column = pick(library.variables().columns)
        const shared = people.find(id => table().partsOf(id).length > 1)
        const [a, b] = [people[0], people[people.length - 1]]
        const values: VariableCommand = { kind: 'variables', edits: [{ kind: 'set', variable: pick(['Group', 'Age', 'group']), values: people.filter(() => random(2)).map(item => ({ item, value: pick(['', 'a', 'A', 'b', '1', '1.0', '2']) })) }] }
        const commands: (VariableCommand | NamedCommand)[] = [values, values, { kind: 'join', ids: [b], into: a }]
        if (shared !== undefined) commands.push({ kind: 'own', part: pick(table().partsOf(shared)) })
        if (column) {
          commands.push({ kind: 'variables', edits: [{ kind: 'remove', id: column.id }] }, { kind: 'variables', edits: [{ kind: 'rename', id: column.id, name: pick(['Group', 'Sex', 'Age']) }] })
          if (column.levels.length > 0) commands.push({ kind: 'variables', edits: [{ kind: 'value', id: column.id, level: pick(column.levels).id, name: pick(['a', 'b', 'c', '2']) }] })
        }
        if (a !== b) commands.push({ kind: 'variables', edits: [{ kind: 'set', variable: 'Group', values: [a, b].map(item => ({ item, value: 'z' })) }], joins: [{ ids: [b], into: a, name: 'Both' }] })
        const command = pick(commands)
        const before = now()
        const done = library.apply(command).ok
        if (done && (command.kind === 'join' || (command.kind === 'variables' && command.joins))) joined++
        check()
        if (done) states.push(now())
        else expect(now()).toBe(before)
      }
      for (const state of [...states].reverse().slice(1)) {
        library.history.undo()
        check()
        expect(now()).toBe(state)
      }
      for (const state of states.slice(1)) {
        library.history.redo()
        expect(now()).toBe(state)
      }
    }
    expect(joined).toBeGreaterThan(50)
  })
})
