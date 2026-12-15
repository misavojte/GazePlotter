import type { CellView } from '$lib/data/engine/cellView'

/**
 * The stimulus viewer's fixations and the rectangle it shows. Coordinates
 * are gaze units.
 */

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** One stimulus's fixations as the viewer shows them. */
export interface FixationSample {
  /** Gaze points, flat: `[x0, y0, x1, y1, ...]`. */
  points: Float64Array
  /** Per point, its row in the evidence. */
  segments: Uint32Array
}

/**
 * Fixations of one stimulus with a gaze point, all participants (or only
 * `participant`). Above `limit` an even stride keeps the picture of where
 * people looked while the viewer stays light.
 */
export function stimulusFixations(cells: CellView, stimulusId: number, limit = 20000, participant: number | null = null): FixationSample {
  const xs = cells.x
  const ys = cells.y
  if (!xs || !ys || !cells.hasSpatialData || stimulusId < 0 || stimulusId >= cells.stimuliCount) {
    return { points: new Float64Array(0), segments: new Uint32Array(0) }
  }
  const from = participant ?? 0
  const to = participant === null ? cells.participantCount : participant + 1
  let total = 0
  for (let p = from; p < to; p++) {
    const { startIndex, endIndex } = cells.fixationRange(stimulusId, p)
    total += endIndex - startIndex
  }
  const stride = Math.max(1, Math.ceil(total / limit))
  const points: number[] = []
  const segments: number[] = []
  let seen = 0
  for (let p = from; p < to; p++) {
    const { startIndex, endIndex } = cells.fixationRange(stimulusId, p)
    for (let k = startIndex; k < endIndex; k++) {
      if (seen++ % stride !== 0) continue
      const i = cells.fixationIndex[k]
      const x = xs[i]
      const y = ys[i]
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      points.push(x, y)
      segments.push(i)
    }
  }
  return { points: Float64Array.from(points), segments: Uint32Array.from(segments) }
}

/** The rectangle the view spans: the medium and the fixations, with a margin. */
export function viewWorld(media: Rect | null, points: Float64Array): Rect {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const take = (x: number, y: number) => {
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  if (media) {
    take(media.x, media.y)
    take(media.x + media.width, media.y + media.height)
  }
  // The middle 98 % of the fixations: one stray point must not shrink the stimulus.
  if (points.length > 0) {
    const xs = Float64Array.from({ length: points.length / 2 }, (_, i) => points[i * 2]).sort()
    const ys = Float64Array.from({ length: points.length / 2 }, (_, i) => points[i * 2 + 1]).sort()
    const at = (a: Float64Array, q: number) => a[Math.min(a.length - 1, Math.floor(q * (a.length - 1)))]
    take(at(xs, 0.01), at(ys, 0.01))
    take(at(xs, 0.99), at(ys, 0.99))
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, width: 1920, height: 1080 }
  const width = Math.max(1, x1 - x0)
  const height = Math.max(1, y1 - y0)
  const pad = Math.max(width, height) * 0.04
  return { x: x0 - pad, y: y0 - pad, width: width + pad * 2, height: height + pad * 2 }
}


/** Every fixation of the stimulus, with or without a position: each participant row's range. */
export function fixationCount(cells: CellView, stimulusId: number): number {
  if (stimulusId < 0 || stimulusId >= cells.stimuliCount) return 0
  let total = 0
  for (let p = 0; p < cells.participantCount; p++) {
    const { startIndex, endIndex } = cells.fixationRange(stimulusId, p)
    total += endIndex - startIndex
  }
  return total
}

/**
 * Of the stimulus's fixations with a gaze point (all participants, or only
 * `participant`), how many lie on a rectangle, edges included, and how many
 * there are: every fixation, never a thinned sample.
 */
export function fixationsInside(cells: CellView, stimulusId: number, rect: Rect, participant: number | null = null): { inside: number; total: number } {
  const xs = cells.x
  const ys = cells.y
  if (!xs || !ys || !cells.hasSpatialData || stimulusId < 0 || stimulusId >= cells.stimuliCount) return { inside: 0, total: 0 }
  const x1 = rect.x + rect.width
  const y1 = rect.y + rect.height
  const from = participant ?? 0
  const to = participant === null ? cells.participantCount : participant + 1
  let inside = 0
  let total = 0
  for (let p = from; p < to; p++) {
    const { startIndex, endIndex } = cells.fixationRange(stimulusId, p)
    for (let k = startIndex; k < endIndex; k++) {
      const i = cells.fixationIndex[k]
      const x = xs[i]
      const y = ys[i]
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      total++
      if (x >= rect.x && x <= x1 && y >= rect.y && y <= y1) inside++
    }
  }
  return { inside, total }
}
