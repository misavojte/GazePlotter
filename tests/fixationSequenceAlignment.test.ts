/**
 * Equivalence pin for the KEEP-IN-SYNC invariant between the two builders of
 * "the categorical AOI fixation sequence":
 *
 *   - `extractFixationSequence` (metrics/core/fixations.ts) — consumer-facing,
 *     used by evolving-metrics to resolve window indices back to milliseconds;
 *   - the RQA recipes' `onFixation` gate, driven through the REAL runtime scan
 *     (`scanAccumulator`, metrics/core/runtime.ts) — the accumulator whose
 *     window indices those milliseconds must describe.
 *
 * Both carry comments demanding index alignment ("Must stay index-aligned…",
 * "…matching extractFixationSequence"); this test is the enforcement. If the
 * two ever disagree — on the label, the same-slot dedup (a fixation tagged
 * by multiple raw ids that MERGE to one displayed AOI is in that one AOI),
 * hidden-AOI filtering, or the no_aoi setting — windowed RQA in
 * evolving-metrics silently mislabels its time axis. The shown set shares no
 * fixation, as the RQA metrics' gate requires, so every fixation in an AOI
 * counts.
 *
 * Fixture semantics (raw AOI ids index `aois.data[stimulus]`):
 *   raw 1 'AOI 1', raw 2 'AOI 2', raw 3 displayed-name-merged into 'AOI 1',
 *   raw 4 hidden. Visible slots: 'AOI 1' → 0, 'AOI 2' → 1, noAoiSlot = 2.
 */

import { describe, it, expect } from 'vitest'
import { makeTestEngine, testInstance } from './helpers/testEngine'
import { extractFixationSequence, type MetricInstance } from '../src/lib/metrics'
import { getRecipe } from '../src/lib/metrics/core/defineMetric'
import { scanAccumulator } from '../src/lib/metrics/core/runtime'
import { aoiOverlaps, buildAoiSlots } from '../src/lib/metrics/core/aoiSlots'
import { outsideScanpathEngine } from './helpers/outsideScanpath'
import type { NoAoiHandling } from '../src/lib/metrics/core/noAoi'
import { wholeRecording } from '../src/lib/data/engine/timeRange'
import { span } from './helpers/testEngine'

const NO_AOI_VALUES: readonly NoAoiHandling[] = ['keep', 'skip_outside', 'skip']

const STIM = 1

// AOI 4 is narrowed away by the SELECTION below — the alignment must hold for
// the reduced alphabet a per-plot AOI SELECTION produces.
const SELECTION_ID = 1

function makeEngine(perParticipantSegments: number[][][]) {
  return makeTestEngine([[], perParticipantSegments], {
    aoiData: [
      [],
      [
        null,
        ['AOI 1', 'AOI 1', 'red'],
        ['AOI 2', 'AOI 2', 'blue'],
        ['AOI 3', 'AOI 1', 'green'], // displayed-name merge → same entity as raw 1
        ['AOI 4', 'AOI 4', 'gray'], // outside the selection below
      ],
    ],
    aoiOrderVector: [[], [1, 2, 3, 4]],
    aoiSelections: [{ id: SELECTION_ID, name: 'Focus', members: ['AOI 1', 'AOI 2'] }],
  })
}

function inst(baseId: string, params: Record<string, unknown>): MetricInstance {
  return testInstance(baseId, { kind: 'identity-scalar' }, { params })
}

/**
 * One participant exercising every gate the invariant covers.
 * Row = [start, end, category, ...rawAoiIds]; category 0 = fixation.
 */
const SEGMENTS = [
  [0, 50, 0, 1], //      single AOI (slot 0)        → in seq
  [60, 90, 1, 2], //     saccade                    → ignored by both
  [100, 150, 0, 1, 3], // two raws, ONE merged slot → dedup → in seq (slot 0)
  [300, 350, 0], //      zero AOIs                  → No AOI unless no_aoi=skip
  [400, 450, 0, 4], //   only out-of-selection AOI  → resolves empty, like zero
  [500, 550, 0, 2], //   single AOI (slot 1)        → in seq
  [600, 650, 0, 4, 2], // out-of-selection + kept   → dedup → in seq (slot 1)
]

const A = 0 // slot of 'AOI 1'
const B = 1 // slot of 'AOI 2'
const N = 2 // noAoiSlot (2 selected AOIs)

function recipeSeq(
  engine: ReturnType<typeof makeEngine>,
  baseId: string,
  params: Record<string, unknown>,
  spans = wholeRecording()
): number[] {
  const recipe = getRecipe(baseId)
  expect(recipe).toBeDefined()
  const out = scanAccumulator(
    recipe!,
    inst(baseId, params),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    { engine: engine, stimulusId: STIM, participantId: 0, spans, aoiSelectionId: SELECTION_ID }
  )
  expect(out).not.toBeNull()
  return (out!.acc as { seq: number[] }).seq
}

