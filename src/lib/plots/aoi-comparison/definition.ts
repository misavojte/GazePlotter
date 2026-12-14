import { getAois } from '$lib/data/engine'
import { distributionParticipants, entitySlots } from '$lib/plots/shared/distribution'
import {
  defineDistributionPlot,
  type DistributionPlotSettings,
} from '$lib/plots/shared/distribution/plot'
import { aoiLayerHighlights, reconcileHighlights } from '$lib/plots/shared/highlightReconcile'
import { buildAoiSlots, nonAoiEntries } from '$lib/metrics/core/aoiSlots'

export type AoiComparisonSettings = DistributionPlotSettings<'aoi'> & {
  /** Per-plot AOI SELECTION id; unset/0 = all AOIs. */
  aoiSelectionId?: number
  hideNoAoi?: boolean
}


/** One distribution per AOI of the plot's AOI SELECTION, plus No AOI and Outside the stimulus. */
export const aoiComparisonDefinition = defineDistributionPlot<
  'aoiComparison',
  AoiComparisonSettings
>({
  type: 'aoiComparison',
  name: 'AOI Comparison',
  tagline: 'A metric per AOI across participants',
  group: 'metric',
  keywords: 'dwell time TTFF time to first fixation visits',
  // The metric IS the per-AOI vector, drawn whole; single AOIs are a `pick-aoi`
  // projection on scalar plots.
  contract: { outputShape: 'aoi-vector', windowing: 'forbidden', crossParticipant: 'distribution' },
  categoryOrder: { label: 'AOI order', value: 'aoi' },
  selectionSection: 'aoi',
  defaults: { metricInstanceIds: ['absoluteTime'], hideNoAoi: false },
  requires: ['eyeMovements'],
  syncValueAxis: true,
  highlights: ['aoi'],
  onCommand: reconcileHighlights<AoiComparisonSettings>((engine, s) => aoiLayerHighlights(engine, s.stimulusId)),
  disclosures: () => ({
    itemTooltipKey: 'AOI',
    cannotFitHints: ['Join some AOIs in Prepare'],
    emptyPlaceholder: {
      message: 'No AOIs to show on this stimulus.',
      steps: ['Pick another Stimulus or a selection in Areas of Interest'],
    },
    ariaLabel: 'AOI metrics visualization',
  }),
  // Slot indices are the vector indices (the metric's slot layout), never a renumbering.
  axis: (engine, settings) => {
    const meta = engine.metadata
    if (!meta) throw new Error('No metadata found')
    const aois = getAois(engine, settings.stimulusId, settings.aoiSelectionId)
    const layout = buildAoiSlots(engine, settings.stimulusId, settings.aoiSelectionId)
    const entries = layout ? nonAoiEntries(meta, layout, settings.hideNoAoi ?? false) : []
    const slots = entitySlots('aoi', [...aois.map((aoi, slot) => ({ ...aoi, slot })), ...entries])
    return { slots, ...distributionParticipants(engine, settings) }
  },
})
