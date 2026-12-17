import { getNumberOfFixations, getParticipantsIds, resolveEventSelectionNames } from '$lib/data/engine'
import { eventGroups } from '$lib/metrics'
import { distributionParticipants, entitySlots } from '$lib/plots/shared/distribution'
import {
  defineDistributionPlot,
  type DistributionPlotSettings,
} from '$lib/plots/shared/distribution/plot'
import { highlightRef } from '$lib/data/highlightRef'
import { reconcileHighlights } from '$lib/plots/shared/highlightReconcile'

export type EventComparisonSettings = DistributionPlotSettings<'channel'> & {
  /** Per-plot event SELECTION id; unset/0 = all channels. */
  eventSelectionId?: number
}

/**
 * One distribution per event channel, narrowed by the plot's event SELECTION.
 * Gated on the `event` capability alone: it reads no gaze segments, so an
 * event-only dataset gets this plot as its native visualization.
 */
export const eventComparisonDefinition = defineDistributionPlot<
  'eventComparison',
  EventComparisonSettings
>({
  type: 'eventComparison',
  name: 'Event Comparison',
  tagline: 'A metric per event',
  group: 'metric',
  keywords: 'events markers tasks intervals',
  // The metric IS the per-channel vector, drawn whole; single channels are a
  // `pick-event` projection on scalar plots.
  contract: { outputShape: 'event-vector', windowing: 'forbidden', crossParticipant: 'distribution' },
  categoryOrder: { label: 'Event order', value: 'channel' },
  selectionSection: 'event',
  defaults: { metricInstanceIds: ['eventDuration'] },
  requires: ['events'],
  highlights: ['event'],
  onCommand: reconcileHighlights<EventComparisonSettings>((engine, s) =>
    eventGroups(engine, s.stimulusId).map(g => highlightRef('event', g.id))
  ),
  disclosures: () => ({
    itemTooltipKey: 'Event',
    cannotFitHints: ['Select fewer events in Plot Settings > Events'],
    emptyPlaceholder: {
      message: 'No events to show on this stimulus.',
      steps: ['Pick another Stimulus or a selection in Events'],
    },
  }),
  // Canonical `eventGroups` order, the vectors' index order, so each merge keeps
  // its slot; narrowed by the same name resolution as the scarf overlay.
  axis: (engine, settings) => {
    const axis = eventGroups(engine, settings.stimulusId).map((g, slot) => ({ ...g, slot }))
    const names = resolveEventSelectionNames(engine, settings.eventSelectionId)
    const kept = names ? axis.filter(g => names.has(g.name)) : axis
    // Recorded here means gaze or any event: event-only data has no fixations.
    const { stimulusId } = settings
    const recorded = getParticipantsIds(engine, settings, stimulusId).filter(
      p => getNumberOfFixations(engine, stimulusId, p) > 0 || axis.some(g => (engine.events?.occurrences(stimulusId, g.id, p).length ?? 0) > 0)
    )
    return { slots: entitySlots('event', kept), ...distributionParticipants(engine, settings, recorded) }
  },
})
