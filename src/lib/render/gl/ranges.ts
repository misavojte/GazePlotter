// Two small helpers of the backend's bookkeeping: free-list ranges for an arena and the span of
// parameter rows to upload.

/** First-fit ranges over [0, capacity): free ranges as start, length pairs, sorted and merged. */
export class Ranges {
  capacity = 0
  /** Length allocated. */
  used = 0
  private free: number[] = []

  constructor(capacity: number) {
    this.reset(capacity)
  }

  reset(capacity: number): void {
    this.capacity = capacity
    this.used = 0
    this.free = [0, capacity]
  }

  /** The start of a free range of `length`, or -1. */
  allocate(length: number): number {
    if (length === 0) return 0
    for (let i = 0; i < this.free.length; i += 2) {
      if (this.free[i + 1] < length) continue
      const start = this.free[i]
      this.free[i] += length
      this.free[i + 1] -= length
      if (this.free[i + 1] === 0) this.free.splice(i, 2)
      this.used += length
      return start
    }
    return -1
  }

  release(start: number, length: number): void {
    if (length === 0) return
    this.used -= length
    let i = 0
    while (i < this.free.length && this.free[i] < start) i += 2
    this.free.splice(i, 0, start, length)
    // Merge with the next, then with the previous.
    if (i + 2 < this.free.length && start + length === this.free[i + 2]) {
      this.free[i + 1] += this.free[i + 3]
      this.free.splice(i + 2, 2)
    }
    if (i >= 2 && this.free[i - 2] + this.free[i - 1] === start) {
      this.free[i - 1] += this.free[i + 1]
      this.free.splice(i, 2)
    }
  }

  /** The capacity, doubled from the present one, that holds what is used plus `length` once packed. */
  grownFor(length: number): number {
    let capacity = this.capacity * 2
    while (capacity < this.used + length) capacity *= 2
    return capacity
  }

  /** The capacity, halved from the present one down to `floor`, at which the use is a quarter or more. */
  shrunk(floor: number): number {
    let capacity = this.capacity
    while (capacity > floor && this.used < capacity / 4) capacity /= 2
    return capacity
  }
}

/** Rows of a texture span, first row and end row (exclusive), to upload at the next draw. */
export class DirtyRows {
  first = 0
  end = 0

  add(row: number): void {
    if (this.end <= this.first) {
      this.first = row
      this.end = row + 1
      return
    }
    if (row < this.first) this.first = row
    if (row + 1 > this.end) this.end = row + 1
  }

  clear(): void {
    this.first = 0
    this.end = 0
  }
}
