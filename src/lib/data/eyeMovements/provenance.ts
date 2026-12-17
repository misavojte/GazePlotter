import type { CapabilityKey } from '$lib/data/capabilities'
import { andList, plural } from '$lib/data/library/format'
import { firstAtOrAbove } from '$lib/data/sorted'
import { FIXATION_CATEGORY_ID } from '$lib/data/types'
import { readSamples } from '$lib/data/evidence/samples'
import { displayMm, hasOrigins, sourceKey, type GazeSource } from '$lib/data/media/screens'
import { sameNumbers } from '$lib/shared/memo'
import { readRows, rowRanges } from '$lib/data/evidence/store'
import type { Evidence, Recording, SampleRecord } from '$lib/data/evidence/types'
import { derivedRecordings, replaceDerivedRows, type MovementRows } from '$lib/data/evidence/derivedRows'
import type { FixationSpans } from './compare'
import { FIXATION } from './gaze'
import { CLASSIFIERS, classifiable, derivedSetName, methodsOf, recordingRefusal, refusalKey, sameRows, type Refusal } from './methods'
import type { CompareTrial } from './runner'
import type { Classifier } from './setting'
import { medianSorted } from '$lib/metrics/core/numeric'

/** Where one recording's cells read their eye movements, and why the setting's method left it unclassified. */
export interface ClassificationSource {
  /** GazePlotter's rows of the setting, the file's rows, or none at all. */
  from: 'derived' | 'file' | null
  /** The software that made the file's rows the recording holds, or null without any. */
  software: string | null
  /**
   * The capability the setting's method needs and the recording lacks
   * (`gazeSamples`, `visualAngle`); with the files as the setting and no
   * file rows, `eyeMovements`. Null otherwise.
   */
  lacking: CapabilityKey | null
  /** Why the method does not classify the recording although it has what the method needs; null without one. */
  refusal: Refusal | null
}

/**
 * Who classified a study's eye movements, recording by recording, as the
 * cells read them (`readRows`): GazePlotter's method under the setting, or
 * the file's software; and why the method left the others. Mixed
 * provenance is never silent: the library, the methods paragraph and
 * `inspect` read this. Counts come from `sourceCounts`.
 */
export interface ClassificationSources {
  setting: Classifier | null
  /** By recording id. */
  recordings: ClassificationSource[]
  /** The methods paragraph: the setting's, then a sentence per other source and for recordings left out; empty without eye movements. */
  methods: string
}

/**
 * Each recording's source. `sources`: the samples with their
 * geometry (`DataEngine.gazeSources`).
 */
export function classificationSources(evidence: Evidence, sources: readonly GazeSource[], setting: Classifier | null): ClassificationSources {
  const read = readSources(evidence, setting)
  const sampled = new Map(sources.map(source => [source.record.recording, source]))
  const older = setting !== null && setting.version !== CLASSIFIERS[setting.method].version
  const recordings = read.map(({ from, software }, id): ClassificationSource => {
    if (!setting) return { from, software, lacking: from ? null : 'eyeMovements', refusal: null }
    if (from === 'derived') return { from, software, lacking: null, refusal: null }
    const samples = sampled.get(id)
    if (!samples) return { from, software, lacking: 'gazeSamples', refusal: null }
    const { lacking, refusal } = recordingRefusal(setting, samples)
    // Another build's setting: recordings that lost their rows are classified again only on Run again.
    return { from, software, lacking, refusal: refusal ?? (older && !lacking ? { kind: 'older' } : null) }
  })
  const derived = recordings.flatMap((source, id) => (source.from === 'derived' ? [sampled.get(id) ?? null] : []))
  const rates = derived.map(source => source?.record.nominalHz ?? Number.NaN)
  const geometry = geometryText(derived.flatMap(source => (source ? [source] : [])))
  return { setting, recordings, methods: [methodsText(setting, recordings, rates), geometry].filter(Boolean).join(' ') }
}

