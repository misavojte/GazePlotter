import {
  commonIs,
  paneSectionKey,
  type PaneSection,
  type PaneSectionEntry,
  type PaneStage,
  type SchemaPaneSectionEntry,
  type SectionField,
  type SectionFieldAction,
  type SectionFieldCtx,
  type SectionFieldOption,
} from '$lib/plots/definePlot'
import { getStimuliOptions, getParticipantOptions } from '$lib/plots/shared'
import {
  getAoiSelections,
  getCategoriesSelections,
  getEventsSelections,
  getParticipantsIds,
  getParticipantsSelections,
  getStimuliSelections,
  participantItemOf,
  stimulusItemOf,
} from '$lib/data/engine'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { untrack } from 'svelte'
import { count } from '$lib/data/library/format'
import { classificationSources, classifiedBy } from '$lib/data/eyeMovements/provenance'
import { resolvePlotDefinition } from '$lib/plots/registry'
import { metricHandlers } from '$lib/plots/shared/metricInstanceHandlers'
import { metricLibraryModal } from '$lib/modals/definitions'
import type { Library } from '$lib/prepare/panelState.svelte'
import { buildAoiSlots } from '$lib/metrics/core/aoiSlots'
import { stimulusEvents } from '$lib/data/engine/lastingEvents'
import { getRecipe } from '$lib/metrics/core/defineMetric'
import { resolveInstance } from '$lib/metrics/instances'
import { keptEntriesOf } from '$lib/metrics/query'
import { ALL_SELECTION_LABEL } from '$lib/data/types'
import { columnOccurrenceOf, columnOccurrenceOptions, columnSettingsOf, columnStimulus, eventColumns } from '../../columns'
import TimelineRangeSection from '../TimelineRangeSection.svelte'
import EntitySelectionSection, {
  type EntitySectionConfig,
} from '../EntitySelectionSection.svelte'

export type SharedPaneSection = PaneSection | SchemaPaneSectionEntry

/** Every shared edit link opens its library in the panel, on the plot's
 *  stimulus when the plot has one. */
const libraryAction = (label: string, library: Library): SectionFieldAction => ({
  label,
  onclick: ctx => {
    const stimulus = ctx.settings.stimulusId
    ctx.prepare.open(library, typeof stimulus === 'number' ? stimulus : undefined)
  },
})

/**
 * A single-id section: the numeric `<key>Id` picker with its library's
 * pencil. The setting holds a row; the picker shows the item it counts for
 * now (a join or own moves rows between items).
 */
const idSection = (
  key: string,
  title: string,
  definition: string,
  options: (ctx: SectionFieldCtx) => readonly SectionFieldOption[],
  itemOf: (engine: DataEngine, row: number) => number,
  edit: SectionFieldAction
): SchemaPaneSectionEntry => ({
  key,
  title,
  definition,
  stage: 'data',
  fields: [
    {
      kind: 'enum',
      key: `${key}Id`,
      valueKind: 'number',
      label: title,
      options,
      read: (settings, engine) => {
        const row = settings[`${key}Id`]
        return typeof row === 'number' ? String(itemOf(engine, row)) : ''
      },
      edit,
    },
  ],
})

/**
 * A saved-selection picker of a schema section: All or one of the axis's
 * selections, with its library's edit link. An unknown selection id counts
 * as All (`getStimuliInSelection`, `getEventsInSelection`).
 */
const selectionField = (
  key: string,
  label: string,
  getSelections: (engine: DataEngine) => readonly { id: number; name: string }[],
  showWhen: (ctx: SectionFieldCtx) => boolean,
  edit: SectionFieldAction
): SectionField => ({
  kind: 'enum',
  key,
  valueKind: 'number',
  label,
  options: ctx => [
    { value: '0', label: ALL_SELECTION_LABEL },
    ...getSelections(ctx.engine).map(sel => ({ value: String(sel.id), label: sel.name })),
  ],
  read: (settings, engine) => {
    const id = settings[key]
    return String(getSelections(engine).find(sel => sel.id === id)?.id ?? 0)
  },
  default: '0',
  showWhen,
  edit,
})

/**
 * Bind one entity axis's config onto the generic `EntitySelectionSection`:
 * plain partial application of the component function — `config` fixed here,
 * `item` forwarded through a getter (never spread) so the pane's live prop
 * stays reactive. Yields a `PaneSection` without any cast.
 */
const entitySection =
  (config: EntitySectionConfig): PaneSection =>
  (internals, props) =>
    EntitySelectionSection(internals, {
      get item() {
        return props.item
      },
      config,
    })

/**
 * Who classified the eye movements a plot that reads them counts, in the
 * words of the Classification row ("GazePlotter I2MC", "Tobii Pro Lab", "2
 * sources"): a plot whose numbers changed after a switch says why where it
 * is read. A fact, not a control.
 */
