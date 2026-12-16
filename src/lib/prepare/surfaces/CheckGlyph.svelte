<script lang="ts">
  import type { CheckKey } from '$lib/data/library/surfaces'

  /**
   * What a check is about, drawn small: the screen's grid of pixels, its
   * real width, the eye before it, the picture on it, the corner gaze is
   * counted from. `picture` draws the surface as a picture, for gaze mapped
   * onto one. Decorative.
   */
  let { check, picture = false }: { check: CheckKey; picture?: boolean } = $props()
</script>

<svg width="40" height="30" viewBox="0 0 40 30" aria-hidden="true">
  {#if check === 'distance'}
    <circle class="ink" cx="7" cy="15" r="5.5" />
    <circle class="dot" cx="9.5" cy="15" r="2.2" />
    <path class="measure" d="M14 15 H34" />
    <path class="ink" d="M36 4 V26" />
  {:else}
    <rect class="ink" x="4" y={check === 'size' ? 2 : 4} width="32" height={check === 'size' ? 18 : 22} rx="1" />
    {#if check === 'size'}
      <path class="measure" d="M4 26 H36 M4 23.5 V28.5 M36 23.5 V28.5" />
    {:else if check === 'placement'}
      <rect class="fill" x="11" y="8" width="18" height="14" />
    {:else if check === 'coordinates'}
      <path class="measure" d="M4 4 H16 M4 4 V15" />
      <circle class="dot" cx="4" cy="4" r="2.6" />
    {:else if picture}
      <path class="fill" d="M6 24 L15 12 L21 19 L26 14 L34 24 Z" />
    {:else}
      <path class="grid" d="M12 4 V26 M20 4 V26 M28 4 V26 M4 11.3 H36 M4 18.6 H36" />
    {/if}
  {/if}
</svg>

<style>
  svg {
    flex: none;
    display: block;
    fill: none;
  }
  .ink {
    fill: var(--c-white);
    stroke: var(--c-black);
    stroke-width: 1.25;
  }
  .dot {
    fill: var(--c-black);
  }
  .measure {
    stroke: var(--c-black);
    stroke-width: 1.25;
  }
  .grid {
    stroke: var(--c-midgrey);
  }
  .fill {
    fill: var(--c-faint);
  }
</style>
