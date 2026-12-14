import { field } from '$lib/data/fields'
import type { IvtEyeSelection, IvtParams } from './types'

const EYES: readonly string[] = ['left', 'right', 'average', 'strictAverage'] satisfies IvtEyeSelection[]
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/** Why `params` are not I-VT parameters, or null: each value of its type and range. */
export function ivtParamsProblem(params: unknown): string | null {
  const eye = field(params, 'eye')
  if (typeof eye !== 'string' || !EYES.includes(eye)) return `the eye is one of ${EYES.join(', ')}`
  const gap = field(params, 'gapFillMaxUs')
  if (gap !== null && !positive(gap)) return 'the gap fill-in is off or a positive time'
  const noise = field(params, 'noise')
  if (noise !== null) {
    const kind = field(noise, 'kind')
    const samples = field(noise, 'samples')
    if (kind !== 'median' && kind !== 'mean') return 'the noise reduction is a moving median or mean'
    if (typeof samples !== 'number' || !Number.isInteger(samples) || samples < 3 || samples % 2 === 0) return 'the noise reduction window is an odd number of samples, 3 or more'
  }
  if (!positive(field(params, 'windowUs'))) return 'the velocity window is a positive time'
  if (!positive(field(params, 'thresholdDegPerS'))) return 'the threshold is a positive number of degrees per second'
  const merge = field(params, 'merge')
  if (merge !== null && !(positive(field(merge, 'maxTimeUs')) && positive(field(merge, 'maxAngleDeg')))) return 'merging is off or a positive time and angle'
  const min = field(params, 'minFixationUs')
  if (min !== null && !positive(min)) return 'the shortest fixation is off or a positive time'
  return null
}

/**
 * The parameters of an untyped value (a saved workspace), copied field by
 * field so nothing else rides along, or what is wrong with them.
 */
export function ivtParamsOf(value: unknown): IvtParams | { problem: string } {
  const problem = ivtParamsProblem(value)
  if (problem) return { problem }
  const noise = field(value, 'noise')
  const merge = field(value, 'merge')
  return {
    eye: field(value, 'eye') as IvtEyeSelection,
    gapFillMaxUs: field(value, 'gapFillMaxUs') as number | null,
    noise: noise === null ? null : { kind: field(noise, 'kind') as 'median' | 'mean', samples: field(noise, 'samples') as number },
    windowUs: field(value, 'windowUs') as number,
    thresholdDegPerS: field(value, 'thresholdDegPerS') as number,
    merge: merge === null ? null : { maxTimeUs: field(merge, 'maxTimeUs') as number, maxAngleDeg: field(merge, 'maxAngleDeg') as number },
    minFixationUs: field(value, 'minFixationUs') as number | null,
  }
}
