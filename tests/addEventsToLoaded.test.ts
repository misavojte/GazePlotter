import { emptyEventBuffers, jsonEventsToBinary } from '$lib/data/binary'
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
import { createIngestDeps, stubWorkerGlobals } from './helpers/ingestServiceHarness'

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
      participantsSelections: [{ id: 1, name: 'Group', participantsIds: [0] }],
      eventData: withChannel
        ? {
            data: [[['Click', 'Clicks', '#123456']], []],
            orderVector: [[0], []],
            events: jsonEventsToBinary([[[[1, 0], []]], []]),
          }
        : { data: [[], []], orderVector: [[], []], events: emptyEventBuffers(2) },
      ...(withChannel ? { capabilities: { segmented: true, spatial: false, event: true } } : {}),
    }
  )
}

function loadedSession(data: DataType = gazeDataset()) {
  const session = createGazePlotterSession()
  session.ingest.applyParsedData({
    version: 4,
    data,
    fileMetadata: null,
    current: { fileNames: ['study.tsv'], fileSizes: [1], parseDate: '' },
  } as never)
  // A user's edits the import must keep: an AOI renamed, a selection made.
  session.workspace.apply({
    type: 'updateAois',
    updates: [{ stimulusId: 0, aois: [{ id: 0, originalName: 'A', displayedName: 'Face', color: '#ff0000' }] }],
    source: 'test',
  })
  const toasts = {
    success: vi.spyOn(session.toastState, 'addSuccess'),
    warning: vi.spyOn(session.toastState, 'addWarning'),
  }
  return { session, toasts }
}

