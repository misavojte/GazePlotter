/**
 * The scanpath encoder: displayed-name grouping, the overlap refusal of
 * Scanpath Similarity and the ScanGraph export, and letters that name the
 * same AOIs in any list order (design-notes/audit-2026-12-06/overlap-decision.md).
 *
 * Two raw AOIs sharing a displayed name are ONE logical AOI everywhere, so
 * they must encode to the same letter and fold under `collapsed`. Uses
 * `makeGroupedAoiEngine`, which wires the real AoiGroupReader, so group
 * representative resolution is exercised rather than stubbed — the fixture in
 * `plotTimeRangeBoundary.test.ts` uses distinct AOIs and never reaches it.
 */
import { describe, it, expect } from 'vitest'
import { makeGroupedAoiEngine, makeTestEngine, span } from './helpers/testEngine'
import { wholeRecording } from '../src/lib/data/engine/timeRange'
import { getAois } from '../src/lib/data/engine/selectors/aoiSelectors'
import { buildAoiSlots } from '../src/lib/metrics/core/aoiSlots'
import { collectAllScanpaths } from '../src/lib/metrics/core/scanpathEncoding'
import { aoiLetterIndexOf, NO_AOI_SYMBOL } from '../src/lib/metrics/core/scanpathAlphabet'
import { createDefaultMetricInstances } from '../src/lib/metrics/instances'
import { generateScanGraph } from '../src/lib/data/export/mappers/scangraph'
import { similarityDataFor } from '../src/lib/plots/scanpath-similarity/core/transformer'
import { deriveScanpathSimilarityView } from '../src/lib/plots/scanpath-similarity/core/view'
import type { ScanpathSimilaritySettings } from '../src/lib/plots/scanpath-similarity/types'
import { paletteScale } from '../src/lib/color/scale'
import { OUT_OF_BOUNDS_DEFAULTS } from '../src/lib/plots/shared/outOfBounds'
import { outsideScanpathEngine } from './helpers/outsideScanpath'
import type { NoAoiHandling } from '../src/lib/metrics/core/noAoi'

const STIM = 1

// raw 1 and raw 2 both display as 'Logo', so raw 2 resolves to raw 1's
// representative; raw 3 ('Button') is its own group. Segment rows are
// [start, end, category, ...rawAoiIds], category 0 = fixation.
function groupedEngine() {
  return makeGroupedAoiEngine(
    ['Logo', 'Logo', 'Button'],
    [
      [0, 50, 0, 1],
      [100, 150, 0, 2],
      [200, 250, 0, 3],
    ]
  )
}

const scanpathOf = (engine: ReturnType<typeof groupedEngine>, collapsed: boolean) =>
  collectAllScanpaths(engine, buildAoiSlots(engine, STIM), [0], { collapsed, noAoi: 'keep' }, () => wholeRecording())[0].scanpath

describe('collectAllScanpaths — displayed-name grouping', () => {
  it('same-name raw AOIs encode to the same letter', () => {
    const engine = groupedEngine()
    expect(getAois(engine, STIM).map(a => a.name)).toEqual(['Logo', 'Button'])
    expect(scanpathOf(engine, false)).toBe('AAB')
  })

  it('collapse folds a run that spans the group boundary', () => {
    expect(scanpathOf(groupedEngine(), true)).toBe('AB')
  })
})

// ───────────────────────── the overlap rule ─────────────────────────

// P0's second fixation lies in AOI 1 and AOI 2 at once: the pair shares 1 fixation.
const SHARED = [[], [[[0, 50, 0, 1], [100, 150, 0, 1, 2], [200, 250, 0, 2]]]]
const ONLY_FIRST = 7

function settingsOf(over: Partial<ScanpathSimilaritySettings>): ScanpathSimilaritySettings {
  return {
    stimulusId: STIM,
    metricInstanceIds: ['participantPairSimilarity-lev'],
    view: 'matrix',
    threshold: 0,
    edgePercent: 5,
    minCliqueSize: 2,
    colorScale: paletteScale('blues'),
    stimuliColorValueRanges: [],
    ...OUT_OF_BOUNDS_DEFAULTS,
    ...over,
  }
}

