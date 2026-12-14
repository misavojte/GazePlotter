import type { CellView } from '$lib/data/engine/cellView'
import { medianSorted } from '$lib/metrics/core/numeric'

/**
 * What the Eye movements library shows, as pure functions over the cell
 * view: how much of each eye-movement type every participant has, on one
 * stimulus or all of them, read in one pass; a type's segments on one
 * recording; and how long its segments typically last.
 */

/** Per participant and type: how many segments, and how long they last. */
export interface EyeMovementTotals {
  /** Type columns per participant: category ids `0 .. types - 1`. */
  types: number
  /** Participant rows: the index table's participant columns. */
  participants: number
  /** Segments of each type, at `participant * types + type`. */
  count: Uint32Array
  /** Their summed duration in ms, same layout. */
  durationMs: Float64Array
  /** Every segment's summed duration per participant, all types. */
  totalMs: Float64Array
}

/**
 * Counts and durations of every type for every participant, on `stimulus`
 * or (null) all stimuli, in one linear pass and without allocating per
 * segment. Segments whose category id falls outside `types` still count
 * towards the total time. A negative or missing duration counts as none.
 */
export function eyeMovementTotals(cells: CellView, types: number, stimulus: number | null = null): EyeMovementTotals {
  const maxParticipants = cells.participantCount
  const stimuliCount = cells.stimuliCount
  const columns = Math.max(0, types | 0)
  const count = new Uint32Array(maxParticipants * columns)
  const durationMs = new Float64Array(maxParticipants * columns)
  const totalMs = new Float64Array(maxParticipants)
  for (let s = 0; s < stimuliCount; s++) {
    // Each item's cell once: a row that is not its item's id addresses the same cell.
    if (cells.stimulusOf(s) !== s || (stimulus !== null && s !== cells.stimulusOf(stimulus))) continue
    for (const p of cells.participantItems) {
      const end = cells.rowEnd(s, p)
      const row = p * columns
      let total = 0
      for (let i = cells.rowStart(s, p); i < end; i++) {
        const span = cells.endMs[i] - cells.startMs[i]
        const d = span > 0 ? span : 0
        total += d
        const type = cells.category[i]
        if (type >= columns) continue
        count[row + type]++
        durationMs[row + type] += d
      }
      totalMs[p] += total
    }
  }
  return { types: columns, participants: maxParticipants, count, durationMs, totalMs }
}

const cache = new WeakMap<CellView, Map<string, EyeMovementTotals>>()

/**
 * {@link eyeMovementTotals}, computed once per cell view and stimulus:
 * every type's row and page read the same totals, so opening another type
 * costs nothing.
 */
export function eyeMovementTotalsFor(cells: CellView, types: number, stimulus: number | null = null): EyeMovementTotals {
  const key = `${Math.max(0, types | 0)}:${stimulus ?? 'all'}`
  let byKey = cache.get(cells)
  if (!byKey) cache.set(cells, (byKey = new Map()))
  const hit = byKey.get(key)
  if (hit) return hit
  const totals = eyeMovementTotals(cells, types, stimulus)
  byKey.set(key, totals)
  return totals
}

/** A recording's segments of the given category ids (one type and its joined parts), `[start, end, ...]` in ms, in recorded order. */
export function segmentSpans(cells: CellView, stimulus: number, participant: number, typeIds: readonly number[]): Float64Array {
  const from = cells.rowStart(stimulus, participant)
  const to = cells.rowEnd(stimulus, participant)
  let n = 0
  for (let i = from; i < to; i++) if (typeIds.includes(cells.category[i])) n++
  const out = new Float64Array(n * 2)
  let k = 0
  for (let i = from; i < to; i++) {
    if (!typeIds.includes(cells.category[i])) continue
    out[k++] = cells.startMs[i]
    out[k++] = cells.endMs[i]
  }
  return out
}

/**
 * How long a type's segments typically last: each person's median segment
 * length over the given stimuli, then the median of those over the people
 * who have any. Taken per person first, so people with many segments do
 * not outweigh the rest. 0 without any segment.
 */
export function medianLength(cells: CellView, typeIds: readonly number[], stimuli: readonly number[], participants: readonly number[]): number {
  const perPerson: number[] = []
  let scratch = new Float64Array(64)
  for (const p of participants) {
    let n = 0
    for (const s of stimuli) {
      const to = cells.rowEnd(s, p)
      for (let i = cells.rowStart(s, p); i < to; i++) {
        if (!typeIds.includes(cells.category[i])) continue
        if (n === scratch.length) {
          const grown = new Float64Array(n * 2)
          grown.set(scratch)
          scratch = grown
        }
        scratch[n++] = Math.max(0, cells.endMs[i] - cells.startMs[i])
      }
    }
    if (n > 0) perPerson.push(medianSorted(scratch.subarray(0, n).sort()))
  }
  return perPerson.length > 0 ? medianSorted(perPerson.sort((a, b) => a - b)) : 0
}

/** One participant's segments of some types, and their whole recorded time. */
export interface TypeShare {
  count: number
  durationMs: number
  totalMs: number
}

/**
 * A participant's segments of the given types (the ids of one displayed-name
 * group: plots show them as one type) against all their recorded time.
 */
export function typeShare(totals: EyeMovementTotals, typeIds: readonly number[], participant: number): TypeShare {
  const { types, participants, count, durationMs, totalMs } = totals
  if (participant < 0 || participant >= participants) return { count: 0, durationMs: 0, totalMs: 0 }
  const row = participant * types
  let n = 0
  let d = 0
  for (const id of typeIds) {
    if (id < 0 || id >= types) continue
    n += count[row + id]
    d += durationMs[row + id]
  }
  return { count: n, durationMs: d, totalMs: totalMs[participant] }
}

/** `part / whole` between 0 and 1; 0 when there is no whole. */
export function shareOf(part: number, whole: number): number {
  return whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0
}

/**
 * A share as a whole percent that never rounds a little into nothing or
 * nearly all into all: "38%", "<1%", ">99%".
 */
export function percentText(share: number): string {
  if (!(share > 0)) return '0%'
  if (share >= 1) return '100%'
  const pct = Math.round(share * 100)
  if (pct < 1) return '<1%'
  if (pct > 99) return '>99%'
  return `${pct}%`
}
