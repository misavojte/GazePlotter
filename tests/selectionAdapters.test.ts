import { filePart, setGroups } from './helpers/aoiTable'
import { describe, expect, it } from 'vitest'
import { makeTestEngine } from './helpers/testEngine'
import {
  getAois,
  resolveAoiSelectionVisibleIds,
  getSelectedEventChannels,
  resolveCategorySelectionMemberIds,
} from '../src/lib/data/engine'
import { buildAoiSlots } from '../src/lib/metrics/core/aoiSlots'
import { countsIn, type ItemSlots } from '../src/lib/data/hits/rowHits'
import { transformDataToScarfPlot } from '../src/lib/plots/scarf/core/transformer'
import type { ScarfPlotSettings } from '../src/lib/plots/scarf/types'
import {
  FIXATION_CATEGORY_ID,
  seededCategoriesSelection,
  seededEventsSelection,
  type StoredSelection,
} from '../src/lib/data/types'

// ============================================================================
// Shared Test Fixtures & Engine Builders
// ============================================================================
const STIM = 1
const SCARF_SETTINGS: ScarfPlotSettings = {
  stimulusId: STIM,
  timeline: 'absolute',
}

/** Stimulus 1, participant 0: fixation on AOI 1, then saccade, then blink. */
const SEGMENTS = [[], [[[0, 100, 0, 1], [100, 150, 1], [150, 200, 2]]]]

const THREE_CATEGORIES = [
  ['Fixation', 'Fixation', '#000000'],
  ['Saccade', 'Saccade', '#111111'],
  ['Blink', 'Blink', '#222222'],
]

// ============================================================================
// 1. AOI Selection Tests (aoiSelection)
// ============================================================================
describe('AOI selection (reduced alphabet)', () => {
  const withSelection = (selections: StoredSelection<string>[]) => {
    const engine = makeTestEngine([[], [[[0, 100, 0, 1]], [[0, 100, 0, 2]]]], {
    })
    setGroups(engine, selections)
    return engine
  }

  it('unset / 0 / unknown returns the base list BY REFERENCE (byte-identical)', () => {
    const engine = withSelection([{ id: 1, name: 'Faces', members: ['AOI 1'] }])
    const e = engine
    const base = getAois(e, STIM)
    expect(base.map(a => a.name)).toEqual(['AOI 1', 'AOI 2'])
    expect(getAois(e, STIM, 0)).toBe(base)
    expect(getAois(e, STIM, undefined)).toBe(base)
    expect(getAois(e, STIM, 999)).toBe(base)
  })

  it('a selection narrows getAois to its members (by displayed name)', () => {
    const engine = withSelection([{ id: 1, name: 'Faces', members: ['AOI 1'] }])
    const narrowed = getAois(engine, STIM, 1)
    expect(narrowed.map(a => a.name)).toEqual(['AOI 1'])
  })

  it('resolveAoiSelectionVisibleIds returns the kept logical ids (null for All)', () => {
    const engine = withSelection([{ id: 1, name: 'Faces', members: ['AOI 1'] }])
    const e = engine
    expect(resolveAoiSelectionVisibleIds(e, STIM, 0)).toBeNull()
    // AOIs by catalog slot: AOI 1 is slot 0, AOI 2 slot 1.
    const keep = resolveAoiSelectionVisibleIds(e, STIM, 1)!
    expect(keep.has(0)).toBe(true)
    expect(keep.has(1)).toBe(false)
  })

  it('buildAoiSlots drops out-of-selection raw AOIs to slot -1 (→ no-AOI in the scan)', () => {
    const engine = withSelection([{ id: 1, name: 'Faces', members: ['AOI 1'] }])
    const e = engine
    const base = buildAoiSlots(e, STIM)!
    // Items are parts: one per vendor string.
    const aois = e.metadata?.aois
    if (!aois) throw new Error('no metadata')
    const [one, two] = ['AOI 1', 'AOI 2'].map(name => filePart(aois, name))
    const runOf = (m: ItemSlots, item: number) => m.start[item + 1] - m.start[item]
    expect(runOf(base.itemToSlot, one)).toBe(1)
    expect(runOf(base.itemToSlot, two)).toBe(1)

    const narrowed = buildAoiSlots(e, STIM, 1)!
    expect(countsIn(narrowed.itemToSlot, one, 0)).toBe(true)
    expect(runOf(narrowed.itemToSlot, two)).toBe(0)
    expect(narrowed.noAoiSlot).toBe(1)

    expect(buildAoiSlots(e, STIM, 0)).toBe(base)
  })

  it('two selections resolving to the same visible set share one slot layout', () => {
    const engine = withSelection([
      { id: 1, name: 'A', members: ['AOI 1'] },
      { id: 2, name: 'B', members: ['AOI 1'] },
    ])
    const e = engine
    expect(getAois(e, STIM, 2)).toBe(getAois(e, STIM, 1))
    expect(buildAoiSlots(e, STIM, 2)).toBe(buildAoiSlots(e, STIM, 1))
  })
})

