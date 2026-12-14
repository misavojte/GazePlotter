/**
 * Event files imported onto a loaded gaze dataset: the "Add events to the
 * loaded data?" question. Add joins them to the dataset as ONE undo step and
 * keeps everything else (AOI renames, selections); Open as a new dataset is
 * today's event-only load; Cancel changes nothing. A selection with gaze data
 * in it, and a lone .json that holds a workspace, are never asked about.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createGazePlotterSession } from '$lib/session'
import { addEventsModal } from '$lib/modals/import/definitions'
import { describeEventFiles } from '$lib/modals/import/add-events/summary'
import type { DataType } from '$lib/data/types'
import { partitionUploadFiles } from '$lib/data/ingest/ingest'
import { makeDataType } from './helpers/dataTypeFixtures'
import { channelsOfRows } from './helpers/libraryTables'
import { AoiTable } from '$lib/data/aois/table'
import { getEventChannels } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { createIngestDeps, stubWorkerGlobals } from './helpers/ingestServiceHarness'
import { maskOf } from '$lib/data/capabilities'

const EVENTS = maskOf(['events'])

const HEADER = 'stimulus,participant,eventName,start,duration'
const csvFile = (name: string, rows: string[]) =>
  new File([[HEADER, ...rows].join('\n')], name, { type: 'text/csv' })

/** Two stimuli, two participants, one AOI 'A' each; optionally a channel
 *  'Click' (displayed "Clicks") already on S0 with one occurrence for P0. */
function gazeDataset(withChannel = false): DataType {
  return makeDataType(
    [
      [[[0, 100, 0, 0]], [[0, 80, 0, 0]]],
      [[[0, 90, 0, 0]], [[0, 70, 0, 0]]],
    ],
    {
      participantsSelections: [{ id: 1, name: 'Group', members: [0] }],
      ...(withChannel ? channelsOfRows([[['Click', 'Clicks', '#123456']], []], [[[[1, 0], []]], []]) : {}),
    }
  )
}

function loadedSession(data: DataType = gazeDataset()) {
  const session = createGazePlotterSession()
  session.ingest.applyParsedData({
    version: 4,
    data,
    reads: [],
    current: { fileNames: ['study.tsv'], fileSizes: [1], parseDate: '' },
  } as never)
  // A user's edits the import must keep: an AOI renamed, a selection made.
  session.workspace.apply({ type: 'aoi.put', put: [{ name: 'Face', color: '#ff0000', countBy: 'given', was: 'A' }], remove: [], source: 'test' })
  const toasts = {
    success: vi.spyOn(session.toastState, 'addSuccess'),
    warning: vi.spyOn(session.toastState, 'addWarning'),
  }
  return { session, toasts }
}

/** The channels on a stimulus (items), as plots list them. */
const channelNames = (engine: DataEngine, s: number) => getEventChannels(engine, s).map(c => c.name)

/** A channel's occurrences on a stimulus, per participant. */
function occurrencesOf(engine: DataEngine, s: number, name: string): number[][] {
  const channel = getEventChannels(engine, s).find(c => c.name === name)
  if (!channel || !engine.events) return []
  return [0, 1].map(p => Array.from(engine.events?.occurrences(s, channel.id, p) ?? []))
}

const answer = (session: ReturnType<typeof createGazePlotterSession>, value: 'add' | 'new' | null) =>
  vi.spyOn(session.modalState, 'push').mockResolvedValue(value as never)

