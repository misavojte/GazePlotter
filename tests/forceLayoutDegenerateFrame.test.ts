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

  it('returns the bound when lo equals hi', () => {
    expect(clampOrCentre(0, 7, 7)).toBe(7)
    expect(clampOrCentre(99, 7, 7)).toBe(7)
  })
})

describe('computeForceLayout in a frame narrower than its margins', () => {
  it('centres nodes on both axes instead of pinning them to the minimum edge', () => {
    const data = {
      nodes: [
        { id: 0, label: 'A', group: 0 },
        { id: 1, label: 'B', group: 0 },
      ],
      links: [],
    } as unknown as ScangraphData
    // 20x20: internalPad = max(16, 1) = 16, so min 16 > max 4 on both axes (old code gave 16); midpoint is 10
    const { nodes } = computeForceLayout(data, 20, 20, 20)
    for (const node of nodes) {
      expect(Number.isFinite(node.x)).toBe(true)
      expect(Number.isFinite(node.y)).toBe(true)
      expect(node.x).toBe(10)
      expect(node.y).toBe(10)
    }
  })

  it('keeps the axis that has room finite when only the other axis is degenerate', () => {
    const data = {
      nodes: [
        { id: 0, label: 'A', group: 0 },
        { id: 1, label: 'B', group: 0 },
      ],
      links: [],
    } as unknown as ScangraphData
    // 20x400, 20 iterations: internal padding 16 makes usable width negative (-12) and usable height positive (368)
    const { nodes } = computeForceLayout(data, 20, 400, 20)
    for (const node of nodes) {
      expect(node.x).toBe(10)
      expect(node.y).toBeGreaterThanOrEqual(16)
      expect(node.y).toBeLessThanOrEqual(384)
    }
  })

  it('keeps the axis that has room finite when only the height is degenerate', () => {
    const data = {
      nodes: [
        { id: 0, label: 'A', group: 0 },
        { id: 1, label: 'B', group: 0 },
      ],
      links: [],
    } as unknown as ScangraphData
    // 400x20: mirror of the case above, usable height is negative and usable width is positive
    const { nodes } = computeForceLayout(data, 400, 20, 20)
    for (const node of nodes) {
      expect(node.y).toBe(10)
      expect(node.x).toBeGreaterThanOrEqual(16)
      expect(node.x).toBeLessThanOrEqual(384)
    }
  })
})
