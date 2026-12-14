// Shared parts of the I2MC validation scripts: each recording's gaze as the
// classifiers read it, slower rates made from it, the I2MC reference behind a
// pipe, and sample agreement. Nothing here prints or writes a sample.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { COUNT_FIELDS, kappaOf, sectionCounts, type FixationSpans } from '$lib/data/eyeMovements/compare'
import { BREAK_US, eyeValid, gazeInput, type GazeEye, type GazeInput } from '$lib/data/eyeMovements/gaze'
import { hasGeometry } from '$lib/data/evidence/samples'
import type { I2mcParams } from '$lib/data/eyeMovements/i2mc/types'
import { stop } from './lib'

/** `--python <path>` taken out of the arguments: the interpreter that has the reference installed, or null. */
export function pythonArgument(): string | null {
  const at = process.argv.indexOf('--python')
  if (at < 0) return null
  const path = process.argv[at + 1]
  if (!path) stop('--python needs the path of a Python that has I2MC 2.2.8 installed.')
  process.argv.splice(at, 2)
  return path
}

/** Every recording's gaze with visual angle, one at a time, in recording order. */
export async function* recordingInputs(engine: DataEngine): AsyncGenerator<GazeInput> {
  const evidence = engine.evidence
  if (!evidence) stop('the study holds no recordings.')
  for (const record of evidence.samples) if (hasGeometry(record)) yield await gazeInput(record)
}

/** The number of recordings with gaze samples and visual angle. */
export function recordingCount(engine: DataEngine): number {
  return (engine.evidence?.samples ?? []).filter(record => hasGeometry(record)).length
}

/** Per sample, 1 where neither eye was found. */
export function lostOf(input: GazeInput): Uint8Array {
  const { timeUs, left, right } = input
  return Uint8Array.from(timeUs, (_, i) => ((left && eyeValid(left, i)) || (right && eyeValid(right, i)) ? 0 : 1))
}

// ── Slower rates from the native samples ──

const pick = (eye: GazeEye | null, at: Uint32Array): GazeEye | null =>
  eye && {
    x: Float32Array.from(at, i => eye.x[i]),
    y: Float32Array.from(at, i => eye.y[i]),
    ox: Float32Array.from(at, i => eye.ox[i]),
    oy: Float32Array.from(at, i => eye.oy[i]),
    oz: Float32Array.from(at, i => eye.oz[i]),
  }

/** Every `factor`-th sample from the first, at the native rate over `factor`. */
export function everyNth(input: GazeInput, factor: number): GazeInput {
  const at = Uint32Array.from({ length: Math.ceil(input.timeUs.length / factor) }, (_, k) => k * factor)
  return {
    timeUs: Float64Array.from(at, i => input.timeUs[i]),
    nominalHz: input.nominalHz / factor,
    left: pick(input.left, at),
    right: pick(input.right, at),
    display: input.display,
  }
}

/**
 * The samples linearly interpolated onto a `hz` grid from the first sample:
 * a grid point takes the two native samples around it; it is lost for an
 * eye when either of them is, and for both eyes when they are further apart
 * than 1.5 native intervals (lost samples, a break).
 */
export function regrid(input: GazeInput, hz: number): GazeInput {
  const { timeUs } = input
  const n = timeUs.length
  const step = 1e6 / hz
  const native = 1e6 / input.nominalHz
  const count = Math.floor((timeUs[n - 1] - timeUs[0]) / step) + 1
  const grid = Float64Array.from({ length: count }, (_, k) => timeUs[0] + Math.round(k * step))
  const lower = new Uint32Array(count)
  const weight = new Float64Array(count)
  let i = 0
  grid.forEach((t, k) => {
    while (i + 1 < n && timeUs[i + 1] <= t) i++
    lower[k] = i
    weight[k] = i + 1 < n && timeUs[i + 1] - timeUs[i] <= 1.5 * native ? (t - timeUs[i]) / (timeUs[i + 1] - timeUs[i]) : timeUs[i] === t ? 0 : Number.NaN
  })
  const eye = (e: GazeEye | null): GazeEye | null => {
    if (!e) return null
    const column = (v: Float32Array) =>
      Float32Array.from(grid, (_, k) => {
        const a = lower[k]
        const w = weight[k]
        if (w !== w) return Number.NaN
        if (w === 0) return eyeValid(e, a) ? v[a] : Number.NaN
        return eyeValid(e, a) && eyeValid(e, a + 1) ? v[a] + w * (v[a + 1] - v[a]) : Number.NaN
      })
    return { x: column(e.x), y: column(e.y), ox: column(e.ox), oy: column(e.oy), oz: column(e.oz) }
  }
  return { timeUs: grid, nominalHz: hz, left: eye(input.left), right: eye(input.right), display: input.display }
}