describe('adding events to the loaded data', () => {
  afterEach(() => vi.restoreAllMocks())

  it('adds the channels and keeps AOI renames and selections; undo removes them', async () => {
    const { session, toasts } = loadedSession()
    const open = answer(session, 'add')
    const engine = session.engine

    const loaded = await session.ingest.loadFiles([
      csvFile('events.csv', ['S0,P0,Click,10,0', 'S1,*,Task,0,50']),
    ])

    expect(loaded).toBe(true)
    expect(open).toHaveBeenCalledWith(addEventsModal, {
      summary: 'The event file matches loaded stimuli.',
      canAdd: true,
    })
    const meta = engine.metadata!
    expect(channelNames(engine, 0)).toEqual(['Click'])
    expect(channelNames(engine, 1)).toEqual(['Task'])
    expect(occurrencesOf(engine, 1, 'Task')).toEqual([[0, 50], [0, 50]])
    expect(engine.capable(EVENTS)).toBe(true)
    // Everything else stays: the dataset was not replaced.
    expect(meta.aois.list.map(e => e.name)).toEqual(['Face'])
    expect(meta.participantsSelections).toEqual([{ id: 1, name: 'Group', members: [0] }])
    expect(toasts.success).toHaveBeenCalledWith('2 events added.')
    expect(session.workspaceFile.hasUnsavedWork).toBe(true)

    // ONE undo step takes the events out and leaves the rename.
    expect(session.workspace.undo()).toBe(true)
    expect(channelNames(engine, 0)).toEqual([])
    expect(channelNames(engine, 1)).toEqual([])
    expect(engine.metadata!.channels.order).toHaveLength(0)
    expect(engine.capable(EVENTS)).toBe(false)
    expect(engine.metadata!.aois.list.map(e => e.name)).toEqual(['Face'])

    expect(session.workspace.redo()).toBe(true)
    expect(channelNames(engine, 1)).toEqual(['Task'])
  })

  it('joins a channel with the same name as a part of it and appends new ones after', async () => {
    const { session } = loadedSession(gazeDataset(true))
    answer(session, 'add')

    await session.ingest.loadFiles([
      csvFile('more.csv', ['S0,P0,Clicks,20,0', 'S0,P1,Gaze lost,5,10']),
    ])

    const engine = session.engine
    expect(getEventChannels(engine, 0)).toEqual([
      { id: 0, name: 'Clicks', color: '#123456' },
      { id: 1, name: 'Gaze lost', color: '#888888' },
    ])
    // The imported name is a part of its own, counting for Clicks.
    const channels = engine.metadata!.channels
    expect(channels.partsOf(0).map(p => channels.partName[p])).toEqual(['Click', 'Clicks'])
    expect(occurrencesOf(engine, 0, 'Clicks')).toEqual([[1, 0, 20, 0], []])
    expect(occurrencesOf(engine, 0, 'Gaze lost')).toEqual([[], [5, 10]])

    session.workspace.undo()
    expect(channelNames(engine, 0)).toEqual(['Clicks'])
    expect(engine.metadata!.channels.partsOf(0)).toEqual([0])
    expect(occurrencesOf(engine, 0, 'Clicks')).toEqual([[1, 0], []])
    expect(engine.capable(EVENTS)).toBe(true)
  })

  it('keeps the gaze files\' own events when event files are imported with them', async () => {
    // Gaze + event files in one upload: the events apply after the gaze data
    // loads, and must join the channels it brought, not replace them.
    const { session } = loadedSession(gazeDataset(true))
    const { eventFiles } = await partitionUploadFiles([
      csvFile('more.csv', ['S0,P0,Clicks,20,0', 'S0,P1,Gaze lost,5,10']),
    ])
    await (session.ingest as never as {
      processEventFilesPostLoad(files: typeof eventFiles): Promise<void>
    }).processEventFilesPostLoad(eventFiles)

    const engine = session.engine
    expect(channelNames(engine, 0)).toEqual(['Clicks', 'Gaze lost'])
    expect(occurrencesOf(engine, 0, 'Clicks')).toEqual([[1, 0, 20, 0], []])
    expect(occurrencesOf(engine, 0, 'Gaze lost')).toEqual([[], [5, 10]])
  })

  it('reports rows and files that match no loaded stimulus or participant', async () => {
    const { session, toasts } = loadedSession()
    const open = answer(session, 'add')

    await session.ingest.loadFiles([
      csvFile('good.csv', ['S0,P0,Click,10,0', 'S9,P0,Click,5,0', 'S0,P7,Click,5,0']),
      csvFile('other study.csv', ['Image1,P0,Click,10,0']),
    ])

    expect(open.mock.calls[0][1]).toMatchObject({
      summary: '2 event files: 1 matches loaded stimuli, 1 does not (other study.csv).',
      canAdd: true,
    })
    expect(toasts.warning).toHaveBeenCalledWith('3 event rows matched nothing.', expect.objectContaining({ label: 'Copy details' }))
    expect(channelNames(session.engine, 0)).toEqual(['Click'])
  })

  it('cannot add when nothing matches, and Cancel changes nothing', async () => {
    const { session } = loadedSession()
    const open = answer(session, null)
    const confirm = vi.fn(() => true)
    vi.stubGlobal('window', { confirm })

    const loaded = await session.ingest.loadFiles([csvFile('x.csv', ['Image1,P0,Click,10,0'])])

    expect(loaded).toBe(false)
    expect(open.mock.calls[0][1]).toMatchObject({ canAdd: false })
    expect(confirm).not.toHaveBeenCalled()
    expect(session.engine.metadata!.stimuli.order).toHaveLength(2)
    expect(channelNames(session.engine, 0)).toEqual([])
    vi.unstubAllGlobals()
  })

  it('Open as a new dataset loads the events alone, as before', async () => {
    const { session } = loadedSession()
    answer(session, 'new')
    vi.stubGlobal('window', { confirm: vi.fn(() => true) })

    const loaded = await session.ingest.loadFiles([csvFile('x.csv', ['Image1,P9,Click,10,0'])])

    expect(loaded).toBe(true)
    expect(session.engine.metadata!.stimuli.partName).toEqual(['Image1'])
    expect(session.engine.capable(maskOf(['eyeMovements']))).toBe(false)
    expect(session.engine.capable(EVENTS)).toBe(true)
    expect(session.workspace.history.canUndo).toBe(false)
    vi.unstubAllGlobals()
  })
})

