import { Cursor } from './cursor'
import { refuse, safeNumber } from '../lib/refuse'

/**
 * A reader of .NET BinaryFormatter streams (MS-NRBF), the format BeGaze keeps
 * its AOI lists, frame tables and event stream headers in. It yields plain
 * values: objects by class and member name, arrays, primitives (64-bit
 * integers as bigint), with every reference resolved. Record types the spec
 * leaves untyped or for remoting are refused by number.
 */

export type NrbfValue = null | boolean | number | bigint | string | NrbfObject | NrbfValue[]

/** One serialized object: its class, the library that declared it (null for mscorlib) and its members in order. */
export class NrbfObject {
  constructor(
    readonly className: string,
    readonly library: string | null,
    readonly members: Map<string, NrbfValue>
  ) {}

  get(name: string): NrbfValue {
    if (!this.members.has(name)) refuse(`${this.className} has no member ${name}`)
    return this.members.get(name) ?? null
  }

  private typed<T extends NrbfValue>(name: string, kind: string, ok: (v: NrbfValue) => v is T): T {
    const value = this.get(name)
    if (!ok(value)) return refuse(`${this.className}.${name} is not ${kind}`)
    return value
  }

  number = (name: string): number => this.typed(name, 'a number', (v): v is number => typeof v === 'number')
  boolean = (name: string): boolean => this.typed(name, 'a boolean', (v): v is boolean => typeof v === 'boolean')
  string = (name: string): string => this.typed(name, 'a string', (v): v is string => typeof v === 'string')
  /** A 64-bit integer member as a Number, refused beyond 2^53. */
  integer = (name: string): number => safeNumber(this.typed(name, 'a 64-bit integer', (v): v is bigint => typeof v === 'bigint'), `${this.className}.${name}`)
  object = (name: string): NrbfObject => this.typed(name, 'an object', (v): v is NrbfObject => v instanceof NrbfObject)
  array = (name: string): NrbfValue[] => this.typed(name, 'an array', (v): v is NrbfValue[] => Array.isArray(v))
  /** The value of an enum member (`value__`). */
  enumValue = (name: string): number => this.object(name).number('value__')
}

/** The live items of a `List<T>` or `ArrayList`: its backing array up to `_size`. */
export function listItems(list: NrbfObject): NrbfValue[] {
  const items = list.array('_items')
  const size = list.number('_size')
  if (!Number.isInteger(size) || size < 0 || size > items.length) refuse(`${list.className} has ${size} items in an array of ${items.length}`)
  return items.slice(0, size)
}

/** `value` as an object of a class whose name starts with `prefix`, refused otherwise. */
export function objectOf(value: NrbfValue, prefix: string, what: string): NrbfObject {
  if (!(value instanceof NrbfObject)) return refuse(`${what} is not an object`)
  if (!value.className.startsWith(prefix)) return refuse(`${what} is ${value.className}, not ${prefix}`)
  return value
}

// ── Reading ──

/** A reference to an object id, replaced once the whole stream is read. */
class Ref {
  constructor(readonly id: number) {}
}

/** A run of nulls in an array. */
class Nulls {
  constructor(readonly count: number) {}
}

/** The end of the stream. */
const END = Symbol('end')

interface MemberType {
  name: string
  binaryType: number
  /** The primitive type of a Primitive or PrimitiveArray member. */
  primitive: number
}

interface ClassInfo {
  name: string
  library: string | null
  members: MemberType[]
}

type Read = NrbfValue | Ref | Nulls | typeof END
type Slot = NrbfValue | Ref

const PRIMITIVE = 0
const SYSTEM_CLASS = 3
const CLASS = 4
const PRIMITIVE_ARRAY = 7

class Reader {
  readonly objects = new Map<number, NrbfValue>()
  readonly classes = new Map<number, ClassInfo>()
  readonly libraries = new Map<number, string>()
  /** Every object and array, for resolving references after the stream. */
  readonly holders: (Map<string, Slot> | Slot[])[] = []

