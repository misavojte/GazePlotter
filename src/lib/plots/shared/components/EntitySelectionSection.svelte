<script lang="ts" module>
  import type { Component } from 'svelte'
  import type { DataEngine } from '$lib/data/engine'
  import type { DataCapabilityRequirements } from '$lib/data/types'
  import type { ModalDefinition } from '$lib/modals/defineModal'

  /**
   * Everything that distinguishes one entity axis's section from another's.
   * The five axes (participants, AOIs, stimuli, events, eye-movement types)
   * are this ONE component with different configs bound in `SHARED_SECTIONS`.
   */
  export interface EntitySectionConfig {
    /** Section header, e.g. "Areas of Interest". */
    title: string
    /** One sentence defining the entity, on the title's hover. */
    definition: string
    /** The plot-settings key holding the picked selection id. */
    settingsKey: string
    /** The engine's global (stimulus-independent) selection list. */
    getSelections: (
      engine: DataEngine
    ) => readonly { id: number; name: string }[]
    /** The entity modal the edit link opens. */
    modal: ModalDefinition<Component<any>, any>
    /** What "Edit…" beside the select opens, e.g. "Edit AOIs & selections"
     *  (its tooltip and accessible name). */
    editLabel: string
    /** Open the modal on the representative's stimulus (stimulus-scoped
     *  modal surfaces: AOIs, events). */
    passSelectedStimulus?: boolean
    /** A boolean setting beneath the picker, shown only when an edit target has
     *  `key`; `summary` names the deviation in the collapsed header. */
    toggle?: { key: string; label: string; summary: string }
    /** Dataset capabilities the section needs — the plot definitions'
     *  `requireCapabilities` vocabulary, evaluated by `hasCapabilities`.
     *  Only the event axis sets this (events are a dataset-level capability);
     *  the other axes always exist. Absent = always shown. */
    requireCapabilities?: DataCapabilityRequirements
  }
</script>

<script lang="ts">
  /**
   * THE entity-axis pane section — one config per selection-bearing axis
   * (participants, AOIs, stimuli, events, eye-movement types): picks which named
   * SELECTION the plot narrows that axis to, plus the single edit link into the axis's
   * modal (names, colors, merges, selections — one surface). Selections are
   * global, so the option list is stimulus-independent —
   * `config.getSelections(engine)` plus a leading "All" (unset / id 0 = no
   * narrowing; self-healing on unknown ids). "All" is the only built-in — the
   * layer-off narrowings are seeded rows inside the lists themselves.
   *
   * A bespoke component (not a schema section) because the `Select` +
   * edit-link pair and the "0 = All" summary don't fit the schema field
   * layout; it mirrors `TimelineRangeSection`'s shape and reuses
   * `createBulkContext` for the same "Mixed"-aware single/bulk editing every
   * pane section gets.
   */
  import { Select, InputCheck } from '$lib/shared/components'
  import { PaneSection } from '$lib/workspace/pane'
  import { getGazePlotterSession } from '$lib/session'
  import { ALL_SELECTION_LABEL } from '$lib/data/types'
  import { createCommandSourcePlotPattern } from '$lib/workspace/commands'
  import { createBulkContext } from './sections/common'
  import { INCLUDED_LABEL } from './sections/labels'
  import type { PaneSectionItem } from '../../definePlot'

  interface Props {
    item: PaneSectionItem
    config: EntitySectionConfig
  }

  let { item, config }: Props = $props()

  const { engine, modalState } = getGazePlotterSession()
  const source = $derived(createCommandSourcePlotPattern(item, 'pane'))
  const bulk = createBulkContext<Record<string, unknown>>(() => item)

  const selections = $derived(config.getSelections(engine))
  const options = $derived([
    { value: '0', label: ALL_SELECTION_LABEL },
    ...selections.map(s => ({ value: String(s.id), label: s.name })),
  ])

  // Bulk-aware: the id common to every edit target, or "Mixed" when they
  // differ. `?? 0` folds unset into the "All" option value.
  const state = $derived(
    bulk.common(s => (s[config.settingsKey] as number | undefined) ?? 0)
  )

  // Non-null when the axis carries a toggle and some edit target (the set
  // `bulk` writes to) has its setting.
  const toggle = $derived.by(() => {
    const t = config.toggle
    if (!t) return null
    const present = bulk.common(s => t.key in s)
    if (!present.value && !present.mixed) return null
    return { ...t, state: bulk.common(s => (s[t.key] as boolean | undefined) ?? false) }
  })

  const summary = $derived.by(() => {
    if (state.mixed) return 'Mixed'
    const baseName = !state.value
      ? ALL_SELECTION_LABEL
      : (selections.find(s => s.id === state.value)?.name ?? ALL_SELECTION_LABEL)
    // Only deviations from the default surface in the summary.
    if (toggle?.state.mixed) return `${baseName} (mixed ${toggle.summary})`
    if (toggle?.state.value) return `${baseName} - ${toggle.summary}`
    return baseName
  })
</script>

{#if engine.hasCapabilities(config.requireCapabilities)}
<PaneSection
  title={config.title}
  definition={config.definition}
  {summary}
  onReset={(!state.mixed && !!state.value) || (toggle && !toggle.state.mixed && toggle.state.value)
    ? () =>
        bulk.updateEach(s => ({
          [config.settingsKey]: 0,
          ...(config.toggle && config.toggle.key in s ? { [config.toggle.key]: false } : {}),
        }))
    : undefined}
>
  <Select
    {options}
    label={INCLUDED_LABEL}
    compact
    value={String(state.value ?? 0)}
    mixed={state.mixed}
    editAction={{
      label: config.editLabel,
      onclick: () =>
        void modalState.open(config.modal, {
          source,
          ...(config.passSelectedStimulus
            ? { selectedStimulus: String(item.settings.stimulusId ?? 0) }
            : {}),
        }),
    }}
    onchange={e => bulk.update({ [config.settingsKey]: Number(e.detail) })}
  />
  {#if toggle}
    <InputCheck
      label={toggle.label}
      compact
      checked={!!toggle.state.value}
      mixed={toggle.state.mixed}
      onchange={e => bulk.updateEach(s => (toggle.key in s ? { [toggle.key]: (e as CustomEvent<boolean>).detail } : null))}
    />
  {/if}
</PaneSection>
{/if}
