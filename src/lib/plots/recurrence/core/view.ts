import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { plotView } from '$lib/plots/definePlot'
import { aoiInEveryFixationPlaceholder, collectRecurrenceData } from './collector'
import { buildHighlightMask } from './highlightMask'
import { recurrenceKit } from './kit'
import { resolveTimeWindow } from '$lib/data/engine/timeWindow'
import { noWindowPlaceholder, timeRangeOf } from '$lib/plots/shared/timeRange'
import type { RecurrencePlotSettings } from '../types'

export function recurrenceInput(engine: DataEngine, settings: RecurrencePlotSettings) {
  const { highlight, masking, minLineLength } = settings
  const window = resolveTimeWindow(engine, settings.stimulusId, settings.participantId, timeRangeOf(settings))
  const data = window.ok ? collectRecurrenceData(engine, settings, window) : null
  return {
    data,
    settings,
    /** The trial has no time window (an event it lacks): replaces the plot, naming why. */
    noWindow: window.ok ? null : noWindowPlaceholder(window.reason),
    highlightMask: data
      ? buildHighlightMask(data.matrix, data.fixationCount, highlight, masking, minLineLength)
      : null,
    /** Replaces the matrix when it carries no information (an AOI in every fixation). */
    warning: data
      ? aoiInEveryFixationPlaceholder(data.aoisInEveryFixation, engine.capabilities.spatial)
      : null,
  }
}

export type RecurrenceInput = ReturnType<typeof recurrenceInput>

export const deriveRecurrenceView = (engine: DataEngine, settings: RecurrencePlotSettings) =>
  plotView(recurrenceKit, recurrenceInput(engine, settings))
