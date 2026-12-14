/**
 * Recurrence Quantification Analysis (RQA) primitives.
 *
 * Everything needed to compute RQA scalars and visualize recurrence plots:
 *   • scalar metrics directly from a categorical fixation sequence;
 *   • line masks for highlighting diagonal / horizontal / vertical runs.
 *
 * Consumers (sequence metrics, recurrence plot) import from here. Nothing in
 * this file depends on the plot layer.
 */

export type RqaMeasure = 'REC' | 'DET' | 'LAM'

/**
 * One RQA scalar of a categorical sequence (e.g. AOI slots), where two
 * positions recur iff they share a category. Only the upper triangle counts
 * (i < j), and no N x N matrix is built:
 *   • R, the recurrent pairs, is a tally per category;
 *   • DET counts pairs of equal L-grams and (L+1)-grams (see diagonalLinePoints);
 *   • LAM sums runs of one category, since a row's horizontal lines are the
 *     later runs of its own category (its own run cut at the row) and a
 *     column's vertical lines the earlier ones.
 * Returns NaN when N < 2 (no pairs), and `scalarOnNoRecurrence` (default NaN)
 * when R = 0, the zero denominator of DET and LAM. REC callers pass 0, since
 * 0 recurrences is a 0% rate.
 */
export function rqaScalar(
  seq: readonly number[],
  minLineLength: number,
  measure: RqaMeasure,
  scalarOnNoRecurrence: number = Number.NaN,
): number {
  return rqaScalarInBlocks(seq, ONE_BLOCK, 0, seq.length, minLineLength, measure, scalarOnNoRecurrence)
}

const ONE_BLOCK: readonly number[] = [0]

/**
 * {@link rqaScalar} of `seq[from, to)` cut into blocks that never recur with
 * each other: `blockStarts` (ascending, the first 0) are the indices where a
 * block begins, one per span of a window of several. A pair of positions in
 * two blocks is no recurrence, and no line runs across a block's edge: the
 * counts and the pair total are summed over the blocks, then divided once.
 */
export function rqaScalarInBlocks(
  seq: readonly number[],
  blockStarts: readonly number[],
  from: number,
  to: number,
  minLineLength: number,
  measure: RqaMeasure,
  scalarOnNoRecurrence: number = Number.NaN,
): number {
  let orderedPairs = 0
  let R = 0
  let points = 0
  for (let b = 0; b < blockStarts.length; b++) {
    const lo = Math.max(from, blockStarts[b])
    const hi = Math.min(to, b + 1 < blockStarts.length ? blockStarts[b + 1] : seq.length)
    const N = hi - lo
    if (N < 2) continue
    const block = lo === 0 && hi === seq.length ? seq : seq.slice(lo, hi)
    orderedPairs += N * (N - 1)
    const range = symbolRange(block)
    const r = recurrentPairs(block, range)
    if (r === 0) continue
    R += r
    if (measure === 'DET') points += diagonalLinePoints(block, minLineLength, range)
    else if (measure === 'LAM') points += lineRunPoints(block, minLineLength, 'after', range) + lineRunPoints(block, minLineLength, 'before', range)
  }
  if (orderedPairs === 0) return Number.NaN
  if (R === 0) return scalarOnNoRecurrence
  if (measure === 'REC') return (200 * R) / orderedPairs
  if (measure === 'DET') return (100 * points) / R
  return (100 * points) / (2 * R)
}

/** Symbols are AOI slots: small integers, so tallies are arrays indexed by symbol - lo, never maps. */
function symbolRange(seq: readonly number[]): SymbolRange {
  let lo = seq[0]
  let hi = seq[0]
  for (let i = 1; i < seq.length; i++) {
    if (seq[i] < lo) lo = seq[i]
    else if (seq[i] > hi) hi = seq[i]
  }
  return { lo, size: hi - lo + 1 }
}

/** The smallest symbol and how many symbols lie from it to the largest. */
type SymbolRange = { lo: number; size: number }

/** A zeroed tally per symbol, reused across calls. */
let _tally = new Int32Array(64)
function tallyFor(range: SymbolRange): Int32Array {
  if (_tally.length < range.size) _tally = new Int32Array(range.size * 2)
  _tally.fill(0, 0, range.size)
  return _tally
}

function recurrentPairs(seq: readonly number[], range: SymbolRange): number {
  const counts = tallyFor(range)
  let R = 0
  // Each symbol pairs with every earlier one of its kind: sum of k(k-1)/2.
  for (let i = 0; i < seq.length; i++) R += counts[seq[i] - range.lo]++
  return R
}

/**
 * Points on diagonal lines of length ≥ L, in O(N·L) instead of visiting every
 * pair. A diagonal run of n ≥ L matches holds n - L + 1 pairs of equal
 * L-grams and n - L of equal (L+1)-grams, so with W(m) the pairs i < j whose
 * m-grams are equal, the runs number W(L) - W(L+1) and their points
 * W(L) + (L - 1)(W(L) - W(L+1)). W(m) counts by exact integer ranks: an
 * m-gram's rank is the id of (its (m-1)-gram's rank, its last symbol), so no
 * key is ever a string or a hash that may collide.
 */
