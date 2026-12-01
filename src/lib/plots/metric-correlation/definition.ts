import { deriveMetricCorrelationView } from './core/view'
import { definePlot } from '$lib/plots/definePlot'
import { stimulusParticipantsSubtitle } from '$lib/plots/shared'
import {
  METRIC_CORRELATION_CONTRACT,
  METRIC_CORRELATION_METHODS,
  METRIC_CORRELATION_VIEWS,
} from './const'
import type { MetricCorrelationSettings } from './types'

export const metricCorrelationDefinition = definePlot<
  'metricCorrelation',
  MetricCorrelationSettings
>({
  type: 'metricCorrelation',
  name: 'Metric Correlation',
  tagline: 'Correlations between metrics',
  group: 'metric',
  keywords: 'Spearman Pearson SPLOM scatterplot',
  paneSections: [
    'stimulus',
    'participants',
    // Entry-field override on the shared schema: this plot correlates 2+
    // metrics, so the section title is plural.
    { key: 'metric', props: { title: 'Metrics' } },
    {
      key: 'metricCorrelation:visualization',
      title: 'Visualization',
      stage: 'display',
      fields: [
        {
          kind: 'enum',
          key: 'view',
          label: 'View',
          options: METRIC_CORRELATION_VIEWS,
          default: 'heatmap',
        },
      ],
      // Short names in the collapsed header (the option labels are long).
      summary: ctx => {
        const view = ctx.common(s => s.view)
        return view.mixed ? 'Mixed' : view.value === 'heatmap' ? 'Heatmap' : 'SPLOM'
      },
    },
    {
      key: 'metricCorrelation:correlationMethod',
      title: 'Correlation method',
      stage: 'calculation',
      fields: [
        {
          kind: 'enum',
          key: 'correlationMethod',
          label: 'Coefficient',
          options: METRIC_CORRELATION_METHODS,
          default: 'spearman',
        },
      ],
    },
    'timelineRange',
    'aoi',
  ],
  view: { deriveView: deriveMetricCorrelationView },
  cursor: { stimulus: s => s.stimulusId },
  getSubtitle: stimulusParticipantsSubtitle,
  getDefaultSettings: (params = {}) => ({
    stimulusId: params.stimulusId ?? 0,
    hideEmptyParticipants: false,
    view: 'heatmap',
    correlationMethod: 'spearman',
    metricInstanceIds: [
      'absoluteTime-any',
      'visitCount-any',
      'visitDuration-any',
      'fixationCount-any',
      'fixationDuration-any',
      'timeToFirstFixation-any',
      'firstFixationDuration-any',
      'rqaRec',
      'rqaDet',
      'rqaLam',
    ],
  }),
  requireCapabilities: ['segmented'],
  consumesMetrics: METRIC_CORRELATION_CONTRACT,
})
