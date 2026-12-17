import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { overlapWords } from '$lib/data/library/axisLibraryData'
import { ParticipantLibraryData } from '$lib/data/library/participantLibraryData'
import { StimulusLibraryData } from '$lib/data/library/stimulusLibraryData'
import type { NamedItem } from '$lib/data/library/namedItems'
import { takenWords } from '$lib/data/library/words'
import { getParticipantsIds } from '$lib/data/engine'
import { LibraryUi } from '$lib/prepare/kit/libraryUi.svelte'
import { makeDataType } from './helpers/dataTypeFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'

// The Participants and Stimuli libraries' data (slice 3a): join, make it its
// own, rename, reorder and the saved selections are each one undo step on
// the workspace history, named for the header's Undo. Three participants:
// P0 recorded S1 only, P1 recorded S0 only (so they can join), P2 recorded
// both (so it can join neither).

function study() {
  const engine = new DataEngine()
  engine.loadDataset(
    makeDataType(
      [
        [[], [[0, 100, 0, 0]], [[0, 50, 0]]],
        [[[200, 300, 0, 0]], [], [[10, 20, 0]]],
      ],
      { participantsSelections: [{ id: 1, name: 'G', members: [1] }] }
    )
  )
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  return { engine, bus }
}

function setup() {
  const { engine, bus } = study()
  return { engine, bus, library: new ParticipantLibraryData(engine, bus) }
}

const stimuliLibrary = () => {
  const { engine, bus } = study()
  return new StimulusLibraryData(engine, bus)
}

const names = (library: { items(): NamedItem[] }) => library.items().map(i => `${i.name}[${i.parts.map(p => p.id).join(',')}]`)

