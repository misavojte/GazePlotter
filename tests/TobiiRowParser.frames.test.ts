/**
 * Tobii frame lanes: the gaze an export mapped onto a snapshot (`Mapped
 * fixation X/Y [name]`, or the unsuffixed pair of a single-snapshot export)
 * is read only while the snapshot's interval is open (`name IntervalStart`
 * to `name IntervalEnd`), as a recording of its own on the same clock that
 * shows the snapshot as a stimulus. The recording keeps its own media and
 * points; markers pair by strict alternation, and a lane whose markers do not
 * pair is dropped whole, as "During name" leaves that trial out. Synthetic
 * glasses exports only.
 *
 * @see $lib/data/ingest/formats/lib/rows/TobiiRowParser.ts
 */
import { describe, expect, it } from 'vitest'
import { tobiiConfig } from '$lib/data/ingest/formats/lib/rows/tobiiParsingConfig'
import { IngestJob } from '$lib/data/ingest/kernel/job'
import { streamSource } from '$lib/data/ingest/kernel/source'
import { FORMAT_REGISTRY } from '$lib/data/ingest/formats/registry'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { duringRange, resolveRange } from '$lib/data/engine/timeRange'
import { query } from '$lib/metrics'
import type { IngestResult } from '$lib/data/ingest/kernel/result'
import { TOBII_HEADER, runTobiiParser, tobiiRow } from './helpers/ingestAdapterHarness'
import { testInstance } from './helpers/testEngine'
import { buildImportRecord, frameScenes } from '$lib/modals/import/import/importRecord'

const PRESENTED = 'Presented Stimulus name'
const SCENE_MEDIA = 'Recording media name'
const SCENE = 'Scene.mp4'
const mappedColumns = (name: string) => [
  `Mapped eye movement type [${name}]`,
  `Mapped eye movement type index [${name}]`,
  `Mapped fixation X [${name}]`,
  `Mapped fixation Y [${name}]`,
]
const HEADER = [
  ...TOBII_HEADER,
  PRESENTED,
  SCENE_MEDIA,
  'Fixation point X',
  'Fixation point Y',
  ...mappedColumns('Shelf A'),
  ...mappedColumns('Shelf B'),
  'AOI hit [Shelf A - Milk]',
  `AOI hit [${SCENE} - Door]`,
]
const CONFIG = tobiiConfig(null)
const SHELF_B_UNREAD = 'Mapped gaze on Shelf B not read: no Shelf B IntervalStart and IntervalEnd events say when it was mapped.'
const FRAMES_LINE = "Frame recordings carry the fixations the export mapped. GazePlotter's own fixation detection runs only on the recordings they come from."

type Mapped = { name: string; x?: number; y?: number; index?: number }
type GazeOpts = { participant?: string; mapped?: Mapped[]; hits?: string[]; cells?: Record<string, string> }

/** A gaze row on the scene video (its presented cell empty, as on a glasses export), with points mapped onto snapshots. */
function gaze(ts: number, index: number, { participant = 'P1', mapped = [], hits = [], cells = {} }: GazeOpts = {}, header = HEADER): string {
  const all: Record<string, string> = { [SCENE_MEDIA]: SCENE, ...cells }
  for (const m of mapped) {
    all[`Mapped eye movement type [${m.name}]`] = 'Fixation'
    all[`Mapped eye movement type index [${m.name}]`] = String(m.index ?? index)
    if (m.x !== undefined) all[`Mapped fixation X [${m.name}]`] = String(m.x)
    if (m.y !== undefined) all[`Mapped fixation Y [${m.name}]`] = String(m.y)
  }
  for (const hit of hits) all[`AOI hit [${hit}]`] = '1'
  return tobiiRow({ ts, gaze: true, catIdx: index, participant, recording: `R ${participant}`, cells: all }, header)
}
const event = (ts: number, name: string, participant = 'P1', header = HEADER): string =>
  tobiiRow({ ts, event: name, participant, recording: `R ${participant}`, cells: { [SCENE_MEDIA]: SCENE } }, header)

