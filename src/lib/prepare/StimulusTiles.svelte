<script lang="ts">
  import type { Snippet } from 'svelte'

  /**
   * The grid of stimulus tiles (StimulusTile) in a figure: four to a row
   * across the figure's column, two on a narrow canvas. The Stimuli and the
   * AOIs overviews lay out the same way.
   */
  interface Props {
    children: Snippet
  }

  let { children }: Props = $props()
</script>

<div class="grid" aria-label="Stimuli">{@render children()}</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 24px 20px;
    align-content: start;
  }
  @container library (max-width: 640px) {
    .grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
