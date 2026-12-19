<script lang="ts">
  import type { Snippet } from 'svelte'
  import ChevronLeft from 'lucide-svelte/icons/chevron-left'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'
  import { responsive } from '$lib/workspace/responsive.svelte'
  import { portal } from '$lib/shared/placement'
  import { comesBack, drill } from '$lib/shared/motion'
  import { getLibraryHost } from './host'

  /**
   * The frame of every library built from the kit (slice 3b). The list
   * side is what it is (the page's first line, then the list, an item's page
   * or a task, one at a time) and sits in the workspace's panel. The data
   * side is how it looks in the data (the picture, the recordings, the
   * occurrences) and goes to the grey surface over the board, drilling in
   * with the panel's view (`drill`).
   * A phone, one side at a time: the list first, the data one tap away
   * ("Show recordings"), and back the same way.
   */
  interface Props {
    /** The left column's name for screen readers ("Participants"). */
    label: string
    /** The data's name for screen readers (the shown item, "picture"). */
    paneLabel: string
    /** What the data side shows, for the phone's button: "Show recordings". */
    dataName: string
    list: Snippet
    pane: Snippet
    /** On a phone, whether the data side is in front. */
    showData: boolean
  }

  let { label, paneLabel, dataName, list, pane, showData = $bindable() }: Props = $props()

  const host = getLibraryHost()
  const dataBack = comesBack(() => host?.covered ?? false)
</script>

{#if responsive.isMobile}
  <section class="side phone" aria-label={label} hidden={showData}>
    <div class="list">{@render list()}</div>
    <button type="button" class="switch" onclick={() => (showData = true)}><span class="text">Show {dataName}</span><ChevronRight size={14} aria-hidden="true" /></button>
  </section>
  <section class="data" aria-label={paneLabel} hidden={!showData}>
    <button type="button" class="switch back" onclick={() => (showData = false)}><ChevronLeft size={14} aria-hidden="true" /><span class="text">Back to {label}</span></button>
    {@render pane()}
  </section>
{:else}
  <section class="side" aria-label={label}>
    <div class="list">{@render list()}</div>
  </section>
  {#if host?.stage}
    <section
      class="data staged"
      data-library-page
      aria-label={paneLabel}
      hidden={host.covered}
      {@attach portal(host.stage)}
      {@attach dataBack}
      in:drill|global={{ way: 'forward' }}
    >
      {@render pane()}
    </section>
  {/if}
{/if}

<style>
  .side {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    min-width: 0;
  }
  .list {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    min-width: 0;
  }
  /* The data side: one flat grey, the workspace's canvas. */
  .data {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    min-width: 0;
    background: var(--c-canvas);
    color: var(--c-black);
    font-size: var(--text-md);
    line-height: 20px;
  }
  /* Over the board, the whole field right of the panel. */
  .staged {
    position: absolute;
    inset: 0;
    pointer-events: auto;
  }
  /* The width the narrow rules (@container library) read: the data side's, and on a phone, where it fills the screen, the list side's too. */
  .data,
  .phone {
    container: library / inline-size;
  }
  [hidden] {
    display: none;
  }
  .switch {
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: var(--hit-coarse, 44px);
    padding: 0 16px 0 20px;
    border: 0;
    border-bottom: 1px solid var(--c-border);
    background: var(--c-panel);
    color: var(--c-info);
    font: inherit;
    font-size: var(--text-md);
    text-align: left;
    cursor: pointer;
  }
  .switch .text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Under the list, over the foot: the way to the data is one tap from where the thumb rests. */
  .side .switch {
    border-bottom: 0;
    border-top: 1px solid var(--c-border);
  }
  .switch.back {
    padding-left: 14px;
  }
  .switch.back .text {
    flex: 0 1 auto;
  }
</style>
