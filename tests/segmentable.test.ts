import { describe, expect, it } from 'vitest'
import { segmentable } from '$lib/plots/shared/components/sections/segmentable'
import type { SectionField } from '$lib/plots/definePlot'

const enumOf = (labels: string[]): SectionField => ({
  kind: 'enum',
  key: 'k',
  label: 'K',
  options: labels.map(l => ({ label: l, value: l })),
})

describe('segmentable', () => {
  it('takes 2â€“3 short options fixed in code', () => {
    expect(segmentable(enumOf(['Duration', 'Count']))).toBe(true)
    expect(segmentable(enumOf(['Absolute', 'Relative', 'Ordinal']))).toBe(true)
    expect(segmentable(enumOf(['Time gradient', 'Solid']))).toBe(true)
  })

  it('allows longer labels for two options than for three', () => {
    expect(segmentable(enumOf(['Time gradient', 'Solid', 'None']))).toBe(false)
  })

  it('keeps longer lists, long labels and computed options as selects', () => {
    expect(segmentable(enumOf(['A', 'B', 'C', 'D']))).toBe(false)
    expect(segmentable(enumOf(['One']))).toBe(false)
    expect(segmentable(enumOf(['Share per participant', 'Mean']))).toBe(false)
    expect(segmentable({ kind: 'enum', key: 'k', label: 'K', options: () => [] })).toBe(false)
    expect(segmentable({ kind: 'boolean', key: 'b', label: 'B' })).toBe(false)
  })
})
