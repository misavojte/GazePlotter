import { lacking, maskOf, needsWords, type CapabilityKey, type Requirement } from '$lib/data/capabilities'
import { field } from '$lib/data/fields'
import { getDefaultCategoryColor } from '$lib/data/engine/utils/interpreters'
import type { SampleEyes } from '$lib/data/evidence/types'
import { sourceBits, type GazeSource } from '$lib/data/media/screens'
import { PART_ROW, rowsPatch } from '$lib/data/parts/library'
import { NONE, type PartPatch, type PartTable } from '$lib/data/parts/table'
import { FIXATION_SEED_NAME } from '$lib/data/binary/schema'
import { concat, MOVEMENT_NAMES, type GazeInput, type MovementResult } from './gaze'
import { I2MC_AUTHORS_SPLIT_HZ, I2MC_DEFAULTS, I2MC_VERSION, I2mcBuffers, i2mcAuthorsAt, i2mcParamsOf, i2mcParamsProblem, i2mcRefusal, i2mcTrace, i2mcValuesAt, runI2mc } from './i2mc/i2mc'
import { i2mcMethods } from './i2mc/methods'
import { i2mcRefusalText, i2mcRefusedWords, samplesIn, type I2mcRefusal } from './i2mc/refusals'
import type { I2mcParams } from './i2mc/types'
import { IVT_PRESETS, IVT_VERSION, IvtBuffers, ivtRefusal, ivtVelocity, runIvt } from './ivt/ivt'
import { ivtMethods } from './ivt/methods'
import { ivtParamsOf, ivtParamsProblem } from './ivt/params'
import { ivtRefusalText, ivtRefusedWords, shortestWindowMs, type IvtRefusal } from './ivt/refusals'
import type { IvtParams } from './ivt/types'
import { windowSamples } from './ivt/velocity'
import { sameValue } from '$lib/data/fields'
import { msText } from '$lib/data/library/format'
import { type Classifier, type ClassifierMethod, type ClassifierParams } from './setting'
import { I2MC_WORDS, IVT_WORDS, type MethodWords } from './words'

/**
 * Why a method leaves a recording that has what it needs unclassified, as
 * data: each method's own (rate, eye; window, factor), or `older`: the
 * study's rows were made by another algorithm version, and this build
 * classifies the recording again on Run again only.
 */
export type Refusal = IvtRefusal | I2mcRefusal | { kind: 'older' }

/** One recording's signal under a method, for drawing: what the method thresholds, per sample. */
export interface MovementTrace {
  timeUs: Float64Array
  /** NaN where the method has none. */
  signal: Float32Array | Float64Array
  /** 1 where the eyes the method reads were found. */
  found: Uint8Array
  /** The line the signal is cut at. */
  cutoff: number
  /** Drawn on a log scale. */
  log: boolean
  /** The key's words for the signal and the line. */
  signalName: string
  cutoffName: string
}

/**
 * The working arrays of every method, each made on first use and kept
 * across recordings, grown to the longest. Not shared between runs at the
 * same time.
 */
export class ClassifyBuffers {
  private ivtWork: IvtBuffers | null = null
  private i2mcWork: I2mcBuffers | null = null
  get ivt(): IvtBuffers {
    this.ivtWork ??= new IvtBuffers()
    return this.ivtWork
  }
  get i2mc(): I2mcBuffers {
    this.i2mcWork ??= new I2mcBuffers()
    return this.i2mcWork
  }
}

export interface MethodPreset<P> {
  /** As the page and the undo label name it: "Fixation preset", "authors' values". */
  name: string
  /** What the preset is for, one sentence under its row on the Classification page. */
  description: string
  params: P
}

