/**
 * The library-agnostic part table (`$lib/data/parts`): items and parts by
 * session id, the part.put move with its patch inverse, positional files and
 * the merge by name and (kind, name). Nothing here is AOI-specific.
 */
import { describe, expect, it } from 'vitest'
import { GONE, NONE, PartTable, decodeParts, encodeParts, inversePatch, mergeParts, sameNamedPart, movePatch } from '$lib/data/parts/table'

const KIND_A = 0
const KIND_B = 1

/** Items X, Y; parts a (A, in X), b (A, in Y), c (B, named like X, in X). */
const table = () =>
  PartTable.empty().apply({
    items: [
      { id: 0, rec: { name: 'X', color: '#f00' } },
      { id: 1, rec: { name: 'Y', color: '#0f0' } },
    ],
    order: Uint32Array.of(0, 1),
    parts: [
      { id: 0, rec: { kind: KIND_A, name: 'a', item: 0 } },
      { id: 1, rec: { kind: KIND_A, name: 'b', item: 1 } },
      { id: 2, rec: { kind: KIND_B, name: 'X', item: 0 } },
    ],
  })

const snapshot = (t: PartTable) => ({
  names: [...t.itemName],
  order: [...t.order],
  kinds: [...t.partKind],
  parts: [...t.partName],
  items: [...t.partItem],
  except: [...t.except],
})

describe('part.put', () => {
  it('moves a part study-wide and clears its exceptions', () => {
    const t0 = table().apply(movePatch(table(), [{ part: 0, scope: 3, item: 1 }]))
    expect(t0.itemOf(3, 0)).toBe(1)
    expect(t0.itemOf(4, 0)).toBe(0)
    const t1 = t0.apply(movePatch(t0, [{ part: 0, scope: null, item: NONE }]))
    expect(t1.partItem[0]).toBe(NONE)
    expect(t1.exceptionOf(3, 0)).toBeUndefined()
  })

  it('clears an exception that equals the study-wide item', () => {
    const t0 = table().apply(movePatch(table(), [{ part: 1, scope: 2, item: 0 }]))
    const t1 = t0.apply(movePatch(t0, [{ part: 1, scope: 2, item: 1 }]))
    expect(t1.except.length).toBe(0)
  })

  it('is undone exactly by the inverse patch', () => {
    const before = table().apply(movePatch(table(), [{ part: 2, scope: 1, item: 1 }]))
    const patch = movePatch(before, [
      { part: 0, scope: null, item: 1 },
      { part: 2, scope: null, item: NONE },
    ])
    const inverse = inversePatch(before, patch)
    const after = before.apply(patch)
    expect(snapshot(after.apply(inverse))).toEqual(snapshot(before))
  })

  it('never reuses an id: a removed item and part stay gaps an undo fills again', () => {
    const t = table()
    const patch = { items: [{ id: 1, rec: null }], order: Uint32Array.of(0), parts: [{ id: 1, rec: null }] }
    const inverse = inversePatch(t, patch)
    const gone = t.apply(patch)
    expect(gone.isItem(1)).toBe(false)
    expect(gone.partKind[1]).toBe(GONE)
    expect(gone.itemIds).toBe(2)
    expect(snapshot(gone.apply(inverse))).toEqual(snapshot(t))
  })
})

describe('files', () => {
  it('round-trip by positions, a part named like its item written bare', () => {
    const t = table().apply(movePatch(table(), [{ part: 0, scope: 1, item: NONE }]))
    const { file } = encodeParts(t, [KIND_A, KIND_B])
    expect(file.parts).toEqual([
      [[0, 'a'], [1, 'b']],
      [0],
    ])
    expect(file.except).toEqual([[1, 0, -1]])
    expect(snapshot(decodeParts(file, [KIND_A, KIND_B], 2))).toEqual(snapshot(t))
  })

  it('refuses an item named twice and a part pointing past the items', () => {
    expect(() => decodeParts({ items: [{ name: 'X', color: '' }, { name: ' X', color: '' }], parts: [], except: [] }, [KIND_A], 1)).toThrow()
    expect(() => decodeParts({ items: [{ name: 'X', color: '' }], parts: [[[3, 'a']]], except: [] }, [KIND_A], 1)).toThrow()
  })
})

describe('merge', () => {
  it('matches items by name and parts by kind and name; a part mapped elsewhere gets exceptions on the incoming scopes', () => {
    const base = table()
    const incoming = PartTable.empty().apply({
      items: [
        { id: 0, rec: { name: 'Y', color: '#00f' } },
        { id: 1, rec: { name: 'Z', color: '#ff0' } },
      ],
      order: Uint32Array.of(0, 1),
      parts: [
        { id: 0, rec: { kind: KIND_A, name: 'a', item: 0 } },
        { id: 1, rec: { kind: KIND_A, name: 'z', item: 1 } },
      ],
    })
    const { table: merged, itemTo, partTo } = mergeParts(base, incoming, sameNamedPart(base, incoming), s => s + 10, [0, 1])
    expect([...itemTo]).toEqual([1, 2])
    expect(merged.itemColor[1]).toBe('#0f0')
    expect(merged.itemName[2]).toBe('Z')
    expect(partTo[0]).toBe(0)
    // a stays in X study-wide, and counts for Y on the incoming file's stimuli.
    expect(merged.partItem[0]).toBe(0)
    expect(merged.itemOf(10, 0)).toBe(1)
    expect(merged.itemOf(11, 0)).toBe(1)
    expect(merged.itemOf(0, 0)).toBe(0)
    expect(merged.partName[partTo[1]]).toBe('z')
    expect(merged.partItem[partTo[1]]).toBe(2)
  })
})
