import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois } from '$lib/data/engine'
import type { RecurrenceData, RecurrenceMethod, RecurrencePlotSettings, FixationRecord } from '../types'
import { buildAoiSlots, CellHitReader, nonAoiEntries } from '$lib/metrics/core/aoiSlots'
import { inSequence, type NoAoiHandling } from '$lib/metrics/core/noAoi'
import { makeScanCursor } from '$lib/metrics/core/runtime'
import { intervalAt } from '$lib/plots/shared/timelineUtils'
import { maskOf } from '$lib/data/capabilities'

/**
 * Combined dwell duration (ms) of fixations `i` and `j`, derived in O(1) from
 * `fixationStarts` and `fixationEnds` without an `O(N²)` `durationMatrix` buffer.
 */
export function pairDuration(
  data: Pick<RecurrenceData, 'fixationStarts' | 'fixationEnds'>,
  i: number,
  j: number
): number {
  return (data.fixationEnds[i] - data.fixationStarts[i]) + (data.fixationEnds[j] - data.fixationStarts[j])
}

/**
 * Collect fixation records for a single participant on a stimulus, each with
 * its label over the whole fixation ({@link CellHitReader.read}).
 */
export function collectFixations(
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  noAoi: NoAoiHandling | null,
  spans: Float64Array,
  aoiSelectionId?: number,
): FixationRecord[] | null {
  const slots = buildAoiSlots(engine, stimulusId, aoiSelectionId)
  if (!slots) return null
  const { cells, noAoiSlot } = slots
  if (noAoi === null && !cells.hasSpatialData) return null

  const { startIndex, endIndex } = cells.fixationRange(stimulusId, participantId)
  const fixations: FixationRecord[] = []

  const hitSlots: number[] = []
  const hitMs: number[] = []
  const { fixEvent } = makeScanCursor(hitSlots, hitMs)
  const reader = new CellHitReader(slots, stimulusId, participantId, hitSlots, hitMs)

  let span = 0
  for (let k = startIndex; k < endIndex; k++) {
    const row = cells.fixationIndex[k]
    const segStart = cells.startMs[row]
    while (span < spans.length && segStart >= spans[span + 1]) span += 2
    if (span >= spans.length) break
    if (segStart < spans[span]) continue

    const spatial = cells.point(row)
    if (noAoi === null && !spatial) continue

    const segEnd = cells.endMs[row]
    if (!reader.read(fixEvent, row, segStart, segEnd)) continue
    if (noAoi !== null && !inSequence(noAoi, fixEvent.label, noAoiSlot)) continue

    fixations.push({
      x: spatial?.x ?? 0,
      y: spatial?.y ?? 0,
      start: segStart,
      duration: segEnd - segStart,
      aoiIds: hitSlots.filter(slot => slot < noAoiSlot),
      label: fixEvent.label,
      span: span / 2,
    })
  }

  return fixations
}

/** Index of the fixation this participant was holding at `time`, or `-1`. */
export function fixationAt(data: RecurrenceData, time: number): number {
  const { fixationStarts: starts, fixationEnds: ends } = data
  return intervalAt(data.fixationCount, i => starts[i], i => ends[i], time)
}

/** The instant that represents fixation `index`: its temporal midpoint, or `NaN` out of range. */
export function fixationMidpoint(data: RecurrenceData, index: number): number {
  if (index < 0 || index >= data.fixationCount) return Number.NaN
  return (data.fixationStarts[index] + data.fixationEnds[index]) / 2
}

const GAZE_POSITIONS = maskOf(['gazePositions'])

/** Whether some trial on the stimulus has gaze positions: the gaze distance methods are offered there. */
export const gazeOn = (engine: DataEngine, stimulusId: number): boolean => engine.count(GAZE_POSITIONS, stimulusId).trials > 0

/** The stored method, coerced to 'aoi' where no trial on the plot's stimulus has gaze positions. */
export const effectiveMethod = (settings: Record<string, unknown>, engine: DataEngine) =>
  typeof settings.stimulusId === 'number' && gazeOn(engine, settings.stimulusId) ? (settings.recurrenceMethod as RecurrenceMethod) : 'aoi'

