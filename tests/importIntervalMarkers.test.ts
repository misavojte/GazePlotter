/**
 * Interval marker pairs a format declares (Tobii: IntervalStart and
 * IntervalEnd) become interval channels at import, through the same planning
 * core as the event library's Create; the marker channels stay. Synthetic
 * Tobii exports only.
 */

import { describe, expect, test } from 'vitest'
import { IngestJob, type FormatRegistry } from '$lib/data/ingest/kernel/job'
import { streamSource } from '$lib/data/ingest/kernel/source'
import { FORMAT_REGISTRY } from '$lib/data/ingest/formats/registry'
import { tobiiFormat } from '$lib/data/ingest/formats/tobii'
import { combineWorkspaces } from '$lib/data/ingest/workspace/combine'
import { planIntervalChannels } from '$lib/data/engine/eventIntervals'
import { planIntervals, proposePairsBySuffix } from '$lib/data/events/intervals'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { eventOccurrences } from '$lib/data/engine/timeRange'
import { CHANNEL_INTERVAL } from '$lib/data/libraries'
import type { DataType } from '$lib/data/types'
import type { IngestResult } from '$lib/data/ingest/kernel/result'
import { TOBII_HEADER, tobiiRow } from './helpers/ingestAdapterHarness'

const MEDIA = 'Presented Stimulus name'
const HEADER = [...TOBII_HEADER, MEDIA, 'Fixation point X', 'Fixation point Y']
const TASKS = Array.from({ length: 10 }, (_, i) => `Task ${i + 1}`)
const MARKERS = { startSuffix: 'IntervalStart', endSuffix: 'IntervalEnd' }

const row = (participant: string, ts: number, event?: string) =>
  tobiiRow({ ts, participant, recording: `R ${participant}`, gaze: event === undefined, event, cells: { [MEDIA]: 'Screen.png' } }, HEADER)

/**
 * One participant's recording on Screen.png: Block 1 holds Task 1 to 5,
 * Block 2 holds Task 6 to 10, each task 400 microseconds with gaze inside. `without`
 * leaves a task's or block's markers out; `extra` adds event rows.
 */
function recording(participant: string, without: readonly string[] = [], extra: [number, string][] = []): string[] {
  // Gaze first: the stimulus starts with the first gaze row on it.
  const rows: string[] = [row(participant, 900)]
  let t = 1000
  for (const [b, tasks] of [
    ['Block 1', TASKS.slice(0, 5)],
    ['Block 2', TASKS.slice(5)],
  ] as const) {
    if (!without.includes(b)) rows.push(row(participant, t, `${b} IntervalStart`))
    for (const task of tasks) {
      t += 100
      if (!without.includes(task)) rows.push(row(participant, t, `${task} IntervalStart`))
      rows.push(row(participant, t + 100))
      rows.push(row(participant, t + 300))
      t += 400
      if (!without.includes(task)) rows.push(row(participant, t, `${task} IntervalEnd`))
    }
    t += 100
    if (!without.includes(b)) rows.push(row(participant, t, `${b} IntervalEnd`))
    t += 500
  }
  for (const [ts, event] of extra) rows.push(row(participant, ts, event))
  return rows.sort((a, b) => Number(a.split('\t')[0]) - Number(b.split('\t')[0]))
}

const file = (rows: string[]) => [HEADER.join('\t'), ...rows].join('\n')

function stream(content: string) {
  const bytes = new TextEncoder().encode(content)
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
}

async function read(content: string, answer = 'media', formats: FormatRegistry = FORMAT_REGISTRY): Promise<Extract<IngestResult, { kind: 'dataset' }>> {
  const job = new IngestJob(['export.tsv'], formats, { prompt: async () => answer, reportBytes: () => {}, skipBytes: () => {} })
  const result = await job.add(streamSource('export.tsv', stream(content)))
  if (result?.kind !== 'dataset') throw new Error('expected a dataset')
  return result
}

const study = (rows: string[]) => file(rows)
const participants = (n: number) => Array.from({ length: n }, (_, i) => `P${String(i + 1).padStart(2, '0')}`)

const intervalNames = (data: DataType): string[] => {
  const channels = data.channels
  return Array.from(data.intervalRecipes.keys(), part => channels.itemName[channels.partItem[part]]).sort()
}

const asWorkspace = (name: string, data: DataType, date: string) => ({
  name,
  workspace: { kind: 'workspace' as const, version: 7, data, reads: [{ parseDate: date } as never], gridItems: [] },
})