/**
 * Where the angles of the recordings GazePlotter classified were measured
 * from, for the methods paragraph: the eyes' positions the tracker recorded
 * at every sample, or one eye typed straight in front of the screen's
 * centre, with the screen and distance it assumed, group by group. A
 * recording with several screens is in each one's group, and said to be
 * classified screen by screen.
 */
function geometryText(sources: readonly GazeSource[]): string {
  // Groups of recordings with the same words, in first-seen order, with the tracked eyes' median distance of each.
  const groups = new Map<string, Map<number, number>>()
  let several = 0
  for (const { record, stretches } of sources) {
    if (!stretches) continue
    if (stretches.length > 1) several++
    for (const { geometry } of stretches) {
      const mm = displayMm(geometry.display)
      const screen = `a screen of ${Math.round(mm.width)} by ${Math.round(mm.height)} mm at ${geometry.display.widthPx} by ${geometry.display.heightPx} px, ${geometry.display === record.display ? 'as the tracker recorded it' : 'as typed in GazePlotter'}`
      let text: string
      if (geometry.eye) {
        const c = geometry.display.corners
        // The screen's centre: halfway between its top right and bottom left corners.
        const centre = [0, 1, 2].map(k => (c[3 + k] + c[6 + k]) / 2)
        const distance = Math.hypot(geometry.eye[0] - centre[0], geometry.eye[1] - centre[1], geometry.eye[2] - centre[2])
        text = `${hasOrigins(record) ? '' : 'without recorded eye positions, '}angles assumed the eye ${Math.round(distance)} mm straight in front of the screen's centre, as typed in GazePlotter, on ${screen}; head movement was not followed`
      } else text = `angles were measured from the eye positions the tracker recorded at every sample, on ${screen}`
      const distances = groups.get(text) ?? new Map<number, number>()
      distances.set(record.recording, geometry.eye ? Number.NaN : record.eyeDistanceMm)
      groups.set(text, distances)
    }
  }
  const sentences = [...groups].map(([text, distances]) => `For ${plural(distances.size, 'recording', 'recordings')}, ${text}${trackedDistance([...distances.values()])}.`)
  if (several > 0) sentences.push(`${plural(several, 'recording', 'recordings')} with stimuli on different screens ${several === 1 ? 'was' : 'were'} classified screen by screen, so no fixation spans two.`)
  return sentences.join(' ')
}

/** The tracked eyes' viewing distance of a group, from each recording's median: the median, and the range with more than one; empty without one. */
function trackedDistance(distances: readonly number[]): string {
  const sorted = distances.filter(Number.isFinite).sort((a, b) => a - b)
  if (sorted.length === 0) return ''
  const median = Math.round(medianSorted(sorted))
  if (sorted.length === 1) return `; the eyes were a median ${median} mm from the screen`
  return `; the eyes were a median ${median} mm from the screen (recordings' medians ${Math.round(sorted[0])} to ${Math.round(sorted[sorted.length - 1])} mm)`
}

/**
 * The evidence without the rows GazePlotter classified on a geometry that
 * changed (`before` to `after`, the same records): they are classified
 * again. Null when no geometry changed.
 */
export function withoutStaleRows(evidence: Evidence, before: readonly GazeSource[], after: readonly GazeSource[], setting: Classifier | null): Evidence | null {
  const was = new Map(before.map(source => [source.record.recording, sourceKey(source)]))
  const changed = after.map(source => source.record.recording).filter((r, i) => !sameNumbers(was.get(r) ?? null, sourceKey(after[i])))
  if (changed.length === 0) return null
  const has = derivedRecordings(evidence)
  const drop = new Map(changed.filter(r => has[r]).map(r => [r, null]))
  return drop.size > 0 && setting ? replaceDerivedRows(evidence, drop, new Uint32Array(0), derivedSetName(setting)) : evidence
}

/** The software of file rows whose import record names none (a 1.x workspace, a generic CSV). */
export const UNNAMED_SOFTWARE = 'The file'