/** One method GazePlotter classifies eye movements with. Nothing outside this table names a method. */
export interface MethodDef<P> {
  /** "I-VT", "I2MC". */
  name: string
  /** The algorithm version: raised whenever a change can move any interval, so rows made by another version are known as such. */
  version: number
  /** The GazePlotter release that first shipped each algorithm version: the methods text names it. */
  releases: Readonly<Record<number, string>>
  /** By the key the CLI writes (`preset=fixation`). Derived from params, never stored. */
  presets: Readonly<Record<string, MethodPreset<P>>>
  /** Values beside the presets suggested for data at `hz`, with their name ("Authors' values for 60 Hz"); null when the presets serve it. */
  suggestionAt(hz: number): { name: string; params: P } | null
  /** What a recording must have for the method to read it. */
  requires: Requirement
  /** Custom values in short, under their row on the Classification page: "30 ms window, 40 degrees per second." */
  summary(params: P): string
  /** The method with the value that decides most, after "classified by" in a figure's lead: "I-VT at 30°/s". */
  inShort(params: P): string
  /** The parameters of an untyped value (a saved workspace), or what is wrong with them. */
  read(value: unknown): P | { problem: string }
  /** What is wrong with the parameters themselves, or null. */
  paramsProblem(params: P): string | null
  /** The samples the method's window holds at `hz`. */
  windowSamples(params: P, hz: number): number
  /** Why the method leaves a recording at `hz` with `eyes` unclassified under `params`, or null. */
  refusal(params: P, hz: number, eyes: SampleEyes): Refusal | null
  /** The values that classify recordings refused so, and the action's words; null when no way out is known. */
  fix(refusal: Refusal, params: P): { words: string; params: P } | null
  /** Classifies one recording. Throws the refusal. */
  run(input: GazeInput, params: P, buffers: ClassifyBuffers): MovementResult
  /** The signal it thresholds, for drawing. */
  trace(input: GazeInput, params: P, buffers: ClassifyBuffers): MovementTrace
  /** The methods paragraph of the recordings it classified, at their `rates`. */
  methods(params: P, madeBy: string, rates: readonly number[]): string
  /** The eye-movement types its rows take, by name (`MOVEMENT_NAMES`). */
  categoryNames: readonly string[]
  words: MethodWords<P>
}

const NEEDS: Requirement = ['gazeSamples', 'visualAngle']

const IVT: MethodDef<IvtParams> = {
  name: 'I-VT',
  version: IVT_VERSION,
  releases: { 1: '2.0.0' },
  presets: {
    fixation: { name: 'Fixation preset', description: "Tobii Pro Lab's default filter, 30 degrees per second.", params: IVT_PRESETS.fixation },
    attention: { name: 'Attention preset', description: "Tobii Pro Lab's Attention filter, 100 degrees per second.", params: IVT_PRESETS.attention },
  },
  suggestionAt: () => null,
  requires: NEEDS,
  summary: p => `${msText(p.windowUs)} window, ${p.thresholdDegPerS} degrees per second.`,
  inShort: p => `I-VT at ${p.thresholdDegPerS}°/s`,
  read: ivtParamsOf,
  paramsProblem: ivtParamsProblem,
  windowSamples: (p, hz) => windowSamples(p.windowUs, hz),
  refusal: ivtRefusal,
  fix(refusal, params) {
    if (refusal.kind === 'rate') {
      const ms = shortestWindowMs(refusal.hz)
      return { words: `Use a ${ms} ms window`, params: { ...params, windowUs: ms * 1000 } }
    }
    if (refusal.kind === 'eye') return { words: 'Use Average', params: { ...params, eye: 'average' } }
    return null
  },
  run: (input, params, buffers) => runIvt(input, params, buffers.ivt),
  trace(input, params, buffers) {
    const n = input.timeUs.length
    const { gaze, velocity } = ivtVelocity(input, params, buffers.ivt)
    return {
      timeUs: input.timeUs,
      signal: velocity.subarray(0, n),
      found: gaze.valid.subarray(0, n),
      cutoff: params.thresholdDegPerS,
      log: true,
      signalName: 'velocity, degrees per second (log)',
      cutoffName: `threshold ${params.thresholdDegPerS}`,
    }
  },
  methods: ivtMethods,
  categoryNames: MOVEMENT_NAMES,
  words: IVT_WORDS,
}

