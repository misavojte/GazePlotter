/**
 * What the Classification page and its right side say, derived from the
 * study's facts alone: the choices of the radio, the lines about the
 * recordings with their actions, what GazePlotter could do, the words of the
 * From column, and the comparison table. Pure, so every state is tested as
 * lines. Nothing here names a method: the method table (`CLASSIFIERS`) does.
 */

import { capability, lacking, needsWords, type CapabilityKey } from '$lib/data/capabilities'
import type { ClassifyProgress } from '$lib/data/engine/dataEngine.svelte'
import type { Evidence, SampleEyes } from '$lib/data/evidence/types'
import type { ComparisonSummary, SideMeasures } from '$lib/data/eyeMovements/compare'
import {
  CLASSIFIERS,
  derivedSetName,
  fixOf,
  inShortOf,
  presetOf,
  refusalKey,
  refusalOf,
  refusalText,
  refusedWords,
  requiredMask,
  sameRows,
  summaryOf,
  type Refusal,
} from '$lib/data/eyeMovements/methods'
import { sourceCounts, UNNAMED_SOFTWARE, type ClassificationSource, type ClassificationSources } from '$lib/data/eyeMovements/provenance'
import type { Classifier, ClassifierMethod } from '$lib/data/eyeMovements/setting'
import { sourceBits, type GazeSource } from '$lib/data/media/screens'
import { bringerExports } from '$lib/data/ingest/formats/registry'
import { count } from '$lib/data/library/format'
import { farFromOthers, medianSorted } from '$lib/metrics/core/numeric'

/** The study as the page reads it. */
export interface ClassificationStudy {
  setting: Classifier | null
  sources: ClassificationSources
  /** Per recording id: its gaze samples' nominal rate, eyes and the capability bits a method finds in them (`sourceBits`); null without samples. */
  samples: readonly StudySamples[]
}

type StudySamples = { hz: number; eyes: SampleEyes; bits: number } | null

export function classificationStudy(evidence: Evidence, sources: ClassificationSources, gaze: readonly GazeSource[]): ClassificationStudy {
  const samples: StudySamples[] = evidence.recordings.map(() => null)
  for (const source of gaze) samples[source.record.recording] = { hz: source.record.nominalHz, eyes: source.record.eyes, bits: sourceBits(source) }
  return { setting: sources.setting, sources, samples }
}

const METHODS = Object.keys(CLASSIFIERS) as ClassifierMethod[]

/**
 * Who classified the eye movements, as a figure's lead says it after
 * "classified by": the setting's method in short over the recordings it
 * classified ("I-VT at 30°/s"), then the files' software for the rest
 * ("I-VT at 30°/s, 3 recordings by Tobii Pro Lab"); "the eye tracker's
 * software" for files that do not name it; null without any.
 */
export function classifiedWords(sources: ClassificationSources): string | null {
  const counts = sourceCounts(sources.recordings)
  const software = (name: string) => (name === UNNAMED_SOFTWARE ? "the eye tracker's software" : name)
  const own = sources.setting && counts.derived > 0 ? inShortOf(sources.setting) : null
  if (!own) return counts.file.length === 0 ? null : counts.file.map(f => software(f.software)).join(' and ')
  const files = counts.file.map(f => `${count(f.recordings)} ${plural(f.recordings, 'recording', 'recordings')} by ${software(f.software)}`)
  return [own, ...files].join(', ')
}

/** A preset of a method as a setting at this build's version. */
export function presetSetting(method: ClassifierMethod, key: string): Classifier {
  return method === 'ivt'
    ? { method, params: structuredClone(CLASSIFIERS.ivt.presets[key].params), version: CLASSIFIERS.ivt.version }
    : { method, params: structuredClone(CLASSIFIERS.i2mc.presets[key].params), version: CLASSIFIERS.i2mc.version }
}

