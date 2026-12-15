<script lang="ts">
  import type { Snippet } from 'svelte'
  import { useTooltipAction } from '$lib/tooltip'

  /**
   * The one frame of every right side of Prepare: a column at most 720 px
   * wide, centred across the canvas at a fixed top offset (never centred
   * vertically, so the eye keeps its place when the selection changes),
   * with a title in words, one line on what the figure shows and the
   * concept it teaches, the figure, and one key line under it. Nothing in
   * it aligns with the list on the left. The column scrolls when the figure
   * is taller than the canvas.
   */
  interface Props {
    title: string
    /** What the figure shows, in one or two sentences. */
    lead?: string
    /** The end of the title row: one control that changes what the figure shows. */
    control?: Snippet
    /** The key line under the figure: how to read its marks. */
    key?: string
    children: Snippet
  }

  let { title, lead, control, key, children }: Props = $props()
  const tooltipAction = useTooltipAction()
</script>

<div class="scroll">
  <div class="column">
    <div class="title-row">
      <h2 class="title" use:tooltipAction={{ content: title, whenClipped: true }}>{title}</h2>
      {#if control}<div class="control">{@render control()}</div>{/if}
    </div>
    {#if lead}<p class="lead">{lead}</p>{/if}
    <div class="figure">{@render children()}</div>
    {#if key}<p class="key">{key}</p>{/if}
  </div>
</div>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: flex;
    justify-content: center;
    padding: 56px 32px 40px;
    box-sizing: border-box;
  }
  .column {
    width: 100%;
    max-width: 720px;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .title-row {
    display: flex;
    align-items: center;
    gap: 16px;
    min-height: 32px;
  }
  .title {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    line-height: 24px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .control {
    flex: none;
  }
  .lead {
    margin: 4px 0 0;
    font-size: var(--text-md);
    line-height: 19px;
    color: var(--c-darkgrey);
  }
  .figure {
    margin-top: 22px;
    min-width: 0;
  }
  .key {
    margin: 18px 0 0;
    font-size: var(--text-sm);
    line-height: 17px;
    color: var(--c-darkgrey);
  }
  @container library (max-width: 640px) {
    .scroll {
      padding: 24px 16px 32px;
    }
  }
</style>
