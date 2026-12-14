/**
 * Interval channels as recipes: one keep-first pairing per recording row
 * (the k-way merge of several rows' runs equals pairing their sorted union),
 * the engine re-deriving after event and channel changes (Undo and Redo
 * included, dependants in order), renames carrying the recipe, a join that
 * would make a channel from itself refused, preview counts equal to what
 * Create commits for joined participants, and a version 6 file opening
 * with identical counts.
 */

import { describe, expect, it, vi } from 'vitest'
import { RowPairing, recipesOfItem } from '$lib/data/events/intervals'
import type { PairingErrorKind } from '$lib/data/events/intervals'
import { previewIntervalDrafts } from '$lib/data/engine/eventIntervals'
import { EventLibraryData } from '$lib/data/library/partLibraryData'
import { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import { processJsonFileWithGrid } from '$lib/data/ingest/workspace/parser'
import { CHANNEL_INTERVAL } from '$lib/data/libraries'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { NONE } from '$lib/data/parts/table'
import { addOccurrences, makeTestEngine } from './helpers/testEngine'
import { createMockGridStore } from './helpers/workspaceCommandFixtures'

/** A seeded generator, so the random cases repeat. */
function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s / 2147483648
  }
}

/**
 * A plain reference for keep-first strict alternation over sorted onsets: an
 * end closes the open start (first on a tie while open), a start opens when
 * none is open (first on a tie while closed), and every other onset is skipped.
 */
function oracle(starts: number[], ends: number[]) {
  const pairs: number[] = []
  const errors: { kind: PairingErrorKind; time: number }[] = []
  let open: number | null = null
  let si = 0
  let ei = 0
  while (si < starts.length || ei < ends.length) {
    const s = si < starts.length ? starts[si] : Infinity
    const e = ei < ends.length ? ends[ei] : Infinity
    if (e < s || (e === s && open !== null)) {
      if (open === null) errors.push({ kind: 'orphan-end', time: e })
      else pairs.push(open, e)
      open = null
      ei++
    } else {
      if (open === null) open = s
      else errors.push({ kind: 'double-start', time: s })
      si++
    }
  }
  if (open !== null) errors.push({ kind: 'unclosed-start', time: open })
  return { pairs, errors }
}

/** Sorted onsets as a stride-2 run (durations 0). */
const runOf = (onsets: readonly number[]) => onsets.flatMap(t => [t, 0])

describe('RowPairing', () => {
  it('pairs one row exactly as the reference does, skips included', () => {
    const random = seeded(7)
    const pairing = new RowPairing()
    for (let round = 0; round < 300; round++) {
      const onsets = (n: number) => Array.from({ length: n }, () => Math.floor(random() * 40)).sort((a, b) => a - b)
      const starts = onsets(Math.floor(random() * 30))
      const ends = onsets(Math.floor(random() * 30))
      pairing.pair([runOf(starts)], [runOf(ends)])
      const expected = oracle(starts, ends)
      expect(Array.from(pairing.pairs.subarray(0, pairing.pairCount * 2))).toEqual(expected.pairs)
      const skips = Array.from({ length: pairing.skipCount }, (_, i) => ({ kind: pairing.skipKindOf(i), time: pairing.skipTime[i] }))
      expect(skips.sort((a, b) => a.time - b.time || a.kind.localeCompare(b.kind))).toEqual([...expected.errors].sort((a, b) => a.time - b.time || a.kind.localeCompare(b.kind)))
    }
  })

  it('merges several runs into their sorted union before pairing', () => {
    const random = seeded(11)
    const pairing = new RowPairing()
    for (let round = 0; round < 100; round++) {
      const runs = Array.from({ length: 1 + Math.floor(random() * 5) }, () => Array.from({ length: Math.floor(random() * 8) }, () => Math.floor(random() * 50)).sort((a, b) => a - b))
      const ends = Array.from({ length: Math.floor(random() * 20) }, () => Math.floor(random() * 50)).sort((a, b) => a - b)
      pairing.pair(runs.map(runOf), [runOf(ends)])
      const union = runs.flat().sort((a, b) => a - b)
      expect(Array.from(pairing.starts.subarray(0, pairing.startCount))).toEqual(union)
      expect(Array.from(pairing.pairs.subarray(0, pairing.pairCount * 2))).toEqual(oracle(union, ends).pairs)
    }
  })
})

/**
 * One stimulus: Video-0 and Video-1 mark a video, Click is an instant.
 * Participants P0 and P1 are one person (Anna) when `joined`.
 */