const I2MC: MethodDef<I2mcParams> = {
  name: 'I2MC',
  version: I2MC_VERSION,
  releases: { 1: '2.0.0' },
  presets: {
    authors: {
      name: "authors' values",
      description: "For noisy data with lost samples, as with infants. Hessels et al. (2017), values suggested for each rate.",
      params: I2MC_DEFAULTS,
    },
  },
  // The authors' suggestion for a rate at or below their split, as values to change.
  suggestionAt: hz => (hz <= I2MC_AUTHORS_SPLIT_HZ ? { name: `Authors' values for ${hz} Hz`, params: i2mcAuthorsAt(hz) } : null),
  requires: NEEDS,
  summary: p => `${msText(p.windowUs)} windows, cutoff mean plus ${p.cutoffSd} SD.`,
  inShort: p => `I2MC with a cutoff of mean plus ${p.cutoffSd} SD`,
  read: i2mcParamsOf,
  paramsProblem: i2mcParamsProblem,
  windowSamples: (p, hz) => samplesIn(i2mcValuesAt(p, hz).windowUs, hz),
  refusal: (params, hz) => i2mcRefusal(params, hz),
  // Values the reference cannot run at a rate: the authors' values, which resolve to their suggestion for each rate, when that classifies it.
  fix(refusal, params) {
    if (refusal.kind !== 'window' && refusal.kind !== 'factor') return null
    if (sameValue(params, I2MC_DEFAULTS) || i2mcRefusal(I2MC_DEFAULTS, refusal.hz)) return null
    return { words: `Use the authors' values for ${refusal.hz} Hz`, params: I2MC_DEFAULTS }
  },
  run: (input, params, buffers) => runI2mc(input, params, buffers.i2mc),
  trace(input, params, buffers) {
    const { weight, found, cutoff } = i2mcTrace(input, params, buffers.i2mc)
    return { timeUs: input.timeUs, signal: weight, found, cutoff, log: false, signalName: 'clustering weight', cutoffName: `cutoff ${+cutoff.toFixed(3)}` }
  },
  methods: i2mcMethods,
  categoryNames: [FIXATION_SEED_NAME, 'Unclassified', 'EyesNotFound'],
  words: I2MC_WORDS,
}

/** Every method, by the key the setting, the CLI and the command carry. */
export const CLASSIFIERS: { readonly [M in ClassifierMethod]: MethodDef<ClassifierParams[M]> } = { ivt: IVT, i2mc: I2MC }

/**
 * What a method's values task can start from in a study at `rates`: each
 * preset, then each rate's suggestion. The value is the preset's key or
 * `rate:<hz>`.
 */
export function startingValues<M extends ClassifierMethod>(method: M, rates: readonly number[]): { value: string; label: string; params: ClassifierParams[M] }[] {
  const def: MethodDef<ClassifierParams[M]> = CLASSIFIERS[method]
  const presets = Object.entries(def.presets).map(([key, preset]) => ({ value: key, label: preset.name.charAt(0).toUpperCase() + preset.name.slice(1), params: preset.params }))
  return presets.concat(
    rates.flatMap(hz => {
      const suggestion = def.suggestionAt(hz)
      return suggestion ? [{ value: `rate:${hz}`, label: suggestion.name, params: suggestion.params }] : []
    })
  )
}

/** The method of a setting, typed to its parameters. */
export function methodOf<M extends ClassifierMethod>(setting: { method: M }): MethodDef<ClassifierParams[M]> {
  return CLASSIFIERS[setting.method]
}

/** The key of the preset these values are, or null for custom values. */
export function presetOf<M extends ClassifierMethod>(setting: { method: M; params: ClassifierParams[M] }): string | null {
  const method = methodOf(setting)
  return Object.keys(method.presets).find(key => sameValue(setting.params, method.presets[key].params)) ?? null
}

/** "I-VT, Fixation preset", "I2MC, custom values": a setting as the page and the undo label name it; "the files" for none. */
export function classifierLabel(setting: Classifier | null): string {
  if (!setting) return 'the files'
  const method = methodOf(setting)
  const preset = presetOf(setting)
  return `${method.name}, ${preset === null ? 'custom values' : method.presets[preset].name}`
}

/** The name of the unit set a setting's rows belong to: "GazePlotter I-VT". */
export const derivedSetName = (setting: Classifier): string => `GazePlotter ${methodOf(setting).name}`

/** Whether the rows `made` made are the rows `next` makes: one method, same values, same algorithm version. */
export function sameRows(made: Classifier | null, next: Classifier | null): boolean {
  if (made === null || next === null) return made === next
  return made.method === next.method && made.version === next.version && sameValue(made.params, next.params)
}

/** The capability mask a setting's method needs of a recording. */
export const requiredMask = (setting: Classifier): number => maskOf(methodOf(setting).requires)

/**
 * Why the setting's method leaves a recording's samples unclassified: the
 * capability it lacks (`gazeSamples` never, since it has samples;
 * `visualAngle` without geometry), else the method's own refusal. Null:
 * this build classifies it.
 */
export function recordingRefusal(setting: Classifier, source: GazeSource): { lacking: CapabilityKey | null; refusal: Refusal | null } {
  const missing = lacking(sourceBits(source), requiredMask(setting))
  if (missing) return { lacking: missing.key, refusal: null }
  return { lacking: null, refusal: refusalOf(setting, source.record.nominalHz, source.record.eyes) }
}

/** The method's own refusal of a recording at `hz` with `eyes`, its capabilities aside. */
export function refusalOf<M extends ClassifierMethod>(setting: { method: M; params: ClassifierParams[M] }, hz: number, eyes: SampleEyes): Refusal | null {
  return methodOf(setting).refusal(setting.params, hz, eyes)
}

