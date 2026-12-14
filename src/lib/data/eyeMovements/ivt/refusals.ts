import type { SampleEyes } from '$lib/data/evidence/types'
import type { IvtEyeSelection } from './types'
import { MIN_WINDOW_SAMPLES, windowSamples } from './velocity'
import { msText } from '$lib/data/library/format'

/**
 * Why I-VT leaves a recording with gaze samples and visual angle
 * unclassified, as data: the library groups recordings by it and computes
 * the way out (the shortest window a rate allows), `inspect` words it.
 */
export type IvtRefusal =
  /** The velocity window holds fewer than 3 samples at the recording's nominal rate. */
  | { kind: 'rate'; hz: number; windowUs: number }
  /** The recording holds one eye, which the eye selection cannot use. */
  | { kind: 'eye'; has: 'left' | 'right'; wants: IvtEyeSelection }

/** Why the eye selection cannot use a recording's eyes, or null. */
export function eyeRefusal(wants: IvtEyeSelection, eyes: SampleEyes): IvtRefusal | null {
  if (eyes === 'both') return null
  return wants === 'strictAverage' || wants === (eyes === 'left' ? 'right' : 'left') ? { kind: 'eye', has: eyes, wants } : null
}

/** Why the window is too short for the rate, or null. A window under 3 samples is refused, never stretched. */
export function rateRefusal(windowUs: number, hz: number): IvtRefusal | null {
  return windowSamples(windowUs, hz) < MIN_WINDOW_SAMPLES ? { kind: 'rate', hz, windowUs } : null
}

/** The shortest whole-ms velocity window that holds 3 samples at `hz`. */
export const shortestWindowMs = (hz: number): number => {
  let ms = Math.ceil(((MIN_WINDOW_SAMPLES - 1) * 1000) / hz)
  while (windowSamples(ms * 1000, hz) < MIN_WINDOW_SAMPLES) ms++
  return ms
}

/** The refusal of one recording as a sentence: an error message, a CLI line. */
export function ivtRefusalText(refusal: IvtRefusal): string {
  switch (refusal.kind) {
    case 'rate':
      return `${refusal.hz} Hz is too slow for a ${msText(refusal.windowUs)} velocity window: it holds ${windowSamples(refusal.windowUs, refusal.hz)} samples, I-VT needs ${MIN_WINDOW_SAMPLES}.`
    case 'eye':
      return refusal.wants === 'strictAverage'
        ? `The strict average needs both eyes; the recording has the ${refusal.has} eye only.`
        : `The recording has no ${refusal.wants} eye samples.`
  }
}

/**
 * `n` recordings refused alike, as the library and the import report say
 * it: what holds them back, and the way out when one is a fact (the
 * shortest window their rate allows); the caller adds what they keep.
 */
export function ivtRefusedWords(refusal: IvtRefusal, n: number): { why: string; fix: string | null } {
  const many = n !== 1
  const recordings = `${n} ${many ? 'recordings' : 'recording'}`
  const them = many ? 'them' : 'it'
  switch (refusal.kind) {
    case 'rate':
      return {
        why: `${recordings} at ${refusal.hz} Hz ${many ? 'are' : 'is'} too slow for a ${msText(refusal.windowUs)} window`,
        fix: `A window of ${shortestWindowMs(refusal.hz)} ms or more classifies ${them}.`,
      }
    case 'eye':
      return {
        why: `${recordings} ${many ? 'hold' : 'holds'} the ${refusal.has} eye only, which ${refusal.wants === 'strictAverage' ? 'the strict average' : `the ${refusal.wants} eye`} cannot use`,
        fix: `Average or ${refusal.has === 'left' ? 'Left' : 'Right'} classifies ${them}.`,
      }
  }
}
