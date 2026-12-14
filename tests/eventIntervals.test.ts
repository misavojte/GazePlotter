/**
 * Interval channels: the strict-alternation pairing algorithm (every error
 * kind, the keep-first policy, both tie-breaks), suffix-pair detection and
 * proposals, draft previews (counts, errors, name rules), Create intervals
 * and its removal as one library.put each carrying the recipe and no
 * occurrence (sources kept, the item appended, occurrences derived per
 * stimulus row, undo exact), and the Create-intervals step's inclusion rules.
 */

import { describe, expect, test } from 'vitest'
import { planIntervalChannels, planIntervalRemoval, previewIntervalDrafts } from '$lib/data/engine/eventIntervals'
import { detectSuffixPair, proposePairsBySuffix, recipesBefore, RowPairing, type IntervalChange } from '$lib/data/events/intervals'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { inversePatch } from '$lib/data/parts/table'
import { CHANNEL_INTERVAL } from '$lib/data/libraries'
import type { IntervalDraftPreview } from '$lib/data/engine/eventIntervals'
import { makeTestEngine } from './helpers/testEngine'
import {
  defaultManualName,
  reconcileDraftRows,
  rowIncludable,
} from '$lib/data/library/intervalDrafts'

// Occurrence buffers live in the engine's binary reader, not metadata.
const engineWith = (eventData: { data: string[][][]; events: number[][][][] }) =>
  makeTestEngine([], {
    eventData: eventData.data,
    events: eventData.events,
    stimuli: eventData.data.map((_, i) => [`S${i}`]),
    participants: [['P0'], ['P1']],
  })

/** The change, which must plan. */
function planned(change: IntervalChange): Extract<IntervalChange, { ok: true }> {
  if (!change.ok) throw new Error(change.reason)
  return change
}

/** Applies a planned change as library.put does; returns its undo. */
function apply(engine: DataEngine, change: Extract<IntervalChange, { ok: true }>): () => void {
  const meta = engine.metadata
  if (!meta) throw new Error('no dataset')
  const back = recipesBefore(meta.intervalRecipes, change.recipes)
  const inverse = inversePatch(meta.channels, change.patch)
  engine.applyLibrary('channels', change.patch, change.recipes)
  return () => engine.applyLibrary('channels', inverse, back)
}

/** Plans and applies Create; the engine derives the occurrences. */
const create = (engine: DataEngine, startName: string, endName: string, name = 'AB') => apply(engine, planned(planIntervalChannels(engine, [{ name, startName, endName }])))

function channelsOf(engine: DataEngine) {
  const meta = engine.metadata
  if (!meta) throw new Error('no dataset')
  return meta.channels
}

/** A channel item's occurrences for (stimulus, participant), by name. */
function occurrencesOf(engine: DataEngine, name: string, stimulus: number, participant: number): number[] {
  const id = engine.metadata?.channels.itemNamed(name) ?? -1
  return Array.from(engine.events?.occurrences(stimulus, id, participant) ?? [])
}

/** One row's start and end onsets paired: the pairs as [start, end] times and the skipped onsets. */
function paired(starts: number[], ends: number[]) {
  const pairing = new RowPairing()
  pairing.pair([starts.flatMap(t => [t, 0])], [ends.flatMap(t => [t, 0])])
  return {
    pairs: Array.from({ length: pairing.pairCount }, (_, i) => [pairing.pairs[i * 2], pairing.pairs[i * 2 + 1]]),
    errors: Array.from({ length: pairing.skipCount }, (_, i) => ({ kind: pairing.skipKindOf(i), time: pairing.skipTime[i] })),
  }
}

