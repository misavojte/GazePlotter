import { getAois, getParticipantEndTime, getParticipantsMaxEndTime, getParticipantsIds } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { ParticipantScope } from '$lib/data/types'
import { eventLockedDomain, timelineDomain } from '$lib/plots/shared/timelineUtils'
import { buildMetricLabel, withQualifiers } from '$lib/plots/shared/labels'
import { hasEventBound, lockEventOf, rangeQualifierOf, timeAxisQuantity, type LockedRows, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import { leftOutQualifier, type LeftOut } from '$lib/data/engine/timeWindow'
import { resolveDisplayStride, DEFAULT_MAX_COLUMNS } from '$lib/plots/shared/displayBudget'
import {
  asShape,
  resolveMetric,
} from '$lib/plots/shared'
import {
  queryGroup,
  getMetric,
  windowLabel,
  type GroupScope,
  type PlotMetricContract,
  type WindowedProjection,
} from '$lib/metrics'
import type { AoiStreamPlotResult, AoiStreamPlotSeries, AoiStreamPlotSettings } from '../types'
import { COLOR_FALLBACKS } from '$lib/color'

const CONTRACT = { outputShape: 'aoi-vector', windowing: 'required', crossParticipant: 'reduce' } as const satisfies PlotMetricContract

/**
 * Empty result shell. Used for both "no metric configured" and "no data"
 * fallbacks; the discriminator is `noMetric` (set only when the configured
 * instance is missing or doesn't match the contract).
 */
function emptyAoiStreamResult(noMetric = false, leftOut?: LeftOut): AoiStreamPlotResult {
  return {
    series: [],
    timeline: timelineDomain(0, 100),
    binCount: 0,
    windowSize: 0,
    stepSize: 0,
    maxTime: 0,
    participants: 0,
    maxTotal: 0,
    maxValue: 0,
    yAxisLabel: '',
    unit: '',
    windowLabel: '',
    timeAxisTitle: '',
    ...(noMetric ? { noMetric: true as const } : {}),
    ...(leftOut ? { leftOut } : {}),
  }
}

/**
 * Compute aoi-stream data via a single `queryGroup()` call into the metric
 * library. Cross-participant reduction lives natively in the library —
 * `runWindowedGroup` reduces per-cell across participants per the instance's
 * effective `reduction` (mean / sum) — so this transformer is a thin
 * mapper from `aoi-vector-timeseries` to `AoiStreamPlotResult`.
 *
 * Per-bin per-AOI values stay in the metric's NATIVE UNIT — `ms` for
 * `absoluteTime`, `count` for `fixationCount` / `visitCount`, `%` for
 * `relativeTime`. The plot's y-axis label and range adapt accordingly;
 * nothing is forced into a percentage.
 *
 * Bin layout (size + count) is derived entirely from the resolved
 * `MetricInstance`'s `WindowedProjection`. Plot settings carry only the
 * instance id; bin size lives on the metric.
 *
 * Over an event range (`locked`), the plot is EVENT-LOCKED: each participant's
 * windows start at their own window start (on a start event, its onset plus
 * the offset), so window k is the same time from the event for everyone, and
 * the x axis is that time. Each participant is cut at their own end;
 * participants without the event are left out.
 */
export function getAoiStreamPlotData(
  engine: DataEngine,
  settings: ParticipantScope &
    TimelineRangeSettings &
    Pick<
      AoiStreamPlotSettings,
      'stimulusId' | 'metricInstanceIds' | 'hideNoAoi' | 'aoiSelectionId'
    > & {
    timelineMin?: number
    timelineMax?: number
    /**
     * Display budget: the most windows to evaluate/draw. Honors `stepSize` by
     * drawing every Nth configured window (`N = ceil(W / maxColumns)`) — each
     * drawn window is a real configured-step window, so a sub-pixel step is not
     * fabricated, only down-sampled to what the screen can show. Defaults to
     * {@link DEFAULT_MAX_COLUMNS}.
     */
    maxColumns?: number
    /** The rows over an event range (`lockedRows`); unset, every participant shares the timeline. */
    locked?: LockedRows
  }
): AoiStreamPlotResult {
  const meta = engine.metadata
  if (!meta) return emptyAoiStreamResult()

  const resolved = resolveMetric({
    engine,
    id: settings.metricInstanceIds?.[0] ?? null,
    contract: CONTRACT,
  })
  if (!resolved.ok) return emptyAoiStreamResult(true)

  const { instance, window } = resolved
  const { windowSize, stepSize } = window
  if (!Number.isFinite(windowSize) || windowSize <= 0) return emptyAoiStreamResult(true)
  if (!Number.isFinite(stepSize) || stepSize <= 0) return emptyAoiStreamResult(true)

  const { stimulusId, locked } = settings
  const participantIds = locked ? locked.participantIds : getParticipantsIds(engine, settings, stimulusId)
  if (participantIds.length === 0) return emptyAoiStreamResult(false, locked?.leftOut)

  // Locked: the axis runs from the range start (an offset from the event, or
  // ms) over the longest participant window; each window starts on its own
  // participant's grid, never clamped to 0 (runWindowedGroup skips what falls
  // before it), so the grids line up.
  const windows = locked && lockedWindows(engine, stimulusId, locked, settings)
  const timelineMin = locked ? (settings.timelineStart ?? 0) : (settings.timelineMin ?? 0)
  const timelineMax = windows
    ? timelineMin + Math.max(0, ...windows.map(w => w.span))
    : (settings.timelineMax ?? getParticipantsMaxEndTime(engine, settings, stimulusId))
  const timeStart = timelineMin
  const timeEnd = Math.max(timelineMin + windowSize, timelineMax)

  // Honor windowSize + stepSize, but never compute more windows than the display
  // can show. `fullW` is the configured-step window count; the shared budget
  // returns how many configured windows fall between drawn columns (`stride`) and
  // the resulting `displayStep = stride × stepSize` — every drawn window is a real
  // configured-step window (`timeStart + i × displayStep` = configured position at
  // step-index `i × stride`).
  const fullW = Math.max(1, Math.floor((timeEnd - timeStart - windowSize) / stepSize) + 1)
  const { stride, displayStep } = resolveDisplayStride(
    fullW,
    stepSize,
    settings.maxColumns ?? DEFAULT_MAX_COLUMNS
  )

  const groupScope: GroupScope = {
    engine,
    stimulusId,
    participantIds,
    ...(windows
      ? { windows: windows.map(w => ({ timeStart: w.timeStart, timeEnd: w.timeEnd })) }
      : { timeStart, timeEnd }),
    aoiSelectionId: settings.aoiSelectionId,
  }

  // Decimate by querying at the strided step. `displayStep` is an integer
  // multiple of the configured step, so the windows land on real configured
  // positions (every Nth window) — the step is honored, just sub-sampled to the
  // display. This drives the existing single-scan fan-out (`queryGroup`), which
  // resolves each fixation's AOI slots ONCE and dispatches to its windows, far
  // cheaper than re-resolving per drawn window. With `stride === 1` the step is
  // unchanged and this is the full-resolution path. Either way only ~maxColumns
  // windows are produced, so cost and memory stay bounded by the display.
  const effInstance =
    stride === 1
      ? instance
      : {
          ...instance,
          projection: {
            kind: 'windowed' as const,
            window: { windowSize, stepSize: displayStep },
            inner: (instance.projection as WindowedProjection).inner,
          },
        }
  const result = asShape(queryGroup(effInstance, groupScope), 'aoi-vector-timeseries')
  if (!result) return emptyAoiStreamResult(true)

  // Reshape the library's per-window aoi-vectors into per-AOI time series.
  // `result.slots` is the authoritative slot layout — never reach into
  // vectors by hardcoded indices.
  const { noAoiSlot } = result.slots
  const aoiCount = noAoiSlot
  const hideNoAoi = settings.hideNoAoi ?? false
  const totalSlots = hideNoAoi ? aoiCount : aoiCount + 1 // AOI slots + the noAoi sentinel
  const orderedAois = getAois(engine, stimulusId, settings.aoiSelectionId)

  const vectors = result.vectors
  const binCount = Math.max(1, vectors.length)

  const accums: Float32Array[] = new Array(totalSlots)
  for (let i = 0; i < totalSlots; i++) accums[i] = new Float32Array(binCount)
  for (let w = 0; w < vectors.length; w++) {
    const v = vectors[w]
    for (let s = 0; s < aoiCount; s++) {
      const x = v[s]
      if (Number.isFinite(x)) accums[s][w] = x
    }
    if (!hideNoAoi) {
      const noAoi = v[noAoiSlot]
      if (Number.isFinite(noAoi)) accums[noAoiSlot][w] = noAoi
    }
  }

  const { noAoiTreatment } = meta
  const series: AoiStreamPlotSeries[] = new Array(totalSlots)
  for (let i = 0; i < aoiCount; i++) {
    const aoi = orderedAois[i]
    series[i] = {
      id: aoi.id,
      label: aoi.displayedName || aoi.originalName || 'Unknown',
      color: aoi.color || COLOR_FALLBACKS.BLACK,
      values: accums[i],
    }
  }
  if (!hideNoAoi) {
    series[aoiCount] = {
      id: -1,
      label: noAoiTreatment.displayedName,
      color: noAoiTreatment.color,
      values: accums[aoiCount],
    }
  }

  let maxTotal = 0
  let maxValue = 0
  for (let b = 0; b < binCount; b++) {
    let total = 0
    for (let s = 0; s < totalSlots; s++) {
      const v = accums[s][b]
      total += v
      if (v > maxValue) maxValue = v
    }
    if (total > maxTotal) maxTotal = total
  }

  // The plotted time range is [first window start, last window end]:
  //   firstStart = timelineMin
  //   lastEnd    = timelineMin + (binCount - 1) * stepSize + windowSize
  // For non-overlapping (step === window) this equals binCount × windowSize.
  // For sliding (step < window) it is shorter than the user-requested
  // timelineMax when (timelineMax - timelineMin) is not on a step boundary —
  // the trailing partial window simply doesn't fit and is correctly dropped.
  // Bins are spaced by `displayStep` (the drawn windows). `windowLabel` below
  // still reports the configured `window` (real windowSize/stepSize).
  const plotRange = (binCount - 1) * displayStep + windowSize
  const plotStart = timelineMin
  const plotEnd = plotStart + plotRange

  const metric = getMetric(instance.baseId)
  const windowDesc = windowLabel(window, metric?.meta.windowUnit ?? 'ms')
  return {
    series,
    timeline: locked ? eventLockedDomain(plotStart, plotEnd) : timelineDomain(plotStart, plotEnd),
    binCount,
    windowSize,
    // Reported step is the on-screen bin spacing (`displayStep`), which the
    // layout and tooltip use as `binIndex × stepSize`. Equals the configured
    // step when no down-sampling occurs (stride 1).
    stepSize: displayStep,
    maxTime: plotEnd,
    participants: participantIds.length,
    maxTotal,
    maxValue,
    // Time-axis plot: quantity + param qualifiers, NO projection (the window
    // lives on the x axis). Respects a renamed instance.
    // Time-axis plot: window on x, so the y label takes the SLICE only. Usually
    // empty (an identity aoi-vector names no slice), but a matrix-row instance
    // says "from AOI X" — which nothing on this figure disclosed before.
    yAxisLabel: buildMetricLabel(instance, { projection: 'leaf' }),
    unit: metric?.meta.unit ?? '',
    windowLabel: windowDesc,
    // Time is the main axis, so the binning window is a mid-dot qualifier on
    // it; no ms range qualifier (the axis shows it), but an event range's
    // bounds and who it left out are said.
    timeAxisTitle: withQualifiers(
      timeAxisQuantity(settings),
      windowDesc,
      hasEventBound(settings) ? rangeQualifierOf(settings) : null,
      leftOutQualifier(locked?.leftOut)
    ),
    ...(locked?.leftOut ? { leftOut: locked.leftOut } : {}),
  }
}

/**
 * Each locked participant's window on their own grid: from the anchor plus the
 * start offset (a start event's onset; unclamped, so the grids line up), else
 * the window start, to the window end, else the recording end. `span` is how
 * far it reaches from its start.
 */
function lockedWindows(
  engine: DataEngine,
  stimulusId: number,
  locked: LockedRows,
  settings: TimelineRangeSettings
): { timeStart: number; timeEnd: number; span: number }[] {
  const onEvent = lockEventOf(settings) !== null
  return locked.participantIds.map((pid, i) => {
    const w = locked.windows[i]
    const timeStart = onEvent ? locked.anchors[i] + (settings.timelineStart ?? 0) : w.timeStart
    const end = getParticipantEndTime(engine, stimulusId, pid)
    const reach = w.timeEnd > 0 ? Math.min(w.timeEnd, end) : end
    return { timeStart, timeEnd: w.timeEnd, span: Math.max(0, reach - timeStart) }
  })
}
