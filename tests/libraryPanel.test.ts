import { describe, expect, it, vi } from 'vitest'
import { createGazePlotterSession } from '$lib/session'
import { createWorkspaceActions } from '$lib/workspace/actions.svelte'
import { createWorkspaceCamera } from '$lib/workspace/camera'
import type { ParsedData } from '$lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'
import { madeInsideEffect } from './helpers/insideEffect.svelte'
import { exportFiguresModal } from '$lib/modals/definitions'
import { LIBRARY_LABELS } from '$lib/prepare/panelState.svelte'
import { JoinTask, RenameNamesTask } from '$lib/prepare/kit/tasks.svelte'
import { NONE } from '$lib/data/parts/table'
import { StepFlow, StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
import type { Step } from '$lib/shared/components/steps/step'

// The frame: the workspace is the page; Import and Export are dialogs, and each
// data library a page of its own over the workspace.

function setup(options: Parameters<typeof createGazePlotterSession>[0] = {}) {
  const session = createGazePlotterSession(options)
  const actions = createWorkspaceActions(session, createWorkspaceCamera())
  return { session, actions }
}

function loaded(options: Parameters<typeof createGazePlotterSession>[0] = {}) {
  const { session, actions } = setup(options)
  const parsed: ParsedData = {
    version: 4,
    data: makeDataType([[[[0, 100, 0, 0]]], [[[0, 100, 0, 0]]]]),
    reads: [],
    current: { fileNames: ['study.tsv'], fileSizes: [1], parseDate: '' },
  }
  session.ingest.applyParsedData(parsed)
  return { session, actions }
}

const titles = (session: ReturnType<typeof setup>['session']) =>
  session.modalState.stack.map(entry => entry.definition.title)

const libraries = (session: ReturnType<typeof setup>['session']) =>
  session.prepare.stack.map(open => LIBRARY_LABELS[open.library])

describe('library page', () => {
  it('opens one library at a time, the last replacing the one open', () => {
    const { session, actions } = loaded()
    actions.openLibrary('stimuli')
    expect(actions.library).toBe('stimuli')
    actions.openLibrary('aois')
    expect(session.prepare.current).toBe('aois')
    expect(actions.openLayers).toBe(1)
  })

  it('opens on the stimulus a pane link names, and remembers it for the menu', () => {
    const { session } = loaded()
    session.prepare.open('aois', 1)
    expect(session.prepare.stimulus).toBe(1)
    session.prepare.close()
    session.prepare.open('events')
    expect(session.prepare.stimulus).toBe(1)
  })

  it('opens the AOIs library on All stimuli from the Prepare menu', () => {
    const { session, actions } = loaded()
    session.prepare.open('stimuli', 1)
    session.prepare.close()
    actions.openLibrary('aois')
    expect(session.prepare.stimulus).toBe('all')
  })

  it('offers Events only when the data has events', () => {
    const { actions } = loaded()
    expect(actions.libraries).toEqual(['stimuli', 'aois', 'participants', 'eyeMovements'])
  })

  it('a load closes the open library outright', () => {
    const { session } = loaded()
    const { prepare } = session
    prepare.open('participants')
    prepare.close({ force: true })
    expect(prepare.current).toBe(null)
  })

  it('closes the frontmost layer first: a dialog it opened, then the library', () => {
    const { session, actions } = loaded()
    actions.openLibrary('aois')
    expect(libraries(session)).toEqual(['Areas of Interest'])
    void session.modalState.push(exportFiguresModal, {})
    expect(actions.openLayers).toBe(2)
    actions.closeLayer()
    expect(titles(session)).toEqual([])
    expect(libraries(session)).toEqual(['Areas of Interest'])
    expect(actions.library).toBe('aois')
    actions.closeLayer()
    expect(actions.library).toBe(null)
    expect(actions.openLayers).toBe(0)
  })

  it('Attach picture or video opens Stimuli over the AOIs on that stimulus; closing returns', () => {
    const { session } = loaded()
    const { prepare } = session
    prepare.open('aois', 0)
    prepare.push('stimuli', 1)
    expect(libraries(session)).toEqual(['Areas of Interest', 'Stimuli'])
    expect(prepare.front).toMatchObject({ library: 'stimuli', stimulus: 1 })
    expect(prepare.current).toBe('stimuli')
    prepare.close()
    expect(libraries(session)).toEqual(['Areas of Interest'])
    expect(prepare.current).toBe('aois')
    expect(prepare.front).toMatchObject({ library: 'aois', stimulus: 0 })
  })

  it('a library opened from another opens on what was asked for, and Back returns to the other as it was', () => {
    const { session } = loaded()
    const { prepare } = session
    prepare.open('stimuli', 1)
    prepare.uis.stimuli.open(1)
    prepare.uis.aois.pageOpen = true
    prepare.push('aois', 1)
    // The list, not a page left open some time ago.
    expect(prepare.uis.aois.place.key).toBe('list')
    expect(libraries(session)).toEqual(['Stimuli', 'Areas of Interest'])
    prepare.close()
    expect(libraries(session)).toEqual(['Stimuli'])
    expect(prepare.uis.stimuli.place.key).toBe('item:1')
  })

  it('each library is open once: going to one that waits under is going back to it', () => {
    const { session } = loaded()
    const { prepare } = session
    prepare.open('aois', 0)
    const first = prepare.front?.id
    prepare.push('stimuli', 1)
    expect(prepare.uis.stimuli.place.key).toBe('item:1')
    prepare.push('aois', 1)
    expect(libraries(session)).toEqual(['Areas of Interest'])
    expect(prepare.front).toMatchObject({ id: first, stimulus: 1 })
  })

  it('a task that waits in a library keeps its place when the library is opened from another', () => {
    const { session } = loaded()
    const { prepare } = session
    prepare.uis.stimuli.start(new RenameNamesTask())
    prepare.open('aois', 0)
    prepare.push('stimuli', 1)
    expect(prepare.uis.stimuli.task).not.toBe(null)
  })

  it('Esc leaves from the place a library was opened on, and climbs from anywhere else', () => {
    const { session } = loaded()
    const ui = session.prepare.uis.stimuli
    ui.open(1)
    const home = ui.place.key
    expect(ui.escape(home)).toBe(false)
    ui.open(0)
    expect(ui.escape(home)).toBe(true)
    expect(ui.place.key).toBe('list')
    expect(ui.escape(home)).toBe(false)
  })

  it('a load closes every library', () => {
    const { session } = loaded()
    const { prepare } = session
    prepare.open('aois', 0)
    prepare.push('stimuli', 1)
    prepare.close({ force: true })
    expect(prepare.stack).toEqual([])
  })

  it('the history router tells the front layer: a dialog over a library, else the library', () => {
    const { session } = loaded()
    const { prepare } = session
    prepare.open('aois', 0)
    const place = session.workspace.router.place(prepare.front?.id ?? -1, prepare.uis.aois.history)
    expect(session.workspace.router.front).toBe(prepare.uis.aois.history)
    void session.modalState.push(exportFiguresModal, {})
    expect(session.workspace.router.front).toBe(null)
    session.modalState.close()
    expect(session.workspace.router.front).toBe(prepare.uis.aois.history)
    place()
  })

  it('several files dropped open the Attach task in Stimuli, where Cancel attaches nothing', async () => {
    const { session } = loaded()
    session.prepare.open('aois', 0)
    // S0.png goes to a stimulus by its name; other.png names none.
    expect(await session.ingest.loadFiles([new File(['x'], 'S0.png', { type: 'image/png' }), new File(['x'], 'other.png', { type: 'image/png' })])).toBe(true)
    expect(titles(session)).toEqual([])
    expect(libraries(session)).toEqual(['Stimuli'])
    const ui = session.prepare.uis.stimuli
    const task = ui.task
    if (task?.kind !== 'attach') throw new Error('no Attach task')
    expect(task.plan.read.map(r => r.name)).toEqual(['S0.png', 'other.png'])
    expect(task.targets).toEqual([{ stimulus: 0, participant: null }, null])
    ui.cancelTask()
    expect(ui.task).toBe(null)
    expect(session.engine.cells?.mediumOf(0, 0)).toBe(NONE)
  })

  it('cannot open without data', () => {
    const { session, actions } = setup()
    session.ingest.applyEmpty()
    expect(actions.canPrepare).toBe(false)
    actions.openLibrary('aois')
    expect(actions.library).toBe(null)
  })
})

describe('import and export', () => {
  it('Import opens its dialog once data is loaded', () => {
    const { session, actions } = loaded()
    actions.openImport()
    expect(titles(session)).toEqual(['Import'])
  })

  it('Import opens its dialog after a failed load too', () => {
    const { session, actions } = setup()
    session.ingest.applyEmpty()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'groupCollapsed').mockImplementation(() => {})
    session.errorService.report({
      origin: 'ingest',
      severity: 'fatal-load',
      userMessage: 'Could not load dataset',
      cause: new Error('broken file'),
    })
    expect(actions.canExport).toBe(false)
    expect(actions.canPrepare).toBe(false)
    actions.openImport()
    expect(titles(session)).toEqual(['Import'])
  })

  it('Import opens its dialog before any data too; Open files goes straight to the picker', () => {
    const openFiles = vi.fn(async () => [])
    const { session, actions } = setup({ openFiles })
    session.ingest.applyEmpty()
    actions.openImport()
    expect(titles(session)).toEqual(['Import'])
    expect(openFiles).not.toHaveBeenCalled()
    actions.openFiles()
    expect(openFiles).toHaveBeenCalledOnce()
  })

  it('save falls back to the export dialog where the browser can only download', () => {
    const { session, actions } = loaded({ pickSaveTarget: null })
    actions.save()
    expect(titles(session)).toEqual(['Export'])
  })
})

