/**
 * RQA and the recurrence plot under the AOI overlap rule
 * (design-notes/audit-2026-12-06/overlap-decision.md): the sequence symbol
 * is the fixation's label, so RQA keeps every fixation on a set whose shown
 * AOIs share none; the recurrence AOI method refuses on a shared fixation;
 * dot colour comes from the label, never list order, and is neutral where
 * shown AOIs share fixations. The plot by AOI reads RQA's sequence under
 * each value of Fixations in no AOI.
 */
import { describe, expect, it } from 'vitest'
import type { NoAoiHandling } from '../src/lib/metrics/core/noAoi'
import type { CellBlock } from '$lib/data/hits/cellBlock'
import { itemSlotsOf, RowHits } from '$lib/data/hits/rowHits'
import { getRecipe } from '$lib/metrics/core/defineMetric'
import type { InitCtx } from '$lib/metrics/core/dsl'
import { makeScanCursor } from '$lib/metrics/core/runtime'
import { buildAoiMatrix, collectFixations } from '$lib/plots/recurrence/core/collector'
import { recurrenceInput } from '$lib/plots/recurrence/core/view'
import { recurrencePlotDefinition } from '$lib/plots/recurrence/definition'
import type { FixationRecord, RecurrencePlotSettings } from '$lib/plots/recurrence/types'
import { makeScope, makeTestEngine, testInstance } from './helpers/testEngine'
import { outsideScanpathEngine } from './helpers/outsideScanpath'
import { query } from '$lib/metrics/query'
import { rqaScalar } from '$lib/metrics/core/rqa'
import { wholeRecording } from '../src/lib/data/engine/timeRange'

const STIM = 1

/** A one-row block of partial hits: item, start, end. */
function block(entries: [number, number, number][]): CellBlock {
  return {
    rowOffsets: new Uint32Array([0, entries.length]),
    entryItem: Uint32Array.from(entries, e => e[0]),
    entryT0: Float64Array.from(entries, e => e[1]),
    entryT1: Float64Array.from(entries, e => e[2]),
    state: null,
  }
}

describe('RQA sequence on split fixations', () => {
  // A (slot 0) and B (slot 1); No AOI is slot 2. Every fixation passes from
  // one AOI to the other on abutting intervals: a split, never overlap.
  const NO_AOI = 2
  const map = itemSlotsOf(Int32Array.from([0, 1]), null)
  const splits: [number, number, [number, number, number][]][] = [
    [0, 100, [[0, 0, 70], [1, 70, 100]]], //   A longer
    [200, 300, [[0, 200, 230], [1, 230, 300]]], // B longer
    [400, 500, [[1, 400, 450], [0, 450, 500]]], // equal: B entered first
    [600, 700, [[0, 600, 610]]], //            No AOI longer than A
  ]

  function sequence(noAoi: NoAoiHandling): { seq: number[]; pairs: number } {
    const recipe = getRecipe('rqaRec')
    if (!recipe?.onFixation) throw new Error('rqaRec has no onFixation')
    const acc = { seq: [], blocks: [0], span: 0 }
    const ctx: InitCtx<Record<string, unknown>> = {
      params: { no_aoi: noAoi },
      slots: { totalSlots: 5, noAoiSlot: NO_AOI, outsideSlot: 3, anyFixationSlot: 4, entries: [NO_AOI] },
      visible: null,
      scopeDurationMs: 0,
      axisSlotCount: 0,
      summaryStatistic: 'mean',
    }
    const rh = new RowHits()
    const { fixEvent } = makeScanCursor(rh.slots, rh.ms)
    let pairs = 0
    for (const [lo, hi, entries] of splits) {
      rh.resolve(block(entries), 0, map, lo, hi, lo, hi)
      pairs += rh.pairs.length
      // The label as CellHitReader presents it: No AOI is its own slot.
      fixEvent.label = rh.label < 0 ? NO_AOI : rh.label
      recipe.onFixation(acc, fixEvent, ctx)
    }
    return { seq: acc.seq, pairs }
  }

  it('keeps every fixation in an AOI, as its longest piece, with no pair', () => {
    expect(sequence('skip')).toEqual({ seq: [0, 1, 1], pairs: 0 })
  })

  it('includes the No AOI fixation under keep and skip_outside', () => {
    expect(sequence('keep').seq).toEqual([0, 1, 1, NO_AOI])
    expect(sequence('skip_outside').seq).toEqual([0, 1, 1, NO_AOI])
  })
})

