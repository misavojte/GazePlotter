import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { resolveAoiSelectionVisibleIds } from '$lib/data/engine'
import type { RecurrenceData, RecurrenceMethod, RecurrencePlotSettings, FixationRecord } from '../types'
import { FIXATION_CATEGORY_ID } from '$lib/data/binary'
import type { PlotPlaceholderContent } from '$lib/plots/shared/drawCanvasPlaceholder'
import { intervalAt } from '$lib/plots/shared/timelineUtils'

/**
 * Collect fixation records for a single participant on a stimulus.
 * Returns null if spatial data is unavailable.
 *
 * Time window: a fixation is kept when its onset falls in `[timeStart, timeEnd)`.
 * `timeEnd <= 0` means "unbounded above"; `timeStart <= 0` means "unbounded below".
 */
export function collectFixations(
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  requireSpatial: boolean = true,
  timeStart: number = 0,
  timeEnd: number = 0,
  /** Per-plot AOI selection: mapped/logical AOI ids outside the selection are
   *  dropped from each fixation's aoiIds, so AOI-mode recurrence +
   *  per-fixation colors honor the reduced alphabet. */
  aoiSelectionId?: number,
): FixationRecord[] | null {
  const reader = engine.getReader()
  const meta = engine.metadata
  if (!reader || !meta) return null
  if (requireSpatial && !reader.hasSpatialData) return null

  const { startIndex, endIndex } = reader.getSegmentRange(
    stimulusId,
    participantId
  )
  const fixations: FixationRecord[] = []

  // null = no selection → keep every mapped AOI (byte-identical).
  const visibleSet = resolveAoiSelectionVisibleIds(engine, stimulusId, aoiSelectionId)
  const hasUpperBound = timeEnd > 0

  for (let segIdx = startIndex; segIdx < endIndex; segIdx++) {
    if (reader.getSegmentCategory(segIdx) !== FIXATION_CATEGORY_ID) continue

    const segStart = reader.getSegmentStart(segIdx)
    if (segStart < timeStart) continue
    if (hasUpperBound && segStart >= timeEnd) break

    const spatial = reader.getSegmentSpatial(segIdx)
    if (requireSpatial && !spatial) continue

    const duration = reader.getSegmentEnd(segIdx) - segStart

    // Collect AOI IDs for this fixation
    const rawAois = reader.getRawAois(segIdx)
    const aoiIds: number[] = []
    for (let i = 0; i < rawAois.length; i++) {
      const mappedId = engine.getAoiMapping(stimulusId, rawAois[i])
      if (visibleSet && !visibleSet.has(mappedId)) continue
      aoiIds.push(mappedId)
    }

    fixations.push({
      x: spatial?.x ?? 0,
      y: spatial?.y ?? 0,
      start: segStart,
      duration,
      aoiIds,
    })
  }

  return fixations
}

/**
 * Index of the fixation this participant was holding at `time`, or `-1`.
 *
 * `-1` during a saccade, in a tracking gap, and outside the recording: at those
 * instants they were fixating NOTHING, and snapping to the nearest fixation would
 * invent a position they never held.
 */
export function fixationAt(data: RecurrenceData, time: number): number {
  const { fixationStarts: starts, fixationEnds: ends } = data
  return intervalAt(data.fixationCount, i => starts[i], i => ends[i], time)
}

/**
 * The instant that REPRESENTS fixation `index`: its temporal midpoint, or `NaN`
 * out of range (a live read whose data shrank under a resting pointer).
 *
 * The midpoint, not the onset, because a fixation is a SPAN and its middle is
 * where it is anchored — the same convention as `EvolvingMetricsWindow.centerMs`.
 * An onset would put the mark on the boundary with the preceding saccade. Note
 * this is an ANCHOR, not a claim of instantaneous precision: a 200 ms fixation is
 * being represented by one guide line.
 */
export function fixationMidpoint(data: RecurrenceData, index: number): number {
  if (index < 0 || index >= data.fixationCount) return Number.NaN
  return (data.fixationStarts[index] + data.fixationEnds[index]) / 2
}

/** The stored method, coerced to 'aoi' when the dataset has no spatial data. */
export const effectiveMethod = (settings: Record<string, unknown>, engine: DataEngine) =>
  engine.capabilities.spatial ? (settings.recurrenceMethod as RecurrenceMethod) : 'aoi'

/**
 * Build the NxN recurrence matrix (plus optional duration weighting and
 * per-fixation AOI colors) for a participant's fixation sequence within their
 * time window (`resolveTimeWindow`: an event range is the trial's own).
 */