function classifiedByFact(engine: DataEngine, item: { type: string }): { label: string; lines: string[] } | null {
  if (!(resolvePlotDefinition(item.type).requires ?? []).includes('eyeMovements')) return null
  // Rows that land and a new setting install the evidence anew: the media version follows them.
  void engine.mediaVersion
  void engine.capabilityVersion
  const meta = engine.metadata
  const evidence = untrack(() => engine.evidence)
  if (!meta || !evidence) return null
  const sources = classificationSources(evidence, untrack(() => engine.gazeSources), meta.classification)
  return { label: 'Classification', lines: [classifiedBy(sources, engine.classifyProgress !== null)] }
}

/**
 * Whether "AOIs only" hides entries whose values the metric still counts: a
 * plot of an AOI-pair matrix with AOIs only on, whose metric's result on its
 * stimulus carries fixations in no AOI (No AOI, Outside the stimulus).
 */
function hidesCountedEntries(ctx: SectionFieldCtx): boolean {
  if (resolvePlotDefinition(ctx.item.type).consumesMetrics?.outputShape !== 'aoi-pair-matrix') return false
  const hide = ctx.common(s => s.hideNoAoi === true)
  if (hide.mixed || !hide.value) return false
  const { metricInstanceIds, stimulusId, aoiSelectionId } = ctx.settings
  const id = Array.isArray(metricInstanceIds) && typeof metricInstanceIds[0] === 'string' ? metricInstanceIds[0] : null
  const instance = id ? resolveInstance(ctx.engine.metadata?.metricInstances ?? [], id) : undefined
  const recipe = instance ? getRecipe(instance.baseId) : undefined
  const layout = typeof stimulusId === 'number' ? buildAoiSlots(ctx.engine, stimulusId, typeof aoiSelectionId === 'number' ? aoiSelectionId : undefined) : null
  return !!instance && !!recipe && !!layout && keptEntriesOf(recipe, instance, layout).length > 0
}

/**
 * Every shared pane section a definition may reference by bare key — the ONLY
 * home of cross-plot sections (definitions are data; see `PaneSectionEntry`).
 * All are schema entries rendered by `SchemaSection` except `timelineRange`,
 * which stays a component (it swaps WHICH settings keys it writes in ordinal
 * mode — inexpressible under the pane layout cap's static field keys).
 */
