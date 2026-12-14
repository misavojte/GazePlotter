/**
 * Deleting an imported event channel: one entry of the event store that
 * empties the cells picked, applied like an import (`events.put`). Pins:
 * deleting everywhere takes the channel from the list, deleting on one
 * recording keeps the rest, Undo drops the entry and Redo puts the same one
 * back, it saves and opens again, a later import counts again, and interval
 * channels made from it derive again.
 */
import { describe, expect, it, vi } from 'vitest'
import { EventLibraryData } from '$lib/data/library/partLibraryData'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { NONE } from '$lib/data/parts/table'
import { getCommandLabel } from '$lib/workspace/commands/labels'
import { addOccurrences, makeTestEngine } from './helpers/testEngine'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'
import { saveAndOpen } from './helpers/workspaceFile'

/** Two stimuli (events on the first), two participants: Video-0 and Video-1 mark a video, Click is an instant. */
function study() {
  const engine = makeTestEngine([[[[0, 500, 0]], [[0, 500, 0]]]], {
    eventData: [[
      ['Video-0', 'Video-0', '#111111'],
      ['Video-1', 'Video-1', '#222222'],
      ['Click', 'Click', '#333333'],
    ]],
    events: [[
      [[10, 0, 100, 0], [200, 0]],
      [[20, 0, 150, 0], [210, 0]],
      [[30, 0, 300, 0], [400, 0]],
    ]],
    stimuli: [['S0'], ['S1']],
    participants: [['P0'], ['P1']],
  })
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const library = new EventLibraryData(engine, bus)
  return { engine, bus, library }
}

function meta(engine: DataEngine) {
  const m = engine.metadata
  if (!m) throw new Error('no dataset')
  return m
}

const itemOf = (engine: DataEngine, name: string) => meta(engine).channels.itemNamed(name)
const partOf = (engine: DataEngine, name: string) => meta(engine).channels.partsOf(itemOf(engine, name))[0]

/** A channel item's occurrences per participant item, by name. */
function occurrences(engine: DataEngine, name: string): number[][] {
  const m = meta(engine)
  const item = m.channels.itemNamed(name)
  return Array.from(m.participants.order, p => Array.from(engine.events?.occurrences(0, item, p) ?? []))
}

/** The recordings to pick: participant items by index on the one stimulus. */
const on = (engine: DataEngine, ...participants: number[]) => participants.map(i => ({ stimulus: meta(engine).stimuli.order[0], participant: meta(engine).participants.order[i] }))

const deleteOn = (engine: DataEngine, name: string, ...participants: number[]) => ({ kind: 'delete-imported' as const, id: itemOf(engine, name), name, recordings: on(engine, ...participants) })

describe('deleting an imported channel', () => {
  it('on every recording takes it from the list; Undo brings it back, Redo puts the same entry back', () => {
    const { engine, library } = study()
    const before = engine.eventStore.entries.length
    const click = partOf(engine, 'Click')
    expect(library.importedRecordings(itemOf(engine, 'Click')).map(r => r.occurrences)).toEqual([2, 1])
    const outcome = library.apply(deleteOn(engine, 'Click', 0, 1))
    expect(outcome).toEqual({ ok: true, undoLabel: 'Delete Click' })
    expect(itemOf(engine, 'Click')).toBe(NONE)
    expect(engine.getEventReader().partOccurrenceCount(click)).toBe(0)
    const entry = engine.eventStore.entries.at(-1)
    expect(engine.eventStore.entries.length).toBe(before + 1)
    expect(entry?.occurrences.length).toBe(0)
    expect(entry?.part.length).toBe(2)

    library.history.undo()
    expect(engine.eventStore.entries.length).toBe(before)
    expect(occurrences(engine, 'Click')).toEqual([[30, 0, 300, 0], [400, 0]])

    library.history.redo()
    expect(itemOf(engine, 'Click')).toBe(NONE)
    expect(engine.eventStore.entries.at(-1)).toBe(entry)
  })

  it('on one recording keeps it on the others and in the list', () => {
    const { engine, library } = study()
    expect(library.notice(deleteOn(engine, 'Click', 1))).toBeNull()
    expect(library.notice(deleteOn(engine, 'Click', 0, 1))).toBe('Click deleted.')
    expect(library.apply(deleteOn(engine, 'Click', 1)).ok).toBe(true)
    expect(itemOf(engine, 'Click')).not.toBe(NONE)
    expect(occurrences(engine, 'Click')).toEqual([[30, 0, 300, 0], []])
    expect(library.importedRecordings(itemOf(engine, 'Click')).length).toBe(1)
    library.history.undo()
    expect(occurrences(engine, 'Click')).toEqual([[30, 0, 300, 0], [400, 0]])
  })

  it('refuses a pick that holds no recording the channel is on', () => {
    const { engine, library } = study()
    expect(library.apply({ kind: 'delete-imported', id: itemOf(engine, 'Click'), name: 'Click', recordings: [] }).ok).toBe(false)
  })

  it('is labelled a deletion in the workspace history', () => {
    const { engine, bus, library } = study()
    const spy = vi.spyOn(bus, 'apply')
    library.apply(deleteOn(engine, 'Click', 1))
    const command = spy.mock.calls[0]?.[0]
    expect(command && getCommandLabel(command)).toBe('Events deleted')
  })

  it('a later import of the channel on those recordings counts again', () => {
    const { engine, library } = study()
    const click = partOf(engine, 'Click')
    library.apply(deleteOn(engine, 'Click', 1))
    addOccurrences(engine, 0, click, [[], [500, 0]])
    expect(occurrences(engine, 'Click')).toEqual([[30, 0, 300, 0], [500, 0]])
  })

  it('saves and opens again as it was', async () => {
    const { engine, library } = study()
    library.apply(deleteOn(engine, 'Click', 1))
    library.apply(deleteOn(engine, 'Video-0', 0, 1))
    const data = engine.toDataType()
    if (!data) throw new Error('no data')
    const opened = await saveAndOpen(data)
    const reopened = new DataEngine()
    reopened.loadDataset(opened.data)
    expect(occurrences(reopened, 'Click')).toEqual([[30, 0, 300, 0], []])
    expect(itemOf(reopened, 'Video-0')).toBe(NONE)
    expect(occurrences(reopened, 'Video-1')).toEqual([[20, 0, 150, 0], [210, 0]])
  })
})

describe('an interval channel made from a deleted channel', () => {
  it('derives again: without the recordings deleted, and empty with its recipe kept when the source is gone', () => {
    const { engine, library } = study()
    library.apply({ kind: 'create-intervals', drafts: [{ name: 'Video', startName: 'Video-0', endName: 'Video-1' }] })
    expect(occurrences(engine, 'Video')).toEqual([[10, 10, 100, 50], [200, 10]])

    library.apply(deleteOn(engine, 'Video-1', 0))
    expect(occurrences(engine, 'Video')).toEqual([[], [200, 10]])

    library.apply(deleteOn(engine, 'Video-1', 1))
    const video = partOf(engine, 'Video')
    expect(itemOf(engine, 'Video-1')).toBe(NONE)
    expect(occurrences(engine, 'Video')).toEqual([[], []])
    expect(meta(engine).intervalRecipes.get(video)).toEqual({ start: 'Video-0', end: 'Video-1' })
    expect(library.madeFrom(itemOf(engine, 'Video'), null)?.lines).toEqual(['Video-0 to Video-1, gone'])

    library.history.undo()
    library.history.undo()
    expect(occurrences(engine, 'Video')).toEqual([[10, 10, 100, 50], [200, 10]])
  })
})