describe('RowPairing: strict alternation', () => {
  test('pairs a single clean interval', () => {
    expect(paired([1000], [2000])).toEqual({
      pairs: [[1000, 2000]],
      errors: [],
    })
  })

  test('pairs sequential intervals in order', () => {
    expect(paired([1000, 3000], [2000, 4000])).toEqual({
      pairs: [
        [1000, 2000],
        [3000, 4000],
      ],
      errors: [],
    })
  })

  test('pairs nothing when both streams are empty', () => {
    expect(paired([], [])).toEqual({ pairs: [], errors: [] })
  })

  test('double-start keeps the first open and reports the offender once', () => {
    expect(paired([1000, 1500], [2000])).toEqual({
      pairs: [[1000, 2000]],
      errors: [{ kind: 'double-start', time: 1500 }],
    })
  })

  test('reports an end with no open start as an orphan', () => {
    expect(paired([], [1000])).toEqual({
      pairs: [],
      errors: [{ kind: 'orphan-end', time: 1000 }],
    })
  })

  test('reports a start that never closes as unclosed', () => {
    expect(paired([1000], [])).toEqual({
      pairs: [],
      errors: [{ kind: 'unclosed-start', time: 1000 }],
    })
  })

  test('an early end and a late start produce both error kinds', () => {
    expect(paired([1000], [500])).toEqual({
      pairs: [],
      errors: [
        { kind: 'orphan-end', time: 500 },
        { kind: 'unclosed-start', time: 1000 },
      ],
    })
  })

  test('tie while open: the end closes first (back-to-back intervals)', () => {
    expect(paired([1000, 2000], [2000, 3000])).toEqual({
      pairs: [
        [1000, 2000],
        [2000, 3000],
      ],
      errors: [],
    })
  })

  test('tie while closed: the start opens first (zero-length interval)', () => {
    expect(paired([1000], [1000])).toEqual({
      pairs: [[1000, 1000]],
      errors: [],
    })
  })
})

describe('detectSuffixPair', () => {
  test('detects numeric suffix conventions among noise', () => {
    expect(
      detectSuffixPair([
        'task-0',
        'task-1',
        'music-0',
        'music-1',
        'phase-0',
        'phase-1',
        'Click',
        'Annotation',
      ])
    ).toEqual({ startSuffix: '-0', endSuffix: '-1' })
  })

  test('detects word suffix conventions', () => {
    expect(
      detectSuffixPair(['music start', 'music end', 'task start', 'task end'])
    ).toEqual({ startSuffix: ' start', endSuffix: ' end' })
  })

  test('detects underscore conventions', () => {
    expect(
      detectSuffixPair(['a_start', 'a_end', 'b_start', 'b_end'])
    ).toEqual({ startSuffix: '_start', endSuffix: '_end' })
  })

  test('a single matching pair is not enough to call it a convention', () => {
    expect(detectSuffixPair(['task-0', 'task-1', 'Click'])).toBeNull()
  })

  test('no convention yields null', () => {
    expect(detectSuffixPair(['Click', 'Annotation', 'Stray'])).toBeNull()
  })

  test('onsets orient the direction when end channels enumerate first', () => {
    // Without onsets the enumeration order would win and propose -1/-0.
    const onsets = new Map([
      ['task-0', 100],
      ['task-1', 900],
      ['music-0', 1200],
      ['music-1', 2000],
    ])
    expect(
      detectSuffixPair(['task-1', 'task-0', 'music-1', 'music-0'], onsets)
    ).toEqual({ startSuffix: '-0', endSuffix: '-1' })
  })

  test('onset voting flips the direction when the data says so', () => {
    // Enumeration suggests -0 starts, but every -1 occurrence comes first.
    const onsets = new Map([
      ['task-0', 900],
      ['task-1', 100],
      ['music-0', 2000],
      ['music-1', 1200],
    ])
    expect(
      detectSuffixPair(['task-0', 'task-1', 'music-0', 'music-1'], onsets)
    ).toEqual({ startSuffix: '-1', endSuffix: '-0' })
  })

  test('stems without onsets abstain from the direction vote', () => {
    // task has no occurrences (Infinity on both sides) — music decides.
    const onsets = new Map([
      ['task-0', Infinity],
      ['task-1', Infinity],
      ['music-0', 100],
      ['music-1', 500],
    ])
    expect(
      detectSuffixPair(['task-1', 'task-0', 'music-1', 'music-0'], onsets)
    ).toEqual({ startSuffix: '-0', endSuffix: '-1' })
  })
})

describe('proposePairsBySuffix', () => {
  const NAMES = [
    'task-0',
    'task-1',
    'music-0',
    'music-1',
    'baseline-0',
    'distractor-1',
    'Click',
  ]

  test('proposes one draft per fully matched stem, named by the stem', () => {
    const { proposals } = proposePairsBySuffix(NAMES, '-0', '-1')
    expect(proposals).toEqual([
      { name: 'task', startName: 'task-0', endName: 'task-1' },
      { name: 'music', startName: 'music-0', endName: 'music-1' },
    ])
  })

  test('reports one-sided matches instead of silently dropping them', () => {
    const { oneSided } = proposePairsBySuffix(NAMES, '-0', '-1')
    expect(oneSided).toEqual(['baseline-0', 'distractor-1'])
  })

  test('empty or identical suffixes propose nothing', () => {
    expect(proposePairsBySuffix(NAMES, '', '-1').proposals).toEqual([])
    expect(proposePairsBySuffix(NAMES, '-0', '-0').proposals).toEqual([])
  })
})

