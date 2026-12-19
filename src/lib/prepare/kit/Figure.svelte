<script lang="ts">
  import type { Snippet } from 'svelte'
  import { useTooltipAttachment } from '$lib/tooltip'

  /**
   * The one frame of every right side of Prepare: a column at most 720 px
   * wide (`width`), centred across the canvas at a fixed top offset (never centred
   * vertically, so the eye keeps its place when the selection changes),
   * with a title in words, one line on what the figure shows and the
   * concept it teaches, the figure, and one key line under it. Nothing in
   * it aligns with the list on the left. The column scrolls when the figure
   * is taller than the canvas.
   */
  interface Props {
    title: string
    /** What the figure shows and how to read it, in one or two short sentences: on every screen, for those who read before they look. */
    lead: string
    /** The end of the title row: one control that changes what the figure shows. */
    control?: Snippet
    /** The key line under the figure: how to read its marks. */
    key?: string
    /** The column's width at most, px: wider for a table of many columns. */
    width?: number
    children: Snippet
  }

  let { title, lead, control, key, width = 720, children }: Props = $props()
  const tooltip = useTooltipAttachment()
</script>

<div class="scroll">
  <div class="column" style:max-width="{width}px">
    <div class="title-row">
      <h2 class="title" {@attach tooltip({ content: title, whenClipped: true })}>{title}</h2>
      {#if control}<div class="control">{@render control()}</div>{/if}
    </div>
    <p class="lead">{lead}</p>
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
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  /* A control that leaves the title no room goes under it. */
  .title-row {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    min-height: 32px;
  }
  .title {
    flex: 1 1 200px;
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
    flex: 0 1 auto;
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
    /* No room beside it and no pointer for a tooltip: a long title takes more lines. */
    .title {
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }
</style>
