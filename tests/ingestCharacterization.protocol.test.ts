/**
 * CHARACTERIZATION TESTS — worker message protocol.
 *
 * Phase 0 of the ingest v2 refactor. Drives the REAL worker module (real
 * job, real registry, real writer — nothing mocked) through its postMessage
 * protocol and pins:
 *   - the inbound message types it accepts ('file-names', 'file',
 *     'prompt-response'),
 *   - the outbound sequence (progress* → done) and payload shape
 *     ('done' carries an IngestResult envelope),
 *   - binary buffers are TRANSFERRED (not copied) on 'done',
 *   - the 'prompt' round trip for tobii-with-event,
 *   - routing-by-extension to the Pupil Cloud zip format,
 *   - failures surface as a 'fail' message carrying the original Error.
 *
 * Phase 4 of the refactor intentionally replaced 'request-user-input' with
 * the generic 'prompt' message and the {data, classified} done payload with
 * the IngestResult envelope; the pins below changed in that same commit.
 * Everything pinned through the envelope (settings values, dataset digests,
 * error strings, transfer list) is unchanged from the Phase 0 originals.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { testMobileTsvData } from './TobiiRowParser.test.data'
import {
  bootWorker,
  posted,
  resetWorkerGlobals,
  send,
} from './helpers/ingestServiceHarness'

const toBuffer = (s: string) => new TextEncoder().encode(s).buffer
const fileOf = (s: string) => new Blob([toBuffer(s)])

const csvContent = `Time,Participant,Stimulus,AOI
0,P1,Map_A,Region_1
1,P1,Map_A,Region_1
2,P1,Map_A,Region_2`

describe('worker protocol', () => {
  beforeEach(bootWorker)
  afterEach(resetWorkerGlobals)

  it("csv buffer: emits progress then 'done' with an IngestResult envelope, transferring binary buffers", async () => {
    await send('file-names', ['data.csv'])
    expect(posted).toEqual([]) // file-names is acknowledged silently

    await send('file', fileOf(csvContent))

    const types = posted.map(p => p.message.type)
    expect(types[types.length - 1]).toBe('done')
    expect(types.slice(0, -1).every(t => t === 'progress')).toBe(true)
    expect(types.filter(t => t === 'progress').length).toBeGreaterThan(0)

    const done = posted[posted.length - 1]
    expect(done.message.result.kind).toBe('dataset')
    expect(done.message.result.settings).toEqual({
      type: 'csv',
      rowDelimiter: '\n',
      columnDelimiter: ',',
      encoding: 'utf-8',
      userInputSetting: '',
      headerRowId: 0,
    })
    // The libraries travel in their file form: items by position, parts as positions.
    expect(done.message.result.data.stimuli).toEqual({ items: ['Map_A'], parts: [[0]] })
    expect(done.message.result.data.participants).toEqual({ items: ['P1'], parts: [[0]] })

    // Every binary buffer rides the transfer list (zero-copy contract): the
    // evidence columns (five segment columns, no gaze points in this file,
    // four given columns), the event store's five columns per entry (no
    // entry here: the file has no events) and the ten columns of the
    // outline table.
    const { segments, given } = done.message.result.data.evidence
    expect(done.options?.transfer).toHaveLength(19)
    for (const view of [segments.rowStart, segments.startUs, segments.endUs, segments.category, segments.unitSetRuns, given.rowStart, given.startUs, given.endUs, given.label]) {
      expect(done.options?.transfer).toContain(view.buffer)
    }
  })

  it("tobii-with-event: 'prompt' round trip completes with the user's setting", async () => {
    await send('file-names', ['tobii.tsv'])

    const processing = send('file', fileOf(testMobileTsvData))

    await vi.waitFor(() => {
      expect(posted.some(p => p.message.type === 'prompt')).toBe(true)
    })
    const prompt = posted.find(p => p.message.type === 'prompt')
    expect(prompt!.message.promptId).toBe('tobii-stimuli')
    // Worker is now suspended awaiting the answer; deliver it.
    await send('prompt-response', 'media')
    await processing

    const done = posted.find(p => p.message.type === 'done')
    expect(done).toBeDefined()
    expect(done!.message.result.settings.type).toBe('tobii-with-event')
    expect(done!.message.result.settings.userInputSetting).toBe(
      'tobii-stimuli=media'
    )
    // The export has no media column: its one stimulus is the snapshot frame its mapped gaze makes.
    expect(done!.message.result.data.stimuli.items).toEqual(['geostul_snap'])
  })

  it('tobii with custom events: a single prompt suffices and events import as discrete', async () => {
    const tsv = [
      [
        'Recording timestamp',
        'Sensor',
        'Participant name',
        'Recording name',
        'Event',
        'Eye movement type',
        'Eye movement type index',
        'Presented Stimulus name',
      ].join('\t'),
      ['1000', 'Eye Tracker', 'P1', 'R1', '', 'Fixation', '1', 'Stim1'].join('\t'),
      ['3000', '', 'P1', 'R1', 'Click', '', '', ''].join('\t'),
      ['6000', 'Eye Tracker', 'P1', 'R1', '', 'Fixation', '1', 'Stim1'].join('\t'),
    ].join('\n')

    await send('file-names', ['tobii-events.tsv'])
    const processing = send('file', fileOf(tsv))

    await vi.waitFor(() => {
      expect(posted.some(p => p.message.type === 'prompt')).toBe(true)
    })
    await send('prompt-response', 'media')
    await processing

    const done = posted.find(p => p.message.type === 'done')
    expect(done).toBeDefined()
    // Exactly ONE prompt — event extraction never prompts.
    expect(posted.filter(p => p.message.type === 'prompt')).toHaveLength(1)
    // The event landed as a discrete (duration 0) stride-2 entry.
    const { channels, events } = done!.message.result.data
    expect(channels.items.map((item: [string, string]) => item[0])).toEqual(['Click'])
    // One import entry: cell (stimulus 0, channel position 0, participant 0) holding [2, 0].
    expect(events.entries).toHaveLength(1)
    expect([...events.entries[0].part, ...events.entries[0].occurrences]).toEqual([0, 2, 0])
  })

  it("unclassifiable content surfaces as a 'fail' message with the original error", async () => {
    await send('file-names', ['mystery.bin'])
    await send('file', fileOf('hello world\nfoo bar'))

    const fail = posted.find(p => p.message.type === 'fail')
    expect(fail).toBeDefined()
    expect(fail!.message.data).toBeInstanceOf(Error)
    expect((fail!.message.data as Error).message).toBe('Unknown file type')
  })

  it('A STUDY FIRST: a workspace beside recordings is read as the study before them', async () => {
    // The .json is claimed as the study and read first, so its fault is what
    // fails the upload; the valid csv beside it would be added to it. If the
    // routing broke, this upload would either produce 'done' (csv parsed
    // alone) or fail with 'Unknown file type' (json content-detected).
    await send('file-names', ['workspace.json', 'data.csv'])
    await send('file', fileOf('{}'))
    await send('file', fileOf(csvContent))

    expect(posted.some(p => p.message.type === 'done')).toBe(false)
    const fail = posted.find(p => p.message.type === 'fail')
    expect(fail).toBeDefined()
    expect(fail!.message.data).toBeInstanceOf(Error)
    expect((fail!.message.data as Error).message).toMatch(/^Invalid workspace file/)
    // The workspace read lazily imports the migration chain (and through it
    // the metric library) inside the test — transform time alone can exceed
    // the default 5s budget on a cold cache.
  }, 20000)

  it(".zip file names route to the Pupil Cloud format (file-name claim) and bad zips 'fail'", async () => {
    await send('file-names', ['recording.zip'])
    await send('file', new Blob([toBuffer('this is not a zip archive')]))

    const fail = posted.find(p => p.message.type === 'fail')
    expect(fail).toBeDefined()
    expect(fail!.message.data).toBeInstanceOf(Error)
  })

  it("unknown inbound message types surface as a 'fail'", async () => {
    await send('file-names', ['data.csv'])
    await send('nonsense-type', {})

    const fail = posted.find(p => p.message.type === 'fail')
    expect(fail).toBeDefined()
  })
})
