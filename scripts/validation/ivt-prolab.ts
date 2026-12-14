// ivt-prolab: GazePlotter's I-VT against Tobii Pro Lab's own I-VT results.
//
//   node scripts/validation/run.mjs ivt-prolab <Pro Lab project folder>
//
// Pro Lab keeps the eye-movement intervals it classified in
// Data/TransformCache, one file per recording and gaze filter, with the
// filter's settings in the file's header. For every recording with such a file
// made with the project's selected gaze filter, this runs GazePlotter's I-VT on
// the raw gaze with that filter and compares: fixations (start, end, position),
// every interval (start, end and class, both ways) and the class of every gaze
// sample. The project is opened read-only and refused while Pro Lab has it
// open. Only counts and differences are printed: no name, key or sample value.
// Exit code 0: full agreement; 1: differences; 2: not checked (the sentence says why).
import { basename, join } from 'node:path'
import { readdir, stat } from 'node:fs/promises'
import { SampleBuffers } from '$lib/data/evidence/samples'
import type { SampleDisplay } from '$lib/data/evidence/types'
import { IvtBuffers, runIvt } from '$lib/data/eyeMovements/ivt/ivt'
import { sameIvtParams } from '$lib/data/eyeMovements/ivt/params'
import type { IvtParams } from '$lib/data/eyeMovements/ivt/types'
import {
  EYES_NOT_FOUND,
  FIXATION,
  SACCADE,
  UNCLASSIFIED,
} from '$lib/data/eyeMovements/gaze'
import { readDatabase } from '$lib/data/ingest/formats/tobiiProject/database'
import { ivtParamsOfFilter } from '$lib/data/ingest/formats/tobiiProject/filter'
import { CHECKED_VERSIONS } from '$lib/data/ingest/formats/tobiiProject/project'
import {
  readRecordingBrief,
  type TobiiRecordingBrief,
} from '$lib/data/ingest/formats/tobiiProject/recording'
import {
  EYETRACKER,
  RECORDER,
  SensorStream,
  readGaze,
  readRecorderEvents,
  type StreamLayout,
} from '$lib/data/ingest/formats/tobiiProject/streams'
import {
  PROLAB_DATABASE,
  argumentsOf,
  checkProlabProject,
  fileSource,
  heading,
  line,
  prolabVersion,
  readWhole,
  share,
  spread,
  stop,
} from './lib'

const USAGE =
  'Usage: node scripts/validation/run.mjs ivt-prolab <Pro Lab project folder>'
const CACHE = 'Data/TransformCache'
const RECORDINGS = 'Data/Recordings'
const LAYOUTS = CHECKED_VERSIONS.map(v => v.software).join(', ')

// ── Pro Lab's cache: a BSON header naming the transform chain, then interval records ──

type Bson = { [key: string]: unknown }
class LayoutError extends Error {}

/** A BSON document at `at`, the value types Pro Lab's headers use; anything else is a layout this check does not know. */
function bson(b: Uint8Array, at: number): Bson {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const text = new TextDecoder()
  const doc = (o: number): Bson => {
    const end = o + view.getInt32(o, true)
    if (end > b.length || end <= o) throw new LayoutError('header length')
    o += 4
    const out: Bson = {}
    while (o < end - 1) {
      const type = b[o++]
      const zero = b.indexOf(0, o)
      if (zero < 0) throw new LayoutError('header key')
      const key = text.decode(b.subarray(o, zero))
      o = zero + 1
      let value: unknown
      if (type === 0x01) [value, o] = [view.getFloat64(o, true), o + 8]
      else if (type === 0x02) {
        const n = view.getInt32(o, true)
        ;[value, o] = [text.decode(b.subarray(o + 4, o + 3 + n)), o + 4 + n]
      } else if (type === 0x03 || type === 0x04)
        [value, o] = [doc(o), o + view.getInt32(o, true)]
      else if (type === 0x05) {
        const n = view.getInt32(o, true)
        ;[value, o] = [b.slice(o + 5, o + 5 + n), o + 5 + n]
      } else if (type === 0x08) [value, o] = [b[o] === 1, o + 1]
      else if (type === 0x09 || type === 0x12)
        [value, o] = [Number(view.getBigInt64(o, true)), o + 8]
      else if (type === 0x10) [value, o] = [view.getInt32(o, true), o + 4]
      else if (type === 0x0a) value = null
      else throw new LayoutError(`header value type ${type}`)
      out[key] = value
    }
    return out
  }
  return doc(at)
}

