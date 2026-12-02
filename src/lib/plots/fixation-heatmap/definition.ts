import { deriveFixationHeatmapView, heatmapUnit, type FixationHeatmapView } from './core/view'
import { autoRadiusFor } from '$lib/metrics/core/fixationDensity'
import { commonIs, definePlot, type SectionFieldCtx } from '$lib/plots/definePlot'
import { formatGaze, stimulusParticipantsSubtitle } from '$lib/plots/shared'
import { paletteScale } from '$lib/color/scale'
import { stimulusBackgroundField } from '$lib/plots/shared/stimulusBackground'
import { playbackPaneFields } from '$lib/plots/shared/playbackFields'
import { FIXATION_HEATMAP_COLORS as C } from './const'
import type { FixationHeatmapPlotSettings } from './types'

// View-gated controls hide while `view` diverges across a bulk selection.
const viewIs = (view: string) => commonIs(s => s.view, view)

/** The unit a Scale max is typed in, or null when the edited plots disagree. */
function scaleUnit(ctx: SectionFieldCtx): string | null {
  const v = ctx.common(s => heatmapUnit(s as FixationHeatmapPlotSettings))
  return v.mixed ? null : v.value || 'fixations'
}

export const fixationHeatmapDefinition = definePlot<'fixationHeatmap', FixationHeatmapPlotSettings, FixationHeatmapView>({
  type: 'fixationHeatmap',
  name: 'Fixation Heatmap',
  tagline: 'Pooled fixations on the stimulus',
  group: 'stimulus',
  keywords: 'heat map attention map opacity map density',
  paneSections: [
    'stimulus',
    'participants',
    {
      key: 'fixationHeatmap:method',
      title: 'Method',
      stage: 'calculation',
      // Doubles as the reportable one-liner: what was accumulated, how, with
      // which kernel, naming the radius actually used so it can be reproduced.
      summary: ctx => {
        const method = ctx.common(s => {
          const h = s as FixationHeatmapPlotSettings
          const auto = autoRadiusFor(ctx.engine, h.stimulusId ?? 0)
          const radius = h.radius > 0 ? `R = ${formatGaze(h.radius)}` : auto === null ? 'R auto' : `R = ${formatGaze(auto)} (auto)`
          return `${h.accumulate === 'count' ? 'Count' : 'Duration'}, ${h.normalization === 'mean' ? 'mean' : 'share'} per participant, ${radius}`
        })
        return method.mixed ? 'Mixed (varies)' : method.value
      },
      fields: [
        {
          kind: 'enum',
          key: 'accumulate',
          label: 'Accumulate',
          options: [
            { label: 'Duration', value: 'duration', detail: 'Fixation duration, clipped to the time range' },
            { label: 'Count', value: 'count', detail: 'Fixations whose midpoint is in the time range' },
          ],
        },
        {
          kind: 'enum',
          key: 'normalization',
          label: 'Normalization',
          options: [
            {
              label: 'Share per participant',
              value: 'share',
              detail: "Each participant's share of their own total, averaged, in %",
            },
            {
              label: 'Mean per participant',
              value: 'mean',
              detail: 'Averaged over participants; longer viewers weigh more',
            },
          ],
        },
        {
          kind: 'number',
          key: 'radius',
          // "R" names the radius the figure summary and tooltip report.
          label: 'Radius R',
          emptyLabel: 'Auto',
          autoValue: ctx => {
            const auto = autoRadiusFor(ctx.engine, (ctx.settings.stimulusId as number) ?? 0)
            return auto === null ? undefined : formatGaze(auto)
          },
          min: 0,
          // A tenth of the auto radius's magnitude: 1 for pixel data, 0.001 for normalized.
          step: ctx => {
            const auto = autoRadiusFor(ctx.engine, (ctx.settings.stimulusId as number) ?? 0)
            return auto ? 10 ** (Math.floor(Math.log10(auto)) - 1) : 1
          },
          default: 0,
        },
      ],
    },
    {
      key: 'fixationHeatmap:visualization',
      title: 'Visualization',
      stage: 'display',
      fields: [
        {
          kind: 'enum',
          key: 'view',
          label: 'View',
          options: [
            { label: 'Heatmap', value: 'heatmap', detail: 'Colors rise with the map value' },
            {
              label: 'Opacity map',
              value: 'opacity',
              detail: 'A mask over the stimulus that clears where people looked',
            },
          ],
          summary: true,
        },
        {
          kind: 'color',
          key: 'maskColor',
          label: 'Mask color',
          showWhen: viewIs('opacity'),
        },
        {
          kind: 'colorScale',
          key: 'colorScale',
          palette: 'ylorrd',
          showWhen: viewIs('heatmap'),
        },
        {
          kind: 'number',
          key: 'scaleMax',
          label: 'Scale max',
          // The unit is the map's own: ms of duration, fixations, or % share.
          unit: ctx => scaleUnit(ctx) ?? undefined,
          emptyLabel: 'Auto',
          min: 0,
          step: ctx => (scaleUnit(ctx) === 'ms' ? 10 : 0.1),
          default: 0,
        },
        {
          kind: 'number',
          key: 'opacity',
          label: 'Opacity',
          unit: '%',
          min: 0,
          max: 100,
          step: 5,
          default: 70,
          showWhen: viewIs('heatmap'),
        },
        {
          kind: 'number',
          key: 'maskOpacity',
          label: 'Mask opacity',
          unit: '%',
          min: 0,
          max: 100,
          step: 5,
          default: 90,
          showWhen: viewIs('opacity'),
        },
        stimulusBackgroundField(['image', 'video']),
        { kind: 'boolean', key: 'showFixations', label: 'Show fixations' },
        ...playbackPaneFields,
      ],
    },
    'timelineRange',
  ],
  view: { deriveView: deriveFixationHeatmapView },
  // A cell's set is "who looked HERE", meaningless on another stimulus.
  cursor: { time: s => s.stimulusId, stimulus: s => s.stimulusId, publishes: 'stimulus' },
  // Auto-scaled maps of the same measure and grid footprint share the largest
  // scale top, so their colors compare; a set Scale max opts out.
  sync: [
    {
      channel: 'fixation-heatmap-color',
      offer: ({ view, item }) => {
        const meta = view?.meta
        return meta ? { key: [meta.syncGroupKey, item.w, item.h], own: meta.ownScaleTop } : null
      },
      input: (_view, max) => ({ scaleTop: max }),
    },
  ],
  playback: true,
  getSubtitle: stimulusParticipantsSubtitle,
  // A Scale max is typed in the map's unit; when the unit changes it no longer
  // means anything (5000 ms as a count blanks the map), so it returns to Auto.
  onCommand: (command, item, _engine, dispatch): void => {
    if (command.type !== 'updateSettings') return
    const patch = command.updates.find(u => u.itemId === item.id)?.settings
    if (!patch || 'scaleMax' in patch) return
    if (!('accumulate' in patch) && !('normalization' in patch)) return
    if (!(item.settings.scaleMax > 0)) return
    dispatch({
      type: 'updateSettings',
      updates: [{ itemId: item.id, settings: { scaleMax: 0 } }],
      source: 'plot.onCommand',
    })
  },
  getDefaultSettings: (params = {}) => ({
    stimulusId: params.stimulusId ?? 0,
    hideEmptyParticipants: false,
    accumulate: 'duration',
    normalization: 'share',
    radius: 0,
    view: 'heatmap',
    colorScale: paletteScale('ylorrd'),
    scaleMax: 0,
    opacity: 70,
    maskColor: C.mask,
    maskOpacity: 90,
    showFixations: false,
    background: 'image',
    // Old workspaces lack these keys; the item factory merges the defaults in.
    playbackSpeed: 1,
  }),
  size: { min: { w: 12, h: 10 }, w: 16, h: 13 },
  requireCapabilities: ['segmented', 'spatial'],
})
