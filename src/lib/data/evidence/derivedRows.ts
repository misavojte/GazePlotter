import { FIXATION, UNCLASSIFIED, type MovementResult } from '$lib/data/eyeMovements/gaze'
import { cutAtSections, isDerivedSet, rowRanges } from './store'
import type { Evidence, Section, UnitSet } from './types'

/** Per recording, whether it holds GazePlotter's rows. */
export function derivedRecordings(evidence: Evidence): Uint8Array {
  const { derived } = rowRanges(evidence)
  return Uint8Array.from({ length: evidence.recordings.length }, (_, r) => (derived[r * 2] < derived[r * 2 + 1] ? 1 : 0))
}

/**
 * One recording's classified rows, in time order, cut at its sections as
 * the segment table holds them: 25 bytes a row. Each row has its interval
 * class (`FIXATION` and the others), not a type part, so held rows stay
 * valid whatever the eye-movement types are when they are installed. A
 * fixation has its position, every other row NaN.
 */
export interface MovementRows {
  count: number
  startUs: Float64Array
  endUs: Float64Array
  kind: Uint8Array
  x: Float32Array
  y: Float32Array
}

/**
 * A classifier's result as rows: each interval cut at the recording's
 * sections (`cutAtSections`), a fixation keeping its position.
 */
export function movementRows(result: MovementResult, sections: readonly Section[]): MovementRows {
  const { intervals, fixations } = result
  // A cut adds at most two rows a section.
  const size = intervals.count + 2 * sections.length
  const rows: MovementRows = {
    count: 0,
    startUs: new Float64Array(size),
    endUs: new Float64Array(size),
    kind: new Uint8Array(size),
    x: new Float32Array(size).fill(Number.NaN),
    y: new Float32Array(size).fill(Number.NaN),
  }
  let fixation = 0
  const put = (from: number, to: number, k: number) => {
    const at = rows.count++
    const kind = intervals.kind[k]
    rows.startUs[at] = from
    rows.endUs[at] = to
    rows.kind[at] = kind
    if (kind === FIXATION) {
      rows.x[at] = fixations.x[fixation]
      rows.y[at] = fixations.y[fixation]
    }
  }
  let first = 0
  for (let k = 0; k < intervals.count; k++) {
    first = cutAtSections(sections, first, intervals.startUs[k], intervals.endUs[k], k, put)
    if (intervals.kind[k] === FIXATION) fixation++
  }
  return rows
}

/**
 * Per recording that holds them, a copy of GazePlotter's rows: what a
 * switch away holds, so undo installs them again. `category` gives each
 * class its type part, as the rows were written (`movementCategories`).
 */
export function derivedRows(evidence: Evidence, category: Uint32Array): Map<number, MovementRows> {
  const kindOf = new Map<number, number>()
  category.forEach((part, kind) => kindOf.set(part, kind))
  const seg = evidence.segments
  const { rowStart } = seg
  const out = new Map<number, MovementRows>()
  let r = 0
  for (let i = 0; i + 2 < seg.unitSetRuns.length; i += 3) {
    const r0 = seg.unitSetRuns[i]
    const r1 = seg.unitSetRuns[i + 1]
    while (r + 1 < rowStart.length - 1 && rowStart[r + 1] <= r0) r++
    if (r1 <= r0 || !isDerivedSet(evidence.unitSets[seg.unitSetRuns[i + 2]])) continue
    const n = r1 - r0
    out.set(r, {
      count: n,
      startUs: seg.startUs.slice(r0, r1),
      endUs: seg.endUs.slice(r0, r1),
      kind: Uint8Array.from(seg.category.subarray(r0, r1), part => kindOf.get(part) ?? UNCLASSIFIED),
      x: seg.x ? seg.x.slice(r0, r1) : new Float32Array(n).fill(Number.NaN),
      y: seg.y ? seg.y.slice(r0, r1) : new Float32Array(n).fill(Number.NaN),
    })
  }
  return out
}

/**
 * The evidence with GazePlotter's rows of some recordings replaced: for
 * each recording `replace` names, its rows of a set made in the app go and
 * the given rows come in their place (null: none), after the recording's
 * other rows, each class taking its type part from `category` (per class,
 * `movementCategories`). Every set made in the app becomes the one set named `name`
 * (from the setting, `derivedSetName`), last, present only while it has
 * rows; the other sets keep their order. A new evidence object: the old one
 * is left as it was.
 */