function study(joined = false) {
  const engine = makeTestEngine([], {
    eventData: [[
      ['Video-0', 'Video-0', '#111111'],
      ['Video-1', 'Video-1', '#222222'],
      ['Click', 'Click', '#333333'],
    ]],
    events: [[
      [[10, 0, 100, 0], [200, 0]],
      [[20, 0], [50, 0, 210, 0]],
      [[30, 0, 300, 0], [400, 0]],
    ]],
    stimuli: [['S0']],
    participants: joined ? [['P0', 'Anna'], ['P1', 'Anna']] : [['P0'], ['P1']],
  })
  const bus = new WorkspaceCommandBus({ engine, errorService: { report: vi.fn() }, grid: createMockGridStore([]), toastState: { addSuccess: vi.fn(), remove: vi.fn() } })
  const library = new EventLibraryData(engine, bus)
  return { engine, bus, library }
}

function meta(engine: DataEngine) {
  const m = engine.metadata
  if (!m) throw new Error('no dataset')
  return m
}

/** A channel item's occurrences per participant item, by name. */
function made(engine: DataEngine, name: string): number[][] {
  const m = meta(engine)
  const item = m.channels.itemNamed(name)
  return Array.from(m.participants.order, p => Array.from(engine.events?.occurrences(0, item, p) ?? []))
}

const partOf = (engine: DataEngine, name: string) => meta(engine).channels.partsOf(meta(engine).channels.itemNamed(name))[0]

describe('the engine derives interval channels from their recipes', () => {
  it('Create carries the recipe; added events grow the channel with no action', () => {
    const { engine, library } = study()
    expect(library.apply({ kind: 'create-intervals', drafts: [{ name: 'Video', startName: 'Video-0', endName: 'Video-1' }] }).ok).toBe(true)
    expect(made(engine, 'Video')).toEqual([[10, 10], [200, 10]])
    // P0's second start has no end, P1's first end no start: two skipped.
    expect(engine.intervals.skipped(partOf(engine, 'Video'), null)).toBe(2)
    expect(library.madeFrom(meta(engine).channels.itemNamed('Video'), null)).toEqual({ lines: ['Video-0 to Video-1'], skipped: 2 })
    addOccurrences(engine, 0, partOf(engine, 'Video-1'), [[20, 0, 150, 0], [210, 0]])
    expect(made(engine, 'Video')).toEqual([[10, 10, 100, 50], [200, 10]])
    expect(engine.intervals.skipped(partOf(engine, 'Video'), null)).toBe(0)
  })

  it('renaming a source keeps the channel; Undo and Redo re-derive it', () => {
    const { engine, library, bus } = study()
    library.apply({ kind: 'create-intervals', drafts: [{ name: 'Video', startName: 'Video-0', endName: 'Video-1' }] })
    const video = partOf(engine, 'Video')
    expect(library.apply({ kind: 'rename', id: meta(engine).channels.itemNamed('Video-0'), to: 'Clip start' }).ok).toBe(true)
    expect(meta(engine).intervalRecipes.get(video)).toEqual({ start: 'Clip start', end: 'Video-1' })
    expect(made(engine, 'Video')).toEqual([[10, 10], [200, 10]])
    library.history.undo()
    expect(meta(engine).intervalRecipes.get(video)).toEqual({ start: 'Video-0', end: 'Video-1' })
    library.history.undo()
    expect(meta(engine).channels.itemNamed('Video')).toBe(NONE)
    expect(meta(engine).intervalRecipes.size).toBe(0)
    library.history.redo()
    expect(made(engine, 'Video')).toEqual([[10, 10], [200, 10]])
  })

  it('a join carries the recipe to the joined name', () => {
    const { engine, library } = study()
    library.apply({ kind: 'create-intervals', drafts: [{ name: 'Video', startName: 'Video-0', endName: 'Video-1' }] })
    library.apply({ kind: 'join', ids: [meta(engine).channels.itemNamed('Video-1')], into: meta(engine).channels.itemNamed('Click') })
    expect(library.madeFrom(meta(engine).channels.itemNamed('Video'), null)?.lines).toEqual(['Video-0 to Click'])
  })

  it('refuses a join that would make a channel from itself', () => {
    const { engine, library, bus } = study()
    library.apply({ kind: 'create-intervals', drafts: [{ name: 'Video', startName: 'Video-0', endName: 'Video-1' }] })
    library.apply({ kind: 'create-intervals', drafts: [{ name: 'After video', startName: 'Video', endName: 'Click' }] })
    const head = bus.history.head
    const channels = meta(engine).channels
    expect(library.apply({ kind: 'join', ids: [channels.itemNamed('Video')], into: channels.itemNamed('After video') })).toEqual({ ok: false, reason: 'After video would be made from itself.' })
    expect(bus.history.head).toBe(head)
  })

  it('re-derives dependants in order: a channel made from a made channel follows', () => {
    const { engine, library } = study()
    library.apply({ kind: 'create-intervals', drafts: [{ name: 'Video', startName: 'Video-0', endName: 'Video-1' }] })
    library.apply({ kind: 'create-intervals', drafts: [{ name: 'After video', startName: 'Video', endName: 'Click' }] })
    expect(made(engine, 'After video')).toEqual([[10, 20], [200, 200]])
    addOccurrences(engine, 0, partOf(engine, 'Video-0'), [[5, 0], [190, 0]])
    expect(made(engine, 'Video')).toEqual([[5, 15], [190, 20]])
    expect(made(engine, 'After video')).toEqual([[5, 25], [190, 210]])
  })

  it('previews the count Create commits, for joined participants', () => {
    const { engine, library } = study(true)
    const drafts = [{ name: 'Video', startName: 'Video-0', endName: 'Video-1' }]
    const [preview] = previewIntervalDrafts(engine, drafts)
    library.apply({ kind: 'create-intervals', drafts })
    const committed = made(engine, 'Video').reduce((n, run) => n + run.length / 2, 0)
    expect(preview.pairedCount).toBe(committed)
    expect(preview.skippedCount).toBe(engine.intervals.skipped(partOf(engine, 'Video'), null))
  })

  it('leaves a made pair out of a second Create', () => {
    const { engine, library } = study()
    library.apply({ kind: 'create-intervals', drafts: [{ name: 'Video', startName: 'Video-0', endName: 'Video-1' }] })
    expect(previewIntervalDrafts(engine, [{ name: 'Again', startName: 'Video-0', endName: 'Video-1' }])[0].madeAs).toBe('Video')
    expect(recipesOfItem(meta(engine).channels, meta(engine).intervalRecipes, meta(engine).channels.itemNamed('Video'))).toHaveLength(1)
  })
})

