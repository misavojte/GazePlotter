/**
 * A uniform CSR grid over still parts' boxes, for media with many parts.
 * Each part is listed in every cell its closed box overlaps; a part covering
 * more than a quarter of the cells goes in the always-test list instead.
 * Cell lists and the always list are ascending, so a query yields
 * candidates in ascending part order.
 *
 * A point and a box edge map to cells by the same monotonic formula, so a
 * point inside a part's closed box always lands in one of its cells.
 */

/** Cells per axis, at most. */
const MAX_CELLS_PER_AXIS = 512
/** Cells per listed part, roughly. */
const CELLS_PER_PART = 2

export interface PartGrid {
  /** Union of the parts' boxes: a point outside it hits nothing. */
  x0: number
  y0: number
  x1: number
  y1: number
  nx: number
  ny: number
  invCellWidth: number
  invCellHeight: number
  /** nx * ny + 1 offsets into `cellItems`, row-major by cell. */
  cellStart: Uint32Array
  cellItems: Uint32Array
  /** Parts tested for every point inside the union. */
  always: Uint32Array
}

const cellOf = (
  value: number,
  origin: number,
  inverse: number,
  cells: number
): number => {
  const cell = Math.floor((value - origin) * inverse)
  return cell < 0 ? 0 : cell >= cells ? cells - 1 : cell
}

const axisCells = (wanted: number): number =>
  Math.max(1, Math.min(MAX_CELLS_PER_AXIS, Math.round(wanted)))

/**
 * Builds the grid over `parts` (ascending part indices) with their boxes
 * (x0, y0, x1, y1 per entry of `parts`, in the same order).
 */
export function buildPartGrid(
  parts: Uint32Array,
  boxes: Float64Array
): PartGrid {
  const count = parts.length
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let i = 0; i < count; i++) {
    x0 = Math.min(x0, boxes[i * 4])
    y0 = Math.min(y0, boxes[i * 4 + 1])
    x1 = Math.max(x1, boxes[i * 4 + 2])
    y1 = Math.max(y1, boxes[i * 4 + 3])
  }
  const width = x1 - x0
  const height = y1 - y0
  const target = Math.max(1, count * CELLS_PER_PART)
  let nx = 1
  let ny = 1
  if (width > 0 && height > 0) {
    nx = axisCells(Math.sqrt((target * width) / height))
    ny = axisCells(target / nx)
  } else if (width > 0) {
    nx = axisCells(target)
  } else if (height > 0) {
    ny = axisCells(target)
  }
  const invCellWidth = width > 0 ? nx / width : 0
  const invCellHeight = height > 0 ? ny / height : 0
  const cells = nx * ny
  const largeCells = cells / 4

  const cellStart = new Uint32Array(cells + 1)
  const large = new Uint8Array(count)
  let alwaysCount = 0
  for (let i = 0; i < count; i++) {
    const cx0 = cellOf(boxes[i * 4], x0, invCellWidth, nx)
    const cy0 = cellOf(boxes[i * 4 + 1], y0, invCellHeight, ny)
    const cx1 = cellOf(boxes[i * 4 + 2], x0, invCellWidth, nx)
    const cy1 = cellOf(boxes[i * 4 + 3], y0, invCellHeight, ny)
    if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > largeCells) {
      large[i] = 1
      alwaysCount++
      continue
    }
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) cellStart[cy * nx + cx + 1]++
    }
  }
  for (let c = 0; c < cells; c++) cellStart[c + 1] += cellStart[c]

  const cellItems = new Uint32Array(cellStart[cells])
  const fill = cellStart.slice(0, cells)
  const always = new Uint32Array(alwaysCount)
  let alwaysUsed = 0
  for (let i = 0; i < count; i++) {
    if (large[i] === 1) {
      always[alwaysUsed++] = parts[i]
      continue
    }
    const cx0 = cellOf(boxes[i * 4], x0, invCellWidth, nx)
    const cy0 = cellOf(boxes[i * 4 + 1], y0, invCellHeight, ny)
    const cx1 = cellOf(boxes[i * 4 + 2], x0, invCellWidth, nx)
    const cy1 = cellOf(boxes[i * 4 + 3], y0, invCellHeight, ny)
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        cellItems[fill[cy * nx + cx]++] = parts[i]
      }
    }
  }

  return {
    x0,
    y0,
    x1,
    y1,
    nx,
    ny,
    invCellWidth,
    invCellHeight,
    cellStart,
    cellItems,
    always,
  }
}

/**
 * Writes the candidate parts for a point into `out`, ascending, and
 * returns their count. `out` must hold every part of the grid.
 */
export function gridCandidates(
  grid: PartGrid,
  x: number,
  y: number,
  out: Uint32Array
): number {
  if (!(x >= grid.x0 && x <= grid.x1 && y >= grid.y0 && y <= grid.y1)) {
    return 0
  }
  const cell =
    cellOf(y, grid.y0, grid.invCellHeight, grid.ny) * grid.nx +
    cellOf(x, grid.x0, grid.invCellWidth, grid.nx)
  const items = grid.cellItems
  const always = grid.always
  let i = grid.cellStart[cell]
  const iEnd = grid.cellStart[cell + 1]
  let j = 0
  const jEnd = always.length
  let n = 0
  while (i < iEnd && j < jEnd) {
    if (items[i] < always[j]) out[n++] = items[i++]
    else out[n++] = always[j++]
  }
  while (i < iEnd) out[n++] = items[i++]
  while (j < jEnd) out[n++] = always[j++]
  return n
}
