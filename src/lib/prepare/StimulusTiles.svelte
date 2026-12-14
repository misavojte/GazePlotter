<script lang="ts">
  import type { Snippet } from 'svelte'

  /**
   * The grid of stimulus tiles (StimulusTile) on a library's canvas: the
   * AOIs' All stimuli and the Stimuli overview lay out the same way.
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
    grid-template-columns: repeat(auto-fill, 162px);
    gap: 12px;
    height: 100%;
    padding: 16px;
    overflow: auto;
    align-content: start;
    box-sizing: border-box;
  }
  @container library (max-width: 640px) {
    .grid {
      grid-template-columns: repeat(auto-fill, 112px);
      padding: 8px;
    }
    .grid :global(.stimulus-thumb) {
      width: 100px;
      height: 63px;
    }
  }
</style>
