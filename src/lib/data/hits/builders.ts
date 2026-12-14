/**
 * Growable typed arrays for the kernel's output: capacity doubles when full,
 * and `finish` returns an exactly sized copy on its own buffer, ready to be
 * transferred.
 */

export class Uint32Builder {
  private data: Uint32Array<ArrayBuffer>
  length = 0

  constructor(capacity = 64) {
    this.data = new Uint32Array(Math.max(1, capacity))
  }

  push(value: number): void {
    if (this.length === this.data.length) this.grow()
    this.data[this.length++] = value
  }

  push3(a: number, b: number, c: number): void {
    if (this.length + 3 > this.data.length) this.grow()
    const data = this.data
    data[this.length] = a
    data[this.length + 1] = b
    data[this.length + 2] = c
    this.length += 3
  }

  get(index: number): number {
    return this.data[index]
  }

  set(index: number, value: number): void {
    this.data[index] = value
  }

  finish(): Uint32Array<ArrayBuffer> {
    return this.data.slice(0, this.length)
  }

  private grow(): void {
    const grown = new Uint32Array(this.data.length * 2)
    grown.set(this.data)
    this.data = grown
  }
}

export class Float64Builder {
  private data: Float64Array<ArrayBuffer>
  length = 0

  constructor(capacity = 64) {
    this.data = new Float64Array(Math.max(1, capacity))
  }

  push(value: number): void {
    if (this.length === this.data.length) this.grow()
    this.data[this.length++] = value
  }

  finish(): Float64Array<ArrayBuffer> {
    return this.data.slice(0, this.length)
  }

  private grow(): void {
    const grown = new Float64Array(this.data.length * 2)
    grown.set(this.data)
    this.data = grown
  }
}
