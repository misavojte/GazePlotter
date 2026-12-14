import { describe, expect, it } from 'vitest'
import { NONE, PartTable, inversePatch } from '$lib/data/parts/table'
import { colourPatch, joinPatch, orderPatch, ownPatch, readLibrary, relead, renamePatch, rowLibrary, rowsPatch, writeLibrary, PART_ROW } from '$lib/data/parts/library'

/** The table as names, so two tables compare by what a reader sees. */
const shape = (t: PartTable) => ({
  items: Array.from(t.order, id => [id, t.itemName[id], t.itemColor[id]]),
  parts: Array.from({ length: t.partIds }, (_, p) => [t.partName[p], t.partItem[p]]),
})

describe('row libraries (lead ids)', () => {
  it('builds one item per name (case and outer spaces aside), the first row leading', () => {
    const t = rowLibrary(['P1', 'P2', ' P1 ', 'p1'])
    expect(shape(t).items.map(i => i[1])).toEqual(['P1', 'P2'])
    expect(Array.from(t.partItem)).toEqual([0, 1, 0, 0])
    expect(t.partsOf(0)).toEqual([0, 2, 3])
  })

  it('a join takes the lowest row as the item id, and its inverse restores the table exactly', () => {
    const t = rowLibrary(['A', 'B', 'C'])
    // C joins into B: B keeps its id (1 < 2).
    const p1 = joinPatch(t, [2], 1, 'lead')
    const t1 = t.apply(p1)
    expect(shape(t1).items).toEqual([[0, 'A', ''], [1, 'B', '']])
    expect(Array.from(t1.partItem)).toEqual([0, 1, 1])
    // B (rows 1, 2) joins into... A joins into B: the item takes row 0 and B's name.
    const p2 = joinPatch(t1, [0], 1, 'lead')
    const t2 = t1.apply(p2)
    expect(shape(t2).items).toEqual([[0, 'B', '']])
    expect(Array.from(t2.partItem)).toEqual([0, 0, 0])
    expect(shape(t2.apply(inversePatch(t1, p2)))).toEqual(shape(t1))
    expect(shape(t1.apply(inversePatch(t, p1)))).toEqual(shape(t))
  })

  it('making the lowest row its own moves the item to its next lowest row', () => {
    const t = rowLibrary(['A', 'B', 'C']).apply({})
    const joined = t.apply(joinPatch(t, [1, 2], 0, 'lead'))
    const own = ownPatch(joined, 0, 'A again', 'lead')
    const after = joined.apply(own)
    expect(shape(after).items).toEqual([[1, 'A', ''], [0, 'A again', '']])
    expect(Array.from(after.partItem)).toEqual([0, 1, 1])
    expect(shape(after.apply(inversePatch(joined, own)))).toEqual(shape(joined))
  })

  it('renames, recolours and reorders by item.put', () => {
    const t = rowLibrary(['A', 'B'], ['#111', '#222'])
    const t1 = t.apply(renamePatch(t, 1, ' Bee ')).apply(colourPatch(t, 0, '#333')).apply(orderPatch([1, 0]))
    expect(shape(t1).items).toEqual([[1, 'Bee', '#222'], [0, 'A', '#333']])
  })

  it('appends rows, joining a name that is there', () => {
    const t = rowLibrary(['A', 'B']).apply(rowsPatch(rowLibrary(['A', 'B']), ['C', 'A']))
    expect(Array.from(t.partItem)).toEqual([0, 1, 2, 0])
    expect(t.partName[3]).toBe('A')
  })
})

describe('library files', () => {
  it('writes items by position and parts as positions, bare when named like their item, and reads them back', () => {
    const t = rowLibrary(['P1', 'P2', 'P1_b'])
    const joined = t.apply(joinPatch(t, [2], 0, 'lead')).apply(orderPatch([1, 0]))
    const { file } = writeLibrary(joined, [PART_ROW], false)
    expect(file).toEqual({ items: ['P2', 'P1'], parts: [[1, 0, [1, 'P1_b']]] })
    const back = readLibrary(JSON.parse(JSON.stringify(file)), [PART_ROW], false, 'lead', 'participants')
    expect(shape(back)).toEqual(shape(joined))
  })

  it('keeps colours and free ids, and refuses a damaged file', () => {
    const free = new PartTable({ itemName: ['Click'], itemColor: ['#888'], order: Uint32Array.of(0), partKind: Uint8Array.of(0, 1), partName: ['click', 'Click'], partItem: Uint32Array.of(0, NONE), except: new Uint32Array(0) })
    const { file } = writeLibrary(free, [0, 1], true)
    expect(file).toEqual({ items: [['Click', '#888']], parts: [[[0, 'click']], [[-1, 'Click']]] })
    expect(shape(readLibrary(file, [0, 1], true, 'free', 'channels'))).toEqual(shape(free))
    expect(() => readLibrary({ items: ['A', 'A'], parts: [[0, 1]] }, [PART_ROW], false, 'lead', 'stimuli')).toThrow(/Invalid workspace file: stimuli/)
    expect(() => readLibrary({ items: ['A', 'B'], parts: [[0]] }, [PART_ROW], false, 'lead', 'stimuli')).toThrow(/has no row/)
  })

  it('relead gives each item its lowest part as id', () => {
    const t = new PartTable({ itemName: ['X', 'Y'], itemColor: ['', ''], order: Uint32Array.of(1, 0), partKind: new Uint8Array(3), partName: ['a', 'b', 'c'], partItem: Uint32Array.of(1, 0, 1), except: new Uint32Array(0) })
    const r = relead(t)
    expect(shape(r).items).toEqual([[0, 'Y', ''], [1, 'X', '']])
    expect(Array.from(r.partItem)).toEqual([0, 1, 0])
  })
})
