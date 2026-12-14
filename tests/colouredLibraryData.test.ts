import { describe, expect, it, vi } from 'vitest'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { EventLibraryData, EyeMovementLibraryData } from '$lib/data/library/partLibraryData'
import { getAllCategories, getEventChannels } from '$lib/data/engine'
import { REFUSE, takenWords } from '$lib/data/library/words'
import { makeTestEngine } from './helpers/testEngine'
import type { MetricInstance } from '$lib/metrics/instances'
import type { Projection } from '$lib/metrics/core/projection'
import { createMockGridStore, createScarfGridItem } from './helpers/workspaceCommandFixtures'

// The Events and Eye movements libraries' data on the part table: rename,
// colour, join, make it its own, reorder and the saved selections are each
// one undo step (one library.put) on the workspace history, named for Undo.
// Fixation is the reserved baseline type and refuses every name change.

const STIM = 1

function events() {
  const engine = makeTestEngine([[], [[[0, 100, 0]], [[0, 100, 0]]]], {
    eventData: [
      [],
      [
        ['door-0', 'door-0', '#111111'],
        ['door-1', 'door-1', '#222222'],
        ['beep', 'beep', '#333333'],
      ],
    ],
    events: [[], [[[10, 0, 50, 0], [20, 0]], [[30, 0, 60, 0], [40, 0]], [[5, 0], []]]],
    eventsSelections: [
      { id: 1, name: 'Doors', members: ['door-0', 'elsewhere'] },
    ],
  })
  const grid = createMockGridStore([createScarfGridItem({ settings: { stimulusId: STIM, timelineStartEvent: 'door-0' } })])
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid, toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const library = new EventLibraryData(engine, bus, () => grid.items)
  return { engine, bus, grid, library }
}

function eyeMovements() {
  const engine = makeTestEngine([[], [[[0, 100, 0], [100, 150, 1], [150, 200, 2]]]], {
    categories: [
      ['Fixation', 'Fixation', '#000000'],
      ['Saccade', 'Saccade', '#111111'],
      ['Blink', 'Blink', '#222222'],
    ],
    categoriesSelections: [{ id: 1, name: 'Moves', members: [1] }],
  })
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  return { engine, bus, library: new EyeMovementLibraryData(engine, bus) }
}


const pick = (id: string, projection: Projection): MetricInstance => ({ id, baseId: 'eventCount', params: {}, label: id, projection })
const picks = (engine: { metadata: { metricInstances?: MetricInstance[] } | null }) =>
  (engine.metadata?.metricInstances ?? []).map(m => {
    const leaf = m.projection.kind === 'windowed' ? m.projection.inner : m.projection
    return 'eventName' in leaf ? leaf.eventName : 'categoryName' in leaf ? leaf.categoryName : null
  })

const rows = (library: EventLibraryData | EyeMovementLibraryData) => library.items().map(i => `${i.name}[${i.parts.map(p => p.id).join(',')}]`)

