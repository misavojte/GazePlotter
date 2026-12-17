import { describe, expect, it, vi } from 'vitest'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAllParticipants, getNumberOfFixations, getStimuli, participantItemOf, stimulusItemOf, stimulusMedium } from '$lib/data/engine'
import { mediaPatch } from './helpers/media'
import { query } from '$lib/metrics'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { EventLibraryData, EyeMovementLibraryData } from '$lib/data/library/partLibraryData'
import { overlapWords } from '$lib/data/library/axisLibraryData'
import { ParticipantLibraryData } from '$lib/data/library/participantLibraryData'
import { StimulusLibraryData } from '$lib/data/library/stimulusLibraryData'
import { planNamed, type NamedCommand } from '$lib/data/library/namedItems'
import { LIBRARIES, type LibraryKey } from '$lib/data/libraries'
import { colourPatch } from '$lib/data/parts/library'
import type { PartPatch, PartTable } from '$lib/data/parts/table'
import { makeTestEngine, testInstance } from './helpers/testEngine'
import { liveView } from './helpers/dataTypeFixtures'
import { createMockGridStore, createScarfGridItem } from './helpers/workspaceCommandFixtures'
import { stimulusParticipantSubtitle } from '$lib/plots/shared/subtitles'
import { LibraryUi } from '$lib/prepare/kit/libraryUi.svelte'
import { wholeRecording } from '../src/lib/data/engine/timeRange'

// The four named libraries on the part table (10c): every shared command
// is one library.put, its preview is its result, and Undo restores the
// table exactly. Participants, stimuli and eye-movement types keep lead ids
// (an item's id is its lowest row); joins of the axes are gathered at read
// time, never folded into the evidence.
//
// Three stimuli and three participants: P0 recorded S0, P1 recorded S1, P2
// recorded S0 and S2. So P0 and P1 can join (and S1 and S2), P0 and P2
// cannot (both on S0), nor S0 and S2 (P2 on both).

const SEGMENTS = [
  [[[0, 100, 0, 1], [100, 150, 1]], [], [[0, 50, 0], [50, 60, 2]]],
  [[], [[200, 300, 0], [300, 320, 0], [320, 400, 1]], []],
  [[], [], [[10, 20, 0]]],
]

function setup() {
  const engine = makeTestEngine(SEGMENTS, {
    participants: [['P0'], ['P1'], ['P2']],
    stimuli: [['S0'], ['S1'], ['S2']],
    categories: [
      ['Fixation', 'Fixation', '#000000'],
      ['Saccade', 'Saccade', '#111111'],
      ['Blink', 'Blink', '#222222'],
    ],
    eventData: [
      [['door-0', 'door-0', '#aa0000'], ['beep', 'beep', '#00aa00']],
      [['door-0', 'door-0', '#aa0000'], ['door-1', 'door-1', '#0000aa']],
    ],
    events: [[[[5, 0]], [[7, 0]], []], [[], [[210, 0]], [[250, 0]]], []],
  })
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const libraries = {
    participants: new ParticipantLibraryData(engine, bus),
    stimuli: new StimulusLibraryData(engine, bus),
    categories: new EyeMovementLibraryData(engine, bus),
    channels: new EventLibraryData(engine, bus),
  }
  return { engine, bus, libraries }
}

const tableOf = (engine: DataEngine, key: LibraryKey): PartTable => {
  const table = engine.metadata?.[key]
  if (!table) throw new Error('no dataset')
  return table
}

/** One command per shared kind, written against the library as it is. */
function commandsFor(key: LibraryKey, table: PartTable): Exclude<NamedCommand, { kind: 'selection' }>[] {
  const ids = Array.from(table.order)
  // Fixation (item 0) never joins: the eye-movement commands use the other two types.
  const [a, b] = key === 'categories' ? ids.slice(1) : key === 'participants' ? [0, 1] : key === 'stimuli' ? [1, 2] : ids
  return [
    { kind: 'rename', id: b, to: 'Renamed' },
    { kind: 'join', ids: [b], into: a },
    { kind: 'reorder', ids: [...ids].reverse() },
    { kind: 'rename-names', find: '*', to: '* x' },
  ]
}

