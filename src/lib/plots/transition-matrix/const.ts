import { buildMetricLabel } from '$lib/plots/shared'
import { rangeQualifierOf, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import { leftOutQualifier, type LeftOut } from '$lib/data/engine/timeWindow'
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
 *   - `"No-AOI excluded"` discloses that the No-AOI (Outside) row/column is
 *     hidden: for normalised metrics the visible rows then exclude that mass
 *     and may not sum to 100%.
 *   - the time-range qualifier signals a sub-stimulus extent — the matrix has
 *     no time axis, so the range would otherwise be invisible.
 */
export function getLegendTitle(
  instance: MetricInstance | null | undefined,
  hideNoAoi = false,
  range: TimelineRangeSettings = {},
  leftOut?: LeftOut
): string {
  return buildMetricLabel(instance, {
    fallback: 'Transition value',
    projection: 'full',
    extra: [
      hideNoAoi && 'No-AOI excluded',
      rangeQualifierOf(range),
      leftOutQualifier(leftOut),
    ],
  })
}