describe('extractFixationSequence == RQA recipe onFixation through the real scan', () => {
  const engine = makeEngine([SEGMENTS])

  it('the fixture is a set the RQA gate passes: the shown AOIs share no fixation', () => {
    const slots = buildAoiSlots(engine, STIM, SELECTION_ID)
    expect(slots).not.toBeNull()
    expect(Array.from(aoiOverlaps(slots!))).toEqual([])
  })

  it('default skip (every fixation in an AOI, no No AOI) — sequences and expected literals agree', () => {
    const extracted = extractFixationSequence(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      engine,
      STIM,
      0,
      { noAoi: 'skip', aoiSelectionId: SELECTION_ID, spans: wholeRecording() }
    )
    // Pin the expected content so both builders cannot drift together.
    expect(extracted.seq).toEqual([A, A, B, B])
    expect(extracted.timestamps).toEqual([0, 100, 500, 600])
    expect(extracted.endTimestamps).toEqual([50, 150, 550, 650])

    expect(recipeSeq(engine, 'rqaRec', {})).toEqual(
      extracted.seq
    )
  })

  it('keep: zero-AOI and out-of-selection fixations are No AOI in BOTH builders', () => {
    const extracted = extractFixationSequence(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      engine,
      STIM,
      0,
      { noAoi: 'keep', aoiSelectionId: SELECTION_ID, spans: wholeRecording() }
    )
    expect(extracted.seq).toEqual([A, A, N, N, B, B])
    expect(extracted.timestamps).toEqual([0, 100, 300, 400, 500, 600])
    // Without a picture or video there is no Outside: skip_outside acts as keep.
    expect(extractFixationSequence(engine, STIM, 0, { noAoi: 'skip_outside', aoiSelectionId: SELECTION_ID, spans: wholeRecording() }).seq).toEqual(extracted.seq)

    expect(recipeSeq(engine, 'rqaRec', { no_aoi: 'keep' })).toEqual(
      extracted.seq
    )
  })

  it('a time range clips BOTH builders identically, so window indices keep meaning', () => {
    // The Metric Timeline resolves `timeline[i]` (an index into the scan's
    // sequence) against this extract, so a range the scan applies and the extract
    // does not would silently draw every cell on the wrong fixation.
    const extracted = extractFixationSequence(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      engine,
      STIM,
      0,
      { noAoi: 'keep', aoiSelectionId: SELECTION_ID, spans: span(300, 600) }
    )
    expect(extracted.timestamps).toEqual([300, 400, 500])

    expect(
      recipeSeq(engine, 'rqaRec', { no_aoi: 'keep' }, span(300, 600))
    ).toEqual(extracted.seq)
  })

  it('holds for every fixation-windowed RQA recipe (shared factory gate)', () => {
    for (const baseId of ['rqaRec', 'rqaDet', 'rqaLam']) {
      for (const noAoi of NO_AOI_VALUES) {
        const extracted = extractFixationSequence(engine, STIM, 0, { noAoi, aoiSelectionId: SELECTION_ID, spans: wholeRecording() })
        expect(recipeSeq(engine, baseId, { no_aoi: noAoi }), `${baseId} no_aoi=${noAoi}`).toEqual(extracted.seq)
      }
    }
  })
})

describe('on a picture, No AOI and Outside the stimulus are two states in both builders', () => {
  // Box, No AOI, Outside, (Missing), Box, Box: slots Box 0, No AOI 1, Outside 2.
  const engine = outsideScanpathEngine()
  const seqOf = (baseId: string, noAoi: NoAoiHandling): number[] => {
    const recipe = getRecipe(baseId)
    if (!recipe) throw new Error(baseId)
    const out = scanAccumulator(recipe, inst(baseId, { no_aoi: noAoi }), { engine, stimulusId: 0, participantId: 0, spans: wholeRecording() })
    if (!out) throw new Error('no scan')
    return (out.acc as { seq: number[] }).seq
  }

  it('keep holds each as its own slot, skip_outside drops Outside and keeps No AOI, skip drops both', () => {
    const expected: Record<NoAoiHandling, number[]> = { keep: [0, 1, 2, 0, 0], skip_outside: [0, 1, 0, 0], skip: [0, 0, 0] }
    for (const noAoi of NO_AOI_VALUES) {
      const extracted = extractFixationSequence(engine, 0, 0, { noAoi, spans: wholeRecording() })
      expect(extracted.seq, noAoi).toEqual(expected[noAoi])
      for (const baseId of ['rqaRec', 'rqaDet', 'rqaLam']) {
        expect(seqOf(baseId, noAoi), `${baseId} no_aoi=${noAoi}`).toEqual(extracted.seq)
      }
    }
  })
})
