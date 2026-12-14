/**
 * Transitions read one symbol per fixation, its label (the AOI held longest),
 * and are refused where shown AOIs share fixations
 * (design-notes/audit-2026-12-06/overlap-decision.md).
 *
 * Fixture rows are `[start, end, category, ...rawAoiIds]` at stimulus 1; raw
 * AOI id 1 is slot 0 (A), 2 is slot 1 (B). The matrix index is the slot:
 * side 4, No AOI then Outside the stimulus (NaN without a picture or
 * video, where it has no value). A split fixation is
 * made with saccade rows that carry the labels: their given spans cover the
 * fixation in part, so it gets partial hits, A then B on abutting intervals.
 */
import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { makeTestEngine, makeScope, testInstance } from './helpers/testEngine'
import { query } from '$lib/metrics'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfRows } from './helpers/libraryTables'
import { aoisFromRows } from './helpers/aoiTable'
import { evidenceOf } from './helpers/evidenceFixtures'
import { mediaTable } from './helpers/media'
import { outsideScanpathEngine } from './helpers/outsideScanpath'
import { ingest } from '$lib/data/ingest/ingest'
import { aoiOverlaps, buildAoiSlots, unmetNeed } from '$lib/metrics/core/aoiSlots'
import { getAois } from '$lib/data/engine'

/** The shown AOI names on stimulus 1, in slot order. */
const getAoisOf = (engine: DataEngine) => getAois(engine, 1).map(a => a.name)
import { listMetrics } from '$lib/metrics/core/defineMetric'
import { createMetricInstance, type MetricInstance } from '$lib/metrics/instances'
import { inWindow, type Projection } from '$lib/metrics/core/projection'
import type { PlotMetricContract } from '$lib/metrics'
import { resolveMetric } from '$lib/plots/shared/metricResolver'
import { transitionMatrixDefinition } from '$lib/plots/transition-matrix/definition'
import { deriveTransitionMatrixView } from '$lib/plots/transition-matrix/core/view'

const side = 4
const cell = (from: number, to: number) => from * side + to
const [A, B, NO, OUT] = [0, 1, 2, 3]
/** The sum of the cells that hold a value. */
const total = (m: readonly number[]) => m.filter(Number.isFinite).reduce((a, b) => a + b, 0)
const CATEGORIES = [['Fixation', 'Fixation', '#000000'], ['Saccade', 'Saccade', '#111111']]
const SACCADE = 1

const engineOf = (segments: number[][]) => makeTestEngine([[], [segments]], { categories: CATEGORIES })

/**
 * A, then a fixation off a 100 x 100 picture (Outside), then B, at stimulus
 * 0, where label 0 is A and 1 is B.
 */
function outsideEngine(): DataEngine {
  const engine = new DataEngine()
  engine.loadDataset(
    makeDataType([], {
      stimuli: tableOfRows([['S0', 'Scene']]),
      participants: tableOfRows([['P0']]),
      ...aoisFromRows(
        [[['a-file', 'A', '#ff0000'], ['b-file', 'B', '#00ff00']]],
        [],
        evidenceOf([[[[0, 100, 0, 0], [100, 200, 0], [200, 300, 0, 1]]]], [[[[10, 10], [500, 500], [20, 20]]]])
      ),
      media: mediaTable([{ stimulus: 0, width: 100, height: 100 }]),
    })
  )
  return engine
}

const matrix = (engine: DataEngine, baseId: string, params: Record<string, unknown> = {}, stimulusId = 1) => {
  const result = query(testInstance(baseId, { kind: 'identity-aoi-pair-matrix' }, { params }), makeScope(engine, { stimulusId }))
  if (result.shape !== 'aoi-pair-matrix') throw new Error(result.shape)
  return result.matrix
}

/** A fixation split A then B (A held `aMs` of 100), and the saccade rows that mark it. */
const split = (t: number, aMs: number, first = 1, second = 2) => [
  [t, t + 100, 0],
  [t, t + aMs, SACCADE, first],
  [t + aMs, t + 100, SACCADE, second],
]
const fix = (t: number, ...aois: number[]) => [t, t + 100, 0, ...aois]