// ── Sample agreement ──

/** Fixations as spans of time. */
export const spansOf = (f: { count: number; startUs: Float64Array; endUs: Float64Array }): FixationSpans => ({
  count: f.count,
  startUs: f.startUs.subarray(0, f.count),
  endUs: f.endUs.subarray(0, f.count),
})

/**
 * The sample table of two classifications over every sample of `on` (a
 * recording's native samples): `COUNT_FIELDS` sums as `sectionCounts` gives
 * them, the recording one section.
 */
export function sampleTable(on: GazeInput, a: FixationSpans, b: FixationSpans): Float64Array {
  const { timeUs } = on
  const whole = [{ stimulus: 0, startUs: timeUs[0] - 1, endUs: timeUs[timeUs.length - 1] + 1 }]
  return sectionCounts(whole, a, b, { timeUs, lost: lostOf(on) })
}

/** Share of samples given the same class, and kappa, of a table. */
export function agreementOf(table: Float64Array): { same: number; samples: number; kappa: number | null } {
  const samples = table[5] + table[6] + table[7] + table[8]
  return { same: table[5] + table[8], samples, kappa: kappaOf(table) }
}

/** Adds `table` into `into`. */
export function addTable(into: Float64Array, table: Float64Array): void {
  for (let k = 0; k < COUNT_FIELDS; k++) into[k] += table[k]
}

export const newTable = (): Float64Array => new Float64Array(COUNT_FIELDS)

/** The median of numbers, NaN when there are none. */
export function median(values: readonly number[]): number {
  const v = Float64Array.from(values).sort()
  if (v.length === 0) return Number.NaN
  const mid = v.length >> 1
  return v.length % 2 === 1 ? v[mid] : (v[mid - 1] + v[mid]) / 2
}

// ── The reference behind a pipe ──

interface ReferenceAnswer {
  start?: number[]
  end?: number[]
  x?: number[]
  y?: number[]
  cutoff?: number
  error?: string
}

/** The reference's fixations of one recording: first and last sample indices, positions in px. */
export interface ReferenceFixations {
  count: number
  first: Uint32Array
  last: Uint32Array
  x: Float64Array
  y: Float64Array
}

/**
 * The display's size in mm and the mean distance of the eyes from its plane,
 * the geometry the reference takes as numbers (it assumes one viewing
 * distance; GazePlotter measures each fixation's).
 */
function geometry(input: GazeInput): { widthMm: number; heightMm: number; distanceMm: number } {
  const c = input.display.corners
  const u = [c[3] - c[0], c[4] - c[1], c[5] - c[2]]
  const v = [c[6] - c[0], c[7] - c[1], c[8] - c[2]]
  const widthMm = Math.hypot(u[0], u[1], u[2])
  const heightMm = Math.hypot(v[0], v[1], v[2])
  const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const length = Math.hypot(normal[0], normal[1], normal[2])
  let sum = 0
  let k = 0
  for (const eye of [input.left, input.right]) {
    if (!eye) continue
    for (let i = 0; i < input.timeUs.length; i++) {
      if (!eyeValid(eye, i)) continue
      sum += Math.abs((eye.ox[i] - c[0]) * normal[0] + (eye.oy[i] - c[1]) * normal[1] + (eye.oz[i] - c[2]) * normal[2]) / length
      k++
    }
  }
  return { widthMm, heightMm, distanceMm: k > 0 ? sum / k : Number.NaN }
}

/**
 * The reference's options for GazePlotter's parameters on this recording.
 * Its merge distance is in px at one viewing distance: GazePlotter's angle
 * at the recording's mean eye distance.
 */
export function referenceOptions(input: GazeInput, params: I2mcParams): Record<string, unknown> {
  // The reference has no switch for these steps: values without them cannot be compared.
  if (params.edgeMad === null) stop('the reference always moves fixation edges (its onoffsetThresh), so edges=off cannot be compared.')
  const { widthPx, heightPx } = input.display
  const { widthMm, heightMm, distanceMm } = geometry(input)
  const mmPerPx = widthMm / widthPx
  const fill = params.interpolation
  return {
    xres: widthPx,
    yres: heightPx,
    missingx: -widthPx,
    missingy: -heightPx,
    freq: input.nominalHz,
    scrSz: [widthMm / 10, heightMm / 10],
    disttoscreen: distanceMm / 10,
    windowtimeInterp: fill ? fill.maxGapUs / 1e6 : 0,
    edgeSampInterp: fill ? fill.edgeSamples : 2,
    maxdisp: fill ? fill.maxDisplacement * widthPx : 0,
    windowtime: params.windowUs / 1e6,
    steptime: params.stepUs / 1e6,
    downsamples: params.downsample,
    downsampFilter: params.chebyshevOrder !== null,
    chebyOrder: params.chebyshevOrder ?? 8,
    cutoffstd: params.cutoffSd,
    onoffsetThresh: params.edgeMad,
    maxMergeDist: params.merge ? (distanceMm * Math.tan((params.merge.maxAngleDeg * Math.PI) / 180)) / mmPerPx : 0,
    maxMergeTime: params.merge ? params.merge.maxTimeUs / 1000 : 0,
    minFixDur: params.minFixationUs === null ? 0 : params.minFixationUs / 1000,
  }
}