/** The pair a library's join command joins: [into, joined]. */
function joinPairOf(key: LibraryKey, table: PartTable): [number, number] {
  for (const c of commandsFor(key, table)) if (c.kind === 'join' && typeof c.into === 'number') return [c.into, c.ids[0]]
  throw new Error('no join')
}

/** The patch a command makes, planned straight on the table: what its preview says. */
function patchOf(key: LibraryKey, table: PartTable, command: Exclude<NamedCommand, { kind: 'selection' }>): PartPatch {
  const locked = (id: number) => (key === 'categories' && table.partsOf(id).includes(0) ? 'locked' : null)
  const plan = planNamed(command, table, LIBRARIES[key].ids, locked, 'item')
  if (!plan.ok) throw new Error(plan.reason)
  return plan.patch
}

const KEYS: LibraryKey[] = ['participants', 'stimuli', 'categories', 'channels']

describe('every shared command on every named library', () => {
  for (const key of KEYS) {
    it(`${key}: preview equals result, Undo restores exactly, Redo makes it again`, () => {
      const { engine, libraries } = setup()
      const library = libraries[key]
      for (const command of commandsFor(key, tableOf(engine, key))) {
        const before = tableOf(engine, key)
        const expected = liveView(before.apply(patchOf(key, before, command)))
        const preview = library.preview(command)
        expect(preview.ok).toBe(true)
        expect(library.apply(command)).toEqual(preview)
        const after = liveView(tableOf(engine, key))
        expect(after).toEqual(expected)
        library.history.undo()
        expect(liveView(tableOf(engine, key))).toEqual(liveView(before))
        library.history.redo()
        expect(liveView(tableOf(engine, key))).toEqual(after)
        library.history.undo()
      }
    })
  }

  it('make it its own after a join, on every library: one step each, undone exactly', () => {
    const { engine, libraries } = setup()
    for (const key of KEYS) {
      const library = libraries[key]
      const [a, b] = joinPairOf(key, tableOf(engine, key))
      const start = liveView(tableOf(engine, key))
      expect(library.apply({ kind: 'join', ids: [b], into: a }).ok).toBe(true)
      const joined = liveView(tableOf(engine, key))
      // The part that joined: the last part of the item that now holds `a`'s first part.
      const table = tableOf(engine, key)
      const part = table.partsOf(table.partItem[table.partsOf(a)[0] ?? 0]).at(-1) ?? -1
      const preview = library.preview({ kind: 'own', part })
      expect(library.apply({ kind: 'own', part })).toEqual(preview)
      expect(liveView(tableOf(engine, key)).items).toHaveLength(start.items.length)
      library.history.undo()
      expect(liveView(tableOf(engine, key))).toEqual(joined)
      library.history.undo()
      expect(liveView(tableOf(engine, key))).toEqual(start)
    }
  })
})

describe('colour', () => {
  it('eye-movement types and channels: preview equals result, Undo restores exactly', () => {
    const { engine, libraries } = setup()
    for (const [key, library] of [['categories', libraries.categories], ['channels', libraries.channels]] as const) {
      const before = tableOf(engine, key)
      const command = { kind: 'colour', id: 1, color: '#123456' } as const
      const expected = liveView(before.apply(colourPatch(before, 1, '#123456')))
      const preview = library.preview(command)
      expect(library.apply(command)).toEqual(preview)
      expect(liveView(tableOf(engine, key))).toEqual(expected)
      library.history.undo()
      expect(liveView(tableOf(engine, key))).toEqual(liveView(before))
    }
  })
})

