import type { AoiSlotInfo, FixationEvent } from './dsl'

/** Shared accumulator + "from → to" detection for every transition metric;
 *  each supplies its own contribution via `processFixation`'s callback. */
export interface TransitionAcc {
  /** Side length of the square matrix: every slot before Any fixation, so a row's index is its slot (AOIs, No AOI, Outside). */
  size: number
  /** Primary flat row-major matrix (semantics depend on the metric). */
  matrix: Float64Array
  /** Optional companion matrix, e.g. counts alongside dwell-sum for mean-dwell. */
  auxMatrix: Float64Array | null
  /** Slot of the previous fixation or visit; -1 before the first. */
  prev: number
  prevDuration: number
  /** Cell of the previous transition, for metrics that read two in a row (returns); -1 before the first. */
  lastCell: number
  /** The span of the previous fixation: no transition runs from one span into the next. */
  span: number
}

export function initTransitionAcc(slots: AoiSlotInfo, withAux = false): TransitionAcc {
  const size = slots.anyFixationSlot
  return {
    size,
    matrix: new Float64Array(size * size),
    auxMatrix: withAux ? new Float64Array(size * size) : null,
    prev: -1,
    prevDuration: 0,
    lastCell: -1,
    span: 0,
  }
}

/**
 * Advance the state machine by one fixation. A fixation is one symbol, its
 * label (an AOI, No AOI or Outside, each a state of its own), so a transition
 * is a label change between consecutive fixations, read only on a shown set
 * with no overlap. In fixation mode every consecutive pair is a transition,
 * also from a label to itself; in visit mode fixations of one label merge,
 * accumulating into `prevDuration` until the label changes. A new span of the
 * window (the next occurrence) starts the sequence anew: the time between two
 * spans is not a step.
 */
export function processFixation(
  acc: TransitionAcc,
  fix: FixationEvent,
  mode: 'fixation' | 'visit',
  onTransition: (cellIdx: number, prevDuration: number) => void,
): void {
  const curr = fix.label
  if (fix.frame.span !== acc.span) {
    acc.prev = -1
    acc.lastCell = -1
    acc.span = fix.frame.span
  }
  if (acc.prev >= 0) {
    if (mode === 'visit' && curr === acc.prev) {
      acc.prevDuration += fix.duration
      return
    }
    onTransition(acc.prev * acc.size + curr, acc.prevDuration)
  }
  acc.prev = curr
  acc.prevDuration = fix.duration
}

/** In-place matrix power via exponentiation-by-squaring (k ≥ 1). */
export function matrixPower(P: Float64Array, size: number, k: number): Float64Array {
  if (k <= 1) return P
  let base = P
  let exp = k
  let acc: Float64Array | null = null
  while (exp > 0) {
    if (exp % 2 === 1) acc = acc ? multiply(acc, base, size) : base
    if (exp > 1) base = multiply(base, base, size)
    exp = Math.floor(exp / 2)
  }
  return acc ?? P
}

function multiply(A: Float64Array, B: Float64Array, size: number): Float64Array {
  const C = new Float64Array(size * size)
  for (let i = 0; i < size; i++) {
    const iOffset = i * size
    for (let k = 0; k < size; k++) {
      const aik = A[iOffset + k]
      if (aik === 0) continue
      const kOffset = k * size
      for (let j = 0; j < size; j++) {
        C[iOffset + j] += aik * B[kOffset + j]
      }
    }
  }
  return C
}
