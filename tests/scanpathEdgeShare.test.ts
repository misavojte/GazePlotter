import { describe, expect, it } from 'vitest'
import { edgeSharePercent } from '$lib/plots/scanpath-similarity/core/transformer'
import type { ScanpathSimilarityData } from '$lib/plots/scanpath-similarity/types'

/** n participants, every comparable pair scores 0 except `hits` pairs at 1; `nanPairs` are NaN. */
function simData(n: number, hits: number, nanPairs = 0): ScanpathSimilarityData {
  const matrix = new Float64Array(n * n)
  let k = 0
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++, k++) {
      matrix[i * n + j] = k < hits ? 1 : k < hits + nanPairs ? NaN : 0
    }
  }
  return { matrix } as unknown as ScanpathSimilarityData
}

describe('edgeSharePercent', () => {
  it('is 0 without comparable pairs', () => {
    expect(edgeSharePercent(simData(1, 0), 0.5)).toBe(0)
    expect(edgeSharePercent(simData(2, 0, 1), 0.5)).toBe(0)
  })

  it('is 0 with no edges', () => {
    expect(edgeSharePercent(simData(10, 0), 0.5)).toBe(0)
  })

  it('rounds a normal share to one decimal', () => {
    expect(edgeSharePercent(simData(3, 1), 0.5)).toBe(33.3)
  })

  it('keeps one decimal at 0.3 %', () => {
    expect(edgeSharePercent(simData(25, 1), 0.5)).toBe(0.3) // 1 of 300
  })

  it('shows 0.03 for 1 of 3000', () => {
    expect(edgeSharePercent(simData(78, 1), 0.5)).toBe(0.03) // 3003 pairs
  })

  it('never reads 0 while an edge draws: 1 of 24090 is 0.004', () => {
    expect(edgeSharePercent(simData(220, 1), 0.5)).toBe(0.004)
  })

  it('leaves NaN pairs out of both counts', () => {
    // 1 edge of 3 comparable pairs, 3 NaN pairs ignored
    expect(edgeSharePercent(simData(4, 1, 3), 0.5)).toBe(33.3)
  })
})