describe('event imports are entries; the newest wins per recording and channel', () => {
  afterEach(() => vi.restoreAllMocks())

  it('adding the same file twice changes no count and is refused', async () => {
    const { session, toasts } = loadedSession()
    answer(session, 'add')
    const engine = session.engine
    const file = () => csvFile('events.csv', ['S0,P0,Click,10,0', 'S0,P1,Click,20,0', 'S1,*,Task,0,50'])

    await session.ingest.loadFiles([file()])
    const entries = engine.eventStore.entries
    const click = occurrencesOf(engine, 0, 'Click')
    const task = occurrencesOf(engine, 1, 'Task')

    await session.ingest.loadFiles([file()])
    expect(toasts.warning).toHaveBeenCalledWith('Nothing new in these files.')
    expect(engine.eventStore.entries).toBe(entries)
    expect(occurrencesOf(engine, 0, 'Click')).toEqual(click)
    expect(occurrencesOf(engine, 1, 'Task')).toEqual(task)
  })

  it('a corrected file replaces exactly that recording\'s events of those channels; one Undo restores', async () => {
    const { session } = loadedSession()
    answer(session, 'add')
    const engine = session.engine
    await session.ingest.loadFiles([csvFile('events.csv', ['S0,P0,Click,10,0', 'S0,P0,Click,30,0', 'S0,P1,Click,20,0', 'S0,P0,Key,5,0'])])

    // The corrected re-export names P0's clicks only.
    await session.ingest.loadFiles([csvFile('events fixed.csv', ['S0,P0,Click,12,0'])])
    expect(occurrencesOf(engine, 0, 'Click')).toEqual([[12, 0], [20, 0]])
    expect(occurrencesOf(engine, 0, 'Key')).toEqual([[5, 0], []])
    expect(engine.eventStore.entries).toHaveLength(2)
    const corrected = engine.eventStore.entries[1]
    // The entry holds only what it changed: one cell.
    expect(Array.from(corrected.occurrences)).toEqual([12, 0])

    expect(session.workspace.undo()).toBe(true)
    expect(occurrencesOf(engine, 0, 'Click')).toEqual([[10, 0, 30, 0], [20, 0]])
    expect(engine.eventStore.entries).toHaveLength(1)

    // Redo puts the same entry back: history held it, never a copy.
    expect(session.workspace.redo()).toBe(true)
    expect(engine.eventStore.entries[1]).toBe(corrected)
    expect(occurrencesOf(engine, 0, 'Click')).toEqual([[12, 0], [20, 0]])
  })

  it('events of participants added later leave the earlier recordings as they were', async () => {
    const { session } = loadedSession()
    answer(session, 'add')
    const engine = session.engine
    await session.ingest.loadFiles([csvFile('first.csv', ['S0,P0,Click,10,0'])])
    await session.ingest.loadFiles([csvFile('later.csv', ['S0,P1,Click,40,0'])])
    expect(occurrencesOf(engine, 0, 'Click')).toEqual([[10, 0], [40, 0]])
  })

  it('a file over the gaze files\' own channel supersedes it for the recordings it names', async () => {
    // The dataset's Click part holds P0's [1, 0]; a file naming Click again replaces it.
    const { session } = loadedSession(gazeDataset(true))
    answer(session, 'add')
    await session.ingest.loadFiles([csvFile('more.csv', ['S0,P0,Click,7,0'])])
    const [clicks] = getEventChannels(session.engine, 0)
    expect(occurrencesOf(session.engine, 0, clicks.name)).toEqual([[7, 0], []])
  })
})

