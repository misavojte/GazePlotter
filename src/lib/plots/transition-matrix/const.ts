import { buildMetricLabel, leftOutQualifier, type Sample } from '$lib/plots/shared'
import { rangeQualifierOf, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import type { MetricInstance } from '$lib/metrics'

export const TRANSITION_MATRIX_DEFAULTS = {
  xLabel: 'To AOI',
  yLabel: 'From AOI',
} as const

/**
 * Colorbar title for the selected metric, in the shared label grammar:
 * `"<quantity> / <unit> · <qualifier> · …"`. The quantity + unit come from the
 * instance/metric; the instance's derived param qualifiers (mode, k-step, …)
 * and the plot-level facts trail as mid-dot qualifiers — never brackets or
 * parentheticals, and always derived so a rename can't drop them.
 *
 *   - `"AOIs only"` discloses that "AOIs only" hid the No AOI and Outside the
 *     stimulus rows and columns the result carries: for normalised metrics
 *     the visible rows then exclude that mass and may not sum to 100%.
 *   - the time-range qualifier signals a sub-stimulus extent — the matrix has
 *     no time axis, so the range would otherwise be invisible; beside it, the
 *     N the range left (`N = 28 of 30`) when it left participants out.
 */
export function getLegendTitle(
  instance: MetricInstance | null | undefined,
  hidEntries = false,
  range: TimelineRangeSettings = {},
  sample?: Sample
): string {
  return buildMetricLabel(instance, {
    fallback: 'Transition value',
    projection: 'full',
    extra: [
      hidEntries && 'AOIs only',
      rangeQualifierOf(range),
      sample && leftOutQualifier([sample]),
    ],
  })
}