describe('Participants library data', () => {
  it('joins one participant into another as one undo step named Join', () => {
    const { library } = setup()
    expect(library.apply({ kind: 'join', ids: [1], into: 0 })).toEqual({ ok: true, undoLabel: 'Join' })
    expect(names(library)).toEqual(['P0[0,1]', 'P2[2]'])
    expect(library.history.undoLabel()).toBe('Undo join')
    expect(library.history.undo()).toMatchObject({ label: 'Join', library: 'participants', focus: 0 })
    expect(names(library)).toEqual(['P0[0]', 'P1[1]', 'P2[2]'])
    expect(library.history.redoLabel()).toBe('Redo join')
  })

  it('refuses a join whose recordings overlap, and changes nothing', () => {
    const { library, bus } = setup()
    const head = bus.history.head
    expect(library.preview({ kind: 'join', ids: [2], into: 0 })).toEqual({ ok: false, reason: overlapWords('participant', 1) })
    expect(library.apply({ kind: 'join', ids: [2], into: 0 }).ok).toBe(false)
    expect(bus.history.head).toBe(head)
    expect(names(library)).toEqual(['P0[0]', 'P1[1]', 'P2[2]'])
  })

  it('makes a joined part its own again under its imported name, one step', () => {
    const { library } = setup()
    library.apply({ kind: 'join', ids: [1], into: 0 })
    expect(library.apply({ kind: 'own', part: 1 })).toEqual({ ok: true, undoLabel: 'Own participant' })
    expect(names(library)).toEqual(['P0[0]', 'P1[1]', 'P2[2]'])
    library.history.undo()
    expect(names(library)).toEqual(['P0[0,1]', 'P2[2]'])
  })

  it('makes the leading part its own: the rest keep the name and take their lowest row as id', () => {
    const { library } = setup()
    library.apply({ kind: 'join', ids: [1], into: 0 })
    library.apply({ kind: 'own', part: 0 })
    // P0 is still the joined item's name, so the part takes the next free one.
    expect(names(library)).toEqual(['P0[1]', 'P0 2[0]', 'P2[2]'])
    expect(library.items().map(i => i.id)).toEqual([1, 0, 2])
  })

  it('renames as one step and refuses a taken name', () => {
    const { library } = setup()
    expect(library.apply({ kind: 'rename', id: 0, to: ' Anna ' })).toEqual({ ok: true, undoLabel: 'Rename' })
    expect(names(library)).toEqual(['Anna[0]', 'P1[1]', 'P2[2]'])
    expect(library.apply({ kind: 'rename', id: 0, to: 'P1' })).toEqual({ ok: false, reason: takenWords('P1') })
    library.history.undo()
    expect(names(library)).toEqual(['P0[0]', 'P1[1]', 'P2[2]'])
  })

  it('reorders as one step named Change order; the same order is refused', () => {
    const { library } = setup()
    expect(library.apply({ kind: 'reorder', ids: [2, 0, 1] })).toEqual({ ok: true, undoLabel: 'Change order' })
    expect(names(library)).toEqual(['P2[2]', 'P0[0]', 'P1[1]'])
    expect(library.apply({ kind: 'reorder', ids: [2, 0, 1] })).toEqual({ ok: false, reason: 'Already in this order.' })
    expect(library.apply({ kind: 'reorder', ids: [0, 1, 2] }).ok).toBe(true)
    expect(library.history.undoLabel()).toBe('Undo change order')
    library.history.undo()
    library.history.undo()
    expect(names(library)).toEqual(['P0[0]', 'P1[1]', 'P2[2]'])
  })

  it('renames or joins by name as one step', () => {
    const { library } = setup()
    expect(library.apply({ kind: 'rename-names', find: 'P*', to: 'Person *' })).toEqual({ ok: true, undoLabel: 'Rename or join' })
    expect(names(library)).toEqual(['Person 0[0]', 'Person 1[1]', 'Person 2[2]'])
    library.history.undo()
    expect(names(library)).toEqual(['P0[0]', 'P1[1]', 'P2[2]'])
  })

  it('holds a joined item in a saved selection that holds one of its rows', () => {
    const { library, engine } = setup()
    library.apply({ kind: 'join', ids: [0], into: 1 })
    // The joined item's id is its lowest row (0); the stored rows are left as they were.
    expect(names(library)).toEqual(['P1[0,1]', 'P2[2]'])
    expect(library.selections()).toEqual([{ id: 1, name: 'G', rows: [0], absent: [] }])
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'G', members: [1] }])
    // A rename keeps the stored rows; new members hold every row of each item picked.
    expect(library.apply({ kind: 'selection', edit: { kind: 'rename', id: 1, name: 'Early' }, undoLabel: 'Rename selection' }).ok).toBe(true)
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'Early', members: [1] }])
    expect(library.apply({ kind: 'selection', edit: { kind: 'members', id: 1, rows: [0], absent: [] }, undoLabel: 'Change members' }).ok).toBe(true)
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'Early', members: [0, 1] }])
    expect(library.history.undoLabel()).toBe('Undo change members')
  })
})

describe('an empty saved selection', () => {
  const notices = { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null }

  it('commits a members change with nothing ticked, one undo step undone and redone', () => {
    const { engine, library } = setup()
    const ui = new LibraryUi(library, notices)
    ui.selections.startMembers(1)
    const task = ui.selections.task
    if (task?.kind !== 'members') throw new Error('no members task')
    task.picked = []
    expect(ui.selections.setMembers(1, task.picked, task.kept)).toBe(true)
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'G', members: [] }])
    expect(library.selections()).toEqual([{ id: 1, name: 'G', rows: [], absent: [] }])
    // A plot showing it shows no participants.
    expect(getParticipantsIds(engine, { participantSelectionId: 1 })).toEqual([])
    expect(library.history.undoLabel()).toBe('Undo change members')
    library.history.undo()
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'G', members: [1] }])
    library.history.redo()
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'G', members: [] }])
    expect(getParticipantsIds(engine, { participantSelectionId: 1 })).toEqual([])
  })

  it('creates a selection with nothing ticked', () => {
    const { engine, library } = setup()
    const ui = new LibraryUi(library, notices)
    ui.selections.startNew()
    expect(ui.selections.create('Nobody', [])).toBe(true)
    expect(engine.metadata?.participantsSelections).toEqual([
      { id: 1, name: 'G', members: [1] },
      { id: 2, name: 'Nobody', members: [] },
    ])
    expect(getParticipantsIds(engine, { participantSelectionId: 2 })).toEqual([])
  })
})