describe('which uploads are asked about', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  async function harness() {
    vi.resetModules()
    const { workerInstances } = stubWorkerGlobals()
    const { IngestService } = await import('$lib/session/ingestService.svelte')
    const { deps } = createIngestDeps()
    // A loaded gaze dataset with nothing to match: only the routing matters.
    deps.engine.loadDataset(makeDataType([[[[0, 100, 0]]]], { aois: AoiTable.empty() }))
    const confirmReplace = vi.fn(() => true)
    Object.assign(deps, { confirmReplace })
    return { service: new IngestService(deps as never), deps, confirmReplace, workerInstances }
  }

  it('a selection with gaze data in it replaces the dataset, unasked', async () => {
    const { service, deps, confirmReplace, workerInstances } = await harness()
    const gaze = new File(['Recording\tGaze X\n1\t2\n'], 'study.tsv')

    const result = service.loadFiles([gaze, csvFile('events.csv', ['S0,P0,Click,1,0'])])
    await vi.waitFor(() => expect(workerInstances).toHaveLength(1))
    workerInstances[0].onmessage?.({ data: { type: 'fail', data: new Error('stop') } })
    await result

    expect(confirmReplace).toHaveBeenCalledTimes(1)
    expect(deps.modalState.push).not.toHaveBeenCalled()
  }, 15000)

  it('a lone .json joins the loaded data when it holds Tobii AOIs, and is a workspace otherwise', async () => {
    const tobii = await harness()
    const aois = JSON.stringify({ Version: 2, Aois: [{ Name: 'Face', KeyFrames: [{ IsActive: true, Seconds: 0, Vertices: [] }] }] })

    // Routed as a screen file: never a replacing load, never the event question.
    await tobii.service.loadFiles([new File([aois], 'aois.json')])
    expect(tobii.confirmReplace).not.toHaveBeenCalled()
    expect(tobii.deps.modalState.push).not.toHaveBeenCalled()
    expect(tobii.workerInstances).toHaveLength(0)

    const workspace = await harness()
    const result = workspace.service.loadFiles([new File(['{"version":4}'], 'study.json')])
    await vi.waitFor(() => expect(workspace.workerInstances).toHaveLength(1))
    workspace.workerInstances[0].onmessage?.({ data: { type: 'fail', data: new Error('stop') } })
    await result
    expect(workspace.deps.modalState.push).not.toHaveBeenCalled()
    expect(workspace.confirmReplace).toHaveBeenCalledTimes(1)
  }, 15000)
})

describe('describeEventFiles', () => {
  it('says how many files match and which do not', () => {
    expect(describeEventFiles({ matched: ['a.csv', 'b.csv'], unmatched: ['c.csv'] })).toBe(
      '3 event files: 2 match loaded stimuli, 1 does not (c.csv).'
    )
    expect(describeEventFiles({ matched: [], unmatched: ['c.csv', 'd.csv'] })).toBe(
      '2 event files: 2 match no loaded stimulus (c.csv, d.csv).'
    )
    expect(
      describeEventFiles({ matched: [], unmatched: ['1', '2', '3', '4', '5'] })
    ).toBe('5 event files: 5 match no loaded stimulus (1, 2, 3 and 2 more).')
  })

  it('names a single file as the event file', () => {
    expect(describeEventFiles({ matched: ['a.csv'], unmatched: [] })).toBe('The event file matches loaded stimuli.')
    expect(describeEventFiles({ matched: [], unmatched: ['c.csv'] })).toBe(
      'The event file (c.csv) matches no loaded stimulus.'
    )
  })
})

describe('a refused event upload over loaded event data', () => {
  afterEach(() => vi.restoreAllMocks())

  it('keeps the loaded study, and Save and Export stay on', async () => {
    const session = createGazePlotterSession()
    expect(await session.ingest.loadFiles([csvFile('events.csv', ['S0,P0,Click,0,10', 'S1,P1,Click,5,10'])])).toBe(true)
    const engine = session.engine
    const before = engine.metadata
    expect(engine.hasValidData).toBe(true)

    // No valid rows: nothing could be read.
    const errors = vi.spyOn(session.toastState, 'addError')
    expect(await session.ingest.loadFiles([csvFile('empty.csv', [])])).toBe(false)

    expect(engine.metadata).toBe(before)
    expect(session.ingest.status).toBe('ready')
    expect(session.errorService.fatalLoad).toBeNull()
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining('No valid event data'),
      expect.objectContaining({ label: 'Copy details' })
    )
  })
})