/** Every transform of a chain by id, with its parameters. */
function transforms(
  x: unknown,
  acc = new Map<string, Bson>()
): Map<string, Bson> {
  if (x && typeof x === 'object' && !(x instanceof Uint8Array)) {
    const o = x as Bson
    if (typeof o.TransformId === 'string' && !acc.has(o.TransformId))
      acc.set(o.TransformId, (o.TransformationParameters ?? {}) as Bson)
    for (const v of Object.values(o)) transforms(v, acc)
  }
  return acc
}

/** The first recording the chain reads, as its 16 GUID bytes. */
function recordingOf(x: unknown): Uint8Array | null {
  if (!x || typeof x !== 'object' || x instanceof Uint8Array) return null
  const o = x as Bson
  const id = (o.RecordingIdentity as Bson | undefined)?.Id
  if (id instanceof Uint8Array && id.length === 16) return id
  for (const v of Object.values(o)) {
    const found = recordingOf(v)
    if (found) return found
  }
  return null
}

/** Steps of the I-VT chain this check reads; a chain with any other is a filter it cannot compare. */
const KNOWN_STEPS = new Set([
  'Tobii.GazeFilters.ReclassifyTooShortFixations',
  'Tobii.GazeFilters.MergeFixationsFilter',
  'Tobii.GazeFilters.BasicIVTClassifier',
  'Tobii.GazeFilters.GazeVelocityCalculator',
  'Tobii.GazeFilters.LowPassMovingMedianTransformId',
  'Tobii.GazeFilters.TwoEyesToOneConverter',
  'Tobii.GazeFilters.RemoteTrackerGazeDataToRecordedTwoEyedGazeDataConverter',
  'Tobii.Studio.RemoteTrackerGazeDataSource',
])
/** `TwoEyesToOneConverter` values seen: 2 is Average. */
const EYES: Record<number, IvtParams['eye']> = { 2: 'average' }

const us = (v: unknown): number => Number((v as Bson | undefined)?.Microseconds)

/** The I-VT parameters a cache was made with, or why they cannot be read. */
function cacheParams(
  steps: Map<string, Bson>
): { params: IvtParams; nominalUs: number } | string {
  const pro = [...steps.keys()].filter(id => id.startsWith('Tobii.'))
  if (pro.some(id => !KNOWN_STEPS.has(id)))
    return 'a filter step this check does not read'
  const ivt = steps.get('Tobii.GazeFilters.BasicIVTClassifier')
  const velocity = steps.get('Tobii.GazeFilters.GazeVelocityCalculator')
  const eyes = steps.get('Tobii.GazeFilters.TwoEyesToOneConverter')
  const median = steps.get('Tobii.GazeFilters.LowPassMovingMedianTransformId')
  const merge = steps.get('Tobii.GazeFilters.MergeFixationsFilter')
  const short = steps.get('Tobii.GazeFilters.ReclassifyTooShortFixations')
  if (!ivt || !velocity || !eyes) return 'no I-VT classifier'
  const eye = EYES[Number(eyes.Value)]
  if (!eye) return 'an eye selection this check does not read'
  if (median && median.AllowSmallerWindowNearEndpoints !== true)
    return 'a noise window kept full near the ends'
  return {
    nominalUs: Number(ivt.NominalSampleGap),
    params: {
      eye,
      gapFillMaxUs: null,
      noise: median
        ? { kind: 'median', samples: Number(median.NumberOfPoints) }
        : null,
      windowUs: us(velocity.WindowLength),
      thresholdDegPerS: Number(ivt.FixationVelocityThreshold),
      merge: merge
        ? {
            maxTimeUs: us(merge.MaxGapSize),
            maxAngleDeg: Number(merge.MaxAngleBetweenFixations),
          }
        : null,
      minFixationUs: short ? us(short.Value) : null,
    },
  }
}

/** Record types after the header, by their payload size: 1 fixation, 2 saccade, 4 unclassified, 0 eyes not found. */
const PAYLOAD: Record<number, number> = { 0: 0, 1: 26, 2: 16, 4: 8 }
const KIND: Record<number, number> = {
  0: EYES_NOT_FOUND,
  1: FIXATION,
  2: SACCADE,
  4: UNCLASSIFIED,
}

interface CacheRecords {
  count: number
  startUs: Float64Array
  endUs: Float64Array
  kind: Uint8Array
  /** Fixation position as a share of the display, NaN for other kinds. */
  x: Float32Array
  y: Float32Array
}

