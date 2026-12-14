import { I2MC_DEFAULTS, i2mcParamsProblem } from './i2mc/i2mc'
import type { I2mcParams } from './i2mc/types'
import { IVT_PRESETS } from './ivt/ivt'
import { ivtParamsProblem } from './ivt/params'
import type { IvtEyeSelection, IvtParams } from './ivt/types'
import { sameValue } from '$lib/data/fields'

/**
 * The CLI words of each method's values: what follows `ivt` or `i2mc` in a
 * `classification` line. A preset gives every value; each value written
 * after it replaces one. Times are in ms; `off` turns an optional stage off.
 * `line` writes every value out: the normal form a study's history keeps.
 */
export interface MethodWords<P> {
  /** The method's part of the grammar, its name first. */
  grammar: string
  parse(words: readonly string[]): P | { error: string }
  line(params: P): string
}

const US_PER_MS = 1000
/** `20ms` as µs, or NaN. */
const msOf = (word: string): number => (/^\d+(\.\d+)?ms$/.test(word) ? Number(word.slice(0, -2)) * US_PER_MS : Number.NaN)
const numberOf = (word: string): number => (/^\d+(\.\d+)?$/.test(word) ? Number(word) : Number.NaN)
const msText = (us: number) => `${+(us / US_PER_MS).toFixed(3)}ms`

/**
 * A method's words read onto a copy of its first preset: `preset=` first
 * restarts from that preset, each `key=value` after it goes to `apply`,
 * which sets the value or returns what the value should look like. The
 * values read are then checked as a whole by `problem`.
 */
function parseMethodWords<P>(
  words: readonly string[],
  method: { name: string; keys: readonly string[]; presets: Readonly<Record<string, P>>; copy(params: P): P; problem(params: P): string | null },
  apply: (params: P, key: string, value: string) => string | null
): P | { error: string } {
  const { name, keys, presets, copy } = method
  let params = copy(Object.values(presets)[0])
  for (const [at, word] of words.entries()) {
    const [key, value, ...extra] = word.split('=')
    if (!keys.includes(key) || value === undefined || extra.length > 0) {
      return { error: `${word} is no ${name} value: each is one of ${keys.map(k => `${k}=`).join(', ')}` }
    }
    if (key === 'preset') {
      if (at !== 0) return { error: 'preset= comes first: the values after it replace its own' }
      if (!Object.hasOwn(presets, value)) return { error: `preset=${value}: a preset is ${Object.keys(presets).join(' or ')}` }
      params = copy(presets[value])
      continue
    }
    const expected = apply(params, key, value)
    if (expected !== null) return { error: `${key}=${value}: ${expected}` }
  }
  const problem = method.problem(params)
  return problem ? { error: problem } : params
}

/** `off` or `<time>:<degrees>`, as a merge; null for off, undefined when neither. */
function mergeOf(value: string): { maxTimeUs: number; maxAngleDeg: number } | null | undefined {
  if (value === 'off') return null
  const [time, angle] = value.split(':')
  const merge = { maxTimeUs: msOf(time), maxAngleDeg: angle === undefined ? Number.NaN : numberOf(angle) }
  return Number.isNaN(merge.maxTimeUs) || Number.isNaN(merge.maxAngleDeg) ? undefined : merge
}

const mergeText = (merge: { maxTimeUs: number; maxAngleDeg: number } | null) => (merge === null ? 'off' : `${msText(merge.maxTimeUs)}:${merge.maxAngleDeg}`)
const offOrMs = (us: number | null) => (us === null ? 'off' : msText(us))

const EYES: readonly IvtEyeSelection[] = ['left', 'right', 'average', 'strictAverage']
const IVT = { name: 'I-VT', keys: ['preset', 'eye', 'gap', 'noise', 'window', 'threshold', 'merge', 'min'], presets: IVT_PRESETS, copy: (p: IvtParams): IvtParams => ({ ...p }), problem: ivtParamsProblem }

/** `ivt [preset=fixation|attention] [eye=average] [gap=off] [noise=median:3] [window=20ms] [threshold=30] [merge=75ms:0.5] [min=60ms]` (the Fixation preset's values). */
export const IVT_WORDS: MethodWords<IvtParams> = {
  grammar:
    'ivt [preset=<fixation|attention>] [eye=<left|right|average|strictAverage>] [gap=<ms|off>] [noise=<median|mean>:<samples>|off] [window=<ms>] [threshold=<deg/s>] [merge=<ms>:<deg>|off] [min=<ms|off>]',
  parse: words =>
    parseMethodWords<IvtParams>(words, IVT, (params, key, value) => {
      switch (key) {
        case 'eye': {
          const eye = EYES.find(e => e === value)
          if (!eye) return `the eye is ${EYES.join(', ')}`
          params.eye = eye
          break
        }
        case 'gap':
          params.gapFillMaxUs = value === 'off' ? null : msOf(value)
          if (Number.isNaN(params.gapFillMaxUs)) return 'off or a time such as 75ms'
          break
        case 'noise': {
          if (value === 'off') {
            params.noise = null
            break
          }
          const [kind, samples] = value.split(':')
          if ((kind !== 'median' && kind !== 'mean') || samples === undefined) return 'off, median:<samples> or mean:<samples>'
          params.noise = { kind, samples: numberOf(samples) }
          break
        }
        case 'window':
          params.windowUs = msOf(value)
          if (Number.isNaN(params.windowUs)) return 'a time such as 20ms'
          break
        case 'threshold':
          params.thresholdDegPerS = numberOf(value)
          if (Number.isNaN(params.thresholdDegPerS)) return 'degrees per second, such as 30'
          break
        case 'merge': {
          const merge = mergeOf(value)
          if (merge === undefined) return 'off or <time>:<degrees>, such as 75ms:0.5'
          params.merge = merge
          break
        }
        case 'min':
          params.minFixationUs = value === 'off' ? null : msOf(value)
          if (Number.isNaN(params.minFixationUs)) return 'off or a time such as 60ms'
          break
      }
      return null
    }),
  line(params) {
    const { noise } = params
    return [
      'ivt',
      `eye=${params.eye}`,
      `gap=${offOrMs(params.gapFillMaxUs)}`,
      `noise=${noise === null ? 'off' : `${noise.kind}:${noise.samples}`}`,
      `window=${msText(params.windowUs)}`,
      `threshold=${params.thresholdDegPerS}`,
      `merge=${mergeText(params.merge)}`,
      `min=${offOrMs(params.minFixationUs)}`,
    ].join(' ')
  },
}

