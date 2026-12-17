import { describe, expect, it, vi } from 'vitest'
import type { MenuItem } from '$lib/context-menu'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { ParticipantLibraryData } from '$lib/data/library/participantLibraryData'
import { LibraryUi, type Notices } from '$lib/prepare/kit/libraryUi.svelte'
import { moveBy, moveTo, sortedKeys } from '$lib/prepare/kit/order'
import { createFixture } from './helpers/aoiLibraryFixture'
import { AoiLibraryUi } from '../src/lib/prepare/aoi-library/ui.svelte'
import { makeDataType } from './helpers/dataTypeFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'

// The plot order (slice 3b): drag a row on the list (or Alt+Up and
// Alt+Down), or Sort A to Z and Z to A in Actions. Each is one undo step
// named "Change order"; a sort the list already has is offered off.

function participants() {
  const n = 4
  const engine = new DataEngine()
  const stimuli = Array.from({ length: n }, (_, s) => Array.from({ length: n }, (_, p) => (s === p ? [[0, 100, 0, 0]] : [])))
  engine.loadDataset(makeDataType(stimuli))
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const warnings: string[] = []
  const ui = new LibraryUi(new ParticipantLibraryData(engine, bus), {
    addWarning: (text: string) => {
      warnings.push(text)
      return 0
    },
    addSuccess: () => 0,
    remove: () => {},
    lift: null,
  })
  return { ui, warnings }
}

function aois() {
  const notices: Notices = { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null }
  const data = createFixture()
  const ui = new AoiLibraryUi(data, 0, notices)
  return { ui, data }
}

/** An Actions entry by its label, with its action. */
function action(menu: MenuItem[], label: string) {
  const entry = menu.find(m => 'label' in m && m.label === label)
  if (!entry || !('onAction' in entry)) throw new Error(`no ${label} in Actions`)
  return entry
}

describe('the order, as pure steps', () => {
  const items = [
    { key: 1, name: 'P10' },
    { key: 2, name: 'p2' },
    { key: 3, name: 'Anna' },
    { key: 4, name: 'P2' },
  ]

  it('A to Z reads numbers by value; Z to A is its reverse', () => {
    expect(sortedKeys(items, 'az').map(k => items.find(i => i.key === k)?.name)).toEqual(['Anna', 'p2', 'P2', 'P10'])
    expect(sortedKeys(items, 'za').map(k => items.find(i => i.key === k)?.name)).toEqual(['P10', 'P2', 'p2', 'Anna'])
  })

  it('Alt+arrows move one place, never past either end; a drop lands before its row', () => {
    expect(moveBy([1, 2, 3], 3, -1)).toEqual([1, 3, 2])
    expect(moveBy([1, 2, 3], 1, 1)).toEqual([2, 1, 3])
    expect(moveBy([1, 2, 3], 1, -1)).toEqual([1, 2, 3])
    expect(moveBy([1, 2, 3], 3, 1)).toEqual([1, 2, 3])
    expect(moveTo([1, 2, 3, 4], 4, 0)).toEqual([4, 1, 2, 3])
    expect(moveTo([1, 2, 3, 4], 1, 3)).toEqual([2, 3, 1, 4])
    expect(moveTo([1, 2, 3, 4], 1, 4)).toEqual([2, 3, 4, 1])
    expect(moveTo([1, 2, 3, 4], 2, 2)).toEqual([1, 2, 3, 4])
  })
})

describe('Participants: the order changes on the list', () => {
  it('a dragged row is one undo step, Change order', () => {
    const { ui } = participants()
    const before = ui.items.map(i => i.id)
    ui.reorder(moveTo(before, before[3], 0))
    expect(ui.items.map(i => i.name)).toEqual(['P3', 'P0', 'P1', 'P2'])
    expect(ui.history.undoLabel).toBe('Undo change order')
    ui.history.undo()
    expect(ui.items.map(i => i.id)).toEqual(before)
    expect(ui.history.canUndo).toBe(false)
  })

  it('Sort A to Z and Z to A in Actions; the order the list has is offered off, with why', () => {
    const { ui } = participants()
    const names = () => ui.items.map(i => i.name)
    expect(action(ui.listMenu(), 'Sort A to Z')).toMatchObject({ disabled: true, disabledReason: 'Already A to Z.' })
    action(ui.listMenu(), 'Sort Z to A').onAction?.()
    expect(names()).toEqual(['P3', 'P2', 'P1', 'P0'])
    expect(ui.history.undoLabel).toBe('Undo change order')
    expect(action(ui.listMenu(), 'Sort Z to A')).toMatchObject({ disabled: true, disabledReason: 'Already Z to A.' })
    action(ui.listMenu(), 'Sort A to Z').onAction?.()
    expect(names()).toEqual(['P0', 'P1', 'P2', 'P3'])
    ui.history.undo()
    expect(names()).toEqual(['P3', 'P2', 'P1', 'P0'])
  })

  it('Actions holds Join several and Rename several, which start their tasks', () => {
    const { ui } = participants()
    action(ui.listMenu(), 'Join several…').onAction?.()
    expect(ui.task).toMatchObject({ kind: 'join', ids: [], into: null, pick: true })
    action(ui.listMenu(), 'Rename several…').onAction?.()
    expect(ui.task?.kind).toBe('rename-names')
  })

  it('an order already in place is refused and records nothing', () => {
    const { ui, warnings } = participants()
    expect(ui.run({ kind: 'reorder', ids: ui.items.map(i => i.id) }).ok).toBe(false)
    expect(warnings).toEqual(['Already in this order.'])
    expect(ui.history.canUndo).toBe(false)
  })
})

describe('AOIs: the order changes on the list', () => {
  it('a sort or a drop is one undo step, Change order, and the list stays', () => {
    const { ui, data } = aois()
    const before = data.items().map(a => a.name)
    expect(ui.run({ kind: 'reorder', ids: sortedKeys(ui.pickItems, 'az') }).ok).toBe(true)
    expect(data.history.undoLabel()).toBe('Undo change order')
    expect(ui.screen).toBeNull()
    expect(ui.pageOpen).toBe(false)
    const az = data.items().map(a => a.name)
    expect(az[0]).toBe('Cart button')
    const ids = ui.items.map(a => a.id)
    expect(ui.run({ kind: 'reorder', ids: moveTo(ids, ids[ids.length - 1], 0) }).ok).toBe(true)
    expect(data.items().map(a => a.name)[0]).toBe(az[az.length - 1])
    ui.history.undo()
    expect(data.items().map(a => a.name)).toEqual(az)
    ui.history.undo()
    expect(data.items().map(a => a.name)).toEqual(before)
  })
})
