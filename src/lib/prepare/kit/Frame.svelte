<script lang="ts">
  import type { Snippet } from 'svelte'
  import ChevronLeft from 'lucide-svelte/icons/chevron-left'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'

  /**
   * The frame of every library built from the kit (slice 3b). Left is what
   * it is: the list, an item's page or a task, one at a time. Right is how
   * it looks in the data: the picture, the recordings, the occurrences.
   * Narrow (a phone), one side at a time: the left first, the data one tap
   * away ("Show recordings"), and back the same way.
   */
  interface Props {
    /** The left column's name for screen readers ("Participants"). */
    label: string
    /** The data's name for screen readers (the shown item, "picture"). */
    paneLabel: string
    /** What the data side shows, for the narrow frame's button: "Show recordings". */
    dataName: string
    list: Snippet
    pane: Snippet
  }

  let { label, paneLabel, dataName, list, pane }: Props = $props()

  let width = $state(0)
  let showData = $state(false)
  const narrow = $derived(width > 0 && width <= 640)
</script>

<div class="host" bind:clientWidth={width}>
  <div class="lib" class:narrow class:data={narrow && showData}>
    <section class="side" aria-label={label} hidden={narrow && showData}>
      {#if narrow}
        <button type="button" class="switch" onclick={() => (showData = true)}><span class="text">Show {dataName}</span><ChevronRight size={14} aria-hidden="true" /></button>
      {/if}
      {@render list()}
    </section>
    <section class="pane" aria-label={paneLabel} hidden={narrow && !showData}>
      {#if narrow}
        <button type="button" class="switch back" onclick={() => (showData = false)}><ChevronLeft size={14} aria-hidden="true" /><span class="text">Back to {label}</span></button>
      {/if}
      {@render pane()}
    </section>
  </div>
</div>

<style>
  .host {
    display: flex;
    flex: 1;
    min-height: 0;
    min-width: 0;
  }
  .lib {
    display: grid;
    grid-template-columns: clamp(300px, 36%, 400px) minmax(0, 1fr);
    flex: 1;
    min-height: 0;
    min-width: 0;
    background: var(--c-white);
    color: var(--c-black);
    --c-on: var(--c-black);
  }
  .side {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    border-right: 1px solid var(--c-border);
  }
  /* The data side: one flat grey under every Prepare screen (owner 2026-12-10); the workspace keeps its canvas. */
  .pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    background: var(--c-lightgrey);
  }
  [hidden] {
    display: none;
  }
  /* A phone: one side at a time, the full width. */
  .narrow {
    grid-template-columns: minmax(0, 1fr);
  }
  .narrow .side {
    border-right: 0;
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
    background: var(--c-white);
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
  .switch.back {
    padding-left: 14px;
  }
  .switch.back .text {
    flex: 0 1 auto;
  }
</style>
