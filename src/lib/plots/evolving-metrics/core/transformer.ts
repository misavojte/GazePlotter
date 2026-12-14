/**
 * Transformer for evolving-metrics data.
 *
 * Turns the runtime's `scalar-timeseries` output into a list of
 * `EvolvingMetricsWindow`s per participant. The list is a **step function on
 * the time axis**: value `w.value` is held across `[w.startMs, w.endMs)`,
 * with `w.centerMs` carrying the scientific anchor (midpoint of the data
 * that produced the measurement) as semantic metadata. Every visualization
 * — heatmap rectangles, overlay step lines, aggregate sampling, hover
 * lookups — consumes this single signal definition.
 *
 * The paint rules live in `windowSpans.ts`, pure and unit-tested, so no span
 * reaches over unmeasured time. This file
 * resolves the metric, the display stride and each participant's scope, then
 * hands over.
 *
 * Over an event range (`locked`), the plot is EVENT-LOCKED: each participant is
 * measured in their own window, and their windows are placed at the time from
 * their anchor (the start event's first onset), so every row lines up on the
 * event. Participants without it are left out, and said on the x axis.
 */
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { refusalOf } from '$lib/plots/shared/refusalPlaceholder'
import { METRIC_MISSING_MESSAGE, type PlotPlaceholderContent } from '$lib/plots/shared/drawCanvasPlaceholder'
import type { ParticipantScope } from '$lib/data/types'
import {
  getParticipant,
  getParticipantsIds,
  getParticipantEndTime,
} from '$lib/data/engine'
import { eventLockedDomain, timelineDomain } from '$lib/plots/shared/timelineUtils'
import { buildMetricLabel } from '$lib/plots/shared/labels'
import { atDisplayStep, resolveDisplayStride, DEFAULT_MAX_COLUMNS } from '$lib/plots/shared/displayBudget'
import {
  asShape,
  resolveMetric,
} from '$lib/plots/shared'
import {
  query,
  getMetric,
  extractFixationSequence,
  windowLabel,
  type PlotMetricContract,
  type Scope,
} from '$lib/metrics'
import { resolveParams } from '$lib/metrics/core/params'
import { getEvolvingMetricsXAxisLabel } from '../const'
import { coveredJoins, lockEventOf, type LockedRows, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import { coveredLength, coveredTime, spansAt, type LeftOut } from '$lib/data/engine/timeRange'
import { fixationWindowSpans, timeWindowSpans } from './windowSpans'
import type {
  EvolvingMetricsSettings,
  EvolvingMetricsResult,
  EvolvingMetricsParticipant,
  EvolvingMetricsWindow,
} from '../types'

const CONTRACT = { outputShape: 'scalar', windowing: 'required', crossParticipant: 'per-participant' } as const satisfies PlotMetricContract

/**
 * Empty result shell. `refusal` only when the configured instance is missing,
 * doesn't match the contract or needs one AOI per fixation where shown AOIs
 * share some; other "no data" paths (no participants, broken projection)
 * return the empty shell without it, matching the transition-matrix
 * convention.
 */
function emptyEvolvingMetricsResult(refusal: PlotPlaceholderContent | null = null, leftOut?: LeftOut): EvolvingMetricsResult {
  return {
    participants: [],
    timeline: timelineDomain(0, 100),
    xAxisLabel: '',
    yAxisLabel: '',
    maxTime: 0,
    valueMin: 0,
    valueMax: 1,
    ...(refusal ? { refusal } : {}),
    ...(leftOut ? { leftOut } : {}),
  }
}

export function getEvolvingMetricsData(
  engine: DataEngine,
  settings: ParticipantScope &
    TimelineRangeSettings &
    Pick<EvolvingMetricsSettings, 'stimulusId' | 'metricInstanceIds' | 'aoiSelectionId'> & {
    timelineMin?: number
    timelineMax?: number
    /**
     * Display budget: the most windows to evaluate/draw per participant. The
     * configured step is decimated to a strided `displayStep` so only ~this many
     * windows are produced per series (bounded by the plot's on-screen width),
     * regardless of recording length. Defaults to {@link DEFAULT_MAX_COLUMNS}.
     */
    maxColumns?: number
    /** The rows over an event range (`lockedRows`); unset, every participant shares the timeline. */
    locked?: LockedRows
  },
): EvolvingMetricsResult {
  const meta = engine.metadata
  if (!meta) return emptyEvolvingMetricsResult()

  const resolved = resolveMetric({
    engine,
    id: settings.metricInstanceIds?.[0] ?? null,
    contract: CONTRACT,
  })
  const { stimulusId, aoiSelectionId } = settings
  if (!resolved.ok) return emptyEvolvingMetricsResult(METRIC_MISSING_MESSAGE)
  const refused = refusalOf(engine, resolved.instance, stimulusId, aoiSelectionId)
  if (refused) return emptyEvolvingMetricsResult(refused)

  const { instance, window } = resolved
  const metric = getMetric(instance.baseId)
  if (!metric) return emptyEvolvingMetricsResult(METRIC_MISSING_MESSAGE)

  const { locked } = settings
  const participantIds = locked ? locked.participantIds : getParticipantsIds(engine, settings, stimulusId)
  const numParticipants = participantIds.length
  if (numParticipants === 0) return emptyEvolvingMetricsResult(null, locked?.leftOut)

  const participantEnds: number[] = new Array(numParticipants)
  let maxTime = 0
  for (let i = 0; i < numParticipants; i++) {
    const t = getParticipantEndTime(engine, stimulusId, participantIds[i])
    participantEnds[i] = t
    if (t > maxTime) maxTime = t
  }
  // Each participant's measured span in recording ms, and where it sits on the
  // axis (`anchor` is its time 0). Locked: their own window, cut at their own
  // end; the axis runs from the range start to the furthest row end. On a start
  // event the window starts at the anchor plus the start offset, unclamped (the
  // engine's window is floored at 0), so every participant's grid lines up on
  // the event; the query below skips the windows before time 0. Over every
  // occurrence the axis is covered time: each participant's spans end to end
  // from their first start, `length` the time they cover up to their end.
  const covered = locked?.covered ?? false
  const onAnchor = lockEventOf(settings) !== null && !covered
  const spans = participantIds.map((_, i) => {
    if (!locked) return { timeStart: settings.timelineMin ?? 0, timeEnd: settings.timelineMax ?? maxTime, anchor: 0, length: 0 }
    const w = spansAt(locked.windows, i)
    const timeStart = onAnchor ? locked.anchors[i] + (settings.timelineStart ?? 0) : Math.max(0, w[0])
    const last = w[w.length - 1]
    const timeEnd = last < Infinity ? last : participantEnds[i]
    return covered
      ? { timeStart, timeEnd, anchor: timeStart, length: coveredLength(w, participantEnds[i]) }
      : { timeStart, timeEnd, anchor: locked.anchors[i], length: timeEnd - timeStart }
  })
  const timelineMin = locked ? (covered ? 0 : (settings.timelineStart ?? 0)) : (settings.timelineMin ?? 0)
  const timelineMax = !locked
    ? (settings.timelineMax ?? maxTime)
    : covered
      ? Math.max(1, ...spans.map(r => r.length))
      : Math.max(timelineMin + 1, ...spans.map((r, i) => Math.min(r.timeEnd, participantEnds[i]) - r.anchor))

  const windowUnit = metric.meta.windowUnit
  // Centered anchor: each window's value is attributed to its middle
  // fixation. Chosen for evolution-over-time semantics — zero phase lag,
  // peaks appear where they occurred. TODO: a future event-locked plot
  // (window ends at a marked event) will need retrospective anchoring
  // (midOffsetFix = windowSize - 1). That's a separate plot type with its
  // own transformer, not a setting on this one.
  const midOffsetFix = Math.floor(window.windowSize / 2)

  // Display budget: never produce more windows than the plot's width can show.
  // We widen only the STEP (draw every `stride`-th configured window); the
  // `windowSize` is unchanged, so each value still summarises a full window and
  // the centered-anchor semantics above hold. `fullW` and `displayStep` are in
  // the metric's window unit — ms (time-windowed) or fixation count
  // (fixation-windowed) — so they must be measured consistently per unit.
  const maxColumns = settings.maxColumns ?? DEFAULT_MAX_COLUMNS
  let fullW: number
  if (windowUnit === 'fixations') {
    // Bound by the participant with the most fixations (O(1) range lookup) so
    // the longest series stays within budget; shorter ones produce fewer.
    const cells = engine.cells
    let maxFix = 0
    if (cells) {
      for (let i = 0; i < numParticipants; i++) {
        const { startIndex, endIndex } = cells.fixationRange(stimulusId, participantIds[i])
        const n = endIndex - startIndex
        if (n > maxFix) maxFix = n
      }
    }
    fullW = Math.floor((maxFix - window.windowSize) / window.stepSize) + 1
  } else if (locked) {
    // Bound by the longest participant window (ms).
    const longest = Math.max(window.windowSize, ...spans.map(r => r.length))
    fullW = Math.floor((longest - window.windowSize) / window.stepSize) + 1
  } else {
    // Bound by the global timeline extent (ms).
    const extent = Math.max(timelineMin + window.windowSize, timelineMax)
    fullW = Math.floor((extent - timelineMin - window.windowSize) / window.stepSize) + 1
  }
  const display = resolveDisplayStride(fullW, window.stepSize, maxColumns)

  // Query at the strided step (windows land on real configured positions). The
  // step-dependent geometry below reads `effStep` so decimated cells tile the
  // axis at the display resolution; the axis LABEL keeps the configured `window`.
  const effStep = display.displayStep
  const effInstance = atDisplayStep(instance, display)

  let valueMin = Infinity
  let valueMax = -Infinity
  const participants: EvolvingMetricsParticipant[] = new Array(numParticipants)

  for (let p = 0; p < numParticipants; p++) {
    const pid = participantIds[p]
    const label = getParticipant(engine, pid).name
    // A grid start before time 0 keeps its grid: skip whole (queried) steps,
    // never shift (as runWindowedGroup). Fixation windows have no time grid.
    const gridStart = spans[p].timeStart
    const timeStart =
      gridStart >= 0 ? gridStart
      : windowUnit === 'fixations' ? 0
      : gridStart + Math.ceil(-gridStart / effStep) * effStep
    // Clamp to this participant's own run end so windows past their data
    // aren't synthesised: they'd report 0 (count) or NaN (mean), conflating
    // missing data with real zero observations. A window of several spans
    // keeps its spans, its first one starting on the grid.
    const own = locked ? spansAt(locked.windows, p).slice() : Float64Array.of(timeStart, spans[p].timeEnd)
    own[0] = timeStart
    for (let i = 1; i < own.length; i += 2) own[i] = Math.min(own[i], participantEnds[p])
    const scope: Scope = {
      engine, stimulusId, participantId: pid,
      spans: own,
      aoiSelectionId: settings.aoiSelectionId,
    }
    const result = asShape(query(effInstance, scope), 'scalar-timeseries')
    if (!result || !result.timeline) {
      participants[p] = { id: pid, label, windows: [] }
      continue
    }

    const values = result.values
    const timeline = result.timeline
    let windows: EvolvingMetricsWindow[]

    if (windowUnit === 'fixations') {
      // Keep extract's filter in lock-step with the recipe's onFixation AND its
      // scope with the query's, or `timeline`'s indices address a different
      // sequence and every cell lands on the wrong fixation. The filter half is
      // the instance's resolved `no_aoi`.
      const seq = extractFixationSequence(engine, stimulusId, pid, {
        noAoi: resolveParams(metric.meta.params, instance.params).no_aoi,
        aoiSelectionId: settings.aoiSelectionId,
        spans: scope.spans,
      })
      // Strided step: the query emitted windows `stride` fixations apart.
      windows = fixationWindowSpans(
        timeline, values, seq.timestamps, seq.endTimestamps,
        window.windowSize, effStep, midOffsetFix,
      )
    } else {
      windows = timeWindowSpans(timeline, values, window.windowSize)
    }
    // Time windows come on the covered clock from the first start; fixation
    // windows sit on recording time, so on a covered axis they map through it.
    const anchor = spans[p].anchor
    if (covered && windowUnit === 'fixations') windows = windows.map(w => onCovered(w, own))
    else if (anchor !== 0) windows = windows.map(w => shiftWindow(w, anchor))
    for (const w of windows) {
      if (w.value < valueMin) valueMin = w.value
      if (w.value > valueMax) valueMax = w.value
    }

    participants[p] = { id: pid, label, windows }
  }

  if (!Number.isFinite(valueMin)) valueMin = 0
  if (valueMax <= valueMin) valueMax = valueMin + 1

  const timeline = locked && !covered ? eventLockedDomain(timelineMin, timelineMax) : timelineDomain(timelineMin, timelineMax)

  const xAxisLabel = getEvolvingMetricsXAxisLabel(windowLabel(window, windowUnit), settings, {
    used: numParticipants,
    leftOut: locked?.leftOut?.count ?? 0,
  })
  // Time-axis plot: the window is on x, so the y label takes the projection's
  // SLICE only: which AOI / type / matrix cell this series is, so two plots of
  // different AOIs never share a y label.
  const yAxisLabel = buildMetricLabel(instance, { projection: 'leaf' })

  return {
    participants,
    timeline,
    xAxisLabel,
    yAxisLabel,
    maxTime: timelineMax,
    valueMin,
    valueMax,
    ...(locked?.leftOut ? { leftOut: locked.leftOut } : {}),
    ...(covered && locked ? { joins: coveredJoins(locked.windows) } : {}),
  }
}

/** A window placed on covered time: each of its times mapped through the participant's spans (gaps left out). */
const onCovered = (w: EvolvingMetricsWindow, spans: Float64Array): EvolvingMetricsWindow => ({
  ...w,
  startMs: coveredTime(spans, w.startMs),
  endMs: coveredTime(spans, w.endMs),
  centerMs: coveredTime(spans, w.centerMs),
  windowStartMs: coveredTime(spans, w.windowStartMs),
  windowEndMs: coveredTime(spans, w.windowEndMs),
})

/** A window placed at its time from `anchor` (recording ms). */
const shiftWindow = (w: EvolvingMetricsWindow, anchor: number): EvolvingMetricsWindow => ({
  ...w,
  startMs: w.startMs - anchor,
  endMs: w.endMs - anchor,
  centerMs: w.centerMs - anchor,
  windowStartMs: w.windowStartMs - anchor,
  windowEndMs: w.windowEndMs - anchor,
})
