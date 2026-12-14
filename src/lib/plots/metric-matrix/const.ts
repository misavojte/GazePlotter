import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { PlotSubtitleParts } from '$lib/plots/definePlot'
import { buildMetricLabel, leftOutQualifier, participantScopeLabel, subtitleParts, type Sample } from '$lib/plots/shared'
import { type MetricInstance, type PlotMetricContract } from '$lib/metrics'
import type { MetricMatrixPlotSettings } from './types'

/**
 * The metric contract — ONE const, referenced by both the transformer
 * (`resolveMetric`) and `definition.consumesMetrics`, so the pane picker filter
 * and the value resolution can never disagree.
 *
 *   - `outputShape: 'scalar'`      one number per (participant, column).
 *   - `windowing: 'forbidden'`     a cell is a whole-recording scalar.
 *   - `crossParticipant`           `per-participant`: each cell is ONE
 *     participant via `query()`, so cross-participant `reduction` is inert.
 *   - `multiSelect: false`         a single metric drives the whole grid.
 */
export const METRIC_MATRIX_CONTRACT = {
  outputShape: 'scalar',
  windowing: 'forbidden',
  crossParticipant: 'per-participant',
  multiSelect: false,
} as const satisfies PlotMetricContract

export const METRIC_MATRIX_DEFAULTS = {
  yAxisTitle: 'Participant',
  /**
   * Default value ramp: a cool 3-stop sequential (BLUE). Intensive/proportion
   * metrics are non-negative and unipolar.
   */
  /**
   * Intensive default: per-participant normalised, so comparable across stimuli
   * on the shared scale (an extensive count would read a long stimulus uniformly
   * high from duration alone — see the extensive caveat).
   */
  defaultMetricId: 'fixationDuration-any',
} as const

/**
 * Colorbar title for the selected metric, in the shared IUPAC label grammar
 * (`"<quantity> / <unit> · <qualifier> · …"`) — the SAME grammar the transition
 * matrix and correlation legends use, so panel and figure agree and exports
 * self-document. The metric's own derived qualifiers (params, the summary
 * statistic, projection) trail behind, then the N when a column's range left
 * participants out — no editorial commentary.
 */
export function getMetricMatrixLegendTitle(
  instance: MetricInstance | null | undefined,
  samples: readonly Sample[] = []
): string {
  return buildMetricLabel(instance, {
    fallback: 'Metric value',
    projection: 'full',
    // Who the columns' ranges left out, per column at its bounds: `N = 28 to 30 of 30`.
    extra: [leftOutQualifier(samples)],
  })
}

/** The participants; what the columns' ranges left out is drawn in the legend's N. */
export function metricMatrixSubtitle(params: {
  item: { settings: MetricMatrixPlotSettings }
  engine: DataEngine
}): PlotSubtitleParts | undefined {
  const { engine, item: { settings } } = params
  return subtitleParts(
    ['Active participant selection', participantScopeLabel(engine, settings)]
  )
}