describe('previewIntervalDrafts', () => {
  const engine = () =>
    engineWith({
      data: [
        [
          ['A-0', 'A-0', '#aa0000'],
          ['A-1', 'A-1', '#00aa00'],
          ['B-0', 'B-0', '#888888'],
        ],
        [
          ['A-0', 'A-0', '#aa0000'],
          ['A-1', 'A-1', '#00aa00'],
        ],
      ],
      events: [
        [
          // S0: P0 has two clean A intervals; P1 one.
          [
            [10, 0, 50, 0],
            [5, 0],
          ],
          [
            [30, 0, 70, 0],
            [25, 0],
          ],
          [[100, 0], []],
        ],
        [
          // S1: P0 has an unclosed A start.
          [[200, 0]],
          [[]],
        ],
      ],
    })

  test('counts paired intervals across stimuli and participants', () => {
    const [preview] = previewIntervalDrafts(engine(), [
      { name: 'A', startName: 'A-0', endName: 'A-1' },
    ])
    expect(preview.pairedCount).toBe(3)
    expect(preview.skippedCount).toBe(1)
    expect(preview.errors).toEqual([
      {
        startChannel: 'A-0',
        endChannel: 'A-1',
        stimulus: 'S1',
        participant: 'P0',
        kind: 'unclosed-start',
        timeMs: 200,
      },
    ])
    expect(preview.nameError).toBeUndefined()
  })

  test('flags empty names, collisions with existing channels, and duplicates', () => {
    const previews = previewIntervalDrafts(engine(), [
      { name: '', startName: 'A-0', endName: 'A-1' },
      { name: 'B-0', startName: 'A-0', endName: 'A-1' },
      { name: 'same', startName: 'A-0', endName: 'A-1' },
      { name: 'same', startName: 'B-0', endName: 'A-1' },
    ])
    expect(previews[0].nameError).toMatch(/Name the new event/)
    expect(previews[1].nameError).toMatch(/already exists/)
    expect(previews[2].nameError).toMatch(/another pair/)
    expect(previews[3].nameError).toMatch(/another pair/)
  })
})