/** The radio value of a setting: "file", "ivt:fixation", "i2mc:custom". */
export const choiceValue = (setting: Classifier | null): string => (setting ? `${setting.method}:${presetOf(setting) ?? 'custom'}` : 'file')

/** What picking a row does: the files, a preset applied at once, or a method's values task. */
export type ChoicePick = { kind: 'files' } | { kind: 'preset'; setting: Classifier } | { kind: 'custom'; method: ClassifierMethod }

/** One row of the radio "Eye movements come from". */
export interface Choice {
  value: string
  label: string
  description: string | null
  reason: string | null
  disabled: boolean
  /** "21 of 24", only when the row would read fewer than all recordings. */
  trailing: string | null
  pick: ChoicePick | null
}

/** Whether a setting's method classifies one recording: it has what the method needs and no refusal. */
function reads(study: ClassificationStudy, setting: Classifier, id: number): boolean {
  const samples = study.samples[id]
  return samples !== null && lacking(samples.bits, requiredMask(setting)) === null && refusalOf(setting, samples.hz, samples.eyes) === null
}

const of = (n: number, total: number): string | null => (n < total ? `${count(n)} of ${count(total)}` : null)

/** The programs that made the files' rows, by name; an unnamed one counts as a program of its own. */
function fileSoftware(study: ClassificationStudy): string[] {
  return [...new Set(study.sources.recordings.flatMap(r => (r.software === null ? [] : [r.software])))]
}

/**
 * The rows of the radio: the files, then per method each preset and its
 * custom values; a method no recording has what it needs for is one
 * disabled row with the capability. A rate refusal never disables a row: its
 * trailing count says how many recordings it reads.
 */
export function choices(study: ClassificationStudy): Choice[] {
  const total = study.sources.recordings.length
  const software = fileSoftware(study)
  const withFiles = study.sources.recordings.filter(r => r.software !== null).length
  const out: Choice[] = [
    {
      value: 'file',
      label: software.length === 1 && software[0] !== UNNAMED_SOFTWARE ? `From files, made by ${software[0]}` : 'From files',
      description: "As the eye tracker's software classified them.",
      reason: 'The files have no fixations.',
      disabled: withFiles === 0,
      trailing: withFiles === 0 ? null : of(withFiles, total),
      pick: { kind: 'files' },
    },
  ]
  const lit = choiceValue(study.setting)
  for (const method of METHODS) {
    const def = CLASSIFIERS[method]
    const missing = methodLacks(study, method)
    if (missing) {
      out.push({ value: method, label: `GazePlotter ${def.name}`, description: null, reason: `${needsWords(capability(missing))}.`, disabled: true, trailing: null, pick: null })
      continue
    }
    for (const key of Object.keys(def.presets)) {
      const setting = presetSetting(method, key)
      const n = study.sources.recordings.filter((_, id) => reads(study, setting, id)).length
      out.push({
        value: `${method}:${key}`,
        label: `GazePlotter ${def.name}, ${def.presets[key].name}`,
        description: def.presets[key].description,
        reason: null,
        disabled: false,
        trailing: of(n, total),
        pick: { kind: 'preset', setting },
      })
    }
    const value = `${method}:custom`
    const setting = study.setting
    const own = value === lit && setting !== null ? setting : null
    out.push({
      value,
      label: `GazePlotter ${def.name}, custom values`,
      description: own ? summaryOf(own) : null,
      reason: null,
      disabled: false,
      trailing: own ? of(study.sources.recordings.filter((_, id) => reads(study, own, id)).length, total) : null,
      pick: { kind: 'custom', method },
    })
  }
  return out
}

/** The capability a method needs that no recording has, or null when some recording has all it needs. */
export function methodLacks(study: ClassificationStudy, method: ClassifierMethod): CapabilityKey | null {
  const mask = requiredMask(presetSetting(method, Object.keys(CLASSIFIERS[method].presets)[0]))
  let first: CapabilityKey | null = null
  for (let id = 0; id < study.sources.recordings.length; id++) {
    const missing = lacking(study.samples[id]?.bits ?? 0, mask)
    if (!missing) return null
    if (first === null || missing.key === 'visualAngle') first = missing.key
  }
  return first ?? 'gazeSamples'
}

