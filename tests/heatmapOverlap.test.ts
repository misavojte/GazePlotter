import { describe, it, expect, vi } from 'vitest'
import { ALL_BITS, makeTestEngine, testInstance } from './helpers/testEngine'
import { maskOf } from '../src/lib/data/capabilities'
import { instanceMatchesContract, queryGroup, type PlotMetricContract } from '../src/lib/metrics'
import { resolvedThreshold } from '../src/lib/plots/scanpath-similarity/core/transformer'
import type { ScanpathSimilarityData } from '../src/lib/plots/scanpath-similarity/types'
import type { DataEngine } from '../src/lib/data/engine/dataEngine.svelte'
import { EVERY } from '../src/lib/data/media/screens'
import { SHARED } from '../src/lib/data/media/table'
import { mediaPatch } from './helpers/media'
import { overlap, sparseOf } from '../src/lib/metrics/definitions/spatial/heatmapOverlap'
import { exportMetrics } from '../src/lib/data/export/mappers/metrics'
import { autoRadiusText } from '../src/lib/metrics/core/fixationDensity'
import { sharedRanges } from '../src/lib/data/engine/timeRange'

/** [start, end, x, y]; NaN x = a fixation without coordinates. */
type Fix = [number, number, number, number]

const STIM = 1

/** One engine, participants' fixations on stimulus 1. */
function engineOf(participants: Fix[][]): DataEngine {
  const stimuli = [[], participants]
  return makeTestEngine(
    stimuli.map(ps => ps.map(fs => fs.map(([s, e]) => [s, e, 0]))),
    {
      spatial: stimuli.map(ps => ps.map(fs => fs.map(([, , x, y]) => (Number.isNaN(x) ? null : [x, y])))),
    }
  )
}

function overlapMatrix(engine: DataEngine, radius: number, timeStart = 0, timeEnd = 0) {
  const inst = testInstance('heatmapOverlap', { kind: 'identity-participant-pair-matrix' }, { params: { radius } })
  const participantIds = Array.from(engine.metadata?.participants.order ?? [])
  const result = queryGroup(inst, { engine, stimulusId: STIM, ranges: sharedRanges(participantIds, timeStart, timeEnd > 0 ? timeEnd : Infinity), range: {} })
  if (result.shape !== 'participant-pair-matrix') throw new Error(`unexpected shape ${result.shape}`)
  return (i: number, j: number) => result.matrix[i * result.size + j]
}

describe('heatmapOverlap', () => {
  const engine = engineOf([
    [[0, 100, 100, 100], [100, 300, 400, 100]],
    [[0, 100, 100, 100], [100, 300, 400, 100]], // identical to P0
    [[0, 300, 800, 500]], // far from everyone
    [[0, 100, 110, 100], [100, 300, 400, 100]], // P0 with the first fixation nudged
  ])

  it('is 1 for identical maps, 0 for disjoint ones, symmetric, with diagonal 1', () => {
    const m = overlapMatrix(engine, 50)
    expect(m(0, 1)).toBe(1)
    expect(m(0, 2)).toBe(0)
    expect(m(0, 0)).toBe(1)
    expect(m(0, 3)).toBe(m(3, 0))
    expect(m(0, 3)).toBeGreaterThan(0.9)
    expect(m(0, 3)).toBeLessThan(1)
  })

  it('weights by fixation duration: a shared spot counts by its share of time', () => {
    // P0 spends 1/3 of its time where P4 spends all of it.
    const e = engineOf([
      [[0, 100, 100, 100], [100, 300, 400, 100]],
      [[0, 300, 100, 100]],
    ])
    expect(overlapMatrix(e, 50)(0, 1)).toBeCloseTo(1 / 3, 2)
  })

  it('rises with the radius for nearby but separate fixations', () => {
    const e = engineOf([[[0, 100, 100, 100]], [[0, 100, 140, 100]], [[0, 100, 600, 600]]])
    expect(overlapMatrix(e, 60)(0, 1)).toBeGreaterThan(overlapMatrix(e, 30)(0, 1))
  })

  it('clips fixations to the time range', () => {
    // Same first second, different afterwards.
    const e = engineOf([
      [[0, 1000, 100, 100], [1000, 2000, 400, 100]],
      [[0, 1000, 100, 100], [1000, 2000, 700, 500]],
    ])
    expect(overlapMatrix(e, 50)(0, 1)).toBeCloseTo(0.5, 2)
    expect(overlapMatrix(e, 50, 0, 1000)(0, 1)).toBe(1)
  })

  it('has no value for a participant without a located fixation', () => {
    const e = engineOf([[[0, 100, 100, 100]], [[0, 100, NaN, NaN]], [[0, 100, 100, 100]]])
    const m = overlapMatrix(e, 50)
    expect(m(1, 1)).toBeNaN()
    expect(m(0, 1)).toBeNaN()
    expect(m(0, 2)).toBe(1)
  })

  it('is hidden for datasets without coordinates', () => {
    const contract = {
      outputShape: 'participant-pair-matrix',
      windowing: 'forbidden',
      crossParticipant: 'group-axis',
    } as const satisfies PlotMetricContract
    const inst = testInstance('heatmapOverlap', { kind: 'identity-participant-pair-matrix' })
    expect(instanceMatchesContract(inst, contract, ALL_BITS)).toBe(true)
    expect(instanceMatchesContract(inst, contract, ALL_BITS & ~maskOf(['gazePositions']))).toBe(false)
  })
})

