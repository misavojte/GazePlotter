import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { EventLibraryData } from '$lib/data/library/partLibraryData'
import { ParticipantLibraryData } from '$lib/data/library/participantLibraryData'
import { makeTestEngine } from './helpers/testEngine'
import { UNDO_LINE } from '$lib/data/library/words'
import { LibraryUi, type Notices } from '$lib/prepare/kit/libraryUi.svelte'
import { SavedSelections } from '$lib/prepare/kit/savedSelections.svelte'
import { JoinTask, RenameNamesTask } from '$lib/prepare/kit/tasks.svelte'
import { editSelections } from '$lib/data/library/selectionEdit'
import { TaskGuard } from '$lib/prepare/kit/taskGuard'
import type { KitSelection } from '$lib/prepare/kit/libraryData'
import { pickToggle, pickView } from '$lib/shared/components/steps/pick'
import { createFixture } from './helpers/aoiLibraryFixture'
import { AoiLibraryUi } from '../src/lib/prepare/aoi-library/ui.svelte'
import { makeDataType } from './helpers/dataTypeFixtures'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'

// The library kit (slices 3a and 3b, PLAN.md): the list holds no
// selection (a click opens a page where the list was, nothing else);
// picking several happens only inside a task; saved selections are made
// and changed by tasks and deleted at once; each commit is one named undo
// step. A stepped task's Check ends with the undo line, and Esc on a task
// holding picked or typed work focuses its Cancel.

// ── Participants: four, each on its own stimulus, so any of them can join ──

function participants(n = 4) {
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
  const row = (name: string) => {
    const id = ui.rowOf(name)
    if (id === null) throw new Error(`no row for ${name}`)
    return id
  }
  return { ui, data, row }
}

describe('the list holds no selection', () => {
  it('a click on a row opens its page and ends a selection page or a task', () => {
    const { ui } = participants()
    const [a, b] = ui.items
    ui.selections.create('Fast', [a.id])
    expect(ui.selections.openId).not.toBeNull()
    ui.start(new JoinTask([], null, true))
    ui.open(b.id)
    expect(ui.shownId).toBe(b.id)
    expect(ui.pageOpen).toBe(true)
    expect(ui.task).toBeNull()
    expect(ui.selections.openId).toBeNull()
  })

  it('the page stands where the list was; back, or Esc, returns to the list and the data stays on the item', () => {
    const { ui } = participants()
    const [, b] = ui.items
    ui.open(b.id)
    expect(ui.escape()).toBe(true)
    expect(ui.pageOpen).toBe(false)
    expect(ui.shownId).toBe(b.id)
    expect(ui.escape()).toBe(false)
    ui.open(b.id)
    ui.closePage()
    expect(ui.pageOpen).toBe(false)
  })

  it('a row tapped in a task shows its data; the page underneath stays, and the peek ends with the task', () => {
    const { ui } = participants()
    const [a, , c] = ui.items
    ui.open(a.id)
    ui.start(new JoinTask([a.id], null, false))
    ui.peek = c.id
    expect(ui.dataItem?.id).toBe(c.id)
    expect(ui.shown?.id).toBe(a.id)
    ui.leaveTask()
    expect(ui.dataItem?.id).toBe(a.id)
  })

  it('AOIs: a click on a row, or on its outline, opens that AOI page only', () => {
    const { ui, row } = aois()
    ui.open(row('Logo'))
    expect(ui.openAoi?.name).toBe('Logo')
    expect(ui.picked).toBe(row('Logo'))
    // Nothing was picked: there is no list selection to read.
    expect('selection' in ui).toBe(false)
  })
})

