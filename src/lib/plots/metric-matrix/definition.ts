import { deriveMetricMatrixView } from './core/view'
import { definePlot } from '$lib/plots/definePlot'
import { paletteScale } from '$lib/color/scale'
import { OUT_OF_BOUNDS_DEFAULTS, outOfBoundsFields } from '$lib/plots/shared/outOfBounds'
import { COLUMN_DEFAULTS, COLUMN_RANGE_SECTION } from '$lib/plots/shared/columns'
import {
  METRIC_MATRIX_CONTRACT,
  METRIC_MATRIX_DEFAULTS,
  metricMatrixSubtitle,
} from './const'
import type { MetricMatrixPlotSettings } from './types'

/**
 * Metric Matrix — participants (rows) × stimuli (columns), each cell one scalar
 * metric value, with no-data / not-usable cells rendered visually distinct from
 * low values. The un-reduced, per-participant consumer of a scalar instance: a
 * researcher scans the whole grid to see which recordings are trustworthy.
 * Draws through the shared matrix scene kit; no figure of its own.
 */
export const metricMatrixDefinition = definePlot<
  'metricMatrix',
  MetricMatrixPlotSettings
>({
  type: 'metricMatrix',
  name: 'Metric Matrix',
  tagline: 'Metric per participant × stimulus',
  group: 'metric',
  keywords: 'participants stimuli grid',
  paneSections: [
    'stimuli',
    COLUMN_RANGE_SECTION,
    'participants',
    'metric',
    {
      key: 'metricMatrix:visualization',
      title: 'Visualization',
      stage: 'display',
      fields: [
        {
          kind: 'scaleRange',
          key: 'scaleRange',
        },
        {
          kind: 'colorScale',
          key: 'colorScale',
          palette: 'ylorrd',
        },
        ...outOfBoundsFields({ range: (s: { scaleRange: readonly number[] }) => s.scaleRange }),
      ],
    },
  ],
  view: { deriveView: deriveMetricMatrixView },
  // Rows are participants: an identity cursor across stimuli, no time axis.
  cursor: {},
  getSubtitle: metricMatrixSubtitle,
  getDefaultSettings: (params = {}) => ({
    hideEmptyParticipants: false,
    metricInstanceIds: [METRIC_MATRIX_DEFAULTS.defaultMetricId],
    colorScale: paletteScale('ylorrd'),
    // `0 = Auto`; the scaleRange field writes an explicit [min, max] here. Must
    // be materialised (the scaleRange field carries no self-default) or
    // registration throws for the whole registry.
    scaleRange: [0, 0],
    ...OUT_OF_BOUNDS_DEFAULTS,
    ...COLUMN_DEFAULTS,
  }),
  requires: ['eyeMovements'],
  consumesMetrics: METRIC_MATRIX_CONTRACT,
})
