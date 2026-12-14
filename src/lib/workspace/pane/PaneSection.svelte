<script lang="ts">
  import type { Snippet } from 'svelte'
  import { setPaneRowLayout } from '$lib/shared/components/paneRow'
  import { registerStageReset } from './paneStage'

  interface Props {
    /** A plain heading over the body (a library page's part). A plot's pane
     *  sections have none: their stage heading (Data, Method, Visualization)
     *  names them, and each picker carries its own subject as its label. */
    title?: string
    /** Puts every setting in the section back to the plot's default. Offered
     *  on the stage heading (↺) while something in the stage differs. */
    onReset?: () => void
    /** fields (default): the body is inset to --edge. list: no inset, so list rows draw their own 8 px inset. */
    body?: 'fields' | 'list'
    children: Snippet
  }

  let { title, onReset, body = 'fields', children }: Props = $props()

  // Every labelled control inside lays out as one pane row (label | control).
  setPaneRowLayout()
  registerStageReset(() => onReset)
</script>

<section class="pane-section" class:titled={title !== undefined}>
  {#if title !== undefined}
    <h3 class="title">{title}</h3>
  {/if}
  <div class="body" data-pane-body class:list={body === 'list'}>
    {@render children()}
  </div>
</section>

<style>
  .pane-section {
    display: flex;
    flex-direction: column;
  }

  /* Sections of one stage follow each other with a small gap, no rule: the
     stage heading groups them, the space tells one subject from the next. */
  .pane-section:not(:first-child) {
    margin-top: 8px;
  }

  .pane-section.titled {
    padding-top: 8px;
  }

  .title {
    display: flex;
    align-items: center;
    height: 32px;
    margin: 0;
    padding: 0 var(--edge, 16px);
    font-size: var(--text-md);
    font-weight: 600;
    line-height: 20px;
    color: var(--c-black);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .body {
    display: flex;
    flex-direction: column;
    padding: 0 var(--edge, 16px);
  }

  .body.list {
    padding-left: 0;
    padding-right: 0;
  }
</style>