describe('RQA on a picture: Outside the stimulus is a state of its own', () => {
  // Box, No AOI, Outside, (Missing), Box, Box: slots Box 0, No AOI 1, Outside 2.
  const rec = (no_aoi?: NoAoiHandling) => {
    const r = query(testInstance('rqaRec', { kind: 'identity-scalar' }, { params: no_aoi ? { no_aoi } : {} }), makeScope(outsideScanpathEngine(), { stimulusId: 0 }))
    if (r.shape !== 'scalar') throw new Error(r.shape)
    return r.value
  }

  it('No AOI and Outside do not recur with each other under keep', () => {
    expect(rec('keep')).toBe(rqaScalar([0, 1, 2, 0, 0], 2, 'REC', 0))
    // 1.11 read both as No AOI, one more recurrent pair.
    expect(rec('keep')).toBeLessThan(rqaScalar([0, 1, 1, 0, 0], 2, 'REC', 0))
  })

  it('skip_outside keeps No AOI as a state and takes Outside out', () => {
    expect(rec('skip_outside')).toBe(rqaScalar([0, 1, 0, 0], 2, 'REC', 0))
  })

  it('skip, the default, takes both out, as 1.11 did', () => {
    expect(rec()).toBe(rqaScalar([0, 0, 0], 2, 'REC', 0))
    expect(rec('skip')).toBe(rec())
  })
})

describe('recurrence AOI matrix', () => {
  // Two AOIs: slots 0 and 1, No AOI 2, Outside 3.
  const fix = (label: number): FixationRecord => ({ x: 0, y: 0, start: 0, duration: 0, aoiIds: label < 2 ? [label] : [], label, span: 0 })

  it('recurs on equal labels; No AOI and Outside are states like an AOI, apart from each other', () => {
    const fixations = [fix(0), fix(1), fix(0), fix(2), fix(2), fix(3)]
    const N = fixations.length
    const matrix = new Uint8Array(N * N)
    buildAoiMatrix(fixations, matrix, N)
    const recurrent: [number, number][] = []
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (matrix[i * N + j]) recurrent.push([i, j])
    expect(recurrent).toEqual([[0, 0], [0, 2], [1, 1], [2, 0], [2, 2], [3, 3], [3, 4], [4, 3], [4, 4], [5, 5]])
  })
})

describe('Recurrence Plot by AOI and RQA', () => {
  // Box, No AOI, Outside, (Missing), Box, Box: slots Box 0, No AOI 1, Outside 2.
  const engine = outsideScanpathEngine()
  const plotSequence = (noAoi: NoAoiHandling) => (collectFixations(engine, 0, 0, noAoi, wholeRecording()) ?? []).map(f => f.label)
  const rqaRec = (no_aoi: NoAoiHandling) => {
    const r = query(testInstance('rqaRec', { kind: 'identity-scalar' }, { params: { no_aoi } }), makeScope(engine, { stimulusId: 0 }))
    if (r.shape !== 'scalar') throw new Error(r.shape)
    return r.value
  }

  it.each([
    ['keep', [0, 1, 2, 0, 0]],
    ['skip_outside', [0, 1, 0, 0]],
    ['skip', [0, 0, 0]],
  ] as const)(
    'read one sequence under %s on the whole recording (in a time range the plot keeps a fixation by its onset, RQA clips it)',
    (noAoi, sequence) => {
      expect(plotSequence(noAoi)).toEqual(sequence)
      expect(rqaRec(noAoi)).toBe(rqaScalar([...sequence], 2, 'REC', 0))
    }
  )

  it('the plot draws that sequence: numbering, recurrence and the entry names in the tooltip', () => {
    const settings = { ...recurrencePlotDefinition.getDefaultSettings({ stimulusId: 0 }), recurrenceMethod: 'aoi' as const }
    expect(recurrenceInput(engine, settings).data?.fixationCount).toBe(3)
    const kept = recurrenceInput(engine, { ...settings, noAoi: 'keep' }).data
    expect(kept?.fixationAois).toEqual(['Box', 'No AOI', 'Outside the stimulus', 'Box', 'Box'])
    // Under Keep, No AOI and Outside stay uncoloured.
    expect(kept?.fixationAoiColors).toEqual(['#ff0000', null, null, '#ff0000', '#ff0000'])
  })
})

