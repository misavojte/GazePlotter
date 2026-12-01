import { describe, it, expect } from 'vitest'
import { clampOrCentre, computeForceLayout } from '$lib/plots/scanpath-similarity/core/forceLayout'
import type { ScangraphData } from '$lib/plots/scanpath-similarity/types'

describe('clampOrCentre', () => {
  it('clamps inside a valid range', () => {
    expect(clampOrCentre(50, 0, 10)).toBe(10)
    expect(clampOrCentre(-5, 0, 10)).toBe(0)
    expect(clampOrCentre(4, 0, 10)).toBe(4)
  })

  it('centres when the range is inverted', () => {
    expect(clampOrCentre(0, 16, 4)).toBe(10)
    expect(clampOrCentre(99, 16, 4)).toBe(10)
  })
})

describe('computeForceLayout in a frame narrower than its margins', () => {
  it('centres nodes on that axis instead of pinning them to the minimum edge', () => {
    const data = {
      nodes: [
        { id: 0, label: 'A', group: 0 },
        { id: 1, label: 'B', group: 0 },
      ],
      links: [],
    } as unknown as ScangraphData
    // width 20 -> xMin 16, xMax 4: no valid range, midpoint is 10
    const { nodes } = computeForceLayout(data, 20, 400, 20)
    for (const node of nodes) expect(node.x).toBe(10)
  })
})