/** The interval records after the header, strictly: any unknown byte is a layout this check does not know. */
function cacheRecords(b: Uint8Array, headerEnd: number): CacheRecords {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let p = headerEnd + 6 + 16
  if (p >= b.length) throw new LayoutError('preamble')
  p += 1 + b[p] + 16
  const starts: number[] = []
  const ends: number[] = []
  const kinds: number[] = []
  const xs: number[] = []
  const ys: number[] = []
  const END = [0x24, 0x45, 0x4e, 0x44] // "$END"
  for (;;) {
    if (p + 4 > b.length) throw new LayoutError('no end marker')
    if (END.every((c, i) => b[p + i] === c)) break
    const type = b[p]
    const size = PAYLOAD[type]
    if (size === undefined || p + 17 + size > b.length)
      throw new LayoutError(`record type ${type}`)
    starts.push(Number(view.getBigInt64(p + 1, true)))
    ends.push(Number(view.getBigInt64(p + 9, true)))
    kinds.push(KIND[type])
    xs.push(type === 1 ? view.getFloat32(p + 17, true) : Number.NaN)
    ys.push(type === 1 ? view.getFloat32(p + 21, true) : Number.NaN)
    p += 17 + size
  }
  for (let i = 0; i < starts.length; i++)
    if (!(ends[i] > starts[i]) || (i > 0 && starts[i] < ends[i - 1]))
      throw new LayoutError('record times')
  return {
    count: starts.length,
    startUs: Float64Array.from(starts),
    endUs: Float64Array.from(ends),
    kind: Uint8Array.from(kinds),
    x: Float32Array.from(xs),
    y: Float32Array.from(ys),
  }
}

/** A recording folder's name: its GUID bytes, base64url without padding. */
const folderOf = (id: Uint8Array): string =>
  Buffer.from(id).toString('base64url')

// ── Run ──

const { paths } = await argumentsOf(USAGE, 1)
const root = paths[0]
heading('I-VT: GazePlotter against Tobii Pro Lab')

const info = await checkProlabProject(root)
const exists = (p: string) =>
  stat(join(root, p)).then(
    s => s.isFile(),
    () => false
  )
const db = await readDatabase(await fileSource(join(root, PROLAB_DATABASE)))
const filter = ivtParamsOfFilter(db.filter)
if (filter.note)
  stop(
    `the project's selected gaze filter is not one GazePlotter's I-VT runs as it is (${filter.note})`
  )
const params = filter.params

line('Pro Lab', prolabVersion(info))

// Caches: every file whose header is Pro Lab's I-VT chain over one recording.
const listed = new Map(db.recordings.map(r => [r.briefKey, r]))
const skipped = {
  otherFilter: 0,
  unreadFilter: 0,
  noRecording: 0,
  duplicate: 0,
  otherCache: 0,
}
let unknownLayout = 0
const chosen = new Map<
  string,
  { file: string; records: CacheRecords; nominalUs: number }
>()
const cacheDirs = await readdir(join(root, CACHE), {
  withFileTypes: true,
}).catch(() => [])
for (const dir of cacheDirs
  .filter(d => d.isDirectory())
  .map(d => d.name)
  .sort()) {
  for (const file of (await readdir(join(root, CACHE, dir)))
    .filter(f => f.endsWith('.data'))
    .sort()) {
    const path = join(root, CACHE, dir, file)
    const bytes = await readWhole(path)
    let header: Bson
    try {
      if (bytes.length < 13) throw new LayoutError('short file')
      header = bson(bytes, 8)
    } catch (error) {
      if (!(error instanceof LayoutError)) throw error
      unknownLayout++
      continue
    }
    const steps = transforms(header)
    if (
      header.TransformId !== 'EyeMovementExperimentToTimelineTransformId' ||
      !steps.has('Tobii.GazeFilters.BasicIVTClassifier')
    ) {
      skipped.otherCache++
      continue
    }
    const made = cacheParams(steps)
    if (typeof made === 'string') {
      skipped.unreadFilter++
      continue
    }
    if (!sameIvtParams(made.params, params)) {
      skipped.otherFilter++
      continue
    }
    const id = recordingOf(header)
    const folder = id ? folderOf(id) : null
    if (!folder || !(await exists(`${RECORDINGS}/${folder}.rec`))) {
      skipped.noRecording++
      continue
    }
    let records: CacheRecords
    try {
      records = cacheRecords(
        bytes,
        8 + new DataView(bytes.buffer, bytes.byteOffset).getInt32(4, true)
      )
    } catch (error) {
      if (!(error instanceof LayoutError)) throw error
      unknownLayout++
      continue
    }
    if (chosen.has(folder)) skipped.duplicate++
    else chosen.set(folder, { file: path, records, nominalUs: made.nominalUs })
  }
}
if (unknownLayout > 0)
  stop(
    `this Pro Lab version is not known: ${unknownLayout} of its I-VT cache files do not read as the layout of Pro Lab ${LAYOUTS}. No agreement figures are given.`
  )
