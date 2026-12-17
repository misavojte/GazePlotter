import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { definePlotView, plotView, type PlotViewContext } from '$lib/plots/definePlot'
import { getParticipantsIds, getParticipantsMaxEndTime } from '$lib/data/engine'
import { hasEventBound, lockedRows } from '$lib/plots/shared/timeRange'
import { columnBudgetForItem } from '$lib/plots/shared/displayBudget'
import { evolvingMetricsSceneKit } from './sceneKit'
import { getEvolvingMetricsData } from './transformer'
import type { EvolvingMetricsResult, EvolvingMetricsSettings } from '../types'

function computeEvolvingMetricsData(
  engine: DataEngine,
  settings: EvolvingMetricsSettings,
  ctx?: PlotViewContext
): EvolvingMetricsResult {
  const { stimulusId } = settings
  const range = hasEventBound(settings)
    ? { locked: lockedRows(engine, stimulusId, getParticipantsIds(engine, settings, stimulusId), settings) }
    : {
        timelineMin: settings.timelineStart ?? 0,
        timelineMax:
          (settings.timelineEnd ?? 0) > 0
            ? settings.timelineEnd!
            : getParticipantsMaxEndTime(engine, settings, stimulusId),
      }
  return getEvolvingMetricsData(engine, {
    ...settings,
    ...range,
    maxColumns: columnBudgetForItem(ctx?.itemWidth),
  })
}

export function evolvingMetricsInput(
  engine: DataEngine,
  settings: EvolvingMetricsSettings,
  ctx?: PlotViewContext
) {
  return { data: computeEvolvingMetricsData(engine, settings, ctx), settings }
}

export type EvolvingMetricsInput = ReturnType<typeof evolvingMetricsInput>

export const evolvingMetricsViewConfig = definePlotView({
  viewDependsOnWidth: true,
  displayKeys: ['presentation', 'colorScale'] as const satisfies readonly (keyof EvolvingMetricsSettings)[],
  compute: computeEvolvingMetricsData,
  dress: (_engine, data, settings) => plotView(evolvingMetricsSceneKit, { data, settings }),
})

export const deriveEvolvingMetricsView = evolvingMetricsViewConfig.deriveView
