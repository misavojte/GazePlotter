<script lang="ts" module>
  import type { DataEngine } from '$lib/data/engine'
  import type { Library } from '$lib/prepare/panelState.svelte'
  import type { PaneSectionItem } from '../../definePlot'

  /**
   * Everything that distinguishes one entity axis's section from another's.
   * The five axes (participants, AOIs, stimuli, events, eye-movement types)
   * are this ONE component with different configs bound in `SHARED_SECTIONS`.
   */
  export interface EntitySectionConfig {
    /** The picker's label, the axis's name, e.g. "Areas of Interest". */
    title: string
    /** One sentence defining the entity, on the label's hover. */
    definition: string
    /** The plot-settings key holding the picked selection id. */
    settingsKey: string
    /** The engine's global (stimulus-independent) selection list; `picked`: the id the plot has. `aside`: a short count at the menu row's end. */
    getSelections: (
      engine: DataEngine,
      picked: number
    ) => readonly { id: number; name: string; aside?: string }[]
    /** The Prepare tab the edit link opens. */
    library: Library
    /** What "Edit…" beside the select opens, e.g. "Edit AOIs & selections"
     *  (its tooltip and accessible name). */
    editLabel: string
    /** Open the tab on the representative's stimulus (the stimulus-scoped
     *  tabs: AOIs, events). */
    passSelectedStimulus?: boolean
    /** A boolean setting beneath the picker, shown only when an edit target has `key`. */
    toggle?: { key: string; label: string }
    /** Whether the section shows for the stimuli of the plots edited: only
     *  the event axis sets it, since a stimulus may have no events, and then
     *  the time range's Events row says so and brings them. Absent: always shown. */
    shownFor?: (engine: DataEngine, stimulusIds: readonly number[]) => boolean
    /** One read-only fact under the picker ("Classified by"), or null where the plot has none. */
    fact?: (engine: DataEngine, item: PaneSectionItem) => { label: string; lines: string[] } | null
  }
</script>

<script lang="ts">
  /**
   * THE entity-axis pane section — one config per selection-bearing axis
   * (participants, AOIs, stimuli, events, eye-movement types): picks which named
   * SELECTION the plot narrows that axis to, plus the single edit link into the axis's
   * Prepare tab (names, colors, merges, selections: one surface). Selections are
   * global, so the option list is stimulus-independent —
   * `config.getSelections(engine)` plus a leading "All" (unset / id 0 = no
   * narrowing; self-healing on unknown ids). "All" is the only built-in — the
   * layer-off narrowings are seeded rows inside the lists themselves.
   *
   * A bespoke component (not a schema section) because the `Select` +
   * edit-link pair and the "0 = All" option don't fit the schema field
   * layout; it mirrors `TimelineRangeSection`'s shape and reuses
   * `createBulkContext` for the same "Mixed"-aware single/bulk editing every
   * pane section gets.
   */
  import { Select, InputCheck } from '$lib/shared/components'
  import { PaneSection } from '$lib/workspace/pane'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { ALL_SELECTION_LABEL } from '$lib/data/types'
  import { createBulkContext } from './sections/common'

  interface Props {
    item: PaneSectionItem
    config: EntitySectionConfig
  }

  let { item, config }: Props = $props()

  const { engine, prepare } = getGazePlotterSession()
  const bulk = createBulkContext<Record<string, unknown>>(() => item)

  const shown = $derived(
    !config.shownFor ||
      config.shownFor(
        engine,
        bulk.distinct(s => s.stimulusId).filter(id => typeof id === 'number')
      )
  )
  const fact = $derived(config.fact?.(engine, item) ?? null)
  // Bulk-aware: the id common to every edit target, or "Mixed" when they
  // differ. `?? 0` folds unset into the "All" option value.
  const state = $derived(
    bulk.common(s => (s[config.settingsKey] as number | undefined) ?? 0)
  )
  const options = $derived([
    { value: '0', label: ALL_SELECTION_LABEL },
    ...config.getSelections(engine, state.value ?? 0).map(s => ({ value: String(s.id), label: s.name, aside: s.aside })),
  ])

  // Non-null when the axis carries a toggle and some edit target (the set
  // `bulk` writes to) has its setting.
  const toggle = $derived.by(() => {
    const t = config.toggle
    if (!t) return null
    const present = bulk.common(s => t.key in s)
    if (!present.value && !present.mixed) return null
    return { ...t, state: bulk.common(s => (s[t.key] as boolean | undefined) ?? false) }
  })

</script>

{#if shown}
<PaneSection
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
    label={config.title}
    definition={config.definition}
    compact
    value={String(state.value ?? 0)}
    mixed={state.mixed}
    editAction={{
      label: config.editLabel,
      onclick: () =>
        prepare.open(
          config.library,
          config.passSelectedStimulus ? Number(item.settings.stimulusId ?? 0) : undefined
        ),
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
  {#if fact}
    <PaneFactRow label={fact.label} lines={fact.lines} />
  {/if}
</PaneSection>
{/if}