describe('Events library data', () => {
  it('renames as one step; the selections and the plots follow the name', () => {
    const { library, engine, grid } = events()
    expect(library.apply({ kind: 'rename', id: 0, to: 'Door open' })).toEqual({ ok: true, undoLabel: 'Rename' })
    expect(rows(library)).toEqual(['Door open[0]', 'door-1[1]', 'beep[2]'])
    // A selection keeps the names it holds elsewhere, and takes the new one.
    expect(engine.metadata?.eventsSelections).toEqual([{ id: 1, name: 'Doors', members: ['Door open', 'elsewhere'] }])
    expect(grid.updateSettings).toHaveBeenCalledWith(1, { timelineStartEvent: 'Door open' })
    expect(library.history.undoLabel()).toBe('Undo rename')
    library.history.undo()
    expect(rows(library)).toEqual(['door-0[0]', 'door-1[1]', 'beep[2]'])
    expect(engine.metadata?.eventsSelections).toEqual([{ id: 1, name: 'Doors', members: ['door-0', 'elsewhere'] }])
  })

  it('refuses a taken name and changes nothing', () => {
    const { library, bus } = events()
    const head = bus.history.head
    expect(library.apply({ kind: 'rename', id: 0, to: 'beep' })).toEqual({ ok: false, reason: takenWords('beep') })
    expect(bus.history.head).toBe(head)
  })

  it('joins one channel into another as one step, in its colour; the part can be made its own again', () => {
    const { library } = events()
    expect(library.apply({ kind: 'join', ids: [1], into: 0 })).toEqual({ ok: true, undoLabel: 'Join' })
    expect(rows(library)).toEqual(['door-0[0,1]', 'beep[2]'])
    expect(library.items()[0].color).toBe('#111111')
    expect(library.partValue(1)).toBe('3')
    expect(library.apply({ kind: 'own', part: 1 })).toEqual({ ok: true, undoLabel: 'Own event' })
    expect(rows(library)).toEqual(['door-0[0]', 'door-1[1]', 'beep[2]'])
    library.history.undo()
    expect(rows(library)).toEqual(['door-0[0,1]', 'beep[2]'])
    library.history.undo()
    expect(rows(library)).toEqual(['door-0[0]', 'door-1[1]', 'beep[2]'])
  })

  it('recolours and reorders, one step each', () => {
    const { library, engine } = events()
    expect(library.apply({ kind: 'colour', id: 2, color: '#abcdef' })).toEqual({ ok: true, undoLabel: 'Colour' })
    expect(getEventChannels(engine, STIM).find(c => c.id === 2)?.color).toBe('#abcdef')
    expect(library.apply({ kind: 'reorder', ids: [2, 0, 1] })).toEqual({ ok: true, undoLabel: 'Change order' })
    expect(rows(library)).toEqual(['beep[2]', 'door-0[0]', 'door-1[1]'])
    library.history.undo()
    expect(rows(library)).toEqual(['door-0[0]', 'door-1[1]', 'beep[2]'])
    library.history.undo()
    expect(getEventChannels(engine, STIM).find(c => c.id === 2)?.color).toBe('#333333')
  })

  it('writes a selection as the names of the channels it holds (channels are study-wide)', () => {
    const { library, engine } = events()
    expect(library.selections()).toEqual([{ id: 1, name: 'Doors', rows: [0], absent: ['elsewhere'] }])
    expect(library.apply({ kind: 'selection', edit: { kind: 'members', id: 1, rows: [1, 2], absent: ['elsewhere'] }, undoLabel: 'Change members' }).ok).toBe(true)
    // A name the data lacks now stays while it is ticked.
    expect(engine.metadata?.eventsSelections).toEqual([{ id: 1, name: 'Doors', members: ['beep', 'door-1', 'elsewhere'] }])
    expect(library.history.undoLabel()).toBe('Undo change members')
    // Unticked, it goes in one step, and Undo brings it back.
    expect(library.apply({ kind: 'selection', edit: { kind: 'members', id: 1, rows: [1, 2], absent: [] }, undoLabel: 'Change members' }).ok).toBe(true)
    expect(engine.metadata?.eventsSelections).toEqual([{ id: 1, name: 'Doors', members: ['beep', 'door-1'] }])
    library.history.undo()
    expect(library.selections()).toEqual([{ id: 1, name: 'Doors', rows: [1, 2], absent: ['elsewhere'] }])
  })

  it('changes only the selection edited: the others keep their stored names, absent ones too', () => {
    const { library, engine } = events()
    const doors = { id: 1, name: 'Doors', members: ['door-0', 'elsewhere'] }
    expect(library.apply({ kind: 'selection', edit: { kind: 'create', id: 2, name: ' Beeps ', rows: [2] }, undoLabel: 'New selection' }).ok).toBe(true)
    expect(engine.metadata?.eventsSelections).toEqual([doors, { id: 2, name: 'Beeps', members: ['beep'] }])
    expect(library.apply({ kind: 'selection', edit: { kind: 'rename', id: 2, name: 'Tones' }, undoLabel: 'Rename selection' }).ok).toBe(true)
    expect(library.apply({ kind: 'selection', edit: { kind: 'members', id: 2, rows: [1, 2], absent: [] }, undoLabel: 'Change members' }).ok).toBe(true)
    expect(engine.metadata?.eventsSelections).toEqual([doors, { id: 2, name: 'Tones', members: ['beep', 'door-1'] }])
    expect(library.apply({ kind: 'selection', edit: { kind: 'delete', id: 2 }, undoLabel: 'Delete Tones' }).ok).toBe(true)
    expect(engine.metadata?.eventsSelections).toEqual([doors])
  })

  it('refuses a selection name taken by another, an empty name and an unknown selection', () => {
    const { library, bus } = events()
    const head = bus.history.head
    expect(library.apply({ kind: 'selection', edit: { kind: 'create', id: 2, name: 'doors', rows: [] }, undoLabel: 'New selection' })).toEqual({ ok: false, reason: takenWords('doors') })
    expect(library.apply({ kind: 'selection', edit: { kind: 'rename', id: 1, name: '  ' }, undoLabel: 'Rename selection' })).toEqual({ ok: false, reason: REFUSE.noName })
    expect(library.apply({ kind: 'selection', edit: { kind: 'members', id: 9, rows: [0], absent: [] }, undoLabel: 'Change members' })).toEqual({ ok: false, reason: REFUSE.notApplied })
    expect(library.apply({ kind: 'selection', edit: { kind: 'create', id: 1, name: 'Again', rows: [] }, undoLabel: 'New selection' })).toEqual({ ok: false, reason: REFUSE.notApplied })
    expect(bus.history.head).toBe(head)
  })

  it('creates interval channels on every stimulus as one step, and deletes one again', () => {
    const { library } = events()
    const drafts = [{ name: 'door', startName: 'door-0', endName: 'door-1' }]
    expect(library.apply({ kind: 'create-intervals', drafts })).toEqual({ ok: true, undoLabel: 'Pair start and end events' })
    expect(rows(library)).toEqual(['door-0[0]', 'door-1[1]', 'beep[2]', 'door[3]'])
    expect(library.isInterval(3)).toBe(true)
    expect(library.partValue(3)).toBe('3')
    expect(library.apply({ kind: 'create-intervals', drafts }).ok).toBe(false)
    expect(library.apply({ kind: 'delete-interval', id: 3, name: 'door' })).toEqual({ ok: true, undoLabel: 'Delete door' })
    expect(rows(library)).toEqual(['door-0[0]', 'door-1[1]', 'beep[2]'])
    library.history.undo()
    library.history.undo()
    expect(rows(library)).toEqual(['door-0[0]', 'door-1[1]', 'beep[2]'])
  })
  it('metrics that pick a channel follow its rename and its join in the same step', () => {
    const { library, engine, bus } = events()
    engine.setMetricInstances([
      pick('a', { kind: 'pick-event', eventName: 'door-0' }),
      pick('b', { kind: 'windowed', window: { windowSize: 100, stepSize: 100 }, inner: { kind: 'pick-event', eventName: 'DOOR-1' } }),
      pick('c', { kind: 'pick-event', eventName: 'gone' }),
    ])
    const head = bus.history.head
    library.apply({ kind: 'rename', id: 0, to: 'Door open' })
    expect(picks(engine)).toEqual(['Door open', 'DOOR-1', 'gone'])
    library.apply({ kind: 'join', ids: [1], into: 0 })
    expect(picks(engine)).toEqual(['Door open', 'Door open', 'gone'])
    library.history.undo()
    expect(picks(engine)).toEqual(['Door open', 'DOOR-1', 'gone'])
    library.history.undo()
    expect(bus.history.head).toBe(head)
    expect(picks(engine)).toEqual(['door-0', 'DOOR-1', 'gone'])
  })
})

