<script lang="ts">
  import type { Snippet } from 'svelte'
  import { useTooltipAction } from '$lib/tooltip'
  import PaneHeader from '$lib/workspace/pane/PaneHeader.svelte'
  import Place from './Place.svelte'

  /**
   * One frame for every screen of the library (3.1): the pane header with
   * the place bar (on a page, the back link with no rule under it) and at
   * most one menu trigger, one scrolling body of
   * Sections and PaneDividers, and the fixed footer on the lists and
   * every task (absent on pages).
   */
  interface Props {
    trail?: readonly { label: string; onselect: () => void }[]
    current: string
    /** False when the body shows the name itself (an AOI or selection page). */
    showTitle?: boolean
    /** In place of the place bar: a list head that is itself a menu ("All 13 participants"), or a title edited in place. */
    head?: Snippet
    /** The header's end slot: one menu trigger ("Advanced" or "More"). */
    end?: Snippet
    foot?: Snippet
    children: Snippet
  }

  let { trail = [], current, showTitle = true, head, end, foot, children }: Props = $props()
  const tooltipAction = useTooltipAction()
  /** A page: a back link above its content, nothing else on that line. */
  const page = $derived(trail.length > 0 && !head)
</script>

{#snippet lead()}<Place {trail} {current} showTitle={page ? false : showTitle} />{/snippet}

<div class="screen" class:page>
  <PaneHeader title={current} lead={head ?? lead} {end} />
  <div class="body">
    <!-- A page's fixed title stands under its back link, never beside it (the header keeps it for screen readers). -->
    {#if page && showTitle}<p class="page-title" aria-hidden="true" use:tooltipAction={{ content: current, whenClipped: true }}>{current}</p>{/if}
    {@render children()}
  </div>
  {#if foot}{@render foot()}{/if}
</div>

<style>
  /* --edge: where every library's text starts, the dialog title's inset (20 px), so the
     list, Find, the pane titles, sections and tasks line up under it. Rows draw their
     hover surface from 8 px and pad the rest. */
  .screen {
    --edge: 20px;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    min-width: 0;
    color: var(--c-black);
    font-size: var(--text-md);
    line-height: 20px;
  }
  .screen :global(.pane-header) {
    padding-left: var(--edge);
  }
  /* A page under its back link: no rule between them, only a small margin, so the back link reads as part of the page. */
  .page :global(.pane-header) {
    min-height: 40px;
    border-bottom: 0;
  }
  .page .body > :global(:first-child) {
    padding-top: 2px;
  }
  /* A fixed title, the size of an editable one, so every page starts the same way. */
  .page-title {
    margin: 0;
    padding: 2px var(--edge) 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 18px;
    font-weight: 650;
    line-height: 36px;
    color: var(--c-black);
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding-bottom: 16px;
  }
</style>
