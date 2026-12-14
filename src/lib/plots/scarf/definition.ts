import {
  absoluteTimeScope,
  deriveScarfView,
  isAutoRange,
  scarfOwnMax,
  type ScarfView,
} from './core/view'
import { scarfRange } from './core/transformer'
import { definePlot } from '$lib/plots/definePlot'
import { stimulusParticipantsSubtitle } from '$lib/plots/shared'
// Called at definition time: import the module, not the barrel, which the
// registry -> shared sections -> registry cycle leaves half-initialised.
import { aoiLayerHighlights, reconcileHighlights } from '$lib/plots/shared/highlightReconcile'
import { highlightRef } from '$lib/data/highlightRef'
import type { ScarfPlotSettings } from './types'
import { getEventChannels } from '$lib/data/engine'


/** The plot's comparison group: one timeline mode and width, a fully auto range. */
const timelineGroup = (settings: ScarfPlotSettings, item: { w: number }) =>
  isAutoRange(settings) ? [settings.timeline, item.w] : null

export const scarfPlotDefinition = definePlot<'scarf', ScarfPlotSettings, ScarfView>({
  type: 'scarf',
  name: 'Scarf Plot',
  tagline: 'AOI sequence of each participant',
  group: 'sequence',
  keywords: 'sequence chart timeline AOI hits order',
  paneSections: [
    'stimulus',
    {
      key: 'timelineRange',
      props: {
        // Scarf's range is dual-mode: the ordinal timeline edits ordinal
        // indices instead of ms.
        ordinalMode: {
          when: (s: ScarfPlotSettings) => s.timeline === 'ordinal',
          startKey: 'ordinalStart',
          endKey: 'ordinalEnd',
        },
      },
    },
    'participants',
    {
      key: 'scarf:visualization',
      title: 'Visualization',
      stage: 'display',
      fields: [
        {
          kind: 'enum',
          key: 'timeline',
          label: 'Timeline',
          options: [
            { label: 'Absolute', value: 'absolute', detail: 'Elapsed time in ms' },
            {
              label: 'Relative',
              value: 'relative',
              detail: "Each participant's session stretched to 100%",
            },
            { label: 'Ordinal', value: 'ordinal', detail: 'Segment order; durations ignored' },
          ],
        },
        // Layer visibility is a per-plot SELECTION: the 'event' and
        // 'eyeMovement' sections each offer a seeded layer-off row ("No events"
        // = overlay off, "Just fixations" = the AOI layer alone) — no hide
        // toggles here.
      ],
    },
    'aoi',
    'eyeMovement',
    'event',
  ],
  view: {
    deriveView: deriveScarfView,
    viewOnly: {
      settings: ['highlights'],
      input: s => ({ highlights: s.highlights ?? [] }),
    },
  },
  cursor: { time: absoluteTimeScope, stimulus: s => s.stimulusId },
  // Same-width scarfs of one timeline mode compare: they share their timeline
  // max (the axis's pixel scale depends on width alone, so height is not in the
  // key) and list the union of the items they draw, so one legend reads the
  // same in each. Any customized range opts the plot out of both.
  sync: [
    {
      channel: 'scarf-timeline',
      offer: ({ settings, item, engine }) => {
        const key = timelineGroup(settings, item)
        return key && { key, own: scarfOwnMax(engine, settings) }
      },
      settings: (s, max) => ({ ...s, [scarfRange(s).endKey]: max }),
    },
    {
      channel: 'scarf-legend',
      combine: 'union',
      offer: ({ settings, item, view }) => {
        const key = timelineGroup(settings, item)
        return key && view && { key, own: view.input.data.listed }
      },
      input: (view, listed) => ({ data: { ...view.input.data, listed } }),
    },
  ],
  highlights: ['aoi', 'category', 'event'],
  getSubtitle: stimulusParticipantsSubtitle,
  getDefaultSettings: (params = {}) => ({
    stimulusId: params.stimulusId ?? 0,
    hideEmptyParticipants: false,
    timeline: 'absolute',
    hideNoAoi: false,
  }),
  size: { min: { w: 14, h: 10 }, w: 20 },
  requires: ['eyeMovements'],
  onCommand: reconcileHighlights<ScarfPlotSettings>((engine, s) => [
    ...aoiLayerHighlights(engine, s.stimulusId),
    ...getEventChannels(engine, s.stimulusId).map(ch => highlightRef('event', ch.id)),
  ]),
})
