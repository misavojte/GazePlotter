<script lang="ts" module>
  /** One entry of a lane view's key: the mark as the lanes draw it, and what it stands for. */
  export interface KeyEntry {
    /** band: a recording's grey band (`colour` a CSS background, the band's grey by default); line: a plotted signal or a threshold. */
    shape: 'band' | 'line'
    colour?: string
    label: string
  }
</script>

<script lang="ts">
  import { BAND } from './lane'

  /** The key of a lane view (recordings, a trace, a timeline): each mark once, with its words, wrapping as the width allows. */
  let { keys }: { keys: readonly KeyEntry[] } = $props()
</script>

<div class="keys">
  {#each keys as key, i (i)}
    <span class="k">
      <span class="swatch {key.shape}" style:background={key.colour ?? (key.shape === 'band' ? BAND : 'var(--c-black)')}></span>
      {key.label}
    </span>
  {/each}
</div>

<style>
  .keys {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 22px;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .k {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .swatch {
    flex: none;
    width: 20px;
  }
  .band {
    height: 14px;
    border-radius: 2px;
  }
  .line {
    height: 2px;
  }
</style>
