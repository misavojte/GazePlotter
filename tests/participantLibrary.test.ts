import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { ParticipantLibraryData } from '$lib/data/library/participantLibraryData'
import { ParticipantLibraryUi } from '$lib/prepare/participants/participantUi.svelte'
import { fitFigure, variableSection } from '$lib/prepare/participants/variableFigure'
import { makeDataType } from './helpers/dataTypeFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { variablesOf } from './helpers/variables'

// The Participants library as a person uses it: the list and the overview
// narrowed alike, a variable's page, and values typed on a participant's.

const GROUPS = { P0: 'ano', P1: 'ne', P2: 'ano', P3: 'ne', P4: 'ano' }
const AGES = { P0: '20', P1: '31', P2: '44' }

function setup(values: Record<string, Record<string, string>> = { Group: GROUPS, Age: AGES }, people = 5) {
  const data = makeDataType([Array.from({ length: people }, () => [[0, 100, 0, 0]])])
  data.participantsVariables = variablesOf(data.participants, values)
  const engine = new DataEngine()
  engine.loadDataset(data)
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const said: string[] = []
  const library = new ParticipantLibraryData(engine, bus)
  const ui = new ParticipantLibraryUi(library, { addWarning: t => said.push(t), addSuccess: t => said.push(t), remove: () => {}, lift: null })
  const listed = () => ui.listed.map(i => i.name)
  const variable = (name: string) => {
    const found = ui.variables.find(v => v.name === name)
    if (!found) throw new Error(`no ${name}`)
    return found
  }
  const entry = (label: string) => {
    const found = ui.groups.flatMap(g => g.entries).find(e => e.label === label)
    if (!found) throw new Error(`no ${label}`)
    return found
  }
  return { library, ui, said, listed, variable, entry }
}

describe('the groups of the list menu', () => {
  it('are the variables with 2 to 8 values', () => {
    const by = (n: number) => Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`P${i}`, `v${i % n}`]))
    const { ui } = setup({ One: by(1), Two: by(2), Eight: by(8), Nine: by(9) }, 9)
    expect(ui.groups.map(g => [g.heading, g.entries.length])).toEqual([['Two', 2], ['Eight', 8], ['Nine', 0]])
  })

  it('narrow the list and the overview alike, with Find', () => {
    const { ui, listed, entry, variable } = setup()
    ui.chooseGroup(entry('ano').id)
    expect(ui.group?.label).toBe('Group: ano')
    expect(listed()).toEqual(['P0', 'P2', 'P4'])
    const fit = fitFigure(5, 720, [])
    const drawn = () => variableSection(fit, variable('Group'), ui.listed, ui.items).rows.map(r => r.people)
    expect(drawn()).toEqual([[0, 2, 4], []])
    ui.find = 'p4'
    expect(listed()).toEqual(['P4'])
    expect(drawn()).toEqual([[4], []])
    ui.find = ''
    ui.chooseGroup(null)
    expect(listed()).toHaveLength(5)
  })

  it('give way to all on Esc before the library closes', () => {
    const { ui, entry } = setup()
    ui.chooseGroup(entry('ano').id)
    ui.open(0)
    expect([ui.escape(), ui.pageOpen, ui.group?.label]).toEqual([true, false, 'Group: ano'])
    expect([ui.escape(), ui.group, ui.escape()]).toEqual([true, null, false])
  })

  it('stay chosen through a new name, and a person corrected away leaves', () => {
    const { ui, listed, entry, variable } = setup()
    ui.chooseGroup(entry('ano').id)
    expect(ui.renameValue(variable('Group').id, entry('ano').id, 'yes')).toBe('done')
    expect(ui.group?.label).toBe('Group: yes')
    expect(ui.setValue(2, variable('Group'), 'ne')).toBe('done')
    expect(listed()).toEqual(['P0', 'P4'])
  })

  it('let go of a value that is gone', () => {
    const { ui, listed, entry, variable } = setup()
    ui.chooseGroup(entry('ano').id)
    ui.renameValue(variable('Group').id, entry('ano').id, 'ne')
    expect(ui.group).toBeNull()
    expect(listed()).toHaveLength(5)
  })
})

describe("a variable's page", () => {
  it('stays through a new name and its undo, and closes when the variable is gone', () => {
    const { ui, library, said, variable } = setup()
    const { id } = variable('Group')
    ui.openVariable(id)
    expect(ui.renameVariable(id, 'Dyslexie')).toBe('done')
    expect(ui.variable?.name).toBe('Dyslexie')
    library.history.undo()
    expect(ui.variable?.name).toBe('Group')
    ui.deleteVariable(id)
    expect(said.at(-1)).toBe('Group deleted.')
    expect(ui.variable).toBeNull()
    expect(ui.screen).toBeNull()
  })

  it('says how many a value joined, and keeps a name that is taken', () => {
    const { ui, said, entry, variable } = setup()
    expect(ui.renameVariable(variable('Group').id, 'Age')).toBe('keep')
    expect(ui.renameValue(variable('Group').id, entry('ne').id, 'ano')).toBe('done')
    expect(said.at(-1)).toBe('2 joined ano.')
  })
})

describe("a participant's values", () => {
  it('stand on the second line of the list, in the order of the variables', () => {
    const { ui } = setup()
    expect([0, 3].map(id => ui.valuesLine(id))).toEqual(['Group: ano, Age: 20', 'Group: ne'])
    expect(setup({ Age: AGES }).ui.valuesLine(4)).toBe('no values')
    expect(setup({}).ui.valuesLine(0)).toBeNull()
  })

  it('are typed, cleared by an empty field, and unchanged by the same text', () => {
    const { ui, library, variable } = setup()
    expect(ui.setValue(3, variable('Age'), '52')).toBe('done')
    expect(variable('Age').of.get(3)?.name).toBe('52')
    expect(ui.setValue(3, variable('Age'), '')).toBe('done')
    expect(variable('Age').of.has(3)).toBe(false)
    const steps = library.history.undoLabel
    expect(ui.setValue(3, variable('Age'), ' ')).toBe('revert')
    expect(ui.setValue(0, variable('Group'), 'ano ')).toBe('revert')
    expect(library.history.undoLabel).toBe(steps)
  })

  it('that are no number in a column of numbers are marked', () => {
    const ages = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`P${i}`, i === 3 ? '5 let' : String(20 + i)]))
    const { ui, variable } = setup({ Age: ages, Group: GROUPS }, 10)
    expect([2, 3].map(id => ui.isOdd(variable('Age'), id))).toEqual([false, true])
    expect(ui.isOdd(variable('Group'), 0)).toBe(false)
  })
})

describe('a pressed row', () => {
  it('names its people until it is pressed again, Esc or another page', () => {
    const { ui, variable } = setup()
    const rows = () => variableSection(fitFigure(5, 720, []), variable('Group'), ui.listed, ui.items).rows
    const [ano] = rows()
    ui.press(ano.key)
    expect(rows().find(r => r.key === ui.pressed)?.people.map(id => ui.item(id)?.name)).toEqual(['P0', 'P2', 'P4'])
    ui.press(ano.key)
    expect(ui.pressed).toBeNull()
    ui.press(ano.key)
    expect(ui.escape()).toBe(true)
    expect(ui.pressed).toBeNull()
    ui.press(ano.key)
    ui.open(1)
    expect(ui.pressed).toBeNull()
  })
})
