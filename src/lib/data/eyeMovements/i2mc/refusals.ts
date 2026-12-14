import { filterSamples } from './filter'
import type { I2mcParams } from './types'
import { msText } from '$lib/data/library/format'

/** Why I2MC leaves a recording with gaze samples and visual angle unclassified, as data; `i2mcRefusalText` words it. */
export type I2mcRefusal =
  /** The clustering window holds `samples` samples at the rate, fewer than the `need` its filter and down-sampling take. */
  | { kind: 'window'; hz: number; windowUs: number; samples: number; need: number }
  /** A down-sampling factor does not divide the rate (Hessels: "integer divisions of the original sampling frequency"). */
  | { kind: 'factor'; hz: number; factor: number }

/** Samples in a window or step of `us` at `hz`, rounded down as the reference's `int(window / (1 / freq))`. */
export const samplesIn = (us: number, hz: number): number => Math.floor((us * hz) / 1e6 + 1e-9)

/**
 * The fewest samples a window may hold: more than the filter's padding at
 * each end (the reference refuses below 3 * order + 1), and two picked
 * samples at the largest down-sampling factor, so a level has a switch to
 * find.
 */
export function windowNeed(params: I2mcParams): number {
  const largest = params.downsample.reduce((a, b) => Math.max(a, b), 1)
  return Math.max(params.chebyshevOrder === null ? 2 : filterSamples(params.chebyshevOrder), largest + 1)
}

/** Why I2MC cannot run at `hz` with these parameters, or null. */
export function rateRefusal(params: I2mcParams, hz: number): I2mcRefusal | null {
  const factor = params.downsample.find(f => hz % f !== 0)
  if (factor !== undefined) return { kind: 'factor', hz, factor }
  const samples = samplesIn(params.windowUs, hz)
  const need = windowNeed(params)
  return samples < need ? { kind: 'window', hz, windowUs: params.windowUs, samples, need } : null
}

/** The refusal of one recording as a sentence: an error message, a CLI line. */
export function i2mcRefusalText(refusal: I2mcRefusal): string {
  switch (refusal.kind) {
    case 'window':
      return `At ${refusal.hz} Hz a ${msText(refusal.windowUs)} clustering window holds ${refusal.samples} samples; I2MC needs ${refusal.need} with this filter and down-sampling.`
    case 'factor':
      return `Down-sampling by ${refusal.factor} needs a rate it divides, and ${refusal.hz} Hz is not one.`
  }
}

/**
 * `n` recordings refused alike, as the library says it: what fails with the
 * values in use, as the reference would fail; the caller adds what they
 * keep, and the method's `fix` the way out.
 */
export function i2mcRefusedWords(refusal: I2mcRefusal, n: number): { why: string; fix: string | null } {
  const many = n !== 1
  const recordings = `${n} ${many ? 'recordings' : 'recording'}`
  switch (refusal.kind) {
    case 'window':
      return {
        // The sample counts are the From cell's tooltip (`i2mcRefusalText`), not the line.
        why: `${recordings} at ${refusal.hz} Hz ${many ? 'are' : 'is'} too slow for these I2MC values`,
        fix: null,
      }
    case 'factor':
      return { why: `${recordings} at ${refusal.hz} Hz cannot be down-sampled by ${refusal.factor}`, fix: null }
  }
}