function diagonalLinePoints(seq: readonly number[], L: number, { lo, size: A }: SymbolRange): number {
  const N = seq.length
  if (N <= L) return 0
  // Keys are rank × A + symbol, below N × A: well inside int32 for any trial.
  const s = scratchFor(N)
  let rank = s.rank
  let next = s.next
  for (let i = 0; i < N; i++) rank[i] = seq[i] - lo
  const mask = s.keys.length - 1
  let wL = 0
  let wL1 = 0
  for (let m = 2; m <= L + 1; m++) {
    const g = ++s.generation
    let ids = 0
    let w = 0
    for (let i = 0, last = m - 1; i + last < N; i++) {
      const key = rank[i] * A + (seq[i + last] - lo)
      let h = (Math.imul(key, 0x9e3779b1) >>> 0) & mask
      while (s.stamps[h] === g && s.keys[h] !== key) h = (h + 1) & mask
      let id: number
      if (s.stamps[h] === g) id = s.ids[h]
      else {
        s.stamps[h] = g
        s.keys[h] = key
        s.ids[h] = id = ids
        s.counts[ids++] = 0
      }
      next[i] = id
      w += s.counts[id]++
    }
    const t = rank
    rank = next
    next = t
    if (m === L) wL = w
    else if (m === L + 1) wL1 = w
    if (w === 0) break
  }
  return L * wL - (L - 1) * wL1
}

/**
 * Scratch for {@link diagonalLinePoints}, reused across calls (it runs per
 * participant and per window) and grown, never shrunk: O(N) for the longest
 * sequence seen. The open-addressing table is at least twice N, a power of
 * two, and a generation stamp per step stands in for clearing it.
 */
type DiagonalScratch = {
  rank: Int32Array
  next: Int32Array
  counts: Int32Array
  keys: Int32Array
  ids: Int32Array
  stamps: Int32Array
  generation: number
}
let _diagonal: DiagonalScratch | null = null

function scratchFor(N: number): DiagonalScratch {
  if (_diagonal && _diagonal.rank.length >= N) return _diagonal
  let size = 128
  while (size < 2 * N) size <<= 1
  _diagonal = {
    rank: new Int32Array(size >> 1),
    next: new Int32Array(size >> 1),
    counts: new Int32Array(size >> 1),
    keys: new Int32Array(size),
    ids: new Int32Array(size),
    stamps: new Int32Array(size),
    generation: 0,
  }
  return _diagonal
}

/**
 * Points on horizontal ('after': row i, its category's runs at j > i) or
 * vertical ('before': column j, runs at i < j) lines of length ≥ L. A run of
 * length n contributes n × (qualifying runs of its category on the far side)
 * for its rows, plus its own cut part: lengths 0 .. n - 1, those ≥ L.
 */
function lineRunPoints(seq: readonly number[], L: number, side: 'after' | 'before', range: SymbolRange): number {
  const N = seq.length
  const qualifying = tallyFor(range)
  let total = 0
  let s = side === 'after' ? N - 1 : 0
  const step = side === 'after' ? -1 : 1
  while (s >= 0 && s < N) {
    const c = seq[s]
    let n = 0
    while (s >= 0 && s < N && seq[s] === c) {
      n++
      s += step
    }
    const far = qualifying[c - range.lo]
    total += n * far + (n - 1 >= L ? ((n - 1 + L) * (n - L)) / 2 : 0)
    if (n >= L) qualifying[c - range.lo] = far + n
  }
  return total
}

// ─── Line masks (used for recurrence-plot highlighting) ─────────────────────

/** Mark cells on diagonal lines of length ≥ L (upper triangle). */
export function buildDiagonalLineMask(matrix: Uint8Array, N: number, L: number): Uint8Array {
  const mask = new Uint8Array(N * N)
  for (let k = 1; k < N; k++) {
    let runStart = -1
    let runLength = 0
    for (let i = 0; i + k < N; i++) {
      const j = i + k
      if (matrix[i * N + j]) {
        if (runLength === 0) runStart = i
        runLength++
      } else {
        if (runLength >= L) {
          for (let s = runStart; s < runStart + runLength; s++) mask[s * N + (s + k)] = 1
        }
        runLength = 0
      }
    }
    if (runLength >= L) {
      for (let s = runStart; s < runStart + runLength; s++) mask[s * N + (s + k)] = 1
    }
  }
  return mask
}

/** Mark cells on horizontal lines of length ≥ L (upper triangle). */
export function buildHorizontalLineMask(matrix: Uint8Array, N: number, L: number): Uint8Array {
  const mask = new Uint8Array(N * N)
  for (let i = 0; i < N - 1; i++) {
    let runStart = -1
    let runLength = 0
    const rowOffset = i * N
    for (let j = i + 1; j < N; j++) {
      if (matrix[rowOffset + j]) {
        if (runLength === 0) runStart = j
        runLength++
      } else {
        if (runLength >= L) {
          for (let s = runStart; s < runStart + runLength; s++) mask[rowOffset + s] = 1
        }
        runLength = 0
      }
    }
    if (runLength >= L) {
      for (let s = runStart; s < runStart + runLength; s++) mask[rowOffset + s] = 1
    }
  }
  return mask
}

/** Mark cells on vertical lines of length ≥ L (upper triangle). */
export function buildVerticalLineMask(matrix: Uint8Array, N: number, L: number): Uint8Array {
  const mask = new Uint8Array(N * N)
  for (let j = 1; j < N; j++) {
    let runStart = -1
    let runLength = 0
    for (let i = 0; i < j; i++) {
      if (matrix[i * N + j]) {
        if (runLength === 0) runStart = i
        runLength++
      } else {
        if (runLength >= L) {
          for (let s = runStart; s < runStart + runLength; s++) mask[s * N + j] = 1
        }
        runLength = 0
      }
    }
    if (runLength >= L) {
      for (let s = runStart; s < runStart + runLength; s++) mask[s * N + j] = 1
    }
  }
  return mask
}