describe('declared interval markers at import', () => {
  test('12 interval channels with their recipes, the marker channels kept, occurrences derived', async () => {
    const result = await read(study(participants(30).flatMap(p => recording(p, p === 'P19' ? ['Task 5'] : []))))
    const data = result.data
    expect(intervalNames(data)).toEqual(['Block 1', 'Block 2', ...TASKS].sort())
    for (const [part, recipe] of data.intervalRecipes) {
      const name = data.channels.itemName[data.channels.partItem[part]]
      expect(data.channels.partKind[part]).toBe(CHANNEL_INTERVAL)
      expect(recipe).toEqual({ start: `${name} IntervalStart`, end: `${name} IntervalEnd` })
    }
    // The 24 marker channels stay as imported events.
    for (const name of ['Block 1', 'Block 2', ...TASKS]) {
      expect(data.channels.itemNamed(`${name} IntervalStart`)).not.toBe(-1)
      expect(data.channels.itemNamed(`${name} IntervalEnd`)).not.toBe(-1)
    }
    expect(result.report?.at(-1)).toBe("12 lasting events found. Pick one at Start in a plot's Time range.")

    const engine = new DataEngine()
    engine.loadDataset(data)
    const p19 = data.participants.partName.indexOf('P19')
    const p01 = data.participants.partName.indexOf('P01')
    expect(eventOccurrences(engine, 0, p01, 'Task 3').occurrences).toEqual([{ onset: expect.any(Number), end: expect.any(Number) }])
    const task3 = eventOccurrences(engine, 0, p01, 'Task 3').occurrences[0]
    expect(task3.end - task3.onset).toBeCloseTo(0.4, 4) // Recording timestamp is in microseconds
    expect(eventOccurrences(engine, 0, p19, 'Task 5').occurrences).toEqual([])
    expect(eventOccurrences(engine, 0, p01, 'Block 1').occurrences).toHaveLength(1)
  })

  test('a name taken by a channel and a one-sided marker give their record lines', async () => {
    const result = await read(study(recording('P01', [], [
      [1150, 'Task 3'],
      [1160, 'Lone IntervalStart'],
      [1170, 'Orphan IntervalEnd'],
    ])))
    expect(intervalNames(result.data)).toEqual(['Block 1', 'Block 2', ...TASKS.filter(t => t !== 'Task 3')].sort())
    expect(result.report).toEqual(
      expect.arrayContaining([
        'Lone IntervalStart has no Lone IntervalEnd.',
        'Orphan IntervalEnd has no Orphan IntervalStart.',
        'Task 3 IntervalStart and Task 3 IntervalEnd were not paired: an event named Task 3 exists.',
      ])
    )
    expect(result.report?.at(-1)).toBe("11 lasting events found. Pick one at Start in a plot's Time range.")
  })

  test('the import plans the same patch as Create in the event library', async () => {
    const content = study(participants(3).flatMap(p => recording(p)))
    const imported = (await read(content)).data
    const undeclared: FormatRegistry = { ...FORMAT_REGISTRY, stream: FORMAT_REGISTRY.stream.map(f => (f === tobiiFormat ? { ...f, intervalMarkers: undefined } : f)) }
    const plain = (await read(content, 'media', undeclared)).data
    expect(plain.intervalRecipes.size).toBe(0)

    const engine = new DataEngine()
    engine.loadDataset(plain)
    const names = Array.from(plain.channels.order, item => plain.channels.itemName[item])
    const { proposals } = proposePairsBySuffix(names, MARKERS.startSuffix, MARKERS.endSuffix)
    const viaLibrary = planIntervalChannels(engine, proposals)
    expect(viaLibrary).toEqual(planIntervals(plain.channels, plain.intervalRecipes, proposals))
    if (!viaLibrary.ok) throw new Error(viaLibrary.reason)
    const made = plain.channels.apply(viaLibrary.patch)
    expect(Array.from(made.order, item => [made.itemName[item], made.itemColor[item]])).toEqual(
      Array.from(imported.channels.order, item => [imported.channels.itemName[item], imported.channels.itemColor[item]])
    )
    expect([...imported.intervalRecipes.values()]).toEqual(viaLibrary.recipes.map(r => r.recipe))
  })
})

describe('combining workspaces with interval channels', () => {
  test('a second file adds no duplicate recipe', async () => {
    const a = (await read(study(recording('P01')))).data
    const b = (await read(study(recording('P02')))).data
    const combined = await combineWorkspaces([asWorkspace('a', a, '2026-01-01'), asWorkspace('b', b, '2026-02-01')])
    expect(intervalNames(combined.data)).toEqual(['Block 1', 'Block 2', ...TASKS].sort())
    expect(combined.warnings ?? []).not.toContainEqual(expect.stringContaining('is a stimulus in one workspace'))
  })

  test('a name that is a stimulus in one workspace and an event in the other is said once', async () => {
    // A 1.x interval workspace held each task as a stimulus: here, synthetically, a media column naming the tasks.
    const tasksShown = TASKS.flatMap((task, i) =>
      [0, 100].map(dt => tobiiRow({ ts: 1000 + i * 1000 + dt, participant: 'P01', recording: 'R P01', gaze: true, cells: { [MEDIA]: task } }, HEADER))
    )
    const old = (await read(file(tasksShown))).data
    expect(old.stimuli.partName).toContain('Task 3')
    const fresh = (await read(study(recording('P02')))).data
    const combined = await combineWorkspaces([asWorkspace('old', old, '2026-01-01'), asWorkspace('new', fresh, '2026-02-01')])
    const said = (combined.warnings ?? []).filter(w => w.startsWith('Task 3 '))
    expect(said).toEqual(['Task 3 is a stimulus in one workspace and an event in the other: the two are analyzed apart.'])
    expect((combined.warnings ?? []).filter(w => w.includes('is a stimulus in one workspace'))).toHaveLength(10)
  })
})