/** Shelf A open from 1500 to 3500 µs, fixation 2 inside it mapped at (10, 20). */
const SHELF_A = [
  gaze(1000, 1),
  event(1500, 'Shelf A IntervalStart'),
  gaze(2000, 2, { mapped: [{ name: 'Shelf A', x: 10, y: 20 }] }),
  gaze(3000, 2, { mapped: [{ name: 'Shelf A', x: 11, y: 21 }] }),
  event(3500, 'Shelf A IntervalEnd'),
  gaze(4000, 3),
]

const frameUnits = (run: ReturnType<typeof runTobiiParser>, name: string) => run.outputs.filter(u => u.stimulus === name)

describe('Tobii frame lanes', () => {
  it('a snapshot with mapped gaze is a recording of its own, from marker to marker, in its own pixels', () => {
    const run = runTobiiParser(SHELF_A, CONFIG, HEADER)
    const { data } = run
    expect(data.evidence.recordings.map(r => r.name)).toEqual(['R P1', 'R P1, Shelf A'])
    const lane = data.evidence.recordings[1]
    expect(lane.originUs).toBe(data.evidence.recordings[0].originUs)
    expect(lane.sections).toEqual([{ stimulus: data.stimuli.partName.indexOf('Shelf A'), startUs: 1500, endUs: 3500 }])
    // The unit starts and ends at the markers; its point is its first mapped one.
    expect(frameUnits(run, 'Shelf A').map(u => [u.start, u.end, u.spatial])).toEqual([[0, 2, { x: 10, y: 20 }]])
    // The scene keeps its own points, and the participant stays one.
    expect(frameUnits(run, SCENE).map(u => u.spatial)).toEqual([{ x: 500, y: 500 }, { x: 500, y: 500 }, { x: 500, y: 500 }])
    expect(new Set(data.participants.partItem).size).toBe(1)
    expect(run.warnings).toEqual([SHELF_B_UNREAD, FRAMES_LINE])
  })

  it('two snapshots open at once are two recordings, each in its own pixels', () => {
    const run = runTobiiParser(
      [
        gaze(1000, 1),
        event(1500, 'Shelf A IntervalStart'),
        gaze(2000, 2, { mapped: [{ name: 'Shelf A', x: 10, y: 20 }] }),
        event(2500, 'Shelf B IntervalStart'),
        gaze(3000, 3, { mapped: [{ name: 'Shelf A', x: 12, y: 22 }, { name: 'Shelf B', x: 70, y: 80 }] }),
        event(3500, 'Shelf B IntervalEnd'),
        gaze(4000, 4, { mapped: [{ name: 'Shelf A', x: 14, y: 24 }] }),
        event(4500, 'Shelf A IntervalEnd'),
        gaze(5000, 5),
      ],
      CONFIG,
      HEADER
    )
    expect(run.data.evidence.recordings.map(r => r.name)).toEqual(['R P1', 'R P1, Shelf A', 'R P1, Shelf B'])
    expect(frameUnits(run, 'Shelf A').map(u => u.spatial)).toEqual([{ x: 10, y: 20 }, { x: 12, y: 22 }, { x: 14, y: 24 }])
    expect(frameUnits(run, 'Shelf B').map(u => [u.start, u.end, u.spatial])).toEqual([[0, 1, { x: 70, y: 80 }]])
  })

  it('a snapshot without columns of its own reads the unsuffixed mapped pair, as 1.x did', () => {
    const header = [...HEADER, 'Mapped fixation X', 'Mapped fixation Y']
    const legacy = { 'Mapped fixation X': '321', 'Mapped fixation Y': '654' }
    const run = runTobiiParser(
      [
        gaze(1000, 1, {}, header),
        event(1500, 'Free IntervalStart', 'P1', header),
        gaze(2000, 2, { cells: legacy }, header),
        gaze(3000, 2, { cells: legacy }, header),
        event(3500, 'Free IntervalEnd', 'P1', header),
        event(3600, 'Shelf A IntervalStart', 'P1', header),
        gaze(4000, 3, { cells: legacy, mapped: [{ name: 'Shelf A', x: 10, y: 20 }] }, header),
        event(4500, 'Shelf A IntervalEnd', 'P1', header),
        gaze(5000, 4, {}, header),
      ],
      CONFIG,
      header
    )
    expect(frameUnits(run, 'Free').map(u => u.spatial)).toEqual([{ x: 321, y: 654 }])
    // A snapshot with columns of its own keeps them.
    expect(frameUnits(run, 'Shelf A').map(u => u.spatial)).toEqual([{ x: 10, y: 20 }])
  })

  it('an empty mapped cell gives no point, never the scene point or another snapshot', () => {
    const run = runTobiiParser(
      [
        gaze(1000, 1),
        event(1500, 'Shelf A IntervalStart'),
        gaze(2000, 2, { mapped: [{ name: 'Shelf A' }, { name: 'Shelf B', x: 99, y: 99 }] }),
        gaze(2500, 3, { mapped: [{ name: 'Shelf A', x: 10, y: 20 }] }),
        event(3000, 'Shelf A IntervalEnd'),
        gaze(3500, 4),
      ],
      CONFIG,
      HEADER
    )
    expect(frameUnits(run, 'Shelf A').map(u => u.spatial)).toEqual([undefined, { x: 10, y: 20 }])
  })

  it('a snapshot with markers but no mapped point makes no recording, and says so', () => {
    const run = runTobiiParser(
      [gaze(1000, 1), event(1500, 'Shelf A IntervalStart'), gaze(2000, 2, { mapped: [{ name: 'Shelf A' }] }), event(2500, 'Shelf A IntervalEnd'), gaze(3000, 3)],
      CONFIG,
      HEADER
    )
    expect(run.data.evidence.recordings.map(r => r.name)).toEqual(['R P1'])
    expect(run.warnings).toEqual([SHELF_B_UNREAD, 'No gaze was mapped onto Shelf A for P1: no frame recording made.'])
  })

  it('mapped columns whose snapshot has no markers are not read, and that is said', () => {
    const run = runTobiiParser(SHELF_A, CONFIG, HEADER)
    expect(run.data.stimuli.partName).not.toContain('Shelf B')
    const plain = runTobiiParser([gaze(1000, 1), gaze(2000, 2, { mapped: [{ name: 'Shelf B', x: 1, y: 2 }] })], CONFIG, HEADER)
    expect(plain.warnings).toEqual([
      'Mapped gaze on Shelf A not read: no Shelf A IntervalStart and IntervalEnd events say when it was mapped.',
      'Mapped gaze on Shelf B not read: no Shelf B IntervalStart and IntervalEnd events say when it was mapped.',
    ])
  })

  it('without the format markers no lane is made: the parser reads media only', () => {
    const run = runTobiiParser(SHELF_A, {}, HEADER)
    expect(run.data.stimuli.partName).toEqual([SCENE])
    expect(run.warnings).toEqual([])
  })

  it('units do not run from one participant into the next though their index coincides', () => {
    const run = runTobiiParser(
      ['P1', 'P2'].flatMap(participant => [
        gaze(1000, 1, { participant }),
        event(1500, 'Shelf A IntervalStart', participant),
        gaze(2000, 7, { participant, mapped: [{ name: 'Shelf A', x: 10, y: 20, index: 7 }] }),
        event(2500, 'Shelf A IntervalEnd', participant),
        gaze(3000, 8, { participant }),
      ]),
      CONFIG,
      HEADER
    )
    expect(frameUnits(run, 'Shelf A').map(u => [u.participant, u.recording, u.start, u.end])).toEqual([
      ['P1', 'R P1, Shelf A', 0, 1],
      ['P2', 'R P2, Shelf A', 0, 1],
    ])
  })

  it("AOI hit columns go to their media's recording: a snapshot's to its frame", () => {
    const run = runTobiiParser(
      [
        gaze(1000, 1, { hits: [`${SCENE} - Door`] }),
        event(1500, 'Shelf A IntervalStart'),
        gaze(2000, 2, { mapped: [{ name: 'Shelf A', x: 10, y: 20 }], hits: ['Shelf A - Milk'] }),
        event(2500, 'Shelf A IntervalEnd'),
        gaze(3000, 3),
      ],
      CONFIG,
      HEADER
    )
    expect(frameUnits(run, 'Shelf A').map(u => u.aoi)).toEqual([['Milk']])
    expect(frameUnits(run, SCENE).map(u => u.aoi)).toEqual([['Door'], null, null])
  })

  it("a frame's cell holds the events inside its sections but not its own markers; the scene holds every event", () => {
    const run = runTobiiParser(
      [
        gaze(1000, 1),
        event(1500, 'Shelf A IntervalStart'),
        gaze(2000, 2, { mapped: [{ name: 'Shelf A', x: 10, y: 20 }] }),
        event(2500, 'Click'),
        gaze(3000, 2, { mapped: [{ name: 'Shelf A', x: 10, y: 20 }] }),
        event(3500, 'Shelf A IntervalEnd'),
        event(3800, 'Click'),
        gaze(4000, 3),
      ],
      CONFIG,
      HEADER
    )
    const on = (stimulus: string) => run.events.filter(e => e.stimulus === stimulus).map(e => [e.channel, e.start])
    // The frame is the interval: its end marker lies on the section's end, so
    // keeping its start alone would make Shelf A read as unpaired there.
    expect(on('Shelf A')).toEqual([['Click', 1]])
    expect(on(SCENE).map(([channel]) => channel)).toEqual(['Shelf A IntervalStart', 'Click', 'Shelf A IntervalEnd', 'Click'])
  })

  it('the scene reads only the unmapped type and Fixation point', () => {
    const run = runTobiiParser(
      [
        gaze(1000, 1, { cells: { 'Mapped eye movement type [Shelf A]': 'GARBAGE' } }),
        gaze(2000, 1, { cells: { 'Mapped eye movement type [Shelf A]': 'GARBAGE' } }),
      ],
      CONFIG,
      HEADER
    )
    expect(run.outputs.map(u => [u.stimulus, u.categoryId, u.spatial])).toEqual([[SCENE, 0, { x: 500, y: 500 }]])
  })

  it("a row's media is its presented stimulus, else its recording media when the presented cell is empty", () => {
    const run = runTobiiParser([gaze(1000, 1, { cells: { [PRESENTED]: 'Pic' } }), gaze(2000, 2, { cells: { [PRESENTED]: 'Pic' } }), gaze(3000, 3), gaze(4000, 3)], CONFIG, HEADER)
    expect(run.outputs.map(u => u.stimulus)).toEqual(['Pic', 'Pic', SCENE])
  })
})