  constructor(readonly c: Cursor) {}

  primitive(type: number): NrbfValue {
    const c = this.c
    switch (type) {
      case 1:
        return c.u8() !== 0
      case 2:
        return c.u8()
      case 3:
        return this.char()
      case 5:
        return c.string()
      case 6:
        return c.f64()
      case 7:
        return c.i16()
      case 8:
        return c.i32()
      case 9:
      case 12:
      case 13:
        return c.i64()
      case 10:
        return c.i8()
      case 11:
        return c.f32()
      case 14:
        return c.u16()
      case 15:
        return c.u32()
      case 16:
        return c.u64()
      case 17:
        return null
      case 18:
        return c.string()
    }
    return refuse(`primitive type ${type} at byte ${this.c.pos}`)
  }

  /** One UTF-8 encoded character. */
  char(): string {
    const lead = this.c.bytes[this.c.pos]
    const length = lead < 0x80 ? 1 : lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : 2
    return new TextDecoder().decode(this.c.slice(length))
  }

  memberTypes(count: number): MemberType[] {
    const names: string[] = []
    for (let i = 0; i < count; i++) names.push(this.c.string())
    const types = names.map(() => this.c.u8())
    return names.map((name, i) => ({ name, binaryType: types[i], primitive: this.typeExtra(types[i]) }))
  }

  /** The extra type information after a binary type; the primitive type where there is one, else -1. */
  typeExtra(binaryType: number): number {
    if (binaryType === PRIMITIVE || binaryType === PRIMITIVE_ARRAY) return this.c.u8()
    if (binaryType === SYSTEM_CLASS) this.c.string()
    else if (binaryType === CLASS) {
      this.c.string()
      this.c.i32()
    } else if (binaryType > PRIMITIVE_ARRAY) refuse(`binary type ${binaryType} at byte ${this.c.pos}`)
    return -1
  }

  classInfo(): { id: number; info: ClassInfo } {
    const id = this.c.i32()
    const name = this.c.string()
    const count = this.c.i32()
    if (count < 0 || count > this.c.bytes.length) refuse(`${name} has ${count} members`)
    return { id, info: { name, library: null, members: this.memberTypes(count) } }
  }

  instance(id: number, info: ClassInfo): NrbfObject {
    const slots = new Map<string, Slot>()
    // Holds references until resolveAll replaces them, before readNrbf returns.
    const object = new NrbfObject(info.name, info.library, slots as Map<string, NrbfValue>)
    this.register(id, object)
    this.holders.push(slots)
    for (const member of info.members) {
      if (member.binaryType === PRIMITIVE) slots.set(member.name, this.primitive(member.primitive))
      else slots.set(member.name, this.value(`${info.name}.${member.name}`))
    }
    return object
  }

  register(id: number, value: NrbfValue): void {
    if (this.objects.has(id)) refuse(`object id ${id} is used twice`)
    this.objects.set(id, value)
  }

  /** A record that stands for one value: never a null run or the end. */
  value(what: string): NrbfValue | Ref {
    const read = this.record()
    if (read instanceof Nulls || read === END) return refuse(`${what} is not a value`)
    return read
  }

  /** `count` elements: records, with null runs spread. */
  elements(id: number, count: number, element: () => Read): NrbfValue[] {
    if (count < 0) refuse(`array ${id} has length ${count}`)
    const out: Slot[] = []
    // Holds references until resolveAll replaces them, before readNrbf returns.
    this.register(id, out as NrbfValue[])
    this.holders.push(out)
    while (out.length < count) {
      const read = element()
      if (read === END) refuse(`array ${id} ends early`)
      else if (read instanceof Nulls) {
        if (out.length + read.count > count) refuse(`array ${id} has more nulls than room`)
        for (let i = 0; i < read.count; i++) out.push(null)
      } else out.push(read)
    }
    return out as NrbfValue[]
  }