describe('recurrence plot under the overlap rule', () => {
  // Rows [start, end, category, ...raw AOI ids]; raw 1 = A (red), raw 2 = B (blue).
  const PARTITION = [
    [0, 50, 0, 1],
    [100, 150, 0, 2],
    [200, 250, 0, 1],
    [300, 350, 0],
  ]
  const SHARED = [...PARTITION, [400, 450, 0, 1, 2]]
  const ONLY_A = 1

  function engine(rows: number[][], order = [1, 2]) {
    return makeTestEngine([[], [rows]], {
      aoiData: [[], [null, ['A', 'A', 'red'], ['B', 'B', 'blue']]],
      aoiOrderVector: [[], order],
      aoiSelections: [{ id: ONLY_A, name: 'Only A', members: ['A'] }],
      spatial: [[], [rows.map((_, k) => [k * 100, k * 100])]],
    })
  }

  function settings(over: Partial<RecurrencePlotSettings>): RecurrencePlotSettings {
    return { ...recurrencePlotDefinition.getDefaultSettings({ stimulusId: STIM }), ...over }
  }

  it('colours each dot by its label, whatever the AOI list order', () => {
    for (const recurrenceMethod of ['aoi', 'fixedDistance'] as const) {
      const listed = recurrenceInput(engine(PARTITION), settings({ recurrenceMethod, noAoi: 'keep' }))
      const reordered = recurrenceInput(engine(PARTITION, [2, 1]), settings({ recurrenceMethod, noAoi: 'keep' }))
      expect(listed.refusal).toBeNull()
      expect(listed.data?.fixationAoiColors).toEqual(['red', 'blue', 'red', null])
      expect(reordered.data?.fixationAoiColors).toEqual(listed.data?.fixationAoiColors)
      expect(Array.from(reordered.data?.matrix ?? [])).toEqual(Array.from(listed.data?.matrix ?? []))
    }
  })

  it('the AOI method refuses when shown AOIs share a fixation, naming the pair and a selection that passes', () => {
    const input = recurrenceInput(engine(SHARED), settings({ recurrenceMethod: 'aoi' }))
    expect(input.data).toBeNull()
    expect(input.refusal).toEqual({
      message: 'A and B share 1 fixation. This plot needs one AOI per fixation.',
      steps: ["Pick 'Only A' in Areas of Interest"],
    })
  })

  it('a spatial method still draws there, with neutral dots and every AOI in the tooltip', () => {
    const input = recurrenceInput(engine(SHARED), settings({ recurrenceMethod: 'fixedDistance' }))
    expect(input.refusal).toBeNull()
    expect(input.data?.fixationAoiColors).toEqual([null, null, null, null, null])
    expect(input.data?.fixationAois?.[4]).toBe('A, B')
  })

  it('a selection without the shared AOI draws the AOI method again', () => {
    const input = recurrenceInput(engine(SHARED), settings({ recurrenceMethod: 'aoi', aoiSelectionId: ONLY_A, noAoi: 'keep' }))
    expect(input.refusal).toBeNull()
    expect(input.data?.fixationAoiColors).toEqual(['red', null, 'red', null, 'red'])
    // Skip, the default, takes the fixations in no AOI off the axes.
    expect(recurrenceInput(engine(SHARED), settings({ recurrenceMethod: 'aoi', aoiSelectionId: ONLY_A })).data?.fixationAoiColors).toEqual(['red', 'red', 'red'])
  })
})