/** Per recording id, which rows its cells read (`readRows`) and the software of its file's rows. */
function readSources(evidence: Evidence, setting: Classifier | null): Pick<ClassificationSource, 'from' | 'software'>[] {
  // Per recording, its classification rows and the unit set of its file's rows (-1 for none).
  const { derived, importedSet } = rowRanges(evidence)
  return evidence.recordings.map((_, id) => {
    const held = derived[id * 2] < derived[id * 2 + 1]
    const set = importedSet[id] < 0 ? undefined : evidence.unitSets[importedSet[id]]
    const record = set?.importRecord == null ? undefined : evidence.importRecords[set.importRecord]
    const software = set ? (record?.software || UNNAMED_SOFTWARE) : null
    return { from: setting && held ? 'derived' : software === null ? null : 'file', software }
  })
}

/**
 * Who classified one recording's eye movements, as the exports' Classified
 * by column and the study's word (`classifiedBy`) name it: the method
 * ("GazePlotter I-VT"), the file's software ("Tobii Pro Lab"), or empty for
 * a recording left out.
 */
export function recordingClassifiedBy(source: Pick<ClassificationSource, 'from' | 'software'>, setting: Classifier | null): string {
  if (source.from === 'derived' && setting) return derivedSetName(setting)
  return source.from === 'file' ? (source.software ?? '') : ''
}

/** Per recording id, `recordingClassifiedBy`: what the exports write, without the capability facts. */
export const classifiedByRecording = (evidence: Evidence, setting: Classifier | null): string[] =>
  readSources(evidence, setting).map(source => recordingClassifiedBy(source, setting))

/** What `classificationSources` says, counted: the one place counts come from. */
export interface SourceCounts {
  /** Recordings reading GazePlotter's rows. */
  derived: number
  /** Recordings reading their file's rows, by the software that made them. */
  file: { software: string; recordings: number }[]
  /** Recordings the method did not reach, by the capability they lack. */
  lacking: { key: CapabilityKey; recordings: number }[]
  /** Recordings with what the method needs that it did not classify, by reason. */
  refused: { reason: Refusal; recordings: number }[]
  /** Recordings with no eye movements at all. */
  none: number
}

export function sourceCounts(sources: readonly ClassificationSource[]): SourceCounts {
  const software = new Map<string, number>()
  const missing = new Map<CapabilityKey, number>()
  const refused = new Map<string, { reason: Refusal; recordings: number }>()
  let derived = 0
  let none = 0
  for (const source of sources) {
    if (source.from === 'derived') derived++
    else if (source.from === 'file' && source.software !== null) software.set(source.software, (software.get(source.software) ?? 0) + 1)
    else none++
    if (source.lacking) missing.set(source.lacking, (missing.get(source.lacking) ?? 0) + 1)
    if (source.refusal) {
      const key = refusalKey(source.refusal)
      refused.set(key, { reason: source.refusal, recordings: (refused.get(key)?.recordings ?? 0) + 1 })
    }
  }
  return {
    derived,
    file: [...software].map(([name, n]) => ({ software: name, recordings: n })),
    lacking: [...missing].map(([key, n]) => ({ key, recordings: n })),
    refused: [...refused.values()],
    none,
  }
}

/**
 * Who classified the eye movements the cells read, in the words of the
 * Classification row, the plot pane's "Classified by" and the exports: the
 * method ("GazePlotter I-VT") or the files' software ("Tobii Pro Lab"; "From
 * files" when several programs or an unnamed one made them), "2
 * sources" when recordings read different ones, "None" without any;
 * "Classifying" while the setting's run goes.
 */
export function classifiedBy(sources: ClassificationSources, classifying: boolean): string {
  if (classifying) return 'Classifying'
  const words = new Set(sources.recordings.map(source => recordingClassifiedBy(source, sources.setting)).filter(Boolean))
  if (words.size > 1) return sources.setting ? `${words.size} sources` : 'From files'
  const word = words.values().next().value ?? 'None'
  return word === UNNAMED_SOFTWARE ? 'From files' : word
}

/**
 * The methods paragraph: the setting's method over the recordings it
 * classified; then the recordings keeping their files' eye movements, by
 * why and by software; then those left out.
 */
