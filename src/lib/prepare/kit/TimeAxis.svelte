<script lang="ts">
  import { timeLabel } from './timeAxis'

  /**
   * The labelled axis under or over a lane view: each tick's label at its
   * place along `extent`, the first and last kept inside the ends, in
   * seconds (ticks in ms), the unit after the last. `rule`: a black line
   * along its top, where it closes the rows above it.
   */
  interface Props {
    ticks: readonly number[]
    extent: number
    rule?: boolean
    /** Its width in px, for the lanes drawn to it. */
    width?: number
  }

  let { ticks, extent, rule = false, width = $bindable(0) }: Props = $props()
</script>

<div class={['axis', rule && 'rule']} bind:clientWidth={width}>
  {#each ticks as t (t)}
    <span class={['tick', t === 0 && 'first', t > 0 && (extent - t) / extent < 0.04 && 'last']} style:left="{(t / extent) * 100}%">{timeLabel(t)}{t === ticks[ticks.length - 1] ? ' s' : ''}</span>
  {/each}
</div>

<style>
  .axis {
    position: relative;
    flex: 1;
    min-width: 0;
    height: 22px;
    font-size: 11px;
    line-height: 16px;
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  .rule {
    border-top: 1px solid var(--c-black);
  }
  .tick {
    position: absolute;
    top: 3px;
    transform: translateX(-50%);
    white-space: nowrap;
  }
  .rule .tick {
    top: 4px;
  }
  .tick.first {
    transform: none;
  }
  .tick.last {
    transform: translateX(-100%);
  }
</style>
