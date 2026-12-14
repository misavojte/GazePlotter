<script lang="ts">
  import type { Snippet } from 'svelte'

  /**
   * The line under the way back: what the panel is about, as a picture, a
   * name and, at the end, the verbs that act on it (a plot's Duplicate,
   * Download and Remove; a library has none).
   */
  interface Props {
    title: string
    glyph: Snippet
    verbs?: Snippet
    /** Focus goes to the title when it appears (a task opened by a control that left), so the task is announced. */
    focusOnMount?: boolean
  }

  const { title, glyph, verbs, focusOnMount = false }: Props = $props()

  function takeFocus(heading: HTMLElement) {
    if (focusOnMount && (document.activeElement === document.body || document.activeElement === null)) heading.focus({ preventScroll: true })
  }
</script>

<div class="plot">
  <span class="glyph">{@render glyph()}</span>
  <h2 tabindex="-1" {@attach takeFocus}>{title}</h2>
  {@render verbs?.()}
</div>

<style>
  .plot {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 44px;
    padding: 0 16px 8px 8px;
  }

  /* The picture the list of plots and the Add plot menu show for it; for
     several plots, the stack the title counts. */
  .glyph {
    flex: none;
    display: grid;
    place-items: center;
    width: 40px;
    height: 28px;
    color: var(--c-darkgrey);
  }

  h2:focus {
    outline: none;
  }

  h2 {
    flex: 1 1 auto;
    min-width: 0;
    margin: 0;
    font-size: var(--text-lg);
    font-weight: 600;
    letter-spacing: -0.01em;
    line-height: 20px;
    color: var(--c-black);
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