function methodsText(setting: Classifier | null, recordings: readonly ClassificationSource[], rates: readonly number[]): string {
  const sentences: string[] = []
  if (setting && rates.length > 0) sentences.push(methodsOf(setting, rates))
  const kept = (pick: (s: ClassificationSource) => boolean) => sourceCounts(recordings.filter(s => s.from === 'file' && pick(s))).file
  const named = (software: string) => (software === UNNAMED_SOFTWARE ? "the eye tracker's software" : software)
  const by = (files: SourceCounts['file']) => (files.length === 1 ? named(files[0].software) : andList(files.map(f => `${named(f.software)} (${f.recordings})`)))
  if (!setting) {
    const files = kept(() => true)
    if (files.length > 0) sentences.push(`Eye movements are those classified by ${by(files)}, as exported.`)
  } else {
    const groups = [
      { why: 'had no gaze samples with visual angle', files: kept(s => s.lacking !== null) },
      { why: 'could not be classified with these values', files: kept(s => s.refusal !== null && s.refusal.kind !== 'older') },
      { why: 'had not been classified by GazePlotter', files: kept(s => s.refusal?.kind === 'older') },
    ]
    for (const { why, files } of groups) {
      const n = files.reduce((sum, f) => sum + f.recordings, 0)
      if (n > 0) sentences.push(`${plural(n, 'recording', 'recordings')} ${why}; ${n === 1 ? 'its' : 'their'} eye movements are those classified by ${by(files)}, as exported.`)
    }
  }
  const none = recordings.filter(s => s.from === null).length
  if (none > 0 && sentences.length > 0) sentences.push(`${plural(none, 'recording', 'recordings')} had no fixations and ${none === 1 ? 'was' : 'were'} left out.`)
  return sentences.join(' ')
}


/** Samples counted, and those in which each eye was found (gaze point a number). */
export interface EyesFound {
  samples: number
  left: number
  right: number
}

/** A record's counts over the whole recording and per section (in the recording's section order). */
export interface RecordingEyesFound {
  whole: EyesFound
  sections: EyesFound[]
}

/** Counted once per record: the samples never change after import. */
const counted = new WeakMap<SampleRecord, Promise<RecordingEyesFound>>()

/**
 * In how many of a recording's samples each eye was found, over the whole
 * recording and per section (Pro Lab's "Gaze samples" measure). Reads the
 * two gaze x columns only, once per record and session.
 */
export function eyesFound(record: SampleRecord, recording: Recording): Promise<RecordingEyesFound> {
  const known = counted.get(record)
  if (known) return known
  const made = countEyes(record, recording)
  counted.set(record, made)
  return made
}

async function countEyes(record: SampleRecord, recording: Recording): Promise<RecordingEyesFound> {
  const names = record.eyes === 'both' ? (['lx', 'rx'] as const) : record.eyes === 'left' ? (['lx'] as const) : (['rx'] as const)
  const { timeUs, columns } = await readSamples(record, names)
  const left = record.eyes === 'right' ? null : columns[0]
  const right = record.eyes === 'left' ? null : columns[record.eyes === 'both' ? 1 : 0]
  const range = (from: number, to: number): EyesFound => {
    let l = 0
    let r = 0
    for (let i = from; i < to; i++) {
      if (left && left[i] === left[i]) l++
      if (right && right[i] === right[i]) r++
    }
    return { samples: to - from, left: l, right: r }
  }
  // Times are in order (`readSamples` checks): each section is one run of samples.
  const at = (us: number) => firstAtOrAbove(timeUs, us)
  return {
    whole: range(0, timeUs.length),
    sections: recording.sections.map(section => (recording.clock === 'cell' ? range(0, timeUs.length) : range(at(section.startUs), at(section.endUs)))),
  }
}


/**
 * Per recording, its fixations in the sections of the stimuli `shown`
 * takes (by stimulus row), in the rows its cells read (`readRows`).
 */
