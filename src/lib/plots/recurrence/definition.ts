import { deriveRecurrenceView } from './core/view'
import { effectiveMethod } from './core/collector'
import { commonIs, definePlot } from '$lib/plots/definePlot'
import { stimulusParticipantSubtitle } from '$lib/plots/shared'
import { RECURRENCE_HIGHLIGHTS, RECURRENCE_MASKINGS, RECURRENCE_METHODS } from './const'
import type { RecurrencePlotSettings } from './types'

const methodIs = (mode: string) => commonIs((s, ctx) => effectiveMethod(s, ctx.engine), mode)

export const recurrencePlotDefinition = definePlot<
  'recurrencePlot',
  RecurrencePlotSettings
>({
  type: 'recurrencePlot',
  name: 'Recurrence Plot',
  tagline: 'Revisits in one fixation sequence',
  group: 'sequence',
  keywords: 'RQA revisits determinism laminarity',
  paneSections: [
    'stimulus',
    'participant',
    {
      key: 'recurrencePlot:method',
      title: 'Method',
      stage: 'calculation',
      fields: [
        {
          kind: 'enum',
          key: 'recurrenceMethod',
          label: 'Recurrence',
          // Spatial methods need spatial data; without it only AOI remains.
          options: ctx =>
            ctx.engine.capabilities.spatial
              ? RECURRENCE_METHODS
              : RECURRENCE_METHODS.filter(m => m.value === 'aoi'),
          read: effectiveMethod,
          summary: true,
        },
        {
          kind: 'number',
          key: 'radius',
          label: 'Radius',
          unit: 'gaze units',
          min: 1,
          max: 500,
          showWhen: methodIs('fixedDistance'),
        },
        {
          kind: 'number',
          key: 'gridSize',
          label: 'Cells per axis',
          min: 2,
          max: 100,
          showWhen: methodIs('fixedGrid'),
        },
        { kind: 'boolean', key: 'showDuration', label: 'Duration weighting' },
        { kind: 'number', key: 'minLineLength', label: 'Min line length', unit: 'fixations', min: 2, max: 20 },
      ],
    },
    {
      key: 'recurrencePlot:visualization',
      title: 'Visualization',
      stage: 'display',
      fields: [
        {
          kind: 'enum',
          key: 'highlight',
          label: 'Highlight',
          options: RECURRENCE_HIGHLIGHTS,
        },
        {
          kind: 'enum',
          key: 'masking',
          label: 'Masking',
          options: RECURRENCE_MASKINGS,
        },
      ],
      summary: ctx => {
        const highlight = ctx.common(s => s.highlight)
        const masking = ctx.common(s => s.masking)
        if (highlight.mixed || masking.mixed) return 'Mixed'
        const hl = highlight.value
        const hlLabel =
          hl === 'none' ? '' : hl === 'diagonal' ? 'Diagonal' : hl === 'horizontal' ? 'Horizontal' : 'Vertical'
        const maskLabel =
          masking.value === 'none' ? '' : masking.value === 'diagonal' ? 'No main diag.' : 'Upper'
        if (!hlLabel && !maskLabel) return 'Standard'
        if (hlLabel && maskLabel) return `${hlLabel} (${maskLabel})`
        return hlLabel || maskLabel
      },
    },
    'timelineRange',
    'aoi',
  ],
  view: { deriveView: deriveRecurrenceView },
  // The time channel is load-bearing even though the axes are fixation indices:
  // it is what lets the plot READ a shared instant and resolve it to a fixation.
  cursor: { time: s => s.stimulusId, stimulus: s => s.stimulusId },
  getSubtitle: stimulusParticipantSubtitle,
  getDefaultSettings: (params = {}) => ({
    stimulusId: params.stimulusId ?? 0,
    participantId: 0,
    recurrenceMethod: 'fixedDistance',
    radius: 50,
    gridSize: 10,
    showDuration: false,
    minLineLength: 2,
    highlight: 'none',
    masking: 'none',
  }),
  requireCapabilities: ['segmented'],
})
