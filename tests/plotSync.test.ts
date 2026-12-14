import { describe, it, expect } from 'vitest'
import { syncChannel, syncKey } from '../src/lib/plots/shared/plotSync.svelte'
import { highlightRef } from '$lib/data/highlightRef'

const aoi = (id: number) => highlightRef('aoi', id)

describe('a max channel', () => {
  it('folds to the plot own value when nothing else matches', () => {
    expect(syncChannel('max').fold(syncKey(['absolute', 20]), 70)).toBe(70)
  })

  it('round-trips: set, fold, clear', () => {
    const c = syncChannel('max')
    const a = syncKey(['a', 12, 10])
    c.set(1, { key: a, value: 100 })
    c.set(2, { key: a, value: 250 })
    c.set(3, { key: syncKey(['b', 12, 10]), value: 999 }) // another group

    expect(c.fold(a, 100)).toBe(250)
    c.clear(2)
    expect(c.fold(a, 100)).toBe(100)
    c.clear(1)
    expect(c.fold(a, 0)).toBe(0)
  })

  it('set overwrites the same plot id', () => {
    const c = syncChannel('max')
    const k = syncKey([12])
    c.set(1, { key: k, value: 50 })
    c.set(1, { key: k, value: 200 })
    expect(c.fold(k, 0)).toBe(200)
    c.set(1, { key: k, value: 20 })
    expect(c.fold(k, 0)).toBe(20)
  })

  it('an opted-in plot with no data contributes nothing', () => {
    const c = syncChannel('max')
    const k = syncKey([6])
    c.set(1, { key: k, value: 0 })
    c.set(2, { key: k, value: 300 })
    expect(c.fold(k, 0)).toBe(300)
  })
})

describe('the AOI Timeline value scale', () => {
  it('plots of one width, alignment and measure read the largest own max; another measure or alignment stays apart', () => {
    const c = syncChannel('max')
    const dwell = syncKey([20, 'ridgeline', 'absoluteTime 500 ms sum'])
    c.set(1, { key: dwell, value: 2470 })
    c.set(2, { key: dwell, value: 4090 })
    c.set(3, { key: dwell, value: 3407 })
    c.set(4, { key: syncKey([20, 'ridgeline', 'relativeTime 500 ms mean']), value: 80 })
    c.set(5, { key: syncKey([20, 'heatmap', 'absoluteTime 500 ms sum']), value: 9000 })
    expect([2470, 4090, 3407].map(own => c.fold(dwell, own))).toEqual([4090, 4090, 4090])
    // A plot with a set range offers nothing, so the rest fold without it.
    c.clear(2)
    expect(c.fold(dwell, 2470)).toBe(3407)
  })
})

describe('a union channel', () => {
  it('two synced plots share the union of the items they draw', () => {
    const c = syncChannel('union')
    const k = syncKey(['absolute', 20])
    const withOutside = new Set([aoi(0), aoi(-1), aoi(-2)])
    const withoutOutside = new Set([aoi(0), aoi(-1)])
    c.set(1, { key: k, value: withOutside })
    c.set(2, { key: k, value: withoutOutside })
    c.set(3, { key: syncKey(['ordinal', 20]), value: new Set([highlightRef('event', 4)]) }) // another group

    expect([...c.fold(k, withoutOutside)]).toEqual([aoi(0), aoi(-1), aoi(-2)])
    c.clear(1)
    expect(c.fold(k, withoutOutside)).toBe(withoutOutside)
  })

  it('folds to the plot own set itself when the group adds nothing, so the reader sees no change', () => {
    const c = syncChannel('union')
    const k = syncKey([12])
    const own = new Set([aoi(-1), aoi(-2)])
    c.set(1, { key: k, value: own })
    c.set(2, { key: k, value: new Set([aoi(-1)]) })
    expect(c.fold(k, own)).toBe(own)
  })
})

describe('syncKey', () => {
  it('compares parts as a tuple, so no separator inside a part can collide', () => {
    expect(syncKey(['a|b', 'c'])).not.toBe(syncKey(['a', 'b|c']))
    expect(syncKey(['1', 2])).not.toBe(syncKey([1, 2]))
    expect(syncKey(['absolute', 20])).toBe(syncKey(['absolute', 20]))
  })
})