describe('lead ids', () => {
  it('joining into an item with a higher row moves the item to the lowest row, keeping its name', () => {
    const { engine, libraries } = setup()
    expect(libraries.participants.apply({ kind: 'join', ids: [0], into: 1 }).ok).toBe(true)
    const table = tableOf(engine, 'participants')
    expect(Array.from(table.order)).toEqual([0, 2])
    expect(table.itemName[0]).toBe('P1')
    expect(table.partsOf(0)).toEqual([0, 1])
    // A row any outside record holds still finds its item.
    expect(table.partItem[1]).toBe(0)
  })

  it('making the lowest row its own gives the rest their next lowest row as id', () => {
    const { engine, libraries } = setup()
    libraries.participants.apply({ kind: 'join', ids: [1], into: 0 })
    expect(libraries.participants.landing({ kind: 'own', part: 0 })).toBe(0)
    libraries.participants.apply({ kind: 'own', part: 0 })
    const table = tableOf(engine, 'participants')
    expect(Array.from(table.order, id => [id, table.itemName[id]])).toEqual([
      [1, 'P0'],
      [0, 'P0 2'],
      [2, 'P2'],
    ])
  })

  it('event channels allocate ids: a part made its own lands on a new item', () => {
    const { engine, libraries } = setup()
    libraries.channels.apply({ kind: 'join', ids: [2], into: 0 })
    const table = tableOf(engine, 'channels')
    const part = table.partsOf(0).at(-1) ?? -1
    const landing = libraries.channels.landing({ kind: 'own', part })
    libraries.channels.apply({ kind: 'own', part })
    expect(landing).not.toBeNull()
    expect(tableOf(engine, 'channels').itemName[landing ?? -1]).toBe('door-1')
  })
})

describe('refusals', () => {
  it('keeps Fixation: no rename, no join either way', () => {
    const { libraries } = setup()
    const reason = 'Fixation is the reserved baseline type.'
    expect(libraries.categories.preview({ kind: 'rename', id: 0, to: 'Gaze' })).toEqual({ ok: false, reason })
    expect(libraries.categories.preview({ kind: 'join', ids: [0], into: 1 })).toEqual({ ok: false, reason })
    expect(libraries.categories.preview({ kind: 'join', ids: [1], into: 0 })).toEqual({ ok: false, reason })
  })

  it('refuses joining participants or stimuli whose recordings overlap, and changes nothing', () => {
    const { engine, bus, libraries } = setup()
    const head = bus.history.head
    expect(libraries.participants.apply({ kind: 'join', ids: [2], into: 0 })).toEqual({ ok: false, reason: overlapWords('participant', 1) })
    expect(libraries.stimuli.apply({ kind: 'join', ids: [2], into: 0 })).toEqual({ ok: false, reason: overlapWords('stimulus', 1) })
    // Rename or join by name refuses the same join.
    expect(libraries.participants.preview({ kind: 'rename-names', find: 'P2', to: 'P0' })).toEqual({ ok: false, reason: overlapWords('participant', 1) })
    expect(bus.history.head).toBe(head)
    expect(Array.from(tableOf(engine, 'participants').order)).toEqual([0, 1, 2])
  })
})

describe('the data axes gather joined rows at read time', () => {
  const fixationCount = (engine: DataEngine, stimulusId: number, participantId: number) => {
    const result = query(testInstance('fixationCount', { kind: 'pick-any-fixation' }), { engine, stimulusId, participantId, spans: wholeRecording() })
    return result.shape === 'scalar' ? result.value : Number.NaN
  }

  it('a participant join reads both rows as one participant, and Undo takes it apart', () => {
    const { engine, libraries } = setup()
    const evidence = engine.evidence
    libraries.participants.apply({ kind: 'join', ids: [1], into: 0 })
    expect(engine.evidence).toBe(evidence)
    expect(getAllParticipants(engine).map(p => [p.id, p.name])).toEqual([
      [0, 'P0'],
      [2, 'P2'],
    ])
    expect(getNumberOfFixations(engine, 0, 0)).toBe(1)
    expect(getNumberOfFixations(engine, 1, 0)).toBe(2)
    // The joined row addresses its item's cell.
    expect(getNumberOfFixations(engine, 1, 1)).toBe(2)
    expect(fixationCount(engine, 1, 0)).toBe(2)
    libraries.participants.history.undo()
    expect(getNumberOfFixations(engine, 1, 0)).toBe(0)
    expect(getNumberOfFixations(engine, 1, 1)).toBe(2)
  })

  it('a stimulus join reads both stimuli as one, for every participant', () => {
    const { engine, libraries } = setup()
    libraries.stimuli.apply({ kind: 'join', ids: [2], into: 1 })
    expect(getStimuli(engine).map(s => [s.id, s.name])).toEqual([
      [0, 'S0'],
      [1, 'S1'],
    ])
    expect(getNumberOfFixations(engine, 1, 1)).toBe(2)
    expect(getNumberOfFixations(engine, 1, 2)).toBe(1)
    expect(fixationCount(engine, 2, 2)).toBe(1)
  })
})