/** The method the plot computes with: 'aoi' also when the cells hold no gaze points. */
export const computedMethod = (settings: RecurrencePlotSettings, engine: DataEngine): RecurrenceMethod =>
  engine.cells?.hasSpatialData ? effectiveMethod(settings, engine) : 'aoi'

export type BaseRecurrenceData = Omit<RecurrenceData, 'showDuration'>

/**
 * Columnar recurrence matrix builder: scans fixations directly into typed arrays
 * without allocating per-fixation `FixationRecord` objects, `aoiIds` arrays, or
 * an `O(N²)` `durationMatrix`.
 */
export function collectBaseRecurrenceData(
  engine: DataEngine,
  settings: Pick<RecurrencePlotSettings, 'stimulusId' | 'participantId' | 'aoiSelectionId' | 'recurrenceMethod' | 'noAoi' | 'radius' | 'gridSize'>,
  spans: Float64Array,
  partition: boolean
): BaseRecurrenceData | null {
  const { stimulusId, participantId, aoiSelectionId, radius, gridSize } = settings
  const method = computedMethod(settings as RecurrencePlotSettings, engine)
  const noAoi = method === 'aoi' ? settings.noAoi : null

  const slots = buildAoiSlots(engine, stimulusId, aoiSelectionId)
  if (!slots) return null
  const { cells, noAoiSlot } = slots
  if (noAoi === null && !cells.hasSpatialData) return null

  const { startIndex, endIndex } = cells.fixationRange(stimulusId, participantId)
  const maxN = endIndex - startIndex
  if (maxN < 2) return null

  const list = getAois(engine, stimulusId, aoiSelectionId)
  const names = list.map(entry => entry.name)
  const colours = list.map(entry => entry.color)
  const meta = engine.metadata
  if (meta) for (const entry of nonAoiEntries(meta, slots, false)) names[entry.slot] = entry.name
  const aoiName = (slot: number) => names[slot] ?? String(slot)
  const hasAois = (engine.hits?.slotsOn(stimulusId).length ?? 0) > 0

  const needCoords = method !== 'aoi'
  const xs = needCoords ? new Float64Array(maxN) : null
  const ys = needCoords ? new Float64Array(maxN) : null
  const starts = new Float64Array(maxN)
  const ends = new Float64Array(maxN)
  const labels = new Int32Array(maxN)
  const spanIndices = new Int32Array(maxN)
  const fixationAois: string[] | null = hasAois ? [] : null

  const hitSlots: number[] = []
  const hitMs: number[] = []
  const { fixEvent } = makeScanCursor(hitSlots, hitMs)
  const reader = new CellHitReader(slots, stimulusId, participantId, hitSlots, hitMs)

  let N = 0
  let span = 0
  for (let k = startIndex; k < endIndex; k++) {
    const row = cells.fixationIndex[k]
    const segStart = cells.startMs[row]
    while (span < spans.length && segStart >= spans[span + 1]) span += 2
    if (span >= spans.length) break
    if (segStart < spans[span]) continue

    const spatial = noAoi === null || needCoords ? cells.point(row) : null
    if (noAoi === null && !spatial) continue

    const segEnd = cells.endMs[row]
    if (!reader.read(fixEvent, row, segStart, segEnd)) continue
    const label = fixEvent.label
    if (noAoi !== null && !inSequence(noAoi, label, noAoiSlot)) continue

    if (xs && ys) {
      xs[N] = spatial?.x ?? 0
      ys[N] = spatial?.y ?? 0
    }
    starts[N] = segStart
    ends[N] = segEnd
    labels[N] = label
    spanIndices[N] = span >> 1

    if (fixationAois) {
      let hitCount = 0
      let firstSlot = -1
      for (let h = 0; h < hitSlots.length; h++) {
        const s = hitSlots[h]
        if (s < noAoiSlot) {
          if (hitCount === 0) firstSlot = s
          hitCount++
        }
      }
      if (hitCount === 0) fixationAois.push(aoiName(label))
      else if (hitCount === 1) fixationAois.push(aoiName(firstSlot))
      else {
        const parts: string[] = []
        for (let h = 0; h < hitSlots.length; h++) {
          const s = hitSlots[h]
          if (s < noAoiSlot) parts.push(aoiName(s))
        }
        fixationAois.push(parts.join(', '))
      }
    }
    N++
  }

  if (N < 2) return null

  const matrix = new Uint8Array(N * N)
  switch (method) {
    case 'fixedDistance':
      buildFixedDistanceFromArrays(xs!, ys!, matrix, N, radius)
      break
    case 'fixedGrid':
      buildFixedGridFromArrays(xs!, ys!, matrix, N, gridSize)
      break
    case 'aoi':
      buildAoiFromLabels(labels, matrix, N)
      break
  }
  const joins = cutAtJoinsFromSpans(spanIndices, matrix, N)

  const fixationAoiColors: (string | null)[] = new Array(N)
  for (let i = 0; i < N; i++) {
    const label = labels[i]
    fixationAoiColors[i] = partition && label < noAoiSlot ? (colours[label] ?? null) : null
  }

  return {
    matrix,
    fixationCount: N,
    fixationAoiColors,
    fixationAois,
    fixationStarts: N === maxN ? starts : starts.slice(0, N),
    fixationEnds: N === maxN ? ends : ends.slice(0, N),
    joins,
  }
}

