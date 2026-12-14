/**
 * Two classifications of one study side by side: the one the study reads
 * ("current") and another ("compared"), recording by recording. The worker
 * counts each recording's sections once (`sectionCounts`), a fixed row of
 * numbers per section, never saved; the pure reducers below sum any set of
 * sections, so any stimulus scope adds up exactly.
 *
 * Measures per side: fixation count, mean fixation duration, the share of
 * recorded time in fixations (Komogortsev et al. 2010 compare algorithms by
 * such behaviour measures). Where both sides lie on the samples' clock, the
 * two-class sample table (fixation or not) over every recorded sample of the
 * section, for Cohen's (1960) kappa, and each side's share of lost samples
 * (no eye found) it labels fixation, so gap interpolation shows rather than
 * being left out.
 */

import type { Section } from '$lib/data/evidence/types'
import { medianSorted } from '$lib/metrics/core/numeric'
import { firstAbove, firstAtOrAbove } from '$lib/data/sorted'

/** One side's fixations in one recording: start and end, µs on its clock, in time order, not overlapping. */
export interface FixationSpans {
  count: number
  startUs: Float64Array
  endUs: Float64Array
}

/** Per sample: its time, and 1 where no eye was found. */
export interface LostSamples {
  timeUs: Float64Array
  lost: Uint8Array
}

/**
 * The numbers counted per section, in this order: each side's fixations
 * overlapping the section and their duration inside it (µs), the section's
 * recorded time (µs), the sample table (both fixation, current only,
 * compared only, neither), the samples with no eye found, and of those the
 * ones each side labels fixation. 96 bytes a section.
 */
export const COUNT_FIELDS = 12
const CURRENT_FIXATIONS = 0
const COMPARED_FIXATIONS = 1
const CURRENT_US = 2
const COMPARED_US = 3
const RECORDED_US = 4
const BOTH = 5
const CURRENT_ONLY = 6
const COMPARED_ONLY = 7
const NEITHER = 8
const LOST = 9
const CURRENT_LOST = 10
const COMPARED_LOST = 11

/**
 * One recording's section counts: `COUNT_FIELDS` numbers per section, in
 * the recording's section order. A side that is null counts nothing (the
 * caller knows which sides classified the recording). `samples`: null
 * leaves the sample table and the lost counts at 0, as where the sides do
 * not share the samples' clock.
 */
export function sectionCounts(sections: readonly Section[], current: FixationSpans | null, compared: FixationSpans | null, samples: LostSamples | null): Float64Array {
  const out = new Float64Array(sections.length * COUNT_FIELDS)
  sections.forEach((section, s) => {
    const at = s * COUNT_FIELDS
    out[at + RECORDED_US] = section.endUs - section.startUs
    for (const [side, fixations, us] of [
      [current, CURRENT_FIXATIONS, CURRENT_US],
      [compared, COMPARED_FIXATIONS, COMPARED_US],
    ] as const) {
      if (!side) continue
      for (let f = firstAbove(side.endUs, section.startUs, 0, side.count); f < side.count && side.startUs[f] < section.endUs; f++) {
        out[at + fixations]++
        out[at + us] += Math.min(side.endUs[f], section.endUs) - Math.max(side.startUs[f], section.startUs)
      }
    }
    if (!samples) return
    const { timeUs, lost } = samples
    let a = current ? firstAbove(current.endUs, section.startUs, 0, current.count) : 0
    let b = compared ? firstAbove(compared.endUs, section.startUs, 0, compared.count) : 0
    for (let i = firstAtOrAbove(timeUs, section.startUs); i < timeUs.length && timeUs[i] < section.endUs; i++) {
      const t = timeUs[i]
      let inA = false
      let inB = false
      if (current) {
        while (a < current.count && current.endUs[a] <= t) a++
        inA = a < current.count && current.startUs[a] <= t
      }
      if (compared) {
        while (b < compared.count && compared.endUs[b] <= t) b++
        inB = b < compared.count && compared.startUs[b] <= t
      }
      out[at + (inA ? (inB ? BOTH : CURRENT_ONLY) : inB ? COMPARED_ONLY : NEITHER)]++
      if (lost[i]) {
        out[at + LOST]++
        if (inA) out[at + CURRENT_LOST]++
        if (inB) out[at + COMPARED_LOST]++
      }
    }
  })
  return out
}



