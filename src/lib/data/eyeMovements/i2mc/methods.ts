import { BREAK_US } from '$lib/data/eyeMovements/gaze'
import { I2MC_AUTHORS_SPLIT_HZ, I2MC_DEFAULTS, i2mcAuthorsAt } from './i2mc'
import { samplesIn } from './refusals'
import { sameValue } from '$lib/data/fields'
import { andList, msText, plural } from '$lib/data/library/format'
import type { I2mcParams } from './types'

/**
 * The methods paragraph of eye movements classified by I2MC: every parameter,
 * the sampling rates with the window in samples, how distances are measured
 * and the position rule. The authors' values name the authors' suggestion
 * each rate used (`i2mcAuthorsAt`), one sentence of stages per suggestion;
 * other values name each value that is not the authors' for the rates, with
 * theirs beside it. `madeBy` is the GazePlotter version that made the rows;
 * `rates` the nominal rate of each recording classified.
 */
export function i2mcMethods(params: I2mcParams, madeBy: string, rates: readonly number[]): string {
  const hz = [...new Set(rates)].sort((a, b) => b - a)
  if (hz.length === 0) return ''
  const authors = sameValue(params, I2MC_DEFAULTS)
  // Rates by the authors' suggestion they fall under, fastest first.
  const sets = [...new Set(hz.map(setOf))]
  const ratesOf = (set: AuthorsSet) => hz.filter(r => setOf(r) === set)
  const opening = `Eye movements were classified with GazePlotter ${madeBy}'s implementation of I2MC (Hessels, Niehorster, Kemner and Hooge, 2017) from the raw gaze samples (${andList(hz.map(String))} Hz)`
  const body = authors
    ? sets.length === 1
      ? [`${opening} with the authors' suggested values for ${SET_WORDS[sets[0]]} (Hessels et al., 2017, I2MC README): ${stagesOf(i2mcAuthorsAt(hz[0]), hz)}.`]
      : [
          `${opening} with the authors' suggested values for each rate (Hessels et al., 2017, I2MC README).`,
          ...sets.map(set => `For ${SET_WORDS[set]} (${andList(ratesOf(set).map(String))} Hz): ${stagesOf(i2mcAuthorsAt(ratesOf(set)[0]), ratesOf(set))}.`),
        ]
    : [
        `${opening}: ${stagesOf(params, hz)}.`,
        ...sets.flatMap(set => {
          const deviations = deviationsOf(params, i2mcAuthorsAt(ratesOf(set)[0]))
          return deviations.length === 0 ? [] : [`Deviating from the authors' suggested values for ${SET_WORDS[set]}: ${andList(deviations)}.`]
        }),
      ]
  return [
    ...body,
    "Clustering and fixation edges used gaze points in millimetres on the display; angles were measured at each fixation's median eye position between gaze points on the display, with no assumed viewing distance.",
    "Fixation positions are the median of their measured samples' gaze points averaged over both eyes, or of the one eye measured.",
  ].join(' ')
}

/** The authors' three suggestions (`I2MC_AUTHORS_SPLIT_HZ`). */
type AuthorsSet = 'above' | 'at' | 'below'
const setOf = (hz: number): AuthorsSet => (hz > I2MC_AUTHORS_SPLIT_HZ ? 'above' : hz === I2MC_AUTHORS_SPLIT_HZ ? 'at' : 'below')
const SET_WORDS: Record<AuthorsSet, string> = {
  above: `data above ${I2MC_AUTHORS_SPLIT_HZ} Hz`,
  at: `${I2MC_AUTHORS_SPLIT_HZ} Hz data`,
  below: `data below ${I2MC_AUTHORS_SPLIT_HZ} Hz`,
}

