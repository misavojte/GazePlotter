import { refuse } from '../lib/refuse'

const UTF8 = new TextDecoder('utf-8', { fatal: true })

/** Little-endian reads over one buffer, refusing any read past its end. */
export class Cursor {
  private readonly view: DataView
  pos: number

  constructor(
    readonly bytes: Uint8Array,
    pos = 0
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.pos = pos
  }

  /** Moves past `n` bytes, returning where they start. */
  private take(n: number): number {
    const at = this.pos
    if (n < 0 || at + n > this.bytes.length) refuse(`the file ends inside a value at byte ${at}`)
    this.pos = at + n
    return at
  }

  u8 = (): number => this.bytes[this.take(1)]
  i8 = (): number => this.view.getInt8(this.take(1))
  u16 = (): number => this.view.getUint16(this.take(2), true)
  i16 = (): number => this.view.getInt16(this.take(2), true)
  u32 = (): number => this.view.getUint32(this.take(4), true)
  i32 = (): number => this.view.getInt32(this.take(4), true)
  i64 = (): bigint => this.view.getBigInt64(this.take(8), true)
  u64 = (): bigint => this.view.getBigUint64(this.take(8), true)
  f32 = (): number => this.view.getFloat32(this.take(4), true)
  f64 = (): number => this.view.getFloat64(this.take(8), true)
  slice = (n: number): Uint8Array => {
    const at = this.take(n)
    return this.bytes.subarray(at, at + n)
  }

  /** The bytes of a .NET length-prefixed string, undecoded: the byte count in 7-bit groups, low first, at most five. */
  stringBytes(): Uint8Array {
    let length = 0
    for (let shift = 0; ; shift += 7) {
      if (shift > 28) refuse(`a string length longer than five bytes at byte ${this.pos}`)
      const byte = this.u8()
      length += (byte & 0x7f) * 2 ** shift
      if ((byte & 0x80) === 0) break
    }
    return this.slice(length)
  }

  /** A .NET length-prefixed UTF-8 string. */
  string(): string {
    const bytes = this.stringBytes()
    try {
      return UTF8.decode(bytes)
    } catch {
      refuse(`a string that is not UTF-8 before byte ${this.pos}`)
    }
  }
}
