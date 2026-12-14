// The max pyramid of a pooled grid (scene.ts, GRID_POOL): levels 1 to L back to back, each cell
// the largest of its 2 x 2 children, NaN only when all are. Made once per values array: the
// builder and the backend recognise the pyramid by reference, so a re-emit uploads nothing.

interface Made {
  cols: number
  rows: number
  pyramid: Float32Array
}

const made = new WeakMap<Float32Array, Made>()

/** Cells of level k on an axis of n cells. */
export function levelSize(n: number, k: number): number {
  let size = n
  for (let i = 0; i < k; i++) size = Math.ceil(size / 2)
  return size
}

/** Float offset of level k (1 or more) in the pyramid of a cols x rows grid. */
export function levelOffset(cols: number, rows: number, k: number): number {
  let offset = 0
  let c = cols
  let r = rows
  for (let i = 1; i < k; i++) {
    c = Math.ceil(c / 2)
    r = Math.ceil(r / 2)
    offset += c * r
  }
  return offset
}

/** Levels above 0 a cols x rows grid has: until one cell is left. */
export function levelCount(cols: number, rows: number): number {
  let c = cols
  let r = rows
  let k = 0
  while (c > 1 || r > 1) {
    c = Math.ceil(c / 2)
    r = Math.ceil(r / 2)
    k++
  }
  return k
}

/** The larger of two values, NaN only when both are. */
function larger(a: number, b: number): number {
  return a !== a ? b : b !== b ? a : a > b ? a : b
}

export function gridPyramid(values: Float32Array, cols: number, rows: number): Float32Array {
  const known = made.get(values)
  if (known !== undefined && known.cols === cols && known.rows === rows) return known.pyramid
  const levels = levelCount(cols, rows)
  const pyramid = new Float32Array(levelOffset(cols, rows, levels + 1))
  let below: Float32Array = values
  let belowAt = 0
  let bc = cols
  let br = rows
  for (let k = 1; k <= levels; k++) {
    const c = Math.ceil(bc / 2)
    const r = Math.ceil(br / 2)
    const at = levelOffset(cols, rows, k)
    for (let y = 0; y < r; y++) {
      const y0 = 2 * y
      const y1 = Math.min(y0 + 1, br - 1)
      for (let x = 0; x < c; x++) {
        const x0 = 2 * x
        const x1 = Math.min(x0 + 1, bc - 1)
        const top = larger(below[belowAt + y0 * bc + x0], below[belowAt + y0 * bc + x1])
        const bottom = larger(below[belowAt + y1 * bc + x0], below[belowAt + y1 * bc + x1])
        pyramid[at + y * c + x] = larger(top, bottom)
      }
    }
    below = pyramid
    belowAt = at
    bc = c
    br = r
  }
  made.set(values, { cols, rows, pyramid })
  return pyramid
}