export function collectRecurrenceData(
  engine: DataEngine,
  settings: RecurrencePlotSettings,
  window: { timeStart: number; timeEnd: number }
): RecurrenceData | null {
  const { stimulusId, radius, gridSize, showDuration } = settings
  const method = engine.getReader()?.hasSpatialData ? effectiveMethod(settings, engine) : 'aoi'
  const fixations = collectFixations(
    engine,
    stimulusId,
    settings.participantId,
    method !== 'aoi',
    window.timeStart,
    window.timeEnd,
    settings.aoiSelectionId,
  )
  if (!fixations || fixations.length < 2) return null

  const N = fixations.length
  const matrix = new Uint8Array(N * N)

  switch (method) {
    case 'fixedDistance':
      buildFixedDistanceMatrix(fixations, matrix, N, radius)
      break
    case 'fixedGrid':
      buildFixedGridMatrix(fixations, matrix, N, gridSize)
      break
    case 'aoi':
      buildAoiMatrix(fixations, matrix, N)
      break
  }

  // Build duration matrix if requested
  let durationMatrix: Float32Array | null = null
  if (showDuration) {
    durationMatrix = new Float32Array(N * N)
    for (let i = 0; i < N; i++) {
      const rowOffset = i * N
      for (let j = 0; j < N; j++) {
        if (matrix[rowOffset + j]) {
          durationMatrix[rowOffset + j] =
            fixations[i].duration + fixations[j].duration
        }
      }
    }
  }

  // Build per-fixation AOI colors for AOI highlight mode
  const meta = engine.metadata
  const aoiData = meta?.aois?.data?.[stimulusId] ?? []
  const fixationAoiColors: (string | null)[] = new Array(N)
  const aoiName = (id: number) => aoiData[id]?.[1] ?? String(id)
  const fixationAois = aoiData.length > 0 ? fixations.map(f => f.aoiIds.map(aoiName).join(', ')) : null
  // Onsets and ends, so a shared TIME can be resolved to the fixation it lands in.
  const fixationStarts = new Float64Array(N)
  const fixationEnds = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const aoiIds = fixations[i].aoiIds
    if (aoiIds.length > 0 && aoiData[aoiIds[0]]?.[2]) {
      fixationAoiColors[i] = aoiData[aoiIds[0]][2]
    } else {
      fixationAoiColors[i] = null
    }
    fixationStarts[i] = fixations[i].start
    fixationEnds[i] = fixations[i].start + fixations[i].duration
  }

  const aoisInEveryFixation =
    method === 'aoi'
      ? [...new Set(aoiIdsInEveryFixation(fixations).map(aoiName))]
      : []

  return {
    matrix,
    durationMatrix,
    fixationCount: N,
    fixationAoiColors,
    fixationAois,
    fixationStarts,
    fixationEnds,
    aoisInEveryFixation,
  }
}

/**
 * Mapped AOI ids that every fixation hits while overlapping other AOIs: a
 * whole-stimulus "All" AOI. A scanpath that simply stayed on one AOI (no other
 * AOI hit anywhere) is a real, fully recurrent result and returns [].
 */
export function aoiIdsInEveryFixation(fixations: FixationRecord[]): number[] {
  if (fixations.length === 0) return []
  let shared = fixations[0].aoiIds
  for (let i = 1; i < fixations.length && shared.length > 0; i++) {
    const ids = fixations[i].aoiIds
    shared = shared.filter(id => ids.includes(id))
  }
  const overlapsOthers = fixations.some(f => f.aoiIds.some(id => !shared.includes(id)))
  return overlapsOthers ? [...new Set(shared)] : []
}

/**
 * In AOI mode an AOI that every fixation hits makes every pair recurrent, so
 * the matrix says nothing. Name it and say how to leave it out; the method
 * step is offered only when the spatial methods exist.
 */
