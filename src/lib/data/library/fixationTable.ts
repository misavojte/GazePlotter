/**
 * Fixations to draw, one per row in typed columns; rows [0, count) hold.
 * The reader owns its tables and refills them (columns grow by doubling,
 * never shrink): read one synchronously and keep no row of it.
 */
export class FixationTable {
  count = 0
  /** The fixation's row in the dataset: a stable key for ringing gained and lost fixations. */
  row = new Uint32Array(0)
  /** Place in medium pixels. */
  x = new Float32Array(0)
  y = new Float32Array(0)
  /** Catalog order index of the AOI it counts in, the first of several (on video: at the playhead), -1 = No AOI, -2 = Outside. */
  countsIn = new Int32Array(0)

  /** Adds a row, doubling the columns when they are full. */
  push(row: number, x: number, y: number, countsIn: number): void {
    const n = this.count
    if (n === this.row.length) {
      const room = Math.max(64, n * 2)
      const rows = new Uint32Array(room)
      const xs = new Float32Array(room)
      const ys = new Float32Array(room)
      const aois = new Int32Array(room)
      rows.set(this.row)
      xs.set(this.x)
      ys.set(this.y)
      aois.set(this.countsIn)
      this.row = rows
      this.x = xs
      this.y = ys
      this.countsIn = aois
    }
    this.row[n] = row
    this.x[n] = x
    this.y[n] = y
    this.countsIn[n] = countsIn
    this.count = n + 1
  }
}
