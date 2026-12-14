<script lang="ts">
  import type { Snippet } from 'svelte'
  import X from 'lucide-svelte/icons/x'
  import { useTooltipAction } from '$lib/tooltip'

  interface Props {
    title: string
    /** No handler, no button: the phone sheet is dismissed by the swipe. */
    onClose?: () => void
    /** In place of the title text: a breadcrumb or tabs, in the same frame and type. */
    lead?: Snippet
    /** A tool at the right end (a ⋯ menu); it never shrinks. */
    end?: Snippet
    /** The title in the middle, as a sheet's is. */
    centered?: boolean
  }

  const { title, onClose, lead, end, centered = false }: Props = $props()

  const tooltipAction = useTooltipAction()
</script>

<div class="pane-header" class:centered>
  <!-- The plot's name alone: the pane is obviously its settings, and the
       aria-label on the pane says so for screen readers. -->
  {#if lead}
    <div class="title lead">{@render lead()}</div>
  {:else}
    <span class="title">{title}</span>
  {/if}
  {#if end}<span class="end">{@render end()}</span>{/if}
  {#if onClose}
    <button
      type="button"
      class="close"
      onclick={onClose}
      aria-label="Close settings"
      use:tooltipAction={{ content: 'Hide settings', position: 'bottom', horizontalAlign: 'end' }}
    >
      <X size={16} />
    </button>
  {/if}
</div>

<style>
  /* Same type and hairline as the site header and the control cards, so
     the pane reads as part of one app. */
  .pane-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 4px;
    min-height: 64px;
    padding: 0 12px 0 16px;
    background: transparent;
    border-bottom: 1px solid var(--c-border);
  }

  /* Nothing on either side to balance against: the title takes the middle,
     as a sheet's does. */
  .centered {
    padding-inline: 16px;
  }

  .centered .title {
    text-align: center;
  }

  .title {
    flex: 1;
    min-width: 0;
    color: var(--c-black);
    font-size: var(--text-xl);
    letter-spacing: -0.01em;
    font-weight: 600;
    line-height: var(--leading-tight);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lead {
    display: flex;
    align-items: center;
    font-weight: 400;
    overflow: hidden;
  }

  .end {
    display: flex;
    flex: none;
    gap: 2px;
  }

  /* Before the close button: a hairline keeps the verbs apart from it. */
  .end:not(:last-child) {
    margin-right: 4px;
    padding-right: 6px;
    border-right: 1px solid var(--c-border);
  }

  .close {
    background: none;
    border: none;
    cursor: pointer;
    color: var(--c-darkgrey);
    width: 32px;
    height: 32px;
    padding: 0;
    border-radius: var(--rounded-md);
    display: flex;
    align-items: center;
    justify-content: center;
    line-height: 0;
    flex-shrink: 0;
    transition: background-color var(--transition-fast) ease;

    &:hover,
    &:focus-visible {
      background: var(--c-lightgrey);
      color: var(--c-black);
    }
  }
</style>