describe('a transition is a label change between consecutive fixations', () => {
  it('a split fixation is one symbol, not overlap', () => {
    // B, then a fixation split A 60 / B 40, then B.
    const engine = engineOf([fix(0, 2), ...split(100, 60), fix(200, 2)])
    const slots = buildAoiSlots(engine, 1)
    if (!slots) throw new Error('no slots')
    expect(Array.from(aoiOverlaps(slots))).toEqual([])
    const m = matrix(engine, 'transitionCount', { mode: 'fixation' })
    // Three fixations, two transitions: B → A (the split held A longer) and A → B.
    expect(m[cell(B, A)]).toBe(1)
    expect(m[cell(A, B)]).toBe(1)
    expect(total(m)).toBe(2)
  })

  it('the split takes the piece held longer, and on a tie the one entered first', () => {
    const longerB = matrix(engineOf([fix(0, 1), ...split(100, 30)]), 'transitionCount')
    expect(longerB[cell(A, B)]).toBe(1)
    expect(total(longerB)).toBe(1)
    // 50 / 50, B entered first: B, whatever the slot order.
    const tie = matrix(engineOf([fix(0, 1), ...split(100, 50, 2, 1)]), 'transitionCount')
    expect(tie[cell(A, B)]).toBe(1)
    expect(total(tie)).toBe(1)
  })

  it('visit mode merges fixations of one label, a split included', () => {
    // A, split A 70 / B 30 (label A), B: visits A, B.
    const m = matrix(engineOf([fix(0, 1), ...split(100, 70), fix(200, 2)]), 'transitionCount', { mode: 'visit' })
    expect(m[cell(A, B)]).toBe(1)
    expect(total(m)).toBe(1)
  })

  it('return count stays A → B → A, on labels', () => {
    // A, split B 60 / A 40 (label B), A.
    const m = matrix(engineOf([fix(0, 1), ...split(100, 60, 2, 1), fix(200, 1)]), 'returnCount', { mode: 'visit' })
    expect(m[cell(A, B)]).toBe(1)
    expect(total(m)).toBe(1)
  })

  it('a fixation mostly in no AOI is No AOI', () => {
    // A, then a fixation with A for 10 of its 100 ms, then B.
    const engine = engineOf([fix(0, 1), [100, 200, 0], [100, 110, SACCADE, 1], fix(200, 2)])
    const m = matrix(engine, 'transitionCount')
    expect(m[cell(A, NO)]).toBe(1)
    expect(m[cell(NO, B)]).toBe(1)
    expect(total(m)).toBe(2)
    const skipped = matrix(engine, 'transitionCount', { no_aoi: 'skip' })
    expect(skipped[cell(A, B)]).toBe(1)
    expect(total(skipped)).toBe(1)
  })

  it('Outside is a state of its own, and skipping fixations in no AOI skips it too', () => {
    // A, a fixation off the picture, B.
    const engine = outsideEngine()
    const counts = query(testInstance('fixationCount', { kind: 'identity-aoi-vector' }), makeScope(engine, { stimulusId: 0 }))
    if (counts.shape !== 'aoi-vector') throw new Error(counts.shape)
    // The middle fixation really is Outside, not No AOI.
    expect(counts.values[counts.slots.outsideSlot]).toBe(1)
    expect(counts.values[counts.slots.noAoiSlot]).toBe(0)
    const through = matrix(engine, 'transitionCount', {}, 0)
    expect(through).toHaveLength(side * side)
    expect(through[cell(A, OUT)]).toBe(1)
    expect(through[cell(OUT, B)]).toBe(1)
    expect(through[cell(A, NO)]).toBe(0)
    expect(total(through)).toBe(2)
    const skipped = matrix(engine, 'transitionCount', { no_aoi: 'skip' }, 0)
    expect(skipped[cell(A, B)]).toBe(1)
    expect(total(skipped)).toBe(1)
    expect(skipped[cell(NO, A)]).toBeNaN()
    expect(skipped[cell(OUT, B)]).toBeNaN()
  })

  it('skip_outside makes A, Outside, B a transition from A to B and keeps the No AOI row', () => {
    const m = matrix(outsideEngine(), 'transitionCount', { no_aoi: 'skip_outside' }, 0)
    expect(m[cell(A, B)]).toBe(1)
    expect(total(m)).toBe(1)
    expect(m[cell(A, NO)]).toBe(0)
    expect(m[cell(NO, B)]).toBe(0)
    expect(m[cell(OUT, B)]).toBeNaN()
    expect(m[cell(A, OUT)]).toBeNaN()
  })

  it('a two-step probability on a picture tells No AOI and Outside apart (pinned)', () => {
    // Box, No AOI, Outside, (Missing), Box, Box: slots Box 0, No AOI 1, Outside 2.
    // One step: Box to Box or No AOI (50 % each), No AOI to Outside, Outside to Box.
    // Two steps from Box: Box 25 %, No AOI 25 %, Outside 50 %. 1.11 merged
    // No AOI and Outside into one state and gave Box to Box 50 %.
    const m = matrix(outsideScanpathEngine(), 'transitionProbability', { mode: 'fixation', step: 2 }, 0)
    expect(m.map(v => Math.round(v * 1e9) / 1e9)).toEqual([25, 25, 50, 100, 0, 0, 50, 50, 0])
  })
})