describe('plots and the library keep rows, read as the item they count for', () => {
  it('a join moves no plot setting; the medium, outlines, labels and the open page follow the row', () => {
    const { engine } = setup()
    const grid = createMockGridStore([createScarfGridItem({ settings: { stimulusId: 2 } })])
    const held = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid, toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
    const stimuli = new StimulusLibraryData(engine, held)
    const participants = new ParticipantLibraryData(engine, held)
    engine.applyMedia(mediaPatch([{ stimulus: 1, name: 's1.png', width: 10, height: 10 }]))
    const ui = new LibraryUi(stimuli, { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null })
    ui.open(2)
    expect(stimulusMedium(engine, 2)).toBeNull()

    expect(stimuli.apply({ kind: 'join', ids: [2], into: 1 })).toMatchObject({ ok: true })
    expect(participants.apply({ kind: 'join', ids: [1], into: 0 })).toMatchObject({ ok: true })
    expect(grid.updateSettings).not.toHaveBeenCalled()
    expect(stimulusItemOf(engine, 2)).toBe(1)
    expect(participantItemOf(engine, 1)).toBe(0)
    expect(stimulusMedium(engine, 2)?.name).toBe('s1.png')
    expect(engine.hits?.slotsOn(2)).toEqual(engine.hits?.slotsOn(1))
    expect(engine.hits?.remap(2)).toBe(engine.hits?.remap(1))
    expect(stimulusParticipantSubtitle({ item: { settings: { stimulusId: 2, participantId: 1 } }, engine })).toEqual([
      { label: 'Active stimulus', value: 'S1' },
      { label: 'Active participant', value: 'P0' },
    ])
    // The page opened on row 2 stays on the item that row joined.
    expect(ui.shownId).toBe(1)
  })
})


describe('Undo and Redo inside Prepare, in the kit', () => {
  function kit() {
    const { engine, bus, libraries } = setup()
    const notices = { addWarning: () => 0, addSuccess: () => 0, remove: () => {}, lift: null }
    const away = vi.fn()
    const stimuli = new LibraryUi(libraries.stimuli, notices, () => [], away)
    const participants = new LibraryUi(libraries.participants, notices, () => [], away)
    return { engine, bus, stimuli, participants, away }
  }

  it("another library's step is walked too, named, and opens that library on its row", () => {
    const { stimuli, participants, away } = kit()
    participants.run({ kind: 'rename', id: 1, to: 'Anna' })
    expect(stimuli.history.undoLabel).toBe('Undo rename')
    stimuli.history.undo()
    expect(away).toHaveBeenCalledWith({ chain: expect.any(Number), label: 'Rename', library: 'participants', focus: 1 })
    expect(stimuli.spoken).toBe('Rename undone.')
  })

  it('its own step lands here, on the row it changed', () => {
    const { stimuli, away } = kit()
    stimuli.run({ kind: 'rename', id: 2, to: 'Shelf' })
    stimuli.picked = null
    stimuli.history.undo()
    expect(away).not.toHaveBeenCalled()
    expect(stimuli.picked).toBe(2)
  })

  it('stops at a workspace step', () => {
    const { bus, stimuli } = kit()
    stimuli.run({ kind: 'rename', id: 2, to: 'Shelf' })
    bus.apply({ type: 'updateSettings', updates: [], source: 'test' }, 'workspace')
    expect(stimuli.history.canUndo).toBe(false)
  })
})