if (chosen.size === 0)
  stop(
    `no recording has a Pro Lab I-VT cache made with the selected gaze filter (caches made with another filter ${skipped.otherFilter}, with a step this check does not read ${skipped.unreadFilter}, of recordings not in the folder ${skipped.noRecording}). Open the recordings in Pro Lab once so it classifies them, close Pro Lab, and run the check again.`
  )

const totals = {
  recordings: 0,
  notListed: 0,
  theirFixations: 0,
  ourFixations: 0,
  matched: 0,
  exact: 0,
  theirIntervals: 0,
  theirsInOurs: 0,
  ourIntervals: 0,
  oursInTheirs: 0,
  samples: 0,
  samplesAgree: 0,
  samplesBefore: 0,
}
const positionPx: number[] = []
const hz = new Set<number>()
const samples = new SampleBuffers()
const buffers = new IvtBuffers()

for (const [folder, cache] of chosen) {
  const brief: TobiiRecordingBrief = readRecordingBrief(
    new TextDecoder().decode(
      await readWhole(join(root, RECORDINGS, `${folder}.rec`))
    )
  )
  const row = listed.get(brief.key)
  if (!row || row.broken || brief.faulted) {
    totals.notListed++
    continue
  }
  const stream = async (name: string, layout: StreamLayout) => {
    const sensor =
      brief.sensors.find(s => s.logicalName === name) ??
      stop(`a recording has no ${name} sensor.`)
    return SensorStream.open(
      layout,
      await fileSource(join(root, RECORDINGS, sensor.dataPath)),
      await fileSource(join(root, RECORDINGS, sensor.indexPath))
    )
  }
  const started =
    (await readRecorderEvents(await stream(RECORDER.name, RECORDER))).find(
      e => e.event === 'started'
    ) ?? stop('a recording never says it started.')
  const gaze = await stream(EYETRACKER.name, EYETRACKER)
  const n = gaze.count
  samples.begin(n, 'both', true, true)
  await readGaze(gaze, samples, brief.widthPx, brief.heightPx)
  // Pro Lab's cache times are from the recording's start.
  const timeUs = new Float64Array(n)
  for (let i = 0; i < n; i++) timeUs[i] = samples.timeUs[i] - started.timeUs
  const { upperLeft: tl, upperRight: tr, lowerLeft: bl } = brief.displayArea
  const display: SampleDisplay = {
    corners: [tl.x, tl.y, tl.z, tr.x, tr.y, tr.z, bl.x, bl.y, bl.z],
    widthPx: brief.widthPx,
    heightPx: brief.heightPx,
  }
  const eye = (
    x: Float32Array,
    y: Float32Array,
    ox: Float32Array,
    oy: Float32Array,
    oz: Float32Array
  ) => ({
    x: x.subarray(0, n),
    y: y.subarray(0, n),
    ox: ox.subarray(0, n),
    oy: oy.subarray(0, n),
    oz: oz.subarray(0, n),
  })
  const { lx, ly, lox, loy, loz, rx, ry, rox, roy, roz } = samples
  hz.add(brief.tracker.frequencyHz)
  const result = runIvt(
    {
      timeUs,
      nominalHz: brief.tracker.frequencyHz,
      left: eye(lx, ly, lox, loy, loz),
      right: eye(rx, ry, rox, roy, roz),
      display,
    },
    params,
    buffers
  )
  const theirs = cache.records
  const F = result.fixations
  totals.recordings++

  // Fixations: each of Pro Lab's found among ours with start and end within one sample gap.
  let j = 0
  for (let r = 0; r < theirs.count; r++) {
    if (theirs.kind[r] !== FIXATION) continue
    totals.theirFixations++
    const s = theirs.startUs[r]
    const e = theirs.endUs[r]
    while (j < F.count && F.endUs[j] < s - cache.nominalUs) j++
    for (let k = j; k < F.count && F.startUs[k] < e; k++) {
      const ds = Math.abs(F.startUs[k] - s)
      const de = Math.abs(F.endUs[k] - e)
      if (ds < cache.nominalUs && de < cache.nominalUs) {
        totals.matched++
        if (ds === 0 && de === 0) totals.exact++
        positionPx.push(
          Math.hypot(
            F.x[k] - theirs.x[r] * brief.widthPx,
            F.y[k] - theirs.y[r] * brief.heightPx
          )
        )
        break
      }
    }
  }
  totals.ourFixations += F.count

  // Intervals: Pro Lab keeps the recording from its start on, so ours ending before it are left out and the one across it starts there.
  const I = result.intervals
  let first = 0
  while (first < I.count && I.endUs[first] <= 0) first++
  const key = (s: number, e: number, k: number) => `${s}|${e}|${k}`
  const ours = new Set<string>()
  for (let q = first; q < I.count; q++)
    ours.add(
      key(
        q === first ? Math.max(0, I.startUs[q]) : I.startUs[q],
        I.endUs[q],
        I.kind[q]
      )
    )
  const theirSet = new Set<string>()
  for (let r = 0; r < theirs.count; r++)
    theirSet.add(key(theirs.startUs[r], theirs.endUs[r], theirs.kind[r]))
  for (const k of theirSet) {
    totals.theirIntervals++
    if (ours.has(k)) totals.theirsInOurs++
  }
  for (const k of ours) {
    totals.ourIntervals++
    if (theirSet.has(k)) totals.oursInTheirs++
  }

  // Samples: the class each gives every gaze sample from the recording's start.
  let ri = 0
  let ii = first
  for (let k = 0; k < n; k++) {
    const t = timeUs[k]
    if (t < 0) {
      totals.samplesBefore++
      continue
    }
    while (ri < theirs.count - 1 && theirs.endUs[ri] <= t) ri++
    while (ii < I.count - 1 && I.endUs[ii] <= t) ii++
    totals.samples++
    if (
      t >= theirs.startUs[ri] &&
      t < theirs.endUs[ri] &&
      theirs.kind[ri] === I.kind[ii]
    )
      totals.samplesAgree++
  }
}

