import { getMetric, type MetricInstance } from '$lib/metrics'
import type { PlotPlaceholderContent } from '$lib/plots/shared/placeholderContent'
import type { TimelineDomain } from '$lib/plots/shared/timelineUtils'
import { getDistributionAxisLabel } from '../labels'
import type { CategoryDistribution, DistributionResult, StatisticalOverlayType } from '../types'
import { noRangePlaceholder, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'

/**
 * What the beeswarm draws: one row per category slot, every individual value its own dot along the
 * value axis, an overlay statistic over it, or a plain proportional bar for a rate metric. The
 * per-plot vocabulary (tooltip noun, fit hints, empty card, aria label) arrives here; nothing in the
 * kit speaks one consumer's language by default. Highlights are not input: the kit reads them from
 * its state.
 */
export interface BeeswarmInput {
  data: CategoryDistribution[]
  timeline: TimelineDomain
  axisLabel: string
  orientation: 'horizontal' | 'vertical'
  statisticalOverlay?: StatisticalOverlayType
  /** Why no metric draws (see `DistributionResult.refusal`); said before anything else. */
  refusal?: PlotPlaceholderContent | null
  /** No participant in the selection is on this stimulus. */
  noParticipants?: boolean
  proportion?: boolean
  /** The metric's unit, trailing every value in the tooltip; '' for none. */
  unit?: string
  /** What a category slot is: the tooltip's first row key. */
  itemTooltipKey?: string
  /** How to make the figure fit, listed in the cannot-fit text. */
  cannotFitHints?: string[]
  /** What to say when the category axis is empty. */
  emptyPlaceholder?: PlotPlaceholderContent
  /** Why nobody has a time window (an event range): said before any plot's own empty text. */
  noRange?: PlotPlaceholderContent
  /** How a screen reader names the figure. */
  ariaLabel?: string
}

/** The settings this view reads, declared here so the shared layer depends on no consumer's settings type. */
export interface BeeswarmViewSettings extends TimelineRangeSettings {
  statisticalOverlay: StatisticalOverlayType
  orientation: 'vertical' | 'horizontal'
}

/**
 * THE input every beeswarm plot renders with. Load-bearing: a PROPORTION
 * metric suppresses the overlay in the axis label, since it renders as plain
 * proportional bars and the label must not claim a mean ± CI / SD / boxplot
 * statistic that isn't drawn. `extras` carries the per-plot disclosure strings
 * and is spread last.
 */
export function buildBeeswarmInput(
  result: DistributionResult,
  resolvedInstance: MetricInstance | null | undefined,
  settings: BeeswarmViewSettings,
  extras?: Partial<BeeswarmInput>
): BeeswarmInput {
  return {
    data: result.data,
    timeline: result.timeline,
    axisLabel: getDistributionAxisLabel(
      resolvedInstance,
      settings,
      result.proportion ? 'none' : settings.statisticalOverlay,
      result.samples ?? []
    ),
    orientation: settings.orientation,
    statisticalOverlay: settings.statisticalOverlay,
    refusal: result.refusal ?? null,
    noParticipants: result.noParticipants ?? false,
    ...(result.noParticipants && result.leftOut
      ? { noRange: noRangePlaceholder(result.leftOut.reason) }
      : {}),
    proportion: result.proportion ?? false,
    unit: resolvedInstance ? (getMetric(resolvedInstance.baseId)?.meta.unit ?? '') : '',
    ...extras,
  }
}
