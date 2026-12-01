import { deriveEvolvingMetricsView } from './core/view'
import { commonIs, definePlot } from '$lib/plots/definePlot'
import { stimulusParticipantsSubtitle } from '$lib/plots/shared'
import type { EvolvingMetricsSettings } from './types'
import { lockEventOf } from '$lib/plots/shared/timeRange'

export const evolvingMetricsDefinition = definePlot<
  'evolvingMetrics',
  EvolvingMetricsSettings
>({
  type: 'evolvingMetrics',
  name: 'Metric Timeline',
  tagline: 'A metric over moving time windows',
  group: 'metric',
  keywords: 'moving window over time',
  paneSections: [
    'stimulus',
    'participants',
    'metric',
    {
      key: 'evolvingMetrics:visualization',
      title: 'Visualization',
      stage: 'display',
      fields: [
        {
          kind: 'enum',
          key: 'presentation',
          label: 'View',
          options: [
            { label: 'Heatmap', value: 'heatmap', detail: 'Rows of participants, colored by value' },
            { label: 'Overlay', value: 'overlay', detail: 'One line per participant over time' },
          ],
          default: 'heatmap',
          summary: true,
        },
        {
          kind: 'colorScale',
          key: 'colorScale',
          palette: 'ylorrd',
          showWhen: commonIs(s => s.presentation ?? 'heatmap', 'heatmap'),
        },
      ],
    },
    'timelineRange',
    'aoi',
  ],
  view: {
    deriveView: deriveEvolvingMetricsView,
    viewDependsOnWidth: true,
  },
  // x is absolute ms in both presentations, except locked on a start event
  // (time from each participant's own onset), which shares no ms.
  cursor: { time: s => (lockEventOf(s) ? null : s.stimulusId), stimulus: s => s.stimulusId },
  getSubtitle: stimulusParticipantsSubtitle,
  getDefaultSettings: (params = {}) => ({
    stimulusId: params.stimulusId ?? 0,
    hideEmptyParticipants: false,
    metricInstanceIds: ['avgFixationDuration-any-windowed'],
    timelineStart: 0,
    timelineEnd: 0,
  }),
  requireCapabilities: ['segmented'],
  consumesMetrics: {
    outputShape: 'scalar',
    windowing: 'required',
    crossParticipant: 'per-participant',
  },
})
