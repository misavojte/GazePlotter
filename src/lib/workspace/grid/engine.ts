import type { GridItemPosition } from './types'
import type { GridItemLayoutUpdate } from '..'

type Rect = { x: number; y: number; w: number; h: number }
type Point = { x: number; y: number }
type Direction = 'R' | 'L' | 'D' | 'U'

// Equal-cost tiebreak favors horizontal chains (R, L) over vertical (D, U) so row layouts stay intact.
const DIRECTIONS: Direction[] = ['R', 'L', 'D', 'U']

const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y

const shiftDistance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

export function rectanglesOverlap(
  x1: number,
  y1: number,
  w1: number,
  h1: number,
  x2: number,
  y2: number,
  w2: number,
  h2: number
): boolean {
  return overlaps({ x: x1, y: y1, w: w1, h: h1 }, { x: x2, y: y2, w: w2, h: h2 })
}

export function isAreaAvailable(
  x: number,
  y: number,
  w: number,
  h: number,
  positions: GridItemPosition[],
  excludeId = -1,
  allowNegative = false
): boolean {
  if (!allowNegative && (x < 0 || y < 0)) return false
  const probe: Rect = { x, y, w, h }
  return !positions.some(item => item.id !== excludeId && overlaps(probe, item))
}

/** The free spot for a w×h item closest to (x, y) by Euclidean distance, within `radius` cells; null when none. */
export function findNearestPosition(
  x: number,
  y: number,
  w: number,
  h: number,
  positions: GridItemPosition[],
  radius = 24,
  allowNegative = false
): Point | null {
  let best: Point | null = null
  let bestDistance = Infinity
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const distance = dx * dx + dy * dy
      if (distance >= bestDistance) continue
      if (isAreaAvailable(x + dx, y + dy, w, h, positions, -1, allowNegative)) {
        best = { x: x + dx, y: y + dy }
        bestDistance = distance
      }
    }
  }
  return best
}

export function findOptimalPosition(
  w: number,
  h: number,
  positions: GridItemPosition[],
  availableColumns: number,
  referenceItem?: GridItemPosition
): Point {
  if (positions.length === 0) return { x: 0, y: 0 }

  if (referenceItem) {
    const { x: oX, y: oY, w: oW, h: oH } = referenceItem
    if (isAreaAvailable(oX + oW, oY, w, h, positions)) return { x: oX + oW, y: oY }
    if (isAreaAvailable(oX, oY + oH, w, h, positions)) return { x: oX, y: oY + oH }
  }

  let maxX = availableColumns
  let maxY = 0
  for (const p of positions) {
    if (p.x + p.w > maxX) maxX = p.x + p.w
    if (p.y + p.h > maxY) maxY = p.y + p.h
  }

  for (let y = 0; y <= maxY; y++) {
    for (let x = 0; x <= maxX - w; x++) {
      if (isAreaAvailable(x, y, w, h, positions)) return { x, y }
    }
  }
  return { x: 0, y: maxY }
}

function findCollisions(rect: GridItemPosition, positions: Iterable<GridItemPosition>): number[] {
  const hits: number[] = []
  for (const item of positions) {
    if (item.id !== rect.id && overlaps(rect, item)) hits.push(item.id)
  }
  return hits
}

function pushPos(item: Rect, clearFrom: Rect, dir: Direction): Point {
  if (dir === 'R') return { x: clearFrom.x + clearFrom.w, y: item.y }
  if (dir === 'L') return { x: clearFrom.x - item.w, y: item.y }
  if (dir === 'D') return { x: item.x, y: clearFrom.y + clearFrom.h }
  return { x: item.x, y: clearFrom.y - item.h }
}

/** Nearest free spot anywhere on the infinite desk (expands search radius until one is found). */
function nearestFree(item: GridItemPosition, sim: Map<number, GridItemPosition>): Point {
  const others = Array.from(sim.values()).filter(p => p.id !== item.id)
  for (let r = 24; ; r *= 2) {
    const spot = findNearestPosition(item.x, item.y, item.w, item.h, others, r, true)
    if (spot) return spot
  }
}

/**
 * Recursively push `itemId` in `direction` clear of `clearFrom` across the infinite desk,
 * cascading through anything in its path. Returns null if the chain hits a priority item or loops.
 */
function cascadeInDirection(
  itemId: number,
  direction: Direction,
  clearFrom: Rect,
  sim: Map<number, GridItemPosition>,
  priorityIds: ReadonlySet<number>,
  visited: Set<number>
): Map<number, Point> | null {
  if (priorityIds.has(itemId) || visited.has(itemId)) return null
  visited.add(itemId)

  const item = sim.get(itemId)
  if (!item) return null

  const pos = pushPos(item, clearFrom, direction)
  const moved: GridItemPosition = { ...item, ...pos }
  const collisions = findCollisions(moved, sim.values())
  if (collisions.some(cid => priorityIds.has(cid))) return null

  const result = new Map<number, Point>([[itemId, pos]])
  for (const cid of collisions) {
    if (visited.has(cid)) continue
    const sub = cascadeInDirection(cid, direction, moved, sim, priorityIds, visited)
    if (sub === null) return null
    for (const [k, v] of sub) result.set(k, v)
  }
  return result
}

/**
 * Resolves collisions introduced by a move/resize/add (single item or multi-select group).
 * For each colliding item, compares the 4 directional cascades against direct nearest-free
 * relocation across the infinite desk (commit shifts negative x/y back via `translateLayout`)
 * and applies the move with the smallest total Euclidean center-of-mass shift.
 */
export function resolveItemPositionCollisions(
  priorityItemIds: number | number[],
  positions: GridItemPosition[],
  _availableColumns?: number
): Array<{ itemId: number; settings: GridItemLayoutUpdate }> {
  const priorityIds = new Set(Array.isArray(priorityItemIds) ? priorityItemIds : [priorityItemIds])
  const sim = new Map(positions.map(p => [p.id, { ...p }]))
  const priorityRects = Array.from(priorityIds, id => sim.get(id)).filter(
    (p): p is GridItemPosition => p !== undefined
  )
  const colliders = new Set<number>()
  for (const rect of priorityRects) {
    for (const cid of findCollisions(rect, positions)) {
      if (!priorityIds.has(cid)) colliders.add(cid)
    }
  }
  if (colliders.size === 0) return []

  for (const id of colliders) {
    const current = sim.get(id)
    if (!current || priorityIds.has(id)) continue
    const blocker = priorityRects.find(p => overlaps(current, p))
    if (!blocker) continue

    let best: { chain: Map<number, Point>; cost: number } | null = null
    for (const dir of DIRECTIONS) {
      const chain = cascadeInDirection(id, dir, blocker, sim, priorityIds, new Set())
      if (!chain) continue
      let cost = 0
      for (const [pid, pos] of chain) cost += shiftDistance(pos, sim.get(pid)!)
      if (!best || cost < best.cost) best = { chain, cost }
    }

    const spot = nearestFree(current, sim)
    const spotCost = shiftDistance(spot, current)
    if (!best || spotCost < best.cost) {
      best = { chain: new Map([[id, spot]]), cost: spotCost }
    }

    for (const [pid, pos] of best.chain) {
      sim.set(pid, { ...sim.get(pid)!, ...pos })
    }
  }

  const updates: Array<{ itemId: number; settings: GridItemLayoutUpdate }> = []
  for (const orig of positions) {
    const final = sim.get(orig.id)!
    if (final.x !== orig.x || final.y !== orig.y) {
      updates.push({ itemId: orig.id, settings: { x: final.x, y: final.y } })
    }
  }
  return updates
}
