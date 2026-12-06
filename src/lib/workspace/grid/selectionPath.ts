import {
  gridToPixelDimensions,
  gridToPixelPosition,
  type PixelConfig,
} from './pixels'
import type { GridItemPosition } from './types'

type ItemRect = Omit<GridItemPosition, 'id'>

interface Point {
  x: number
  y: number
}

/**
 * The contour's top-left corner, in grid px: the topmost item's own corner
 * (leftmost among those that share that top), expanded by the same margin the
 * path uses. The bounding box's corner is not it, since on an L-shaped
 * selection that point lies outside the contour.
 */
export function selectionPathCorner(
  items: ItemRect[],
  config: PixelConfig,
  margin = 6
): Point | null {
  let corner: Point | null = null
  for (const item of items) {
    const { left, top } = gridToPixelPosition(item.x, item.y, config)
    const x = left - margin
    const y = top - margin
    if (!corner || y < corner.y || (y === corner.y && x < corner.x)) {
      corner = { x, y }
    }
  }
  return corner
}

/**
 * The outline around a multi-selection, as an SVG path: the union of the
 * items' boxes, each grown by `margin`, every corner (convex or concave)
 * rounded by up to `radius`. Separate groups give separate loops.
 *
 * The boxes have few distinct edges, so their union is a coarse grid of cells
 * between consecutive edges. Every side where a covered cell meets a bare one
 * is an edge, directed clockwise around its cell; chained end to start they
 * close into the loops (a hole runs the other way, so it stays unfilled).
 */
export function generateSelectionPath(
  items: ItemRect[],
  config: PixelConfig,
  margin = 6,
  radius = 10
): string {
  const boxes = items.map(item => {
    const { left, top } = gridToPixelPosition(item.x, item.y, config)
    const { width, height } = gridToPixelDimensions(item.w, item.h, config)
    return {
      left: left - margin,
      top: top - margin,
      right: left + width + margin,
      bottom: top + height + margin,
    }
  })
  const edgesOf = (values: number[]) => [...new Set(values)].sort((a, b) => a - b)
  const xs = edgesOf(boxes.flatMap(box => [box.left, box.right]))
  const ys = edgesOf(boxes.flatMap(box => [box.top, box.bottom]))

  const coveredCells = ys.slice(1).map((bottom, j) =>
    xs.slice(1).map((right, i) =>
      boxes.some(
        box => box.left <= xs[i] && right <= box.right && box.top <= ys[j] && bottom <= box.bottom
      )
    )
  )
  const covered = (i: number, j: number) => coveredCells[j]?.[i] === true

  // Vertex (i, j) is xs[i], ys[j], keyed i + j * xs.length.
  const width = xs.length
  const next = new Map<number, number[]>()
  const edge = (i0: number, j0: number, i1: number, j1: number) => {
    const from = i0 + j0 * width
    next.set(from, [...(next.get(from) ?? []), i1 + j1 * width])
  }
  coveredCells.forEach((row, j) =>
    row.forEach((isCovered, i) => {
      if (!isCovered) return
      if (!covered(i, j - 1)) edge(i, j, i + 1, j)
      if (!covered(i + 1, j)) edge(i + 1, j, i + 1, j + 1)
      if (!covered(i, j + 1)) edge(i + 1, j + 1, i, j + 1)
      if (!covered(i - 1, j)) edge(i, j + 1, i, j)
    })
  )

  // Every vertex has as many edges in as out, so a walk from any start can
  // only stop back at it. A start where two loops touch serves both.
  const loops: string[] = []
  for (const [start, ends] of next) {
    while (ends.length > 0) {
      const loop: Point[] = []
      let at = start
      do {
        loop.push({ x: xs[at % width], y: ys[Math.floor(at / width)] })
        const to = next.get(at)?.pop()
        if (to === undefined) break
        at = to
      } while (at !== start)
      loops.push(roundedLoop(loop, radius))
    }
  }
  return loops.join(' ')
}

/** A closed axis-aligned polygon with its corners rounded (straight runs merged). */
function roundedLoop(points: Point[], radius: number): string {
  const around = (list: Point[], k: number) => list[(k + list.length) % list.length]
  const corners = points.filter((p, k) => {
    const a = around(points, k - 1)
    const c = around(points, k + 1)
    return !((a.x === p.x && p.x === c.x) || (a.y === p.y && p.y === c.y))
  })
  const at = (p: Point) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`
  // `r` px from corner b towards its neighbour n.
  const toward = (b: Point, n: Point, r: number): Point => {
    const length = Math.abs(n.x - b.x) + Math.abs(n.y - b.y)
    return { x: b.x + ((n.x - b.x) * r) / length, y: b.y + ((n.y - b.y) * r) / length }
  }
  const path = corners.map((b, k) => {
    const a = around(corners, k - 1)
    const c = around(corners, k + 1)
    const r = Math.min(
      radius,
      (Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) / 2,
      (Math.abs(c.x - b.x) + Math.abs(c.y - b.y)) / 2
    )
    return `${k === 0 ? 'M' : 'L'} ${at(toward(b, a, r))} Q ${at(b)} ${at(toward(b, c, r))}`
  })
  return `${path.join(' ')} Z`
}
