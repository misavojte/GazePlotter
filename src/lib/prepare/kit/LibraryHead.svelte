<script lang="ts">
  import PaneBack from '$lib/workspace/pane/PaneBack.svelte'
  import PaneTitle from '$lib/workspace/pane/PaneTitle.svelte'
  import LibraryChip from '$lib/workspace/pane/LibraryChip.svelte'
  import { responsive } from '$lib/workspace/responsive.svelte'
  import { getLibraryHost } from './host'

  /**
   * The panel's head over every screen of a library, as over a plot's
   * settings: the way back, then what the panel is about. The way back
   * always says where it lands: the library this one was opened from, from
   * the screen it opened on; else up one level ("Areas of Interest" from an
   * AOI's page); else the study (its identity). The title is the page's own
   * name (the AOI's), on the list the library's. The stimulus picker stays under the title at every level.
   */
  interface Props {
    /** A page: where back lands. */
    back?: { label: string; onselect: () => void }
    /** A page: its name. The list and tasks show the library's. */
    title?: string
    /** A task: the title takes focus as it opens. */
    focusTitle?: boolean
  }

  const { back, title, focusTitle = false }: Props = $props()
  const host = getLibraryHost()
</script>

{#if host}
  {#if host.from}
    <PaneBack label="Back to {host.from.label}" text={host.from.label} onclick={host.from.onselect} />
  {:else if back}
    <PaneBack label="Back to {back.label}" leaves={false} text={back.label} onclick={back.onselect} />
  {:else if host.lead && !responsive.isMobile}
    <PaneBack label="Back to the study" onclick={host.close}>{@render host.lead(true)}</PaneBack>
  {:else}
    <!-- A phone's identity is the study menu, a button of its own: there the way back says itself. -->
    <PaneBack label="Back to the study" text="Back to the study" onclick={host.close} />
  {/if}
  <PaneTitle title={title ?? host.name} focusOnMount={focusTitle}>
    {#snippet glyph()}<LibraryChip library={host.library} />{/snippet}
  </PaneTitle>
  {@render host.scope?.()}
  <div class="rule"></div>
{/if}

<style>
  .rule {
    flex: none;
    height: 1px;
    background: var(--c-border);
  }
</style>
