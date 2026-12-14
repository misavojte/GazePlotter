import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { plotView, type PlotView } from '$lib/plots/definePlot'
import { getParticipantsIds } from '$lib/data/engine'
import { scarfKit } from './kit'
import { buildScarfTooltipContent } from './tooltip'
import { eventLocked, scarfDataMax, scarfRange, transformDataToScarfPlot } from './transformer'
import { lockedRows } from '$lib/plots/shared/timeRange'
import type { ScarfData, ScarfPlotSettings } from '../types'
import type { HighlightRef } from '$lib/data/highlightRef'

/**
 * The PLOT CURSOR's TIME scope: only 'absolute' x is elapsed ms — 'ordinal' is a
 * segment index and 'relative' a percent of each row's own session, so a shared
 * ms would be a lie in both, as it is on an axis locked on a start event (time
 * from each row's own onset). `null` keeps the plot out of BOTH directions,
 * which is why the kit carries no mode conditional.
 */
export const absoluteTimeScope = (settings: ScarfPlotSettings): number | null =>
  settings.timeline === 'absolute' && !settings.timelineStartEvent?.trim() ? settings.stimulusId : null

/**
 * True while the range is fully auto (no start, no end, no stimulus limits):
 * only then does the timeline sync. 'relative' is a fixed 0-100 scale; an
 * event range is never auto.
 */
export function isAutoRange(settings: ScarfPlotSettings): boolean {
  if (settings.timeline === 'relative' || eventLocked(settings)) return false
  const { start, end } = scarfRange(settings)
  return start <= 0 && end <= 0
}

/** The data's own extent on the x axis (segment count or end time); 0 for 'relative'. */
export function scarfOwnMax(engine: DataEngine, settings: ScarfPlotSettings): number {
  if (settings.timeline === 'relative') return 0
  const ids = getParticipantsIds(engine, settings, settings.stimulusId)
  return scarfDataMax(engine, settings.stimulusId, ids, settings.timeline === 'ordinal')
}

/** The scarf segments for the (drafted and synced) settings; null when metadata isn't ready. */
export function getScarfData(engine: DataEngine, settings: ScarfPlotSettings): ScarfData | null {
  if (!engine.metadata) return null
  const ids = getParticipantsIds(engine, settings, settings.stimulusId)
  return transformDataToScarfPlot(
    engine,
    settings.stimulusId,
    ids,
    settings,
    eventLocked(settings) ? lockedRows(engine, settings.stimulusId, ids, settings) : undefined
  )
}

/** What a scarf draws, screen and export; null when metadata isn't ready. */
export function scarfInput(engine: DataEngine, settings: ScarfPlotSettings) {
  const data = getScarfData(engine, settings)
  return (
    data && {
      data,
      settings,
      /** The data's own x extent, before any range or sync: a released pan ending at or past it commits auto. */
      dataMax: scarfOwnMax(engine, settings),
      getTooltipContent: (participantId: number, segmentOrderId: number, drawnAs: string) =>
        buildScarfTooltipContent(engine, settings.stimulusId, settings.aoiSelectionId, participantId, segmentOrderId, drawnAs),
    }
  )
}

/** Plus `highlights`, which the platform merges in (`view.viewOnly`). */
export type ScarfInput = NonNullable<ReturnType<typeof scarfInput>> & {
  highlights?: readonly HighlightRef[]
}
export type ScarfView = PlotView<ScarfInput>

export function deriveScarfView(engine: DataEngine, settings: ScarfPlotSettings): ScarfView | null {
  const input = scarfInput(engine, settings)
  return input && plotView(scarfKit, input)
}