/* ── Through the import: lanes, "During", and the trials they keep ─────── */

const file = (rows: string[]) => [HEADER.join('\t'), ...rows].join('\n')
async function read(content: string): Promise<Extract<IngestResult, { kind: 'dataset' }>> {
  const job = new IngestJob(['export.tsv'], FORMAT_REGISTRY, { prompt: async () => 'media', reportBytes: () => {}, skipBytes: () => {} })
  const bytes = new TextEncoder().encode(content)
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
  const result = await job.add(streamSource('export.tsv', stream))
  if (result?.kind !== 'dataset') throw new Error('expected a dataset')
  return result
}

/**
 * One participant's 100 Hz glasses recording: Task 1 to 3, each 40 ms (from
 * 5 ms after a fixation starts to 5 ms before one ends), three fixations of
 * 20 ms around and inside each, the first and last cut by its markers.
 * Task 2 is snapshot Shelf A, with its mapped point. `doubleStart` adds a
 * second Shelf A start.
 */
function glasses(participant: string, doubleStart = false): string[] {
  const rows: string[] = []
  let t = 1_000_000
  let index = 1
  for (const task of ['Task 1', 'Task 2', 'Task 3']) {
    const mapped = task === 'Task 2' ? [{ name: 'Shelf A', x: 40, y: 50 }] : []
    rows.push(event(t + 5_000, `${task} IntervalStart`, participant))
    if (task === 'Task 2') rows.push(event(t + 5_000, 'Shelf A IntervalStart', participant))
    if (doubleStart && task === 'Task 2') rows.push(event(t + 25_000, 'Shelf A IntervalStart', participant))
    for (let k = 0; k < 6; k++) rows.push(gaze(t + k * 10_000, index + (k >> 1), { participant, mapped: k > 0 && k < 5 ? mapped : [] }))
    if (task === 'Task 2') rows.push(event(t + 45_000, 'Shelf A IntervalEnd', participant))
    rows.push(event(t + 45_000, `${task} IntervalEnd`, participant))
    index += 3
    t += 100_000
  }
  return rows.sort((x, y) => Number(x.split('\t')[0]) - Number(y.split('\t')[0]))
}

