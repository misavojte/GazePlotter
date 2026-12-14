import { BREAK_US } from '../gaze'
import { IVT_PRESETS } from './ivt'
import { sameValue } from '$lib/data/fields'
import { andList, msText, plural } from '$lib/data/library/format'
import type { IvtParams } from './types'
import { windowSamples } from './velocity'

/**
 * The methods paragraph of eye movements classified by GazePlotter's I-VT:
 * the filter's values (named as Tobii Pro Lab's filter when they are one of
 * its presets), the sampling rates with the window in samples, the break
 * rule and the position rule. It names the filter GazePlotter's own:
 * agreement with Tobii Pro Lab is stated in the docs, not claimed here.
 * Other values name each value that is not the nearest Pro Lab filter's,
 * with the filter's beside it. `madeBy` is the GazePlotter release that made the rows; `rates` the
 * nominal rate of each recording classified. Empty without one.
 */
export function ivtMethods(params: IvtParams, madeBy: string, rates: readonly number[]): string {
  const hz = [...new Set(rates)].sort((a, b) => a - b)
  if (hz.length === 0) return ''
  const windows = hz.map(r => windowSamples(params.windowUs, r))
  const samples = new Set(windows).size === 1 ? plural(windows[0], 'sample', 'samples') : andList(hz.map((r, i) => `${plural(windows[i], 'sample', 'samples')} at ${r} Hz`))
  const stages = [
    eyeText(params.eye),
    params.gapFillMaxUs === null ? 'no gap fill-in' : `gaps shorter than ${msText(params.gapFillMaxUs)} filled in linearly`,
    params.noise === null ? 'no noise reduction' : `moving ${params.noise.kind} over ${plural(params.noise.samples, 'sample', 'samples')}`,
    `velocity over ${msText(params.windowUs)} windows (${samples}), with recordings split at gaps over ${msText(BREAK_US)}`,
    `threshold ${params.thresholdDegPerS} degrees per second`,
    params.merge === null
      ? 'no merging of adjacent fixations'
      : `adjacent fixations merged when less than ${msText(params.merge.maxTimeUs)} and at most ${params.merge.maxAngleDeg} degrees apart`,
    params.minFixationUs === null ? 'no minimum fixation duration' : `fixations shorter than ${msText(params.minFixationUs)} left unclassified`,
  ]
  const names = Object.keys(IVT_PRESETS) as (keyof typeof IVT_PRESETS)[]
  const preset = names.find(name => sameValue(params, IVT_PRESETS[name]))
  const values = preset ? ` with the values of Tobii Pro Lab's I-VT ${PRESET_FILTERS[preset]} filter` : ''
  // The filter the values are nearest to: the fewest values apart, the Fixation filter on a tie.
  const nearest = names.map(name => ({ name, deviations: deviationsOf(params, IVT_PRESETS[name]) })).sort((a, b) => a.deviations.length - b.deviations.length)[0]
  return [
    `Eye movements were classified with GazePlotter ${madeBy}'s implementation of the Tobii I-VT filter (Olsen, 2012)${values}, from the raw gaze samples (${andList(hz.map(String))} Hz): ${stages.join('; ')}.`,
    ...(preset ? [] : [`Deviating from Tobii Pro Lab's I-VT ${PRESET_FILTERS[nearest.name]} filter: ${andList(nearest.deviations)}.`]),
    `Fixation positions are the mean of their samples' gaze points after eye selection${params.noise === null ? '' : ' and noise reduction'}.`,
  ].join(' ')
}

const PRESET_FILTERS: Record<keyof typeof IVT_PRESETS, string> = { fixation: 'Fixation', attention: 'Attention' }

/** Each value other than the filter's `f`, with the filter's beside it. */
function deviationsOf(p: IvtParams, f: IvtParams): string[] {
  const out: string[] = []
  const lab = (v: string) => `(Tobii Pro Lab: ${v})`
  if (p.eye !== f.eye) out.push(`${eyeText(p.eye)} ${lab(eyeText(f.eye))}`)
  if (p.gapFillMaxUs !== f.gapFillMaxUs)
    out.push(`${p.gapFillMaxUs === null ? 'no gap fill-in' : `gaps shorter than ${msText(p.gapFillMaxUs)} filled in`} ${lab(f.gapFillMaxUs === null ? 'none' : msText(f.gapFillMaxUs))}`)
  if (p.noise?.kind !== f.noise?.kind || p.noise?.samples !== f.noise?.samples)
    out.push(`${p.noise === null ? 'no noise reduction' : `moving ${p.noise.kind} over ${plural(p.noise.samples, 'sample', 'samples')}`} ${lab(f.noise === null ? 'none' : `${f.noise.kind} over ${f.noise.samples}`)}`)
  if (p.windowUs !== f.windowUs) out.push(`velocity window of ${msText(p.windowUs)} ${lab(msText(f.windowUs))}`)
  if (p.thresholdDegPerS !== f.thresholdDegPerS) out.push(`threshold ${p.thresholdDegPerS} degrees per second ${lab(String(f.thresholdDegPerS))}`)
  if (p.merge?.maxTimeUs !== f.merge?.maxTimeUs || p.merge?.maxAngleDeg !== f.merge?.maxAngleDeg)
    out.push(
      `${p.merge === null ? 'no merging' : `merging within ${msText(p.merge.maxTimeUs)} and ${p.merge.maxAngleDeg} degrees`} ${lab(f.merge === null ? 'none' : `${msText(f.merge.maxTimeUs)} and ${f.merge.maxAngleDeg} degrees`)}`
    )
  if (p.minFixationUs !== f.minFixationUs)
    out.push(`${p.minFixationUs === null ? 'no minimum fixation duration' : `a minimum fixation duration of ${msText(p.minFixationUs)}`} ${lab(f.minFixationUs === null ? 'none' : msText(f.minFixationUs))}`)
  return out
}

function eyeText(eye: IvtParams['eye']): string {
  if (eye === 'average') return 'gaze averaged over both eyes, or the one valid eye'
  if (eye === 'strictAverage') return 'gaze averaged over both eyes, samples without both eyes left invalid'
  return `the ${eye} eye's gaze only`
}