describe('scanpaths refuse shown AOIs that share fixations', () => {
  const engine = makeTestEngine(SHARED, {
    metricInstances: createDefaultMetricInstances(),
    aoiSelections: [{ id: ONLY_FIRST, name: 'Only AOI 1', members: ['AOI 1'] }],
  })

  it('the ScanGraph export refuses with the plots\' text', () => {
    expect(() => generateScanGraph(engine, STIM, { collapsed: false, noAoi: 'keep' })).toThrow(
      new Error('AOI 1 and AOI 2 share 1 fixation.')
    )
  })

  it('Scanpath Similarity refuses in both views, names the pair and offers the passing selection', () => {
    const refusal = {
      message: 'AOI 1 and AOI 2 share 1 fixation. This plot needs one AOI per fixation.',
      steps: ["Pick 'Only AOI 1' in Areas of Interest"],
    }
    const matrix = deriveScanpathSimilarityView(engine, settingsOf({})).input
    expect('placeholder' in matrix ? matrix.placeholder : null).toEqual(refusal)
    const graph = deriveScanpathSimilarityView(engine, settingsOf({ view: 'scangraph' })).input
    expect('refusal' in graph ? graph.refusal : null).toEqual(refusal)
    expect(similarityDataFor(engine, settingsOf({})).refusal).toEqual(refusal)
  })

  it('draws once the selection leaves one of the pair out', () => {
    const data = similarityDataFor(engine, settingsOf({ aoiSelectionId: ONLY_FIRST }))
    expect(data.refusal).toBeUndefined()
    expect(data.size).toBe(1)
    const slots = buildAoiSlots(engine, STIM, ONLY_FIRST)
    expect(collectAllScanpaths(engine, slots, [0], { collapsed: false, noAoi: 'keep' }, () => wholeRecording())[0].scanpath).toBe('AA-')
  })
})

describe('scanpath letters name the same AOIs in any list order', () => {
  // A split fixation is made as in transitionLabels.test.ts: saccade rows
  // carry the labels, so their given spans cover the fixation in part and it
  // gets partial hits on abutting intervals.
  const SACCADE = 1
  const split = (t: number, firstMs: number, first: number, second: number) => [
    [t, t + 100, 0],
    [t, t + firstMs, SACCADE, first],
    [t + firstMs, t + 100, SACCADE, second],
  ]
  const segments = [
    ...split(0, 60, 1, 2), // AOI 1 held longer
    ...split(200, 40, 1, 2), // AOI 2 held longer
    ...split(400, 50, 2, 1), // a tie: AOI 2 entered first
    ...split(600, 50, 1, 2), // a tie: AOI 1 entered first
    [800, 900, 0, 2],
    [900, 910, SACCADE, 1], // AOI 1 for 10 of 100: No AOI held longer
    [900, 1000, 0],
  ].sort((x, y) => x[0] - y[0] || x[2] - y[2])
  const engineIn = (order: number[]) =>
    makeTestEngine([[], [segments]], {
      categories: [['Fixation', 'Fixation', '#000000'], ['Saccade', 'Saccade', '#111111']],
      aoiOrderVector: [[], order],
    })

  it('reordering the AOI list moves no fixation to another AOI', () => {
    const named = (order: number[]) => {
      const engine = engineIn(order)
      const names = getAois(engine, STIM).map(a => a.name)
      const [{ scanpath }] = collectAllScanpaths(engine, buildAoiSlots(engine, STIM), [0], { collapsed: false, noAoi: 'keep' }, () => wholeRecording())
      return { names, path: Array.from(scanpath, ch => (ch === NO_AOI_SYMBOL ? ch : names[aoiLetterIndexOf(ch)])) }
    }
    const listed = named([1, 2])
    const reversed = named([2, 1])
    expect(listed.names).toEqual(['AOI 1', 'AOI 2'])
    expect(reversed.names).toEqual(['AOI 2', 'AOI 1'])
    const expected = ['AOI 1', 'AOI 2', 'AOI 2', 'AOI 1', 'AOI 2', '-']
    expect(listed.path).toEqual(expected)
    expect(reversed.path).toEqual(expected)
  })
})