describe('the pick-several step', () => {
  const items = Array.from({ length: 14 }, (_, i) => ({ key: i, name: i % 2 === 0 ? `Anna ${i}` : `Ben ${i}` }))

  it('shows Find above 12 items, and counts what is picked', () => {
    expect(pickView(items.slice(0, 12), [], '').findable).toBe(false)
    const view = pickView(items, [0, 3], '')
    expect(view.findable).toBe(true)
    expect(view.countLine).toBe('2 of 14 picked')
    expect(view.all).toEqual({ checked: false, mixed: true, disabled: false })
  })

  it('All ticks and unticks only the items Find shows, keeping the items order', () => {
    const view = pickView(items, [1], 'anna')
    expect(view.shown.map(i => i.key)).toEqual([0, 2, 4, 6, 8, 10, 12])
    const all = pickToggle(
      items,
      [1],
      view.shown.map(i => i.key),
      true
    )
    expect(all).toEqual([0, 1, 2, 4, 6, 8, 10, 12])
    expect(pickView(items, all, 'anna').all).toEqual({ checked: true, mixed: false, disabled: false })
    expect(
      pickToggle(
        items,
        all,
        view.shown.map(i => i.key),
        false
      )
    ).toEqual([1])
    expect(pickView(items, [], 'nobody').all.disabled).toBe(true)
  })
})

describe('saved selections are tasks, one named undo step each', () => {
  it('Participants: New selection, Change members, rename and Delete', () => {
    const { ui } = participants()
    const [a, b, c] = ui.items
    expect(ui.selections.create('Fast', [a.id, b.id])).toBe(true)
    expect(ui.history.undoLabel).toBe('Undo new selection')
    const made = ui.selections.open
    expect(made?.name).toBe('Fast')
    expect(made?.rows).toEqual([a.id, b.id])
    if (!made) return
    expect(ui.selections.setMembers(made.id, [c.id], [])).toBe(true)
    expect(ui.history.undoLabel).toBe('Undo change members')
    expect(ui.selections.find(made.id)?.rows).toEqual([c.id])
    expect(ui.selections.rename(made.id, 'Quick')).toBe('done')
    expect(ui.history.undoLabel).toBe('Undo rename selection')
    expect(ui.selections.remove(made.id)).toBe(true)
    expect(ui.history.undoLabel).toBe('Undo delete Quick')
    expect(ui.selections.openId).toBeNull()
    ui.history.undo()
    expect(ui.selections.find(made.id)?.name).toBe('Quick')
  })

  it('AOIs: the selections hold the rows of the AOIs they name', () => {
    const { ui, data, row } = aois()
    const names = (rows: readonly number[] = []) => rows.map(id => ui.item(id)?.name).sort()
    expect(ui.selections.create('Shelf', [row('Logo'), row('Product A')])).toBe(true)
    expect(data.history.undoLabel()).toBe('Undo new selection')
    const made = data.selections().at(-1)
    expect(made?.name).toBe('Shelf')
    expect(names(made?.rows)).toEqual(['Logo', 'Product A'])
    expect(ui.selections.setMembers(3, [row('Logo'), row('Product B')], [])).toBe(true)
    expect(data.history.undoLabel()).toBe('Undo change members')
    expect(names(data.selections().find(g => g.id === 3)?.rows)).toEqual(['Logo', 'Product B'])
  })

  it('a name another selection has is refused; a new one never takes an id a plot points at', () => {
    let saved: readonly KitSelection[] = [{ id: 1, name: 'Fast', rows: [1], absent: [] }]
    const selections = new SavedSelections({
      selections: () => saved,
      save: edit => {
        const after = editSelections(saved.map(s => ({ id: s.id, name: s.name, members: s.rows })), edit, rows => [...rows], () => null)
        if (after.ok) saved = after.list.map(s => ({ id: s.id, name: s.name, rows: s.members, absent: [] }))
        return after.ok
      },
      reservedIds: () => [7],
      guard: new TaskGuard(() => {}),
    })
    expect(selections.create(' fast ', [2])).toBe(false)
    expect(selections.suggestedName()).toBe('Selection 2')
    expect(selections.create('Slow', [2])).toBe(true)
    expect(saved.at(-1)?.id).toBe(8)
    expect(selections.rename(8, 'FAST')).toBe('keep')
  })
})