export function aoiInEveryFixationPlaceholder(
  names: string[],
  spatial: boolean
): PlotPlaceholderContent | null {
  if (names.length === 0) return null
  const quoted = names.map(n => `"${n}"`)
  const list =
    quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1)}`
  const subject = names.length === 1 ? `AOI ${list} contains` : `AOIs ${list} contain`
  const steps = [`Choose an AOI selection without ${list} in Plot Settings > Areas of Interest`]
  if (spatial) steps.push('Switch Method to Fixed distance or Fixed grid')
  return {
    message: `${subject} every fixation, so every pair is recurrent.${steps.length > 1 ? ' Either:' : ''}`,
    steps,
  }
}

function buildFixedDistanceMatrix(
  fixations: FixationRecord[],
  matrix: Uint8Array,
  N: number,
  radius: number
): void {
  const radiusSq = radius * radius

  for (let i = 0; i < N; i++) {
    // Diagonal is always recurrent
    matrix[i * N + i] = 1
    const rowOffset = i * N
    for (let j = i + 1; j < N; j++) {
      const dx = fixations[i].x - fixations[j].x
      const dy = fixations[i].y - fixations[j].y
      if (dx * dx + dy * dy <= radiusSq) {
        matrix[rowOffset + j] = 1
        matrix[j * N + i] = 1
      }
    }
  }
}

function buildFixedGridMatrix(
  fixations: FixationRecord[],
  matrix: Uint8Array,
  N: number,
  gridSize: number
): void {
  // Determine coordinate range
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const f of fixations) {
    if (f.x < minX) minX = f.x
    if (f.x > maxX) maxX = f.x
    if (f.y < minY) minY = f.y
    if (f.y > maxY) maxY = f.y
  }

  const rangeX = maxX - minX || 1
  const rangeY = maxY - minY || 1
  const cellW = rangeX / gridSize
  const cellH = rangeY / gridSize

  // Map each fixation to a grid cell
  const cellIds = new Int32Array(N)
  for (let i = 0; i < N; i++) {
    const cx = Math.min(
      Math.floor((fixations[i].x - minX) / cellW),
      gridSize - 1
    )
    const cy = Math.min(
      Math.floor((fixations[i].y - minY) / cellH),
      gridSize - 1
    )
    cellIds[i] = cy * gridSize + cx
  }

  for (let i = 0; i < N; i++) {
    matrix[i * N + i] = 1
    const rowOffset = i * N
    for (let j = i + 1; j < N; j++) {
      if (cellIds[i] === cellIds[j]) {
        matrix[rowOffset + j] = 1
        matrix[j * N + i] = 1
      }
    }
  }
}

/**
 * Two fixations recur in AOI mode when they share at least one AOI. This
 * all-AOIs / shares-any policy is ONE of three deliberately different
 * multi-AOI readings of "the AOI sequence" — the RQA metrics keep only
 * single-AOI fixations (`metrics/core/fixations.ts`) and the scanpath encoder
 * keeps the first visible AOI (`metrics/core/scanpathEncoding.ts`). The
 * plot's line highlights therefore need not match the rqaDet/rqaLam numbers
 * on multi-AOI data; do not unify the policies.
 *
 * Testing recurrence
 * with `aoiIds.some(a => other.includes(a))` is a nested scan inside the
 * O(N^2) pair loop and dominates the build on long scanpaths (~69 ms at
 * N=1000). Instead encode each fixation's membership as a bitmask -- one bit
 * per AOI id -- so the shared test collapses to a single bitwise AND. Mapped
 * AOI ids are small non-negative indices into the stimulus AOI list; ids beyond
 * 31 spill into additional 32-bit words, so any AOI count is handled, with a
 * tight single-word fast path for the common case (<= 32 AOIs).
 */
export function buildAoiMatrix(
  fixations: FixationRecord[],
  matrix: Uint8Array,
  N: number
): void {
  // The diagonal always recurs, independent of AOI membership.
  for (let i = 0; i < N; i++) matrix[i * N + i] = 1

  let maxId = -1
  for (let i = 0; i < N; i++) {
    const ids = fixations[i].aoiIds
    for (let k = 0; k < ids.length; k++) {
      if (ids[k] > maxId) maxId = ids[k]
    }
  }
  if (maxId < 0) return // no AOIs anywhere -> only the diagonal recurs

  const words = (maxId >> 5) + 1 // 32-bit words needed to hold ids 0..maxId
  const masks = new Int32Array(N * words)
  for (let i = 0; i < N; i++) {
    const ids = fixations[i].aoiIds
    const base = i * words
    for (let k = 0; k < ids.length; k++) {
      const id = ids[k]
      masks[base + (id >> 5)] |= 1 << (id & 31)
    }
  }

  if (words === 1) {
    // Fast path: every fixation's membership fits in one 32-bit word.
    for (let i = 0; i < N; i++) {
      const mi = masks[i]
      if (mi === 0) continue // a fixation with no AOIs never shares
      const rowOffset = i * N
      for (let j = i + 1; j < N; j++) {
        if ((mi & masks[j]) !== 0) {
          matrix[rowOffset + j] = 1
          matrix[j * N + i] = 1
        }
      }
    }
    return
  }

  // General path: AOI ids span multiple 32-bit words.
  for (let i = 0; i < N; i++) {
    const baseI = i * words
    const rowOffset = i * N
    for (let j = i + 1; j < N; j++) {
      const baseJ = j * words
      let shared = false
      for (let w = 0; w < words; w++) {
        if ((masks[baseI + w] & masks[baseJ + w]) !== 0) {
          shared = true
          break
        }
      }
      if (shared) {
        matrix[rowOffset + j] = 1
        matrix[j * N + i] = 1
      }
    }
  }
}
