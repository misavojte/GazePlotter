import {
  FRAME_KEY_LENGTH,
  INTERPOLATION_LINEAR,
  cornersOf,
  INTERPOLATION_STEP,
  type FrameTable,
  type GazeUnits,
  type HitInput,
  type MediumExtent,
  type Track,
} from './types'

/**
 * Checks a kernel input against its contract and throws an Error naming the
 * first violation. The kernel never repairs input: an input that passes is
 * counted exactly as given.
 */
export function validateHitInput(input: HitInput): void {
  validateUnits(input.units)
  const still = input.mode === 'static'
  for (let i = 0; i < input.parts.length; i++) {
    validateTrack(input.parts[i], i, still)
  }
  if (input.mode !== 'static') validateFrames(input.frames)
  validateExtent(input.extent)
}

function validateUnits(units: GazeUnits): void {
  const n = units.x.length
  if (units.y.length !== n) {
    throw new Error('Units: x and y must have the same length.')
  }
  if (units.kind === 'fixation') {
    const { t0, t1 } = units
    if (t0.length !== n || t1.length !== n) {
      throw new Error('Fixations: t0, t1, x and y must have the same length.')
    }
    for (let i = 0; i < n; i++) {
      const start = t0[i]
      const end = t1[i]
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
        throw new Error(
          `Fixation ${i}: t0 and t1 must be finite with t1 >= t0.`
        )
      }
      if (i > 0 && start < t0[i - 1]) {
        throw new Error(`Fixation ${i}: fixations must be sorted by t0.`)
      }
    }
    return
  }
  const time = units.timeUs
  if (time.length !== n) {
    throw new Error('Samples: time, x and y must have the same length.')
  }
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(time[i])) {
      throw new Error(`Sample ${i}: time must be finite.`)
    }
    if (i > 0 && time[i] < time[i - 1]) {
      throw new Error(`Sample ${i}: samples must be sorted by time.`)
    }
  }
  if (!(units.maxGapUs > 0)) {
    throw new Error('Samples: maxGapUs must be greater than 0.')
  }
}

function validateTrack(track: Track, index: number, still: boolean): void {
  const where = `Part ${index}`
  const { keyTimeUs, keyOffsets, geometry, flags, source, hidden } = track
  const keys = keyTimeUs.length
  if (keyOffsets.length !== keys + 1) {
    throw new Error(`${where}: keyOffsets must hold one more entry than keys.`)
  }
  if (flags.length !== keys || source.length !== keys) {
    throw new Error(`${where}: flags and sources must hold one per key.`)
  }
  for (let i = 0; i < keys; i++) {
    if (!Number.isFinite(keyTimeUs[i]) && !(keys === 1 && Number.isNaN(keyTimeUs[i]))) {
      throw new Error(`${where}: key times must be finite.`)
    }
    if (i > 0 && !(keyTimeUs[i] > keyTimeUs[i - 1])) {
      throw new Error(`${where}: key times must be strictly ascending.`)
    }
    const code = flags[i] & 1
    if (code !== INTERPOLATION_LINEAR && code !== INTERPOLATION_STEP) {
      throw new Error(`${where}: unknown interpolation code ${code}.`)
    }
    const length = keyOffsets[i + 1] - keyOffsets[i]
    if (keyOffsets[i + 1] < keyOffsets[i]) {
      throw new Error(`${where}: keyOffsets must be ascending.`)
    }
    if (track.kind === 'polygon') {
      if (length < 7 || length % 2 !== 1) {
        throw new Error(`${where}: a polygon key needs an angle and three or more u, v pairs.`)
      }
      if (
        i > 0 &&
        (flags[i - 1] & 1) === INTERPOLATION_LINEAR &&
        cornersOf(length) !== cornersOf(keyOffsets[i] - keyOffsets[i - 1])
      ) {
        throw new Error(`${where}: the corner count changes only after a step key.`)
      }
    } else if (length !== FRAME_KEY_LENGTH) {
      throw new Error(`${where}: a ${track.kind} key needs ${FRAME_KEY_LENGTH} numbers.`)
    }
  }
  if (keyOffsets[keys] > geometry.length) {
    throw new Error(`${where}: keyOffsets run past the geometry.`)
  }
  for (let j = keyOffsets[0]; j < keyOffsets[keys]; j++) {
    if (!Number.isFinite(geometry[j])) {
      throw new Error(`${where}: geometry must be finite.`)
    }
  }
  for (let i = 0; i < keys; i++) {
    const o = keyOffsets[i]
    if (track.kind === 'box' && !(geometry[o + 1] < geometry[o + 3] && geometry[o + 2] < geometry[o + 4])) {
      throw new Error(`${where}: a box key needs u0 < u1 and v0 < v1.`)
    }
    if (track.kind === 'ellipse' && !(geometry[o + 1] <= geometry[o + 3] && geometry[o + 2] <= geometry[o + 4])) {
      throw new Error(`${where}: an ellipse key needs u0 <= u1 and v0 <= v1.`)
    }
  }
  if (hidden.length % 2 !== 0) {
    throw new Error(`${where}: hidden must hold [start, end) pairs.`)
  }
  for (let i = 0; i < hidden.length; i += 2) {
    if (!(hidden[i] < hidden[i + 1])) {
      throw new Error(`${where}: each hidden span must end after it starts.`)
    }
    if (i > 0 && hidden[i] < hidden[i - 1]) {
      throw new Error(`${where}: hidden spans must be ascending and disjoint.`)
    }
  }
  if (still && (keys > 1 || hidden.length > 0)) {
    throw new Error(`${where}: static mode needs at most one key and no hidden span.`)
  }
}

function validateFrames(frames: FrameTable): void {
  const starts = frames.startUs
  for (let i = 0; i < starts.length; i++) {
    if (!Number.isFinite(starts[i])) {
      throw new Error(`Frame ${i}: start must be finite.`)
    }
    if (i > 0 && !(starts[i] > starts[i - 1])) {
      throw new Error(`Frame ${i}: frame starts must be strictly ascending.`)
    }
  }
  const last = starts.length > 0 ? starts[starts.length - 1] : -Infinity
  if (!(frames.mediaEndUs >= last)) {
    throw new Error('Frames: mediaEndUs must not precede the last frame.')
  }
}

function validateExtent(extent: MediumExtent): void {
  const { width, height } = extent
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 0 ||
    height < 0
  ) {
    throw new Error('Extent: width and height must be finite and >= 0.')
  }
}