describe('Join of several is one undo step', () => {
  it('Participants: three join a fourth, and one Undo takes them all back', () => {
    const { ui } = participants()
    const [a, b, c, d] = ui.items
    expect(ui.run({ kind: 'join', ids: [b.id, c.id, d.id], into: a.id })).toEqual({ ok: true, undoLabel: 'Join' })
    expect(ui.items).toHaveLength(1)
    expect(ui.items[0].parts.map(p => p.id)).toEqual([a.id, b.id, c.id, d.id])
    expect(ui.shownId).toBe(a.id)
    expect(ui.history.undoLabel).toBe('Undo join')
    ui.history.undo()
    expect(ui.items.map(i => i.id)).toEqual([a.id, b.id, c.id, d.id])
  })

  it('AOIs: several join one AOI as one step named Join', () => {
    const { ui, data, row } = aois()
    const before = data.items().length
    const outcome = ui.run({ kind: 'join', ids: [row('Product A'), row('Product B')], into: row('Logo') })
    expect(outcome.ok).toBe(true)
    expect(data.items().length).toBe(before - 2)
    expect(data.history.undoLabel()).toBe('Undo join')
    ui.history.undo()
    expect(data.items().length).toBe(before)
    expect(data.history.undoHead()).toBe(null)
  })

  it('joining nothing but the target is refused', () => {
    const { ui, warnings } = participants()
    const [a] = ui.items
    expect(ui.run({ kind: 'join', ids: [a.id], into: a.id }).ok).toBe(false)
    expect(warnings).toHaveLength(1)
  })
})

// ── Events: three imported channels, two of which make an interval ─────────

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
  })
  const grid = createMockGridStore([])
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid, toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const ui = new LibraryUi(new EventLibraryData(engine, bus, () => grid.items), { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null })
  const create = () => ui.run({ kind: 'create-intervals', drafts: [{ name: 'door', startName: 'door-0', endName: 'door-1' }] })
  const idOf = (name: string) => ui.items.find(i => i.name === name)?.id ?? null
  return { ui, create, idOf }
}

// ── Find: its text goes with its field ──────────────────────────────────────

describe('Find on the list', () => {
  it('a join that leaves the list too short for Find takes its text away; a long list keeps it', () => {
    const { ui } = participants(14)
    expect(ui.findShown).toBe(true)
    ui.find = 'P1'
    const [a, b, c] = ui.items
    expect(ui.run({ kind: 'join', ids: [b.id], into: a.id }).ok).toBe(true)
    expect(ui.findShown).toBe(true)
    expect(ui.find).toBe('P1')
    expect(ui.run({ kind: 'join', ids: [c.id], into: a.id }).ok).toBe(true)
    expect(ui.findShown).toBe(false)
    expect(ui.find).toBe('')
    ui.history.undo()
    expect(ui.findShown).toBe(true)
    expect(ui.find).toBe('')
  })

  it('a Redo that leaves the list too short takes the text away too', () => {
    const { ui } = participants(13)
    const [a, b] = ui.items
    expect(ui.run({ kind: 'join', ids: [b.id], into: a.id }).ok).toBe(true)
    ui.history.undo()
    ui.find = 'P'
    ui.history.redo()
    expect(ui.findShown).toBe(false)
    expect(ui.find).toBe('')
  })
})

// ── Delete on an interval channel: the whole item, by its name ─────────────

function intervalItems() {
  const engine = makeTestEngine([[[[0, 100, 0]]]], {
    eventData: [
      [
        ['a-0', 'a-0', '#111111'],
        ['a-1', 'a-1', '#222222'],
        ['b-0', 'b-0', '#333333'],
        ['b-1', 'b-1', '#444444'],
        ['video', 'video', '#555555'],
      ],
    ],
    events: [[[[10, 0]], [[20, 0]], [[30, 0]], [[40, 0]], [[5, 30]]]],
  })
  const grid = createMockGridStore([])
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid, toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const said: string[] = []
  const ui = new LibraryUi(new EventLibraryData(engine, bus, () => grid.items), {
    addWarning: () => 0,
    addSuccess: (text: string) => {
      said.push(text)
      return 0
    },
    remove: () => {},
    lift: null,
  })
  const idOf = (name: string) => {
    const id = ui.items.find(i => i.name === name)?.id
    if (id === undefined) throw new Error(`no channel ${name}`)
    return id
  }
  const has = (name: string) => ui.items.some(i => i.name === name)
  ui.run({
    kind: 'create-intervals',
    drafts: [
      { name: 'A', startName: 'a-0', endName: 'a-1' },
      { name: 'B', startName: 'b-0', endName: 'b-1' },
    ],
  })
  return { ui, said, idOf, has }
}

