import { deriveAoiStreamView, isAutoTimeline, type AoiStreamView } from './core/view'
import { ownScaleMax } from './core/layout'
import { listEntries } from './core/transformer'
import { commonIs, definePlot } from '$lib/plots/definePlot'
import { stimulusParticipantsSubtitle } from '$lib/plots/shared'
// Called at definition time: import the module, not the barrel, which the
// registry -> shared sections -> registry cycle leaves half-initialised.
import { aoiLayerHighlights, reconcileHighlights } from '$lib/plots/shared/highlightReconcile'
import { OUT_OF_BOUNDS_COLORS, outOfBoundsFields } from '$lib/plots/shared/outOfBounds'
import { getParticipantsMaxEndTime } from '$lib/data/engine'
import { RIDGELINE_SCALE } from './const'
import type { AoiStreamPlotSettings } from './types'
import { lockEventOf } from '$lib/plots/shared/timeRange'

// Mode-gated sub-controls hide while `alignment` diverges across a bulk
// selection — one plot's mode-specific options are meaningless for a mixed set.
const alignmentIs = (mode: string) => commonIs(s => s.alignment ?? 'stream', mode)


/** The plot's comparison group: one width, a fully auto timeline. */
const timelineGroup = (settings: AoiStreamPlotSettings, item: { w: number }) =>
  isAutoTimeline(settings) ? [item.w] : null

/**
 * The value-scale group within it: one alignment and one measure
 * (`AoiStreamMeta`). `settings` are the plot's own: the view's carry the
 * synced timeline end.
 */
const scaleGroup = (settings: AoiStreamPlotSettings, view: AoiStreamView | null, item: { w: number }) => {
  const key = timelineGroup(settings, item)
  const meta = view?.meta
  return key && meta ? [...key, settings.alignment ?? 'stream', meta.measure] : null
}

export const aoiStreamPlotDefinition = definePlot<
  'aoiStreamPlot',
  AoiStreamPlotSettings,
  AoiStreamView
>({
  type: 'aoiStreamPlot',
  name: 'AOI Timeline',
  tagline: 'AOI metric over time bins',
  group: 'metric',
  keywords: 'stream ridgeline over time',
  paneSections: [
    'stimulus',
    'timelineRange',
    'participants',
    'metric',
    {
      key: 'aoiStreamPlot:visualization',
      title: 'Visualization',
      stage: 'display',
      fields: [
        {
          kind: 'enum',
          key: 'alignment',
          label: 'Layout',
          options: [
            { label: 'Stream', value: 'stream', detail: 'Stacked around a centered baseline' },
            { label: 'Distribution', value: 'distribution', detail: 'Stacked on a zero baseline' },
            { label: 'Ridgeline', value: 'ridgeline', detail: 'One curve per AOI, offset' },
            { label: 'Heatmap', value: 'heatmap', detail: 'One row per AOI, colored by value' },
          ],
          default: 'stream',
        },
        {
          kind: 'number',
          key: 'ridgelineScale',
          label: 'Ridge scale',
          min: 1,
          max: 10,
          step: 0.1,
          default: RIDGELINE_SCALE,
          showWhen: alignmentIs('ridgeline'),
        },
        {
          kind: 'stimulusColorRange',
          key: 'stimuliColorValueRanges',
          showWhen: alignmentIs('heatmap'),
        },
        {
          kind: 'colorScale',
          key: 'colorScale',
          palette: 'ylorrd',
          showWhen: alignmentIs('heatmap'),
        },
        // No "Show text" toggles: heatmap bins are colored only, never printed.
        ...outOfBoundsFields({ labels: false, showWhen: alignmentIs('heatmap') }),
      ],
    },
    'aoi',
  ],
  view: {
    deriveView: deriveAoiStreamView,
    viewDependsOnWidth: true,
    viewOnly: {
      settings: ['highlights'],
      input: s => ({ highlights: s.highlights ?? [] }),
    },
  },
  // x is absolute ms in all four alignments, except locked on a start event
  // (time from each participant's own onset), which shares no ms.
  cursor: { time: s => (lockEventOf(s) ? null : s.stimulusId) },
  sync: [
    // Same-width plots with a fully-auto timeline compare: they share their
    // timeline max and list the union of their entries, so one legend and one
    // row set read the same in each. Customizing any range opts the plot out.
    {
      channel: 'aoi-stream-timeline',
      offer: ({ settings, item, engine }) => {
        const key = timelineGroup(settings, item)
        return key && { key, own: getParticipantsMaxEndTime(engine, settings, settings.stimulusId) }
      },
      settings: (s, max) => ({ ...s, timelineEnd: max }),
    },
    {
      channel: 'aoi-stream-legend',
      combine: 'union',
      offer: ({ settings, item, view }) => {
        const key = timelineGroup(settings, item)
        return key && view && { key, own: view.input.data.listed }
      },
      input: (view, listed) => ({ data: listEntries(view.input.data, listed) }),
    },
    // Within it, one alignment of one measure shares its value scale
    // (AoiStreamScale); ridgelines also the top ridge's peak. Offered from the
    // plot's own view and applied to its input only: no feedback loop.
    {
      channel: 'aoi-stream-scale',
      offer: ({ settings, view, item }) => {
        const key = scaleGroup(settings, view, item)
        return key && view && { key, own: ownScaleMax(view.input.data, settings.alignment ?? 'stream') }
      },
      input: (_view, max) => ({ groupMax: max }),
    },
    {
      channel: 'aoi-stream-ridge-top',
      offer: ({ settings, view, item }) => {
        const key = settings.alignment === 'ridgeline' ? scaleGroup(settings, view, item) : null
        return key && view && { key, own: view.input.data.topPeak }
      },
      input: (_view, peak) => ({ groupTopPeak: peak }),
    },
  ],
  highlights: ['aoi'],
  getSubtitle: stimulusParticipantsSubtitle,
  getDefaultSettings: (params = {}) => ({
    stimulusId: params.stimulusId ?? 0,
    hideEmptyParticipants: false,
    metricInstanceIds: ['absoluteTime-aoi-windowed-500'],
    stimuliColorValueRanges: [],
    ...OUT_OF_BOUNDS_COLORS,
    timelineStart: 0,
    timelineEnd: 0,
    hideNoAoi: false,
  }),
  requires: ['eyeMovements'],
  onCommand: reconcileHighlights<AoiStreamPlotSettings>((engine, s) => aoiLayerHighlights(engine, s.stimulusId)),
  consumesMetrics: {
    outputShape: 'aoi-vector',
    windowing: 'required',
    crossParticipant: 'reduce',
  },
})
