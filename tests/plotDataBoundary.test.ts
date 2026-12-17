/**
 * The reactive/plain boundary for plot data derivation (`usePlotData`).
 *
 * The rune wiring is thin ($derived + untrack); the logic that carries the
 * contract lives in the snapshot gate and is tested here directly:
 *  - transforms receive a PLAIN, deeply-frozen clone, never the live object
 *  - deep-equal noise keeps a STABLE reference (no downstream re-derivation)
 *  - ignored keys (a plot's highlights) are stripped and never invalidate
 *  - a real content change produces a fresh frozen snapshot
 */
import { describe, expect, it } from 'vitest'
import { sameValue } from '$lib/data/fields'
import {
  createSettingsGate,
  createStagedDeriver,
  snapshotSettings,
} from '$lib/plots/shared/plotData.svelte'
import { memoKeyed } from '$lib/shared/memo'

type Settings = {
  stimulusId: number
  timeline: string
  limits: Record<number, [number, number]>
  metricInstanceIds: string[]
  highlights?: string[]
}

const base = (): Settings => ({
  stimulusId: 0,
  timeline: 'absolute',
  limits: { 0: [0, 100] },
  metricInstanceIds: ['m1'],
  highlights: [],
})

describe('createSettingsGate', () => {
  it('returns a plain deep clone, not the input object', () => {
    const gate = createSettingsGate<Settings>()
    const input = base()
    const snap = gate(input)
    expect(snap).not.toBe(input)
    expect(snap.limits).not.toBe(input.limits)
    expect(snap).toEqual(input)
  })

  it('freezes the snapshot deeply (transforms cannot mutate their input)', () => {
    const gate = createSettingsGate<Settings>()
    const snap = gate(base())
    expect(Object.isFrozen(snap)).toBe(true)
    expect(Object.isFrozen(snap.limits)).toBe(true)
    expect(Object.isFrozen(snap.limits[0])).toBe(true)
    expect(Object.isFrozen(snap.metricInstanceIds)).toBe(true)
    expect(() => {
      ;(snap as { stimulusId: number }).stimulusId = 1
    }).toThrow()
    expect(() => {
      snap.metricInstanceIds.push('m2')
    }).toThrow()
  })

  it('keeps a stable reference when a rebuilt object is deep-equal (spread noise)', () => {
    const gate = createSettingsGate<Settings>()
    const first = gate(base())
    const second = gate({ ...base(), limits: { 0: [0, 100] } })
    expect(second).toBe(first)
  })

  it('returns a fresh snapshot when content actually changes', () => {
    const gate = createSettingsGate<Settings>()
    const first = gate(base())
    const second = gate({ ...base(), stimulusId: 2 })
    expect(second).not.toBe(first)
    expect(second.stimulusId).toBe(2)
    // and the change survives a further noise read
    const third = gate({ ...base(), stimulusId: 2 })
    expect(third).toBe(second)
  })

  it('detects nested changes (record values, array elements)', () => {
    const gate = createSettingsGate<Settings>()
    const first = gate(base())
    const changed = base()
    changed.limits[0] = [0, 250]
    expect(gate(changed)).not.toBe(first)
    const arrChanged = base()
    arrChanged.limits[0] = [0, 250]
    arrChanged.metricInstanceIds = ['m1', 'm2']
    expect(gate(arrChanged)).not.toBe(gate(changed))
  })

  it('strips ignored keys and never invalidates on their changes', () => {
    const gate = createSettingsGate<Settings>(['highlights'])
    const first = gate(base())
    expect('highlights' in first).toBe(false)
    const highlightClick = { ...base(), highlights: ['aoi-3'] }
    expect(gate(highlightClick)).toBe(first)
    const anotherClick = { ...base(), highlights: ['aoi-3', 'aoi-7'] }
    expect(gate(anotherClick)).toBe(first)
    // a real key change still invalidates
    expect(gate({ ...base(), timeline: 'ordinal' })).not.toBe(first)
  })
})

describe('snapshotSettings', () => {
  it('returns a frozen plain clone for boundary call sites (export deriveView)', () => {
    const input = base()
    const snap = snapshotSettings(input)
    expect(snap).not.toBe(input)
    expect(snap).toEqual(input)
    expect(Object.isFrozen(snap)).toBe(true)
    expect(Object.isFrozen(snap.limits)).toBe(true)
  })
})

