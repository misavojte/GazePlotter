<script lang="ts">
  import {
    PANE_STAGES,
    paneSectionKey,
    type PaneSectionEntry,
    type SchemaPaneSectionEntry,
  } from '$lib/plots/definePlot'
  import type { AllGridTypes } from '..'
  import SchemaSection from '$lib/plots/shared/components/sections/SchemaSection.svelte'
  import PaneStage from './PaneStage.svelte'
  import {
    SHARED_SECTIONS,
    paneSectionStage,
    type SharedPaneSection,
  } from '$lib/plots/shared/components/sections'

  interface Props {
    /** The plot's sections, in declared order. */
    sections: PaneSectionEntry[]
    /** The representative item; each section reads the live edit-target set
     *  from the `paneEditItems` context for bulk display/writes. */
    item: AllGridTypes
  }

  let { sections, item }: Props = $props()

  // One rule for every plot: sections render under their stage (Data,
  // Method, Visualization) in that fixed order, keeping the declared order
  // inside a stage. An empty stage draws nothing.
  const stages = $derived(
    PANE_STAGES.map(stage => ({
      ...stage,
      sections: sections.filter(s => paneSectionStage(s) === stage.key),
    })).filter(stage => stage.sections.length > 0)
  )

  // Loud failure: a definition referencing an unknown shared-section key is a
  // registration bug, not something to render around.
  function resolveShared(key: string): SharedPaneSection {
    const entry = SHARED_SECTIONS[key]
    if (!entry) throw new Error(`[pane] Unknown shared section key "${key}"`)
    return entry
  }

  const isSchema = (e: SharedPaneSection): e is SchemaPaneSectionEntry =>
    'fields' in e
</script>

{#each stages as stage, i (stage.key)}
  <PaneStage label={stage.label} first={i === 0}>
  {#each stage.sections as section (paneSectionKey(section))}
    {#if typeof section === 'string'}
      {const resolved = $derived(resolveShared(section))}
      {#if isSchema(resolved)}
        <SchemaSection {item} entry={resolved} />
      {:else}
        {const Section = $derived(resolved)}
        <Section {item} />
      {/if}
    {:else if 'fields' in section}
      <SchemaSection {item} entry={section} />
    {:else}
      {const resolved = $derived(resolveShared(section.key))}
      {#if isSchema(resolved)}
        <!-- `props` on a schema key are entry-field overrides (e.g.
             metric-correlation's plural title for 'metric'). -->
        <SchemaSection
          {item}
          entry={{ ...resolved, ...section.props } as SchemaPaneSectionEntry}
        />
      {:else}
        {const Section = $derived(resolved)}
        <Section {item} {...section.props} />
      {/if}
    {/if}
  {/each}
  </PaneStage>
{/each}
