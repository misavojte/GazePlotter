import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { definePlotView, plotView, type PlotView, type PlotViewContext } from '$lib/plots/definePlot'
import { getRecordedParticipantsIds, getParticipantsMaxEndTime } from '$lib/data/engine'
import { hasEventBound, lockedRows } from '$lib/plots/shared/timeRange'
import { columnBudgetForItem } from '$lib/plots/shared/displayBudget'
import { resolvePickedInstance } from '$lib/plots/shared/metricResolver'
import { effectiveReduction, getMetric } from '$lib/metrics'
import { emptyAoiStreamResult, getAoiStreamPlotData, stackRefusalForSettings } from './transformer'
import { aoiStreamSceneKit } from './sceneKit'
import type { AoiStreamPlotResult, AoiStreamPlotSettings } from '../types'

/**
 * The timeline window from settings alone: the timeline sync merges the group
 * max into `timelineEnd` before deriving, so export never syncs.
 */
function resolveTimeline(
  engine: DataEngine,
  settings: AoiStreamPlotSettings
): { min: number; max: number } {
  const min = Math.max(0, settings.timelineStart ?? 0)
  if ((settings.timelineEnd ?? 0) > 0) return { min, max: settings.timelineEnd! }
  return { min, max: getParticipantsMaxEndTime(engine, settings, settings.stimulusId) }
}

/**
 * True while the timeline is fully auto (no set end): only then does it join
 * the timeline sync. An event range is never auto: its axis is the time from
 * the event.
 */
export function isAutoTimeline(settings: AoiStreamPlotSettings): boolean {
  return !hasEventBound(settings) && (settings.timelineEnd ?? 0) === 0
}

/** Alignment-independent metric query so switching layout (`alignment`) never re-runs `queryGroup`. */
function computeAoiStreamBase(
  engine: DataEngine,
  settings: AoiStreamPlotSettings,
  ctx?: PlotViewContext
): AoiStreamPlotResult {
  const maxColumns = columnBudgetForItem(ctx?.itemWidth)
  const { stimulusId } = settings
  const { min, max } = resolveTimeline(engine, settings)
  const range = hasEventBound(settings)
    ? { locked: lockedRows(engine, stimulusId, getRecordedParticipantsIds(engine, settings, stimulusId), settings) }
    : { timelineMin: min, timelineMax: max }
  return getAoiStreamPlotData(engine, { ...settings, ...range, maxColumns, alignment: 'ridgeline' })
}

function dressAoiStreamInput(
  engine: DataEngine,
  baseData: AoiStreamPlotResult,
  settings: AoiStreamPlotSettings
) {
  const refused = !baseData.refusal && engine.metadata ? stackRefusalForSettings(engine, settings) : null
  const data = refused ? emptyAoiStreamResult(refused) : baseData
  return {
    data,
    settings,
    /** Heatmap gradient `[min, max]` of this stimulus; `max === 0` means auto (data max). */
    colorValueRange: settings.stimuliColorValueRanges?.[settings.stimulusId] ?? [0, 0],
  }
}

/** What an AOI Timeline draws, screen and export; `ctx.itemWidth` drives the display budget. */
export function aoiStreamInput(
  engine: DataEngine,
  settings: AoiStreamPlotSettings,
  ctx?: PlotViewContext
) {
  const maxColumns = columnBudgetForItem(ctx?.itemWidth)
  const { stimulusId } = settings
  const { min, max } = resolveTimeline(engine, settings)
  const range = hasEventBound(settings)
    ? { locked: lockedRows(engine, stimulusId, getRecordedParticipantsIds(engine, settings, stimulusId), settings) }
    : { timelineMin: min, timelineMax: max }
  const data = getAoiStreamPlotData(engine, { ...settings, ...range, maxColumns })
  return {
    data,
    settings,
    colorValueRange: settings.stimuliColorValueRanges?.[settings.stimulusId] ?? [0, 0],
  }
}

/** Plus, on screen, a sync group's AoiStreamScale where it exceeds the plot's own. */
export type AoiStreamInput = ReturnType<typeof aoiStreamInput> & {
  groupMax?: number
  groupTopPeak?: number
}

/**
 * What the value-scale sync keys on: values compare only when the same measure
 * made them (metric, parameters, window, cross-participant reduction), which
 * fixes their unit and mode (ms or %, mean or sum). Absent when the plot draws
 * nothing or a set heatmap range wins over the auto one.
 */
export type AoiStreamMeta = { measure: readonly unknown[] } | undefined
export type AoiStreamView = PlotView<AoiStreamInput, AoiStreamMeta>

/** The measure tuple of `settings`' metric, or undefined when the plot offers no auto scale. */
function scaleMeta(engine: DataEngine, input: ReturnType<typeof aoiStreamInput>): AoiStreamMeta {
  const { data, settings, colorValueRange } = input
  if (data.binCount <= 0 || data.refusal) return undefined
  if (settings.alignment === 'heatmap' && (colorValueRange[0] !== 0 || colorValueRange[1] !== 0)) return undefined
  const instance = resolvePickedInstance(engine, settings.metricInstanceIds)
  const meta = instance && getMetric(instance.baseId)?.meta
  if (!instance || !meta) return undefined
  const { baseId, params, projection, reduction } = instance
  return { measure: [baseId, params, projection, effectiveReduction(meta, reduction)] }
}

export const aoiStreamViewConfig = definePlotView({
  viewDependsOnWidth: true,
  displayKeys: [
    'alignment',
    'ridgelineScale',
    'stimuliColorValueRanges',
    'colorScale',
    'belowMinColor',
    'aboveMaxColor',
  ] as const satisfies readonly (keyof AoiStreamPlotSettings)[],
  compute: computeAoiStreamBase,
  dress: (engine, baseData, settings): AoiStreamView => {
    const input = dressAoiStreamInput(engine, baseData, settings)
    return plotView(aoiStreamSceneKit, input, { meta: scaleMeta(engine, input) })
  },
})

export const deriveAoiStreamView = aoiStreamViewConfig.deriveView
