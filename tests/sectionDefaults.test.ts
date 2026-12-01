import { describe, expect, it } from 'vitest'
import { fieldDefault, sameValue, tracksDefault } from '$lib/plots/shared/components/sections/defaults'

describe('changed-from-default', () => {
  it('tracks settings, not data picks or display text', () => {
    expect(tracksDefault({ kind: 'enum', key: 'view', label: 'View', options: [] })).toBe(true)
    expect(tracksDefault({ kind: 'number', key: 'radius', label: 'R' })).toBe(true)
    expect(tracksDefault({ kind: 'boolean', key: 'b', label: 'B' })).toBe(true)
    expect(tracksDefault({ kind: 'enum', key: 'stimulusId', valueKind: 'number', label: 'S', options: [] })).toBe(false)
    expect(tracksDefault({ kind: 'info', description: 'x' })).toBe(false)
    expect(tracksDefault({ kind: 'metrics', key: 'metricInstanceIds' })).toBe(false)
  })

  it('reads the plot default before the field default', () => {
    const f = { kind: 'number' as const, key: 'radius', label: 'R', default: 3 }
    expect(fieldDefault(f, { radius: 0 })).toBe(0)
    expect(fieldDefault(f, {})).toBe(3)
  })

  it('compares by value, unset as null', () => {
    expect(sameValue([0, 0], [0, 0])).toBe(true)
    expect(sameValue(undefined, null)).toBe(true)
    expect(sameValue(1, 2)).toBe(false)
  })
})