describe('Delete on an interval channel', () => {
  it('a renamed join of two intervals goes whole, named as the list shows it', () => {
    const { ui, said, idOf, has } = intervalItems()
    const a = idOf('A')
    expect(ui.run({ kind: 'join', ids: [idOf('B')], into: a }).ok).toBe(true)
    expect(ui.rename(a, 'Task', 'enter')).toBe('done')
    expect(ui.data.isInterval(a)).toBe(true)
    expect(ui.run({ kind: 'delete-interval', id: a, name: 'Task' })).toEqual({ ok: true, undoLabel: 'Delete Task' })
    expect(has('Task')).toBe(false)
    expect(ui.items.map(i => i.name)).toEqual(['a-0', 'a-1', 'b-0', 'b-1', 'video'])
    expect(said).toEqual(['Task deleted.'])
    ui.history.undo()
    expect(has('Task')).toBe(true)
    expect(ui.item(a)?.parts).toHaveLength(2)
  })

  it('an item that holds an imported channel is no interval channel, and is refused', () => {
    const { ui, idOf } = intervalItems()
    const video = idOf('video')
    expect(ui.run({ kind: 'join', ids: [idOf('B')], into: video }).ok).toBe(true)
    expect(ui.data.isInterval(video)).toBe(false)
    expect(ui.data.isImported(video)).toBe(true)
    expect(ui.data.apply({ kind: 'delete-interval', id: video, name: 'video' }).ok).toBe(false)
    expect(ui.data.isInterval(idOf('A'))).toBe(true)
  })
})

describe('a page whose item is gone goes back to the list', () => {
  it('nothing opened shows the list, never the first item', () => {
    const { ui } = participants()
    expect(ui.shownId).toBeNull()
    expect(ui.shown).toBeNull()
  })

  it('a deleted item: its page closes, and the Undo that brings it back does not reopen it', () => {
    const { ui, create, idOf } = events()
    create()
    const door = idOf('door')
    if (door === null) throw new Error('no interval made')
    ui.open(door)
    ui.run({ kind: 'delete-interval', id: door, name: 'door' })
    expect(idOf('door')).toBeNull()
    expect(ui.pageOpen).toBe(false)
    expect(ui.shownId).toBeNull()
    ui.history.undo()
    expect(idOf('door')).toBe(door)
    expect(ui.pageOpen).toBe(false)
    expect(ui.shownId).toBeNull()
  })

  it('the undo of a create closes its page; Redo lands on it in the list without opening it', () => {
    const { ui, create, idOf } = events()
    create()
    const door = idOf('door')
    if (door === null) throw new Error('no interval made')
    expect(ui.shownId).toBe(door)
    ui.open(door)
    ui.history.undo()
    expect(idOf('door')).toBeNull()
    expect(ui.pageOpen).toBe(false)
    expect(ui.shownId).toBeNull()
    ui.history.redo()
    expect(ui.shownId).toBe(door)
    expect(ui.pageOpen).toBe(false)
  })

  it('a joined item stays open on the result; Make it its own opens the new item; Undo follows the row back', () => {
    const { ui } = participants()
    const [a, b] = ui.items
    ui.open(b.id)
    expect(ui.run({ kind: 'join', ids: [b.id], into: a.id }).ok).toBe(true)
    expect(ui.pageOpen).toBe(true)
    expect(ui.shownId).toBe(a.id)
    ui.history.undo()
    expect(ui.pageOpen).toBe(true)
    expect(ui.shownId).toBe(a.id)
    ui.history.redo()
    expect(ui.run({ kind: 'own', part: b.id }).ok).toBe(true)
    expect(ui.pageOpen).toBe(true)
    expect(ui.shownId).toBe(b.id)
    // Undo gives the row back to the item it was joined into: the page follows it there.
    ui.history.undo()
    expect(ui.pageOpen).toBe(true)
    expect(ui.shownId).toBe(a.id)
  })
})