/** One recording compared: which sides classified it, whether the sample table was counted, and its section counts. */
export interface RecordingComparison {
  recording: number
  /** The stimulus of each section, in the order of `counts`. */
  stimuli: number[]
  /** Whether the study's rows hold the recording's eye movements. */
  current: boolean
  /** Whether the compared classification has the recording's eye movements. */
  compared: boolean
  /** Whether both sides lie on the samples' clock, so the sample table was counted. */
  table: boolean
  /** `COUNT_FIELDS` numbers per section (`sectionCounts`). */
  counts: Float64Array
}

/**
 * `compared` with its current side counted anew in `own` (the study's rows
 * as they are now, `sectionCounts` with no compared side). The compared
 * side does not depend on the study's setting, so a pick, an undo or a
 * classification that landed recounts only this side; the sample table,
 * which paired the earlier rows, is left out.
 */
export function withCurrentSide(compared: readonly RecordingComparison[], own: readonly RecordingComparison[]): RecordingComparison[] {
  return compared.map((c, r) => {
    const now = own[r]
    // A recording the study no longer has (a reload under way) keeps what was counted.
    if (!now) return c
    const counts = new Float64Array(c.counts.length)
    for (let at = 0; at < counts.length; at += COUNT_FIELDS) {
      counts[at + CURRENT_FIXATIONS] = now.counts[at + CURRENT_FIXATIONS]
      counts[at + CURRENT_US] = now.counts[at + CURRENT_US]
      counts[at + COMPARED_FIXATIONS] = c.counts[at + COMPARED_FIXATIONS]
      counts[at + COMPARED_US] = c.counts[at + COMPARED_US]
      counts[at + RECORDED_US] = c.counts[at + RECORDED_US]
    }
    return { ...c, current: now.current, table: false, counts }
  })
}

/** One side's measures over some sections. Null where undefined (no fixation, no recorded time, no lost sample). */
export interface SideMeasures {
  fixations: number
  meanDurationMs: number | null
  /** Share of recorded time in fixations, 0 to 1. */
  timeInFixations: number | null
  /** Share of the samples with no eye found that the side labels fixation, 0 to 1; null without a sample table or a lost sample. */
  lostAsFixation: number | null
}

/** Both sides' measures and their agreement over some sections; a side is null where it did not classify. */
export interface ComparedMeasures {
  current: SideMeasures | null
  compared: SideMeasures | null
  /**
   * Cohen's kappa of the sample table; null where it is not defined
   * (expected agreement 1: every sample in one class on both sides);
   * undefined without a sample table.
   */
  kappa?: number | null
}

/** The sums of `COUNT_FIELDS` over the sections whose stimulus `shown` takes. */
export function sumCounts(comparison: RecordingComparison, shown: (stimulus: number) => boolean = () => true, into = new Float64Array(COUNT_FIELDS)): Float64Array {
  comparison.stimuli.forEach((stimulus, s) => {
    if (!shown(stimulus)) return
    for (let k = 0; k < COUNT_FIELDS; k++) into[k] += comparison.counts[s * COUNT_FIELDS + k]
  })
  return into
}

function side(sum: Float64Array, compared: boolean, table: boolean): SideMeasures {
  const fixations = sum[compared ? COMPARED_FIXATIONS : CURRENT_FIXATIONS]
  const us = sum[compared ? COMPARED_US : CURRENT_US]
  const lost = sum[LOST]
  return {
    fixations,
    meanDurationMs: fixations > 0 ? us / fixations / 1000 : null,
    timeInFixations: sum[RECORDED_US] > 0 ? us / sum[RECORDED_US] : null,
    lostAsFixation: table && lost > 0 ? sum[compared ? COMPARED_LOST : CURRENT_LOST] / lost : null,
  }
}

/**
 * Cohen's kappa of a two-class table, or null where it is not defined:
 * no sample, or expected agreement 1. With most samples fixation on both
 * sides the expected agreement is high and kappa swings with small changes
 * (Feinstein and Cicchetti 1990): read it beside the measures.
 */