const answer = (session: ReturnType<typeof createGazePlotterSession>, value: 'add' | 'new' | null) =>
  vi.spyOn(session.modalState, 'open').mockResolvedValue(value as never)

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
      canOpenAsNew: true,
    })
    const meta = engine.metadata!
    expect(meta.eventData.data[0].map(d => d[1])).toEqual(['Click'])
    expect(meta.eventData.data[1].map(d => d[1])).toEqual(['Task'])
    expect(engine.getEventReader().getStimulusJson(1)[0]).toEqual([[0, 50], [0, 50]])
    expect(engine.capabilities.event).toBe(true)
    // Everything else stays: the dataset was not replaced.
    expect(meta.aois.data[0][0][1]).toBe('Face')
    expect(meta.participantsSelections).toEqual([{ id: 1, name: 'Group', participantsIds: [0] }])
    expect(toasts.success).toHaveBeenCalledWith('Added 2 event channels to 2 stimuli.')
    expect(session.workspaceFile.hasUnsavedWork).toBe(true)

    // ONE undo step takes the events out and leaves the rename.
    expect(session.workspace.undo()).toBe(true)
    expect(engine.metadata!.eventData.data[0]).toEqual([])
    expect(engine.metadata!.eventData.data[1]).toEqual([])
    expect(engine.capabilities.event).toBe(false)
    expect(engine.metadata!.aois.data[0][0][1]).toBe('Face')

    expect(session.workspace.redo()).toBe(true)
    expect(engine.metadata!.eventData.data[1].map(d => d[1])).toEqual(['Task'])
  })

  it('joins a channel with the same displayed name and appends new ones after', async () => {
    const { session } = loadedSession(gazeDataset(true))
    answer(session, 'add')

    await session.ingest.loadFiles([
      csvFile('more.csv', ['S0,P0,Clicks,20,0', 'S0,P1,Gaze lost,5,10']),
    ])

    const engine = session.engine
    expect(engine.metadata!.eventData.data[0]).toEqual([
      ['Click', 'Clicks', '#123456'],
      ['Gaze lost', 'Gaze lost', '#888888'],
    ])
    const [clicks, lost] = engine.getEventReader().getStimulusJson(0)
    expect(clicks).toEqual([[1, 0, 20, 0], []])
    expect(lost).toEqual([[], [5, 10]])

    session.workspace.undo()
    expect(engine.metadata!.eventData.data[0]).toEqual([['Click', 'Clicks', '#123456']])
    expect(engine.getEventReader().getStimulusJson(0)[0]).toEqual([[1, 0], []])
    expect(engine.capabilities.event).toBe(true)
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
    expect(engine.metadata!.eventData.data[0]).toEqual([
      ['Click', 'Clicks', '#123456'],
      ['Gaze lost', 'Gaze lost', '#888888'],
    ])
    const [clicks, lost] = engine.getEventReader().getStimulusJson(0)
    expect(clicks).toEqual([[1, 0, 20, 0], []])
    expect(lost).toEqual([[], [5, 10]])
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
    expect(toasts.warning).toHaveBeenCalledWith(
      'Skipped 3 event rows with no loaded stimulus "S9", "Image1" or participant "P7".'
    )
    expect(session.engine.metadata!.eventData.data[0].map(d => d[0])).toEqual(['Click'])
  })

  it('cannot add when nothing matches, and Cancel changes nothing', async () => {
    const { session } = loadedSession()
    const open = answer(session, null)
    const confirm = vi.fn(() => true)
    vi.stubGlobal('window', { confirm })

    const loaded = await session.ingest.loadFiles([csvFile('x.csv', ['Image1,P0,Click,10,0'])])

    expect(loaded).toBe(false)
    expect(open.mock.calls[0][1]).toMatchObject({ canAdd: false, canOpenAsNew: true })
    expect(confirm).not.toHaveBeenCalled()
    expect(session.engine.metadata!.stimuli.data.length).toBe(2)
    expect(session.engine.metadata!.eventData.data[0]).toEqual([])
    vi.unstubAllGlobals()
  })

  it('Open as a new dataset loads the events alone, as before', async () => {
    const { session } = loadedSession()
    answer(session, 'new')
    vi.stubGlobal('window', { confirm: vi.fn(() => true) })

    const loaded = await session.ingest.loadFiles([csvFile('x.csv', ['Image1,P9,Click,10,0'])])

    expect(loaded).toBe(true)
    expect(session.engine.metadata!.stimuli.data).toEqual([['Image1']])
    expect(session.engine.capabilities.segmented).toBe(false)
    expect(session.workspace.canUndo).toBe(false)
    vi.unstubAllGlobals()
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
    Object.assign(deps.engine, {
      metadata: {
        capabilities: { segmented: true, spatial: false, event: false },
        stimuli: { data: [['S0', 'S0']] },
        participants: { data: [['P0', 'P0']] },
        aois: { data: [[]] },
        eventData: { data: [[]], orderVector: [[]] },
      },
    })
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
    expect(deps.modalState.open).not.toHaveBeenCalled()
  }, 15000)

  it('a lone .json is asked about only when it holds Tobii events', async () => {
    const tobii = await harness()
    tobii.deps.modalState.open.mockResolvedValue(null)
    const aois = JSON.stringify({ Aois: { Face: { KeyFrames: [] } } })

    expect(await tobii.service.loadFiles([new File([aois], 'aois.json')])).toBe(false)
    // Modules were reset for the stubbed worker: match the dialog by title.
    expect(tobii.deps.modalState.open).toHaveBeenCalledWith(
      expect.objectContaining({ title: addEventsModal.title }), {
      summary: 'The event file is assigned to a stimulus in the next step.',
      canAdd: true,
      canOpenAsNew: false,
    })
    expect(tobii.confirmReplace).not.toHaveBeenCalled()

    const workspace = await harness()
    const result = workspace.service.loadFiles([new File(['{"version":4}'], 'study.json')])
    await vi.waitFor(() => expect(workspace.workerInstances).toHaveLength(1))
    workspace.workerInstances[0].onmessage?.({ data: { type: 'fail', data: new Error('stop') } })
    await result
    expect(workspace.deps.modalState.open).not.toHaveBeenCalled()
    expect(workspace.confirmReplace).toHaveBeenCalledTimes(1)
  }, 15000)
})

describe('describeEventFiles', () => {
  it('says how many files match, which do not, and which are assigned next', () => {
    expect(describeEventFiles({ matched: ['a.csv', 'b.csv'], unmatched: ['c.csv'], toMap: [] })).toBe(
      '3 event files: 2 match loaded stimuli, 1 does not (c.csv).'
    )
    expect(describeEventFiles({ matched: [], unmatched: ['c.csv', 'd.csv'], toMap: ['e.xml'] })).toBe(
      '3 event files: 2 match no loaded stimulus (c.csv, d.csv), 1 is assigned to a stimulus in the next step.'
    )
    expect(
      describeEventFiles({ matched: [], unmatched: ['1', '2', '3', '4', '5'], toMap: [] })
    ).toBe('5 event files: 5 match no loaded stimulus (1, 2, 3 and 2 more).')
  })

  it('names a single file as the event file', () => {
    expect(describeEventFiles({ matched: ['a.csv'], unmatched: [], toMap: [] })).toBe('The event file matches loaded stimuli.')
    expect(describeEventFiles({ matched: [], unmatched: ['c.csv'], toMap: [] })).toBe(
      'The event file (c.csv) matches no loaded stimulus.'
    )
    expect(describeEventFiles({ matched: [], unmatched: [], toMap: ['e.xml'] })).toBe(
      'The event file is assigned to a stimulus in the next step.'
    )
  })
})
