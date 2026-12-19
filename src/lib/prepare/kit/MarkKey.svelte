<script lang="ts" module>
  /** One entry of a figure's key: the mark as the figure draws it, and what it stands for. */
  export interface KeyEntry {
    /** band: a recording's grey band (`colour` a CSS background, the band's grey by default); line: a plotted signal, a threshold or a thin lane; bar: a thick lane; dot and square: one fixation or one person, an empty square without a colour. */
    shape: 'band' | 'line' | 'bar' | 'dot' | 'square'
    colour?: string
    label: string
  }
</script>

<script lang="ts">
  import { BAND } from './lane'

  /** The key of a figure: each mark once, with its words, wrapping as the width allows. */
  let { keys }: { keys: readonly KeyEntry[] } = $props()
  const DEFAULT = { band: BAND, line: 'var(--c-black)', bar: 'var(--c-black)', dot: 'var(--c-black)', square: 'none' }
</script>

<div class="keys">
  {#each keys as key, i (i)}
    <span class="k">
      <span class={[`swatch ${key.shape}`, key.shape === 'square' && !key.colour && 'empty']} style:background={key.colour ?? DEFAULT[key.shape]}></span>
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
  .bar {
    height: 6px;
    border-radius: 1px;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
  }
  .square {
    width: 12px;
    height: 12px;
    border-radius: 2px;
  }
  .empty {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c-darkgrey) 55%, transparent);
  }
</style>