  binaryArray(): NrbfValue[] {
    const c = this.c
    const id = c.i32()
    const shape = c.u8()
    if (shape > 5) refuse(`binary array kind ${shape}`)
    const rank = c.i32()
    if (rank < 1 || rank > 32) refuse(`binary array rank ${rank}`)
    let count = 1
    for (let i = 0; i < rank; i++) count *= c.i32()
    if (shape >= 3) for (let i = 0; i < rank; i++) c.i32()
    const binaryType = c.u8()
    const primitive = this.typeExtra(binaryType)
    if (binaryType === PRIMITIVE) {
      if (count > c.bytes.length) refuse(`array ${id} is longer than the file`)
      return this.elements(id, count, () => this.primitive(primitive))
    }
    return this.elements(id, count, () => this.record())
  }

  record(): Read {
    const c = this.c
    const at = c.pos
    const type = c.u8()
    switch (type) {
      case 1: {
        const id = c.i32()
        const info = this.classes.get(c.i32())
        if (!info) return refuse(`an object at byte ${at} refers to a class not yet declared`)
        this.classes.set(id, info)
        return this.instance(id, info)
      }
      case 2:
      case 3:
        return refuse(`record type ${type} at byte ${at}: members without types are not read`)
      case 4:
      case 5: {
        const { id, info } = this.classInfo()
        if (type === 5) {
          const library = this.libraries.get(c.i32())
          if (library === undefined) return refuse(`${info.name} names a library not yet declared`)
          info.library = library
        }
        this.classes.set(id, info)
        return this.instance(id, info)
      }
      case 6: {
        const id = c.i32()
        const text = c.string()
        this.register(id, text)
        return text
      }
      case 7:
        return this.binaryArray()
      case 8:
        return this.primitive(c.u8())
      case 9:
        return new Ref(c.i32())
      case 10:
        return null
      case 11:
        return END
      case 12: {
        const id = c.i32()
        this.libraries.set(id, c.string())
        return this.record()
      }
      case 13:
        return new Nulls(c.u8())
      case 14:
        return new Nulls(c.i32())
      case 15: {
        const id = c.i32()
        const count = c.i32()
        const primitive = c.u8()
        if (count > c.bytes.length) refuse(`array ${id} is longer than the file`)
        return this.elements(id, count, () => this.primitive(primitive))
      }
      case 16:
      case 17: {
        const id = c.i32()
        return this.elements(id, c.i32(), () => this.record())
      }
    }
    return refuse(`record type ${type} at byte ${at}`)
  }

  resolve(slot: Slot): NrbfValue {
    if (!(slot instanceof Ref)) return slot
    if (!this.objects.has(slot.id)) refuse(`a reference to object ${slot.id}, which the stream never holds`)
    return this.objects.get(slot.id) ?? null
  }

  resolveAll(): void {
    for (const holder of this.holders) {
      if (Array.isArray(holder)) holder.forEach((slot, i) => (holder[i] = this.resolve(slot)))
      else for (const [name, slot] of holder) holder.set(name, this.resolve(slot))
    }
  }
}

export interface NrbfStream {
  root: NrbfValue
  /** The byte after the stream's MessageEnd record. */
  end: number
}

/** Reads one NRBF stream starting at `offset`, through its MessageEnd. */
export function readNrbf(bytes: Uint8Array, offset = 0): NrbfStream {
  const c = new Cursor(bytes, offset)
  if (c.u8() !== 0) refuse(`no serialization header at byte ${offset}`)
  const rootId = c.i32()
  c.i32()
  const major = c.i32()
  const minor = c.i32()
  if (major !== 1 || minor !== 0) refuse(`format version ${major}.${minor}`)
  const reader = new Reader(c)
  while (reader.record() !== END);
  reader.resolveAll()
  if (!reader.objects.has(rootId)) refuse(`the root object ${rootId} is missing`)
  return { root: reader.objects.get(rootId) ?? null, end: c.pos }
}
