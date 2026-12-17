import { describe, expect, it } from 'vitest'
import { matchRows, splitNames } from '$lib/data/ingest/workspace/matchRows'
import { NONE, type PartTable } from '$lib/data/parts/table'
import { tableOfRows } from './helpers/libraryTables'

const STIMULI = { one: 'stimulus', many: 'stimuli' }

/** `incoming` matched to `base`, the names split over both and `others`. */
const match = (base: PartTable, incoming: PartTable, others: PartTable[] = []) => {
  const { partOf, warnings, incoming: named } = matchRows(base, incoming, splitNames([base, incoming, ...others]), STIMULI, 'b.gazeplotter')
  return { to: Array.from(partOf, p => (p === NONE ? null : p)), warnings, names: Array.from(named.order, id => named.itemName[id]) }
}
const t = tableOfRows

describe('names that stand for two things', () => {
  it('is split when the files together give it two names, whichever comes first', () => {
    const files = [t([['map.png', 'Pre']]), t([['map.png']]), t([['map.png', 'Post']])]
    expect([...splitNames(files)]).toEqual([['map.png', ['Pre', 'Post']]])
    expect([...splitNames([...files].reverse())]).toEqual([['map.png', ['Post', 'Pre']]])
  })

  it('is split when one file holds it under two items', () => {
    expect([...splitNames([t([['map.png'], ['map.png', 'Pre']])])]).toEqual([['map.png', ['Pre']]])
  })

  it('is not split by one name given, by capitals, or by a join under one of the names in the file', () => {
    expect(splitNames([t([['map.png', 'Pre']]), t([['map.png']]), t([['map.png', 'pre ']])]).size).toBe(0)
    expect(splitNames([t([['P01_pre', 'P01'], ['P01_post', 'P01']]), t([['P01_pre', 'P01_pre'], ['P01_post', 'P01_pre']])]).size).toBe(0)
  })
})

describe('the rows of another file', () => {
  it('same name in the file and same name shown: the same row, several in order', () => {
    expect(match(t([['a', 'X'], ['a', 'X'], ['b']]), t([['b'], ['a', 'x'], ['a', 'X']]))).toMatchObject({ to: [2, 0, 1], warnings: [] })
  })

  it('a name given in one file only: the base row, and the name given is said where it is lost', () => {
    expect(match(t([['map.png', 'Pre']]), t([['map.png']]))).toMatchObject({ to: [0], warnings: [] })
    expect(match(t([['map.png']]), t([['map.png', 'Post']]))).toMatchObject({ to: [0], warnings: ['map.png is named Post in b.gazeplotter. It stays map.png.'] })
  })

  it('a file that knows both names: each row to its own, in either order', () => {
    const base = t([['map.png', 'Pre'], ['map.png', 'Post']])
    expect(match(base, t([['map.png', 'Post']]))).toMatchObject({ to: [1], warnings: [] })
    expect(match(base, t([['map.png', 'Post'], ['map.png', 'Pre']]))).toMatchObject({ to: [1, 0], warnings: [] })
  })

  it('a name nobody gave beside two given ones is its own', () => {
    expect(match(t([['map.png', 'Pre']]), t([['map.png']]), [t([['map.png', 'Post']])])).toEqual({
      to: [null],
      warnings: ['map.png could be Pre or Post: kept as its own stimulus, map.png.'],
      names: ['map.png'],
    })
  })

  it('two new names for one the base has: three', () => {
    const said = (a: string, b: string) => [`map.png is map.png here and ${a} and ${b} in b.gazeplotter: kept as three stimuli.`]
    expect(match(t([['map.png']]), t([['map.png', 'Pre'], ['map.png', 'Post']]))).toMatchObject({ to: [null, null], warnings: said('Pre', 'Post') })
    expect(match(t([['map.png']]), t([['map.png', 'Post'], ['map.png', 'Pre']]))).toMatchObject({ to: [null, null], warnings: said('Post', 'Pre') })
  })

  it('different names in the files shown under one name are one, and that is said, whoever gave the name', () => {
    const said = (here: string, there: string) => [`${here} here and ${there} in b.gazeplotter are one stimulus: both are named Map.`]
    expect(match(t([['a.png', 'Map']]), t([['b.png', 'Map']])).warnings).toEqual(said('a.png', 'b.png'))
    expect(match(t([['Map']]), t([['b.png', 'Map']])).warnings).toEqual(said('Map', 'b.png'))
    expect(match(t([['a.png', 'Map']]), t([['a.png', 'Map'], ['b.png', 'Map']])).warnings).toEqual([])
  })

  it('takes a free name where another base stimulus was named map.png', () => {
    const base = t([['map.png', 'Pre'], ['map.png', 'Post'], ['other.png', 'map.png']])
    expect(match(base, t([['map.png'], ['x', 'map.png (2)']]))).toEqual({
      to: [null, null],
      warnings: ['map.png could be Pre or Post: kept as its own stimulus, map.png (3).'],
      names: ['map.png (3)', 'map.png (2)'],
    })
  })

  it('says three, then how many more', () => {
    const rows = (suffix: string, n: number) => t(Array.from({ length: n }, (_, i) => [`s${i}`, `s${i} ${suffix}`]))
    expect(match(rows('pre', 5), rows('post', 5)).warnings.slice(2)).toEqual([
      's2 is s2 pre here and s2 post in b.gazeplotter: kept as two stimuli.',
      'and 2 more stimuli are kept apart.',
    ])
    expect(match(rows('pre', 4), rows('post', 4)).warnings[3]).toBe('and 1 more stimulus is kept apart.')
  })
})
