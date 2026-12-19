<script lang="ts">
  import type { Snippet } from 'svelte'
  import ArrowLeft from 'lucide-svelte/icons/arrow-left'
  import { useTooltipAttachment } from '$lib/tooltip'

  /**
   * The panel's first line when it is not the study: the study's identity
   * with the way back, the same line over a plot's settings and over a
   * library. Its whole width is the button.
   */
  interface Props {
    /** What it does, for screen readers and the tooltip ("Back to the study"). */
    label: string
    /** The key that does the same, shown in the tooltip. */
    key?: string
    onclick: () => void
    /** Where it lands, in the type of the study's name: an arrow and the word. */
    text?: string
    /** The way back leaves the panel's place (the study, the library); false: up one level inside it. */
    leaves?: boolean
    /** In place of `text`: the host's own line (the study's identity). */
    children?: Snippet
  }

  const { label, key = 'Esc', onclick, leaves = true, text, children }: Props = $props()
  const tooltip = useTooltipAttachment()
</script>

<div class="top">
  <button type="button" class="lead" data-back={leaves ? "leave" : "up"} {onclick} aria-label={label} {@attach tooltip({ content: `${label} (${key})`, position: 'right', beside: '[data-pane]' })}>
    {#if text !== undefined}
      <span class="arrow"><ArrowLeft size={16} strokeWidth={2} aria-hidden="true" /></span>
      <span class="text">{text}</span>
    {:else}
      {@render children?.()}
    {/if}
  </button>
</div>

<style>
  .top {
    flex: none;
    display: flex;
    align-items: center;
    box-sizing: border-box;
    height: 52px;
    padding: 0 8px;
  }

  .lead {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    height: 36px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--rounded-field);
    background: none;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--transition-fast) ease;
  }

  /* The study's line without its mark: one slot for the arrow, the word 16 px after it. */
  .arrow {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    margin-right: 16px;
  }

  .text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-md);
    font-weight: 600;
  }

  .lead:hover,
  .lead:focus-visible {
    background: var(--c-well);
  }

  .lead:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
</style>