// ============================================================================
// 2. Eye-Movement Category & Event Selection Tests (categoryEventSelection)
// ============================================================================
const makeScarfEngine = (
  categories: string[][],
  categoriesSelections: StoredSelection<number>[]
) => {
  return makeTestEngine(SEGMENTS, {
    categories,
    categoriesSelections,
  })
}

const makeEventEngine = (eventsSelections: StoredSelection<string>[]) => {
  return makeTestEngine(SEGMENTS, {
    eventData: [
      [],
      [
        ['ch1', 'Channel 1', '#111111'],
        ['ch2', 'Channel 2', '#222222'],
        ['ch3', 'Channel 2', '#333333'],
      ],
    ],
    events: [[], [[[1, 0]], [[2, 0]], [[3, 0]]]],
    eventsSelections,
  })
}

describe('eye-movement-type selection (scarf narrowing)', () => {
  it('resolveCategorySelectionMemberIds is null for unset/0/unknown, a Set otherwise', () => {
    const engine = makeScarfEngine(THREE_CATEGORIES, [
      { id: 1, name: 'Saccades', members: [1] },
      { id: 2, name: 'Fixations only', members: [] },
    ])
    expect(resolveCategorySelectionMemberIds(engine, undefined)).toBeNull()
    expect(resolveCategorySelectionMemberIds(engine, 0)).toBeNull()
    expect(resolveCategorySelectionMemberIds(engine, 999)).toBeNull()
    expect(resolveCategorySelectionMemberIds(engine, 1)).toEqual(new Set([1]))
    expect(resolveCategorySelectionMemberIds(engine, 2)).toEqual(new Set())
  })

  it('unset / unknown selection draws every non-fixation category (no narrowing)', () => {
    const engine = makeScarfEngine(THREE_CATEGORIES, [
      { id: 1, name: 'Saccades', members: [1] },
    ])
    for (const categorySelectionId of [undefined, 0, 999]) {
      const data = transformDataToScarfPlot(
        engine, STIM, [0], { ...SCARF_SETTINGS, categorySelectionId },
      )
      expect(data.stylingAndLegend.category.map(c => c.name)).toEqual([
        'Saccade',
        'Blink',
      ])
      // Every non-fixation id is mapped (nothing narrowed away).
      expect(data.gazeSource.categoryStyleIdxMap[1]).toBeGreaterThanOrEqual(0)
      expect(data.gazeSource.categoryStyleIdxMap[2]).toBeGreaterThanOrEqual(0)
    }
  })

  it('a selection without id 0 narrows the categories AND gates the fixation layer', () => {
    const engine = makeScarfEngine(THREE_CATEGORIES, [
      { id: 1, name: 'Saccades', members: [1] },
    ])
    const data = transformDataToScarfPlot(
      engine, STIM, [0], { ...SCARF_SETTINGS, categorySelectionId: 1 },
    )
    expect(data.stylingAndLegend.category.map(c => c.name)).toEqual(['Saccade'])
    // Narrowed-away ids resolve to -1 in the style map (the paint-loop gate).
    expect(data.gazeSource.categoryStyleIdxMap[2]).toBe(-1)
    expect(data.gazeSource.categoryStyleIdxMap[1]).toBeGreaterThanOrEqual(0)
    // Fixation baseline not held → the fixation layer gates all-or-nothing:
    // zero resolved slices for the fixation segment, no
    // 'Fixations' legend group (paint/hover/highlight all read these).
    expect(
      data.gazeSource.resolvedSliceStart[1] - data.gazeSource.resolvedSliceStart[0]
    ).toBe(0)
    expect(data.legendData.groups.map(g => g.title)).not.toContain('Fixations')
  })

  it('a selection holding id 0 keeps the fixation layer drawable', () => {
    const engine = makeScarfEngine(THREE_CATEGORIES, [
      { id: 1, name: 'Fix + saccades', members: [0, 1] },
    ])
    const data = transformDataToScarfPlot(
      engine, STIM, [0], { ...SCARF_SETTINGS, categorySelectionId: 1 },
    )
    expect(
      data.gazeSource.resolvedSliceStart[1] - data.gazeSource.resolvedSliceStart[0]
    ).toBeGreaterThan(0)
    expect(data.legendData.groups.map(g => g.title)).toContain('Fixations')
    expect(data.stylingAndLegend.category.map(c => c.name)).toEqual(['Saccade'])
  })

  it('an EMPTY selection narrows every type away, the fixation layer included', () => {
    const engine = makeScarfEngine(THREE_CATEGORIES, [
      { id: 1, name: 'Nothing', members: [] },
    ])
    const data = transformDataToScarfPlot(
      engine, STIM, [0], { ...SCARF_SETTINGS, categorySelectionId: 1 },
    )
    expect(data.stylingAndLegend.category).toEqual([])
    expect(data.gazeSource.categoryStyleIdxMap[1]).toBe(-1)
    expect(data.gazeSource.categoryStyleIdxMap[2]).toBe(-1)
    expect(data.legendData.groups.map(g => g.title)).not.toContain('Fixations')
  })

  it('the seeded "Just fixations" row keeps the AOI layer and drops every other type', () => {
    const engine = makeScarfEngine(THREE_CATEGORIES, [seededCategoriesSelection(1)])
    expect(resolveCategorySelectionMemberIds(engine, 1)).toEqual(
      new Set([FIXATION_CATEGORY_ID])
    )
    const data = transformDataToScarfPlot(
      engine, STIM, [0], { ...SCARF_SETTINGS, categorySelectionId: 1 },
    )
    // Saccade and Blink drop out of the legend and the paint loop...
    expect(data.stylingAndLegend.category).toEqual([])
    expect(data.gazeSource.categoryStyleIdxMap[1]).toBe(-1)
    expect(data.gazeSource.categoryStyleIdxMap[2]).toBe(-1)
    // ...while the fixation layer survives: AOI slices and the 'Fixations'
    // legend group with No AOI (named 'Outside' by the test engine) stay.
    expect(
      data.gazeSource.resolvedSliceStart[1] - data.gazeSource.resolvedSliceStart[0]
    ).toBeGreaterThan(0)
    expect(data.legendData.groups.map(g => g.title)).toContain('Fixations')
    expect(data.stylingAndLegend.aoi.map(a => a.name)).toEqual([
      'AOI 1',
      'AOI 2',
      'Outside',
    ])
  })

  it('holding ANY member id keeps the whole displayed-name group drawable', () => {
    const engine = makeScarfEngine(
      [
        ['Fixation', 'Fixation', '#000000'],
        ['SaccadeA', 'Saccade', '#111111'],
        ['SaccadeB', 'Saccade', '#222222'],
      ],
      [{ id: 1, name: 'Saccades', members: [1] }]
    )
    const data = transformDataToScarfPlot(
      engine, STIM, [0], { ...SCARF_SETTINGS, categorySelectionId: 1 },
    )
    expect(data.stylingAndLegend.category.map(c => c.name)).toEqual(['Saccade'])
    expect(data.gazeSource.categoryStyleIdxMap[1]).toBeGreaterThanOrEqual(0)
    expect(data.gazeSource.categoryStyleIdxMap[2]).toBeGreaterThanOrEqual(0)
  })
})

describe('event selection (channel narrowing)', () => {
  it('unset / 0 / unknown returns every channel (no narrowing)', () => {
    const engine = makeEventEngine([
      { id: 1, name: 'Focus', members: ['Channel 2'] },
    ])
    for (const id of [undefined, 0, 999]) {
      expect(
        getSelectedEventChannels(engine, STIM, id).map(c => c.name)
      ).toEqual(['Channel 1', 'Channel 2'])
    }
  })

  it('a selection narrows by name (a joined channel is one item)', () => {
    const engine = makeEventEngine([
      { id: 1, name: 'Focus', members: ['Channel 2'] },
    ])
    const narrowed = getSelectedEventChannels(engine, STIM, 1)
    expect(narrowed.map(c => c.name)).toEqual(['Channel 2'])
  })

  it('stale selection names match nothing', () => {
    const engine = makeEventEngine([
      { id: 2, name: 'Gone', members: ['Renamed away'] },
    ])
    expect(getSelectedEventChannels(engine, STIM, 2)).toEqual([])
  })

  it('the seeded "None" row narrows to no channels (events off)', () => {
    const engine = makeEventEngine([seededEventsSelection(1)])
    expect(getSelectedEventChannels(engine, STIM, 1)).toEqual([])
  })
})
