import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois } from '$lib/data/engine'
import type { RecurrenceData, RecurrenceMethod, RecurrencePlotSettings, FixationRecord } from '../types'
import { buildAoiSlots, CellHitReader, nonAoiEntries } from '$lib/metrics/core/aoiSlots'
import { inSequence, type NoAoiHandling } from '$lib/metrics/core/noAoi'
import { makeScanCursor } from '$lib/metrics/core/runtime'
import { intervalAt } from '$lib/plots/shared/timelineUtils'
import { maskOf } from '$lib/data/capabilities'

/**
 * Collect fixation records for a single participant on a stimulus, each with
 * its label over the whole fixation ({@link CellHitReader.read}).
 * `noAoi` null: a spatial method, every fixation with a gaze position; null
 * is returned without spatial data. Otherwise the AOI method: the sequence
 * RQA reads, without fixations an outline cannot judge (Missing) and those
 * `noAoi` takes out ({@link inSequence}).
 *
 * Time window: a fixation is kept when its onset falls in one of the
 * window's `[start, end)` spans (see `RecordingRange`).
 */
export function collectFixations(
  engine: DataEngine,
  stimulusId: number,
  participantId: number,
  noAoi: NoAoiHandling | null,
  spans: Float64Array,
  /** Per-plot AOI selection: hits are read under the plot's own slot map,
   *  so the AOIs and the label range over the reduced alphabet. */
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

  // Onsets ascend, so the span holding them only moves forward.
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
      // Every shown AOI its hit interval is not empty in; the reader also lists the outside slot.
      aoiIds: hitSlots.filter(slot => slot < noAoiSlot),
      label: fixEvent.label,
      span: span / 2,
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

const GAZE_POSITIONS = maskOf(['gazePositions'])

/** Whether some trial on the stimulus has gaze positions: the gaze distance methods are offered there. */
export const gazeOn = (engine: DataEngine, stimulusId: number): boolean => engine.count(GAZE_POSITIONS, stimulusId).trials > 0

/** The stored method, coerced to 'aoi' where no trial on the plot's stimulus has gaze positions. */
export const effectiveMethod = (settings: Record<string, unknown>, engine: DataEngine) =>
  typeof settings.stimulusId === 'number' && gazeOn(engine, settings.stimulusId) ? (settings.recurrenceMethod as RecurrenceMethod) : 'aoi'

/** The method the plot computes with: 'aoi' also when the cells hold no gaze points. */
export const computedMethod = (settings: RecurrencePlotSettings, engine: DataEngine): RecurrenceMethod =>
  engine.cells?.hasSpatialData ? effectiveMethod(settings, engine) : 'aoi'

/**
 * Build the NxN recurrence matrix (plus optional duration weighting and
 * per-fixation AOI colors) for a participant's fixation sequence within their
 * time window (`resolveRange`: an event range is the trial's own).
 * `partition`: the shown AOIs share no fixation on the stimulus. Only then
 * does a fixation's label stand for it: the AOI method needs it, and dots
 * take the label's colour; otherwise they stay neutral.
 */
export function collectRecurrenceData(
  engine: DataEngine,
  settings: RecurrencePlotSettings,
  spans: Float64Array,
  partition: boolean
): RecurrenceData | null {
  const { stimulusId, radius, gridSize, showDuration } = settings
  const method = computedMethod(settings, engine)
  const fixations = collectFixations(
    engine,
    stimulusId,
    settings.participantId,
    method === 'aoi' ? settings.noAoi : null,
    spans,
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
  const joins = cutAtJoins(fixations, matrix, N)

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

  // The plot's AOIs by plot slot, then the non-AOI entries by theirs, read
  // once: the loops below run per fixation.
  const list = getAois(engine, stimulusId, settings.aoiSelectionId)
  const names = list.map(entry => entry.name)
  const colours = list.map(entry => entry.color)
  const slots = buildAoiSlots(engine, stimulusId, settings.aoiSelectionId)
  const meta = engine.metadata
  if (slots && meta) for (const entry of nonAoiEntries(meta, slots, false)) names[entry.slot] = entry.name
  const noAoiSlot = list.length
  const hasAois = (engine.hits?.slotsOn(stimulusId).length ?? 0) > 0
  const fixationAoiColors: (string | null)[] = new Array(N)
  const aoiName = (slot: number) => names[slot] ?? String(slot)
  // The tooltip names every shown AOI the fixation hits, else the entry it is in.
  const fixationAois = hasAois
    ? fixations.map(f => (f.aoiIds.length > 0 ? f.aoiIds.map(aoiName).join(', ') : aoiName(f.label)))
    : null
  // Onsets and ends, so a shared TIME can be resolved to the fixation it lands in.
  const fixationStarts = new Float64Array(N)
  const fixationEnds = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const label = fixations[i].label
    // No AOI and Outside dots stay uncoloured.
    fixationAoiColors[i] = partition && label < noAoiSlot ? (colours[label] ?? null) : null
    fixationStarts[i] = fixations[i].start
    fixationEnds[i] = fixations[i].start + fixations[i].duration
  }

  return {
    matrix,
    durationMatrix,
    fixationCount: N,
    fixationAoiColors,
    fixationAois,
    fixationStarts,
    fixationEnds,
    joins,
  }
}

/**
 * Over several spans, a pair of fixations in two spans recurs in nothing (the
 * rule RQA follows over every occurrence): the matrix keeps the within-span
 * blocks only. Returns the fixation indices where a new span begins.
 */
function cutAtJoins(fixations: readonly FixationRecord[], matrix: Uint8Array, N: number): Uint32Array {
  const joins: number[] = []
  for (let i = 1; i < N; i++) if (fixations[i].span !== fixations[i - 1].span) joins.push(i)
  if (joins.length === 0) return new Uint32Array(0)
  const bounds = [0, ...joins, N]
  for (let b = 0; b + 1 < bounds.length; b++)
    for (let i = bounds[b]; i < bounds[b + 1]; i++) {
      const row = i * N
      matrix.fill(0, row, row + bounds[b])
      matrix.fill(0, row + bounds[b + 1], row + N)
    }
  return Uint32Array.from(joins)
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
 * Two fixations recur in AOI mode when they carry the same label: the AOI
 * held longest in each. The plot computes this method only where the shown
 * AOIs share no fixation, so the label is the fixation's one AOI, or a
 * split's longest piece. No AOI and Outside the stimulus, where the setting
 * keeps them, are states like an AOI, as in RQA.
 */
export function buildAoiMatrix(
  fixations: FixationRecord[],
  matrix: Uint8Array,
  N: number
): void {
  const labels = new Int32Array(N)
  for (let i = 0; i < N; i++) labels[i] = fixations[i].label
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
