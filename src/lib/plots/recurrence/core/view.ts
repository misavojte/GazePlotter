import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { plotView } from '$lib/plots/definePlot'
import { collectRecurrenceData, computedMethod } from './collector'
import { buildHighlightMask } from './highlightMask'
import { recurrenceSceneKit } from './sceneKit'
import { resolveRange } from '$lib/data/engine/timeRange'
import { participantItemOf } from '$lib/data/engine/selectors/entitySelectors'
import { noRangePlaceholder, timeRangeOf } from '$lib/plots/shared/timeRange'
import { refusalPlaceholder } from '$lib/plots/shared/refusalPlaceholder'
import { aoiOverlaps, buildAoiSlots } from '$lib/metrics/core/aoiSlots'
import type { RecurrencePlotSettings } from '../types'

export function recurrenceInput(engine: DataEngine, settings: RecurrencePlotSettings) {
  const { highlight, masking, minLineLength, stimulusId, aoiSelectionId } = settings
  const window = resolveRange(engine, stimulusId, settings.participantId, timeRangeOf(settings))
  // Shown AOIs that share fixations on the stimulus: the AOI method refuses,
  // the spatial methods draw with neutral dots.
  const slots = buildAoiSlots(engine, stimulusId, aoiSelectionId)
  const overlaps = slots ? aoiOverlaps(slots) : new Uint32Array(0)
  const partition = overlaps.length === 0
  const refusal =
    !partition && computedMethod(settings, engine) === 'aoi'
      ? refusalPlaceholder({ engine, stimulusId, aoiSelectionId, refusal: { need: 'partition', overlaps } })
      : null
  const data = window.ok && !refusal ? collectRecurrenceData(engine, settings, window.spans, partition) : null
  return {
    data,
    settings,
    /** The participant item the plot's row counts for: what the cursor names. */
    participant: participantItemOf(engine, settings.participantId),
    /** The trial has no time window (an event it lacks): replaces the plot, naming why. */
    noRange: window.ok ? null : noRangePlaceholder(window.reason),
    highlightMask: data
      ? buildHighlightMask(data.matrix, data.fixationCount, highlight, masking, minLineLength)
      : null,
    /** Replaces the matrix: the AOI method on shown AOIs that share fixations. */
    refusal,
  }
}

export type RecurrenceInput = ReturnType<typeof recurrenceInput>

export const deriveRecurrenceView = (engine: DataEngine, settings: RecurrencePlotSettings) =>
  plotView(recurrenceSceneKit, recurrenceInput(engine, settings))
