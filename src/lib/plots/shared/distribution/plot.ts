import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { DataCapabilityRequirements, ParticipantScope } from '$lib/data/types'
import type { PlotMetricContract } from '$lib/metrics'
import { definePlot, type PlotDefinition, type PlotSyncSpec } from '$lib/plots/definePlot'
import type { PlotGroup } from '$lib/plots/groups'
import { participantScopeLabel, stimulusParticipantsSubtitle, subtitleParts } from '$lib/plots/shared/subtitles'
import { timelineDomain } from '$lib/plots/shared/timelineUtils'
import type { PlotHighlightSpec } from '$lib/plots/shared/highlightLink'
import { collectDistribution } from './collect'
import type { TimelineRangeSettings } from '$lib/plots/shared/timeRange'
import { deriveDistributionFigure, type DistributionDisclosures, type DistributionView } from './figure'
import { distributionDefaults, distributionVisualizationSection } from './paneSection'
import type { DistributionAxis, DistributionResult, StatisticalOverlayType } from './types'

/** The settings of a comparison plot whose categories are stimuli: it has no stimulus of its own. */
export type StimulusSpanningSettings<TOrder extends string = string> = Omit<
  DistributionPlotSettings<TOrder>,
  'stimulusId' | keyof TimelineRangeSettings
> & {
  /** Per-plot stimulus SELECTION id; unset/0 = all stimuli. */
  stimulusSelectionId?: number
}

/** The settings every comparison plot of one stimulus stores; `TOrder` is its category-order value. */
export type DistributionPlotSettings<TOrder extends string = string> = ParticipantScope & TimelineRangeSettings & {
  stimulusId: number
  /** Metric-library reference; an array (0 or 1 long) so persistence matches multi-select plots. */
  metricInstanceIds: string[]
  orientation: 'vertical' | 'horizontal'
  orderBy: 'value' | TOrder
  orderDirection: 'asc' | 'desc'
  scaleRange: [number, number]
  statisticalOverlay: StatisticalOverlayType
  /** Highlighted slots by their axis `id`; a row label toggles its own. */
  highlights?: string[]
}

/** What the data side reads: everything but the figure's orientation. */
export type DistributionDataSettings<S> = Omit<S, 'orientation'>

/** What one comparison plot contributes; everything else is shared, so they cannot drift. */
export interface DistributionPlotSpec<TType extends string, S extends DistributionPlotSettings | StimulusSpanningSettings> {
  type: TType
  name: string
  tagline: string
  group: PlotGroup
  keywords?: string
  /** Admits the vector instances this plot draws whole, one distribution per slot. */
  contract: PlotMetricContract
  /** The category axis in drawn order, narrowed by the selection; built once a metric resolved. */
  axis: (engine: DataEngine, settings: DistributionDataSettings<S>) => DistributionAxis
  disclosures: DistributionDisclosures
  /** The plot's own order option, e.g. `{ label: 'AOI order', value: 'aoi' }`; also the default order. */
  categoryOrder: { label: string; value: Exclude<S['orderBy'], 'value'> }
  /**
   * The shared pane section that narrows the axis. `'stimuli'` makes the
   * categories stimuli: the plot then has no stimulus or time range of its own.
   */
  selectionSection: 'aoi' | 'eyeMovement' | 'event' | 'stimuli'
  /** Settings beyond the shared defaults; at least the default metric. */
  defaults: Partial<S> & { metricInstanceIds: string[] }
  requireCapabilities: DataCapabilityRequirements
  /** Share the value axis with same-type, same-metric, same-size plots on screen. */
  syncValueAxis?: boolean
  /** Maps the slot ids to the entities other plots highlight (`prefixedHighlights`); unset keeps them to this plot. */
  highlights?: PlotHighlightSpec<S>
  /** Drops highlights of stimulus-scoped slots that no longer exist. */
  onCommand?: PlotDefinition<TType, S>['onCommand']
}

export type DistributionPlotDefinition<TType extends string, S> = PlotDefinition<TType, S, DistributionView> & {
  /** The distribution data without the figure. */
  collect: (engine: DataEngine, settings: DistributionDataSettings<S>) => DistributionResult
}

/**
 * The value-axis sync, keyed on (type, metric instance, grid size). The type is
 * in the key because different comparison plots count different things per
 * slot. A user-set `scaleRange` opts out.
 */
function valueAxisSync<S extends DistributionPlotSettings | StimulusSpanningSettings>(): PlotSyncSpec<S, DistributionView> {
  return {
    channel: 'distribution-value-axis',
    offer: ({ settings, view, item }) => {
      const meta = view?.meta
      if (!meta || meta.syncKey === null) return null
      const [min, max] = settings.scaleRange ?? [0, 0]
      if (min !== 0 || max !== 0) return null
      return { key: [item.type, meta.syncKey, item.w, item.h], own: meta.dataMax }
    },
    input: (view, max) => ({ timeline: timelineDomain(view.input.timeline.minValue, max) }),
  }
}

/** A comparison plot: one distribution per category slot of a vector metric. */
export function defineDistributionPlot<TType extends string, S extends DistributionPlotSettings | StimulusSpanningSettings>(
  spec: DistributionPlotSpec<TType, S>
): DistributionPlotDefinition<TType, S> {
  const spanning = spec.selectionSection === 'stimuli'
  const visualization = distributionVisualizationSection({
    key: `${spec.type}:visualization`,
    categoryOrder: spec.categoryOrder,
  })
  const collect = (engine: DataEngine, settings: DistributionDataSettings<S>) =>
    collectDistribution({
      engine,
      contract: spec.contract,
      settings,
      axis: () => spec.axis(engine, settings),
    })

  const definition = definePlot<TType, S, DistributionView>({
    type: spec.type,
    name: spec.name,
    tagline: spec.tagline,
    group: spec.group,
    keywords: spec.keywords,
    paneSections: spanning
      ? ['participants', 'stimuli', 'metric', visualization]
      : ['stimulus', 'participants', 'metric', visualization, 'timelineRange', spec.selectionSection],
    view: {
      deriveView: (engine, settings) =>
        deriveDistributionFigure(engine, collect(engine, settings), settings, spec.disclosures),
      viewOnly: { settings: ['highlights'], input: s => ({ highlights: s.highlights ?? [] }) },
    },
    ...(spec.highlights ? { highlights: spec.highlights } : {}),
    ...(spec.onCommand ? { onCommand: spec.onCommand } : {}),
    ...(spec.syncValueAxis ? { sync: [valueAxisSync<S>()] } : {}),
    getSubtitle: spanning
      ? ({ item, engine }) => subtitleParts(['Active participant selection', participantScopeLabel(engine, item.settings)])
      : (stimulusParticipantsSubtitle as PlotDefinition<TType, S>['getSubtitle']),
    getDefaultSettings: (params = {}) => {
      const { stimulusId, timelineStart, timelineEnd, ...shared } = distributionDefaults(params)
      const settings = {
        ...(spanning ? shared : { ...shared, stimulusId, timelineStart, timelineEnd }),
        orderBy: spec.categoryOrder.value,
        ...spec.defaults,
      }
      return settings as unknown as S
    },
    requireCapabilities: spec.requireCapabilities,
    consumesMetrics: spec.contract,
  })

  return { ...definition, collect }
}