describe('a version 6 interval channel', () => {
  const v6 = (videoOccurrences: number[]) => ({
    version: 6,
    data: {
      stimuli: { data: [['S1', 'S1']], orderVector: [0] },
      participants: { data: [['P01', 'P01'], ['P02', 'P02']], orderVector: [0, 1] },
      participantsSelections: [],
      categories: { data: [['Fixation', 'Fixation', '#000000']], orderVector: [0] },
      noAoiTreatment: { color: '#cbd5e1', displayedName: 'No AOI' },
      isOrdinalOnly: false,
      metricInstances: [],
      aois: { data: [[]], orderVector: [[]] },
      segments: [[[[0, 100, 0]], [[0, 100, 0]]]],
      eventData: {
        data: [[['Video-0', 'Video-0', '#111111'], ['Video-1', 'Video-1', '#222222'], ['Video', 'Video', '#333333', 'interval']]],
        orderVector: [[0, 1, 2]],
        events: [[[[10, 0, 100, 0], [200, 0]], [[20, 0], [210, 0]], [videoOccurrences, [200, 10]]]],
      },
    },
    gridItems: [],
    fileMetadata: null,
  })

  it('becomes a recipe when its start and end events remake it exactly, with identical counts', () => {
    const opened = processJsonFileWithGrid(JSON.stringify(v6([10, 10])))
    const { channels, intervalRecipes } = opened.data
    const video = channels.partsOf(channels.itemNamed('Video'))[0]
    expect(channels.partKind[video]).toBe(CHANNEL_INTERVAL)
    expect(intervalRecipes.get(video)).toEqual({ start: 'Video-0', end: 'Video-1' })
    const engine = new DataEngine()
    engine.loadDataset(opened.data)
    expect(made(engine, 'Video')).toEqual([[10, 10], [200, 10]])
    expect(opened.warnings ?? []).not.toEqual(expect.arrayContaining([expect.stringContaining('keeps its saved occurrences')]))
  })

  it('stays frozen as imported durations when they do not', () => {
    const opened = processJsonFileWithGrid(JSON.stringify(v6([10, 10, 100, 5])))
    const { channels, intervalRecipes } = opened.data
    expect(intervalRecipes.size).toBe(0)
    const engine = new DataEngine()
    engine.loadDataset(opened.data)
    const item = channels.itemNamed('Video')
    expect(Array.from(engine.events?.occurrences(0, item, 0) ?? [])).toEqual([10, 10, 100, 5])
    expect(opened.warnings ?? []).toEqual(expect.arrayContaining([expect.stringContaining('Video keeps its saved occurrences')]))
  })
})
