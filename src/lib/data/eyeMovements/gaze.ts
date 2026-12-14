/**
 * What every eye-movement classifier reads and writes: one recording's gaze
 * samples per eye, and the intervals it classifies them into. I-VT and I2MC
 * share this layer; their own parameters and results stay in their modules.
 *
 * Everything is typed arrays over samples or intervals: no object per sample.
 */

import { FIXATION_SEED_NAME } from '$lib/data/binary/schema'
import { hasGeometry, readSamples, type SampleColumn } from '$lib/data/evidence/samples'
import type { SampleDisplay, SampleRecord } from '$lib/data/evidence/types'

/**
 * One eye's columns as the samples layout stores them, at least as long as
 * the time column. A sample is valid for this eye when all five are numbers;
 * the format writes NaN where the tracker did not find the eye.
 */
export interface GazeEye {
  /** Gaze point on the display, px from its top left. */
  x: Float32Array
  y: Float32Array
  /** Gaze origin (the eye), mm, in the frame of the display's corners. */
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
 * eye positions (never the pupils), read for one use. Throws for a record
 * without visual angle (`hasGeometry`): a classifier runs only over
 * recordings with it.
 */
export async function gazeInput(record: SampleRecord): Promise<GazeInput> {
  const display = record.display
  if (!display || !hasGeometry(record)) throw new Error('The gaze samples have no visual angle, so GazePlotter cannot classify them.')
  const sides = record.eyes === 'both' ? (['left', 'right'] as const) : ([record.eyes] as const)
  const { timeUs, columns } = await readSamples(record, sides.flatMap(side => EYE_COLUMNS[side]))
  const eye = (k: number): GazeEye => ({ x: columns[k], y: columns[k + 1], ox: columns[k + 2], oy: columns[k + 3], oz: columns[k + 4] })
  return {
    timeUs,
    nominalHz: record.nominalHz,
    left: record.eyes === 'right' ? null : eye(0),
    right: record.eyes === 'left' ? null : eye(record.eyes === 'both' ? 5 : 0),
    display,
  }
}