line('Recordings compared', `${totals.recordings} at ${[...hz].join(', ')} Hz`)
const notes = [
  totals.notListed &&
    `${totals.notListed} not in the project's database or marked broken`,
  skipped.otherFilter &&
    `${skipped.otherFilter} caches made with another gaze filter`,
  skipped.unreadFilter &&
    `${skipped.unreadFilter} caches with a filter step this check does not read`,
  skipped.noRecording &&
    `${skipped.noRecording} caches of recordings not in the folder`,
  skipped.duplicate && `${skipped.duplicate} second caches of a recording`,
].filter(Boolean)
if (notes.length > 0) line('Left out', notes.join('; '))
line(
  'Gaze filter',
  `I-VT, threshold ${params.thresholdDegPerS} deg/s, window ${params.windowUs / 1000} ms, ${params.noise ? `moving ${params.noise.kind} over ${params.noise.samples} samples` : 'no noise reduction'}, ${params.merge ? `merge ${params.merge.maxTimeUs / 1000} ms and ${params.merge.maxAngleDeg} deg` : 'no merge'}, ${params.minFixationUs === null ? 'no minimum' : `minimum ${params.minFixationUs / 1000} ms`}, eye ${params.eye}`
)
line(
  "Pro Lab's fixations found by GazePlotter (start and end within one sample)",
  share(totals.matched, totals.theirFixations)
)
line(
  'of these, start and end to the microsecond',
  share(totals.exact, totals.matched)
)
line(
  "GazePlotter's fixations",
  `${totals.ourFixations.toLocaleString('en-US')} (Pro Lab ${totals.theirFixations.toLocaleString('en-US')})`
)
line('Fixation position difference, px', spread(positionPx))
line(
  "Pro Lab's intervals in GazePlotter's (start, end and class)",
  share(totals.theirsInOurs, totals.theirIntervals)
)
line(
  "GazePlotter's intervals in Pro Lab's",
  share(totals.oursInTheirs, totals.ourIntervals)
)
line(
  'Gaze samples given the same class',
  share(totals.samplesAgree, totals.samples)
)
line(
  'Gaze samples before the recording start, not compared',
  totals.samplesBefore
)
const agree =
  totals.matched === totals.theirFixations &&
  totals.ourFixations === totals.theirFixations &&
  totals.theirsInOurs === totals.theirIntervals &&
  totals.oursInTheirs === totals.ourIntervals &&
  totals.samplesAgree === totals.samples
process.stdout.write(
  agree ? 'Result: full agreement.\n' : 'Result: differences found.\n'
)
process.exit(agree ? 0 : 1)
