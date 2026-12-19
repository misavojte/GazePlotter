import { clamp } from '$lib/shared/math'
import type { ScangraphData } from '../types'

export type NodePosition = {
  x: number
  y: number
  vx: number
  vy: number
  id: number
  label: string
  degree: number
}

export type LayoutResult = {
  nodes: NodePosition[]
  links: { source: number; target: number; value: number }[]
}

/**
 * Distance from a point to a line SEGMENT (clamped projection, so the ends are
 * caps rather than an infinite line). Used to hit-test a drawn link.
 */
export function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  const t =
    lenSq > 0
      ? clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1)
      : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/**
 * Deterministic seeded PRNG (mulberry32).
 * Returns a function that produces values in [0, 1).
 */
function seededRng(seed: number): () => number {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Identify connected components via BFS.
 */
function findComponents(n: number, links: ScangraphData['links']): Int32Array {
  const adj: number[][] = Array.from({ length: n }, () => [])
  for (const link of links) {
    adj[link.source].push(link.target)
    adj[link.target].push(link.source)
  }

  const comp = new Int32Array(n).fill(-1)
  let compId = 0

  for (let start = 0; start < n; start++) {
    if (comp[start] !== -1) continue
    const queue = [start]
    comp[start] = compId
    let head = 0
    while (head < queue.length) {
      const cur = queue[head++]
      for (const nb of adj[cur]) {
        if (comp[nb] === -1) {
          comp[nb] = compId
          queue.push(nb)
        }
      }
    }
    compId++
  }

  return comp
}

/**
 * Boundary-aware force-directed layout.
 *
 * Key design:
 * - No post-hoc rescaling. The simulation itself is aware of the canvas
 *   boundaries and uses wall repulsion forces so nodes naturally spread
 *   to fill the space (including corners). Afterwards the drawing is only
 *   shifted, so the extent of its nodes is centred on the content area: a
 *   force layout's place means nothing, its distances everything.
 * - Connected-component detection gives cross-component repulsion so
 *   natural groups separate visually.
 * - Deterministic seeded PRNG for consistent results across runs.
 */
export type ForceLayoutMargins = {
  top: number
  right: number
  bottom: number
  left: number
}

// A frame narrower than its margins has no valid range: centre rather than pin to one edge.
export function clampOrCentre(value: number, lo: number, hi: number): number {
  return lo > hi ? (lo + hi) / 2 : clamp(value, lo, hi)
}

export function computeForceLayout(
  data: ScangraphData,
  width: number,
  height: number,
  iterations = 500,
  externalMargins?: ForceLayoutMargins
): LayoutResult {
  const { nodes: inputNodes, links } = data
  const n = inputNodes.length
  if (n === 0) return { nodes: [], links: [] }

  const rand = seededRng(42)

  // Compute degree and components
  const degree = new Int32Array(n)
  for (const link of links) {
    degree[link.source]++
    degree[link.target]++
  }
  const comp = findComponents(n, links)

  // Canvas geometry — external margins define the content area,
  // internal padding provides additional breathing room within it
  const em = externalMargins ?? { top: 0, right: 0, bottom: 0, left: 0 }
  const contentW = width - em.left - em.right
  const contentH = height - em.top - em.bottom
  const internalPad = Math.max(16, Math.min(contentW, contentH) * 0.05)
  const xMin = em.left + internalPad
  const xMax = width - em.right - internalPad
  const yMin = em.top + internalPad
  const yMax = height - em.bottom - internalPad
  const usableW = xMax - xMin
  const usableH = yMax - yMin
  const cx = em.left + contentW / 2
  const cy = em.top + contentH / 2

  // Initialise positions: seeded random scatter across the usable area
  const nodes: NodePosition[] = inputNodes.map((node, i) => ({
    // Clamped so a degenerate axis centres even when idealDist is 0 and the simulation never runs
    x: clampOrCentre(xMin + rand() * usableW, xMin, xMax),
    y: clampOrCentre(yMin + rand() * usableH, yMin, yMax),
    vx: 0,
    vy: 0,
    id: node.id,
    label: node.label,
    degree: degree[i],
  }))

  // Single node — just center it
  if (n === 1) {
    nodes[0].x = cx
    nodes[0].y = cy
    return { nodes, links }
  }

  // --- Force parameters scaled to canvas and density ---
  // Clamp per axis: one negative axis would make the product negative and the sqrt NaN
  const idealDist = Math.sqrt((Math.max(0, usableW) * Math.max(0, usableH)) / n)

  // Repulsion: strong enough to spread nodes across the full area
  const baseRepulsion = idealDist * idealDist
  const crossCompRepulsionMul = 2.5

  // Link attraction: pulls connected nodes toward idealDist apart
  const linkDist = idealDist * 0.35
  const linkStr = 0.07

  // Wall repulsion: pushes nodes away from edges so they don't pile up
  // at center — the walls effectively act like invisible nodes at the edges
  const wallStrength = idealDist * 0.8

  // Very gentle centering — just prevents total runaway, walls do the real work
  const centerStr = 0.002

  // --- Simulation ---
  for (let iter = 0; iter < iterations; iter++) {
    // Cooling schedule: starts hot, decays smoothly
    const t = iter / iterations
    const alpha = (1 - t) * (1 - t) // quadratic cooldown
    const step = alpha * idealDist * 0.08

    if (step < 0.01) break // converged

    // Reset forces
    for (let i = 0; i < n; i++) {
      nodes[i].vx = 0
      nodes[i].vy = 0
    }

    // 1) Node-node repulsion (stronger across components)
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = nodes[i].x - nodes[j].x
        let dy = nodes[i].y - nodes[j].y
        let distSq = dx * dx + dy * dy
        if (distSq < 1) {
          // Deterministic jitter
          dx = (rand() - 0.5) * 2
          dy = (rand() - 0.5) * 2
          distSq = dx * dx + dy * dy
        }
        const dist = Math.sqrt(distSq)

        const mul = comp[i] !== comp[j] ? crossCompRepulsionMul : 1
        const force = (baseRepulsion * mul) / distSq
        const fx = (dx / dist) * force
        const fy = (dy / dist) * force

        nodes[i].vx += fx
        nodes[i].vy += fy
        nodes[j].vx -= fx
        nodes[j].vy -= fy
      }
    }

    // 2) Link attraction
    for (const link of links) {
      const s = nodes[link.source]
      const t = nodes[link.target]
      const dx = t.x - s.x
      const dy = t.y - s.y
      const dist = Math.sqrt(dx * dx + dy * dy)
      if (dist < 0.1) continue

      const targetDist = linkDist * (2 - link.value)
      const displacement = dist - targetDist
      const force = displacement * linkStr
      const fx = (dx / dist) * force
      const fy = (dy / dist) * force

      s.vx += fx
      s.vy += fy
      t.vx -= fx
      t.vy -= fy
    }

    // 3) Wall repulsion + gentle center gravity
    for (let i = 0; i < n; i++) {
      const ni = nodes[i]
      const distL = Math.max(1, ni.x - xMin)
      const distR = Math.max(1, xMax - ni.x)
      const distT = Math.max(1, ni.y - yMin)
      const distB = Math.max(1, yMax - ni.y)

      ni.vx += wallStrength / (distL * distL) - wallStrength / (distR * distR) + (cx - ni.x) * centerStr
      ni.vy += wallStrength / (distT * distT) - wallStrength / (distB * distB) + (cy - ni.y) * centerStr
    }

    // 5) Apply forces with step-size limiting (prevents overshoot)
    for (let i = 0; i < n; i++) {
      const vx = nodes[i].vx
      const vy = nodes[i].vy
      const mag = Math.sqrt(vx * vx + vy * vy)
      if (mag < 0.001) continue

      const clampedStep = Math.min(step, mag)
      nodes[i].x += (vx / mag) * clampedStep
      nodes[i].y += (vy / mag) * clampedStep

      // Hard clamp to bounds
      nodes[i].x = clampOrCentre(nodes[i].x, xMin, xMax)
      nodes[i].y = clampOrCentre(nodes[i].y, yMin, yMax)
    }
  }

  // The extent within the bounds stays within them when centred on them.
  let loX = Infinity
  let hiX = -Infinity
  let loY = Infinity
  let hiY = -Infinity
  for (const node of nodes) {
    loX = Math.min(loX, node.x)
    hiX = Math.max(hiX, node.x)
    loY = Math.min(loY, node.y)
    hiY = Math.max(hiY, node.y)
  }
  const shiftX = cx - (loX + hiX) / 2
  const shiftY = cy - (loY + hiY) / 2
  for (const node of nodes) {
    node.x += shiftX
    node.y += shiftY
  }
  return { nodes, links }
}