describe('Esc on a task', () => {
  it('focuses Cancel while the task holds picked work, else leaves it', () => {
    const { ui } = participants()
    let holds = true
    let focused = 0
    ui.start(new JoinTask([], null, true))
    const detach = ui.guard.attach(
      () => (holds ? 'picks' : null),
      () => focused++
    )
    expect(ui.escape()).toBe(true)
    expect(focused).toBe(1)
    expect(ui.task).not.toBeNull()
    holds = false
    expect(ui.escape()).toBe(true)
    expect(ui.task).toBeNull()
    detach()
    expect(ui.escape()).toBe(false)
  })

  it('a selection task climbs the same way, then its page', () => {
    const { ui } = participants()
    ui.selections.create('Fast', [ui.items[0].id])
    ui.selections.startMembers(ui.selections.openId ?? -1)
    expect(ui.escape()).toBe(true)
    expect(ui.selections.task).toBeNull()
    expect(ui.escape()).toBe(true)
    expect(ui.selections.openId).toBeNull()
    expect(ui.escape()).toBe(false)
  })
})

describe('a selection deletes at once', () => {
  it('one undo step named for it; plots that showed it are counted in the head menu', () => {
    const engine = new DataEngine()
    engine.loadDataset(makeDataType([[[[0, 100, 0, 0]], [[0, 100, 0, 0]]]]))
    const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
    const plots = [1, 1, 2]
    const ui = new LibraryUi(new ParticipantLibraryData(engine, bus), { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null }, () => plots)
    ui.selections.create('Fast', [ui.items[0].id])
    const id = ui.selections.openId ?? -1
    expect(ui.selections.plotsUsing(1)).toBe(2)
    expect(ui.selections.plotsUsing(2)).toBe(1)
    expect(ui.selections.remove(id)).toBe(true)
    expect(ui.history.undoLabel).toBe('Undo delete Fast')
    ui.history.undo()
    expect(ui.selections.list.map(s => s.name)).toEqual(['Fast'])
  })
})

describe('AOI rows count people out of the whole dataset', () => {
  it('the roster is every participant, whatever the scope', () => {
    const { ui } = aois()
    expect(ui.numbers.roster).toBe(30)
    expect(ui.numbersAll.roster).toBe(30)
    for (const n of ui.numbers.aois.values()) expect(n.participants).toBeLessThanOrEqual(30)
  })
})

describe('every Check ends with the undo line', () => {
  const read = (path: string) => readFileSync(resolve(process.cwd(), 'src/lib/prepare', path), 'utf8')

  it('the undo line says the change can be undone', () => {
    expect(UNDO_LINE).toBe('You can undo this afterwards.')
  })

  it('every library task is a task screen', () => {
    for (const path of ['kit/NamedTask.svelte', 'kit/SelectionTask.svelte', 'EventIntervalsTask.svelte', 'AddTableTask.svelte', 'aoi-library/TaskPanel.svelte']) {
      expect(read(path), path).toContain('<TaskScreen')
    }
  })
})

describe('Rename several reads every name on the right', () => {
  it('splits each caught name into its gaps, names joins, dropped gaps and the names not caught', () => {
    const { ui } = participants()
    const names = ['Map_2020 final.png', 'Map_2020 final (2).png', 'Map_2021 final.png', 'Other']
    ui.items.forEach((item, i) => ui.rename(item.id, names[i], 'enter'))
    const task = new RenameNamesTask()
    ui.start(task)
    task.pattern = 'Map_# final*'
    expect(ui.renaming?.rows.map(r => r.read.caught)).toEqual([
      ['2020', '.png'],
      ['2020', ' (2).png'],
      ['2021', '.png'],
    ])
    expect(ui.renaming?.rows.every(r => r.becomes === null)).toBe(true)
    expect(ui.renaming?.uncaught.map(i => i.name)).toEqual(['Other'])
    task.patternTo = 'Map $1'
    expect(ui.renaming?.rows.map(r => [r.becomes, r.joins])).toEqual([
      ['Map 2020', null],
      ['Map 2020', 'Map 2020'],
      ['Map 2021', null],
    ])
    expect(ui.renaming?.unused).toEqual([2])
    expect([ui.renaming?.renamed, ui.renaming?.joins]).toEqual([2, 1])
    task.patternTo = 'Map $3'
    expect(ui.renaming?.problem).toBe('Change to uses $3, but Names like has 2 gaps.')
    expect(ui.renaming?.rows.every(r => r.becomes === null)).toBe(true)
  })
})