describe('Stimuli library data', () => {
  it('refuses joining stimuli that a participant recorded both of', () => {
    const library = stimuliLibrary()
    expect(library.apply({ kind: 'join', ids: [1], into: 0 })).toEqual({ ok: false, reason: overlapWords('stimulus', 1) })
  })

  it('renames a stimulus as one step', () => {
    const library = stimuliLibrary()
    expect(library.apply({ kind: 'rename', id: 1, to: 'Shelf' }).ok).toBe(true)
    expect(names(library)).toEqual(['S0[0]', 'Shelf[1]'])
    library.history.undo()
    expect(names(library)).toEqual(['S0[0]', 'S1[1]'])
  })
})

describe('a saved selection with names not in this study', () => {
  // P2 was in the study when G was saved; the study lacks it now. G keeps its row.
  function gone() {
    const s = setup()
    const meta = s.engine.metadata
    if (!meta) throw new Error('no metadata')
    meta.participants = meta.participants.apply({ items: [{ id: 2, rec: null }], parts: [{ id: 2, rec: null }], order: Uint32Array.of(0, 1) })
    meta.participantsSelections = [{ id: 1, name: 'G', members: [1, 2] }]
    return s
  }

  it('lists the name apart from the rows, and no plot or N counts it', () => {
    const { engine, library } = gone()
    expect(library.selections()).toEqual([{ id: 1, name: 'G', rows: [1], absent: ['P2'] }])
    expect(getParticipantsIds(engine, { participantSelectionId: 1 })).toEqual([1])
    // A members change that keeps it ticked keeps the stored row.
    expect(library.apply({ kind: 'selection', edit: { kind: 'members', id: 1, rows: [0, 1], absent: ['P2'] }, undoLabel: 'Change members' }).ok).toBe(true)
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'G', members: [0, 1, 2] }])
    expect(getParticipantsIds(engine, { participantSelectionId: 1 })).toEqual([0, 1])
  })

  it('unticking it in Change members removes it in one undo step', () => {
    const { engine, library } = gone()
    const notices = { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null }
    const ui = new LibraryUi(library, notices)
    ui.selections.startMembers(1)
    const task = ui.selections.task
    if (task?.kind !== 'members') throw new Error('no members task')
    expect(task.kept).toEqual(['P2'])
    task.kept = []
    expect(ui.selections.setMembers(1, task.picked, task.kept)).toBe(true)
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'G', members: [1] }])
    expect(library.history.undoLabel()).toBe('Undo change members')
    library.history.undo()
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'G', members: [1, 2] }])
    expect(library.selections()[0].absent).toEqual(['P2'])
  })

  it('drops one of the names when the selection holds only names not in this study', () => {
    const { engine, library } = setup()
    const meta = engine.metadata
    if (!meta) throw new Error('no metadata')
    meta.participants = meta.participants.apply({ items: [{ id: 1, rec: null }, { id: 2, rec: null }], parts: [{ id: 1, rec: null }, { id: 2, rec: null }], order: Uint32Array.of(0) })
    meta.participantsSelections = [{ id: 1, name: 'G', members: [1, 2] }]
    expect(library.selections()).toEqual([{ id: 1, name: 'G', rows: [], absent: ['P1', 'P2'] }])
    expect(getParticipantsIds(engine, { participantSelectionId: 1 })).toEqual([])
    const ui = new LibraryUi(library, { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null })
    ui.selections.startMembers(1)
    const task = ui.selections.task
    if (task?.kind !== 'members') throw new Error('no members task')
    expect(task.picked).toEqual([])
    task.kept = ['P2']
    expect(ui.selections.setMembers(1, task.picked, task.kept)).toBe(true)
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'G', members: [2] }])
    expect(library.selections()).toEqual([{ id: 1, name: 'G', rows: [], absent: ['P2'] }])
    library.history.undo()
    expect(engine.metadata?.participantsSelections).toEqual([{ id: 1, name: 'G', members: [1, 2] }])
  })
})
