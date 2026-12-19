<script lang="ts">
  import type { Snippet } from 'svelte'

  interface Props {
    title: string
    /** In place of the title text: a breadcrumb or tabs, in the same frame and type. */
    lead?: Snippet
    /** A tool at the right end (a ⋯ menu); it never shrinks. */
    end?: Snippet
    /** The title in the middle, as a sheet's is. */
    centered?: boolean
  }

  const { title, lead, end, centered = false }: Props = $props()
</script>

<div class={['pane-header', centered && 'centered']}>
  <!-- The plot's name alone: the pane is obviously its settings, and the
       aria-label on the pane says so for screen readers. -->
  {#if lead}
    <div class="title lead">{@render lead()}</div>
  {:else}
    <span class="title">{title}</span>
  {/if}
  {#if end}<span class="end">{@render end()}</span>{/if}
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
</style>