const copyI2mc = (p: I2mcParams): I2mcParams => ({ ...p, downsample: [...p.downsample], interpolation: p.interpolation && { ...p.interpolation }, merge: p.merge && { ...p.merge } })
const I2MC = {
  name: 'I2MC',
  keys: ['preset', 'interpolate', 'window', 'step', 'downsample', 'filter', 'cutoff', 'edges', 'merge', 'min'],
  presets: { authors: I2MC_DEFAULTS },
  copy: copyI2mc,
  problem: i2mcParamsProblem,
}

/**
 * `i2mc [preset=authors] [interpolate=100ms:2] [window=200ms] [step=20ms] [downsample=2,5,10] [filter=8] [cutoff=2] [edges=3] [merge=40ms:0.7] [min=40ms]`
 * (the authors' values for data above 120 Hz). The authors' values are
 * their rule over rates (`i2mcValuesAt`), so their line is
 * `i2mc preset=authors`; any value written makes custom values, the same
 * at every rate. The largest gaze displacement across an interpolated gap
 * stays the authors'.
 */
export const I2MC_WORDS: MethodWords<I2mcParams> = {
  grammar:
    'i2mc [preset=authors] [interpolate=<ms>:<samples>|off] [window=<ms>] [step=<ms>] [downsample=<f,f,...>] [filter=<order>|off] [cutoff=<sd>] [edges=<mad>|off] [merge=<ms>:<deg>|off] [min=<ms>|off]',
  parse: words =>
    parseMethodWords(words, I2MC, (params, key, value) => {
      switch (key) {
        case 'interpolate': {
          if (value === 'off') {
            params.interpolation = null
            break
          }
          const [time, samples] = value.split(':')
          const fill = { maxGapUs: msOf(time), edgeSamples: samples === undefined ? Number.NaN : numberOf(samples), maxDisplacement: I2MC_DEFAULTS.interpolation.maxDisplacement }
          if (Number.isNaN(fill.maxGapUs) || Number.isNaN(fill.edgeSamples)) return 'off or <time>:<samples>, such as 100ms:2'
          params.interpolation = fill
          break
        }
        case 'window':
          params.windowUs = msOf(value)
          if (Number.isNaN(params.windowUs)) return 'a time such as 200ms'
          break
        case 'step':
          params.stepUs = msOf(value)
          if (Number.isNaN(params.stepUs)) return 'a time such as 20ms'
          break
        case 'downsample': {
          const factors = value.split(',').map(numberOf)
          if (factors.some(Number.isNaN)) return 'factors separated by commas, such as 2,5,10'
          params.downsample = factors
          break
        }
        case 'filter':
          params.chebyshevOrder = value === 'off' ? null : numberOf(value)
          if (Number.isNaN(params.chebyshevOrder)) return 'off or a filter order such as 8'
          break
        case 'cutoff':
          params.cutoffSd = numberOf(value)
          if (Number.isNaN(params.cutoffSd)) return 'standard deviations above the mean weight, such as 2'
          break
        case 'edges':
          params.edgeMad = value === 'off' ? null : numberOf(value)
          if (Number.isNaN(params.edgeMad)) return 'off or median absolute deviations, such as 3'
          break
        case 'merge': {
          const merge = mergeOf(value)
          if (merge === undefined) return 'off or <time>:<degrees>, such as 40ms:0.7'
          params.merge = merge
          break
        }
        case 'min':
          params.minFixationUs = value === 'off' ? null : msOf(value)
          if (Number.isNaN(params.minFixationUs)) return 'off or a time such as 40ms'
          break
      }
      return null
    }),
  line(params) {
    if (sameValue(params, I2MC_DEFAULTS)) return 'i2mc preset=authors'
    const fill = params.interpolation
    return [
      'i2mc',
      `interpolate=${fill === null ? 'off' : `${msText(fill.maxGapUs)}:${fill.edgeSamples}`}`,
      `window=${msText(params.windowUs)}`,
      `step=${msText(params.stepUs)}`,
      `downsample=${params.downsample.join(',')}`,
      `filter=${params.chebyshevOrder === null ? 'off' : params.chebyshevOrder}`,
      `cutoff=${params.cutoffSd}`,
      `edges=${params.edgeMad === null ? 'off' : params.edgeMad}`,
      `merge=${mergeText(params.merge)}`,
      `min=${offOrMs(params.minFixationUs)}`,
    ].join(' ')
  },
}