export function kappaOf(sum: Float64Array): number | null {
  const both = sum[BOTH]
  const a = sum[CURRENT_ONLY]
  const b = sum[COMPARED_ONLY]
  const neither = sum[NEITHER]
  const n = both + a + b + neither
  if (n === 0) return null
  const observed = (both + neither) / n
  const expected = ((both + a) * (both + b) + (b + neither) * (a + neither)) / (n * n)
  return 1 - expected < 1e-12 ? null : (observed - expected) / (1 - expected)
}

/** The measures of one sum of section counts. */
export function measuresOf(sum: Float64Array, current: boolean, compared: boolean, table: boolean): ComparedMeasures {
  return {
    current: current ? side(sum, false, table) : null,
    compared: compared ? side(sum, true, table) : null,
    ...(table && current && compared ? { kappa: kappaOf(sum) } : {}),
  }
}

/** A recording's measures over the sections `shown` takes. */
export const recordingMeasures = (comparison: RecordingComparison, shown?: (stimulus: number) => boolean): ComparedMeasures =>
  measuresOf(sumCounts(comparison, shown), comparison.current, comparison.compared, comparison.table)

/** The overall rows: medians over recordings, and every recording pooled. */
export interface ComparisonSummary {
  /** Per recording either side classified, in the order given. */
  recordings: { recording: number; measures: ComparedMeasures }[]
  /**
   * Over the recordings both sides classified: each measure's median over
   * them, kappa's over those with a sample table where it is defined.
   */
  median: ComparedMeasures
  /**
   * Those recordings pooled: counts summed, mean duration over every
   * fixation, time in fixations over all recorded time, kappa from the
   * summed sample tables of those with one.
   */
  all: ComparedMeasures
}

const medianOf = (values: readonly (number | null)[]): number | null => {
  const known = Float64Array.from(values.filter((v): v is number => v !== null)).sort()
  return known.length === 0 ? null : medianSorted(known)
}

function medianSide(sides: readonly SideMeasures[]): SideMeasures {
  return {
    fixations: medianOf(sides.map(s => s.fixations)) ?? 0,
    meanDurationMs: medianOf(sides.map(s => s.meanDurationMs)),
    timeInFixations: medianOf(sides.map(s => s.timeInFixations)),
    lostAsFixation: medianOf(sides.map(s => s.lostAsFixation)),
  }
}

/** The measures per recording, their medians and the pooled row, over the sections `shown` takes. */
export function summarizeComparison(comparisons: readonly RecordingComparison[], shown?: (stimulus: number) => boolean): ComparisonSummary {
  const recordings = comparisons.filter(c => c.current || c.compared).map(c => ({ recording: c.recording, measures: recordingMeasures(c, shown) }))
  const shared = comparisons.filter(c => c.current && c.compared)
  const pooled = new Float64Array(COUNT_FIELDS)
  const tables = new Float64Array(COUNT_FIELDS)
  for (const c of shared) {
    sumCounts(c, shown, pooled)
    if (c.table) sumCounts(c, shown, tables)
  }
  const anyTable = shared.some(c => c.table)
  // The pooled row: event measures over every shared recording, the sample table and lost shares over those with one.
  const lostOf = (which: 'current' | 'compared') => measuresOf(tables, true, true, true)[which]?.lostAsFixation ?? null
  const all = measuresOf(pooled, shared.length > 0, shared.length > 0, false)
  if (all.current) all.current.lostAsFixation = anyTable ? lostOf('current') : null
  if (all.compared) all.compared.lostAsFixation = anyTable ? lostOf('compared') : null
  const both = recordings.filter(r => r.measures.current && r.measures.compared)
  const median: ComparedMeasures = {
    current: both.length > 0 ? medianSide(both.flatMap(r => r.measures.current ?? [])) : null,
    compared: both.length > 0 ? medianSide(both.flatMap(r => r.measures.compared ?? [])) : null,
    ...(anyTable ? { kappa: medianOf(both.map(r => r.measures.kappa ?? null)) } : {}),
  }
  return { recordings, median, all: anyTable ? { ...all, kappa: kappaOf(tables) } : all }
}
