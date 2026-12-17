import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { definePlotView, plotView } from '$lib/plots/definePlot'
import { collectBaseRecurrenceData, computedMethod, type BaseRecurrenceData } from './collector'
import { buildHighlightMask } from './highlightMask'
import { recurrenceSceneKit } from './sceneKit'
import { resolveRange } from '$lib/data/engine/timeRange'
import { participantItemOf } from '$lib/data/engine/selectors/entitySelectors'
import { noRangePlaceholder, timeRangeOf } from '$lib/plots/shared/timeRange'
import { refusalPlaceholder } from '$lib/plots/shared/refusalPlaceholder'
import { aoiOverlaps, buildAoiSlots } from '$lib/metrics/core/aoiSlots'
import { memoKeyed } from '$lib/shared/memo'
import { RECURRENCE_HIGHLIGHTS, RECURRENCE_MASKINGS } from '../const'
import type { PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import type { RecurrenceData, RecurrenceHighlight, RecurrenceMasking, RecurrencePlotSettings } from '../types'

interface ComputedRecurrence {
  baseData: BaseRecurrenceData | null
  participant: number
  noRange: PlotPlaceholderContent | null
  refusal: PlotPlaceholderContent | null
}

/** Recent highlight masks per matrix, keyed by highlight and masking (as option indexes) and minimum line length. */
const highlightMaskCache = memoKeyed<Uint8Array, Uint8Array | null>(8)

const maskKey = (highlight: RecurrenceHighlight, masking: RecurrenceMasking, minLineLength: number): Float64Array =>
  Float64Array.of(
    RECURRENCE_HIGHLIGHTS.findIndex(o => o.value === highlight),
    RECURRENCE_MASKINGS.findIndex(o => o.value === masking),
    minLineLength
  )

function computeRecurrence(engine: DataEngine, settings: RecurrencePlotSettings): ComputedRecurrence {
  const { stimulusId, aoiSelectionId } = settings
  const window = resolveRange(engine, stimulusId, settings.participantId, timeRangeOf(settings))
  const slots = buildAoiSlots(engine, stimulusId, aoiSelectionId)
  const overlaps = slots ? aoiOverlaps(slots) : new Uint32Array(0)
  const partition = overlaps.length === 0
  const refusal =
    !partition && computedMethod(settings, engine) === 'aoi'
      ? refusalPlaceholder({ engine, stimulusId, aoiSelectionId, refusal: { need: 'partition', overlaps } })
      : null
  const baseData = window.ok && !refusal ? collectBaseRecurrenceData(engine, settings, window.spans, partition) : null
  return {
    baseData,
    participant: participantItemOf(engine, settings.participantId),
    noRange: window.ok ? null : noRangePlaceholder(window.reason),
    refusal,
  }
}

function dressRecurrenceInput(computed: ComputedRecurrence, settings: RecurrencePlotSettings) {
  const { baseData, participant, noRange, refusal } = computed
  const { highlight, masking, minLineLength, showDuration } = settings
  const data: RecurrenceData | null = baseData ? { ...baseData, showDuration } : null
  const highlightMask = baseData
    ? highlightMaskCache(baseData.matrix, maskKey(highlight, masking, minLineLength), () =>
        buildHighlightMask(baseData.matrix, baseData.fixationCount, highlight, masking, minLineLength)
      )
    : null
  return {
    data,
    settings,
    /** The participant item the plot's row counts for: what the cursor names. */
    participant,
    /** The trial has no time window (an event it lacks): replaces the plot, naming why. */
    noRange,
    highlightMask,
    /** Replaces the matrix: the AOI method on shown AOIs that share fixations. */
    refusal,
  }
}

export function recurrenceInput(engine: DataEngine, settings: RecurrencePlotSettings) {
  return dressRecurrenceInput(computeRecurrence(engine, settings), settings)
}

export type RecurrenceInput = ReturnType<typeof recurrenceInput>

export const recurrenceViewConfig = definePlotView({
  displayKeys: [
    'showDuration',
    'highlight',
    'masking',
    'minLineLength',
  ] as const satisfies readonly (keyof RecurrencePlotSettings)[],
  compute: computeRecurrence,
  dress: (_engine, computed, settings) => plotView(recurrenceSceneKit, dressRecurrenceInput(computed, settings)),
})

export const deriveRecurrenceView = recurrenceViewConfig.deriveView