describe('frames and "During" agree on extents and trials', () => {
  it('a lane whose markers do not pair is dropped whole and recorded; "During" leaves the same trial out', async () => {
    const result = await read(file([...glasses('P1'), ...glasses('P2', true)]))
    const { data } = result
    expect(data.dataExclusions).toEqual([{ stimulus: 'Shelf A', participant: 'P2', issues: [{ kind: 'double-start', timeSeconds: expect.any(Number) }] }])
    expect(data.evidence.recordings.map(r => r.name)).toEqual(['R P1', 'R P1, Shelf A', 'R P2'])
    const engine = new DataEngine()
    engine.loadDataset(data)
    const scene = data.stimuli.partName.indexOf(SCENE)
    const p1 = data.participants.partName.indexOf('P1')
    const p2 = data.participants.partName.indexOf('P2')
    expect(resolveRange(engine, scene, p1, duringRange('Shelf A', 1)).ok).toBe(true)
    expect(resolveRange(engine, scene, p2, duringRange('Shelf A', 1))).toEqual({ ok: false, reason: 'no Shelf A' })
    // The Import view lists the left-out frame under the scene recording it comes from.
    const record = buildImportRecord(null, [], [], data.dataExclusions ?? [], frameScenes(engine))
    expect(record.excluded.map(r => [r.scene, r.stimulus, r.participant])).toEqual([[SCENE, 'Shelf A', 'P2']])
  })

  it('"During Task n" on the scene holds the fixation time the 1.x interval stimulus held', async () => {
    const { data } = await read(file(['P1', 'P2'].flatMap(p => glasses(p))))
    const engine = new DataEngine()
    engine.loadDataset(data)
    const scene = data.stimuli.partName.indexOf(SCENE)
    const any = (baseId: string, scope: Parameters<typeof query>[1]): number => {
      const r = query(testInstance(baseId, { kind: 'identity-aoi-vector' }), scope)
      if (r.shape !== 'aoi-vector') throw new Error(r.shape)
      return r.values[r.slots.anyFixationSlot]
    }
    for (const participant of ['P1', 'P2']) {
      const p = data.participants.partName.indexOf(participant)
      for (const task of ['Task 1', 'Task 2', 'Task 3']) {
        const window = resolveRange(engine, scene, p, duringRange(task, 1))
        if (!window.ok) throw new Error(window.reason)
        expect(window.spans[1] - window.spans[0]).toBeCloseTo(40, 6)
        const scope = { engine, stimulusId: scene, participantId: p, spans: window.spans }
        // 1.x cut the three fixations at the markers: 10 + 20 + 10 ms on the task's stimulus.
        expect(any('absoluteTime', scope), `${participant} ${task}`).toBeCloseTo(40, 6)
        // A fixation counts in the window holding its midpoint: the one cut at
        // the start (midpoint on the start marker) and the middle one; the one
        // cut at the end has its midpoint on the end marker, so 1.x's 3 are 2 here.
        expect(any('fixationCount', scope), `${participant} ${task}`).toBe(2)
      }
    }
    // Frame Shelf A holds Task 2's mapped fixations with their point, per participant.
    const run = runTobiiParser(glasses('P1'), CONFIG, HEADER)
    expect(frameUnits(run, 'Shelf A').map(u => [u.start, u.end, u.spatial])).toEqual([
      [0, 10, { x: 40, y: 50 }],
      [10, 30, { x: 40, y: 50 }],
      [30, 40, { x: 40, y: 50 }],
    ])
  })
})
