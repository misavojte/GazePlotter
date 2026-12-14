/** The reference's (and MATLAB's) iteration limit of k-means. */
const MAX_ITERATIONS = 100

/**
 * Two-means clustering of up to `capacity` points in 2D (gaze points, mm),
 * with MATLAB's `kmeans` algorithm as the reference ports it (`kmeans2`):
 * batch reassignments until the total squared distance stops falling, then
 * single reassignments (Hartigan's online phase) until no move of one point
 * lowers it. The result is a partition no single move improves.
 *
 * The start differs on purpose. The reference seeds with k-means++ (a random
 * first centre, the second drawn with probability by squared distance), so
 * the same recording can classify differently from run to run. Here the
 * first centre is the point farthest from the window's mean and the second
 * the point farthest from the first: the most likely k-means++ pair for a
 * window holding a saccade, and the same every run. The online phase visits
 * candidates in cyclic order after the last move, as MATLAB does (the Python
 * port takes the lowest index instead); both end in a local optimum.
 *
 * Working arrays are allocated once for `capacity` points.
 */
export class TwoMeans {
  private readonly d0: Float64Array
  private readonly d1: Float64Array
  private readonly prev: Uint8Array
  private readonly c = new Float64Array(4)
  private readonly cLast = new Float64Array(4)
  private readonly sums = new Float64Array(4)
  private readonly counts = new Int32Array(2)

  constructor(capacity: number) {
    this.d0 = new Float64Array(capacity)
    this.d1 = new Float64Array(capacity)
    this.prev = new Uint8Array(capacity)
  }

  /** Labels 0 or 1 of the first `m` points of `p` (x y interleaved) into `labels`. Identical points all get 0. */
  cluster(p: Float64Array, m: number, labels: Uint8Array): void {
    const { c, cLast, d0, d1, prev } = this
    let mx = 0
    let my = 0
    for (let i = 0; i < m; i++) {
      mx += p[2 * i]
      my += p[2 * i + 1]
    }
    const first = farthest(p, m, mx / m, my / m)
    const second = farthest(p, m, p[2 * first], p[2 * first + 1])
    labels.fill(0, 0, m)
    if (sq(p, first, p[2 * second], p[2 * second + 1]) === 0) return
    for (let k = 0; k < 2; k++) {
      c[k] = p[2 * first + k]
      c[2 + k] = p[2 * second + k]
    }
    const counts = this.counts
    this.distances(p, m)
    for (let i = 0; i < m; i++) labels[i] = d1[i] < d0[i] ? 1 : 0
    this.means(p, m, labels, counts)

    // Batch phase.
    let prevTotal = Infinity
    let lastCounts0 = 0
    let lastCounts1 = 0
    let iter = 0
    for (;;) {
      iter++
      cLast.set(c)
      lastCounts0 = counts[0]
      lastCounts1 = counts[1]
      this.distances(p, m)
      if (counts[0] === 0 || counts[1] === 0) {
        // An emptied cluster takes the point farthest from its own centre.
        const empty = counts[0] === 0 ? 0 : 1
        let lonely = 0
        let far = -1
        for (let i = 0; i < m; i++) {
          const d = labels[i] ? d1[i] : d0[i]
          if (d > far) {
            far = d
            lonely = i
          }
        }
        labels[lonely] = empty
        this.means(p, m, labels, counts)
        this.distances(p, m)
      }
      let total = 0
      for (let i = 0; i < m; i++) total += labels[i] ? d1[i] : d0[i]
      if (prevTotal <= total) {
        // No better: back out the last step.
        for (let i = 0; i < m; i++) labels[i] = prev[i]
        c.set(cLast)
        counts[0] = lastCounts0
        counts[1] = lastCounts1
        iter--
        break
      }
      if (iter >= MAX_ITERATIONS) break
      for (let i = 0; i < m; i++) prev[i] = labels[i]
      prevTotal = total
      let moved = false
      for (let i = 0; i < m; i++) {
        const next = d1[i] < d0[i] ? 1 : 0
        // Ties stay.
        if (next !== labels[i] && d0[i] !== d1[i]) moved = true
        labels[i] = next
      }
      if (!moved) break
      this.means(p, m, labels, counts)
    }

    // Online phase: one point at a time, each move lowering the total.
    let last = -1
    while (iter < MAX_ITERATIONS) {
      this.distances(p, m)
      const n0 = counts[0]
      const n1 = counts[1]
      let pick = -1
      let wrapped = -1
      for (let i = 0; i < m; i++) {
        const member0 = labels[i] === 0
        // The change of a cluster's squared error from removing a member or adding a non-member; a singleton keeps its point.
        const del0 = member0 ? (n0 === 1 ? 0 : (n0 / (n0 - 1)) * d0[i]) : (n0 / (n0 + 1)) * d0[i]
        const del1 = !member0 ? (n1 === 1 ? 0 : (n1 / (n1 - 1)) * d1[i]) : (n1 / (n1 + 1)) * d1[i]
        const best = del1 < del0 ? 1 : 0
        if (best === labels[i] || del0 === del1) continue
        if (i > last) {
          pick = i
          break
        }
        if (wrapped < 0) wrapped = i
      }
      if (pick < 0 && wrapped < 0) break
      if (pick < 0) {
        pick = wrapped
        iter++
        if (iter >= MAX_ITERATIONS) break
      }
      last = pick
      const from = labels[pick]
      const to = 1 - from
      labels[pick] = to
      counts[to]++
      counts[from]--
      for (let k = 0; k < 2; k++) {
        const v = p[2 * pick + k]
        c[2 * to + k] += (v - c[2 * to + k]) / counts[to]
        c[2 * from + k] -= (v - c[2 * from + k]) / counts[from]
      }
    }
  }

  private distances(p: Float64Array, m: number) {
    const { c, d0, d1 } = this
    for (let i = 0; i < m; i++) {
      d0[i] = sq(p, i, c[0], c[1])
      d1[i] = sq(p, i, c[2], c[3])
    }
  }

  /** Centres from the labels; an empty cluster keeps its centre. */
  private means(p: Float64Array, m: number, labels: Uint8Array, counts: Int32Array) {
    const s = this.sums
    s.fill(0)
    counts[0] = counts[1] = 0
    for (let i = 0; i < m; i++) {
      const o = 2 * labels[i]
      s[o] += p[2 * i]
      s[o + 1] += p[2 * i + 1]
      counts[labels[i]]++
    }
    for (let l = 0; l < 2; l++) {
      if (counts[l] === 0) continue
      for (let k = 0; k < 2; k++) this.c[2 * l + k] = s[2 * l + k] / counts[l]
    }
  }
}

function sq(p: Float64Array, i: number, x: number, y: number): number {
  const dx = p[2 * i] - x
  const dy = p[2 * i + 1] - y
  return dx * dx + dy * dy
}

/** The first point farthest from (x, y). */
function farthest(p: Float64Array, m: number, x: number, y: number): number {
  let best = 0
  let far = -1
  for (let i = 0; i < m; i++) {
    const d = sq(p, i, x, y)
    if (d > far) {
      far = d
      best = i
    }
  }
  return best
}