function cellsOf(engine: DataEngine) {
  const cells = engine.cells
  if (!cells) throw new Error('no data')
  return cells
}

describe('pair-matrix cache', () => {
  const inst = testInstance('heatmapOverlap', { kind: 'identity-participant-pair-matrix' }, { params: { radius: 50 } })

  it('answers a repeat query from the cache, the same readonly matrix', () => {
    const e = engineOf([[[0, 100, 100, 100]], [[0, 100, 140, 100]]])
    const group = { engine: e, stimulusId: STIM, ranges: sharedRanges([0, 1]), range: {} }
    const first = queryGroup(inst, group)
    const spy = vi.spyOn(cellsOf(e), 'fixationRange')
    const second = queryGroup(inst, group)
    expect(spy).not.toHaveBeenCalled()
    if (second.shape !== 'participant-pair-matrix' || first.shape !== 'participant-pair-matrix') throw new Error('shape')
    expect(second.matrix).toBe(first.matrix)
  })

  it('recomputes when the stimulus media moves, which no AOI version sees', () => {
    const e = engineOf([[[0, 100, 100, 100]], [[0, 100, 400, 100]]])
    const group = { engine: e, stimulusId: STIM, ranges: sharedRanges([0, 1]), range: {} }
    const before = queryGroup(inst, group)
    // A small image around P0 only: P1's fixation falls off the map.
    e.applyMedia(mediaPatch([{ stimulus: STIM, width: 200, height: 200 }]))
    const after = queryGroup(inst, group)
    if (before.shape !== 'participant-pair-matrix' || after.shape !== 'participant-pair-matrix') throw new Error('shape')
    expect(before.matrix[1]).toBe(0)
    expect(after.matrix[1]).toBeNaN()
  })
})

describe('scangraph Auto threshold', () => {
  // Pairs (0,1) 0.9, (0,2) 0.8, (1,2) 0.7: a high-baseline metric.
  const sim: ScanpathSimilarityData = {
    labels: ['a', 'b', 'c'],
    participantIds: [0, 1, 2],
    matrix: Float64Array.from([1, 0.9, 0.8, 0.9, 1, 0.7, 0.8, 0.7, 1]),
    size: 3,
  }

  it('keeps a manual threshold', () => {
    expect(resolvedThreshold(sim, { threshold: 0.75, edgePercent: 5 })).toBe(0.75)
  })

  it('at 0 draws the requested share of pairs', () => {
    expect(resolvedThreshold(sim, { threshold: 0, edgePercent: 34 })).toBe(0.9)
    expect(resolvedThreshold(sim, { threshold: 0, edgePercent: 67 })).toBe(0.8)
  })

  it('links the closest pair when the share rounds down to none', () => {
    expect(resolvedThreshold(sim, { threshold: 0, edgePercent: 5 })).toBe(0.9)
    expect(resolvedThreshold(sim, { threshold: 0, edgePercent: 0 })).toBe(1)
  })
})

