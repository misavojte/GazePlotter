import { describe, it, expect } from 'vitest'
import { prepare, resolveHeatRange } from '$lib/plots/aoi-stream/core/scenePrepare'
import type { AoiStreamInput } from '$lib/plots/aoi-stream/core/view'
import type { AoiStreamPlotResult, AoiStreamPlotSettings } from '$lib/plots/aoi-stream/types'
import { timelineDomain } from '$lib/plots/shared/timelineUtils'

/** One series per row of values, 100 ms bins. */
function streamResult(values: number[][]): AoiStreamPlotResult {
  let maxValue = 0
  for (const row of values) for (const v of row) if (v > maxValue) maxValue = v
  const binCount = values[0].length
  return {
    series: values.map((row, i) => ({ id: i, label: `AOI ${i}`, color: '#ff0000', values: Float32Array.from(row) })),
    entries: [],
    listed: new Set(),
    timeline: timelineDomain(0, binCount * 100),
    binCount,
    windowSize: 100,
    stepSize: 100,
    maxTime: binCount * 100,
    participants: 1,
    maxValue,
    maxTotal: maxValue,
    topPeak: Math.max(0, ...values[0]),
    yAxisLabel: 'Dwell time / ms',
    unit: 'ms',
    windowLabel: '100 ms bins',
    timeAxisTitle: 'Elapsed time / ms (100 ms bins)',
  }
}

function input(values: number[][], colorValueRange: [number, number], alignment: AoiStreamPlotSettings['alignment'] = 'heatmap'): AoiStreamInput {
  return {
    data: streamResult(values),
    settings: { alignment, belowMinColor: '#111111', aboveMaxColor: '#eeeeee' } as AoiStreamPlotSettings,
    colorValueRange,
  }
}

/** The heatmap cells of series `s`: the ramp position, -1 below the range, 2 above it, NaN for no colour. */
function cells(values: number[][], range: [number, number], s = 0): number[] {
  const p = prepare(input(values, range))
  return Array.from(p.heat?.cells.subarray(s * p.bins, (s + 1) * p.bins) ?? [])
}

describe('resolveHeatRange', () => {
  it('auto max is the data max, an explicit max wins, empty data falls back to 1', () => {
    expect(resolveHeatRange([0, 0], 7)).toEqual([0, 7])
    expect(resolveHeatRange([1, 5], 7)).toEqual([1, 5])
    expect(resolveHeatRange([0, 0], 0)).toEqual([0, 1])
  })
})

describe('AOI Timeline heatmap out-of-bounds fills', () => {
  it('a zero bin takes no colour even under an explicit floor', () => {
    expect(cells([[0, 1, 3]], [2, 0])[0]).toBeNaN()
  })

  it('a positive bin under the floor takes the below-min fill', () => {
    expect(cells([[0, 1, 3]], [2, 0])[1]).toBe(-1)
  })

  it('normalises the gradient from the floor, not from zero', () => {
    const c = cells([[2, 4, 6]], [2, 6])
    expect(c[0]).toBeCloseTo(0, 6)
    expect(c[1]).toBeCloseTo(0.5, 6)
    expect(c[2]).toBeCloseTo(1, 6)
  })

  it('paints above-max only under an explicit max', () => {
    const set = cells([[8, 2]], [0, 5])
    expect(set[0]).toBe(2)
    expect(set[1]).toBeCloseTo(0.4, 6)
    // Auto: the range max is the data max, so nothing can exceed it.
    const auto = cells([[8, 2]], [0, 0])
    expect(auto[0]).toBeCloseTo(1, 6)
    expect(auto[1]).toBeCloseTo(0.25, 6)
  })

  it('the ridgeline scale ignores the heatmap range', () => {
    const auto = prepare(input([[1, 4, 2]], [0, 0], 'ridgeline'))
    const explicit = prepare(input([[1, 4, 2]], [0, 100], 'ridgeline'))
    expect(Array.from(explicit.lines)).toEqual(Array.from(auto.lines))
    expect(Array.from(explicit.ridge?.baselines ?? [])).toEqual(Array.from(auto.ridge?.baselines ?? []))
  })
})
