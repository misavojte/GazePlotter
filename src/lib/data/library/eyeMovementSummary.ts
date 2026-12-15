import type { CellView } from '$lib/data/engine/cellView'
import { US_PER_MS } from '$lib/data/evidence/store'
import { medianSorted } from '$lib/metrics/core/numeric'

/**
 * What the Eye movements library shows, as pure functions over the cell
 * view: how much of each eye-movement type every participant has, on one
 * stimulus or all of them, read in one pass; a type's segments and the
 * gaps between all segments on one recording; and how long they last.
 */

/** Per participant and type: how many segments, and how much of the recorded time they take. */
export interface EyeMovementTotals {
  /** Type columns per participant: category ids `0 .. types - 1`. */
  types: number
  /** Participant rows: the index table's participant columns. */
  participants: number
  /** Segments of each type, at `participant * types + type`. */
  count: Uint32Array
  /** Their summed time in ms within the recorded time, same layout. */
  durationMs: Float64Array
  /** Each participant's recorded time in ms: every section they have, from its start to its end. 0: not recorded. */
  recordedMs: Float64Array
}

/**
 * Counts of every type for every participant, and the time they take of
 * each participant's recorded time, on `stimulus` or (null) all stimuli,
 * in one linear pass and without allocating per segment. A section counts
 * from its start (0 on the cell clock) to its end, so a segment reaching
 * over either edge adds only its time inside, and a recording without a
 * segment still counts its time. A negative or missing duration adds no
 * time. Segments whose category id falls outside `types` count nowhere.
 */
export function eyeMovementTotals(cells: CellView, types: number, stimulus: number | null = null): EyeMovementTotals {
  const maxParticipants = cells.participantCount
  const stimuliCount = cells.stimuliCount
  const columns = Math.max(0, types | 0)
  const count = new Uint32Array(maxParticipants * columns)
  const durationMs = new Float64Array(maxParticipants * columns)
  const recordedMs = new Float64Array(maxParticipants)
  for (let s = 0; s < stimuliCount; s++) {
    // Each item's cell once: a row that is not its item's id addresses the same cell.
    if (cells.stimulusOf(s) !== s || (stimulus !== null && s !== cells.stimulusOf(stimulus))) continue
    for (const p of cells.participantItems) {
      if (cells.recording(s, p) < 0) continue
      const endMs = cells.sectionEndUs(s, p) / US_PER_MS
      recordedMs[p] += endMs
      const end = cells.rowEnd(s, p)
      const row = p * columns
      for (let i = cells.rowStart(s, p); i < end; i++) {
        const type = cells.category[i]
        if (type >= columns) continue
        const span = Math.min(endMs, cells.endMs[i]) - Math.max(0, cells.startMs[i])
        count[row + type]++
        durationMs[row + type] += span > 0 ? span : 0
      }
    }
  }
  return { types: columns, participants: maxParticipants, count, durationMs, recordedMs }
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
 * A recording's recorded time that no segment covers, `[start, end, ...]`
 * in ms on the cell clock, in order: from the section's start (0) to its
 * end, every stretch between the segments of any type. The whole section
 * when it has none; nothing without a recording.
 */
export function gapSpans(cells: CellView, stimulus: number, participant: number): Float64Array {
  if (cells.recording(stimulus, participant) < 0) return new Float64Array(0)
  const endMs = cells.sectionEndUs(stimulus, participant) / US_PER_MS
  const to = cells.rowEnd(stimulus, participant)
  const out: number[] = []
  // Rows are in time order: `covered` is where the segments so far reach.
  let covered = 0
  for (let i = cells.rowStart(stimulus, participant); i < to && covered < endMs; i++) {
    const start = Math.min(endMs, cells.startMs[i])
    if (start > covered) out.push(covered, start)
    if (cells.endMs[i] > covered) covered = cells.endMs[i]
  }
  if (covered < endMs) out.push(covered, endMs)
  return Float64Array.from(out)
}

/** How long the stretches of one kind last: every length, and each person's median. */
export interface Lengths {
  /** Every stretch's length in ms, ascending. */
  all: Float64Array
  /** The people with any, in the order given, with their median length. */
  people: { participant: number; median: number }[]
  /** The median of the people's medians; 0 without any stretch. */
  median: number
}

/**
 * How long stretches (one type's segments, or the gaps) typically last:
 * `spansOf` gives each person's stretches, `[start, end, ...]` in ms; each
 * person's median length, then the median of those over the people who
 * have any. Taken per person first, so people with many stretches do not
 * outweigh the rest. A reversed stretch lasts 0.
 */
export function lengthsOf(participants: readonly number[], spansOf: (participant: number) => Float64Array): Lengths {
  const people: Lengths['people'] = []
  const parts: Float64Array[] = []
  let total = 0
  for (const participant of participants) {
    const spans = spansOf(participant)
    if (spans.length === 0) continue
    const lengths = new Float64Array(spans.length / 2)
    for (let i = 0; i < lengths.length; i++) lengths[i] = Math.max(0, spans[i * 2 + 1] - spans[i * 2])
    lengths.sort()
    people.push({ participant, median: medianSorted(lengths) })
    parts.push(lengths)
    total += lengths.length
  }
  const all = new Float64Array(total)
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  all.sort()
  const medians = people.map(p => p.median).sort((a, b) => a - b)
  return { all, people, median: medians.length > 0 ? medianSorted(medians) : 0 }
}

/** A person's segments of the given category ids over several stimuli, `[start, end, ...]` in ms. */
export function segmentSpansOver(cells: CellView, stimuli: readonly number[], participant: number, typeIds: readonly number[]): Float64Array {
  return joinSpans(stimuli.map(s => segmentSpans(cells, s, participant, typeIds)))
}

/** A person's gaps over several stimuli (`gapSpans`), `[start, end, ...]` in ms. */
export function gapSpansOver(cells: CellView, stimuli: readonly number[], participant: number): Float64Array {
  return joinSpans(stimuli.map(s => gapSpans(cells, s, participant)))
}

function joinSpans(parts: readonly Float64Array[]): Float64Array {
  if (parts.length === 1) return parts[0]
  const out = new Float64Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** One participant's segments of some types, and their whole recorded time. */
export interface TypeShare {
  count: number
  durationMs: number
  recordedMs: number
}

/**
 * A participant's segments of the given types (the ids of one displayed-name
 * group: plots show them as one type) against all their recorded time.
 */
export function typeShare(totals: EyeMovementTotals, typeIds: readonly number[], participant: number): TypeShare {
  const { types, participants, count, durationMs, recordedMs } = totals
  if (participant < 0 || participant >= participants) return { count: 0, durationMs: 0, recordedMs: 0 }
  const row = participant * types
  let n = 0
  let d = 0
  for (const id of typeIds) {
    if (id < 0 || id >= types) continue
    n += count[row + id]
    d += durationMs[row + id]
  }
  return { count: n, durationMs: d, recordedMs: recordedMs[participant] }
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