/** The recordings' samples the setting's method classifies: what it needs, and no refusal. */
export const classifiable = (setting: Classifier, sources: readonly GazeSource[]): GazeSource[] =>
  sources.filter(source => {
    const why = recordingRefusal(setting, source)
    return why.lacking === null && why.refusal === null
  })

/**
 * Why a study cannot take the setting, worded as the Classification page
 * words it, or null: values out of range, no recording with what the
 * method needs, or every such recording refused. Some recordings refused is
 * mixed provenance, reported, not refused.
 */
export function settingRefusal(setting: Classifier, sources: readonly GazeSource[]): string | null {
  const method = methodOf(setting)
  const problem = paramsProblemOf(setting)
  if (problem) return `Check the values: ${problem}.`
  const mask = requiredMask(setting)
  const bits = sources.reduce((b, source) => b | sourceBits(source), 0)
  const missing = lacking(bits, mask)
  if (missing) return `${needsWords(missing)}.`
  const refusals = sources.map(source => recordingRefusal(setting, source))
  const first = refusals.find(r => r.refusal !== null)?.refusal
  if (first && refusals.every(r => r.lacking !== null || r.refusal !== null)) return `${method.name} cannot classify any recording: ${refusalText(first)}`
  return null
}

/** What is wrong with a setting's values themselves, or null. */
export function paramsProblemOf<M extends ClassifierMethod>(setting: { method: M; params: ClassifierParams[M] }): string | null {
  return methodOf(setting).paramsProblem(setting.params)
}

/** The setting read from a saved value, or why it is damaged. */
export function readClassifier(value: unknown): Classifier | { problem: string } {
  const method = field(value, 'method')
  const version = field(value, 'version')
  const raw = field(value, 'params')
  if (method !== 'ivt' && method !== 'i2mc') return { problem: 'its method is ivt or i2mc' }
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { problem: 'it has no algorithm version' }
  if (method === 'ivt') {
    const params = IVT.read(raw)
    return 'problem' in params ? params : { method, params, version }
  }
  const params = I2MC.read(raw)
  return 'problem' in params ? params : { method, params, version }
}

/** The setting a method's CLI words give (`ivt preset=attention`), at this build's version, or why they give none. */
export function parseClassifier(method: string, words: readonly string[]): Classifier | { error: string } {
  if (method === 'ivt') {
    const params = IVT.words.parse(words)
    return 'error' in params ? params : { method, params, version: IVT.version }
  }
  if (method === 'i2mc') {
    const params = I2MC.words.parse(words)
    return 'error' in params ? params : { method, params, version: I2MC.version }
  }
  return { error: `the eye movements come from file, ${Object.keys(CLASSIFIERS).join(' or ')}` }
}

/**
 * Classifies one recording with the setting's method on `buffers`: each
 * stretch on its own geometry by itself (`gazeInputs`), so no velocity,
 * window or fixation spans two screens.
 */
export function runClassifier<M extends ClassifierMethod>(setting: { method: M; params: ClassifierParams[M] }, inputs: readonly GazeInput[], buffers: ClassifyBuffers): MovementResult {
  const method = methodOf(setting)
  if (inputs.length === 1) return method.run(inputs[0], setting.params, buffers)
  // Copied out: the next stretch works in the same buffers.
  const parts = inputs.map(input => {
    const { intervals: i, fixations: f } = method.run(input, setting.params, buffers)
    const cut = <T extends Float64Array | Uint8Array>(a: T, n: number) => a.slice(0, n) as T
    return {
      intervals: { count: i.count, startUs: cut(i.startUs, i.count), endUs: cut(i.endUs, i.count), kind: cut(i.kind, i.count) },
      fixations: { count: f.count, startUs: cut(f.startUs, f.count), endUs: cut(f.endUs, f.count), x: cut(f.x, f.count), y: cut(f.y, f.count) },
    }
  })
  const sum = (of: (p: (typeof parts)[number]) => number) => parts.reduce((n, p) => n + of(p), 0)
  return {
    intervals: { count: sum(p => p.intervals.count), startUs: concat(parts.map(p => p.intervals.startUs)), endUs: concat(parts.map(p => p.intervals.endUs)), kind: concat(parts.map(p => p.intervals.kind)) },
    fixations: {
      count: sum(p => p.fixations.count),
      startUs: concat(parts.map(p => p.fixations.startUs)),
      endUs: concat(parts.map(p => p.fixations.endUs)),
      x: concat(parts.map(p => p.fixations.x)),
      y: concat(parts.map(p => p.fixations.y)),
    },
  }
}