/** What a line's action does. */
export type LineAction =
  /** Classify again the recordings a stopped run left (no undo step). */
  | { kind: 'retry' }
  /** Apply the setting again at this build's version. */
  | { kind: 'again' }
  /** Open the import records, which name the missing columns. */
  | { kind: 'records' }
  /** Open the screen's page in Stimuli: the screen's size and the viewing distance give visual angle. */
  | { kind: 'screen' }
  /** Compare with this radio row in the right side. */
  | { kind: 'compare'; value: string }
  /** Open the method's values task filled with these values. */
  | { kind: 'values'; setting: Classifier }

/** One line of the Recordings section. */
export interface RecordingLine {
  key: string
  text: string
  /** A rate the values do not allow: drawn in the warning colour. */
  warn: boolean
  action: { words: string; does: LineAction } | null
  /** The classification going: its ring beside the line. */
  fraction?: number | null
}

/** What the Recordings section says: its lines, and the sources table when recordings read several. */
export interface RecordingLines {
  lines: RecordingLine[]
  sources: { name: string; recordings: number }[]
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

/** "3 recordings have", "1 recording has". */
const recordingsHave = (n: number) => `${count(n)} ${plural(n, 'recording has', 'recordings have')}`

const keeps = (n: number, kept: boolean) =>
  kept ? `so ${plural(n, "it keeps its file's", "they keep their files'")} eye movements` : `so ${plural(n, 'it is', 'they are')} left out`

/**
 * The lines that are true of the study now, each with its action where
 * one exists: the run going or stopped, rows of an earlier build, several
 * sources, recordings the setting's method leaves (by the capability they
 * lack or the method's reason), and under the files, recordings left out
 * that a method would classify.
 */
export function recordingLines(study: ClassificationStudy, run: { progress: ClassifyProgress | null; failure: string | null }): RecordingLines {
  const { setting } = study
  const recordings = study.sources.recordings
  const lines: RecordingLine[] = []
  const name = setting ? CLASSIFIERS[setting.method].name : ''
  if (run.progress) {
    const { done, total } = run.progress
    lines.push({ key: 'progress', text: `Classifying ${count(done)} of ${count(total)} recordings.`, warn: false, action: null, fraction: total > 0 ? done / total : null })
  }
  if (run.failure && setting) {
    lines.push({ key: 'failure', text: `${name} stopped: ${run.failure}`, warn: false, action: { words: 'Run again', does: { kind: 'retry' } } })
  } else if (setting && setting.version !== CLASSIFIERS[setting.method].version) {
    lines.push({ key: 'older', text: 'Made by an earlier GazePlotter. Run again to classify with this one.', warn: false, action: { words: 'Run again', does: { kind: 'again' } } })
  }

  const counts = sourceCounts(recordings)
  const sources = [
    ...(counts.derived > 0 && setting ? [{ name: derivedSetName(setting), recordings: counts.derived }] : []),
    ...counts.file.map(f => ({ name: f.software, recordings: f.recordings })),
  ]
  if (sources.length > 1) {
    lines.push({ key: 'sources', text: `Eye movements come from ${sources.length} sources, so participants across them do not compare.`, warn: false, action: null })
  }

  if (setting) {
    // By the capability lacking and whether the files keep the recordings.
    for (const key of ['gazeSamples', 'visualAngle'] as const) {
      for (const kept of [true, false]) {
        const n = recordings.filter(r => r.lacking === key && (r.from === 'file') === kept).length
        if (n === 0) continue
        const what = key === 'gazeSamples' ? 'no gaze samples' : 'gaze samples without visual angle'
        const text = kept
          ? `${recordingsHave(n)} ${what}, ${keeps(n, true)}.${key === 'visualAngle' ? " Type the screen's size and the viewing distance to give it." : ''}`
          : `${recordingsHave(n)} ${what} and no fixations in ${plural(n, 'its file', 'their files')}, ${keeps(n, false)}.`
        lines.push({ key: `${key} ${kept}`, text, warn: false, action: key === 'visualAngle' ? { words: 'Set the screen and distance…', does: { kind: 'screen' } } : null })
      }
    }
    // By the method's reason and what the recordings keep; rows of an earlier build are the line above.
    const groups = new Map<string, { reason: Refusal; kept: boolean; n: number }>()
    for (const r of recordings) {
      if (!r.refusal || r.refusal.kind === 'older') continue
      const kept = r.from === 'file'
      const key = `${refusalKey(r.refusal)} ${kept}`
      const group = groups.get(key) ?? { reason: r.refusal, kept, n: 0 }
      group.n++
      groups.set(key, group)
    }
    for (const [key, g] of groups) {
      const words = refusedWords(g.reason, g.n)
      const fix = fixOf(setting, g.reason)
      lines.push({
        key,
        text: `${words.why}, ${keeps(g.n, g.kept)}.${words.fix ? ` ${words.fix}` : ''}`,
        warn: isRate(g.reason),
        action: fix ? { words: fix.words, does: { kind: 'values', setting: { ...setting, params: fix.params, version: CLASSIFIERS[setting.method].version } as Classifier } } : null,
      })
    }
  } else {
    const out = recordings.flatMap((r, id) => (r.from === null ? [id] : []))
    if (out.length > 0) {
      const n = out.length
      const offer = methodOffer(study, out)
      const sentence = offer
        ? ` ${offer.label} classifies ${offer.n === n ? plural(n, 'it', 'them') : `${count(offer.n)} of them`}.`
        : ''
      lines.push({
        key: 'left out',
        text: `${count(n)} ${plural(n, 'recording has', 'recordings have')} no fixations in ${plural(n, 'its file', 'their files')}, ${keeps(n, false)}.${sentence}`,
        warn: false,
        action: offer ? { words: `Compare with ${offer.name}`, does: { kind: 'compare', value: offer.value } } : null,
      })
    }
  }
  return { lines, sources: sources.length > 1 ? sources : [] }
}

const isRate = (refusal: Refusal) => refusal.kind === 'rate' || refusal.kind === 'window' || refusal.kind === 'factor'

/** The first preset, in method order, that classifies some of `ids`: what the page offers to compare. */
function methodOffer(study: ClassificationStudy, ids: number[]): { value: string; name: string; label: string; n: number } | null {
  for (const method of METHODS) {
    for (const key of Object.keys(CLASSIFIERS[method].presets)) {
      const setting = presetSetting(method, key)
      const n = ids.filter(id => reads(study, setting, id)).length
      if (n > 0) return { value: `${method}:${key}`, name: CLASSIFIERS[method].name, label: derivedSetName(setting), n }
    }
  }
  return null
}

/** The way out of a study whose recordings no method can classify: what GazePlotter does, what the files lack, which exports bring it. */
export interface CanDo {
  text: string
  /** The import records name the missing columns. */
  records: boolean
  /** Typing the screen and the distance on the screen's page gives what is missing. */
  screen: boolean
}

/**
 * Said only when no method can classify any recording, for want of gaze
 * samples or of visual angle; the exports that bring them come from the
 * format registry (`brings`).
 */
export function canDo(study: ClassificationStudy): CanDo | null {
  const missing = METHODS.map(method => methodLacks(study, method))
  if (missing.some(key => key === null)) return null
  if (missing.includes('gazeSamples')) {
    const from = bringerExports('gazeSamples')
    return {
      text: [
        'GazePlotter classifies eye movements itself from raw gaze samples. These files have none.',
        ...(from ? [`Gaze samples come with ${from}. Import the recordings again from one of them, in place of these files.`] : []),
      ].join(' '),
      records: false,
      screen: false,
    }
  }
  if (missing.includes('visualAngle')) {
    const from = bringerExports('visualAngle')
    return {
      text: [
        'GazePlotter classifies eye movements itself from gaze samples with visual angle. These samples have none.',
        "Type the screen's size in pixels and millimetres and the viewing distance, and they have it.",
        ...(from ? [`Exports that record it themselves: ${from}.`] : []),
      ].join(' '),
      records: true,
      screen: true,
    }
  }
  return null
}

/** The From cell of the right side's table: who classified the recording's eye movements; under a method, why it did not, in amber, with the full sentence on hover. */
export function fromWords(source: ClassificationSource, setting: Classifier | null): { text: string; problem: string | null } {
  const kept = source.from === 'file' ? 'File' : 'None'
  if (source.from === 'derived' && setting) return { text: CLASSIFIERS[setting.method].name, problem: null }
  if (!setting) return { text: kept, problem: null }
  if (source.refusal) return { text: `${kept}, ${shortRefusal(source.refusal)}`, problem: refusalText(source.refusal) }
  if (source.lacking === 'gazeSamples') return { text: `${kept}, no gaze samples`, problem: 'This recording has no gaze samples.' }
  if (source.lacking === 'visualAngle') return { text: `${kept}, no visual angle`, problem: 'The gaze samples of this recording have no visual angle.' }
  return { text: kept, problem: null }
}

function shortRefusal(refusal: Refusal): string {
  switch (refusal.kind) {
    case 'rate':
    case 'window':
      return `too slow at ${refusal.hz} Hz`
    case 'factor':
      return `cannot down-sample ${refusal.hz} Hz`
    case 'eye':
      return `${refusal.has} eye only`
    case 'older':
      return 'earlier build'
  }
}

// ── Comparing ─────────────────────────────────────────────────────────────

/**
 * Why `setting` (null: the files) leaves recording `id` without eye
 * movements, in a comparison cell's words, as the From column says it:
 * "Too slow at 60 Hz", "No gaze samples", "No fixations in the file".
 */
export function notClassifiedWords(study: ClassificationStudy, setting: Classifier | null, id: number): string {
  if (!setting) return 'No fixations in the file'
  const samples = study.samples[id]
  const missing = samples ? lacking(samples.bits, requiredMask(setting)) : null
  if (!samples || missing?.key === 'gazeSamples') return 'No gaze samples'
  if (missing) return 'No visual angle'
  const own = study.setting !== null && sameRows(study.setting, setting) ? study.sources.recordings[id]?.refusal : null
  const refusal = own ?? refusalOf(setting, samples.hz, samples.eyes)
  const words = refusal ? shortRefusal(refusal) : 'not classified'
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The measure the comparison table shows. */
export type Measure = 'fixations' | 'duration' | 'time'

export const MEASURES: readonly { value: Measure; label: string }[] = [
  { value: 'fixations', label: 'Fixations' },
  { value: 'duration', label: 'Mean duration' },
  { value: 'time', label: 'Time in fixations' },
]

/** A side's short name in the table's head: the method ("I-VT"), its preset when both sides are one method, or "File". */
export function sideName(setting: Classifier | null, other: Classifier | null): string {
  if (!setting) return 'File'
  const def = CLASSIFIERS[setting.method]
  if (!other || other.method !== setting.method) return def.name
  const preset = presetOf(setting)
  const words = preset === null ? 'custom values' : def.presets[preset].name
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** One row of the comparison: the two sides' values and their difference (compared minus current). */
export interface CompareRow {
  recording: number
  current: string
  compared: string
  difference: string
  /** Far from the others (outside Tukey's fences over the differences). */
  strong: boolean
  /** The side that did not classify the recording, whose cell says why. */
  missing: 'current' | 'compared' | null
}

export interface CompareTable {
  rows: CompareRow[]
  median: Omit<CompareRow, 'recording' | 'strong' | 'missing'>
  all: Omit<CompareRow, 'recording' | 'strong' | 'missing'>
}

function valueOf(side: SideMeasures | null, measure: Measure): number | null {
  if (!side) return null
  if (measure === 'fixations') return side.fixations
  if (measure === 'duration') return side.meanDurationMs
  return side.timeInFixations === null ? null : side.timeInFixations * 100
}

const MINUS = '−'

function shown(v: number, measure: Measure): string {
  const n = Math.round(v)
  return measure === 'fixations' ? count(n) : measure === 'duration' ? `${count(n)} ms` : `${n} %`
}

function signed(v: number, measure: Measure): string {
  const n = Math.round(v)
  const sign = n > 0 ? '+' : n < 0 ? MINUS : ''
  return `${sign}${shown(Math.abs(n), measure)}`
}

function medianOf(values: number[]): number | null {
  return values.length === 0 ? null : medianSorted(Float64Array.from(values).sort())
}

/**
 * The comparison table of the recordings `order` lists, from a summary
 * over the stimulus shown. `pending`: the compared side is still being
 * classified, so its cells read Classifying. A recording only one side
 * classified reads on the other side why it did not (`why`, as
 * `notClassifiedWords`), with no difference.
 */
export function compareTable(
  summary: ComparisonSummary,
  order: readonly number[],
  measure: Measure,
  pending: boolean,
  why: (recording: number, side: 'current' | 'compared') => string
): CompareTable {
  const byRecording = new Map(summary.recordings.map(r => [r.recording, r.measures]))
  const values = order.flatMap(recording => {
    const m = byRecording.get(recording)
    if (!m) return []
    return [{ recording, current: valueOf(m.current, measure), compared: pending ? null : valueOf(m.compared, measure), m }]
  })
  const diffs = values.flatMap(v => (v.current !== null && v.compared !== null ? [v.compared - v.current] : []))
  const far = farFromOthers(diffs)
  const cell = (v: number | null, classified: boolean, waiting: boolean, missing: () => string) => (waiting ? 'Classifying' : v !== null ? shown(v, measure) : classified ? '' : missing())
  const rows = values.map(({ recording, current, compared, m }): CompareRow => {
    const d = current !== null && compared !== null ? compared - current : null
    return {
      recording,
      current: cell(current, m.current !== null, false, () => why(recording, 'current')),
      compared: cell(compared, m.compared !== null, pending, () => why(recording, 'compared')),
      difference: d === null ? '' : signed(d, measure),
      strong: d !== null && far(d),
      missing: m.current === null ? 'current' : m.compared === null && !pending ? 'compared' : null,
    }
  })
  const both = values.filter(v => v.current !== null && (pending || v.compared !== null))
  const medianCurrent = medianOf(both.flatMap(v => (v.current === null ? [] : [v.current])))
  const medianCompared = pending ? null : medianOf(both.flatMap(v => (v.compared === null ? [] : [v.compared])))
  const medianDiff = medianOf(diffs)
  const allCurrent = valueOf(summary.all.current, measure)
  const allCompared = pending ? null : valueOf(summary.all.compared, measure)
  return {
    rows,
    median: {
      current: medianCurrent === null ? '' : shown(medianCurrent, measure),
      compared: pending ? 'Classifying' : medianCompared === null ? '' : shown(medianCompared, measure),
      difference: medianDiff === null ? '' : signed(medianDiff, measure),
    },
    all: {
      current: allCurrent === null ? '' : shown(allCurrent, measure),
      compared: pending ? 'Classifying' : allCompared === null ? '' : shown(allCompared, measure),
      difference: allCurrent !== null && allCompared !== null ? signed(allCompared - allCurrent, measure) : '',
    },
  }
}

/** What the Classification page, its right side, the trace and the values tasks read: the evidence and the study's facts. */
export interface ClassificationState {
  evidence: Evidence
  study: ClassificationStudy
}
