import { getAois, getParticipantEndTime, getParticipantsMaxEndTime, getRecordedParticipantsIds } from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { aoiOverlaps, buildAoiSlots, nonAoiEntries } from '$lib/metrics/core/aoiSlots'
import { getRecipe } from '$lib/metrics/core/defineMetric'
import type { ParticipantScope } from '$lib/data/types'
import { eventLockedDomain, timelineDomain } from '$lib/plots/shared/timelineUtils'
import { buildMetricLabel, leftOutQualifier, withQualifiers } from '$lib/plots/shared/labels'
import { axisRangeQualifierOf, coveredJoins, hasEventBound, lockEventOf, timeAxisQuantity, timeRangeOf, type LockedRows, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import { sharedRanges, type LeftOut, type Ranges } from '$lib/data/engine/timeRange'
import { atDisplayStep, resolveDisplayStride, DEFAULT_MAX_COLUMNS } from '$lib/plots/shared/displayBudget'
import {
  asShape,
  resolveMetric,
} from '$lib/plots/shared'
import {
  queryGroup,
  getMetric,
  windowLabel,
  type GroupScope,
  type MetricInstance,
  type PlotMetricContract,
} from '$lib/metrics'
import type { AoiStreamPlotResult, AoiStreamPlotSeries, AoiStreamPlotSettings } from '../types'
import { COLOR_FALLBACKS } from '$lib/color'
import { METRIC_MISSING_MESSAGE, type PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import { refusalOf, refusalPlaceholder } from '$lib/plots/shared/refusalPlaceholder'
import { highlightRef, type HighlightRef } from '$lib/data/highlightRef'

const CONTRACT = { outputShape: 'aoi-vector', windowing: 'required', crossParticipant: 'reduce' } as const satisfies PlotMetricContract

const LAYOUT_STEP = 'Switch Layout to Ridgeline or Heatmap'

/**
 * Empty result shell. Used for both "no metric configured" and "no data"
 * fallbacks; the discriminator is `refusal` (set only when the plot cannot
 * draw the configured instance, and saying why).
 */
export function emptyAoiStreamResult(refusal: PlotPlaceholderContent | null, leftOut?: LeftOut): AoiStreamPlotResult {
  return {
    series: [],
    entries: [],
    listed: new Set(),
    timeline: timelineDomain(0, 100),
    binCount: 0,
    windowSize: 0,
    stepSize: 0,
    maxTime: 0,
    participants: 0,
    maxTotal: 0,
    maxValue: 0,
    topPeak: 0,
    yAxisLabel: '',
    unit: '',
    windowLabel: '',
    timeAxisTitle: '',
    ...(refusal ? { refusal } : {}),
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
      'stimulusId' | 'metricInstanceIds' | 'hideNoAoi' | 'aoiSelectionId' | 'alignment'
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
  if (!meta) return emptyAoiStreamResult(null)

  const { stimulusId, aoiSelectionId, locked } = settings
  const resolved = resolveMetric({
    engine,
    id: settings.metricInstanceIds?.[0] ?? null,
    contract: CONTRACT,
  })
  if (!resolved.ok) return emptyAoiStreamResult(METRIC_MISSING_MESSAGE)
  const refused = refusalOf(engine, resolved.instance, stimulusId, aoiSelectionId)
  if (refused) return emptyAoiStreamResult(refused)

  const { instance, window } = resolved
  const { windowSize, stepSize } = window
  if (!Number.isFinite(windowSize) || windowSize <= 0) return emptyAoiStreamResult(METRIC_MISSING_MESSAGE)
  if (!Number.isFinite(stepSize) || stepSize <= 0) return emptyAoiStreamResult(METRIC_MISSING_MESSAGE)
  const stackRefused = stackRefusal(engine, settings, instance)
  if (stackRefused) return emptyAoiStreamResult(stackRefused)

  const participantIds = locked ? locked.participantIds : getRecordedParticipantsIds(engine, settings, stimulusId)
  if (participantIds.length === 0) return emptyAoiStreamResult(null, locked?.leftOut)

  // Locked: the axis runs from the range start (an offset from the event, or
  // ms) over the longest participant window; each window starts on its own
  // participant's grid, never clamped to 0 (runWindowedGroup skips what falls
  // before it), so the grids line up. Over every occurrence it is covered
  // time from 0, the windows binned on their covered clock.
  const windows = locked && lockedWindows(engine, stimulusId, locked, settings)
  const timelineMin = locked ? (locked.covered ? 0 : (settings.timelineStart ?? 0)) : (settings.timelineMin ?? 0)
  const timelineMax = windows
    ? timelineMin + Math.max(0, ...windows.reach)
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
  const display = resolveDisplayStride(
    fullW,
    stepSize,
    settings.maxColumns ?? DEFAULT_MAX_COLUMNS
  )

  const groupScope: GroupScope = {
    engine,
    stimulusId,
    ranges: windows ?? sharedRanges(participantIds, timeStart, timeEnd),
    range: locked ? timeRangeOf(settings) : {},
    aoiSelectionId: settings.aoiSelectionId,
  }

  // Decimate by querying at the strided step. `displayStep` is an integer
  // multiple of the configured step, so the windows land on real configured
  // positions (every Nth window) — the step is honored, just sub-sampled to the
  // display. This drives the single-scan fan-out (`queryGroup`), which
  // resolves each fixation's AOI slots ONCE and dispatches to its windows, far
  // cheaper than re-resolving per drawn window. With `stride === 1` the step is
  // unchanged and this is the full-resolution path. Either way only ~maxColumns
  // windows are produced, so cost and memory stay bounded by the display.
  const result = asShape(queryGroup(atDisplayStep(instance, display), groupScope), 'aoi-vector-timeseries')
  if (!result) return emptyAoiStreamResult(METRIC_MISSING_MESSAGE)

  // Reshape the library's per-window aoi-vectors into per-AOI time series.
  // `result.slots` is the authoritative slot layout — never reach into
  // vectors by hardcoded indices.
  const nonAoi = nonAoiEntries(meta, result.slots, settings.hideNoAoi ?? false)
  const orderedAois = getAois(engine, stimulusId, settings.aoiSelectionId)
  // Window w's vector at w × stride of one flat array.
  const { vectors } = result
  const stride = result.slots.totalSlots
  const windowCount = result.timeline.length
  // Unlocked, the axis is the asked range: the group's windows stop at the
  // last recording end, the bins after it stay empty.
  const rangeBins = windows ? 0 : Math.floor((timeEnd - timeStart - windowSize) / display.displayStep) + 1
  const binCount = Math.max(1, windowCount, rangeBins)

  // Partition non-AOI entries into active (some non-zero bin) vs zero-only so drawn
  // series occupy a single contiguous prefix of `slab` (zero-copy in scenePrepare).
  const activeNonAoi: typeof nonAoi = []
  const inactiveNonAoi: typeof nonAoi = []
  for (const e of nonAoi) {
    let hasValue = false
    for (let w = 0; w < windowCount; w++) {
      const x = vectors[w * stride + e.slot]
      if (Number.isFinite(x) && x !== 0) {
        hasValue = true
        break
      }
    }
    if (hasValue) activeNonAoi.push(e)
    else inactiveNonAoi.push(e)
  }

  const slab = new Float32Array((orderedAois.length + nonAoi.length) * binCount)
  let slabIdx = 0
  const seriesOf = (slot: number, id: number, label: string, color: string, copyValues: boolean): AoiStreamPlotSeries => {
    const offset = slabIdx * binCount
    slabIdx++
    const values = slab.subarray(offset, offset + binCount)
    if (copyValues) {
      for (let w = 0; w < windowCount; w++) {
        const x = vectors[w * stride + slot]
        if (Number.isFinite(x)) values[w] = x
      }
    }
    return { id, label, color, values }
  }

  // Every AOI is drawn; an entry only where it has a value in some bin.
  const aoiSeries = orderedAois.map((aoi, slot) =>
    seriesOf(slot, aoi.id, aoi.name || 'Unknown', aoi.color || COLOR_FALLBACKS.BLACK, true)
  )
  const listed = new Set<HighlightRef>()
  const entryById = new Map<number, AoiStreamPlotSeries>()
  const activeSeries = activeNonAoi.map(e => {
    const s = seriesOf(e.slot, e.id, e.name, e.color, true)
    entryById.set(e.id, s)
    listed.add(highlightRef('aoi', e.id))
    return s
  })
  for (const e of inactiveNonAoi) {
    entryById.set(e.id, seriesOf(e.slot, e.id, e.name, e.color, false))
  }
  const entries = nonAoi.map(e => entryById.get(e.id)!)
  const series = [...aoiSeries, ...activeSeries]

  let maxTotal = 0
  let maxValue = 0
  for (let b = 0; b < binCount; b++) {
    let total = 0
    for (const { values } of series) {
      const v = values[b]
      total += v
      if (v > maxValue) maxValue = v
    }
    if (total > maxTotal) maxTotal = total
  }
  let topPeak = 0
  for (const v of series[0]?.values ?? []) if (v > topPeak) topPeak = v

  // The plotted time range is [first window start, last window end]:
  //   firstStart = timelineMin
  //   lastEnd    = timelineMin + (binCount - 1) * stepSize + windowSize
  // For non-overlapping (step === window) this equals binCount × windowSize.
  // For sliding (step < window) it is shorter than the user-requested
  // timelineMax when (timelineMax - timelineMin) is not on a step boundary —
  // the trailing partial window simply doesn't fit and is correctly dropped.
  // Bins are spaced by `displayStep` (the drawn windows). `windowLabel` below
  // still reports the configured `window` (real windowSize/stepSize).
  const plotRange = (binCount - 1) * display.displayStep + windowSize
  const plotStart = timelineMin
  const plotEnd = plotStart + plotRange

  const metric = getMetric(instance.baseId)
  const windowDesc = windowLabel(window, metric?.meta.windowUnit ?? 'ms')
  return {
    series,
    entries,
    listed,
    timeline: locked && !locked.covered ? eventLockedDomain(plotStart, plotEnd) : timelineDomain(plotStart, plotEnd),
    binCount,
    windowSize,
    // Reported step is the on-screen bin spacing (`displayStep`), which the
    // layout and tooltip use as `binIndex × stepSize`. Equals the configured
    // step when no down-sampling occurs (stride 1).
    stepSize: display.displayStep,
    maxTime: plotEnd,
    participants: participantIds.length,
    maxTotal,
    maxValue,
    topPeak,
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
    // bounds and the N it left (`N = 28 of 30`) are said.
    timeAxisTitle: withQualifiers(
      timeAxisQuantity(settings),
      windowDesc,
      hasEventBound(settings) ? axisRangeQualifierOf(settings) : null,
      leftOutQualifier([{ used: participantIds.length, leftOut: locked?.leftOut?.count ?? 0 }])
    ),
    ...(locked?.leftOut ? { leftOut: locked.leftOut } : {}),
    ...(locked?.covered ? { joins: coveredJoins(locked.windows) } : {}),
  }
}

/**
 * `data` listing the entries in `listed` (a synced group's union): every AOI
 * series, then those entries, in entry order. An entry this plot has no value
 * for draws as zero.
 */
export function listEntries(data: AoiStreamPlotResult, listed: ReadonlySet<HighlightRef>): AoiStreamPlotResult {
  const aois = data.series.filter(s => !data.entries.includes(s))
  return { ...data, listed, series: [...aois, ...data.entries.filter(e => listed.has(highlightRef('aoi', e.id)))] }
}

/**
 * Stream and Distribution stack the per-AOI values and read the stack top as
 * the bin's total, which holds only for time: on a partition the AOI hit
 * times add up to the covered time exactly, a split fixation stacking as its
 * pieces. Counts (a split counts on both sides) and intensive metrics are
 * refused, as is a shown set whose AOIs share fixations on the stimulus.
 * Ridgeline and Heatmap draw each AOI on its own and need neither.
 */
export function stackRefusalForSettings(
  engine: DataEngine,
  settings: Pick<AoiStreamPlotSettings, 'stimulusId' | 'aoiSelectionId' | 'alignment' | 'metricInstanceIds'>
): PlotPlaceholderContent | null {
  const resolved = resolveMetric({ engine, id: settings.metricInstanceIds?.[0] ?? null, contract: CONTRACT })
  if (!resolved.ok) return null
  return stackRefusal(engine, settings, resolved.instance)
}

function stackRefusal(
  engine: DataEngine,
  settings: Pick<AoiStreamPlotSettings, 'stimulusId' | 'aoiSelectionId' | 'alignment'>,
  instance: MetricInstance
): PlotPlaceholderContent | null {
  const alignment = settings.alignment ?? 'stream'
  if (alignment !== 'stream' && alignment !== 'distribution') return null
  const accumulation = getRecipe(instance.baseId)?.accumulation
  if (accumulation !== 'clippedDuration' && accumulation !== 'clippedDurationShare') {
    const label = getMetric(instance.baseId)?.meta.label ?? instance.label
    return { message: `${label} does not add up across AOIs, so this layout cannot stack it.`, steps: [LAYOUT_STEP] }
  }
  const slots = buildAoiSlots(engine, settings.stimulusId, settings.aoiSelectionId)
  const overlaps = slots ? aoiOverlaps(slots) : null
  if (!overlaps || overlaps.length === 0) return null
  return refusalPlaceholder({ engine, stimulusId: settings.stimulusId, aoiSelectionId: settings.aoiSelectionId, refusal: { need: 'partition', overlaps }, step: LAYOUT_STEP })
}

/**
 * Each locked participant's window on their own grid: its spans, the first
 * starting at the anchor plus the start offset (a start event's onset;
 * unclamped, so the grids line up), else at the window start. `reach` is how
 * far the last span reaches from that start, cut at the recording end: on a
 * covered axis, the time its spans cover up to there.
 */
function lockedWindows(
  engine: DataEngine,
  stimulusId: number,
  locked: LockedRows,
  settings: TimelineRangeSettings
): Ranges & { reach: number[] } {
  const onAnchor = lockEventOf(settings) !== null && !locked.covered
  const spans = locked.windows.spans.slice()
  const reach = locked.participantIds.map((pid, i) => {
    const at = locked.windows.offsets[i] * 2
    const last = locked.windows.offsets[i + 1] * 2 - 1
    spans[at] = onAnchor ? locked.anchors[i] + (settings.timelineStart ?? 0) : Math.max(0, spans[at])
    const end = getParticipantEndTime(engine, stimulusId, pid)
    let covered = 0
    for (let k = at; k < last; k += 2) covered += Math.max(0, Math.min(spans[k + 1], end) - spans[k])
    return covered
  })
  return { ...locked.windows, spans, reach }
}