describe('sparse overlap', () => {
  const dense = (a: Float32Array, b: Float32Array) => {
    let sum = 0
    for (let c = 0; c < a.length; c++) sum += a[c] < b[c] ? a[c] : b[c]
    return sum
  }
  let s = 11
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 0x100000000)
  const map = (n: number, fill: number) => Float32Array.from({ length: n }, () => (rnd() < fill ? rnd() : 0))

  it('equals the sum over every cell of the dense maps, exactly', () => {
    for (let t = 0; t < 500; t++) {
      const n = 1 + Math.floor(rnd() * 300)
      const a = map(n, rnd())
      const b = map(n, rnd())
      if (t % 3 === 0) a[0] = b[0] = a[n - 1] = b[n - 1] = 0.5
      expect(overlap(sparseOf(a), sparseOf(b))).toBe(dense(a, b))
    }
  })

  it('keeps only the non-zero cells', () => {
    const m = sparseOf(Float32Array.of(0, 1, 2, 0, 0, 3, 0))
    expect(Array.from(m.runs)).toEqual([1, 3, 0, 5, 6, 2])
    expect(Array.from(m.values)).toEqual([1, 2, 3])
    expect(sparseOf(new Float32Array(4)).values.length).toBe(0)
  })
})

describe('the codebook of a metric export', () => {
  const codebook = async (stimuli: Fix[][][], radius: number, stimulusIds: number[]) => {
    const engine = makeTestEngine(
      stimuli.map(ps => ps.map(fs => fs.map(([s, e]) => [s, e, 0]))),
      {
        spatial: stimuli.map(ps => ps.map(fs => fs.map(([, , x, y]) => [x, y]))),
        metricInstances: [{ ...testInstance('heatmapOverlap', { kind: 'identity-participant-pair-matrix' }, { params: { radius } }), id: 'overlap' }],
      }
    )
    const table = await exportMetrics(engine, { fileName: 'm', participantIds: [0, 1], stimulusIds, metricInstanceIds: ['overlap'], format: 'long', includeCodebook: true })
    return { engine, text: table.codebookContent ?? '' }
  }
  const people: Fix[][] = [[[0, 100, 100, 100], [100, 300, 400, 100]], [[0, 100, 120, 100], [100, 300, 800, 500]]]
  const near: Fix[][] = [[[0, 100, 10, 10], [100, 300, 40, 30]], [[0, 100, 12, 10], [100, 300, 60, 50]]]

  it('gives the radius Auto stood for, once where it is the same and per stimulus where it differs', async () => {
    const { engine, text } = await codebook([people, people], 0, [0, 1])
    const radius = autoRadiusText(engine, 0) ?? 'none'
    expect(radius).toMatch(/^[0-9.]+ \(5 % of the fixations' extent, as this stimulus has no visual angle for everyone\)$/)
    expect(text).toContain(`auto radius = ${radius}`)
    expect(text).not.toContain(' on S0')

    // Two screens, so a radius in degrees differs by stimulus.
    const other = await codebook([people, near], 0, [0, 1])
    const row = { stimulus: EVERY, recording: SHARED, widthPx: 1000, heightPx: 600, widthMm: 500, heightMm: 300, distanceMm: 600 }
    other.engine.applyMedia({ screens: [{ id: 0, row }, { id: 1, row: { ...row, stimulus: 1, widthPx: 2000, heightPx: 1200 } }] })
    const own = [0, 1].map(id => autoRadiusText(other.engine, id))
    expect(own[0]).toContain("3° at the stimulus's median of")
    expect(own[0]).not.toBe(own[1])
    const again = await exportMetrics(other.engine, { fileName: 'm', participantIds: [0, 1], stimulusIds: [0, 1], metricInstanceIds: ['overlap'], format: 'long', includeCodebook: true })
    expect(again.codebookContent).toContain(`auto radius = ${own[0]} on S0; ${own[1]} on S1`)
  })

  it('adds nothing to a typed radius', async () => {
    const { text } = await codebook([people, people], 50, [0])
    expect(text).toContain('radius 50')
    expect(text).not.toContain('auto radius')
  })
})
