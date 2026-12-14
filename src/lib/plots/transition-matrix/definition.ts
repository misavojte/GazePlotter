import { deriveTransitionMatrixView, type TransitionMatrixView } from './core/view'
import { definePlot } from '$lib/plots/definePlot'
import { paletteScale } from '$lib/color/scale'
import { stimulusParticipantsSubtitle } from '$lib/plots/shared'
import { OUT_OF_BOUNDS_DEFAULTS, outOfBoundsFields } from '$lib/plots/shared/outOfBounds'
import type { TransitionMatrixPlotSettings } from './types'
// Called at definition time: import the modules, not the barrel.
import { aoiLayerHighlights, reconcileHighlights } from '$lib/plots/shared/highlightReconcile'

export const transitionMatrixDefinition = definePlot<
  'transitionMatrix',
  TransitionMatrixPlotSettings,
  TransitionMatrixView
>({
  type: 'transitionMatrix',
  name: 'Transition Matrix',
  tagline: 'Gaze transitions between AOIs',
  group: 'sequence',
  keywords: 'transitions Markov AOI pairs',
  paneSections: [
    'stimulus',
    'timelineRange',
    'participants',
    'metric',
    {
      key: 'transitionMatrix:visualization',
      title: 'Visualization',
      stage: 'display',
      fields: [
        {
          kind: 'stimulusColorRange',
          key: 'stimuliColorValueRanges',
        },
        {
          kind: 'colorScale',
          key: 'colorScale',
          palette: 'blues',
        },
        ...outOfBoundsFields(),
      ],
    },
    'aoi',
  ],
  view: {
    deriveView: deriveTransitionMatrixView,
    viewOnly: { settings: ['highlights'], input: s => ({ highlights: s.highlights ?? [] }) },
  },
  highlights: ['aoi'],
  onCommand: reconcileHighlights<TransitionMatrixPlotSettings>((engine, s) => aoiLayerHighlights(engine, s.stimulusId)),
  // Matrices sharing metric, color scale and grid size share the largest data
  // max while their color range is default.
  sync: [
    {
      channel: 'transition-matrix-color',
      offer: ({ view, item }) => {
        const meta = view?.meta
        if (!meta?.isDefaultColorRange) return null
        return { key: [meta.syncGroupKey, meta.colorScaleKey, item.w, item.h], own: meta.ownDataMax }
      },
      input: (_view, max) => ({ colorValueRange: [0, max] as [number, number] }),
    },
  ],
  getSubtitle: stimulusParticipantsSubtitle,
  getDefaultSettings: (params = {}) => ({
    stimulusId: params.stimulusId ?? 0,
    hideEmptyParticipants: false,
    stimuliColorValueRanges: [],
    metricInstanceIds: ['transitionCount-fix'],
    ...OUT_OF_BOUNDS_DEFAULTS,
    colorScale: paletteScale('blues'),
    hideNoAoi: false,
  }),
  requires: ['eyeMovements'],
  consumesMetrics: {
    outputShape: 'aoi-pair-matrix',
    windowing: 'forbidden',
    crossParticipant: 'reduce',
  },
})
