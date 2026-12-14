import { deriveRecurrenceView } from './core/view'
import { effectiveMethod, gazeOn } from './core/collector'
import { commonIs, definePlot, type SectionFieldCtx } from '$lib/plots/definePlot'
import { stimulusParticipantSubtitle } from '$lib/plots/shared'
import { noAoiParam } from '$lib/metrics/core/noAoi'
import { offeredOptions, paramHelp } from '$lib/metrics/core/params'
import { bitOf } from '$lib/data/capabilities'
import { RECURRENCE_HIGHLIGHTS, RECURRENCE_MASKINGS, RECURRENCE_METHODS } from './const'
import type { RecurrencePlotSettings } from './types'

const methodIs = (mode: string) => commonIs((s, ctx) => effectiveMethod(s, ctx.engine), mode)

/** RQA's setting with RQA's default, Skip: its label, options and help are the plot's. */
const NO_AOI = noAoiParam('skip')

/** Whether `test` holds for some edited plot, as `common` reads it over the selection. */
const someEdited = (ctx: SectionFieldCtx, test: (s: RecurrencePlotSettings) => boolean): boolean => {
  const c = ctx.common(test)
  return c.mixed || c.value
}

const STIMULUS_SIZE = bitOf('stimulusSize')

/** Whether Outside the stimulus can occur on the plot's recording. */
const outsideOn = (ctx: SectionFieldCtx, s: RecurrencePlotSettings) => (ctx.engine.bitsOver([s.stimulusId], s.participantId) & STIMULUS_SIZE) !== 0

/** What the edited plots' recordings can feed: `stimulusSize` where some of them have it. */
const editedFacts = (ctx: SectionFieldCtx) => (someEdited(ctx, s => outsideOn(ctx, s)) ? STIMULUS_SIZE : 0)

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
    'timelineRange',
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
          // Gaze distance needs gaze positions on the plot's stimulus; without them only AOI remains.
          options: ctx =>
            someEdited(ctx, s => gazeOn(ctx.engine, s.stimulusId))
              ? RECURRENCE_METHODS
              : RECURRENCE_METHODS.filter(m => m.value === 'aoi'),
          read: effectiveMethod,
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
        {
          kind: 'enum',
          key: 'noAoi',
          label: NO_AOI.label,
          // A saved Skip Outside the stimulus stays listed where it works as Keep.
          options: ctx =>
            offeredOptions(NO_AOI, editedFacts(ctx), someEdited(ctx, s => s.noAoi === 'skip_outside') ? ['skip_outside'] : []),
          showWhen: methodIs('aoi'),
        },
        {
          kind: 'info',
          description: ctx => paramHelp(NO_AOI, ctx.common((s: RecurrencePlotSettings) => s.noAoi).value, editedFacts(ctx)),
          // Not where Skip Outside the stimulus works as Keep everywhere: the line below says so per recording.
          showWhen: ctx => {
            const { value, mixed } = ctx.common((s: RecurrencePlotSettings) => s.noAoi)
            return methodIs('aoi')(ctx) && !mixed && !(value === 'skip_outside' && editedFacts(ctx) === 0)
          },
        },
        {
          kind: 'info',
          description: ctx =>
            ctx.common(s => [s.stimulusId, s.participantId]).mixed
              ? 'On some of these recordings there is no picture or video of known size; there Skip Outside the stimulus works as Keep.'
              : 'This recording has no picture or video of known size, so Skip Outside the stimulus works as Keep here.',
          showWhen: ctx => methodIs('aoi')(ctx) && someEdited(ctx, s => s.noAoi === 'skip_outside' && !outsideOn(ctx, s)),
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
    },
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
    noAoi: NO_AOI.default,
    radius: 50,
    gridSize: 10,
    showDuration: false,
    minLineLength: 2,
    highlight: 'none',
    masking: 'none',
  }),
  requires: ['eyeMovements'],
})
