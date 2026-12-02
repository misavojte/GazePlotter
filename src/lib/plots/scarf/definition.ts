import {
  absoluteTimeScope,
  deriveScarfView,
  isAutoRange,
  scarfOwnMax,
  visibleHighlights,
  type ScarfView,
} from './core/view'
import { scarfRange } from './core/transformer'
import { definePlot } from '$lib/plots/definePlot'
import { stimulusParticipantsSubtitle } from '$lib/plots/shared'
// Called at definition time: import the module, not the barrel, which the
// registry -> shared sections -> registry cycle leaves half-initialised.
import { reconcileStimulusScopedHighlights } from '$lib/plots/shared/highlightReconcile'
import { prefixedHighlights } from '$lib/plots/shared/highlightLink'
import type { ScarfPlotSettings } from './types'
import { SCARF_IDENTIFIERS, isStimulusScopedHighlight } from './const'
import { getAois, getEventChannels } from '$lib/data/engine'

export const scarfPlotDefinition = definePlot<'scarf', ScarfPlotSettings, ScarfView>({
  type: 'scarf',
  name: 'Scarf Plot',
  tagline: 'AOI sequence of each participant',
  group: 'sequence',
  keywords: 'sequence chart timeline AOI hits order',
  paneSections: [
    'stimulus',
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
          summary: true,
        },
        // Layer visibility is a per-plot SELECTION: the 'event' and
        // 'eyeMovement' sections each offer a seeded layer-off row ("No events"
        // = overlay off, "Just fixations" = the AOI layer alone) — no hide
        // toggles here.
      ],
    },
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
    'aoi',
    'eyeMovement',
    'event',
  ],
  view: {
    deriveView: deriveScarfView,
    viewOnly: {
      settings: ['highlights'],
      input: (s, engine) => ({ highlights: visibleHighlights(engine, s) }),
    },
  },
  cursor: { time: absoluteTimeScope, stimulus: s => s.stimulusId },
  // Same-width scarfs of one timeline mode share their timeline max: the axis's
  // pixel scale depends on width alone, so height is not in the key. Any
  // customized range opts the plot out.
  sync: [
    {
      channel: 'scarf-timeline',
      offer: ({ settings, item, engine }) =>
        isAutoRange(settings)
          ? { key: [settings.timeline, item.w], own: scarfOwnMax(engine, settings) }
          : null,
      settings: (s, max) => ({ ...s, [scarfRange(s).endKey]: max }),
    },
  ],
  highlights: prefixedHighlights({
    aoi: SCARF_IDENTIFIERS.AOI,
    noAoi: `${SCARF_IDENTIFIERS.AOI}${SCARF_IDENTIFIERS.NOT_DEFINED}`,
    category: SCARF_IDENTIFIERS.CATEGORY,
    event: SCARF_IDENTIFIERS.EVENT,
  }),
  getSubtitle: stimulusParticipantsSubtitle,
  getDefaultSettings: (params = {}) => ({
    stimulusId: params.stimulusId ?? 0,
    hideEmptyParticipants: false,
    timeline: 'absolute',
    absoluteStimuliLimits: [],
    ordinalStimuliLimits: [],
    hideNoAoi: false,
  }),
  size: { min: { w: 14, h: 10 }, w: 20 },
  requireCapabilities: [['segmented']],
  // Legend identifiers are prefix + id (see SCARF_IDENTIFIERS); the AOI and
  // event ids are per stimulus, categories are global.
  onCommand: reconcileStimulusScopedHighlights<ScarfPlotSettings>(
    isStimulusScopedHighlight,
    (engine, s) => [
      ...getAois(engine, s.stimulusId).map(a => `${SCARF_IDENTIFIERS.AOI}${a.id}`),
      `${SCARF_IDENTIFIERS.AOI}${SCARF_IDENTIFIERS.NOT_DEFINED}`,
      ...getEventChannels(engine, s.stimulusId).map(
        ch => `${SCARF_IDENTIFIERS.EVENT}${ch.id}`
      ),
    ]
  ),
})
