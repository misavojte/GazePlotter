/**
 * Types of the AOI hit kernel: gaze units and outline parts on one medium of
 * one recording in, hit intervals out. Every bulk value is a typed array.
 *
 * Coordinates are medium pixels (the caller applies the gaze-to-medium
 * transform); NaN in x or y marks a unit without a position. Times are
 * Float64 microseconds on the recording clock.
 */

export type ShapeKind = 'box' | 'ellipse' | 'polygon'

/** Per-key interpolation code: lerp every number to the next key. */
export const INTERPOLATION_LINEAR = 0
/** Per-key interpolation code: hold this key's geometry until the next key. */
export const INTERPOLATION_STEP = 1

/** Numbers per box or ellipse key: angle, u0, v0, u1, v1. */
export const FRAME_KEY_LENGTH = 5

/** The corner count of a polygon key holding `length` numbers (its angle, then u, v per corner). */
export const cornersOf = (length: number): number => (length - 1) >> 1

/**
 * One outline part over time. Every key starts with its angle: radians,
 * unwrapped (a turn past a full circle stays one), clockwise on screen with
 * y pointing down. The rest of the key is read along the axes that angle
 * turns: u = x cos + y sin, v = y cos - x sin (at angle 0, u = x and v = y).
 *
 * - Box keys: angle, u0, v0, u1, v1 with u0 < u1 and v0 < v1. A point is in
 *   when u0 <= u < u1 and v0 <= v < v1 (half-open, so boxes that share an
 *   edge never both claim a point).
 * - Ellipse keys: the same five numbers, the ellipse inscribed in that box.
 *   A point is in when strictly inside.
 * - Polygon keys: angle, then u, v per corner (at least three). A point is
 *   in by the crossing rule, each edge taken from its lower end.
 * - Between two keys with the same angle every number lerps. Between keys
 *   with different angles the frame centre (the centre of the key's box in
 *   its own axes) lerps in x, y, the angle lerps (no shortest turn: the
 *   stored difference is the turn), and the numbers lerp as offsets from
 *   the centre, read at the lerped angle. A turning shape keeps its size.
 *   A key that holds (step) keeps its geometry until the next key.
 * - A polygon's corner count changes only after a step key.
 * - Before the first key the first key's geometry holds; after the last
 *   key the last key's geometry holds. Visibility alone says when.
 * - The part counts only outside `hidden` ([start, end) pairs, ascending,
 *   disjoint). A picture passes none.
 * - A single key may have no time (NaN): it holds over the whole medium.
 *
 * This is also how the study stores an outline (`aois/tracks.ts`): the
 * kernel reads the stored arrays as they are.
 */
export interface Track {
  kind: ShapeKind
  /** k key times, strictly ascending, finite (NaN only on a single key). */
  keyTimeUs: Float64Array
  /** k + 1 offsets into `geometry`, one per key boundary. */
  keyOffsets: Uint32Array
  geometry: Float32Array
  /** k flags: the interpolation code, `INTERPOLATION_LINEAR` or `INTERPOLATION_STEP`. */
  flags: Uint8Array
  /** k source indices: where each key came from, an index into the study's outline sources (0 drawn by hand). Not the kernel's. */
  source: Uint8Array
  hidden: Float64Array
}

/** Fixations: each unit is [t0, t1) with one point. Sorted by t0. */
export interface FixationUnits {
  kind: 'fixation'
  t0: Float64Array
  t1: Float64Array
  x: Float32Array
  y: Float32Array
}

/**
 * Gaze samples, sorted by time. A sample's interval runs to the next
 * sample's time, capped by `maxGapUs`; the last sample gets the median
 * sample interval, capped the same way.
 */
export interface SampleUnits {
  kind: 'sample'
  timeUs: Float64Array
  x: Float32Array
  y: Float32Array
  maxGapUs: number
}

export type GazeUnits = FixationUnits | SampleUnits

/**
 * The frames of a video medium: frame i is shown during
 * [startUs[i], startUs[i + 1]), the last one until `mediaEndUs`. Outside
 * [startUs[0], mediaEndUs) no frame is shown and nothing is hit.
 */
export interface FrameTable {
  /** Strictly ascending, finite. */
  startUs: Float64Array
  mediaEndUs: number
}

/** The medium's extent: [0, width) x [0, height) in medium pixels. */
export interface MediumExtent {
  width: number
  height: number
}

/**
 * Pictures: every part has at most one key and no time dependence (no
 * hidden spans). A unit hits a
 * part when its point is inside; the whole unit counts.
 */
export interface StaticHitInput {
  mode: 'static'
  units: GazeUnits
  parts: readonly Track[]
  extent: MediumExtent
}

/**
 * Screen video, fixations: the fixation point is tested against each frame
 * the fixation overlaps, with the part's shape and visibility taken at the
 * frame's start time.
 */
export interface FrameGridHitInput {
  mode: 'frameGrid'
  units: FixationUnits
  parts: readonly Track[]
  extent: MediumExtent
  frames: FrameTable
}

/**
 * Scene video, samples: each sample is tested against the frame shown at
 * its time, with the part's shape and visibility taken at that frame's
 * start time. A hit covers the sample's whole interval.
 */
export interface SampleHitInput {
  mode: 'samples'
  units: SampleUnits
  parts: readonly Track[]
  extent: MediumExtent
  frames: FrameTable
}

export type HitInput = StaticHitInput | FrameGridHitInput | SampleHitInput

/**
 * The kernel's output. Rows are unit indices in input order; `item` is the
 * part's index in the input list. A unit can hit several parts and each hit
 * is listed; mapping parts to AOIs is the caller's. Only units on the medium
 * extent are tested, so an Outside or missing unit hits nothing and AOI
 * rows, No AOI and Outside partition the observed units.
 */
export interface HitBlock {
  /**
   * Triplets (row0, row1, item): rows row0 .. row1 - 1 each hit `item` for
   * their whole interval. Consecutive rows on one item form one run.
   * Sorted by row0, then item.
   */
  runs: Uint32Array<ArrayBuffer>
  /**
   * Partial hits (frame grid only): unit row, item and the hit interval
   * [t0, t1) inside that unit. Sorted by row, then item, then t0.
   */
  partialRow: Uint32Array<ArrayBuffer>
  partialItem: Uint32Array<ArrayBuffer>
  partialT0: Float64Array<ArrayBuffer>
  partialT1: Float64Array<ArrayBuffer>
}

/**
 * Worker request: the inputs of one stimulus's cells, in one message so
 * their shared parts cross once. `generation` is echoed so the caller can
 * drop stale replies.
 */
export interface HitRequest {
  generation: number
  inputs: HitInput[]
}

/** Worker reply: one block per input, in order, or why the request failed. */
export type HitReply =
  | { type: 'done'; generation: number; blocks: HitBlock[] }
  | { type: 'fail'; generation: number; message: string }