/** The setting's signal of one recording, for drawing: its stretches end to end, each thresholded at its own cutoff, the first one's drawn. */
export function traceClassifier<M extends ClassifierMethod>(setting: { method: M; params: ClassifierParams[M] }, inputs: readonly GazeInput[], buffers: ClassifyBuffers): MovementTrace[] {
  return inputs.map(input => {
    const trace = methodOf(setting).trace(input, setting.params, buffers)
    return { ...trace, timeUs: trace.timeUs.slice(), signal: trace.signal.slice(), found: trace.found.slice() }
  })
}

/** The methods paragraph of the setting's recordings at `rates`, naming the release that made them. */
export function methodsOf<M extends ClassifierMethod>(setting: { method: M; params: ClassifierParams[M]; version: number }, rates: readonly number[]): string {
  const method = methodOf(setting)
  const madeBy = method.releases[setting.version] ?? `${method.name} version ${setting.version}`
  return method.methods(setting.params, madeBy, rates)
}

/** The fix of a refusal under the setting's values, or null. */
export function fixOf<M extends ClassifierMethod>(setting: { method: M; params: ClassifierParams[M] }, refusal: Refusal): { words: string; params: ClassifierParams[M] } | null {
  return methodOf(setting).fix(refusal, setting.params)
}

/** The setting's values in short: "30 ms window, 40 degrees per second." */
export function summaryOf<M extends ClassifierMethod>(setting: { method: M; params: ClassifierParams[M] }): string {
  return methodOf(setting).summary(setting.params)
}

/** The setting in short: "I-VT at 30°/s". */
export function inShortOf<M extends ClassifierMethod>(setting: { method: M; params: ClassifierParams[M] }): string {
  return methodOf(setting).inShort(setting.params)
}

/** The setting's normal form after `classification = `. */
export function wordsOf<M extends ClassifierMethod>(setting: { method: M; params: ClassifierParams[M] }): string {
  return methodOf(setting).words.line(setting.params)
}

/** One key per reason, so recordings refused alike group. */
export const refusalKey = (refusal: Refusal): string => JSON.stringify(refusal)

/** The refusal of one recording as a sentence: an error message, a CLI line. */
export function refusalText(refusal: Refusal): string {
  switch (refusal.kind) {
    case 'rate':
    case 'eye':
      return ivtRefusalText(refusal)
    case 'window':
    case 'factor':
      return i2mcRefusalText(refusal)
    case 'older':
      return 'Classified by an earlier GazePlotter: run the classification again to classify this recording.'
  }
}

/**
 * `n` recordings refused alike, as the page says it: what holds them back,
 * and the way out when one is a fact; the caller adds what they keep.
 */
export function refusedWords(refusal: Refusal, n: number): { why: string; fix: string | null } {
  switch (refusal.kind) {
    case 'rate':
    case 'eye':
      return ivtRefusedWords(refusal, n)
    case 'window':
    case 'factor':
      return i2mcRefusedWords(refusal, n)
    case 'older': {
      const many = n !== 1
      return { why: `${n} ${many ? 'recordings were' : 'recording was'} classified by an earlier GazePlotter`, fix: `Run again classifies ${many ? 'them' : 'it'} with this one.` }
    }
  }
}

/**
 * The parts the eye-movement types lack for the setting's rows, as one
 * patch, or null when every type its method writes exists. An import, a
 * command and an operation that set a method apply this.
 */
export function categoryPatch(categories: PartTable, setting: Classifier): PartPatch | null {
  const missing = methodOf(setting).categoryNames.filter(name => categories.partNamed(PART_ROW, name) === NONE)
  if (missing.length === 0) return null
  return rowsPatch(
    categories,
    missing,
    missing.map((_, i) => getDefaultCategoryColor(categories.partIds + i))
  )
}

/**
 * Per interval class (`MOVEMENT_NAMES` index), the eye-movement type part
 * its rows take; NONE for a class the method never writes. Throws when a
 * type the method writes is missing (`categoryPatch` adds them).
 */
export function movementCategories(categories: PartTable, setting: Classifier): Uint32Array {
  const writes = methodOf(setting).categoryNames
  return Uint32Array.from(MOVEMENT_NAMES, name => {
    const part = categories.partNamed(PART_ROW, name)
    if (part === NONE && writes.includes(name)) throw new Error(`The eye-movement types have no ${name} for GazePlotter's rows`)
    return part
  })
}
