import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { plotView, type PlotViewContext } from '$lib/plots/definePlot'
import { getParticipantsIds, getParticipantsMaxEndTime } from '$lib/data/engine'
import { hasEventBound, lockedRows } from '$lib/plots/shared/timeRange'
import { resolveColumnBudget } from '$lib/plots/shared/displayBudget'
import { calculatePlotWidthPx } from '$lib/plots/shared/plotSizeUtility'
import { DEFAULT_GRID_CONFIG } from '$lib/workspace/grid/const'
import { evolvingMetricsSceneKit } from './sceneKit'
import { getEvolvingMetricsData } from './transformer'
import type { EvolvingMetricsSettings } from '../types'

/**
 * What a Metric Timeline draws, screen and export. The display budget comes
 * from the plot's on-screen width (`ctx.itemWidth`), so only ~one window per
 * pixel is evaluated and drawn.
 */
export function evolvingMetricsInput(
  engine: DataEngine,
  settings: EvolvingMetricsSettings,
  ctx?: PlotViewContext
) {
  const { stimulusId } = settings
  const plotWidthPx =
    ctx && ctx.itemWidth > 0 ? calculatePlotWidthPx(ctx.itemWidth, DEFAULT_GRID_CONFIG) : undefined
  // An event range locks the rows on it; its axis comes from their windows.
  const range = hasEventBound(settings)
    ? { locked: lockedRows(engine, stimulusId, getParticipantsIds(engine, settings, stimulusId), settings) }
    : {
        timelineMin: settings.timelineStart ?? 0,
        timelineMax:
          (settings.timelineEnd ?? 0) > 0
            ? settings.timelineEnd!
            : getParticipantsMaxEndTime(engine, settings, stimulusId),
      }
  const data = getEvolvingMetricsData(engine, {
    ...settings,
    ...range,
    maxColumns: resolveColumnBudget(plotWidthPx),
  })
  return { data, settings }
}

export type EvolvingMetricsInput = ReturnType<typeof evolvingMetricsInput>

export const deriveEvolvingMetricsView = (
  engine: DataEngine,
  settings: EvolvingMetricsSettings,
  ctx?: PlotViewContext
) => plotView(evolvingMetricsSceneKit, evolvingMetricsInput(engine, settings, ctx))