export const SHARED_SECTIONS: Record<string, SharedPaneSection> = {
  stimulus: idSection(
    'stimulus',
    'Stimulus',
    'What was on screen while gaze was recorded: an image, a video or a screen recording.',
    ctx => getStimuliOptions(ctx.engine),
    stimulusItemOf,
    libraryAction('Edit stimuli & selections', 'stimuli')
  ),
  participant: idSection(
    'participant',
    'Participant',
    'One recorded person; this plot draws only their gaze.',
    ctx => getParticipantOptions(ctx.engine),
    participantItemOf,
    libraryAction('Edit participants & selections', 'participants')
  ),
  // ONE section shape per entity axis: the per-plot SELECTION picker + the
  // single edit link into that entity's Prepare tab (names, colors, merges,
  // selections: one surface). All five are `EntitySelectionSection` with
  // that axis's config bound.
  participants: entitySection({
    title: 'Participants',
    definition: 'The recorded people whose gaze this plot includes: all, a saved selection, or a group of a variable.',
    settingsKey: 'participantSelectionId',
    getSelections: (engine, picked) =>
      getParticipantsSelections(engine, picked).map(s => ({ ...s, aside: count(getParticipantsIds(engine, { participantSelectionId: s.id }).length) })),
    library: 'participants',
    editLabel: 'Edit participants & selections',
    toggle: { key: 'hideEmptyParticipants', label: 'Hide empty' },
  }),
  aoi: entitySection({
    title: 'Areas of Interest',
    definition: 'Regions of the stimulus; gaze that lands inside one counts toward it.',
    settingsKey: 'aoiSelectionId',
    getSelections: getAoiSelections,
    library: 'aois',
    editLabel: 'Edit AOIs & selections',
    passSelectedStimulus: true,
    toggle: { key: 'hideNoAoi', label: 'AOIs only' },
  }),
  stimuli: {
    key: 'stimuli',
    title: 'Stimuli',
    definition: 'The images, videos or screen recordings this plot compares, as a saved selection, or the lasting events of one of them.',
    stage: 'data',
    fields: [
      {
        kind: 'enum',
        key: 'columns',
        label: 'Columns',
        options: [
          { value: 'stimuli', label: 'Stimuli' },
          { value: 'events', label: 'Events' },
        ],
        default: 'stimuli',
      },
      // Stimulus columns: the stimuli of a saved selection, each over the plot's time range.
      selectionField(
        'stimulusSelectionId',
        'Stimuli',
        getStimuliSelections,
        commonIs(s => eventColumns(s), false),
        libraryAction('Edit stimuli & selections', 'stimuli')
      ),
      // Event columns: the lasting events of one stimulus, each over the time during it.
      {
        kind: 'enum',
        key: 'columnStimulusId',
        valueKind: 'number',
        label: 'Stimulus',
        options: ctx => getStimuliOptions(ctx.engine),
        read: (settings, engine) => String(columnStimulus(engine, columnSettingsOf(settings))?.id ?? ''),
        default: '',
        showWhen: commonIs(s => eventColumns(s), true),
        edit: {
          label: 'Edit stimuli & selections',
          onclick: ctx => ctx.prepare.open('stimuli', columnStimulus(ctx.engine, columnSettingsOf(ctx.settings))?.id),
        },
      },
      selectionField('eventSelectionId', 'Events', getEventsSelections, commonIs(s => eventColumns(s), true), {
        label: 'Edit events & selections',
        onclick: ctx => ctx.prepare.open('events', columnStimulus(ctx.engine, columnSettingsOf(ctx.settings))?.id),
      }),
      {
        kind: 'enum',
        key: 'columnOccurrence',
        valueKind: 'number',
        label: 'Occurrence',
        options: ctx => columnOccurrenceOptions(ctx.engine, columnSettingsOf(ctx.settings)),
        read: (settings, engine) => String(columnOccurrenceOf(engine, columnSettingsOf(settings))),
        default: '0',
        showWhen: commonIs(s => eventColumns(s), true),
      },
    ],
  },
  event: entitySection({
    title: 'Events',
    definition: "Something on a recording's clock, such as a stimulus onset, a response or a task that lasts.",
    settingsKey: 'eventSelectionId',
    getSelections: getEventsSelections,
    library: 'events',
    editLabel: 'Edit events & selections',
    passSelectedStimulus: true,
    // No events on the plot's stimulus: nothing to narrow. The time range's
    // Events row then says "None" and imports them: one Events row either way.
    shownFor: (engine, stimulusIds) => stimulusIds.some(id => stimulusEvents(engine, id).length > 0),
  }),
  eyeMovement: entitySection({
    title: 'Eye movements',
    definition: 'Gaze sorted by type: fixations, saccades, blinks and others.',
    settingsKey: 'categorySelectionId',
    getSelections: getCategoriesSelections,
    library: 'eyeMovements',
    editLabel: 'Edit eye-movement types & selections',
    fact: classifiedByFact,
  }),
  metric: {
    key: 'metric',
    title: 'Metric',
    definition: 'A number computed from gaze, such as dwell time or fixation count.',
    stage: 'calculation',
    fields: [
      {
        kind: 'metrics',
        key: 'metricInstanceIds',
        showWhen: ctx => !!resolvePlotDefinition(ctx.item.type).consumesMetrics,
        edit: {
            label: 'Edit metric library',
            onclick: ctx => {
              const contract = resolvePlotDefinition(ctx.item.type).consumesMetrics
              if (!contract) return
              const state = ctx.common(s => (s.metricInstanceIds as string[] | undefined) ?? [])
              // Mixed selection: neutral empty selection; picking applies to all.
              const safeIds = state.mixed ? [] : state.value
              const handlers = metricHandlers(ctx.engine, ctx.workspace, !!contract.multiSelect, () => safeIds, ids =>
                ctx.update({ metricInstanceIds: ids })
              )
              void ctx.modalState.open(metricLibraryModal, { contract, ...handlers })
            },
        },
      },
      {
        kind: 'info',
        description:
          'Hidden only: the values still count fixations in no AOI. To leave them out of the values, set Fixations in no AOI to Skip in the metric.',
        showWhen: hidesCountedEntries,
      },
    ],
  },
  timelineRange: TimelineRangeSection,
}

/**
 * The stage a pane entry renders under: a schema entry's own, or its shared
 * section's. Every shared component section narrows which data goes in.
 */
export function paneSectionStage(entry: PaneSectionEntry): PaneStage {
  if (typeof entry !== 'string' && 'fields' in entry) return entry.stage
  const key = paneSectionKey(entry)
  const shared = SHARED_SECTIONS[key]
  if (!shared) throw new Error(`[pane] Unknown shared section "${key}"`)
  return 'fields' in shared ? shared.stage : 'data'
}

/**
 * The section keys a mixed-type bulk pane may render for `types`: every shared
 * key, minus `metric` unless all types consume metrics under an IDENTICAL
 * contract — the pane filters and writes through the representative's
 * contract, so any divergence would let one type's edit violate another's.
 */
export function crossTypeSectionKeys(types: readonly string[]): ReadonlySet<string> {
  const keys = new Set(Object.keys(SHARED_SECTIONS))
  const contracts = types.map(t => resolvePlotDefinition(t).consumesMetrics)
  const first = contracts[0]
  const sameShape = (a: unknown, b: unknown): boolean => {
    if (a === b) return true
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
  }
  const metricsCompatible = contracts.every(
    c =>
      !!c &&
      !!first &&
      (c.multiSelect ?? false) === (first.multiSelect ?? false) &&
      c.windowing === first.windowing &&
      c.crossParticipant === first.crossParticipant &&
      sameShape(c.outputShape, first.outputShape)
  )
  if (!metricsCompatible) keys.delete('metric')
  return keys
}