describe('leaving Prepare keeps the task', () => {
  it('a running task, its answers and where its steps stand are there on reopen', () => {
    const { session } = loaded()
    const { prepare } = session
    prepare.open('participants')
    const ui = prepare.uis.participants
    const task = new JoinTask([], null, true)
    ui.start(task)
    task.byName = 'P'
    task.tapped = new Map([[0, true]])
    task.place.open = 'into'
    prepare.close()
    expect(prepare.current).toBe(null)

    prepare.open('participants')
    expect(prepare.uis.participants).toBe(ui)
    expect(ui.task).toBe(task)
    expect(task.byName).toBe('P')
    expect([...task.tapped]).toEqual([[0, true]])
    expect(task.place.open).toBe('into')
  })

  it('a library first opened inside a dialog that closed still follows its scope', () => {
    const { session } = loaded()
    const { prepare } = session
    // The dialog makes the ui in its setup, then closes.
    const ui = madeInsideEffect(() => prepare.uis.aois)
    expect(ui.stimulus).toBe(null)
    ui.follow(1)
    expect(ui.stimulus?.id).toBe(1)
    ui.follow(0)
    expect(ui.stimulus?.id).toBe(0)
  })

  it('a selection task keeps its typed name and picks across a close', () => {
    const { session } = loaded()
    const { prepare } = session
    prepare.open('stimuli')
    const { selections } = prepare.uis.stimuli
    selections.startNew()
    const task = selections.task
    if (task?.kind !== 'new-selection') throw new Error('New selection did not start')
    task.name = 'Faces'
    task.picked = [1]
    prepare.close()
    prepare.open('stimuli')
    expect(prepare.uis.stimuli.selections.task).toBe(task)
    expect(task.name).toBe('Faces')
    expect(task.picked).toEqual([1])
  })

  it("a task's Undo still stops at its start after a reopen", () => {
    const { session } = loaded()
    const { prepare } = session
    prepare.open('participants')
    const ui = prepare.uis.participants
    const first = ui.items[0]
    expect(ui.rename(first.id, 'Anna', 'enter')).toBe('done')
    expect(ui.history.canUndo).toBe(true)
    ui.start(new JoinTask([], null, true))
    expect(ui.history.canUndo).toBe(false)
    prepare.close()
    prepare.open('participants')
    expect(prepare.uis.participants.history.canUndo).toBe(false)
    prepare.uis.participants.cancelTask()
    expect(prepare.uis.participants.history.canUndo).toBe(true)
  })

  it('a load starts every library afresh', () => {
    const { session } = loaded()
    const { prepare } = session
    const before = prepare.uis.participants
    before.start(new JoinTask([], null, true))
    session.ingest.applyEmpty()
    expect(prepare.uis.participants).not.toBe(before)
    expect(prepare.uis.participants.task).toBe(null)
  })

  it('a flow shown again over its place opens the step that was open', () => {
    const steps: Step[] = [
      { id: 'pick', title: 'Pick', answer: '2', missing: null },
      { id: 'into', title: 'Into', answer: null, missing: 'Choose one first.' },
      { id: 'check', title: 'Check', answer: null, missing: null, check: true },
    ]
    const place = new StepPlace()
    const flow = new StepFlow(() => steps, undefined, place)
    expect(flow.open).toBe('pick')
    flow.next()
    expect(flow.current?.id).toBe('into')
    const again = new StepFlow(() => steps, undefined, place)
    expect(again.current?.id).toBe('into')
    expect(again.row(steps[0])).toEqual(flow.row(steps[0]))
  })
})
