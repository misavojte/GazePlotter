/**
 * What every eye-movement classifier reads and writes: one recording's gaze
 * samples per eye, and the intervals it classifies them into. I-VT and I2MC
 * share this layer; their own parameters and results stay in their modules.
 *
 * Everything is typed arrays over samples or intervals: no object per sample.
 */

import { FIXATION_SEED_NAME } from '$lib/data/binary/schema'
import { readSamples, type SampleColumn } from '$lib/data/evidence/samples'
import type { SampleDisplay } from '$lib/data/evidence/types'
import type { GazeSource } from '$lib/data/media/screens'
import { firstAtOrAbove } from '$lib/data/sorted'

/**
 * One eye's columns as the samples layout stores them, at least as long as
 * the time column. A sample is valid for this eye when all five are numbers;
 * the format writes NaN where the tracker did not find the eye.
 */
export interface GazeEye {
  /** Gaze point on the display, px from its top left. */
  x: Float32Array
  y: Float32Array
  /** Gaze origin (the eye), mm, in the frame of the display's corners: the tracker's per sample, or one typed position repeated. */
  ox: Float32Array
  oy: Float32Array
  oz: Float32Array
}

export interface GazeInput {
  /** Sample times, µs, increasing. */
  timeUs: Float64Array
  /** The tracker's nominal rate: windows and the interval edges at breaks use 1e6 / nominalHz. */
  nominalHz: number
  /** Null when the source holds the other eye only. */
  left: GazeEye | null
  right: GazeEye | null
  /** The display plane the 2D points lie on. */
  display: SampleDisplay
}

/** Interval classes, named as Tobii Pro Lab exports them; they index `MOVEMENT_NAMES`. */
export const FIXATION = 0
export const SACCADE = 1
/** Valid gaze not classified as a fixation or saccade (a run too short to classify, a discarded short fixation). */
export const UNCLASSIFIED = 2
/** No valid gaze for the eyes used, or a break in the samples. */
export const EYES_NOT_FOUND = 3

/** The eye-movement type of each class, by name: a Pro Lab project read and a TSV export of it share their types. */
export const MOVEMENT_NAMES = [FIXATION_SEED_NAME, 'Saccade', 'Unclassified', 'EyesNotFound'] as const

/** Consecutive intervals covering the stream from its first sample to its last. */
export interface MovementIntervals {
  count: number
  startUs: Float64Array
  endUs: Float64Array
  /** `FIXATION`, `SACCADE`, `UNCLASSIFIED` or `EYES_NOT_FOUND`. */
  kind: Uint8Array
}

/** The fixations among the intervals, in order, with their positions in px. */
export interface MovementFixations {
  count: number
  startUs: Float64Array
  endUs: Float64Array
  x: Float64Array
  y: Float64Array
}

/** What a classifier gives of one recording: its intervals, and the fixations among them with their positions. */
export interface MovementResult {
  intervals: MovementIntervals
  fixations: MovementFixations
}

/**
 * Samples further apart than this split everything: no window or interval
 * spans them. Pro Lab stores it with the classifier (`BreakEyeMovementGap`,
 * 75 ms); a lost stretch of the recording is not gaze.
 */
export const BREAK_US = 75_000

/** Whether eye `e` was found at sample `i`: all five columns hold numbers. */
export function eyeValid(e: GazeEye, i: number): boolean {
  // NaN fails every comparison with itself.
  return e.x[i] === e.x[i] && e.y[i] === e.y[i] && e.ox[i] === e.ox[i] && e.oy[i] === e.oy[i] && e.oz[i] === e.oz[i]
}

const EYE_COLUMNS = {
  left: ['lx', 'ly', 'lox', 'loy', 'loz'],
  right: ['rx', 'ry', 'rox', 'roy', 'roz'],
} as const satisfies Record<string, readonly SampleColumn[]>

/**
 * The input a classifier reads of one recording: per eye its gaze points and
 * eye positions (never the pupils), read for one use, one input for each
 * stretch on its own geometry (`GazeSource`), views of the same columns. A typed eye position
 * (`Geometry.eye`) is repeated along the samples, as valid wherever the gaze
 * point is. Throws for a source without visual angle: a
 * classifier runs only over recordings with it.
 */
export async function gazeInputs({ record, stretches }: GazeSource): Promise<GazeInput[]> {
  if (!stretches) throw new Error('The gaze samples have no visual angle, so GazePlotter cannot classify them.')
  const sides = record.eyes === 'both' ? (['left', 'right'] as const) : ([record.eyes] as const)
  const typed = stretches.every(s => s.geometry.eye !== null)
  const width = typed ? 2 : 5
  const { timeUs, columns } = await readSamples(record, sides.flatMap(side => EYE_COLUMNS[side].slice(0, width)))
  return stretches.flatMap(({ startUs, endUs, geometry }): GazeInput[] => {
    const from = firstAtOrAbove(timeUs, startUs)
    const to = firstAtOrAbove(timeUs, endUs)
    if (from >= to && stretches.length > 1) return []
    const column = (k: number) => columns[k].subarray(from, to)
    const at = (value: number) => new Float32Array(to - from).fill(value)
    const eye = (k: number): GazeEye => {
      const e = geometry.eye
      const [ox, oy, oz] = e ? [at(e[0]), at(e[1]), at(e[2])] : [column(k + 2), column(k + 3), column(k + 4)]
      return { x: column(k), y: column(k + 1), ox, oy, oz }
    }
    return [
      {
        timeUs: timeUs.subarray(from, to),
        nominalHz: record.nominalHz,
        left: record.eyes === 'right' ? null : eye(0),
        right: record.eyes === 'left' ? null : eye(record.eyes === 'both' ? width : 0),
        display: geometry.display,
      },
    ]
  })
}

/** Arrays end to end, as one of the first one's kind; the array itself when it is alone. */
export function concat<T extends Float64Array | Float32Array | Uint8Array>(parts: readonly T[]): T {
  if (parts.length === 1) return parts[0]
  const out = new (parts[0].constructor as new (n: number) => T)(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}
