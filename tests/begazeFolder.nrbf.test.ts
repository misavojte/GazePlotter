/**
 * The MS-NRBF reader on hand-built streams: every primitive type, the record
 * types BeGaze's files use, references both ways, and refusals.
 */
import { describe, expect, it } from 'vitest'
import { listItems, NrbfObject, readNrbf } from '$lib/data/ingest/formats/begazeFolder/nrbf'
import { Bytes, PRIM, bool, classRecord, classWithId, double, end, header, int32, int64, library, objectArrayMember, prim, primitiveArrayMember, ref, string, systemMember } from './begazeFolder.fixtures'

const root = (bytes: Uint8Array): NrbfObject => {
  const value = readNrbf(bytes).root
  if (!(value instanceof NrbfObject)) throw new Error('no object')
  return value
}

describe('readNrbf', () => {
  it('reads every primitive type', () => {
    const w = header(new Bytes(), 1)
    classRecord(w, 1, 'Prims', null, [
      bool('bool', true),
      prim('byte', PRIM.byte, x => x.u8(200)),
      prim('char', PRIM.char, x => x.u8(0xc3, 0xa9)),
      prim('decimal', PRIM.decimal, x => x.str('1.25')),
      double('double', -2.5),
      prim('int16', PRIM.int16, x => x.i16(-300)),
      int32('int32', -70000),
      int64('int64', -(2n ** 60n)),
      prim('sbyte', PRIM.sbyte, x => x.u8(0xff)),
      prim('single', PRIM.single, x => x.f32(0.5)),
      prim('timeSpan', PRIM.timeSpan, x => x.i64(10)),
      prim('dateTime', PRIM.dateTime, x => x.i64(11)),
      prim('uint16', PRIM.uint16, x => x.u8(0xff, 0xff)),
      prim('uint32', PRIM.uint32, x => x.u32(4_000_000_000)),
      prim('uint64', PRIM.uint64, x => x.u64(2n ** 63n)),
    ])
    const o = root(end(w).bytes())
    expect(Object.fromEntries(o.members)).toEqual({
      bool: true,
      byte: 200,
      char: 'é',
      decimal: '1.25',
      double: -2.5,
      int16: -300,
      int32: -70000,
      int64: -(2n ** 60n),
      sbyte: -1,
      single: 0.5,
      timeSpan: 10n,
      dateTime: 11n,
      uint16: 65535,
      uint32: 4_000_000_000,
      uint64: 2n ** 63n,
    })
    expect(o.className).toBe('Prims')
    expect(o.library).toBeNull()
    expect(o.integer('timeSpan')).toBe(10)
    expect(() => o.integer('int64')).toThrow(/Prims.int64 -?\d+ is beyond the range read exactly/)
    expect(() => o.string('bool')).toThrow(/Prims.bool is not a string/)
    expect(() => o.get('nope')).toThrow(/Prims has no member nope/)
  })

  it('resolves references forward and back, libraries, class reuse, arrays and null runs', () => {
    const w = header(new Bytes(), 1)
    library(w, 2, 'Lib, Version=1.0')
    classRecord(w, 1, 'Root', 2, [
      objectArrayMember('items', ref(5)),
      string('name', 3, 'root ✓'),
      systemMember('again', 'Root', ref(1)),
      primitiveArrayMember('numbers', PRIM.double, ref(6)),
      string('same', 0, null),
    ])
    // name was id 3; 'same' is null. Now the forward records.
    w.u8(16).i32(5).i32(6)
    classRecord(w, 7, 'Item', 2, [int32('v', 1), string('label', 8, 'a')])
    w.u8(13, 2) // two nulls
    classWithId(w, 9, 7, [int32('v', 2), { name: 'label', binaryType: 1, type: () => {}, write: ref(3) }])
    w.u8(14).i32(1) // one null
    w.u8(8).u8(PRIM.int32).i32(42) // a boxed primitive
    w.u8(15).i32(6).i32(2).u8(PRIM.double).f64(1.5).f64(2.5)
    w.u8(17).i32(10).i32(2).u8(6).i32(11).str('x').u8(10)
    w.u8(7).i32(12).u8(2).i32(2).i32(2).i32(2).u8(0).u8(PRIM.int32).i32(1).i32(2).i32(3).i32(4)
    const o = root(end(w).bytes())
    expect(o.library).toBe('Lib, Version=1.0')
    expect(o.string('name')).toBe('root ✓')
    expect(o.get('again')).toBe(o)
    expect(o.get('same')).toBeNull()
    expect(o.array('numbers')).toEqual([1.5, 2.5])
    const items = o.array('items')
    expect(items).toHaveLength(6)
    expect(items.slice(1, 4)).toEqual([null, null, expect.any(NrbfObject)])
    const second = items[3]
    if (!(second instanceof NrbfObject)) throw new Error('no item')
    expect(second.className).toBe('Item')
    expect(second.number('v')).toBe(2)
    expect(second.string('label')).toBe('root ✓')
    expect(items[4]).toBeNull()
    expect(items[5]).toBe(42)
  })

  it('reads List<T> items up to _size', () => {
    const w = header(new Bytes(), 1)
    classRecord(w, 1, 'System.Collections.Generic.List`1[[System.Double]]', null, [primitiveArrayMember('_items', PRIM.double, ref(2)), int32('_size', 2), int32('_version', 3)])
    w.u8(15).i32(2).i32(4).u8(PRIM.double).f64(1).f64(2).f64(0).f64(0)
    const list = root(end(w).bytes())
    expect(listItems(list)).toEqual([1, 2])
  })

  it('reports where the stream ends', () => {
    const w = header(new Bytes(), 1)
    classRecord(w, 1, 'A', null, [int32('v', 1)])
    const bytes = new Bytes().u8(...end(w).bytes()).u8(0xaa, 0xbb).bytes()
    expect(readNrbf(bytes).end).toBe(bytes.length - 2)
  })

  it('refuses what it does not read, by name', () => {
    const refuse = (build: (w: Bytes) => void, message: RegExp) => {
      const w = header(new Bytes(), 1)
      build(w)
      expect(() => readNrbf(w.bytes())).toThrow(message)
    }
    refuse(w => w.u8(21), /record type 21/)
    refuse(w => w.u8(3).i32(1).str('Untyped').i32(0), /record type 3 .*members without types/)
    refuse(w => classRecord(w, 1, 'A', null, [prim('p', 4, () => {})]), /primitive type 4/)
    refuse(w => end(classRecord(w, 1, 'A', null, [systemMember('b', 'B', ref(9))])), /reference to object 9/)
    refuse(w => classRecord(w, 1, 'A', 5, [int32('v', 1)]), /library not yet declared/)
    refuse(w => w.u8(1).i32(2).i32(99), /class not yet declared/)
    refuse(w => classRecord(w, 1, 'A', null, [int32('v', 1)]), /ends inside a value/)
    refuse(w => end(w.u8(16).i32(1).i32(1).u8(13, 3)), /more nulls than room/)
    expect(() => readNrbf(new Bytes().u8(0).i32(1).i32(-1).i32(2).i32(0).bytes())).toThrow(/format version 2.0/)
    expect(() => readNrbf(new Bytes().u8(5).bytes())).toThrow(/no serialization header/)
  })
})
