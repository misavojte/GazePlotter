import { PLOT_GREY } from '$lib/color/palettes'
import { eventColumns } from '$lib/plots/shared/columns'
import { columnAxis } from '$lib/plots/shared/distribution'
import { defineDistributionPlot, type StimulusSpanningSettings } from '$lib/plots/shared/distribution/plot'

export type StimulusComparisonSettings = StimulusSpanningSettings<'stimulus'>

/**
 * One distribution per column: a metric that is one number per participant
 * and column, compared across the stimuli of the plot's SELECTION or across
 * lasting events of one stimulus (`ColumnSettings`). The fourth comparison plot,
 * and the only one whose categories are (stimulus, time range) pairs, so it
 * has no stimulus or range of its own.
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
  requires: ['eyeMovements'],
  // A stimulus column highlights its stimulus; an event column nothing (`ComparisonColumn.highlight`).
  highlights: ['stimulus'],
  disclosures: settings =>
    eventColumns(settings)
      ? {
          itemTooltipKey: 'Event',
          cannotFitHints: ['Select fewer events in Plot Settings > Stimuli'],
          emptyPlaceholder: {
            message: 'No lasting events to show on this stimulus.',
            steps: ['Pick another stimulus or event selection in Stimuli'],
          },
          ariaLabel: 'Event comparison',
        }
      : {
          itemTooltipKey: 'Stimulus',
          cannotFitHints: ['Select fewer stimuli in Plot Settings > Stimuli'],
          emptyPlaceholder: {
            message: 'No stimuli to show.',
            steps: ['Pick another selection in Stimuli'],
          },
          ariaLabel: 'Stimulus comparison',
        },
  // Columns carry no colour of their own: one neutral fill, the order is the message.
  axis: (engine, settings) => columnAxis(engine, settings, PLOT_GREY[500]),
})
