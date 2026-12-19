<script lang="ts" module>
  import {
    TOOLTIP_JUMP_THRESHOLD,
    TOOLTIP_TRANSITION_DURATION,
    TOOLTIP_ANIMATION_DURATION,
  } from './const'
  import { portal } from '$lib/shared/placement'

  import { cubicOut } from 'svelte/easing'

  /**
   * Custom animation that decides whether to slide or snap based on distance.
   */
  function tooltipMove(
    node: HTMLElement,
    { from, to }: { from: DOMRect; to: DOMRect }
  ) {
    const dx = from.left - to.left
    const dy = from.top - to.top
    const distance = Math.sqrt(dx * dx + dy * dy)

    // Safety check: if distance is too large, don't animate even if ID matched
    if (distance > TOOLTIP_JUMP_THRESHOLD) return { duration: 0 }

    const style = getComputedStyle(node)
    const transform = style.transform === 'none' ? '' : style.transform

    return {
      duration: TOOLTIP_ANIMATION_DURATION,
      easing: cubicOut,
      tick: (t: number, u: number) => {
        node.style.transform = `${transform} translate(${u * dx}px, ${u * dy}px)`
      },
    }
  }
</script>

<script lang="ts">
  import { fade } from 'svelte/transition'
  import { useTooltip } from './tooltipState.svelte'

  const tooltipState = useTooltip()
</script>

{#each tooltipState.current ? [tooltipState.current] : [] as current (current.id)}
  <aside
    class="tooltip"
    {@attach portal('gp-tooltip-portal-host')}
    animate:tooltipMove
    transition:fade={{ duration: TOOLTIP_TRANSITION_DURATION }}
    style="left: {current.x}px; top: {current.y}px; width: {current.width}px; transform: translateY({-(current.rise ?? 0) * 100}%);"
  >
    {#each current.content as item}
      <div class="tooltip-item">
        {#if item.key !== ''}
          <div class="tooltip-item-title">{item.key}</div>
        {/if}
        <div class="tooltip-item-value">
          {item.value}
        </div>
      </div>
    {/each}
  </aside>
{/each}

<style>
  /* Border-box: the width placed is the width drawn, so the box centres
     on its control (the estimate counts the border and the padding). */
  aside {
    box-sizing: border-box;
    position: fixed;
    font-size: var(--text-xs);
    font-family: var(--font-small);
    /* Stated, not inherited: the tooltip is portalled out of the app's own
       tree, and the size its placement assumed must be the size it renders. */
    line-height: var(--leading-normal);
    background: var(--c-black);
    color: var(--c-white);
    border-radius: var(--rounded-md);
    border: 1px solid color-mix(in srgb, var(--c-white) 12%, transparent);
    z-index: 10000;
    pointer-events: none;
  }

  /* 3px per item makes a 6px gap between groups; the box's own 2px keeps
     the edge inset at 5px. */
  .tooltip {
    padding-block: 2px;
  }
  .tooltip > div {
    padding: 3px 7px;
  }
  /* No case transform: titles carry units and symbols ("/ ms", ρ) that
     uppercasing corrupts. Same size as the value; contrast alone ranks it. */
  .tooltip-item-title {
    color: color-mix(in srgb, var(--c-white) 65%, transparent);
  }
</style>
