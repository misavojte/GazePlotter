<script lang="ts">
  import type { Snippet } from 'svelte'
  import PaneHeader from '$lib/workspace/pane/PaneHeader.svelte'
  import LibraryHead from './LibraryHead.svelte'

  /**
   * One frame for every screen of the library (3.1): the panel's head (the
   * way back and the title, `LibraryHead`), under it the header row where a
   * screen has a menu or a task's status, one scrolling body of Sections and
   * PaneDividers, and the fixed footer on the lists and every task (absent
   * on pages). A page names where its back lands in `back` and its own name
   * in `current`.
   */
  interface Props {
    /** A page: where the head's back lands. */
    back?: { label: string; onselect: () => void }
    current: string
    /** A task: the title (`current`) takes focus as the task opens. */
    task?: boolean
    /** A list head that is itself a menu ("All 13 participants"). */
    head?: Snippet
    /** The header's end slot: one menu trigger ("Advanced" or "More"). */
    end?: Snippet
    foot?: Snippet
    children: Snippet
  }

  let { back, current, task = false, head, end, foot, children }: Props = $props()
</script>

<div class="screen">
  <LibraryHead {back} title={back ? current : undefined} focusTitle={task} />
  {#if head || end}
    <PaneHeader title={current} lead={head} {end} />
  {/if}
  <div class={['body', !head && 'padded']}>
    {@render children()}
  </div>
  {#if foot}{@render foot()}{/if}
</div>

<style>
  /* --edge: where every library's text starts, the panel's content edge (16 px), so the
     list, Find, the pane titles, sections and tasks line up under it. Rows draw their
     hover surface from 8 px and pad the rest. */
  .screen {
    --edge: 16px;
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
  /* A page or a task: a little room under the head's rule. */
  .padded {
    padding-top: 8px;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding-bottom: 16px;
  }
</style>
