/**
 * A table about the participants, from a file or the clipboard, over a
 * loaded study: it opens the Participants library on its Add a table task,
 * the commit is one undo step, and every other file goes its usual way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGazePlotterSession } from '$lib/session'
import { RenameNamesTask } from '$lib/prepare/kit/tasks.svelte'
import { createWorkspaceActions } from '$lib/workspace/actions.svelte'
import { createWorkspaceCamera } from '$lib/workspace/camera'
import { tableOfNames } from './helpers/libraryTables'
import { makeDataType } from './helpers/dataTypeFixtures'
import { stubWorkerGlobals } from './helpers/ingestServiceHarness'
import { valuesOf } from './helpers/variables'

const NAMES = Array.from({ length: 40 }, (_, i) => `P${String(i + 1).padStart(2, '0')}`)
const AGES = ['No,Age', ...NAMES.map((_, i) => `${i + 1},${20 + (i % 9)}`)].join('\n')
const csv = (text: string | Uint8Array<ArrayBuffer>, name = 'ages.csv') => new File([text], name, { type: 'text/csv' })

function loaded(study = true, names = NAMES, apart = false) {
  const session = createGazePlotterSession()
  if (study)
    session.ingest.applyParsedData({
      version: 4,
      // `apart`: each was recorded on a stimulus of their own.
      data: makeDataType(apart ? names.map((_, s) => names.map((_, p) => (s === p ? [[0, 100, 0, 0]] : []))) : [names.map(() => [[0, 100, 0, 0]])], { participants: tableOfNames(names) }),
      reads: [],
      current: { fileNames: ['study.tsv'], fileSizes: [1], parseDate: '' },
    } as never)
  const ui = session.prepare.uis.participants
  return {
    session,
    ui,
    actions: createWorkspaceActions(session, createWorkspaceCamera()),
    warned: vi.spyOn(session.toastState, 'addWarning'),
    informed: vi.spyOn(session.toastState, 'addInfo'),
    asked: vi.spyOn(session.modalState, 'push').mockResolvedValue(null as never),
    task() {
      const { task } = ui
      if (task?.kind !== 'table') throw new Error(`no table task: ${task?.kind ?? 'none'}`)
      return task
    },
    values: () => {
      const { metadata, participantsVariables } = session.engine
      return metadata ? valuesOf(participantsVariables, metadata.participants) : {}
    },
  }
}

let posted: unknown[]
beforeEach(() => void ({ posted } = stubWorkerGlobals()))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a table file over a loaded study', () => {
  it('opens its task though every name is only a number, asks nothing, and is one undo step', async () => {
    const { session, ui, task, asked, values } = loaded()
    expect(await session.ingest.loadFiles([csv(AGES)])).toBe(true)
    expect([session.prepare.current, asked.mock.calls.length, values()]).toEqual(['participants', 0, {}])
    expect(task().plan?.rows.every(row => row.why === 'number')).toBe(true)
    expect(task().plan?.command).toBe(null)
    task().answer({ near: true })
    const said = vi.spyOn(session.toastState, 'addSuccess')
    ui.addTable(task())
    expect(ui.task).toBe(null)
    expect(Object.keys(values().Age)).toHaveLength(40)
    expect(said.mock.calls[0][0]).toBe('1 variable added.')
    session.workspace.undo()
    expect(values()).toEqual({})
    session.workspace.redo()
    expect(values().Age.P10).toBe('20')
  })

  it('joins the recordings of one person and gives them the values in one undo step', async () => {
    const { session, ui, task, values } = loaded(true, ['P01_pre', 'P01_post', 'P02'], true)
    const names = () => ui.items.map(item => item.name)
    await session.ingest.loadFiles([csv('Who,Age\nP01,20\nP02,30')])
    ui.addTable(task())
    expect(task().plan?.waits).toBe(true)
    task().answer({ twice: 'one' })
    const said = vi.spyOn(session.toastState, 'addSuccess')
    ui.addTable(task())
    expect([names(), values()]).toEqual([['P01', 'P02'], { Age: { P01: '20', P02: '30' } }])
    expect(said.mock.calls[0][0]).toBe('1 variable added, 1 joined.')
    session.workspace.undo()
    expect([names(), values()]).toEqual([['P01_pre', 'P01_post', 'P02'], {}])
  })

  it('goes to the task that is open, which keeps the people picked', async () => {
    const { session, task } = loaded()
    await session.ingest.loadFiles([csv('No,Age\nZoe,31\nP02,20')])
    const first = task()
    first.pick('zoe', { to: [4], join: false })
    await session.ingest.loadFiles([csv('Age,No\n32,Zoe\n20,P02')])
    expect(task()).toBe(first)
    expect([first.plan?.names, first.plan?.rows[0].to]).toEqual([1, [4]])
    first.nameBy(0)
    expect(first.answers.picks.size).toBe(0)
  })

  it('leaves another task alone, and says so', async () => {
    const { session, ui, warned } = loaded()
    session.prepare.open('participants')
    const other = new RenameNamesTask()
    ui.start(other)
    other.pattern = 'P#'
    await session.ingest.loadFiles([csv(AGES)])
    expect(ui.task).toBe(other)
    expect(warned.mock.calls.map(([text]) => text)).toEqual(['Finish or cancel this task first.'])
  })

  it('about nobody in the study loads nothing, asks nothing and says where tables go', async () => {
    const { session, ui, asked, warned } = loaded()
    expect(await session.ingest.loadFiles([csv('Who,Age\nAnna,20\nBen,30')])).toBe(true)
    expect([ui.task, asked.mock.calls.length, posted.length]).toEqual([null, 0, 0])
    expect(warned.mock.calls.map(([text]) => text)).toEqual(['No recording format reads ages.csv. A table about participants: Participants, Add a table.'])
    expect(session.engine.metadata?.participants.order).toHaveLength(40)
  })

  it('that is not UTF-8, or has a title over its column names, loads nothing and says where to go', async () => {
    const { session, asked, warned } = loaded()
    expect(await session.ingest.loadFiles([csv(new Uint8Array([...new TextEncoder().encode('Who;V'), 0xec, ...new TextEncoder().encode('k\nP01;20')]))])).toBe(true)
    expect(await session.ingest.loadFiles([csv('People 2026;;\nWho;Group;Age\nP01;A;20')])).toBe(true)
    expect([asked.mock.calls.length, posted.length]).toEqual([0, 0])
    expect(warned.mock.calls.map(([text]) => text)).toEqual([
      'No recording format reads ages.csv. A table about participants: it is not in UTF-8. Save it as CSV UTF-8, or paste its cells in Participants, Add a table.',
      'No recording format reads ages.csv. A table about participants: Participants, Add a table.',
    ])
  })

  it('refused over another one says which file it is about', async () => {
    const { session, task } = loaded()
    await session.ingest.loadFiles([csv(AGES)])
    task().read('ID,Height\nP01,1,5', 'height.csv')
    expect(task().refusal).toBe('height.csv was not read: row 2 has more cells than the header. Decimal commas? Save the table with ; between the cells.')
    expect([task().file, task().table?.rows.length]).toEqual(['ages.csv', 40])
  })

  it('a pick of one person falls with a table that no longer settles how the two differ', async () => {
    const { session, ui, task } = loaded(true, ['P01_a', 'P01_b', 'P02'], true)
    const idOf = (name: string) => ui.items.find(item => item.name === name)?.id ?? -1
    ui.run({ kind: 'variables', edits: [{ kind: 'set', variable: 'G', values: [{ item: idOf('P01_a'), value: 'x' }, { item: idOf('P01_b'), value: 'y' }] }] })
    await session.ingest.loadFiles([csv('Who,G,Age\nP01,x,20')])
    task().pick('p01', { to: [idOf('P01_a'), idOf('P01_b')], join: true })
    expect([task().plan?.waits, task().plan?.rows[0].picked, task().plan?.command?.joins?.length]).toEqual([false, true, 1])
    task().read('Who,Age\nP01,20', 'b.csv')
    expect(task().plan).toMatchObject({ waits: true, command: null, rows: [{ picked: false, to: [], apart: 'G differs: P01_a has x, P01_b has y. Clear one first.' }] })
  })

  it.each([
    ['a gaze export', 'Time,Participant,Stimulus,AOI\n0,P01,S0,A\n10,P01,S0,B'],
    ['a file of events', 'stimulus,participant,eventName,start,duration\nS0,P01,Click,10,0'],
  ])('is not %s', async (_, text) => {
    const { session, ui } = loaded()
    expect(await session.ingest.addTableFile([csv(text)], { any: true })).toBe(false)
    expect([ui.task, session.ingest.fitsStudy(text)]).toEqual([null, false])
  })

  it('leaves a gaze export to its reader, and a file of events to its question', async () => {
    const { session, asked } = loaded()
    void session.ingest.loadFiles([csv('Time,Participant,Stimulus,AOI\n0,P01,S0,A\n10,P01,S0,B')])
    await vi.waitFor(() => expect(posted.length).toBeGreaterThan(0))
    const other = loaded()
    await other.session.ingest.loadFiles([csv('stimulus,participant,eventName,start,duration\nS0,P01,Click,10,0')])
    expect([asked.mock.calls.length, other.asked.mock.calls.length]).toEqual([0, 1])
  })

  it('is one file alone, of text, and needs a study', async () => {
    const { session } = loaded()
    expect(await session.ingest.addTableFile([csv(AGES), csv(AGES, 'b.csv')])).toBe(false)
    expect(await session.ingest.addTableFile([csv(AGES, 'ages.xlsx')])).toBe(false)
    expect(await loaded(false).session.ingest.addTableFile([csv(AGES)], { any: true })).toBe(false)
  })
})

describe('while Participants is open', () => {
  const settled = () => new Promise(resolve => setTimeout(resolve, 20))

  it('any text table goes to the task, which says what is wrong', async () => {
    const { session, task, actions } = loaded()
    session.prepare.open('participants')
    actions.loadFiles([csv('Who\nAnna')])
    await settled()
    expect(task().refusal).toBe('This is not a table yet. Start with a row that names at least two columns, for example: Name, Group. Then one row per participant.')
    actions.loadFiles([csv(new Uint8Array([0x56, 0xec, 0x6b]))])
    await settled()
    expect(task().refusal).toContain('This file is not in UTF-8.')
    actions.loadFiles([csv('Who,Age\nAnna,20')])
    await settled()
    expect([task().refusal, task().table?.rows.length]).toEqual([null, 1])
  })

  it('rows typed without column names stay in the field, and read once they have them', () => {
    const { session, task, ui } = loaded()
    session.prepare.open('participants')
    ui.startTable()
    task().read('p01, a\np02, b', null)
    expect([task().table, task().text]).toEqual([null, 'p01, a\np02, b'])
    expect(task().refusal).toBe('The first row looks like P01, not like names of columns. Add a row above it, for example: Name, Group.')
    task().read('Name, Group\np01, a\np02, b', null)
    expect([task().refusal, task().table?.rows.length, task().text]).toEqual([null, 2, ''])
  })

  it('other files still wait for Prepare to close', async () => {
    const { session, actions, informed } = loaded()
    session.prepare.open('participants')
    actions.loadFiles([new File(['x'], 'photo.png')])
    await settled()
    expect(informed.mock.calls.map(([text]) => text)).toEqual(['Close Prepare to load files.'])
  })
})

describe('a pasted table', () => {
  it('opens the task when it fits the study, else is left alone', () => {
    const { session, ui, actions, task } = loaded()
    expect([actions.pasteText('some words'), actions.pasteText('Who,Age\nAnna,20'), ui.task]).toEqual([false, false, null])
    expect(actions.pasteText(AGES)).toBe(true)
    expect([task().file, session.prepare.current]).toEqual([null, 'participants'])
  })

  it('is left alone where only a few of its numbers are also participants’', () => {
    const { session, ui, actions } = loaded()
    expect([actions.pasteText('Item;Price\nMilk;2\nBread;3'), actions.pasteText('Step,What\n1,open\n2,close')]).toEqual([false, false])
    expect([ui.task, session.prepare.current]).toEqual([null, null])
  })

  it('never takes the place of a task that runs in another library', () => {
    const { session, actions } = loaded()
    session.prepare.open('stimuli')
    session.prepare.uis.stimuli.start(new RenameNamesTask())
    expect([actions.pasteText(AGES), session.prepare.current]).toEqual([false, 'stimuli'])
    session.prepare.uis.stimuli.cancelTask()
    expect([actions.pasteText(AGES), session.prepare.current]).toEqual([true, 'participants'])
  })

  it('goes to Participants when that is open, whatever it holds', () => {
    const { session, actions, task } = loaded()
    session.prepare.open('participants')
    expect(actions.pasteText('one line, of words')).toBe(false)
    expect(actions.pasteText('Who,Age\nP01,1,2')).toBe(true)
    expect([task().refusal, task().text]).toEqual(['Row 2 has more cells than the header. Decimal commas? Save the table with ; between the cells.', 'Who,Age\nP01,1,2'])
  })
})