describe('sameValue', () => {
  it('primitives and NaN', () => {
    expect(sameValue(1, 1)).toBe(true)
    expect(sameValue(NaN, NaN)).toBe(true)
    expect(sameValue(0, -0)).toBe(true)
    expect(sameValue(1, '1')).toBe(false)
    expect(sameValue(null, undefined)).toBe(false)
    expect(sameValue(undefined, undefined)).toBe(true)
  })

  it('arrays', () => {
    expect(sameValue([1, [2, 3]], [1, [2, 3]])).toBe(true)
    expect(sameValue([1, 2], [1, 2, 3])).toBe(false)
    expect(sameValue([1, 2], { 0: 1, 1: 2 })).toBe(false)
  })

  it('objects, including missing-vs-undefined keys', () => {
    expect(sameValue({ a: { b: 1 } }, { a: { b: 1 } })).toBe(true)
    expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(false)
    expect(sameValue({ a: undefined }, { b: undefined })).toBe(false)
    expect(sameValue({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true)
  })

  it('typed arrays without Object.keys string allocations', () => {
    expect(sameValue(Float64Array.of(1, NaN, 3), Float64Array.of(1, NaN, 3))).toBe(true)
    expect(sameValue(Float64Array.of(1, 2), Float32Array.of(1, 2))).toBe(false)
    expect(sameValue(Uint32Array.of(1, 2), [1, 2])).toBe(false)
  })
})

describe('createStagedDeriver & memoKeyed', () => {
  it('skips compute on displayKeys edits and skips both on ignored edits', () => {
    let computes = 0
    let dresses = 0
    const derive = createStagedDeriver<Settings & { colorScale?: string }, { stim: number }, { stim: number; color: string }>(
      {
        displayKeys: ['colorScale'],
        compute: s => {
          computes++
          return { stim: s.stimulusId }
        },
        dress: (c, s) => {
          dresses++
          return { stim: c.stim, color: s.colorScale ?? 'default' }
        },
      },
      ['highlights']
    )

    expect(derive({ ...base(), colorScale: 'viridis' }, 1)).toEqual({ stim: 0, color: 'viridis' })
    expect([computes, dresses]).toEqual([1, 1])

    // Highlight toggle: neither compute nor dress runs.
    expect(derive({ ...base(), colorScale: 'viridis', highlights: ['aoi-1'] }, 1)).toEqual({ stim: 0, color: 'viridis' })
    expect([computes, dresses]).toEqual([1, 1])

    // Display-only change: dress runs, compute stays cached.
    expect(derive({ ...base(), colorScale: 'magma', highlights: ['aoi-1'] }, 1)).toEqual({ stim: 0, color: 'magma' })
    expect([computes, dresses]).toEqual([1, 2])

    // Compute-key change: both run.
    expect(derive({ ...base(), stimulusId: 3, colorScale: 'magma' }, 1)).toEqual({ stim: 3, color: 'magma' })
    expect([computes, dresses]).toEqual([2, 3])
  })

  it('memoKeyed matches numeric keys value by value, keeping the most recent', () => {
    const cache = memoKeyed<object, { n: number }>(2)
    const anchor = {}
    let builds = 0
    const build = () => ({ n: ++builds })
    const a = cache(anchor, Float64Array.of(1, 0, 100), build)
    expect(cache(anchor, Float64Array.of(1, 0, 100), build)).toBe(a)
    expect(builds).toBe(1)
    // NaN (a missing part) matches NaN.
    const b = cache(anchor, Float64Array.of(2, Number.NaN), build)
    expect(cache(anchor, Float64Array.of(2, Number.NaN), build)).toBe(b)
    // Key 1 is used again, so key 2 is the oldest and goes when key 3 arrives.
    expect(cache(anchor, Float64Array.of(1, 0, 100), build)).toBe(a)
    cache(anchor, Float64Array.of(3), build)
    expect(cache(anchor, Float64Array.of(1, 0, 100), build)).toBe(a)
    expect(builds).toBe(3)
    // Another anchor has its own results.
    expect(cache({}, Float64Array.of(1, 0, 100), build)).not.toBe(a)
  })
})