/** The stages of one value set at `hz`, joined for one sentence. */
function stagesOf(params: I2mcParams, hz: readonly number[]): string {
  const windows = hz.map(r => samplesIn(params.windowUs, r))
  const samples =
    new Set(windows).size === 1 ? plural(windows[0], 'sample', 'samples') : andList(hz.map((r, i) => `${plural(windows[i], 'sample', 'samples')} at ${r} Hz`))
  const fill = params.interpolation
  return [
    fill === null
      ? 'no interpolation'
      : `gaps of up to ${msText(fill.maxGapUs)} with ${plural(fill.edgeSamples, 'valid sample', 'valid samples')} at each end and gaze moved by at most ${round(fill.maxDisplacement)} display widths across them filled by Steffen interpolation, for each eye and their average`,
    `two-means clustering in ${msText(params.windowUs)} windows (${samples}) moved ${params.stepUs === 0 ? 'sample by sample' : `in ${msText(params.stepUs)} steps`}, at the full rate and down-sampled by ${andList(params.downsample.map(String))}${params.chebyshevOrder === null ? ' without a filter' : ` after an order ${params.chebyshevOrder} Chebyshev type I low-pass filter`}, for each eye separately, the eyes' weights averaged (one eye's alone where only one was recorded)`,
    `recordings split at gaps over ${msText(BREAK_US)}`,
    `fixation candidates below the mean clustering weight plus ${params.cutoffSd} standard deviations`,
    params.edgeMad === null ? 'no refinement of fixation edges' : `fixation edges moved inward past samples more than ${params.edgeMad} median absolute deviations from the fixation's median`,
    params.merge === null
      ? 'no merging of fixations'
      : `fixations merged when less than ${msText(params.merge.maxTimeUs)} and less than ${params.merge.maxAngleDeg} degrees apart`,
    params.minFixationUs === null ? 'no minimum fixation duration' : `fixations shorter than ${msText(params.minFixationUs)} removed`,
  ].join('; ')
}

/** Each value other than the authors' suggestion `a`, with theirs beside it. */
function deviationsOf(p: I2mcParams, a: I2mcParams): string[] {
  const out: string[] = []
  const fill = p.interpolation
  const authorsFill = a.interpolation
  if (fill === null) {
    if (authorsFill !== null) out.push(`no interpolation (authors: gaps up to ${msText(authorsFill.maxGapUs)})`)
  } else if (authorsFill === null) out.push(`interpolation of gaps up to ${msText(fill.maxGapUs)} (authors: none)`)
  else {
    if (fill.maxGapUs !== authorsFill.maxGapUs) out.push(`interpolation of gaps up to ${msText(fill.maxGapUs)} (authors: ${msText(authorsFill.maxGapUs)})`)
    if (fill.edgeSamples !== authorsFill.edgeSamples) out.push(`${plural(fill.edgeSamples, 'valid sample', 'valid samples')} at each end of a gap (authors: ${authorsFill.edgeSamples})`)
    if (fill.maxDisplacement !== authorsFill.maxDisplacement)
      out.push(`gaze moved by at most ${round(fill.maxDisplacement)} display widths across a gap (authors: ${round(authorsFill.maxDisplacement)})`)
  }
  if (p.windowUs !== a.windowUs) out.push(`windows of ${msText(p.windowUs)} (authors: ${msText(a.windowUs)})`)
  if (p.stepUs !== a.stepUs)
    out.push(`${p.stepUs === 0 ? 'the window moved sample by sample' : `steps of ${msText(p.stepUs)}`} (authors: ${a.stepUs === 0 ? 'sample by sample' : `${msText(a.stepUs)} steps`})`)
  if (p.downsample.join() !== a.downsample.join()) out.push(`down-sampling by ${andList(p.downsample.map(String))} (authors: ${andList(a.downsample.map(String))})`)
  if (p.chebyshevOrder !== a.chebyshevOrder)
    out.push(
      `${p.chebyshevOrder === null ? 'no low-pass filter' : `an order ${p.chebyshevOrder} low-pass filter`} before down-sampling (authors: ${a.chebyshevOrder === null ? 'none' : `order ${a.chebyshevOrder}`})`
    )
  if (p.cutoffSd !== a.cutoffSd) out.push(`a cutoff of ${p.cutoffSd} standard deviations (authors: ${a.cutoffSd})`)
  if (p.edgeMad !== a.edgeMad)
    out.push(`${p.edgeMad === null ? 'no refinement of fixation edges' : `fixation edges at ${p.edgeMad} median absolute deviations`} (authors: ${a.edgeMad ?? 'none'})`)
  const merge = p.merge
  const am = a.merge
  if (merge === null) {
    if (am !== null) out.push(`no merging of fixations (authors: within ${msText(am.maxTimeUs)} and ${am.maxAngleDeg} degrees)`)
  } else if (am === null || merge.maxTimeUs !== am.maxTimeUs || merge.maxAngleDeg !== am.maxAngleDeg)
    out.push(`merging within ${msText(merge.maxTimeUs)} and ${merge.maxAngleDeg} degrees (authors: ${am === null ? 'none' : `${msText(am.maxTimeUs)} and ${am.maxAngleDeg} degrees`})`)
  if (p.minFixationUs !== a.minFixationUs)
    out.push(
      `${p.minFixationUs === null ? 'no minimum fixation duration' : `a minimum fixation duration of ${msText(p.minFixationUs)}`} (authors: ${a.minFixationUs === null ? 'none' : msText(a.minFixationUs)})`
    )
  return out
}

const round = (v: number) => +v.toFixed(3)
