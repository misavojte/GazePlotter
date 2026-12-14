import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type {
  ScanpathData,
  ScanpathFixation,
  ScanpathPlotSettings,
  ScanpathTransformResult,
} from '../types'
import { resolveRange } from '$lib/data/engine/timeRange'
import { timeRangeOf } from '$lib/plots/shared/timeRange'

/**
 * Collects a single participant's fixation sequence on a stimulus.
 *
 * A segment counts as a fixation when its category equals `FIXATION_CATEGORY_ID`
 * (see `$lib/data/binary`); saccades, blinks, and unclassified segments are
 * skipped. Each fixation contributes one point at its recorded spatial
 * coordinate; segments with missing spatial data are excluded from the
 * rendered set (and therefore from the 1..N rank as well). A time range keeps
 * the fixations overlapping it, ranked as in the full recording; an event range
 * is the participant's own window, and a trial without the event has none.
 * Over every occurrence each fixation carries the span it lies in, so the
 * path draws no saccade from one occurrence into the next.
 */
export function getScanpathData(
  engine: DataEngine,
  settings: ScanpathPlotSettings
): ScanpathTransformResult {
  const cells = engine.cells
  if (!cells) return { kind: 'unavailable', reason: 'no-fixations' }
  if (!cells.hasSpatialData) {
    return { kind: 'unavailable', reason: 'no-spatial-data' }
  }

  const window = resolveRange(engine, settings.stimulusId, settings.participantId, timeRangeOf(settings))
  if (!window.ok) return { kind: 'unavailable', reason: 'no-window', detail: window.reason }
  const { spans } = window
  // Onsets ascend, so the first span a fixation can still reach only moves forward.
  let span = 0

  const { startIndex, endIndex } = cells.fixationRange(settings.stimulusId, settings.participantId)

  let anyFixation = false
  let rank = 0
  const fixations: ScanpathFixation[] = []

  for (let k = startIndex; k < endIndex; k++) {
    const i = cells.fixationIndex[k]
    anyFixation = true

    const spatial = cells.point(i)
    if (!spatial) continue
    if (!Number.isFinite(spatial.x) || !Number.isFinite(spatial.y)) continue

    rank++
    const start = cells.startMs[i]
    const end = cells.endMs[i]
    while (span < spans.length && start >= spans[span + 1]) span += 2
    if (span >= spans.length) break
    if (end <= spans[span]) continue
    fixations.push({
      rank,
      x: spatial.x,
      y: spatial.y,
      start,
      duration: end - start,
      span: span / 2,
    })
  }

  if (fixations.length === 0) {
    return {
      kind: 'unavailable',
      reason: rank > 0
        ? 'none-in-range'
        : anyFixation
          ? 'no-spatial-coords'
          : 'no-fixations',
    }
  }

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  let minDuration = Infinity
  let maxDuration = 0
  for (const f of fixations) {
    if (f.x < minX) minX = f.x
    if (f.x > maxX) maxX = f.x
    if (f.y < minY) minY = f.y
    if (f.y > maxY) maxY = f.y
    if (f.duration < minDuration) minDuration = f.duration
    if (f.duration > maxDuration) maxDuration = f.duration
  }

  const data: ScanpathData = {
    // The play span: from the first span's start to the last one's end (0: to the end).
    window: { start: Math.max(0, spans[0]), end: spans[spans.length - 1] < Infinity ? spans[spans.length - 1] : 0 },
    spans,
    fixations,
    bbox: { minX, maxX, minY, maxY },
    minDuration,
    maxDuration,
  }
  return { kind: 'ok', data }
}
