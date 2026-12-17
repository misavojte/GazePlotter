/** A typed array a growable plane can be. */
export type Plane = Float32Array | Float64Array | Uint32Array | Uint8Array

/**
 * A typed array that grows by doubling, for output whose length is known only
 * at the end (the scene builder's planes, the hit kernel's runs). Write
 * through `push`, or `reserve` a stretch and write `a` at the index it returns;
 * `finish` gives the first `length` exactly sized, on its own buffer, ready to
 * be transferred.
 */
export class Grow<T extends Plane> {
  a: T
  length = 0
  private readonly make: new (length: number) => T

  constructor(make: new (length: number) => T, capacity = 64) {
    this.make = make
    this.a = new make(Math.max(1, capacity))
  }

  /** Makes room for `count` more and returns the index of the first. */
  reserve(count: number): number {
    const at = this.length
    if (at + count > this.a.length) this.grow(at + count)
    this.length = at + count
    return at
  }

  push(value: number): void {
    if (this.length === this.a.length) this.grow(this.length + 1)
    this.a[this.length++] = value
  }

  push3(x: number, y: number, z: number): void {
    const at = this.reserve(3)
    const a = this.a
    a[at] = x
    a[at + 1] = y
    a[at + 2] = z
  }

  finish(): T {
    return this.a.slice(0, this.length) as T
  }

  private grow(least: number): void {
    const next = new this.make(Math.max(this.a.length * 2, least))
    next.set(this.a)
    this.a = next
  }
}