/** The contracts of the plots that draw these metrics. */
const PAIR_MATRIX = { outputShape: 'aoi-pair-matrix', windowing: 'forbidden', crossParticipant: 'reduce' } as const satisfies PlotMetricContract
const WINDOWED_SCALAR = { outputShape: 'scalar', windowing: 'required', crossParticipant: 'per-participant' } as const satisfies PlotMetricContract
const PARTICIPANT_PAIRS = { outputShape: 'participant-pair-matrix', windowing: 'forbidden', crossParticipant: 'group-axis' } as const satisfies PlotMetricContract

const TRANSITION_IDS = listMetrics().filter(m => m.meta.category === 'transition').map(m => m.meta.id)

/** The plot's gate: the instance resolves under the contract, then the overlaps that refuse it (null: none). */
function refusal(engine: DataEngine, stimulusId: number, inst: MetricInstance, contract: PlotMetricContract): Uint32Array | null {
  const resolved = resolveMetric({
    engine: { metadata: { metricInstances: [inst] }, studyBits: engine.studyBits },
    id: inst.id,
    contract,
  })
  if (!resolved.ok) throw new Error(`${inst.id} does not resolve`)
  const refused = unmetNeed(engine, resolved.instance, stimulusId)
  return refused?.need === 'partition' ? refused.overlaps : null
}

const instanceOf = (baseId: string, projection?: Projection): MetricInstance => {
  const inst = createMetricInstance({ baseId, id: `t-${baseId}` })
  if (!inst) throw new Error(baseId)
  return projection ? { ...inst, projection } : inst
}

describe('the overlap gate', () => {
  it('a fixation in two shown AOIs refuses every transition metric', () => {
    const engine = engineOf([fix(0, 1), fix(100, 1, 2), fix(200, 2)])
    expect(TRANSITION_IDS.length).toBe(6)
    for (const id of TRANSITION_IDS) {
      const r = refusal(engine, 1, instanceOf(id), PAIR_MATRIX)
      expect(r ? Array.from(r) : null, id).toEqual([A, B, 1])
    }
  })

  it('the same AOI marked twice on one fixation is no overlap', () => {
    const engine = engineOf([fix(0, 1), fix(100, 2, 2), fix(200, 1)])
    expect(refusal(engine, 1, instanceOf('transitionCount'), PAIR_MATRIX)).toBeNull()
    expect(total(matrix(engine, 'transitionCount'))).toBe(2)
  })

  describe('etvis Task5, where Legend and Visualization share 6 fixations', () => {
    let etvis: DataEngine
    let task5 = -1
    let task1 = -1
    const load = async () => {
      if (task5 >= 0) return
      const file = new File([await readFile(resolve(__dirname, '../static/data/etvis.json'))], 'etvis.json')
      etvis = (await ingest([file], { prompts: { 'begaze-eye': 'right' } })).engine
      const meta = etvis.metadata
      if (!meta) throw new Error('no dataset')
      for (let s = 0; s < meta.stimuli.partIds; s++) {
        if (meta.stimuli.itemName[s] === 'Task5') task5 = s
        if (meta.stimuli.itemName[s] === 'Task1') task1 = s
      }
    }

    it('the transition matrix paints the refusal, naming the pair and one step', async () => {
      await load()
      const inst = instanceOf('transitionCount')
      etvis.metadata?.metricInstances.push(inst)
      const settingsOn = (stimulusId: number) => ({
        ...transitionMatrixDefinition.getDefaultSettings({ stimulusId }),
        metricInstanceIds: [inst.id],
      })
      const { input } = deriveTransitionMatrixView(etvis, settingsOn(task5))
      const placeholder = input.placeholder
      if (!placeholder || typeof placeholder === 'string') throw new Error('no refusal painted')
      expect(placeholder.message).toMatch(/^(Legend and Visualization|Visualization and Legend) share 6 fixations\. This plot needs one AOI per fixation\.$/)
      expect(placeholder.steps).toHaveLength(1)
      expect(placeholder.steps?.[0]).toBe('Show them in separate plots with a selection')
      expect(deriveTransitionMatrixView(etvis, settingsOn(task1)).input.placeholder).toBeNull()
    }, 60_000)

    it('every transition metric, matrix-aggregate and transition similarity refuse there, and pass on Task1', async () => {
      await load()
      const cases: [MetricInstance, PlotMetricContract][] = [
        ...TRANSITION_IDS.map((id): [MetricInstance, PlotMetricContract] => [instanceOf(id), PAIR_MATRIX]),
        [instanceOf('transitionCount', inWindow({ kind: 'matrix-aggregate', reducer: 'sum' }, { windowSize: 1000, stepSize: 1000 })), WINDOWED_SCALAR],
        [instanceOf('transitionSimilarity'), PARTICIPANT_PAIRS],
      ]
      for (const [inst, contract] of cases) {
        const refused = refusal(etvis, task5, inst, contract)
        const label = `${inst.baseId} ${inst.projection.kind}`
        expect(refused ? Array.from(refused).slice(2) : null, label).toEqual([6])
        expect(refusal(etvis, task1, inst, contract), label).toBeNull()
      }
    }, 60_000)
  })
})

