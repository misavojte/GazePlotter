<script lang="ts">
  import type { Snippet } from 'svelte'
  import { useTooltipAction } from '$lib/tooltip'

  /**
   * The round button on a scrolling edge, as on the figure carousel: more
   * that way. Centred on the edge's height.
   */
  interface Props {
    side: 'left' | 'right'
    label: string
    onclick: () => void
    children: Snippet
  }

  let { side, label, onclick, children }: Props = $props()
  const tooltipAction = useTooltipAction()
</script>

<button type="button" class="edge {side}" aria-label={label} use:tooltipAction={{ content: label }} {onclick}>{@render children()}</button>

<style>
  .edge {
    position: absolute;
    top: 50%;
    z-index: 3;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    margin-top: -18px;
    padding: 0;
    border: 1px solid var(--c-border-overlay);
    border-radius: 50%;
    background: var(--c-white);
    color: var(--c-black);
    cursor: pointer;
  }
  .edge:hover {
    background: var(--c-lightgrey);
  }
  .edge:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
  }
  .left {
    left: -6px;
  }
  .right {
    right: -6px;
  }
</style>
