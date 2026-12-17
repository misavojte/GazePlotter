import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getParticipant, getRecordedParticipantsIds, shownMedium } from '$lib/data/engine'
import { pictureRegion } from '$lib/data/media/table'
import type { CellView } from '$lib/data/engine/cellView'
import type { Rect } from '$lib/data/media/mediaAlignment'
import { memoKeyed, refId } from '$lib/shared/memo'
import { timeRangeOf } from '$lib/plots/shared/timeRange'
import { resolveRanges, type LeftOut, type Ranges } from '$lib/data/engine/timeRange'
import {
  autoRadius,
  radiusDegrees,
  densityExtent,
  gridFor,
  isCoarseGrid,
  scopedFixations,
  stampFixations,
  stampReach,
  OUTSIDE_REACH,
} from '$lib/metrics/core/fixationDensity'
import type {
  FixationHeatmapPlotSettings,
  FixationHeatmapTransformResult,
  FixationHeatmapUnavailableReason,
  HeatmapParticipant,
} from '../types'

/** Recent maps per cell view by their numeric compute key, so colour, opacity and scale edits never recompute. */
const cachedHeatmap = memoKeyed<CellView, FixationHeatmapTransformResult>(16)

/** Per cached map, the copy carrying the last left-out note: one object while the note reads the same. */
const noted = new WeakMap<FixationHeatmapTransformResult, FixationHeatmapTransformResult>()

/** `result` with who the time range left out; the note is presentation, so it stays out of the compute key. */
function withLeftOut(result: FixationHeatmapTransformResult, leftOut: LeftOut | undefined): FixationHeatmapTransformResult {
  if (!leftOut) return result
  const last = noted.get(result)
  const had = last && (last.kind === 'ok' ? last.data.leftOut : last.leftOut)
  if (last && had && had.count === leftOut.count && had.reason === leftOut.reason) return last
  const out: FixationHeatmapTransformResult =
    result.kind === 'ok' ? { ...result, data: { ...result.data, leftOut } } : { ...result, leftOut }
  noted.set(result, out)
  return out
}

/**
 * Everything the map depends on as numbers; view-only settings (colours,
 * opacity, scale) are not in it. Participant names enter as their table's
 * identity (tables are immutable: a rename is a new one); a missing picture
 * as NaN.
 */
function heatmapKey(
  engine: DataEngine,
  settings: FixationHeatmapPlotSettings,
  radius: number,
  windows: Ranges,
  picture: Rect | null
): Float64Array {
  const { participantIds: ids, offsets, spans } = windows
  const head = [
    settings.stimulusId,
    settings.accumulate === 'duration' ? 1 : 0,
    settings.normalization === 'share' ? 1 : 0,
    radius,
    engine.metadata ? refId(engine.metadata.participants) : 0,
    picture ? picture.x : Number.NaN,
    picture ? picture.y : Number.NaN,
    picture ? picture.width : Number.NaN,
    picture ? picture.height : Number.NaN,
    ids.length,
    offsets.length,
  ]
  const key = new Float64Array(head.length + ids.length + offsets.length + spans.length)
  key.set(head)
  key.set(ids, head.length)
  key.set(offsets, head.length + ids.length)
  key.set(spans, head.length + ids.length + offsets.length)
  return key
}

const inside = (r: Rect, x: number, y: number) =>
  x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height

const unavailable = (reason: FixationHeatmapUnavailableReason, leftOut?: LeftOut): FixationHeatmapTransformResult => ({
  kind: 'unavailable',
  reason,
  ...(leftOut ? { leftOut } : {}),
})

/**
 * The selection's fixation map on one stimulus, weighted as `scopedFixations`
 * documents. Weights are normalised per participant (share, %) or averaged
 * over the N participants with a located fixation in range (mean). Each
 * participant contributes only their own time window (an event range differs
 * per trial); one without a window is left out, and said.
 */