describe('reordering the AOI list changes no transition or RQA value', () => {
  // Splits both ways, two exact ties entered in each order, a 10 % hit that falls to No AOI, and whole fixations.
  const rows = [
    fix(0, 1), ...split(100, 60), ...split(200, 40), ...split(300, 50), ...split(400, 50, 2, 1),
    [500, 600, 0], [500, 510, SACCADE, 1], fix(600, 2), fix(700, 1), fix(800, 2), fix(900),
  ]
  const ordered = (order: number[]) => makeTestEngine([[], [rows]], { categories: CATEGORIES, aoiOrderVector: [[], order] })
  const forward = ordered([1, 2])
  const reversed = ordered([2, 1])
  // Plot slot of AOI 1 and AOI 2 (catalog ids 0 and 1) under each order; 0 here is No AOI, always last.
  const slotOf = (engine: DataEngine) => {
    const slots = buildAoiSlots(engine, 1)
    if (!slots) throw new Error('no slots')
    const names = getAoisOf(engine)
    return (aoi: number): number => (aoi === 0 ? slots.noAoiSlot : names.indexOf(`AOI ${aoi}`))
  }

  it('the two orders really number the AOIs differently', () => {
    expect(getAoisOf(forward)).toEqual(['AOI 1', 'AOI 2'])
    expect(getAoisOf(reversed)).toEqual(['AOI 2', 'AOI 1'])
  })

  it('every transition matrix is the same, read by AOI', () => {
    const sa = slotOf(forward)
    const sb = slotOf(reversed)
    for (const id of TRANSITION_IDS) {
      for (const mode of ['fixation', 'visit']) {
        const a = matrix(forward, id, { mode })
        const b = matrix(reversed, id, { mode })
        for (const from of [0, 1, 2]) {
          for (const to of [0, 1, 2]) {
            expect(b[sb(from) * side + sb(to)], `${id} ${mode} ${from} to ${to}`).toBe(a[sa(from) * side + sa(to)])
          }
        }
      }
    }
  })

  it('every RQA value is the same', () => {
    for (const id of ['rqaRec', 'rqaDet', 'rqaLam']) {
      for (const no_aoi of ['keep', 'skip_outside', 'skip']) {
        const value = (engine: DataEngine) => {
          const r = query(testInstance(id, { kind: 'identity-scalar' }, { params: { no_aoi } }), makeScope(engine))
          if (r.shape !== 'scalar') throw new Error(r.shape)
          return r.value
        }
        expect(value(reversed), `${id} ${no_aoi}`).toBe(value(forward))
      }
    }
  })
})