describe('planIntervalChannels', () => {
  const startEnd = () =>
    engineWith({
      data: [
        [
          ['music-0', 'music-0', '#aa0000'],
          ['Click', 'Click', '#888888'],
          ['music-1', 'music-1', '#00aa00'],
        ],
      ],
      events: [
        [
          [
            [30, 0, 120, 0],
            [10, 0],
          ],
          [[55, 0], []],
          [
            [90, 0, 180, 0],
            [40, 0],
          ],
        ],
      ],
    })

  test('adds an interval part and its item, in the start channel colour, after the others; sources intact', () => {
    const engine = startEnd()
    apply(engine, planned(planIntervalChannels(engine, [{ name: 'music', startName: 'music-0', endName: 'music-1' }])))
    const channels = channelsOf(engine)
    expect(Array.from(channels.order, id => channels.itemName[id])).toEqual(['music-0', 'Click', 'music-1', 'music'])
    const item = channels.itemNamed('music')
    expect(channels.itemColor[item]).toBe('#aa0000')
    expect(channels.partsOf(item).map(p => [channels.partKind[p], channels.partName[p]])).toEqual([[CHANNEL_INTERVAL, 'music']])
    expect(occurrencesOf(engine, 'music', 0, 0)).toEqual([30, 60, 120, 60])
    expect(occurrencesOf(engine, 'music', 0, 1)).toEqual([10, 30])
    expect(occurrencesOf(engine, 'Click', 0, 0)).toEqual([55, 0])
    expect(occurrencesOf(engine, 'music-0', 0, 0)).toEqual([30, 0, 120, 0])
  })

  test('undo takes the part, the item and the occurrences back exactly', () => {
    const engine = startEnd()
    const before = channelsOf(engine)
    const undo = apply(engine, planned(planIntervalChannels(engine, [{ name: 'music', startName: 'music-0', endName: 'music-1' }])))
    undo()
    const after = channelsOf(engine)
    expect(Array.from(after.order)).toEqual(Array.from(before.order))
    expect(after.isPart(3)).toBe(false)
    expect(engine.getEventReader().channelCount(0)).toBe(3)
    expect(after.itemNamed('music')).toBe(-1 >>> 0)
  })

  test('lenient by construction: clean intervals survive an unclosed start', () => {
    const engine = engineWith({
      data: [
        [
          ['A', 'A', '#888888'],
          ['B', 'B', '#888888'],
        ],
      ],
      // P0: 10→20 pairs cleanly, 50 never closes.
      events: [[[[10, 0, 50, 0]], [[20, 0]]]],
    })
    create(engine, 'A', 'B')
    expect(occurrencesOf(engine, 'AB', 0, 0)).toEqual([10, 10])
    expect(engine.intervals.skipped(channelsOf(engine).partsOf(channelsOf(engine).itemNamed('AB'))[0], null)).toBe(1)
  })

  test('sorts unsorted buffers and pairs onsets of duration-bearing channels', () => {
    const engine = engineWith({
      data: [
        [
          ['A', 'A', '#888888'],
          ['B', 'B', '#888888'],
        ],
      ],
      // A carries durations (a previous derivation): its ONSETS pair.
      events: [[[[120, 5, 30, 5]], [[180, 0, 90, 0]]]],
    })
    create(engine, 'A', 'B')
    expect(occurrencesOf(engine, 'AB', 0, 0)).toEqual([30, 60, 120, 60])
  })

  test('covers every stimulus where a source exists, skips uninvolved ones', () => {
    const engine = engineWith({
      data: [
        [
          ['A', 'A', '#888888'],
          ['B', 'B', '#888888'],
        ],
        [['Other', 'Other', '#888888']],
        // Start-only stimulus: the derived channel still appears (empty).
        [['A', 'A', '#888888']],
      ],
      events: [[[[10, 0]], [[20, 0]]], [[[5, 0]]], [[[]]]],
    })
    create(engine, 'A', 'B')
    const part = channelsOf(engine).partsOf(channelsOf(engine).itemNamed('AB'))[0]
    const reader = engine.getEventReader()
    expect([0, 1, 2].map(s => reader.channelOf(s, part) >= 0)).toEqual([true, false, false])
    expect(occurrencesOf(engine, 'AB', 0, 0)).toEqual([10, 10])
  })

  test('a joined start item gathers all of its parts on a row', () => {
    const engine = engineWith({
      data: [
        [
          ['A1', 'A', '#888888'],
          ['A2', 'A', '#888888'],
          ['B', 'B', '#888888'],
        ],
      ],
      events: [[[[10, 0]], [[30, 0]], [[20, 0, 40, 0]]]],
    })
    create(engine, 'A', 'B')
    expect(occurrencesOf(engine, 'AB', 0, 0)).toEqual([10, 10, 30, 10])
  })

  test('carries the recipe and no occurrence, lands on the new channel', () => {
    const engine = startEnd()
    const change = planned(planIntervalChannels(engine, [{ name: 'music', startName: 'music-0', endName: 'music-1' }]))
    expect(change.recipes).toEqual([{ part: 3, recipe: { start: 'music-0', end: 'music-1' } }])
    expect('occurrences' in change).toBe(false)
    expect(change.focus).toBe(3)
  })

  test('refuses a pair already made, naming its channel', () => {
    const engine = startEnd()
    create(engine, 'music-0', 'music-1', 'music')
    expect(planIntervalChannels(engine, [{ name: 'again', startName: 'music-0', endName: 'music-1' }])).toEqual({ ok: false, reason: 'music-0 to music-1 is already made as music.' })
  })

  test('refuses an empty, taken or doubled name, and a draft with no interval', () => {
    expect(planIntervalChannels(startEnd(), [{ name: ' ', startName: 'music-0', endName: 'music-1' }])).toEqual({ ok: false, reason: 'Name the new event.' })
    expect(planIntervalChannels(startEnd(), [{ name: 'Click', startName: 'music-0', endName: 'music-1' }]).ok).toBe(false)
    expect(
      planIntervalChannels(startEnd(), [
        { name: 'x', startName: 'music-0', endName: 'music-1' },
        { name: 'x', startName: 'Click', endName: 'music-1' },
      ]).ok
    ).toBe(false)
    expect(planIntervalChannels(startEnd(), [{ name: 'y', startName: 'Nope', endName: 'Gone' }])).toEqual({ ok: false, reason: 'y has no occurrence.' })
    expect(planIntervalChannels(startEnd(), [])).toEqual({ ok: false, reason: 'Pick at least one pair.' })
  })
})