export function replaceDerivedRows(evidence: Evidence, replace: ReadonlyMap<number, MovementRows | null>, category: Uint32Array, name: string): Evidence {
  const { segments: seg, recordings } = evidence
  const kept: UnitSet[] = []
  const setTo = new Int32Array(evidence.unitSets.length).fill(-1)
  evidence.unitSets.forEach((set, id) => {
    if (isDerivedSet(set)) return
    setTo[id] = kept.length
    kept.push({ ...set, id: kept.length })
  })
  const derivedSet = kept.length

  let rows = seg.startUs.length
  let points = seg.x !== null
  for (const put of replace.values()) {
    if (!put) continue
    rows += put.count
    if (!points) for (let i = 0; i < put.count && !points; i++) points = put.x[i] === put.x[i]
  }
  const startUs = new Float64Array(rows)
  const endUs = new Float64Array(rows)
  const cat = new Uint32Array(rows)
  const x = points ? new Float32Array(rows).fill(Number.NaN) : null
  const y = points ? new Float32Array(rows).fill(Number.NaN) : null
  const rowStart = new Uint32Array(recordings.length + 1)
  const runs: number[] = []
  let at = 0
  const copy = (r0: number, r1: number, set: number) => {
    startUs.set(seg.startUs.subarray(r0, r1), at)
    endUs.set(seg.endUs.subarray(r0, r1), at)
    cat.set(seg.category.subarray(r0, r1), at)
    if (x && y && seg.x && seg.y) {
      x.set(seg.x.subarray(r0, r1), at)
      y.set(seg.y.subarray(r0, r1), at)
    }
    runs.push(at, at + r1 - r0, set)
    at += r1 - r0
  }

  let run = 0
  for (let r = 0; r < recordings.length; r++) {
    rowStart[r] = at
    const r1 = seg.rowStart[r + 1]
    const runsFrom = run
    while (run + 2 < seg.unitSetRuns.length && seg.unitSetRuns[run] < r1) run += 3
    // The recording's own rows first, set by set; then GazePlotter's.
    for (let i = runsFrom; i < run; i += 3) {
      const set = seg.unitSetRuns[i + 2]
      if (setTo[set] >= 0) copy(seg.unitSetRuns[i], seg.unitSetRuns[i + 1], setTo[set])
    }
    const derivedFrom = at
    if (replace.has(r)) {
      const put = replace.get(r)
      if (put) {
        startUs.set(put.startUs.subarray(0, put.count), at)
        endUs.set(put.endUs.subarray(0, put.count), at)
        for (let i = 0; i < put.count; i++) cat[at + i] = category[put.kind[i]]
        if (x && y) {
          x.set(put.x.subarray(0, put.count), at)
          y.set(put.y.subarray(0, put.count), at)
        }
        at += put.count
      }
    } else {
      for (let i = runsFrom; i < run; i += 3) if (setTo[seg.unitSetRuns[i + 2]] < 0) copy(seg.unitSetRuns[i], seg.unitSetRuns[i + 1], derivedSet)
    }
    // One run for the recording's derived rows (copied runs of app sets join).
    while (runs.length > 0 && runs[runs.length - 1] === derivedSet && runs[runs.length - 3] >= derivedFrom) runs.length -= 3
    if (at > derivedFrom) runs.push(derivedFrom, at, derivedSet)
  }
  rowStart[recordings.length] = at
  const any = runs.some((v, i) => i % 3 === 2 && v === derivedSet)
  return {
    ...evidence,
    unitSets: any ? [...kept, { id: derivedSet, name, kind: 'fixation', importRecord: null }] : kept,
    givenSources: evidence.givenSources.map(source =>
      source.judgedOn === 'rows' || setTo[source.judgedOn.unitSet] < 0 ? source : { ...source, judgedOn: { unitSet: setTo[source.judgedOn.unitSet] } }
    ),
    segments: {
      rowStart,
      startUs: startUs.slice(0, at),
      endUs: endUs.slice(0, at),
      category: cat.slice(0, at),
      unitSetRuns: Uint32Array.from(runs),
      x: x ? x.slice(0, at) : null,
      y: y ? y.slice(0, at) : null,
    },
  }
}

/** The evidence without GazePlotter's rows: the evidence itself when it has none. */
export function withoutDerivedRows(evidence: Evidence): Evidence {
  const drop = new Map<number, null>()
  derivedRecordings(evidence).forEach((held, recording) => {
    if (held) drop.set(recording, null)
  })
  // Dropping writes no row, so neither a type nor the set's name is needed.
  return drop.size > 0 ? replaceDerivedRows(evidence, drop, new Uint32Array(0), '') : evidence
}