export function getFixationHeatmapData(
  engine: DataEngine,
  settings: FixationHeatmapPlotSettings
): FixationHeatmapTransformResult {
  const cells = engine.cells
  if (!cells?.hasSpatialData) return unavailable('no-spatial-data')

  const { stimulusId } = settings
  const selected = getRecordedParticipantsIds(engine, settings, stimulusId)
  // The picture every selected participant saw; null when they saw different screens.
  const picture = pictureRegion(shownMedium(engine, stimulusId, selected))
  const radius = settings.radius > 0 ? settings.radius : autoRadius(cells, stimulusId, picture)
  const windows = resolveRanges(engine, stimulusId, selected, timeRangeOf(settings))
  const { participantIds: ids, leftOut } = windows
  if (ids.length === 0 && leftOut) return unavailable('no-window', leftOut)
  const names = ids.map(id => getParticipant(engine, id).name)

  const result = cachedHeatmap(cells, heatmapKey(engine, settings, radius, windows, picture), () =>
    computeHeatmap(cells, settings, picture, radius, windows, names)
  )
  return withLeftOut(result, leftOut)
}

function computeHeatmap(
  cells: CellView,
  settings: FixationHeatmapPlotSettings,
  media: Rect | null,
  radius: number,
  windows: Ranges,
  names: string[]
): FixationHeatmapTransformResult {
  const { stimulusId } = settings
  const ids = windows.participantIds
  const recorded = ids.filter(id => cells.count(stimulusId, id) > 0).length
  const { xs, ys, weights: raw, starts, ends, owner, total, inRange, withoutCoordinates } = scopedFixations(
    cells,
    stimulusId,
    windows,
    settings.accumulate
  )
  const count = xs.length
  if (total === 0) return unavailable('no-fixations')
  if (inRange === 0) return unavailable('none-in-range')
  if (count === 0) return unavailable('no-coordinates')
  const totals = new Float64Array(ids.length)
  let lastEnd = 0
  for (let k = 0; k < count; k++) {
    totals[owner[k]] += raw[k]
    if (ends[k] > lastEnd) lastEnd = ends[k]
  }

  // N: the participants with a located fixation in range; the rest are skipped, never divided by.
  const participants: HeatmapParticipant[] = []
  const indexOf = new Int32Array(ids.length).fill(-1)
  for (let p = 0; p < ids.length; p++) {
    if (!(totals[p] > 0)) continue
    indexOf[p] = participants.length
    participants.push({ id: ids[p], name: names[p], total: totals[p] })
  }
  const n = participants.length
  const share = settings.normalization === 'share'
  const weights = new Float32Array(count)
  const participantIndex = new Uint32Array(count)
  for (let k = 0; k < count; k++) {
    const p = owner[k]
    participantIndex[k] = indexOf[p]
    weights[k] = share ? (100 * raw[k]) / totals[p] / n : raw[k] / n
  }

  // A located fixation exists (count > 0), so without media the stimulus extent does too.
  const extent = densityExtent(cells, stimulusId, media)!
  // What is drawn: heat is clipped to the media; without media the view keeps the kernel margin.
  const drawn = media
    ? extent
    : { x: extent.x - radius, y: extent.y - radius, width: extent.width + 2 * radius, height: extent.height + 2 * radius }
  let outside = 0
  for (let k = 0; k < count; k++) if (!inside(drawn, xs[k], ys[k])) outside++
  if (media && outside === count) return unavailable('none-on-media')

  const grid = gridFor(extent, radius)
  const values = new Float32Array(grid.cols * grid.rows)
  stampFixations(xs, ys, weights, count, grid, radius, values)
  const reach = new Float32Array(values.length).fill(OUTSIDE_REACH)
  stampReach(xs, ys, weights, count, grid, radius, values, reach)

  // The peak over what is shown: heat is clipped to the media rect.
  let max = 0
  for (let j = 0; j < grid.rows; j++) {
    const cy = grid.y0 + (j + 0.5) * grid.cell
    for (let i = 0; i < grid.cols; i++) {
      const v = values[j * grid.cols + i]
      if (v <= max) continue
      if (media && !inside(extent, grid.x0 + (i + 0.5) * grid.cell, cy)) continue
      max = v
    }
  }

  return {
    kind: 'ok',
    data: {
      grid,
      values,
      reach,
      max,
      radius,
      radiusDegrees: radiusDegrees(cells, stimulusId, participants.map(p => p.id), radius),
      coarse: isCoarseGrid(grid, radius),
      extent,
      clip: media ? extent : null,
      xs,
      ys,
      raw,
      starts,
      ends,
      lastEnd,
      participantIndex,
      participants,
      summary: {
        fixations: count,
        withoutCoordinates,
        outside,
        // Among those recorded on this stimulus: under All, people who never saw it are no warning.
        participantsWithout: recorded - n,
        selected: recorded,
      },
    },
  }
}