/** The reference running in `python`, one recording at a time over its stdin. */
export class Reference {
  private readonly child: ChildProcessWithoutNullStreams
  private buffered = ''
  private waiting: ((line: string) => void) | null = null

  constructor(python: string) {
    // run.mjs runs the bundle from node_modules/.cache/gazeplotter-validation; the bridge stays in the repository.
    const bridge = fileURLToPath(new URL('../../../scripts/validation/i2mc_reference.py', pathToFileURL(process.argv[1])))
    this.child = spawn(python, ['-I', bridge], { stdio: ['pipe', 'pipe', 'pipe'] })
    this.child.stderr.on('data', (chunk: Buffer) => process.stderr.write(chunk))
    this.child.stdout.on('data', (chunk: Buffer) => {
      this.buffered += chunk.toString('utf8')
      const at = this.buffered.indexOf('\n')
      if (at >= 0 && this.waiting) {
        const line = this.buffered.slice(0, at)
        this.buffered = this.buffered.slice(at + 1)
        const done = this.waiting
        this.waiting = null
        done(line)
      }
    })
    this.child.on('error', () => stop(`${python} could not be started; give a Python with I2MC 2.2.8 installed.`))
  }

  /** The reference's fixations of one recording, or why it gave none. */
  async classify(input: GazeInput, options: Record<string, unknown>): Promise<ReferenceFixations | string> {
    const n = input.timeUs.length
    const t0 = input.timeUs[0]
    const values = new Float64Array(5 * n)
    const nan = (e: GazeEye | null, column: 'x' | 'y', i: number) => (e && eyeValid(e, i) ? e[column][i] : Number.NaN)
    for (let i = 0; i < n; i++) {
      values[i] = (input.timeUs[i] - t0) / 1000
      values[n + i] = nan(input.left, 'x', i)
      values[2 * n + i] = nan(input.left, 'y', i)
      values[3 * n + i] = nan(input.right, 'x', i)
      values[4 * n + i] = nan(input.right, 'y', i)
    }
    const answer = new Promise<string>(resolve => {
      this.waiting = resolve
    })
    this.child.stdin.write(`${JSON.stringify({ n, options })}\n`)
    this.child.stdin.write(Buffer.from(values.buffer))
    const parsed = JSON.parse(await answer) as ReferenceAnswer
    if (parsed.error !== undefined || !parsed.start || !parsed.end || !parsed.x || !parsed.y) return parsed.error ?? 'no answer'
    return {
      count: parsed.start.length,
      first: Uint32Array.from(parsed.start),
      last: Uint32Array.from(parsed.end),
      x: Float64Array.from(parsed.x),
      y: Float64Array.from(parsed.y),
    }
  }

  close(): void {
    this.child.stdin.end()
  }
}

/**
 * Sample indices as GazePlotter times its interval edges: halfway between
 * two samples, rounded down, or half a nominal interval out at either end
 * and at a break.
 */
export function indexSpans(input: GazeInput, first: Uint32Array, last: Uint32Array, count: number): FixationSpans {
  const { timeUs } = input
  const n = timeUs.length
  const half = Math.floor(1e6 / input.nominalHz / 2)
  const broken = (i: number) => i + 1 < n && timeUs[i + 1] - timeUs[i] > BREAK_US
  const start = (i: number) => (i === 0 || broken(i - 1) ? timeUs[i] - half : Math.floor((timeUs[i - 1] + timeUs[i]) / 2))
  const end = (i: number) => (i === n - 1 || broken(i) ? timeUs[i] + half : Math.floor((timeUs[i] + timeUs[i + 1]) / 2))
  return { count, startUs: Float64Array.from(first.subarray(0, count), start), endUs: Float64Array.from(last.subarray(0, count), end) }
}

/** The sample at or after `us`. */
export function sampleAt(timeUs: Float64Array, us: number): number {
  let lo = 0
  let hi = timeUs.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (timeUs[mid] < us) lo = mid + 1
    else hi = mid
  }
  return lo
}
