import { PLOT_GREY } from '$lib/color/palettes'
import { stimulusAxis } from '$lib/plots/shared/distribution'
import { defineDistributionPlot, type StimulusSpanningSettings } from '$lib/plots/shared/distribution/plot'

export type StimulusComparisonSettings = StimulusSpanningSettings<'stimulus'>

/**
 * One distribution per stimulus: a metric that is one number per participant
 * and stimulus, compared across the stimuli of the plot's SELECTION. The fourth
 * comparison plot, and the only one whose categories are stimuli, so it has no
 * stimulus of its own.
 */
export const stimulusComparisonDefinition = defineDistributionPlot<'stimulusComparison', StimulusComparisonSettings>({
  type: 'stimulusComparison',
  name: 'Stimulus Comparison',
  tagline: 'A metric per stimulus across participants',
  group: 'metric',
  keywords: 'conditions tasks trials between stimuli summary',
  // One number per participant and stimulus. A single AOI, or a matrix summed
  // to one number, is a projection chosen on the metric.
  contract: { outputShape: 'scalar', windowing: 'forbidden', crossParticipant: 'distribution' },
  categoryOrder: { label: 'Stimulus order', value: 'stimulus' },
  selectionSection: 'stimuli',
  defaults: { metricInstanceIds: ['fixationDuration-any'] },
  requireCapabilities: ['segmented'],
  disclosures: {
    itemTooltipKey: 'Stimulus',
    cannotFitHints: ['Select fewer stimuli in Plot Settings > Stimuli'],
    emptyPlaceholder: {
      message: 'No stimuli to show.',
      steps: ['Pick another selection in Stimuli'],
    },
    ariaLabel: 'Stimulus comparison',
  },
  // Stimuli carry no colour of their own: one neutral fill, the order is the message.
  axis: (engine, settings) => stimulusAxis(engine, settings, PLOT_GREY[500]),
})