export function fixationCounts(evidence: Evidence, shown: (stimulus: number) => boolean): Uint32Array {
  const { startUs, category } = evidence.segments
  const read = readRows(evidence)
  const out = new Uint32Array(evidence.recordings.length)
  evidence.recordings.forEach((recording, r) => {
    const sections = recording.sections.filter(s => shown(s.stimulus))
    if (sections.length === 0) return
    let n = 0
    for (let row = read[r * 2]; row < read[r * 2 + 1]; row++) {
      if (category[row] !== FIXATION_CATEGORY_ID) continue
      const t = startUs[row]
      if (recording.clock === 'cell' || sections.some(s => t >= s.startUs && t < s.endUs)) n++
    }
    out[r] = n
  })
  return out
}


/** The fixation rows in [r0, r1) of the segment table, or null for no rows. */
function fixationSpans(evidence: Evidence, r0: number, r1: number): FixationSpans | null {
  if (r0 >= r1) return null
  const { startUs, endUs, category } = evidence.segments
  const rows: number[] = []
  for (let row = r0; row < r1; row++) if (category[row] === FIXATION_CATEGORY_ID) rows.push(row)
  return { count: rows.length, startUs: Float64Array.from(rows, row => startUs[row]), endUs: Float64Array.from(rows, row => endUs[row]) }
}

/** The fixations among held rows. */
function heldSpans(rows: MovementRows): FixationSpans {
  const at: number[] = []
  for (let i = 0; i < rows.count; i++) if (rows.kind[i] === FIXATION) at.push(i)
  return { count: at.length, startUs: Float64Array.from(at, i => rows.startUs[i]), endUs: Float64Array.from(at, i => rows.endUs[i]) }
}

/**
 * One trial per recording for comparing the study's setting `own` with
 * `compared` (null: the files' own rows). Each side holds only rows its
 * choice made: under a method, a recording that keeps its file's rows has
 * no current side, so a column named "I-VT" never counts Tobii Pro Lab's
 * fixations. The compared side is the rows
 * `held` holds for that setting, else classified from the samples where the
 * method takes the recording. The sample table is counted only where both
 * sides lie on the samples' clock: GazePlotter's rows, or file rows of the
 * very import that brought the samples (a Pro Lab TSV); elsewhere the event
 * measures alone compare, as they do without visual angle.
 */
export function compareTrials(
  evidence: Evidence,
  sources: readonly GazeSource[],
  own: Classifier | null,
  compared: Classifier | null,
  held: { setting: Classifier; rows: ReadonlyMap<number, MovementRows> } | null
): CompareTrial[] {
  const { imported, importedSet, derived } = rowRanges(evidence)
  const read = readRows(evidence)
  const sampled = new Map(sources.map(source => [source.record.recording, source]))
  const useHeld = compared !== null && held !== null && sameRows(held.setting, compared) ? held.rows : null
  return evidence.recordings.map((recording, r): CompareTrial => {
    const source = sampled.get(r) ?? null
    const record = source?.record ?? null
    const onClock = (fromApp: boolean) => fromApp || (record !== null && record.importRecord !== null && evidence.unitSets[importedSet[r]]?.importRecord === record.importRecord)
    const currentFromApp = derived[r * 2] <= derived[r * 2 + 1]
    const current = own !== null && !currentFromApp ? null : fixationSpans(evidence, read[r * 2], read[r * 2 + 1])
    const kept = useHeld?.get(r)
    const classify = compared !== null && !kept && source !== null && classifiable(compared, [source]).length > 0
    const given = compared === null ? fixationSpans(evidence, imported[r * 2], imported[r * 2 + 1]) : kept ? heldSpans(kept) : null
    const comparedOnClock = compared !== null || onClock(false)
    return {
      sections: recording.sections,
      source,
      current,
      given,
      classify,
      // The samples are read through `gazeInputs`, which takes them with visual angle only.
      table: source !== null && source.stretches !== null && current !== null && (classify || given !== null) && onClock(currentFromApp) && comparedOnClock,
    }
  })
}