describe('Eye movements library data', () => {
  it('renames, recolours, joins, makes its own and reorders, one step each', () => {
    const { library, engine } = eyeMovements()
    expect(library.apply({ kind: 'rename', id: 2, to: 'Blinks' })).toEqual({ ok: true, undoLabel: 'Rename' })
    expect(library.apply({ kind: 'colour', id: 1, color: '#abcdef' })).toEqual({ ok: true, undoLabel: 'Colour' })
    expect(library.apply({ kind: 'join', ids: [2], into: 1 })).toEqual({ ok: true, undoLabel: 'Join' })
    expect(rows(library)).toEqual(['Fixation[0]', 'Saccade[1,2]'])
    expect(library.partValue(2)).toBe('1')
    expect(library.apply({ kind: 'own', part: 2 })).toEqual({ ok: true, undoLabel: 'Own type' })
    expect(rows(library)).toEqual(['Fixation[0]', 'Saccade[1]', 'Blink[2]'])
    expect(library.apply({ kind: 'reorder', ids: [2, 1, 0] })).toEqual({ ok: true, undoLabel: 'Change order' })
    // Plots read the types in the library's order.
    expect(getAllCategories(engine).map(c => c.id)).toEqual([2, 1, 0])
    for (let i = 0; i < 5; i++) library.history.undo()
    expect(rows(library)).toEqual(['Fixation[0]', 'Saccade[1]', 'Blink[2]'])
    expect(getAllCategories(engine).map(c => c.color)).toEqual(['#000000', '#111111', '#222222'])
  })

  it('keeps Fixation: no rename, no join either way, no other type takes its name', () => {
    const { library, bus } = eyeMovements()
    const head = bus.history.head
    const reason = 'Fixation is the reserved baseline type.'
    const fixation = library.items()[0]
    expect(library.lockedReason(fixation)).toBe(reason)
    expect(library.lockedReason(library.items()[1])).toBeNull()
    expect(library.apply({ kind: 'rename', id: 0, to: 'Gaze' })).toEqual({ ok: false, reason })
    expect(library.apply({ kind: 'join', ids: [0], into: 1 })).toEqual({ ok: false, reason })
    expect(library.apply({ kind: 'join', ids: [1], into: 0 })).toEqual({ ok: false, reason })
    expect(library.apply({ kind: 'rename', id: 1, to: 'Fixation' })).toEqual({ ok: false, reason })
    expect(library.apply({ kind: 'rename-names', find: 'Saccade', to: 'Fixation' })).toEqual({ ok: false, reason })
    expect(bus.history.head).toBe(head)
    // A pattern passes Fixation by; its colour can still change.
    expect(library.apply({ kind: 'rename-names', find: '*', to: 'Eye *' }).ok).toBe(true)
    expect(rows(library)).toEqual(['Fixation[0]', 'Eye Saccade[1]', 'Eye Blink[2]'])
    expect(library.apply({ kind: 'colour', id: 0, color: '#abcdef' }).ok).toBe(true)
  })

  it('saves a selection of types by row, every row of a joined type', () => {
    const { library, engine } = eyeMovements()
    library.apply({ kind: 'join', ids: [2], into: 1 })
    expect(library.selections()).toEqual([{ id: 1, name: 'Moves', rows: [1], absent: [] }])
    expect(library.apply({ kind: 'selection', edit: { kind: 'members', id: 1, rows: [0, 1], absent: [] }, undoLabel: 'Change members' }).ok).toBe(true)
    expect(engine.metadata?.categoriesSelections).toEqual([{ id: 1, name: 'Moves', members: [0, 1, 2] }])
  })
  it('metrics that pick a type follow its rename and its join in the same step', () => {
    const { library, engine } = eyeMovements()
    engine.setMetricInstances([pick('a', { kind: 'pick-category', categoryName: 'Blink' }), pick('b', { kind: 'pick-category', categoryName: 'Fixation' })])
    library.apply({ kind: 'rename', id: 2, to: 'Blinks' })
    expect(picks(engine)).toEqual(['Blinks', 'Fixation'])
    library.apply({ kind: 'join', ids: [2], into: 1 })
    expect(picks(engine)).toEqual(['Saccade', 'Fixation'])
    library.history.undo()
    library.history.undo()
    expect(picks(engine)).toEqual(['Blink', 'Fixation'])
  })
})