describe('planIntervalRemoval', () => {
  const derived = () => {
    const engine = engineWith({
      data: [
        [
          ['A', 'A', '#888888'],
          ['B', 'B', '#888888'],
        ],
        [
          ['A', 'A', '#888888'],
          ['B', 'B', '#888888'],
        ],
      ],
      events: [[[[10, 0]], [[20, 0]]], [[[5, 0]], [[8, 0]]]],
    })
    apply(engine, planned(planIntervalChannels(engine, [{ name: 'AB', startName: 'A', endName: 'B' }])))
    return engine
  }

  test('takes the interval part, its item and its occurrences away on every stimulus; undo brings them back', () => {
    const engine = derived()
    const undo = apply(engine, planned(planIntervalRemoval(engine, channelsOf(engine).itemNamed('AB'))))
    const channels = channelsOf(engine)
    expect(Array.from(channels.order, id => channels.itemName[id])).toEqual(['A', 'B'])
    expect(engine.getEventReader().channelCount(0)).toBe(2)
    expect(engine.getEventReader().channelCount(1)).toBe(2)
    undo()
    expect(occurrencesOf(engine, 'AB', 0, 0)).toEqual([10, 10])
    expect(occurrencesOf(engine, 'AB', 1, 0)).toEqual([5, 3])
  })

  test('an imported channel is never taken away', () => {
    const engine = derived()
    expect(planIntervalRemoval(engine, channelsOf(engine).itemNamed('A')).ok).toBe(false)
  })
})

describe('Create-intervals step rules', () => {
  const preview = (
    overrides: Partial<IntervalDraftPreview>
  ): IntervalDraftPreview => ({
    draft: { name: 'x', startName: 'a', endName: 'b' },
    pairedCount: 5,
    skippedCount: 0,
    errors: [],
    madeAs: null,
    ...overrides,
  })

  test('rowIncludable: clean rows are includable under both policies', () => {
    expect(rowIncludable(preview({}), 'skip')).toBe(true)
    expect(rowIncludable(preview({}), 'lenient')).toBe(true)
  })

  test('rowIncludable: rows with skips need the lenient policy', () => {
    expect(rowIncludable(preview({ skippedCount: 2 }), 'skip')).toBe(false)
    expect(rowIncludable(preview({ skippedCount: 2 }), 'lenient')).toBe(true)
  })

  test('rowIncludable: name errors and zero pairings always exclude', () => {
    expect(rowIncludable(preview({ nameError: 'taken' }), 'lenient')).toBe(
      false
    )
    expect(rowIncludable(preview({ pairedCount: 0 }), 'lenient')).toBe(false)
  })

  test('reconcileDraftRows replaces pattern rows and keeps manual ones', () => {
    const manual = {
      draft: { name: 'm', startName: 'a', endName: 'b' },
      origin: 'manual' as const,
      checked: true,
    }
    const stale = {
      draft: { name: 'old', startName: 'old-0', endName: 'old-1' },
      origin: 'pattern' as const,
      checked: false,
    }
    const next = reconcileDraftRows(
      [stale, manual],
      [{ name: 'new', startName: 'new-0', endName: 'new-1' }]
    )
    expect(next).toEqual([
      {
        draft: { name: 'new', startName: 'new-0', endName: 'new-1' },
        origin: 'pattern',
        checked: true,
      },
      manual,
    ])
  })

  test('defaultManualName trims the common prefix of separators', () => {
    expect(defaultManualName('music start', 'music end')).toBe('music')
    expect(defaultManualName('task-0', 'task-1')).toBe('task')
    expect(defaultManualName('phase_begin', 'phase_finish')).toBe('phase')
    expect(defaultManualName('Click', 'Done')).toBe('ClickDoneInt')
  })

  test('defaultManualName picks a word from each when the prefix is missing or taken', () => {
    const taken = new Set(['Cartography visible', 'Remote sensing visible', 'Video', 'VideoInt'])
    const isTaken = (name: string) => taken.has(name)
    expect(defaultManualName('Cartography visible', 'Remote sensing visible', isTaken)).toBe('CartographyRemoteInt')
    expect(defaultManualName('Video', 'Video end', isTaken)).toBe('VideoInt2')
    expect(defaultManualName('Photogrammetry on', 'x', isTaken)).toBe('PhotogrammetXInt')
  })
})