describe('fixations in no AOI are symbols; Missing ones are left out', () => {
  const scanpath = (collapsed: boolean, noAoi: NoAoiHandling = 'keep') => {
    const engine = outsideScanpathEngine()
    return collectAllScanpaths(engine, buildAoiSlots(engine, 0), [0], { collapsed, noAoi }, () => wholeRecording())[0].scanpath
  }

  it('No AOI is -, Outside the stimulus is +, and a fixation without a gaze position is not written', () => {
    expect(scanpath(false)).toBe('A-+AA')
  })

  it('collapsed folds the run of Box that the left-out fixation does not break', () => {
    expect(scanpath(true)).toBe('A-+A')
  })

  it('skip_outside takes Outside out and keeps No AOI', () => {
    expect(scanpath(false, 'skip_outside')).toBe('A-AA')
    expect(scanpath(true, 'skip_outside')).toBe('A-A')
  })

  it('skip takes both out before collapsing: A, -, +, A, A collapsed is A', () => {
    expect(scanpath(false, 'skip')).toBe('AAA')
    expect(scanpath(true, 'skip')).toBe('A')
  })
})

describe('the time window', () => {
  // A fixation [0, 100) whose file spans give AOI 1 its first 40 ms and AOI 2
  // the rest, then a fixation in AOI 1 at 200 ms.
  const SACCADE = 1
  const engine = makeTestEngine(
    [[], [[[0, 100, 0], [0, 40, SACCADE, 1], [40, 100, SACCADE, 2], [200, 300, 0, 1]]]],
    { categories: [['Fixation', 'Fixation', '#000000'], ['Saccade', 'Saccade', '#111111']] }
  )
  const scanpath = (timeStart: number, timeEnd: number) =>
    collectAllScanpaths(engine, buildAoiSlots(engine, STIM), [0], { collapsed: false, noAoi: 'keep' }, () => span(timeStart, timeEnd > 0 ? timeEnd : Infinity))[0].scanpath

  it('a fixation straddling the window end keeps its whole-fixation label', () => {
    // Clipped to [0, 50) it would be AOI 1 (40 ms against 10); over its whole span AOI 2 holds 60 ms.
    expect(scanpath(0, 50)).toBe('B')
    expect(scanpath(0, 0)).toBe('BA')
  })
})

describe('Scanpath Similarity and its export leave out participants with no recording on the stimulus', () => {
  // P1 has no recording on the stimulus: no scanpath, so no row or column, and the legend's N says so.
  const engine = makeTestEngine([[], [[[0, 50, 0, 1], [100, 150, 0, 2]], [], [[0, 50, 0, 2], [100, 150, 0, 1]]]], {
    metricInstances: createDefaultMetricInstances(),
  })

  it('in the matrix', () => {
    const data = similarityDataFor(engine, settingsOf({}))
    expect(data.participantIds).toEqual([0, 2])
    expect(data.size).toBe(2)
  })

  it('and in the ScanGraph export, which lists the same participants', () => {
    const rows = generateScanGraph(engine, STIM, { collapsed: false, noAoi: 'keep' }).trimEnd().split('\r\n').slice(9)
    expect(rows.map(r => r.split('\t')[0])).toEqual(similarityDataFor(engine, settingsOf({})).labels)
  })

  it('the legend counts who is in the matrix', () => {
    const matrix = deriveScanpathSimilarityView(engine, settingsOf({})).input
    expect('legendTitle' in matrix ? matrix.legendTitle : '').toMatch(/\(.*N\u00a0=\u00a02.*\)$/)
  })
})