export function collectRecurrenceData(
  engine: DataEngine,
  settings: RecurrencePlotSettings,
  spans: Float64Array,
  partition: boolean
): RecurrenceData | null {
  const base = collectBaseRecurrenceData(engine, settings, spans, partition)
  return base ? { ...base, showDuration: settings.showDuration } : null
}

function cutAtJoinsFromSpans(spanIndices: Int32Array, matrix: Uint8Array, N: number): Uint32Array {
  const joins: number[] = []
  for (let i = 1; i < N; i++) if (spanIndices[i] !== spanIndices[i - 1]) joins.push(i)
  if (joins.length === 0) return new Uint32Array(0)
  const bounds = [0, ...joins, N]
  for (let b = 0; b + 1 < bounds.length; b++) {
    for (let i = bounds[b]; i < bounds[b + 1]; i++) {
      const row = i * N
      matrix.fill(0, row, row + bounds[b])
      matrix.fill(0, row + bounds[b + 1], row + N)
    }
  }
  return Uint32Array.from(joins)
}

function buildFixedDistanceFromArrays(
  xs: Float64Array,
  ys: Float64Array,
  matrix: Uint8Array,
  N: number,
  radius: number
): void {
  const radiusSq = radius * radius
  for (let i = 0; i < N; i++) {
    matrix[i * N + i] = 1
    const xi = xs[i]
    const yi = ys[i]
    const rowOffset = i * N
    for (let j = i + 1; j < N; j++) {
      const dx = xi - xs[j]
      const dy = yi - ys[j]
      if (dx * dx + dy * dy <= radiusSq) {
        matrix[rowOffset + j] = 1
        matrix[j * N + i] = 1
      }
    }
  }
}

function buildFixedGridFromArrays(
  xs: Float64Array,
  ys: Float64Array,
  matrix: Uint8Array,
  N: number,
  gridSize: number
): void {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (let i = 0; i < N; i++) {
    const x = xs[i]
    const y = ys[i]
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const cellW = (maxX - minX || 1) / gridSize
  const cellH = (maxY - minY || 1) / gridSize
  const cellIds = new Int32Array(N)
  for (let i = 0; i < N; i++) {
    const cx = Math.min(Math.floor((xs[i] - minX) / cellW), gridSize - 1)
    const cy = Math.min(Math.floor((ys[i] - minY) / cellH), gridSize - 1)
    cellIds[i] = cy * gridSize + cx
  }
  buildAoiFromLabels(cellIds, matrix, N)
}

function buildAoiFromLabels(labels: Int32Array, matrix: Uint8Array, N: number): void {
  for (let i = 0; i < N; i++) {
    matrix[i * N + i] = 1
    const li = labels[i]
    const rowOffset = i * N
    for (let j = i + 1; j < N; j++) {
      if (labels[j] === li) {
        matrix[rowOffset + j] = 1
        matrix[j * N + i] = 1
      }
    }
  }
}

export function buildAoiMatrix(
  fixations: FixationRecord[],
  matrix: Uint8Array,
  N: number
): void {
  const labels = new Int32Array(N)
  for (let i = 0; i < N; i++) labels[i] = fixations[i].label
  buildAoiFromLabels(labels, matrix, N)
}
